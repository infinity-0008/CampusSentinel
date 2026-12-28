"""Read-only, institution-scoped operations. No transport or LLM dependencies."""
from collections import Counter, defaultdict
from hmac import compare_digest
from re import fullmatch


class Problem(Exception):
    """A safe, public error code."""


def require(condition, code='FORBIDDEN'):
    if not condition:
        raise Problem(code)


def identifier(value):
    require(isinstance(value, str) and fullmatch(r'[A-Za-z0-9_-]{1,64}', value), 'INVALID_INPUT')
    return value


def actor_for(app, headers, key, now):
    supplied = headers.get('x-campus-service', '')
    require(len(key) >= 32 and compare_digest(key.encode(), supplied.encode()),
            'SERVICE_UNAVAILABLE' if supplied else 'UNAUTHORIZED')
    sid = headers.get('x-campus-session', '')
    require(fullmatch(r'[a-f0-9-]{36}', sid), 'UNAUTHORIZED')
    session = app['sessions'].find_one({'_id': sid, 'expiresAt': {'$gt': now}})
    require(session and session['institutionId'] == 'INS001', 'UNAUTHORIZED')
    user = app['users'].find_one({'_id': session['userId'], 'institutionId': session['institutionId'],
                                 'version': session['version'], 'enabled': True, 'status': 'ACTIVE'},
                                {'role': 1, 'sourceId': 1, 'institutionId': 1})
    require(user and user['role'] in ('ADMIN', 'TEACHER', 'STUDENT'), 'UNAUTHORIZED')
    return user


def ratio(present, held):
    return round(100 * present / held, 2) if held else None


def attendance_summary(items):
    counts = Counter(status for _, status in items)
    pending = len(items) - counts['PRESENT'] - counts['ABSENT']
    return dict(held=len(items), present=counts['PRESENT'], unresolved=pending,
                percentage=None if pending else ratio(counts['PRESENT'], len(items)))


