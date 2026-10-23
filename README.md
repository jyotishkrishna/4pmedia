# 4P Media & Research Center

A news, business directory, jobs, marketplace and advertising platform. The
repository contains a static frontend and a Node.js/Express API backed by
PostgreSQL. The API also serves the frontend, so the public site and staff
dashboard use clean URLs.

## Quick links

| What | URL / path |
| --- | --- |
| Public website | `http://localhost:4000/` |
| Staff dashboard | `http://localhost:4000/admin` |
| Payment result page | `http://localhost:4000/payment-result` |
| API base | `http://localhost:4000/api/v1` |
| API health check | `http://localhost:4000/health` |
| Backend environment file | `backend/.env` |
| Environment template | `backend/.env.example` |
| Frontend entry page | `frontend/index.html` |
| Staff dashboard page | `frontend/admin.html` |

> The clean URLs are the recommended links. The homepage sections also have
> their own paths, for example `http://localhost:4000/news`,
> `/business`, `/directory`, `/jobs`, `/marketplace`, `/track`, `/research`,
> `/tv`, `/about`, `/contact`, `/advertise` and `/services`.
>
> Legacy links such as `/index.html`, `/admin.html` and any old `/frontend/...`
> path automatically redirect to clean URLs. Never open the site through
> `file://` or serve the project root folder; that is what produces
> `/frontend/...` in the address bar.

---

## 1. Quick start

### Requirements

- Node.js 20 or newer (`node --version`)
- PostgreSQL 13 or newer (`psql --version`)
- npm (installed with Node.js)

### Steps

```powershell
# 1. Go to the backend folder
cd backend

# 2. Install dependencies from the lockfile
npm ci

# 3. Create your local environment file
Copy-Item .env.example .env

# 4. Edit backend/.env and set DATABASE_URL, JWT_ACCESS_SECRET
#    and JWT_REFRESH_SECRET (see the credentials section below)

# 5. Create the database tables
npm run migrate

# 6. Create the first Super Admin (asks for name, email and password)
npm run admin:create

# 7. Start the API and the website
npm run dev
```

Open `http://localhost:4000/`. Sign in to the dashboard at
`http://localhost:4000/admin` using the Super Admin account you created in
step 6.

---

## 2. Project paths

All paths below are relative to the project root (`4pnews/`).

### Frontend

| Path | Purpose |
| --- | --- |
| `frontend/index.html` | Public website |
| `frontend/admin.html` | Staff dashboard |
| `frontend/payment-result.html` | Payment success/failure result page |
| `frontend/assets/css/styles.css` | Public website styles |
| `frontend/assets/css/admin.css` | Dashboard styles |
| `frontend/assets/images/4p-logo.png` | Site logo |
| `frontend/assets/js/config.js` | Resolves the API base URL for the browser |
| `frontend/assets/js/main.js` | Public website behaviour |
| `frontend/assets/js/admin.js` | Dashboard behaviour |
| `frontend/assets/js/payment-result.js` | Payment result page behaviour |

### Backend

| Path | Purpose |
| --- | --- |
| `backend/.env` | Local secrets and configuration (**never commit**) |
| `backend/.env.example` | Template listing every environment variable |
| `backend/config/app.config.json` | Upload modules, file types, size limits and auth defaults |
| `backend/package.json` | Backend scripts and dependencies |
| `backend/src/server.js` | Server entry point and scheduled background jobs |
| `backend/src/app.js` | Express app, API routes, static frontend and clean URLs |
| `backend/src/routes/` | API route definitions |
| `backend/src/controllers/` | Request handlers |
| `backend/src/services/` | Business logic (payments, email, AI, storage, search) |
| `backend/src/db/` | Database queries and repositories |
| `backend/src/validators/` | Request validation schemas |
| `backend/src/middleware/` | Authentication, permissions and error handling |
| `backend/database/migrations/` | PostgreSQL schema migrations (`0001` to `0028`) |
| `backend/scripts/migrate.js` | Applies all pending migrations |
| `backend/scripts/create-admin.js` | Creates the first Super Admin |
| `backend/storage/uploads/` | Local uploaded files (`STORAGE_DRIVER=local`) |
| `backend/storage/backups/` | Database backup files created from the dashboard |
| `backend/tests/` | Backend unit tests |

