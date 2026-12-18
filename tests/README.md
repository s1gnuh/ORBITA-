# Tests

Browser tests for ORBITA. They live apart from the app (own `package.json`), so
the app itself keeps its rule: no build step, no dependencies.

```
cd tests
npm install
npm test
```

- Needs Chrome or Edge installed. It is found automatically; otherwise set
  `BROWSER_PATH=/path/to/chrome`.
- Supabase is never contacted. `support.mjs` answers every request to the
  project URL from fixtures, serves the real app with the production CSP
  header from `vercel.json`, and records each request in `calls`, so a test can
  check what the app wrote.
- `pages.test.mjs` opens all 20 screens at 390 px: no console error, no CSP
  violation, no failed request, no horizontal overflow.
- `flows.test.mjs` clicks through the main student and admin flows.
- `unit.test.mjs` covers the spaced-repetition scheduler.

When a screen reads a new table or RPC, add a fixture to `support.mjs`; the
last test in `pages.test.mjs` fails with the name of whatever is missing.

GitHub Actions runs the same command on every push and pull request
(`.github/workflows/tests.yml`).
