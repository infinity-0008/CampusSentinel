"""Required fields and query indexes for the two local MongoDB databases."""
ERP = {
    'institutions':'name timezone',
    'staff':'employeeId name role',
    'academic_sessions':'startYear endYear',
    'academic_terms':'sessionId startsOn active',
    'departments':'name hodId',
    'faculty':'employeeId departmentId name role mobileRef',
    'programs':'departmentId degree totalSemesters',
    'subjects':'departmentId name kind',
    'curriculums':'programId subjects',
    'batches':'programId admissionYear curriculumId',
    'students':'collegeId name batchId status mobileRef mentorId',
    'sections':'batchId termId semester name coordinatorId',
    'enrollments':'studentId sectionId termId',
    'fee_invoices':'studentId termId amountPaise dueOn',
    'payments':'invoiceId cashierId amountPaise paidOn status',
    'subject_offerings':'subjectId sectionId termId',
    'teaching_assignments':'teacherId offeringId',
    'timetables':'offeringId weekdays period',
    'assessments':'offeringId kind maxMarks',
    'assessment_results':'assessmentId studentId marks',
    'lecture_sessions':'offeringId heldOn',
    'attendance_records':'lectureId studentId status'
}
APP = {
    'users':'loginId role sourceId status',
    'sessions':'userId expiresAt',
    'otp_challenges':'userId purpose expiresAt',
    'responsibilities':'userId scopeId kind',
    'query_cache':'scopeKey queryKey expiresAt sourceVersion',
    'audit_logs':'actorId action requestId createdAt',
    'approvals':'requestId actorId status'
}
# Leading + means unique within the institution.
INDEXES = {
    'students':['+collegeId','batchId'], 'staff':['+employeeId'], 'faculty':['+employeeId'],
    'sections':['+batchId termId name'], 'enrollments':['+studentId termId','sectionId'],
    'attendance_records':['+lectureId studentId','studentId lectureId'],
    'lecture_sessions':['offeringId heldOn'], 'assessments':['offeringId'],
    'assessment_results':['+assessmentId studentId','studentId'],
    'teaching_assignments':['+teacherId offeringId'], 'subject_offerings':['sectionId subjectId'],
    'payments':['invoiceId status'], 'fee_invoices':['studentId termId'],
    'users':['+loginId','+role sourceId'], 'query_cache':['+scopeKey queryKey'],
    'responsibilities':['userId scopeId'], 'audit_logs':['requestId'], 'approvals':['requestId']
}
TYPES = dict.fromkeys('startYear endYear totalSemesters admissionYear semester amountPaise period marks maxMarks'.split(),'int')
TYPES.update(active='bool', subjects='array', weekdays='array', expiresAt='date', createdAt='date')


def schema(name, fields):
    required = ['_id','institutionId',*fields.split()]
    props = {k:{'bsonType':TYPES.get(k,'string')} for k in required}
    if name=='attendance_records':
        props['status']['enum']=['PRESENT','ABSENT','LATE','EXCUSED','PENDING']
    if name=='users':
        props['role']['enum']=['STUDENT','TEACHER','ADMIN','GUARDIAN']
    for k in ('marks','amountPaise'):
        if k in props:
            props[k]['minimum']=0
    return {'bsonType':'object','required':required,'properties':props}
