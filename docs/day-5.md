# Day 5 · Records API

Express accepts a Day 3 bearer token, checks the session and derives the role.
It forwards the verified session ID to a private FastAPI gateway. Each MCP
request has its own client and verifies the current user, session and ERP scope.
The gateway accepts a fixed operation list. There is no arbitrary tool execution
or record modification route.

## Frontend contract

GET /api/v1/records/openapi.json describes all 12 GET operations.
Use the following paths relative to /api/v1. Replace :student_id with the
internal STU identifier from /auth/me or search, not the college login ID.

| Path | Query parameters |
| --- | --- |
| /students | section_id, query |
| /students/:student_id/profile | term_id |
| /students/:student_id/attendance | term_id, subject_id |
| /students/:student_id/attendance-trend | term_id, subject_id |
| /students/:student_id/marks | term_id, subject_id |
| /students/:student_id/academics | term_id, subject_id |
| /students/:student_id/academic-trend | term_id, subject_id |
| /students/:student_id/fees | term_id |
| /students/:student_id/payments | term_id |
| /students/:student_id/summary | term_id, subject_id |
| /sections/:section_id/low-attendance | subject_id, optional threshold (integer 0–100, default 75) |
| /sections/:section_id/pending-fees | none |

For the small fixture, request
`GET /api/v1/students/STU0121/summary?term_id=2026-1&subject_id=CSE-501`
with `Authorization: Bearer <access token>`. The expected attendance is 29/40.
Read the percentage from data.attendance.data.percentage. Each part has
its own evidence and metadata. The top-level requestId matches X-Request-Id
and the audit event. Teachers receive no fees field. Students can access
only their own records. Fees are integer paise. Never convert null to zero.

A 200 summary may have partial=true. Inspect incomplete and each part's
success, error and data. A timed-out academic service does not erase verified
attendance. A failed profile request, expired session or access denial
suppresses the entire summary. Use the HTTP status for authentication errors.
Invalid parameters return 400. Requests without current access return 401
or 403. Other statuses include 404 (no data), 409 (conflict), 422 (oversized
scope), 503 (service or audit unavailable) and 504 (timeout).

## Services and secrets

Run the existing Node API and Python gateway plus three records.py processes
using the Day 4 domains. Keep service URLs private. Use these environment
variables in the respective processes. No secrets belong in the browser.

| Process | Required configuration |
| --- | --- |
| Express | GATEWAY_URL, GATEWAY_SERVICE_KEY, MONGO_URI, AUTH_MODE=mock |
| FastAPI | GATEWAY_SERVICE_KEY, MCP_SERVICE_KEY, MCP_URL (students), FEES_MCP_URL, ACADEMICS_MCP_URL |
| Each MCP server | MCP_DOMAIN, MONGO_URI, MCP_SERVICE_KEY |

Generate two distinct random secrets of at least 32 ASCII characters each.
Use URLs ending in /mcp for the three domains. Missing keys disable record
access. Existing /ready checks the original student database ping only.
It does not prove the other endpoints are configured. Container wiring and
live HTTP testing remain separate. No external services are called by the
offline tests.

## Cache and audit

Grant the academic and student MCP processes read/write access to
campus_sentinel.query_cache in addition to the Day 4 read permissions.
Scope entries by institution, user, role, student, term, section and offering.
Only complete attendance and academic summaries are cached (5 and 15 minutes).
The asOf timestamp is the original calculation time. Expired items are ignored
even before MongoDB TTL cleanup. Access is rechecked on hits. Increment
subject_offerings.sourceVersion after modifying a register or assessment to
invalidate affected summaries. The current synthetic source defaults to version 1.
Without a version update, external changes may take up to the TTL to appear.
Fee reads, search, trends and lists bypass this cache. Cache failures fall back
to the original source.

Authenticated records requests log actor, operation, IDs, outcome, request ID
and time. Search text, tokens and returned values are excluded. A failed audit
write blocks the response. Initial authentication failures are handled separately
by the Day 3 middleware. Disable query logging at any public reverse proxy
before using real records.

## Verification

Run these commands from the repository root with Node 24 and Python 3.12.

```sh
TEST_SOURCE=1 node --test backend/policy.test.mjs tests/records.test.mjs
python3 -m unittest discover -s tests -v
python3 -m unittest discover -s database
```

The contract test passes the actual Node-generated payloads to the Python
dispatcher and registered functions. It substitutes the network transport
and MongoDB. FastMCP discovery requires the Python dependencies.