### Useful commands

Run these from `backend/`:

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the API with automatic restart on file changes |
| `npm start` | Starts the API normally |
| `npm run migrate` | Applies pending database migrations |
| `npm run admin:create` | Creates the first Super Admin |
| `npm test` | Runs the backend test suite |

---

## 3. Credentials and configuration

All backend credentials live in **`backend/.env`**. Start from the template:

```powershell
Copy-Item backend/.env.example backend/.env
```

`backend/.env` is ignored by git. Never commit real passwords, JWT secrets,
merchant keys, SMTP passwords or API keys. Use the environment variables of
your hosting provider (or a secrets manager) in production.

### 3.1 Required settings

| Variable | Required | Example / default | Where to get it |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `development` | Use `production` on a live server |
| `PORT` | No | `4000` | Any free TCP port |
| `DATABASE_URL` | Yes | `postgres://4p_user:changeme@localhost:5432/4p_media` | The PostgreSQL connection string you create below |
| `JWT_ACCESS_SECRET` | Yes | random 48+ characters | Generate with the command below |
| `JWT_REFRESH_SECRET` | Yes | random 48+ characters (different from the access secret) | Generate with the command below |
| `CORS_ORIGINS` | Production only | `http://localhost:5500,http://127.0.0.1:5500` | Comma-separated frontend origin(s) |

Generate strong JWT secrets (run twice, use one value for each variable):

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Production refuses to start unless:

- `DATABASE_URL` is set explicitly.
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` are not the bundled development
  defaults and are at least 32 characters each.
- `CORS_ORIGINS` lists at least one allowed origin.

### 3.2 Database credentials

Create the PostgreSQL role and database with your own password, then put the
same values in `DATABASE_URL`.

```sql
CREATE USER 4p_user WITH PASSWORD 'choose-a-strong-password';
CREATE DATABASE 4p_media OWNER 4p_user;
```

Example `backend/.env` line:

```text
DATABASE_URL=postgres://4p_user:choose-a-strong-password@localhost:5432/4p_media
```

A database superuser or the `4p_user` role must be able to create tables and
indexes because `npm run migrate` applies the SQL files in
`backend/database/migrations/`.

### 3.3 Admin dashboard login

There are no built-in default admin credentials. The first Super Admin is
created once with:

```powershell
cd backend
npm run admin:create
```

The command asks for the admin's name, email and password directly in the
terminal. The password is not displayed while typing. After it succeeds, sign in
at `http://localhost:4000/admin`. Running the command again will not create a
second initial Super Admin while one already exists.

### 3.4 Public URLs and payments

| Variable | Default (development) | Purpose |
| --- | --- | --- |
| `FRONTEND_BASE_URL` | `http://localhost:5500` | Public site URL used after payment redirects |
| `PUBLIC_API_BASE_URL` | `http://localhost:4000/api/v1` | Public API URL used by eSewa/Khalti callbacks |
| `ESEWA_PRODUCT_CODE` | `EPAYTEST` (test) | eSewa merchant product code |
| `ESEWA_SECRET_KEY` | eSewa test secret | eSewa merchant secret key |
| `ESEWA_ENVIRONMENT` | `test` | `test` or `live` |
| `KHALTI_SECRET_KEY` | empty | Khalti merchant secret key |
| `KHALTI_ENVIRONMENT` | `test` | `test` or `live` |

How to get these:

- **eSewa:** register a merchant account at <https://esewa.com.np>, then copy
  the product code and secret key from the merchant panel. The example
  `EPAYTEST` values are only for eSewa's sandbox.
- **Khalti:** register at <https://khalti.com>, then copy the secret key from
  the merchant dashboard.
- Use the credentials that belong to the selected environment (`test` or
  `live`). In production set both public URLs to the real HTTPS domain.
- After editing `.env`, restart the API, then enable the provider in
  **Admin -> Payments & Premium**.

