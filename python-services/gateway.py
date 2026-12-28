import asyncio
import logging
import os

from fastapi import FastAPI, Response, Request
from fastmcp import Client
from fastapi.responses import JSONResponse
from fastmcp.client.transports import StreamableHttpTransport
from dispatch import ERRORS, dispatch, failure, trusted

app = FastAPI(title="CampusSentinel internal gateway")
mcp_url = os.environ["MCP_URL"]


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/ready")
async def ready(response: Response):
    try:
        async with asyncio.timeout(5):
            async with Client(mcp_url) as client:
                result = await client.call_tool("database_ready", {})
                if result.structured_content == {"ready": True}:
                    return {"status": "ok"}
    except Exception as exc:
        logging.warning("Records probe failed (%s)", type(exc).__name__)
    response.status_code = 503
    return {"status": "unavailable"}


urls = {'students': mcp_url, 'fees': os.getenv('FEES_MCP_URL'),
        'academics': os.getenv('ACADEMICS_MCP_URL')}


@app.post('/internal/records/{operation}')
async def records(operation: str, request: Request, params: dict):
    if not trusted(os.getenv('GATEWAY_SERVICE_KEY',''), request.headers.get('x-gateway-service','')):
        return JSONResponse(failure('SERVICE_UNAVAILABLE'), status_code=503)
    session = request.headers.get('x-campus-session','')
    role = request.headers.get('x-campus-role','')
    key = os.getenv('MCP_SERVICE_KEY','')
    if not session or len(key)<32:
        return JSONResponse(failure('SERVICE_UNAVAILABLE'), status_code=503)

    async def call(domain, name, arguments):
        url = urls[domain]
        if not url:
            return failure('SERVICE_UNAVAILABLE')
        transport = StreamableHttpTransport(url=url, headers={
            'x-campus-session':session, 'x-campus-service':key})
        async with Client(transport) as client:
            result = await client.call_tool(name, arguments)
            return result.structured_content

    result = await dispatch(operation, params, role, call)
    return JSONResponse(result, status_code=ERRORS.get(result.get('error'),200))
