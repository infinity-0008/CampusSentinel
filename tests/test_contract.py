"""Exercise Node parameter mapping and gateway payloads against the Python tool registry."""
import asyncio
import json
from pathlib import Path
import shutil
import subprocess
import unittest

import test_mcp as fixture
from dispatch import dispatch, OPERATIONS

NODE = """
import { routes, inputs, read } from './backend/src/records.ts';
const values = {term_id:'2026-1', student_id:'STU0121', section_id:'CSE-2024-A-5',
                subject_id:'CSE-501', query:'24CSE001'};
const payloads=[];
for (const route of routes) {
  const path = Object.fromEntries(Array.from(route.path.matchAll(/:(\\w+)/g), m=>[m[1],values[m[1]]]));
  const query=Object.fromEntries(route.query.filter(k=>k in values).map(k=>[k,values[k]]));
  await read('http://fixture.invalid','z'.repeat(32),{role:'ADMIN',sid:'fixture'},route.operation,
    inputs(route,path,query),async (url,opts)=>{
      payloads.push([url.pathname.split('/').pop(),JSON.parse(opts.body),opts.headers['x-campus-role']]);
      return Response.json({success:true,data:{}});
    });
}
console.log(JSON.stringify(payloads));
"""


class Contract(unittest.TestCase):
    def test_all_routes(self):
        if not shutil.which('node') or int(subprocess.check_output(
                ['node','-p','process.versions.node.split(".")[0]'],text=True))<24:
            self.skipTest('Requires Node 24 for native TypeScript imports')
        payloads = json.loads(subprocess.check_output(['node','--input-type=module','-e',NODE],
                             cwd=Path(__file__).resolve().parents[1],text=True))
        self.assertEqual({op for op,_,_ in payloads},set(OPERATIONS)|{'summary'})
        fixture.Tools.setUpClass()
        source=fixture.Tools()
        source.setUp()
        source.user.update(role='ADMIN', sourceId='ADM001')
        async def call(domain,name,args):
            return source.tools[name](**args)
        for op,params,role in payloads:
            with self.subTest(operation=op):
                result=asyncio.run(dispatch(op,params,role,call))
                self.assertTrue(result['success'],result)
                if op=='summary':
                    self.assertEqual(set(result['data']),{'attendance','fees','profile','academics'})
                    self.assertFalse(result['partial'])


if __name__=='__main__':
    unittest.main()