Gateway secrets stay on the server and are never returned by settings APIs.
Callbacks are verified server-to-server before a payment is marked successful.
Refund entries in the dashboard are accounting records only; issue the actual
refund in the provider portal.

### 3.5 Email / SMTP

Used for staff notifications, submission confirmations and premium renewal
reminders.

| Variable | Example | Purpose |
| --- | --- | --- |
| `EMAIL_SMTP_HOST` | `smtp.gmail.com` | SMTP server hostname |
| `EMAIL_SMTP_PORT` | `587` | `587` for STARTTLS, `465` for implicit TLS |
| `EMAIL_SMTP_SECURE` | `false` | `true` only with port `465` |
| `EMAIL_SMTP_USER` | `you@example.com` | SMTP username / mailbox |
| `EMAIL_SMTP_PASSWORD` | app password | SMTP password or provider app password |
| `EMAIL_FROM` | `4P Media <you@example.com>` | Sender address shown to recipients |
| `NOTIFY_EMAIL` | `office@example.com` | Optional inbox that receives staff notification copies |

Use an app-specific password when your email provider requires one. If
`EMAIL_SMTP_USER` and `EMAIL_SMTP_PASSWORD` are set, they must be set together.

### 3.6 Premium directory settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `PREMIUM_DIRECTORY_AMOUNT` | empty | Premium listing fee in NPR (blank means "office will confirm") |
| `PREMIUM_DIRECTORY_DURATION_MONTHS` | `12` | Listing duration in months (1-120) |
| `PREMIUM_DIRECTORY_WALLET_NUMBER` | `9843769474` | eSewa/Khalti wallet number shown to applicants |

Premium listings use manual eSewa/Khalti wallet transfers, not an automated
merchant checkout. Staff verify the transfer in **Admin -> Payments & Premium**
and then approve the listing in **Business Listing Approvals**.

### 3.7 AI News Desk

| Variable | Default | Purpose |
| --- | --- | --- |
| `AI_PROVIDER` | `none` | `none`, `openai`, `gemini` or `ollama` |
| `AI_API_KEY` | empty | Provider API key |
| `AI_BASE_URL` | provider default | Optional custom OpenAI-compatible endpoint |
| `AI_MODEL` | provider default | Model name, for example `gpt-4o-mini` |
| `AI_TIMEOUT_MS` | `30000` | Request timeout in milliseconds (1000-180000) |
| `AI_TEMPERATURE` | `0.4` | Model temperature (0-2) |

`AI_PROVIDER=none` still works: it uses a deterministic offline analyzer so the
collection and review queue can be tested without any API key. To use a live
model, get a key from OpenAI, OpenRouter, Groq, Google Gemini or a local Ollama
installation and set `AI_BASE_URL` only when the provider needs a custom URL.

### 3.8 News collection pipeline

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEWS_PIPELINE_ENABLED` | `true` | Enables automatic RSS/API polling |
| `NEWS_PIPELINE_INTERVAL_MS` | `60000` | Poll interval (minimum 10000) |
| `NEWS_FETCH_TIMEOUT_MS` | `15000` | Feed request timeout (1000-60000) |
| `NEWS_MAX_ITEMS_PER_FETCH` | `40` | Maximum items read per source (1-200) |

### 3.9 File storage

| Variable | Default | Purpose |
| --- | --- | --- |
| `STORAGE_DRIVER` | `local` | `local` stores files on disk; `s3` is not implemented yet |
| `STORAGE_LOCAL_ROOT` | `storage/uploads` | Local upload folder, relative to `backend/` |
| `STORAGE_PUBLIC_BASE_URL` | `http://localhost:4000/files` | Public URL prefix for uploaded files |
| `S3_BUCKET` | empty | S3 bucket name |
| `S3_REGION` | empty | S3 region |
| `S3_ACCESS_KEY_ID` | empty | S3 access key |
| `S3_SECRET_ACCESS_KEY` | empty | S3 secret key |
| `S3_PUBLIC_BASE_URL` | empty | Public S3/CDN URL |

The S3 driver is a placeholder and returns an error until implemented in
`backend/src/services/storage/s3Driver.js`. Use `STORAGE_DRIVER=local` for now.

