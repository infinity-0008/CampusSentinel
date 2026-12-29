"""Transport-free tests execute the same registered callables against the Day 2 fixture."""
import inspect
import sys
import unittest
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT/'python-services'), str(ROOT/'database')]
from generate import records
from records import register

TERM, SECTION, SUBJECT = '2026-1', 'CSE-2024-A-5', 'CSE-501'
ARGS = ('STU0121', TERM, SUBJECT)


class Rows(list):
    def replace_one(self, query, document, upsert):
        existing = self.find_one(query)
        if existing:
            self.remove(existing)
        self.append(document)

    def limit(self, size):
        return self[:size]

    def find(self, query):
        def matches(v, condition):
            if isinstance(condition, dict):
                if '$in' in condition:
                    return v in condition['$in']
                return v > condition['$gt']
            return v == condition
        return Rows(r for r in self if all(matches(r.get(k), v) for k,v in query.items()))

    def find_one(self, query, projection=None):
        return next(iter(self.find(query)), None)


class Registry(dict):
    def tool(self, fn=None, **options):
        def save(func):
            self[func.__name__] = func
            return func
        return save(fn) if fn else save


class Tools(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.erp = defaultdict(Rows)
        for name, row in records(3):
            if name != 'attendance_records' or row['lectureId'].startswith(SECTION+'-'):
                cls.erp[name].append(row)

    def setUp(self):
        self.tools = Registry()
        sid = str(uuid4())
        self.headers = {'x-campus-service':'k'*32, 'x-campus-session':sid}
        self.user = dict(_id='user', institutionId='INS001', sourceId='FAC011',
                         role='TEACHER', status='ACTIVE', enabled=True, version=1)
        self.session = dict(_id=sid, institutionId='INS001', userId='user', version=1,
                            expiresAt=datetime.now(timezone.utc)+timedelta(minutes=1))
        self.mongo = {'college_erp':self.erp,'campus_sentinel':{
            'query_cache':Rows(), 'sessions':Rows([self.session]), 'users':Rows([self.user])}}
        for domain in ('students','fees','academics'):
            register(self.tools, domain, self.mongo, lambda: self.headers, 'k'*32)

    def data(self, name, *args):
        result = self.tools[name](*args)
        self.assertTrue(result['success'], result)
        self.assertTrue(result['evidence'])
        return result['data']

    def test_surface(self):
        self.assertEqual(len(self.tools),12)
        for fn in self.tools.values():
            self.assertFalse({'scope','role','session','actor'} & set(inspect.signature(fn).parameters))

    def test_boundary_and_missing(self):
        d = self.data('list_low_attendance',SECTION,SUBJECT)
        self.assertEqual([r['studentId'] for r in d['matches']],['STU0121'])
        self.assertEqual(d['incomplete'],['STU0123'])
        self.assertEqual(self.data('get_attendance_summary',*ARGS)['percentage'],72.5)
        self.assertIsNone(self.data('get_attendance_summary','STU0123',TERM,SUBJECT)['percentage'])
        self.assertEqual(sum(r['held'] for r in self.data('get_attendance_trend',*ARGS)['months']),40)
        self.assertEqual(self.tools['list_low_attendance'](SECTION,SUBJECT,101)['error'],'INVALID_INPUT')

    def test_teacher(self):
        self.assertEqual(self.data('search_students',SECTION,'24cse001')['total'],1)
        self.assertNotIn('mobileRef',self.data('get_student_profile',*ARGS[:2]))
        self.assertEqual(self.tools['get_student_marks'](*ARGS[:2],'CSE-502')['error'],'FORBIDDEN')
        self.assertEqual(self.tools['get_fee_summary'](*ARGS[:2])['error'],'FORBIDDEN')
        self.assertEqual(self.tools['search_students']('IT-2024-A-5','demo')['error'],'FORBIDDEN')
        self.assertEqual(self.tools['get_student_profile']('STU0121','2025-1')['error'],'FORBIDDEN')

    def test_student(self):
        self.user.update(role='STUDENT',sourceId='STU0122')
        self.assertEqual(self.tools['get_student_profile'](*ARGS[:2])['error'],'FORBIDDEN')
        self.assertEqual(self.tools['list_low_attendance'](SECTION,SUBJECT)['error'],'FORBIDDEN')
        self.assertEqual(self.tools['list_pending_fees'](SECTION)['error'],'FORBIDDEN')
        self.assertEqual(self.data('get_fee_summary','STU0122',TERM)['balancePaise'],1500000)
        self.assertEqual(len(self.data('get_payment_history','STU0122',TERM)['payments']),1)

    def test_fees(self):
        self.user.update(role='ADMIN')
        data = self.data('list_pending_fees',SECTION)
        self.assertEqual([r['balancePaise'] for r in data['matches']],[1500000,5000000])

    def test_grades(self):
        grades = self.data('get_student_marks',*ARGS)['assessments']
        total = self.data('get_academic_summary',*ARGS)
        self.assertEqual(total['earned'],sum(g['marks'] for g in grades))
        self.assertEqual(total['maximum'],160)
        trend = self.data('get_academic_trend',*ARGS)
        self.assertEqual(trend['changePP'],round(trend['internal2']-trend['internal1'],2))

    def test_authorization(self):
        self.headers['x-campus-service']='wrong'
        fn=self.tools['get_student_profile']
        self.assertEqual(fn(*ARGS[:2])['error'],'SERVICE_UNAVAILABLE')
        self.headers.pop('x-campus-service')
        self.assertEqual(fn(*ARGS[:2])['error'],'UNAUTHORIZED')
        self.headers['x-campus-service']='k'*32
        self.user['version']=2
        self.assertEqual(fn(*ARGS[:2])['error'],'UNAUTHORIZED')
        self.user['version']=1
        self.session['expiresAt']=datetime.now(timezone.utc)-timedelta(minutes=1)
        self.assertEqual(fn(*ARGS[:2])['error'],'UNAUTHORIZED')

    def test_invalid_input(self):
        self.assertEqual(self.tools['get_student_profile']({'$ne':None},TERM)['error'],'INVALID_INPUT')
        self.assertEqual(self.tools['get_student_profile']('STU0121','')['error'],'INVALID_INPUT')


    def test_missing_score_and_unposted_payment(self):
        self.user.update(role='ADMIN')
        original = self.erp['assessment_results']
        key = SECTION+'-'+SUBJECT+'-INTERNAL_1-STU0121'
        self.erp['assessment_results'] = Rows(r for r in original if r['_id']!=key)
        self.erp['payments'].append(dict(_id='ignored',institutionId='INS001',
                                         invoiceId='STU0122-2026-1',amountPaise=1500000,status='VOID'))
        try:
            self.assertIsNone(self.data('get_academic_summary',*ARGS)['percentage'])
            self.assertIsNone(self.data('get_academic_trend',*ARGS)['changePP'])
            self.assertEqual(self.data('get_fee_summary','STU0122',TERM)['balancePaise'],1500000)
        finally:
            self.erp['assessment_results']=original
            self.erp['payments'].pop()


class Protocol(unittest.IsolatedAsyncioTestCase):
    async def test_discovery_and_denial_without_session(self):
        try:
            from fastmcp import Client
        except ModuleNotFoundError as err:
            if err.name != 'fastmcp':
                raise
            self.skipTest('FastMCP package unavailable')
        from records import create_server
        for domain,count in [('students',6),('fees',3),('academics',3)]:
            async with Client(create_server(domain, {}, 'k'*32)) as client:
                tools = await client.list_tools()
                self.assertEqual(len(tools),count)
                for tool in tools:
                    self.assertNotIn('scope',tool.inputSchema['properties'])
                if domain=='students':
                    result = await client.call_tool('get_student_profile',
                                                    dict(student_id='STU0121',term_id=TERM))
                    self.assertEqual(result.structured_content['error'],'UNAUTHORIZED')


if __name__=='__main__':
    unittest.main()
