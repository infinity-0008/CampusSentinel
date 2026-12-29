# CampusSentinel week one

Single-college teaching demo, five B.Tech departments and configurable academic rules.
The fixture is fictional and does not implement an official university syllabus.
Use React, TypeScript, Vite and Tailwind for the client, Express for the public
REST API under /api/v1, FastAPI and FastMCP internally, and local MongoDB.
Budget is zero. Use synthetic identities and mock SMS only.

## Day 2 dataset

Run from the repository root with Python 3.12. The generator uses a fixed seed.
The full compressed file contains one [collection, document] pair per line.
Use a new output path for each export. Existing files are protected.

```sh
python3 database/check.py
mkdir -p .generated
python3 database/generate.py .generated/college.jsonl.gz
python3 database/check.py .generated/college.jsonl.gz
```

The small validation covers 120 students. The full demo has 2,400 students,
100 faculty, five administrators and four external cashiers. It covers four
admission batches from 2023 to 2026, with all modeled semesters through the
2026 odd term. There are 40 current sections, 160 including history.
All students follow regular progression. Course titles and marks are synthetic.
Dates use ISO calendar dates in Asia/Kolkata. Amounts are integer paise.
Mock mobile references are deliberately non-routable.

## Bootstrap a new local MongoDB

Docker Compose v2 is required. Allow several GB of free space for images,
documents and indexes. Do not connect this unauthenticated demo to real records.

```sh
docker compose config --quiet
docker compose --profile setup run --build --rm seed
docker compose up --build -d
python3 tests/smoke.py
```

The seed service streams from the same generator, independent of the export.
It checks for existing target collections before creating either schema and
verifies counts after loading. It never drops or replaces data. Run only once
in an empty development environment. On interrupted setup, inspect the logs
and use a fresh isolated Compose project name with -p for a clean test.
The smoke test checks connectivity only.

- college_erp owns the 22 simulated source collections, including faculty,
  academic periods, assignments, lecture registers, marks and cashier payments.
- campus_sentinel starts with seven empty collections for login, sessions,
  mock OTP, responsibilities, scoped cache, audit and approvals. Authentication
  provisioning belongs to Day 3. No institutional passwords are imported.
- database/schema.py defines required fields, BSON types, compound indexes
  and expiry indexes. Check expiry and permissions in application code on
  every read. Cache only reusable scoped summaries. Query fees directly.
  Redis, live SMS, hosted deployment and expansion modules are deferred.

## Repeatable test cases

For offering CSE-2024-A-5-CSE-501, use a strict threshold below 75%.

| Student | Expected result |
| --- | --- |
| STU0121 | 29/40, below threshold |
| STU0122 | 30/40, excluded at exactly 75% |
| STU0123 | Three pending entries, report incomplete |

Invoice STU0122-2026-1 should have INR 15,000 remaining. Compute from
the invoice and posted payments. These IDs are independent of Stitch mockups.

## Remaining implementation

3. Provision one role per account from authoritative records. Use college or
   employee ID, mock registered mobile OTP activation and recovery, scoped
   academic assignments, denied access tests and no public registration.
4. Add student, fee and academic tools with validated inputs and cited outputs.
5. Integrate endpoints, OpenAPI, approval checks, audit and cache invalidation.
   Teachers and administrators need appropriate assignments for changes.
   Require human approval for AI writes. Cashiers update the ERP exclusively.
6. Implement the approved Stitch records and login views. AI, memory,
   LangGraph and policy retrieval follow in Week 2.
7. Run Pytest, Jest, Supertest and full-stack acceptance checks, including
   unauthorized records and service failures. Choose hosting before the demo.