### 3.10 Reverse proxy

| Variable | Default | Purpose |
| --- | --- | --- |
| `TRUST_PROXY` | `1` in production, disabled otherwise | Number of trusted proxy hops |

Set this when the API runs behind nginx, Caddy, Cloudflare or a load balancer so
rate limits use the real client IP.

### 3.11 Upload rules and staff permissions

`backend/config/app.config.json` defines the upload modules (`news`, `ads`,
`directory`, `jobs`, `buysell`, `avatars`, `submissions`, `media`), allowed
MIME types, maximum sizes and which permission is required to upload.

Staff permission keys used by the API:

| Permission | Allows |
| --- | --- |
| `news.edit` / `news.review` / `news.publish` | Edit, review and publish news |
| `sources.manage` | Manage AI News Desk sources |
| `leads.manage` | Applications, enquiries, visitor profiles and directory analytics |
| `users.manage` | Users, invitations and role assignment |
| `media.manage` | Media Library uploads, replacement and deletion |
| `ads.manage` / `ads.view` | Advertising management and reporting |
| `directory.moderate` / `jobs.moderate` / `buysell.moderate` | Moderate listings |
| `newsletter.manage` | Newsletter subscribers |
| `research.manage` | Research requests |
| `payments.manage` / `payments.view` | Payments and receipts |
| `premium.manage` / `premium.view` | Premium directory billing |
| `analytics.view` | Analytics reports |
| `security.manage` / `settings.manage` | Security, sessions and settings |

---

## 4. Database setup and migrations

1. Install PostgreSQL and start the service.
2. Create the role and database (see 3.2).
3. Set `DATABASE_URL` in `backend/.env`.
4. Apply every migration:

```powershell
cd backend
npm run migrate
```

The migration runner reads the SQL files in `backend/database/migrations/` in
order and records applied files, so it is safe to run repeatedly.

5. Create the first Super Admin:

```powershell
npm run admin:create
```

### Backup and restore

Database backups created from **Admin -> Security** are written to
`backend/storage/backups/` and can be downloaded from the dashboard. Creating
and restoring backups requires `pg_dump` and `psql` to be installed and
available on the server's `PATH`.

---

## 5. Running the application

### Recommended: one server

```powershell
cd backend
npm run dev
```

The backend serves both the API and the frontend:

- `http://localhost:4000/` public website
- `http://localhost:4000/news`, `/directory`, `/jobs`, ... homepage sections
- `http://localhost:4000/admin` staff dashboard
- `http://localhost:4000/payment-result` payment result page
- `http://localhost:4000/health` health check

The browser resolves the API from the same origin automatically. Section links
update the address bar to clean paths instead of `/#news`. Legacy `.html` links
and old `/frontend/...` links redirect to the clean URLs.

### Optional: separate static frontend server

For frontend-only editing you can serve the `frontend` folder itself (not the
project root) on port `5500`:

```powershell
# from the project root
python -m http.server 5500 --directory frontend
```

Then open `http://localhost:5500/`. Do not run the server from the project root;
that would expose `http://localhost:5500/frontend/` and break clean URLs.

`frontend/assets/js/config.js` falls back to `http://localhost:4000/api/v1` on a
local port other than `4000`. Keep `http://localhost:5500` and
`http://127.0.0.1:5500` in `CORS_ORIGINS`, and keep the backend running.

> Python's static server has no SPA fallback, so deep links such as
> `http://localhost:5500/directory` only work when the backend or a production
> server serves the frontend. The homepage and normal link navigation still
> work.

### Deploy at 4pmedia.net (clean paths)

To get URLs like `https://4pmedia.net/` and `https://4pmedia.net/directory`,
make the domain root serve the frontend. The easiest option is to proxy the
whole domain to the Node backend, which already serves the frontend, API and
uploads from the same origin:

```nginx
server {
    listen 80;
    server_name 4pmedia.net www.4pmedia.net;

    location / {
        proxy_pass         http://127.0.0.1:4000;
        proxy_set_header   Host              $host;
        proxy_set_header   X-Real-IP         $remote_addr;
        proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
    }
}
```

