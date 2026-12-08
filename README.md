# 4P Media & Research Center

The website and staff dashboard for **4P Media & Research Center**: news, a
business directory, jobs, buy & sell, research requests, advertising and paid
premium listings, all in one place, in Nepali and English.

This guide is written so that **anyone can follow it, even without programming
experience**. Technical details for developers are at the end
([section 10](#10-for-developers)).

---

## Contents

1. [What this project does](#1-what-this-project-does)
2. [How it works (the big picture)](#2-how-it-works-the-big-picture)
3. [What is in each folder](#3-what-is-in-each-folder)
4. [First-time setup (step by step)](#4-first-time-setup-step-by-step)
5. [Everyday tasks](#5-everyday-tasks)
6. [The settings file (`.env`) explained](#6-the-settings-file-env-explained)
7. [Putting the site online (going live)](#7-putting-the-site-online-going-live)
8. [Something is not working?](#8-something-is-not-working)
9. [Safety rules](#9-safety-rules)
10. [For developers](#10-for-developers)
11. [Word list](#11-word-list)

---

## 1. What this project does

### For visitors (the public website)

| Visitors can… | Where |
| --- | --- |
| Read news (with AI-assisted collection from trusted sources); open any story to read it in full (source metadata is retained for staff editorial use) | News section |
| Find businesses, and register their own business (free or premium) | Business Directory |
| Search and apply for jobs, or post a vacancy | Jobs |
| Buy and sell items | Buy & Sell (Marketplace) |
| Explore detailed service offerings and request a proposal | Services menu → choose a service |
| Request research, send a news tip, ask about a service | Research / Contact / Services |
| Check the status of something they submitted, using a reference code | Track |
| Subscribe to the newsletter (they get an email and must click the link to confirm) | Footer |
| Switch between Nepali and English | Top bar |

Anything a visitor submits is **not shown publicly until a staff member
approves it**.

### For staff (the admin dashboard)

Staff sign in at `/admin` and, depending on their role, can:

- write, review, schedule and publish news;
- review news the AI desk collected, then approve or reject it;
- approve or reject jobs, buy & sell items and business listings;
- check payments and turn on premium listings;
- run advertising campaigns and see their results;
- read enquiries, applications and messages;
- see website visitor statistics;
- manage the media library (images, videos, documents);
- add staff, set their roles and manage security and backups.

Every staff member only sees the parts their role allows.

---

## 2. How it works (the big picture)

```text
   Visitor's browser                     Staff member's browser
  (public website)                        (admin dashboard /admin)
          \                                    /
           \                                  /
            v                                v
        +----------------------------------------+
        |   The server  (the "backend" folder)   |
        |   - shows the website pages            |
        |   - checks who is signed in            |
        |   - saves and reads information        |
        |   - collects news, sends emails        |
        +----------------------------------------+
                 |                     |
                 v                     v
        +----------------+     +-----------------------+
        |   Database     |     |  Uploaded files       |
        |  (PostgreSQL)  |     |  (images, CVs, PDFs)  |
        +----------------+     +-----------------------+
```

- **One program runs everything.** When you start the server, it serves both
  the public website and the admin dashboard.
- **The database** stores all text information: news, users, listings,
  payments, and so on.
- **Uploaded files** are stored in `backend/storage/uploads/`.

---

## 3. What is in each folder

```text
4pmedia/
├── README.md                     ← this guide
├── 4P Media & Research Center.md ← the original content/plan of the website
├── frontend/                     ← what people SEE in their browser
│   ├── index.html                ← the public website
│   ├── admin.html                ← the staff dashboard
│   ├── payment-result.html       ← "payment successful / failed" page
│   └── assets/
│       ├── css/                  ← colours, fonts and layout
│       ├── images/               ← logo and pictures
│       └── js/                   ← buttons, forms and page behaviour
│           └── translations.js   ← all Nepali / English text
└── backend/                      ← the SERVER (the engine behind the site)
    ├── .env.example              ← template for your settings file
    ├── .env                      ← YOUR settings and passwords (never share!)
    ├── config/app.config.json    ← upload rules (file types and sizes)
    ├── database/
    │   ├── setup-local.sql       ← creates a database on your own computer
    │   └── migrations/           ← steps that build the database tables
    ├── scripts/                  ← helper commands (setup, first admin)
    ├── src/                      ← the server's program code
    ├── storage/
    │   ├── uploads/              ← files people uploaded
    │   └── backups/              ← database backups made from the dashboard
    └── tests/                    ← automatic checks that the code works
```

> **Tip:** To change website wording, edit
> `frontend/assets/js/translations.js`. Each text has a Nepali (`ne`) and an
> English (`en`) version, and both must be changed.

---

## 4. First-time setup (step by step)

These steps are for a **Windows** computer. They take about 20 minutes.

### Step 1: Install the two programs you need

| Program | What it is for | Download |
| --- | --- | --- |
| **Node.js** (version 20 or newer) | Runs the server | <https://nodejs.org> (choose "LTS") |
| **PostgreSQL** (version 13 or newer) | Stores the data | <https://www.postgresql.org/download/windows/> |

During the PostgreSQL install, you will be asked for a password for the user
**`postgres`**. Write it down, because you need it in step 4.

To check that both are installed, open **PowerShell** (press the Windows key
and type *PowerShell*) and type:

```powershell
node --version
psql --version
```

Each command should print a version number. If `psql` is "not recognized", add
PostgreSQL's `bin` folder (for example `C:\Program Files\PostgreSQL\16\bin`)
to your Windows **PATH**, then open a new PowerShell window.

### Step 2: Open the backend folder

```powershell
cd "D:\Roshan Pokharel\4pmedia\backend"
```

(Change the path if your project is somewhere else.)

### Step 3: Download the server's building blocks

```powershell
npm ci
```

This downloads the libraries the server needs. It only has to be done once,
and again after an update.

### Step 4: Create the database

```powershell
psql -U postgres -h localhost -f database/setup-local.sql
```

Type the `postgres` password from step 1 when asked. The script then securely
prompts you to set a password for the local `admin` database user. Save that
password for the `DATABASE_URL` in the next step.

### Step 5: Create your settings file

```powershell
Copy-Item .env.example .env
notepad .env
```

In Notepad, set at least these three lines, then save:

```text
DATABASE_URL=postgres://admin:YOUR_LOCAL_DB_PASSWORD@localhost:5432/4p_media
JWT_ACCESS_SECRET=<paste a random code here>
JWT_REFRESH_SECRET=<paste a DIFFERENT random code here>
```

To make each random code, run this in PowerShell (run it twice and use one
result for each line):

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### Step 6: Build the database tables

```powershell
npm run migrate
```

This creates all the tables. It is safe to run again at any time; it only adds
what is missing.

### Step 7: Create the first Super Admin (the main staff account)

```powershell
npm run admin:create
```

You are asked for a **name**, **email** and **password** (12 to 72
characters). The password is hidden while you type. This only works once;
after that, add other staff from the dashboard.

### Step 8: Start the website

```powershell
npm run dev
```

Leave this window open, because closing it stops the website. Now open:

| Page | Address |
| --- | --- |
| Public website | <http://localhost:4000/> |
| Staff dashboard | <http://localhost:4000/admin> |
| Server health check | <http://localhost:4000/health> (should say "ok") |

🎉 **Done!** Sign in to the dashboard with the Super Admin from step 7.

---

## 5. Everyday tasks

All commands are run in PowerShell **inside the `backend` folder**.

| I want to… | Do this |
| --- | --- |
| Start the website | `npm run dev` (or `npm start` on a live server) |
| Stop the website | Press `Ctrl + C` in the PowerShell window |
| Apply an update someone sent me | Replace the files, then run `npm ci`, `npm run migrate`, and restart |
| Add a staff member | Dashboard → **Users & Accounts** |
| Change my own password | Dashboard → **Your account** (every user, including the Super Admin) |
| Work call leads | Dashboard → **Call Center** (Super Admin only): add categorized leads to Contact Enquiries, set status/source/owner/follow-up, and log calls |
| Bulk manage news | Dashboard → **Content** (Super Admin only): select articles on the current page to publish, unpublish or permanently delete |
| Manage news categories | Dashboard → **News Categories** (Super Admin only): add, rename, reorder or deactivate categories used on the public news page and publishing forms |
| Add a business, vacancy, or Buy & Sell listing manually | Dashboard → **Business Directory**, **Jobs**, or **Buy & Sell** → **Add** (Super Admin only); records default to pending review |
| Advertise a business | Website → **Advertising**: book online when placement rates and payment are available, or send a quote request to the 4P team |
| Make a database backup | Dashboard → **Security** → Backups (needs PostgreSQL tools on PATH) |
| Turn on eSewa / Khalti | Fill in the payment settings in `.env`, restart, then Dashboard → **Payments & Premium** |
| Add a news source for the AI desk | Dashboard → **AI News Desk** → Sources |
| Change website text | Edit `frontend/assets/js/translations.js`, then refresh the page |
| Check that the code still works | `npm test` (every line should show ✔) |

> After changing `.env`, always **restart** the server: press `Ctrl + C`, then
> `npm run dev` again.

---

## 6. The settings file (`.env`) explained

`backend/.env` holds all settings and secret passwords. Start from
`backend/.env.example`. **Never send this file to anyone and never upload it
to GitHub.** It is already excluded from git.

### 6.1 Must be set

| Setting | What it means | Example |
| --- | --- | --- |
| `NODE_ENV` | `development` on your computer, `production` on the live server | `development` |
| `PORT` | The "door number" the website uses (optional) | `4000` |
| `DATABASE_URL` | Where the database is and how to log in to it | `postgres://admin:YOUR_LOCAL_DB_PASSWORD@localhost:5432/4p_media` |
| `JWT_ACCESS_SECRET` | Random secret that keeps logins safe (32+ characters) | *(random code)* |
| `JWT_REFRESH_SECRET` | A **different** random secret (32+ characters) | *(random code)* |
| `CORS_ORIGINS` | Live server only: your website address(es), separated by commas | `https://4pmedia.net,https://www.4pmedia.net` |

On a live server (`NODE_ENV=production`) the website **refuses to start**
unless these are set properly. This is a safety feature.

### 6.2 Website addresses and online payments (optional)

| Setting | What it means |
| --- | --- |
| `FRONTEND_BASE_URL` | Your public website address (where people return after paying) |
| `PUBLIC_API_BASE_URL` | Your website address + `/api/v1` (used by eSewa/Khalti) |
| `ESEWA_PRODUCT_CODE`, `ESEWA_SECRET_KEY` | From your eSewa merchant panel (<https://esewa.com.np>) |
| `ESEWA_ENVIRONMENT` | `test` while trying it out, `live` for real money |
| `KHALTI_SECRET_KEY` | From your Khalti merchant dashboard (<https://khalti.com>) |
| `KHALTI_ENVIRONMENT` | `test` or `live` |

Payment secrets stay on the server and are never shown in the browser. Each
payment is double-checked directly with eSewa/Khalti before it counts as paid.
Refunds recorded in the dashboard are **notes only**; send the actual refund
from the eSewa/Khalti portal.

### 6.3 Premium business listings (optional)

| Setting | What it means | Default |
| --- | --- | --- |
| `PREMIUM_DIRECTORY_AMOUNT` | Price in NPR (blank = "office will confirm") | blank |
| `PREMIUM_DIRECTORY_DURATION_MONTHS` | How long premium lasts (1–120 months) | `12` |
| `PREMIUM_DIRECTORY_WALLET_NUMBER` | Khalti wallet number customers pay to | `9851001890` |
| `ESEWA_WALLET_NUMBER` | eSewa wallet number customers pay to | `9851001890` |

How premium works: the customer sends money to the wallet number and uploads
proof → staff check it in **Payments & Premium** → staff approve the listing in
**Business Listing Approvals**.

> A payment **smaller than the premium fee cannot be confirmed**, and a
> premium listing cannot be approved until a full payment is confirmed.

### 6.4 Email (optional, but recommended)

Used to send confirmations, staff alerts and premium renewal reminders.

| Setting | What it means | Example |
| --- | --- | --- |
| `EMAIL_SMTP_HOST` | Your email provider's sending server | `smtp.gmail.com` |
| `EMAIL_SMTP_PORT` | `587` (normal) or `465` (secure) | `587` |
| `EMAIL_SMTP_SECURE` | `true` only when the port is `465` | `false` |
| `EMAIL_SMTP_USER` | The email login | `you@example.com` |
| `EMAIL_SMTP_PASSWORD` | The email password (for Gmail, an **App Password**) | *(secret)* |
| `EMAIL_FROM` | The sender name people see | `4P Media <you@example.com>` |
| `NOTIFY_EMAIL` | Office inbox that gets a copy of staff alerts | `office@example.com` |

### 6.5 AI News Desk (optional)

| Setting | What it means | Default |
| --- | --- | --- |
| `AI_PROVIDER` | `none`, `openai`, `gemini` or `ollama` | `none` |
| `AI_API_KEY` | The key from your AI provider | blank |
| `AI_BASE_URL` | Only for custom providers | blank |
| `AI_MODEL` | Which AI model to use, for example `gpt-4o-mini` | provider default |
| `AI_TIMEOUT_MS` | How long to wait for the AI, in milliseconds | `30000` |
| `AI_TEMPERATURE` | How creative the AI is (0 = strict, 2 = very creative) | `0.4` |

With `AI_PROVIDER=none` the news desk still works using a simple built-in
analyzer, so you can test it without paying for an AI service.

> **Editors approve every story.** Auto-publish is **off** for all news
> sources, so collected stories wait in Dashboard → **AI News Desk** until an
> editor approves them. Auto-publish can be switched on for a single trusted
> source, but those stories then go live **without anyone checking them**.

### 6.6 News collection (optional)

| Setting | What it means | Default |
| --- | --- | --- |
| `NEWS_PIPELINE_ENABLED` | Collect news automatically (`true`/`false`) | `true` |
| `NEWS_PIPELINE_INTERVAL_MS` | How often to check sources (milliseconds, min 10000) | `60000` |
| `NEWS_FETCH_TIMEOUT_MS` | How long to wait for a source | `15000` |
| `NEWS_MAX_ITEMS_PER_FETCH` | Maximum stories read per source each time | `40` |
| `NEWS_RETENTION_DAYS` | Days a published news story stays before it is **deleted automatically** (`0` = never delete) | `7` |

> 🗑️ **News is deleted automatically.** Every published news article is
> permanently removed 7 days after it was published. This happens by itself
> every hour; nobody has to press anything. Business articles, drafts and
> stories waiting for review are never deleted. Deleted stories **cannot be
> recovered**, so make a backup first if you need an archive.

### 6.7 File storage and proxy (advanced)

| Setting | What it means | Default |
| --- | --- | --- |
| `STORAGE_DRIVER` | `local` saves files on this computer. `s3` saves them in cloud storage (Amazon S3 or similar) — then also fill in the `S3_...` lines in `.env` (`S3_ENDPOINT` / `S3_FORCE_PATH_STYLE` only for non-Amazon providers). Test an upload after switching. | `local` |
| `STORAGE_LOCAL_ROOT` | Where uploads are saved | `storage/uploads` |
| `STORAGE_PUBLIC_BASE_URL` | Web address of uploaded files | `http://localhost:4000/files` |
| `TRUST_PROXY` | Set to `1` when behind nginx/Cloudflare, so visitor IPs are correct | `1` in production |
| `DB_TIMEZONE` | Timezone that decides what "today" means (ad dates, job closing dates, expiry) | `Asia/Kathmandu` |

---

## 7. Putting the site online (going live)

### Checklist before launch

- [ ] Use a **unique, strong database password**.
- [ ] Set `NODE_ENV=production`.
- [ ] Create **new** random `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`.
- [ ] Set `FRONTEND_BASE_URL=https://4pmedia.net`,
      `PUBLIC_API_BASE_URL=https://4pmedia.net/api/v1`,
      `CORS_ORIGINS=https://4pmedia.net,https://www.4pmedia.net`,
      `STORAGE_PUBLIC_BASE_URL=https://4pmedia.net/files`.
- [ ] Turn on **HTTPS** (the padlock) with Certbot or your hosting panel.
- [ ] Use `live` payment keys only after testing with `test` keys.
- [ ] Run `npm run migrate`, then `npm run admin:create` on the server.
- [ ] Run `npm test` and check that everything passes.
- [ ] Make a first backup from Dashboard → Security.

### Recommended server setup (nginx)

Let nginx pass every visit to the Node server, which serves the website, the
dashboard, the API and uploaded files together:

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

Keep the server running after you log out with a process manager such as
[PM2](https://pm2.keymetrics.io/) (`pm2 start src/server.js --name 4pmedia`).
Unhandled promise rejections and uncaught exceptions are logged and trigger a
graceful non-zero shutdown; PM2's default autorestart behavior restarts the server.

<details>
<summary>Alternative: host serves the <code>frontend</code> folder directly</summary>

Set the document root to `frontend/` and add:

```nginx
root /var/www/4pmedia/frontend;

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

For Apache/cPanel, put this in `frontend/.htaccess` and proxy `/api` and
`/files` to Node through the hosting panel:

```apache
RewriteEngine On
RewriteCond %{REQUEST_FILENAME} !-f
RewriteCond %{REQUEST_FILENAME} !-d
RewriteRule ^ index.html [L]
```

When the frontend is served directly (not through Node), increase the `?v=`
number on the CSS/JS links in the HTML files after every update so visitors
get the new version.
</details>

---

## 8. Something is not working?

| What you see | What to do |
| --- | --- |
| `'node' is not recognized` / `'psql' is not recognized` | Install the program (step 1) or add it to PATH, then open a **new** PowerShell window |
| `ECONNREFUSED` (database) | PostgreSQL is not running, or `DATABASE_URL` has a wrong password/name. Start the "postgresql" service in Windows **Services** |
| `Missing required environment variable` | `backend/.env` is missing that line; compare with `.env.example` |
| Live server will not start | Check `DATABASE_URL`, both JWT secrets (32+ characters) and `CORS_ORIGINS` |
| Cannot sign in to the dashboard | Run `npm run migrate`, then `npm run admin:create`; check the email/password |
| Too many sign-in attempts | Wait 15 minutes and try again (this blocks password guessing) |
| Page has no colours/layout | Open the site through <http://localhost:4000/>, not by double-clicking the HTML file |
| Address shows `/frontend/` or `file://` | Same as above: always use <http://localhost:4000/> |
| Old design still shows after an update | Restart the server, then refresh the page once |
| Uploaded images do not show | Keep `STORAGE_DRIVER=local`; make sure `backend/storage/uploads/` exists |
| Emails are not sent | Fill in **all** email settings; Gmail needs an App Password; port `465` ↔ `EMAIL_SMTP_SECURE=true` |
| eSewa/Khalti not offered | Add the keys to `.env`, restart, enable it in **Payments & Premium** |
| `Port 4000 is already in use` | The site is already running in another window, or change `PORT` in `.env` |
| Backup fails: `pg_dump not found` | Add PostgreSQL's `bin` folder to PATH and restart the server |

---

## 9. Safety rules

1. **Never share `backend/.env`** or put passwords in chat, email or GitHub.
2. Use **different** random secrets for `JWT_ACCESS_SECRET` and
   `JWT_REFRESH_SECRET`.
3. Always use **HTTPS** on the live site.
4. Give staff only the role they need, and review roles regularly in
   **Users & Accounts**.
5. Keep database backups private, because they contain customer details.
6. If a password or key ever leaks, **change it immediately** and restart.
7. After updating libraries, run `npm audit` in `backend/`.

---

## 10. For developers

### Commands (run in `backend/`)

| Command | What it does |
| --- | --- |
| `npm run dev` | Start with auto-restart on file changes |
| `npm start` | Start normally (production) |
| `npm run migrate` | Apply pending SQL migrations from `database/migrations/` in order |
| `npm run admin:create` | Interactive creation of the first Super Admin |
| `npm test` | Run unit tests (`node --test`) |

### Code layout (`backend/src/`)

| Path | Purpose |
| --- | --- |
| `server.js` | Entry point and scheduled background jobs |
| `app.js` | Express app, security headers, API routes, static frontend, clean URLs |
| `routes/` → `controllers/` → `db/` | URL definitions → request handlers → SQL queries |
| `validators/` | Zod request schemas |
| `middleware/` | Authentication, permissions, error handling |
| `services/` | Email, AI, storage, search, news collection, ads, premium expiry |
| `config/env.js` | Reads and validates `.env` |

### URLs

| What | URL |
| --- | --- |
| Public site | `/` (plus section paths `/news`, `/business`, `/directory`, `/jobs`, `/marketplace`, `/track`, `/research`, `/tv`, `/about`, `/contact`, `/advertise`, `/services`) |
| Dashboard | `/admin` |
| Payment result | `/payment-result` |
| API base | `/api/v1` |
| Health check | `/health` |

Legacy `/index.html`, `/admin.html` and `/frontend/...` links redirect to the
clean URLs. HTML is sent with `Cache-Control: no-store`, and CSS/JS URLs are
versioned with a content hash.

For frontend-only work you can serve `frontend/` on port 5500
(`python -m http.server 5500 --directory frontend`); `config.js` then points
API calls at `http://localhost:4000/api/v1`. Keep `http://localhost:5500` in
`CORS_ORIGINS`. Deep links do not work on that static server.

### Public submission endpoints

| Form | API | Table |
| --- | --- | --- |
| Vacancy | `POST /api/v1/submissions/jobs` | `job_posts` |
| Buy & Sell | `POST /api/v1/submissions/marketplace` | `marketplace_listings` |
| Directory listing | `POST /api/v1/submissions/directory` | `directory_listings` |
| Research request | `POST /api/v1/submissions/research` | `research_requests` |
| Contact | `POST /api/v1/submissions/contact` | `contact_messages` |
| Service enquiry (+ file) | `POST /api/v1/submissions/service-enquiry` | `contact_messages` + `files` |
| Newsletter | `POST /api/v1/submissions/newsletter` | `newsletter_subscribers` |
| News tip (+ file) | `POST /api/v1/submissions/news-tip` | `contact_messages` + `files` |
| Job application (+ CV) | `POST /api/v1/submissions/job-application` | `job_applications` + `files` |
| Buy request | `POST /api/v1/submissions/buy-request` | `buy_requests` |

Public submissions are always created as pending and cannot set their own
status. Submitters track status at `POST /api/v1/track` with reference code +
email. Search (`GET /api/v1/search`) only returns published, non-expired
records. See [backend/README.md](backend/README.md) for search parameters,
content CRUD and user-administration endpoints.

### Staff permissions

| Permission | Allows |
| --- | --- |
| `news.edit` / `news.review` / `news.publish` | Edit, review and publish news |
| `sources.manage` | Manage AI News Desk sources |
| `leads.manage` | Applications, enquiries, visitor profiles, directory analytics |
| `call_center.manage` | Super Admin call desk, call history and follow-ups |
| `users.manage` | Users, invitations and roles |
| `media.manage` | Media Library |
| `ads.manage` / `ads.view` | Advertising management / reports |
| `directory.moderate` / `jobs.moderate` / `buysell.moderate` | Listing moderation |
| `newsletter.manage` | Newsletter subscribers |
| `research.manage` | Research requests |
| `payments.manage` / `payments.view` | Payments and receipts |
| `premium.manage` / `premium.view` | Premium directory billing |
| `analytics.view` | Analytics |
| `security.manage` / `settings.manage` | Security, sessions, backups, settings |

Upload modules, allowed file types and size limits live in
`backend/config/app.config.json`.

### AI News Desk flow

News categories are managed in Dashboard → **News Categories**. Editors must
choose an active category before saving or publishing an article; deactivated
categories remain on existing articles but cannot be selected for new stories.

```text
Sources (RSS / API / Webhook) → collection → duplicate removal → AI analysis
  → Nepali summary / rewrite → category + tags → editorial queue
  → editor approves → published   |   editor rejects / edits
```

Endpoints are under `/api/v1/news-pipeline/` (`collect`, `sources`,
`ingestions`, `drafts`, `webhook/:token`).

---

## 11. Word list

| Word | Meaning |
| --- | --- |
| **Frontend** | The part people see in the browser (pages, buttons, colours) |
| **Backend / server** | The program behind the scenes that saves data and answers the pages |
| **Database (PostgreSQL)** | Where all information is stored, like a big organised spreadsheet |
| **Migration** | A saved step that creates or changes database tables |
| **`.env` file** | A private settings file with passwords and options |
| **PowerShell** | The Windows window where you type commands |
| **localhost** | "This computer"; the site only you can see while testing |
| **Super Admin** | The top staff account that can do everything |
| **API** | The way the website pages talk to the server |
| **HTTPS** | Secure, encrypted connection (padlock in the browser) |
| **PATH** | The list of folders Windows looks in to find programs |
