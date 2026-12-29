# Day 7 · Week 1 validation

The single-college demo supports synthetic student, teacher and administrator
accounts. Account activation and recovery use a private mock SMS inbox.
The portal reads attendance, grades and fees through the records API.
Cashier updates remain external. AI, memory, approvals and record changes
remain outside the Week 1 implementation.

## Reproduce the offline checks

Use Node 24 and Python 3.12 from the repository root. The tests use generated
identities and in-memory records. They require no Groq, Atlas or SMS credentials.

```sh
TEST_SOURCE=1 node --test backend/policy.test.mjs tests/*.test.mjs
python3 -m unittest discover -s tests -v
python3 -m unittest discover -s database
python3 database/check.py
```

The Day 7 adapter runs the portal request helper, records handlers, Python
dispatcher and registered functions. It substitutes HTTP transport, verified
identity, MongoDB and audit storage. It does not exercise JWT verification,
browser rendering or real network traffic. The CI contracts job includes
FastMCP discovery. The local test skips discovery if FastMCP is unavailable.

For the full synthetic export, follow [the fixture guide](week-one.md).
Validation on 29 December 2026 covered 2,130,116 documents in 22 source
collections. The small generator produced 141,916 documents.

## Checks for a connected demo

Use fresh synthetic accounts in an isolated environment. Follow the
[authentication guide](day-3.md) and [service configuration](day-5.md).
The original connectivity stack does not wire every records domain.
The status page only checks Express and a student-service database ping.

| Scenario | Expected result |
| --- | --- |
| Student 24CSE001, term 2026-1, subject CSE-501 | 29 of 40 classes present, 72.5%. Peer records and class search denied. |
| Teacher FAC011, section CSE-2024-A-5 | CSE-501 available. No fee data. CSE-502 denied for this section. |
| Attendance below 75% | STU0121 flagged. STU0122 at exactly 75% excluded. STU0123 unresolved. |
| Administrator ADM001 | STU0122 owes ₹15,000 in the original fixture. Missing invoices appear separately when the fixture omits one. |
| Academic service timeout | Attendance stays visible. Academic results show unavailable. |
| Incorrect internal service credentials | Request denied. The portal keeps the active user session. |
| Revoked session | Sign-in required. No summary is returned. |

## Remaining verification

Run the production builds, backend HTTP tests, mock activation and recovery
smoke tests and browser checks at mobile and desktop widths before a connected
demo. Verify all three MCP services with disposable MongoDB. Review deployment
logging and real identity delivery before considering any real college data.
No live credentials are needed for the offline suite.
