"""Gateway to real tool functions with simulated transport and in-memory ERP."""
import unittest
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import test_mcp as fixture
from dispatch import dispatch, trusted

SUBJECT = dict(zip(('student_id','term_id','subject_id'),fixture.ARGS))


class RecordIntegration(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        fixture.Tools.setUpClass()

    def setUp(self):
        self.source = fixture.Tools()
        self.source.setUp()
        self.calls = []
        self.cache = self.source.mongo['campus_sentinel']['query_cache']

    async def call(self,domain,tool,params):
        self.calls.append(domain)
        return self.source.tools[tool](**params)

    async def run_op(self, op, params=SUBJECT):
        return await dispatch(op,params,self.source.user['role'],self.call)

    async def test_teacher_summary(self):
        first = await self.run_op('summary')
        self.assertEqual(set(first['data']),{'profile','attendance','academics'})
        self.assertFalse(first['partial'])
        self.assertEqual(first['data']['attendance']['data']['percentage'],72.5)
        self.assertEqual(first['data']['academics']['metadata']['cache'],'miss')
        again = await self.run_op('summary')
        self.assertEqual(again['data']['academics']['metadata']['cache'],'hit')
        self.assertEqual(again['data']['attendance']['metadata']['cache'],'hit')
        self.assertNotIn('fees',self.calls)
        self.assertEqual(len(self.cache),2)

    async def test_expiry_source_version_and_permission_change(self):
        await self.run_op('attendance')
        self.cache[0]['expiresAt']=datetime.now(timezone.utc)-timedelta(seconds=1)
        self.assertEqual((await self.run_op('attendance'))['metadata']['cache'],'miss')
        offer = self.source.erp['subject_offerings'].find_one({'_id':fixture.SECTION+'-'+fixture.SUBJECT})
        offer['sourceVersion']=2
        self.addCleanup(offer.pop, 'sourceVersion')
        self.assertEqual((await self.run_op('attendance'))['metadata']['cache'],'miss')
        self.source.user['sourceId']='FAC099'
        self.assertEqual((await self.run_op('attendance'))['error'],'FORBIDDEN')
        self.source.user.update(role='ADMIN',sourceId='ADM001')
        self.assertEqual((await self.run_op('attendance'))['metadata']['cache'],'miss')
        self.assertEqual(len(self.cache),2)

    async def test_no_stale_finances(self):
        self.source.user.update(role='STUDENT',sourceId='STU0122')
        params=dict(SUBJECT,student_id='STU0122')
        first=(await self.run_op('summary',params))['data']['fees']
        self.assertEqual(first['data']['balancePaise'],1500000)
        payments=self.source.erp['payments']
        payments.append(dict(_id='posted',invoiceId='STU0122-2026-1',amountPaise=1500000,
                             status='POSTED',institutionId='INS001'))
        self.addCleanup(payments.pop)
        again=(await self.run_op('summary',params))['data']['fees']
        self.assertEqual(again['data']['balancePaise'],0)
        self.assertEqual(again['metadata']['cache'],'bypass')

    async def test_partial(self):
        result=await self.run_op('summary',dict(SUBJECT,student_id='STU0123'))
        self.assertEqual(result['incomplete'],['attendance'])
        self.assertEqual(len(self.cache),1)
        self.assertTrue(result['partial'])
        async def missing(domain,name,args):
            if domain=='academics':
                raise TimeoutError
            return await self.call(domain,name,args)
        result=await dispatch('summary',SUBJECT,'TEACHER',missing)
        self.assertEqual(result['incomplete'],['academics'])
        self.assertEqual(result['data']['academics']['error'],'TIMEOUT')

    async def test_closed_on_denial(self):
        result=await self.run_op('summary',dict(SUBJECT,subject_id='CSE-502'))
        self.assertEqual(result,{'success':False,'error':'FORBIDDEN'})
        self.source.session['version']=0
        self.assertEqual((await self.run_op('summary'))['error'],'UNAUTHORIZED')

    async def test_reject_extra_identity_and_unknown_actions(self):
        self.assertFalse(trusted('', ''))
        self.assertFalse(trusted('x'*32,'y'*32))
        self.assertTrue(trusted('x'*32,'x'*32))
        for op,args in [('summary',dict(SUBJECT,role='ADMIN')),('update',{}),
                        ('attendance',dict(SUBJECT,subject_id={'$gt':0}))]:
            self.assertEqual((await self.run_op(op,args))['error'],'INVALID_INPUT')
        self.assertFalse(self.calls)

    async def test_remaining_routes(self):
        self.source.user.update(role='ADMIN',sourceId='ADM001')
        for op,args in [('marks',SUBJECT), ('academic-trend',SUBJECT),('attendance-trend',SUBJECT),
                        ('pending-fees',dict(section_id=fixture.SECTION)),
                        ('payments',dict(student_id=fixture.ARGS[0],term_id=fixture.TERM)),
                        ('search',dict(section_id=fixture.SECTION,query='demo')),
                        ('low-attendance',dict(section_id=fixture.SECTION,subject_id=fixture.SUBJECT,threshold=75))]:
            self.assertTrue((await self.run_op(op,args))['success'],op)


if __name__=='__main__':
    unittest.main()
