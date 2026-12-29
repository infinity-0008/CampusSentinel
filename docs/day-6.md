# Day 6 · College portal

The React portal opens at `/`. The original diagnostic screen remains at
`/status`. The Obsidian design was recreated from the Stitch screens.
Use the synthetic identities and mock SMS procedure in [Day 3](day-3.md).
A reload clears the in-memory token. The API assigns each account one role.

| Account | Available views |
| --- | --- |
| Student | Own attendance by month, assessment scores, term balance and payments |
| Faculty | Assigned sections and subjects, student search and low attendance |
| Administrator | All active sections, student records and pending fees |

GET `/api/v1/auth/workspace` returns the active term, available section and subject
IDs, and row density. The records services still authorize each read. Mentoring
alone does not grant access to an entire section. PUT `/api/v1/auth/density`
accepts JSON with a density of compact or comfortable. It sets a 30-day
browser preference shared across sign-ins. No identity goes in that cookie.

## Development

Use Node 24 in a development environment with dependencies installed separately
at the root, backend and frontend. The root package provides Prettier.
Run `npm run dev:api` and `npm run dev:web` in separate terminals. Nodemon
rebuilds the TypeScript API on changes and reads backend/.env if available.
Vite proxies /api to port 3000. The [Day 5](day-5.md) gateway, database and
three MCP domains are required for records. The original Compose setup alone
does not provide that full stack. AI, approval workflows and writes are deferred.

Run `npm run format:check` to check formatting and `npm run format` to apply it.
Run `npm --prefix frontend run build` for the production web build.
Offline checks from the repository root use the following commands.

```sh
TEST_SOURCE=1 node --test backend/policy.test.mjs tests/*.test.mjs
python3 -m unittest discover -s tests
python3 -m unittest discover -s database
```

The existing disposable-environment auth smoke test now checks the workspace
and preference cookie. It changes mock accounts. Never run it on live data.
