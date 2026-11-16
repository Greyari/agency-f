# E2E tests (Playwright)

These specs drive the real SPA against a real API. They create and delete rows, so they must run against an
**isolated SQLite database — never the demo or production PostgreSQL.** `E2eFixtureSeeder` (backend) refuses to run
on anything but SQLite for the same reason.

## 1. Start an isolated API (backend repo)

```bash
cd agency-backend-laravel

# Throw-away database + deterministic secrets. Process env wins over .env, so .env is never read for these.
export DB_CONNECTION=sqlite DB_DATABASE="$PWD/storage/e2e.sqlite" DB_URL=
export APP_ENV=local APP_DEBUG=true APP_KEY="base64:$(printf 'e2e-key-agency-01234567890123456' | base64)"
export SESSION_DRIVER=array CACHE_STORE=database QUEUE_CONNECTION=sync MAIL_MAILER=log BCRYPT_ROUNDS=4
export PASSPORT_PASSWORD_CLIENT_ID=0199aaaa-0000-7000-8000-000000000001
export PASSPORT_PASSWORD_CLIENT_SECRET=e2e-secret-not-real
export SEED_USER_PASSWORD='choose-a-test-password'
# The API allows 60 requests a minute per user. The suite shares one session per role and fires far more,
# so without this the lists answer 429 and specs fail with "Could not load…" (seen 2026-10-26).
export API_RATE_LIMIT_PER_MINUTE=100000

touch "$DB_DATABASE"
php artisan migrate --force
php artisan db:seed --force                              # admin/ops/finance/pr @agency.local + categories
php artisan agency:ensure-passport-client
php artisan db:seed --class=E2eFixtureSeeder --force     # 1,500 clients, 1,200 vessels, 400 job orders (E2E_CLIENTS, E2E_VESSELS and E2E_JOB_ORDERS change the counts)
php -S 127.0.0.1:8005 -t public                          # enable opcache in php.ini, or every request costs ~0.7 s
```

`storage/e2e.sqlite` is untracked (`storage/` is ignored). Delete it to start over, and always start from a fresh file when you move to a build that has B3: its migration renames port_calls to job_orders.

B6 (invoices rebuilt on the job sheet) needs a fresh file too: its migration refuses a SQLite file that already holds invoices. Start the API with `php -c <php.ini with pdo_sqlite> -S 127.0.0.1:8005 -t public`, and stop both servers and delete `storage/e2e.sqlite` when you are done.

## 2. Start the SPA (this repo)

```bash
VITE_API_PROXY=http://127.0.0.1:8005 npm run dev -- --host 127.0.0.1    # http://127.0.0.1:5177
```

## 3. Run

```bash
E2E_PASSWORD='choose-a-test-password' npm run e2e                 # everything (desktop + @touch on a tablet profile)
E2E_PASSWORD=... npx playwright test e2e/dialog-select.spec.ts    # one file
```

`E2E_PASSWORD` must equal the `SEED_USER_PASSWORD` used to seed. `E2E_BASE_URL` overrides `http://127.0.0.1:5177`.

## Notes

- `invoice-journey.spec.ts` is two serial journeys plus the list: run the whole file, because each step uses what the one before it made (a single test picked with `-g` starts without that state). It sets the company profile and a default USD bank account itself, through the API, as Admin.
- `format-locale.spec.ts` opens its own `id-ID` browser context (the interface stays English) to prove amounts read `1.234,50` there; every other spec runs in en-US.
- `support/job-sheet.ts` holds what the job sheet and invoice specs share: creating a job order, adding items through the API, and driving the item dialogs.

- `global-setup.ts` signs each seeded role in once and saves `e2e/.auth/<Role>.json` (git-ignored).
- `support/test.ts` provides `as('Admin')`: one signed-in page per role per worker. Creating a Chromium page can take
  15-20 s on slow Windows machines, so pages are reused; every spec starts with `page.goto()`. A spec that signs out,
  revokes tokens or changes the user must create its own context with `browser.newContext()`.
- Clicks that must pass through an open Radix layer use `page.mouse` / `page.touchscreen`: `locator.click()` refuses to
  click an element that is covered, which hides exactly the bug class these specs guard against.
