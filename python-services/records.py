"""Only the records process connects to the synthetic database."""
import os

from fastmcp import FastMCP
from pymongo import MongoClient

mcp = FastMCP("CampusSentinel Records")
mongo = MongoClient(os.environ["MONGO_URI"], timeoutMS=2000, connect=False)


@mcp.tool
def database_ready() -> dict[str, bool]:
    """Check MongoDB connectivity without exposing records or credentials."""
    return {"ready": mongo.admin.command("ping").get("ok") == 1}


if __name__ == "__main__":
    mcp.run(transport="http", host="0.0.0.0", port=8001, path="/mcp")
