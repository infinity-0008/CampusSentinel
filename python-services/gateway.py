import asyncio
import logging
import os

from fastapi import FastAPI, Response
from fastmcp import Client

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
