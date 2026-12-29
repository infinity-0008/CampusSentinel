"""Transport adapter for day7.test.mjs. Uses only synthetic data and stdin."""
import asyncio
import json
import sys

from test_mcp import Tools, TERM
from dispatch import ERRORS, dispatch


async def respond(request):
    Tools.setUpClass()
    source = Tools()
    source.setUp()
    source.user.update(role=request['role'], sourceId=request['source'])
    if request.get('missingInvoice'):
        rows = source.erp['fee_invoices']
        rows.remove(rows.find_one({'studentId': 'STU0122', 'termId': TERM}))
    if request.get('misconfigured'):
        source.headers['x-campus-service'] = 'wrong'

    async def call(domain, name, params):
        if domain == request.get('outage'):
            raise TimeoutError
        return source.tools[name](**params)

    data = await dispatch(request['operation'], request['params'], request['role'], call)
    return {'status': ERRORS.get(data.get('error'), 200), 'body': data}


if __name__ == '__main__':
    print(json.dumps(asyncio.run(respond(json.load(sys.stdin)))))
