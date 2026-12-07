# 4P Backend API

Node.js/Express API and PostgreSQL database for the 4P Media & Research Center
frontend.

## Setup

From this directory:

```powershell
npm install
Copy-Item .env.example .env
```

Set a valid PostgreSQL `DATABASE_URL` and unique JWT secrets in `.env`. Create
the database before running migrations. For local development, this script
creates the `admin` role and `4p_media` database that match
`DATABASE_URL=postgres://admin:admin123@localhost:5432/4p_media`. It is safe to
re-run. Never use these credentials in production.

```powershell
psql -U postgres -h localhost -f database/setup-local.sql
```

Then apply migrations, create the first Super Admin, and start the server:

```powershell
npm run migrate
npm run admin:create
npm run dev
```

The migration runner serializes deploys with a PostgreSQL advisory lock and
stores SHA-256 checksums. Existing migration records without checksums are
baselined from the checked-out SQL on the first run after this upgrade; thereafter
editing an applied migration stops the runner.

`npm run admin:create` securely prompts for the first Super Admin's name,
email, and password (password input is hidden; the password must be 12–72
characters, and you get three attempts). It only works after all database
migrations have been applied and refuses to create another initial Super Admin
if one already exists. Keep the credentials private; do not put the password in
commands, source code, or chat. Creating the account does not sign in or issue a
session; open the displayed sign-in URL and enter the credentials separately.

The admin sign-in screen supports password recovery. Requests use a generic
response to avoid revealing whether an email belongs to an account; reset links
are single-use, expire after 30 minutes, and reset all active sessions. Apply
`0045_password_reset_tokens.sql` with `npm run migrate` before deploying this
version. Production requires `FRONTEND_BASE_URL` to use HTTPS and requires
`EMAIL_SMTP_HOST` plus `EMAIL_FROM` so reset links can be delivered.

The server listens on port `4000` by default. `GET /health` checks that the
process is running; configure deployment readiness probes to use `GET /ready`,
which also verifies PostgreSQL connectivity.

## Search API

`GET /api/v1/search` searches all public content. Use `type` to search one
resource: `news`, `business`, `directory`, `jobs`, or `marketplace`.

Supported query parameters:

| Parameter | Purpose |
| --- | --- |
| `q` | Case-insensitive text search |
| `category` | Exact, case-insensitive category |
| `location` | Case-insensitive location substring |
| `employmentType` | Job employment-type filter |
| `experience` | Job experience filter |
| `minSalary`, `maxSalary` | Job salary bounds |
| `salary=negotiable` | Jobs with no published salary range |
| `page`, `limit` | Pagination; page size is capped at 50 |

Example:

```text
GET http://localhost:4000/api/v1/search?type=jobs&q=engineer&location=Kathmandu
```

Search returns only `published` records and excludes expired job and marketplace
listings. Content tables are created by migration `0005`; submission tables and
permissions are added by `0006`, with public submission fields added by `0007`.
Submitted content is pending review and only appears in search after staff
publishes it.

`GET /api/v1/modules/filter-options` returns the category, location, experience,
and employment-type values present in currently published, unexpired directory,
job, and marketplace records. The public filters and posting forms use these
values as suggestions; free-text entry remains available for new values.
Business-story categories use the active news categories returned by
`GET /api/v1/search/news/categories`.

Live cricket and football scores are disabled by default. Only enable them after
reviewing provider terms and plan limits: set `LIVE_SCORES_ENABLED=true` and
configure the required `APISPORTS_FOOTBALL_KEY` and/or `API_CRICKET_KEY`. The
server keeps provider keys private and refreshes each upstream feed every 15
minutes (about 96 calls per day per provider). Restart the server after changing
these settings.

Automatic deletion of published news is disabled by default. Set
`NEWS_RETENTION_DAYS` only after approving and documenting a retention policy;
expired rows and eligible uploaded media are permanently deleted.

## Submission and CRUD API

Public forms submit pending records:

| POST endpoint | Database table |
| --- | --- |
| `/api/v1/submissions/jobs` | `job_posts` |
| `/api/v1/submissions/marketplace` | `marketplace_listings` |
| `/api/v1/submissions/directory` | `directory_listings` |
| `/api/v1/submissions/research` | `research_requests` |
| `/api/v1/submissions/contact` | `contact_messages` |
| `/api/v1/submissions/newsletter` | `newsletter_subscribers` |

`POST /api/v1/submissions/news-tip` accepts a multipart form (`name`, `email`,
`phone`, `description`, and optional `attachment`). JPG, PNG, WebP, and PDF
attachments up to 10 MB are stored privately and linked to the resulting contact
message. Migration `0008` adds that file reference. Authorized staff can retrieve
an attachment with `GET /api/v1/submissions/contact/:id/attachment`; downloads
require the `leads.manage` permission.

Content management requires staff authentication and module permissions:

```text
GET/POST                /api/v1/content/:type
GET/PUT/PATCH/DELETE    /api/v1/content/:type/:id
GET                     /api/v1/submissions/:type
PATCH/DELETE            /api/v1/submissions/:type/:id
```

Content types are `news`, `business`, `directory`, `jobs`, and `marketplace`.
Submission types are `research`, `contact`, `newsletter`, `jobs`,
`marketplace`, and `directory`. Public submission schemas disallow publication status fields;
consent, salary negotiation, and marketplace price negotiation are persisted
with their submissions.
Free directory listings are created as pending and become public only after a
staff member with `directory.moderate` approves them in the Business Directory
dashboard. Migration `0014` records the submitter's listing consent.

## Users and account administration

Apply migration `0021_user_account_management.sql` with `npm run migrate`.
Business accounts have a `business_type` of `employer`, `seller`, or
`business_owner`; older business accounts are classified as business owners
until an administrator changes their type. Public accounts remain users, and
staff accounts are shown as admins.

Staff with `users.manage` can use the dashboard or these endpoints:

```text
GET   /api/v1/users?category=all&status=all&search=&page=1&limit=50
PATCH /api/v1/users/:userId/business-type   { "businessType": "employer" }
PATCH /api/v1/users/:userId/status          { "isActive": false }
PATCH /api/v1/users/:userId/password        { "temporaryPassword": "..." }
```

Deactivating an account and resetting its password revoke refresh sessions and
invalidate current access tokens. Password resets require a temporary password
of 12–72 characters. The last active Super Admin cannot be deactivated or
stripped of its Super Admin role.

## Tests

```powershell
npm test
```

The first four migrations provide the shared auth, roles, sessions, and upload
foundation. Searchable content is added by migration `0005`, submission management
by migration `0006`, and additional submission data fields by migration `0007`.
Visitor profiles and click/scroll-depth analytics are added by migration `0013`.
