# Day 3 · Identity and access

This is a synthetic, single-instance demo. Use the GitHub Actions job for a
disposable deployment. No Docker installation on a developer Mac, Atlas
credentials, SMS provider, Groq key or registry login is needed for CI.

## Provisioning

On a fresh seed, the Python importer maps ERP students, faculty and administrators
to their college or employee IDs. Cashiers stay in the ERP. Guardians are deferred.
The small CI snapshot creates 225 accounts. The full fixture creates 2,505.
To refresh a complete snapshot in a seeded demo environment run
`docker compose --profile setup run --rm seed python /seed/provision.py`.
This refresh is explicit, not a continuous ERP listener. It preserves passwords,
disables removed accounts and clears their sessions. Never sync a partial ERP
snapshot. Resolve duplicate IDs before import.

## Frontend contract

Use JSON and the prefix /api/v1/auth. Login IDs are case insensitive.
The server determines the role. Do not send a role selector.

| Method and route | Input | Success |
| --- | --- | --- |
| POST /otp | loginId, purpose (activate or reset) | 202 generic acknowledgement |
| POST /password | loginId, purpose, code (six digit string), password | 204, then sign in |
| POST /login | loginId, password | 200 token, expiresIn seconds, role |
| GET /me | Bearer token | 200 loginId, sourceId, role |
| GET /students/:studentId | Bearer token, internal student ID | 200 minimal current profile |
| POST /logout | Bearer token | 204, session revoked |

Hold the token in memory. Send Authorization: Bearer followed by the token.
Do not persist it in browser storage. HTTP 400 denotes malformed inputs,
401 invalid credentials or expired session, 403 forbidden scope, 429 throttling.

Activation and reset consume the OTP together with the new password.
Passwords require at least 15 characters and at most 72 UTF-8 bytes.
A code expires in five minutes with five guesses and a one-minute resend
cooldown. The mock delivery file is private to the API container. For demo
student 24CSE001, a local operator can inspect it after a request using
`docker compose exec api cat /tmp/mock-sms/24CSE001`. Never log codes in CI.
JWT sessions last 15 minutes. Signing and OTP keys are ephemeral, so restart
requires new login and code requests. Reset revokes the old session version.
The traffic limit is shared behind the demo reverse proxy.

Only the minimal student profile endpoint is live in this implementation.
It checks current ERP enrollment, subject assignment, coordinator, mentor or
department head scope. Fee edits are excluded. Apply exact subject-level checks
and human approval again when implementing write tools. No real OTP delivery,
public registration, guardian access, or production deployment is enabled.

## Checks

The workflow builds the application, loads the small fixture and runs
tests/smoke.py and tests/auth_smoke.py against fresh containers. The latter
requires new demo accounts and must not run against a persistent database.
Offline checks with Python 3.12 and Node 24 are:

```sh
python3 -m unittest discover -s database
python3 database/check.py
TEST_SOURCE=1 node --test backend/policy.test.mjs
```
