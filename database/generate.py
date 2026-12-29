"""Stream fictional college records, with no network or external packages."""
import argparse
import gzip
import json
import random
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

DEPTS = ('CSE', 'IT', 'ECE', 'ME', 'EE')
COURSES = {
    'CSE': ('Algorithms', 'Databases', 'Operating Systems', 'Networks', 'Programming Lab'),
    'IT': ('Web Systems', 'Cloud Computing', 'Data Models', 'Networking', 'Web Lab'),
    'ECE': ('Circuits', 'Signals', 'Communication', 'Electronics', 'Circuits Lab'),
    'ME': ('Mechanics', 'Thermal Systems', 'Design', 'Materials', 'Workshop'),
    'EE': ('Power Systems', 'Machines', 'Control', 'Instrumentation', 'Machines Lab')
}
COLLEGE = 'INS001'


def row(collection, key, **fields):
    return collection, dict(_id=key, institutionId=COLLEGE, **fields)


def records(size=60, seed=42):
    rng = random.Random(seed)
    yield row('institutions', COLLEGE, name='Demo Institute Agra', timezone='Asia/Kolkata')
    for kind, prefix, count in [('ADMIN','ADM',5), ('CASHIER','CASH',4)]:
        for i in range(1, count+1):
            key = f'{prefix}{i:03}'
            yield row('staff', key, employeeId=key, name=f'Demo {kind} {i}', role=kind)
    for year in range(2023, 2027):
        yield row('academic_sessions', str(year), startYear=year, endYear=year+1)
        for half in (1, 2):
            if year == 2026 and half == 2:
                continue
            start = date(year+half-1, 7 if half == 1 else 1, 1)
            yield row('academic_terms', f'{year}-{half}', sessionId=str(year),
                      startsOn=str(start), active=(year == 2026))
    for di, dept in enumerate(DEPTS):
        faculty = [f'FAC{di*20+i+1:03}' for i in range(20)]
        yield row('departments', dept, name=dept, hodId=faculty[0])
        for teacher in faculty:
            yield row('faculty', teacher, employeeId=teacher, departmentId=dept,
                      name='Demo Teacher '+teacher, role='TEACHER', mobileRef='mock:'+teacher)
        program = 'BT-'+dept
        yield row('programs', program, departmentId=dept, degree='B.Tech', totalSemesters=8)
        subjects = []
        for sem in range(1,9):
            for k, title in enumerate(COURSES[dept]):
                code = f'{dept}-{sem}0{k+1}'
                subjects.append(dict(subjectId=code, semester=sem, credits=2 if k==4 else 4))
                yield row('subjects', code, departmentId=dept, name=f'{title} {sem}',
                          kind='LAB' if k==4 else 'THEORY')
        yield row('curriculums', program+'-v1', programId=program, subjects=subjects)
        for admission in range(2023,2027):
            batch = f'{dept}-{admission}'
            yield row('batches', batch, programId=program, admissionYear=admission,
                      curriculumId=program+'-v1')
            for side, group in enumerate('AB'):
                ids = []
                for i in range(size):
                    n = di*480+(admission-2023)*120+side*60+i+1
                    sid = f'STU{n:04}'
                    ids.append(sid)
                    yield row('students', sid, collegeId=f'{admission%100}{dept}{side*60+i+1:03}',
                              name=f'Demo Student {n:04}', batchId=batch, status='ACTIVE',
                              mobileRef='mock:'+sid, mentorId=faculty[i%20])
                for sem in range(1, (2026-admission)*2+2):
                    year = admission+(sem-1)//2
                    term = f'{year}-{1+(sem-1)%2}'
                    section = f'{batch}-{group}-{sem}'
                    starts = date(year+(sem%2==0), 7 if sem%2 else 1, 1)
                    starts += timedelta(days=(-starts.weekday())%7)
                    yield row('sections', section, batchId=batch, termId=term, semester=sem,
                              name=group, coordinatorId=faculty[(sem+side)%20])
                    for i,sid in enumerate(ids):
                        key = f'{sid}-{term}'
                        yield row('enrollments', key, studentId=sid, sectionId=section, termId=term)
                        yield row('fee_invoices', key, studentId=sid, termId=term,
                                  amountPaise=5000000, dueOn=str(starts+timedelta(days=30)))
                        paid = [5000000,3500000,0,5000000][i%4]
                        if paid:
                            yield row('payments', 'PAY-'+key, invoiceId=key, amountPaise=paid,
                                      cashierId=f'CASH{i%4+1:03}', paidOn=str(starts), status='POSTED')
                    for k in range(5):
                        course = f'{dept}-{sem}0{k+1}'
                        offer = section+'-'+course
                        teacher = faculty[(((sem-1)//2+side)%4)*5+k]
                        yield row('subject_offerings', offer, subjectId=course, sectionId=section, termId=term)
                        yield row('teaching_assignments', offer, offeringId=offer, teacherId=teacher)
                        yield row('timetables', offer, offeringId=offer, weekdays=[k,(k+2)%5],
                                  period=1 if not side else 2)
                        for exam, maximum in [('INTERNAL_1',30),('INTERNAL_2',30),('FINAL',100)]:
                            aid = offer+'-'+exam
                            yield row('assessments', aid, offeringId=offer, kind=exam, maxMarks=maximum)
                            for sid in ids:
                                yield row('assessment_results', aid+'-'+sid, assessmentId=aid,
                                          studentId=sid, marks=rng.randint(maximum//4,maximum))
                        for j in range(40):
                            day = starts+timedelta(days=7*(j//2)+sorted([k,(k+2)%5])[j%2])
                            lecture = f'{offer}-{j:02}'
                            yield row('lecture_sessions', lecture, offeringId=offer, heldOn=str(day))
                            for i,sid in enumerate(ids):
                                status = 'PRESENT' if rng.random()<0.81 else 'ABSENT'
                                if offer=='CSE-2024-A-5-CSE-501' and i<3:
                                    status = 'PRESENT' if j < (29,30,32)[i] else 'ABSENT'
                                    if i==2 and j>=37:
                                        status = 'PENDING'
                                yield row('attendance_records', lecture+'-'+sid, studentId=sid,
                                          lectureId=lecture, status=status)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('output',type=Path)
    parser.add_argument('--small',action='store_true')
    args=parser.parse_args()
    counts=Counter()
    with gzip.open(args.output,'xt',encoding='utf8',compresslevel=2) as stream:
        for name,doc in records(3 if args.small else 60):
            stream.write(json.dumps([name,doc],separators=(',',':'))+'\n')
            counts[name]+=1
    print(json.dumps(counts,indent=2))