class College:
    def __init__(self, erp, actor):
        self.db = erp
        self.org = actor['institutionId']
        self.role = actor['role']
        self.uid = actor['sourceId']
        self.evidence = []

    def many(self, table, **query):
        rows = list(self.db[table].find(dict(query, institutionId=self.org)).limit(501))
        require(len(rows) <= 500, 'SCOPE_TOO_LARGE')
        return rows

    def one(self, table, **query):
        return self.db[table].find_one(dict(query, institutionId=self.org))

    def cite(self, table, rows):
        self.evidence.append({'collection': table, 'ids': sorted(r['_id'] for r in rows)})

    def section(self, section_id, subject=None):
        sec = self.one('sections', _id=identifier(section_id))
        require(sec)
        offering = None
        if subject:
            offering = self.one('subject_offerings', sectionId=section_id,
                                subjectId=identifier(subject), termId=sec['termId'])
            require(offering)
        if self.role == 'TEACHER':
            require(self.one('academic_terms', _id=sec['termId'], active=True))
            batch = self.one('batches', _id=sec['batchId'])
            program = batch and self.one('programs', _id=batch['programId'])
            head = program and self.one('departments', _id=program['departmentId'], hodId=self.uid)
            if not head and sec['coordinatorId'] != self.uid:
                choices = [offering] if offering else self.many('subject_offerings', sectionId=section_id)
                require(self.one('teaching_assignments', teacherId=self.uid,
                                 offeringId={'$in': [r['_id'] for r in choices]}))
        return sec, offering

    def student(self, sid, term, subject=None, profile=False):
        identifier(sid)
        identifier(term)
        require(self.role in ('ADMIN', 'TEACHER') or (self.role == 'STUDENT' and sid == self.uid))
        student = self.one('students', _id=sid)
        enrollment = self.one('enrollments', studentId=sid, termId=term)
        require(student and enrollment)
        if (profile and self.role == 'TEACHER' and student.get('mentorId') == self.uid
                and self.one('academic_terms', _id=term, active=True)):
            return student, enrollment['sectionId'], None
        sec, offer = self.section(enrollment['sectionId'], subject)
        require(sec['termId'] == term)
        return student, sec['_id'], offer

    def profile(self, sid, term):
        student, section, _ = self.student(sid, term, profile=True)
        self.cite('students', [student])
        return dict(studentId=sid, collegeId=student['collegeId'], name=student['name'],
                    sectionId=section, termId=term)

    def roster(self, section):
        require(self.role in ('ADMIN', 'TEACHER'))
        sec, _ = self.section(section)
        links = self.many('enrollments', sectionId=section, termId=sec['termId'])
        require(links, 'NO_DATA')
        return sorted(r['studentId'] for r in links)

    def search(self, section, query):
        require(isinstance(query, str) and 1 <= len(query.strip()) <= 64, 'INVALID_INPUT')
        rows = self.many('students', _id={'$in': self.roster(section)})
        q = query.strip().casefold()
        matches = [r for r in rows if q in r['name'].casefold() or q in r['collegeId'].casefold()]
        matches.sort(key=lambda r: r['_id'])
        self.cite('students', matches[:50])
        return dict(total=len(matches), students=[dict(studentId=r['_id'], name=r['name'],
                    collegeId=r['collegeId']) for r in matches[:50]])

    def attendance(self, sid, term, subject, trend=False):
        _, _, offer = self.student(sid, term, identifier(subject))
        lectures = self.many('lecture_sessions', offeringId=offer['_id'])
        require(lectures, 'NO_DATA')
        rows = self.many('attendance_records', studentId=sid,
                         lectureId={'$in': [r['_id'] for r in lectures]})
        status = {r['lectureId']: r['status'] for r in rows}
        require(len(status) == len(rows), 'CONFLICT')
        items = [(r['heldOn'], status.get(r['_id'], 'MISSING')) for r in lectures]
        self.cite('lecture_sessions', lectures)
        self.cite('attendance_records', rows)
        result = attendance_summary(items)
        if trend:
            months = defaultdict(list)
            for day, value in items:
                months[day[:7]].append((day, value))
            result['months'] = [dict(month=m, **attendance_summary(months[m])) for m in sorted(months)]
        return result

    def low_attendance(self, section, subject, threshold):
        require(type(threshold) is int and 0 <= threshold <= 100, 'INVALID_INPUT')
        require(self.role in ('ADMIN', 'TEACHER'))
        sec, offer = self.section(section, identifier(subject))
        students = self.roster(section)
        self.cite('subject_offerings', [offer])
        sessions = self.many('lecture_sessions', offeringId=offer['_id'])
        require(sessions, 'NO_DATA')
        self.cite('lecture_sessions', sessions)
        by_student = defaultdict(dict)
        # One indexed read per register. Never send every raw attendance row to the model.
        for session in sessions:
            for row in self.many('attendance_records', lectureId=session['_id']):
                marks = by_student[row['studentId']]
                require(session['_id'] not in marks, 'CONFLICT')
                marks[session['_id']] = row['status']
        matches, incomplete = [], []
        for sid in students:
            summary = attendance_summary([(None, by_student[sid].get(r['_id'])) for r in sessions])
            if summary['unresolved']:
                incomplete.append(sid)
            elif summary['present'] * 100 < threshold * summary['held']:
                matches.append(dict(studentId=sid, **summary))
        return dict(termId=sec['termId'], threshold=threshold, matches=matches, incomplete=incomplete)

    def fees(self, sid, term, history=False):
        require(self.role in ('ADMIN', 'STUDENT'))
        self.student(sid, term)
        invoices = self.many('fee_invoices', studentId=sid, termId=term)
        require(invoices, 'NO_DATA')
        payments = self.many('payments', invoiceId={'$in': [r['_id'] for r in invoices]}, status='POSTED')
        self.cite('fee_invoices', invoices)
        self.cite('payments', payments)
        billed = sum(r['amountPaise'] for r in invoices)
        paid = sum(r['amountPaise'] for r in payments)
        data = dict(currency='INR', billedPaise=billed, paidPaise=paid, balancePaise=billed-paid)
        if history:
            data['payments'] = [{k: r[k] for k in ('invoiceId','paidOn','amountPaise')}
                                for r in sorted(payments, key=lambda r: (r['paidOn'],r['_id']))]
        return data

    def pending(self, section):
        require(self.role == 'ADMIN')
        sec, _ = self.section(section)
        ids = self.roster(section)
        invoices = self.many('fee_invoices', studentId={'$in': ids}, termId=sec['termId'])
        payments = self.many('payments', invoiceId={'$in': [i['_id'] for i in invoices]}, status='POSTED')
        self.cite('fee_invoices', invoices)
        self.cite('payments', payments)
        balances = Counter()
        student = {i['_id']: i['studentId'] for i in invoices}
        for invoice in invoices:
            balances[invoice['studentId']] += invoice['amountPaise']
        for payment in payments:
            balances[student[payment['invoiceId']]] -= payment['amountPaise']
        return dict(currency='INR', matches=[dict(studentId=s, balancePaise=balances[s])
                    for s in ids if balances[s] > 0], missingInvoices=sorted(set(ids)-set(student.values())))

    def grades(self, sid, term, subject):
        _, _, offer = self.student(sid, term, identifier(subject))
        exams = self.many('assessments', offeringId=offer['_id'])
        require(exams, 'NO_DATA')
        rows = self.many('assessment_results', studentId=sid,
                         assessmentId={'$in':[x['_id'] for x in exams]})
        scores = {r['assessmentId']:r['marks'] for r in rows}
        require(len(scores)==len(rows), 'CONFLICT')
        self.cite('assessments', exams)
        self.cite('assessment_results', rows)
        result = []
        for exam in sorted(exams, key=lambda x: x['_id']):
            marks, maximum = scores.get(exam['_id']), exam['maxMarks']
            require(maximum > 0 and (marks is None or 0 <= marks <= maximum), 'CONFLICT')
            result.append(dict(kind=exam['kind'], marks=marks, maximum=maximum,
                               percentage=ratio(marks,maximum) if marks is not None else None))
        return result

    def academic_summary(self, sid, term, subject):
        rows = self.grades(sid, term, subject)
        missing = [r['kind'] for r in rows if r['marks'] is None]
        total = sum(r['maximum'] for r in rows)
        earned = None if missing else sum(r['marks'] for r in rows)
        return dict(missing=missing, maximum=total, earned=earned,
                    percentage=None if missing else ratio(earned,total))

    def academic_trend(self, sid, term, subject):
        rows = self.grades(sid, term, subject)
        values = {r['kind']:r['percentage'] for r in rows}
        a,b = values.get('INTERNAL_1'),values.get('INTERNAL_2')
        return dict(internal1=a, internal2=b, changePP=None if None in (a,b) else round(b-a,2))
