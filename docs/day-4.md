# Day 4 · Read-only MCP tools

Run python-services/records.py once per domain with the dependencies in
requirements.txt. Each process serves Streamable HTTP at /mcp. Leave the ports
on a private network. The existing readiness tool stays on the students server.
No Docker or workflow changes are required for the offline tests.

| MCP_DOMAIN | Port | Tools |
| --- | --- | --- |
| students (default) | 8001 | get_student_profile, search_students, get_attendance_summary, get_attendance_trend, list_low_attendance |
| fees | 8002 | get_fee_summary, get_payment_history, list_pending_fees |
| academics | 8003 | get_student_marks, get_academic_summary, get_academic_trend |

## Day 5 integration contract

Set MONGO_URI with read access to college_erp and to sessions and users in
campus_sentinel. Use a randomly generated MCP_SERVICE_KEY of at least 32
characters. For each request the trusted gateway supplies x-campus-service
and x-campus-session (the server-verified Day 3 session UUID). Never take
these from chat arguments or incoming browser headers. Do not pass the
browser JWT, keys or session identifiers to an LLM. Keep internal traffic
on a trusted private link with TLS outside isolated development.

Without the key or a current session the tools reject access. Only database_ready
is exempt. Route wiring and secret distribution are pending. Use a separate
client context per user and request. Revalidate permissions before returning
cached data. Fees are live reads. No tool writes financial or academic records.

## Example fixture

For list_low_attendance supply section_id CSE-2024-A-5, subject_id CSE-501,
threshold 75. On the small fixture FAC011 may read this subject. STU0121
matches at 29/40, STU0122 is excluded at exactly 30/40, STU0123 is incomplete.
For individual tools use student_id, term_id (2026-1) and, for grades or
attendance, subject_id. Search accepts section_id and a literal query.
A section ID identifies a term. Searches return at most 50 matches.

Each response carries schemaVersion, success and metadata (request ID, UTC time,
domain). Success includes data and source record IDs. Failure includes an error
code. Display incomplete or missing values separately from zero. NO_DATA means
no source records. CONFLICT means inconsistent results. SCOPE_TOO_LARGE requires
narrower queries. A denial must never be retried with elevated privileges.

Current teachers can read assigned subject records. Coordinators and department
heads can inspect their current scopes. Mentors have profile access only unless
otherwise assigned. Students see only their own individual records. Teachers
cannot read fees. Only administrators can list section balances. The synthetic
assessment fixture assumes visible marks. Real ERP integration must check
publication state. Late and excused attendance remain unresolved until a
college policy is supplied. No backlogs or GPA are inferred from raw marks.

Run `python3 tests/test_mcp.py -v` at the repository root. The standard-library
tests use in-memory representations of the small ERP. Protocol discovery and
unauthenticated denial run when FastMCP is available. A real authenticated
HTTP call and MongoDB integration still need verification.
