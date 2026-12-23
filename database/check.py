"""Offline fixture checks. Pass the archive path to validate the full export."""
import gzip
import json
import sys
from collections import Counter, defaultdict
from generate import records
from schema import ERP, schema

REFS = dict(departmentId='departments', mentorId='faculty', teacherId='faculty',
            coordinatorId='faculty', hodId='faculty', programId='programs', batchId='batches',
            studentId='students', termId='academic_terms', sessionId='academic_sessions',
            subjectId='subjects', sectionId='sections', offeringId='subject_offerings',
            lectureId='lecture_sessions', assessmentId='assessments', cashierId='staff',
            invoiceId='fee_invoices', curriculumId='curriculums')


def check(stream, size):
    if not __debug__:
        raise RuntimeError('Run without -O to enable assertions')
    seen = defaultdict(set)
    refs = defaultdict(set)
    counts = Counter()
    logins = set()
    limits, offers, amounts, lectures = {}, {}, {}, {}
    rosters = defaultdict(set)
    cases = defaultdict(Counter)
    required = {n:set(schema(n,f)['required']) for n,f in ERP.items()}
    for name, d in stream:
        key = d['_id']
        counts[name]+=1
        assert required[name].issubset(d) and d['institutionId']=='INS001'
        if name!='attendance_records':
            assert key not in seen[name], key
            seen[name].add(key)
            for k in REFS.keys() & d.keys():
                refs[REFS[k]].add(d[k])
        if name in ('students','staff','faculty'):
            login = d.get('collegeId', d.get('employeeId'))
            assert login not in logins
            logins.add(login)
        if name=='enrollments':
            rosters[d['sectionId']].add(d['studentId'])
        if name=='subject_offerings':
            offers[key]=d['sectionId']
        if name=='assessments':
            limits[key]=(d['maxMarks'],offers[d['offeringId']])
        if name=='assessment_results':
            maximum,section=limits[d['assessmentId']]
            assert 0<=d['marks']<=maximum and d['studentId'] in rosters[section]
        if name=='fee_invoices':
            amounts[key]=d['amountPaise']
        if name=='payments':
            amounts[d['invoiceId']]-=d['amountPaise']
            assert amounts[d['invoiceId']]>=0
        if name=='lecture_sessions':
            lectures[key]=set(rosters[offers[d['offeringId']]])
        if name=='attendance_records':
            lid,sid=d['lectureId'],d['studentId']
            assert key==lid+'-'+sid
            lectures[lid].remove(sid)
            if lid.startswith('CSE-2024-A-5-CSE-501-'):
                cases[sid][d['status']]+=1
    assert not any(lectures.values())
    for name,keys in refs.items():
        assert keys<=seen[name],name
    assert set(counts)==set(ERP)
    assert counts['students']==40*size and counts['faculty']==100
    assert counts['assessment_results']==2400*size
    assert counts['attendance_records']==32000*size
    assert cases['STU0121']=={'PRESENT':29,'ABSENT':11}
    assert cases['STU0122']=={'PRESENT':30,'ABSENT':10}
    assert cases['STU0123']['PENDING']==3
    assert amounts['STU0122-2026-1']==1500000
    print(f'PASS: {sum(counts.values()):,} records, {len(counts)} collections, complete rosters and boundary cases')


if __name__=='__main__':
    if len(sys.argv)>1:
        with gzip.open(sys.argv[1],'rt') as src:
            check(map(json.loads,src),60)
    else:
        check(records(3),3)
