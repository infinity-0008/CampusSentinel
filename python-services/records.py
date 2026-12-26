"""Run one read-only FastMCP domain per process. Default keeps Day 1 readiness."""
import os
from datetime import datetime, timezone
from functools import wraps
from inspect import signature
from uuid import uuid4

from summary_cache import execute
from campus import College, Problem, actor_for


def register(server, domain, mongo, headers, service_key, annotations=None):
    def tool(fn):
        @wraps(fn)
        def invoke(*args, **kwargs):
            now = datetime.now(timezone.utc)
            meta = dict(requestId=str(uuid4()), generatedAt=now.isoformat(), domain=domain)
            try:
                actor = actor_for(mongo['campus_sentinel'], headers(), service_key, now)
                scoped = College(mongo['college_erp'], actor)
                data = execute(fn, scoped, actor, mongo['campus_sentinel'], now, meta, args, kwargs)
                return dict(success=True, schemaVersion='1.0', data=data,
                            evidence=scoped.evidence, metadata=meta)
            except Problem as err:
                code = str(err)
            except Exception:
                code = 'SERVICE_UNAVAILABLE'
            return dict(success=False, schemaVersion='1.0', error=code, metadata=meta)

        # Remove injected scope from the tool schema and from positional arguments.
        sig = signature(fn)
        invoke.__signature__ = sig.replace(parameters=list(sig.parameters.values())[1:])
        server.tool(annotations=annotations)(invoke)
        return invoke

    if domain == 'students':
        @server.tool
        def database_ready() -> dict[str, bool]:
            """Check MongoDB connectivity without reading records."""
            return {'ready': mongo.admin.command('ping').get('ok') == 1}

        @tool
        def get_student_profile(scope, student_id: str, term_id: str) -> dict:
            """Return minimal student identity and enrollment for the term."""
            return scope.profile(student_id, term_id)

        @tool
        def search_students(scope, section_id: str, query: str) -> dict:
            """Search an authorized section by literal name or college ID. First 50 results."""
            return scope.search(section_id, query)

        @tool
        def get_attendance_summary(scope, student_id: str, term_id: str, subject_id: str) -> dict:
            """Calculate subject attendance. An unresolved register has no percentage."""
            return scope.attendance(student_id, term_id, subject_id)

        @tool
        def get_attendance_trend(scope, student_id: str, term_id: str, subject_id: str) -> dict:
            """Show attendance by calendar month within one teaching term."""
            return scope.attendance(student_id, term_id, subject_id, trend=True)

        @tool
        def list_low_attendance(scope, section_id: str, subject_id: str, threshold: int = 75) -> dict:
            """List verified percentages strictly below the threshold. Report incomplete IDs separately."""
            return scope.low_attendance(section_id, subject_id, threshold)

    elif domain == 'fees':
        @tool
        def get_fee_summary(scope, student_id: str, term_id: str) -> dict:
            """Read live billed, posted and outstanding amounts in INR paise."""
            return scope.fees(student_id, term_id)

        @tool
        def get_payment_history(scope, student_id: str, term_id: str) -> dict:
            """Read posted payments for one student's term, oldest first."""
            return scope.fees(student_id, term_id, history=True)

        @tool
        def list_pending_fees(scope, section_id: str) -> dict:
            """Administrator only. List positive balances and missing invoices separately."""
            return scope.pending(section_id)

    elif domain == 'academics':
        @tool
        def get_student_marks(scope, student_id: str, term_id: str, subject_id: str) -> dict:
            """Read assessment results for one subject. Missing scores are null."""
            return {'assessments': scope.grades(student_id, term_id, subject_id)}

        @tool
        def get_academic_summary(scope, student_id: str, term_id: str, subject_id: str) -> dict:
            """Calculate raw points as a percentage of total possible points, not a GPA."""
            return scope.academic_summary(student_id, term_id, subject_id)

        @tool
        def get_academic_trend(scope, student_id: str, term_id: str, subject_id: str) -> dict:
            """Compare the two internal assessment percentages in percentage points."""
            return scope.academic_trend(student_id, term_id, subject_id)
    else:
        raise ValueError('Unknown MCP domain')


def create_server(domain, mongo, key):
    from fastmcp import FastMCP
    from fastmcp.server.dependencies import get_http_headers

    from mcp.types import ToolAnnotations
    server = FastMCP('CampusSentinel ' + domain, mask_error_details=True)
    register(server, domain, mongo, get_http_headers, key,
             ToolAnnotations(readOnlyHint=True, destructiveHint=False, openWorldHint=False))
    return server


if __name__ == '__main__':
    from pymongo import MongoClient
    domain = os.getenv('MCP_DOMAIN', 'students')
    port = {'students':8001, 'fees':8002, 'academics':8003}[domain]
    with MongoClient(os.environ['MONGO_URI'], timeoutMS=5000, connect=False) as client:
        create_server(domain, client, os.getenv('MCP_SERVICE_KEY', '')).run(
            transport='http', host='0.0.0.0', port=port, path='/mcp')