Then add HTTPS with Certbot or your hosting panel and set these in
`backend/.env`:

```text
NODE_ENV=production
FRONTEND_BASE_URL=https://4pmedia.net
PUBLIC_API_BASE_URL=https://4pmedia.net/api/v1
CORS_ORIGINS=https://4pmedia.net,https://www.4pmedia.net
TRUST_PROXY=1
```

Restart the backend after changing `.env`. Do not deploy the frontend under a
`/frontend/` subfolder; the web root must be the site root.

The backend versions CSS/JS URLs with a content hash and sends HTML with
`Cache-Control: no-store`, so every deploy is picked up without asking visitors
to hard-refresh. Restart the backend after uploading changed frontend files. If
a CDN or host serves `frontend/` directly (bypassing Node), bump the `?v=` value
in the HTML files as part of that deployment.

If your host serves static files directly instead of proxying to Node, set the
document root to the `frontend/` folder and add the rules below. The first rule
strips trailing slashes so relative asset links keep working:

```nginx
root /var/www/4pnews/frontend;

location ~ ^/(news|business|directory|jobs|marketplace|track|research|tv|about|contact|advertise|services)/+$ {
    return 301 /$1;
}

location / {
    try_files $uri $uri/ /index.html;
}

location /api/ {
    proxy_pass http://127.0.0.1:4000/api/;
}

location /files/ {
    proxy_pass http://127.0.0.1:4000/files/;
}
```

For Apache/cPanel with `mod_rewrite`, put this in `frontend/.htaccess` and proxy
`/api` and `/files` to the Node backend through the hosting panel:

```apache
RewriteEngine On
RewriteCond %{REQUEST_FILENAME} !-f
RewriteCond %{REQUEST_FILENAME} !-d
RewriteRule ^ index.html [L]
```

### Run backend tests

```powershell
cd backend
npm test
```

---

## 6. Features and API areas

### Public website

The homepage includes news, business directory, jobs, buy and sell, advertising,
contact and service enquiry forms. Public forms create pending database records;
content only appears in search after staff approval and publishing.

### Staff dashboard

The dashboard includes news editorial workflow and scheduled publishing, AI News
Desk, job and marketplace moderation, applications and enquiries, business
listing approvals, payments and premium renewals, advertising, analytics, media
library, users and roles, and security tools.

Scheduled news is published by the backend every 30 seconds while it is running.

### Payments, premium and advertising

Payment records, status updates, printable receipts, refund records, premium
activation/expiry and manual renewals are managed in the dashboard.
Subscriptions can use eSewa ePay v2 or Khalti KPG-2 after the provider is
configured and enabled.

Advertising supports 14 placements, uploaded JPG/PNG/WebP/GIF creatives (up to
5 MB) or HTTPS HTML5 creative URLs, schedules, device targeting, approval,
metrics and CSV reports. Uploaded HTML/ZIP files are not accepted.

### Analytics, media and roles

First-party analytics counts page views, visitors, clicks, scroll depth,
news/directory result clicks, contact clicks and premium conversions. Staff can
export CSV reports. The Media Library supports image, video, logo and document
uploads with search, replacement and deletion.

### AI News Desk

```text
Sources -> RSS / API / Webhook -> News Collection System -> duplicate removal
        -> AI analysis -> Nepali summary / rewrite -> category + tags
        -> 4P Editorial Dashboard -> Editor approve -> Publish | Reject / Edit
```

Routes:

```text
POST                    /api/v1/news-pipeline/collect
GET/POST                /api/v1/news-pipeline/sources
PATCH/DELETE            /api/v1/news-pipeline/sources/:id
POST                    /api/v1/news-pipeline/sources/:id/collect
POST                    /api/v1/news-pipeline/sources/:id/token
GET                     /api/v1/news-pipeline/ingestions
GET/PATCH               /api/v1/news-pipeline/ingestions/:id
POST                    /api/v1/news-pipeline/ingestions/:id/analyze
POST                    /api/v1/news-pipeline/ingestions/:id/review
POST                    /api/v1/news-pipeline/ingestions/:id/reject
POST                    /api/v1/news-pipeline/ingestions/:id/convert
POST                    /api/v1/news-pipeline/drafts
POST                    /api/v1/news-pipeline/webhook/:token
```

### Search

The global search and the News, Business, Directory, Jobs and Buy & Sell search
forms call `GET /api/v1/search`. Filters and pagination run against PostgreSQL.
Only published, non-expired content is returned.

### Database-backed submissions

| Frontend form | API | Database |
| --- | --- | --- |
| Vacancy submission | `POST /api/v1/submissions/jobs` | `job_posts` |
| Buy & Sell submission | `POST /api/v1/submissions/marketplace` | `marketplace_listings` |
| Research request | `POST /api/v1/submissions/research` | `research_requests` |
| Contact message | `POST /api/v1/submissions/contact` | `contact_messages` |
| Service enquiry + optional attachment | `POST /api/v1/submissions/service-enquiry` | `contact_messages` + `files` |
| Newsletter signup | `POST /api/v1/submissions/newsletter` | `newsletter_subscribers` |
| News tip + optional attachment | `POST /api/v1/submissions/news-tip` | `contact_messages` + `files` |
| Job application + optional CV | `POST /api/v1/submissions/job-application` | `job_applications` + `files` |
| Buy request | `POST /api/v1/submissions/buy-request` | `buy_requests` |

Public submissions cannot set their own publication status. Applicants track
their status with a reference code and email at `POST /api/v1/track`.

---

## 7. Troubleshooting

| Symptom | What to check |
| --- | --- |
| `ECONNREFUSED` for the database | PostgreSQL is running and `DATABASE_URL` host, port, user, password and database name are correct |
| `Missing required environment variable` | `backend/.env` exists and contains the named variable |
| Production refuses to start | Set `DATABASE_URL`, strong JWT secrets (32+ characters) and `CORS_ORIGINS` |
| Dashboard login fails | Run `npm run migrate` and `npm run admin:create`, then check the email and password |
| Page has no CSS or JavaScript | Start the app from the backend (`http://localhost:4000/`) or serve the `frontend/` folder itself, not its parent folder |
| URL shows `/frontend/`, `file://` or `C:/...` | Serve the site from the backend (`http://localhost:4000/`) or run the static server with `--directory frontend`, and open the site root (`/`) |
| Deep link like `/directory` returns 404 | Use the backend or a production server with `try_files ... /index.html`; Python's basic static server has no SPA fallback |
| API calls fail on port `5500` | Backend is running on port `4000`; add `http://localhost:5500` to `CORS_ORIGINS` |
| Old CSS/JS still appears after an update | Restart the backend so it recomputes the asset hash, then reload once; HTML is `no-store` and versioned assets are immutable |
| Old CSS/JS still appears when serving `frontend/` directly | Increase `?v=` on the CSS/JS links in the HTML or purge the host/CDN cache |
| Uploaded images return 404 | Keep `STORAGE_DRIVER=local`, confirm `backend/storage/uploads/` exists and is writable, and check `STORAGE_PUBLIC_BASE_URL` |
| Email is not delivered | Fill all SMTP values, use an app password, and use port `465` with `EMAIL_SMTP_SECURE=true` or port `587` with `false` |
| Payment provider is not available | Set merchant credentials, restart the API, then enable the provider in Admin -> Payments & Premium |
| Port `4000` is already in use | Stop the other process or change `PORT` in `backend/.env` |
| `pg_dump`/`psql` not found | Install the PostgreSQL client tools and add them to `PATH` |

---

## 8. Security checklist

- Never commit `backend/.env`, API keys, SMTP passwords or merchant secrets.
- Use different, random JWT secrets for access and refresh tokens.
- Use HTTPS for the public site and API in production.
- Set `NODE_ENV=production` and list only real origins in `CORS_ORIGINS`.
- Run `cd backend && npm audit` after dependency changes; the current lockfile reports 0 vulnerabilities.
- Keep `psql`, `pg_dump` and database backups restricted to trusted staff.
- Rotate any credential immediately if it was exposed.
- Review staff permissions in Admin -> Users & Accounts regularly.
