# Vessel Management Portal

An executive, shore-side vessel management portal for domestic RORO / passenger ferry operations. It centralises the certificate vault, defect and work-order approvals, audit findings (NCRs) with evidence, the safety-drill readiness matrix, drydocking, bunkering, fuel / OPEX tracking, and a complete audit trail — built for a small fleet (1–5 vessels, under 10 users) and designed to run locally on a Windows PC with Docker Desktop.

Currency is Philippine pesos (₱); dates and scheduled jobs use **Asia/Manila**. The portal is published on **http://localhost:3001** by default — port 3000 is already used by another local container (Open WebUI) on this PC. The host port is controlled by `APP_PORT` in `.env`; the app always listens on port 3000 inside its container.

> **Want it on port 3000?** Stop whatever is using 3000 (on this PC that is the `open-webui` container: `docker stop open-webui`), set `APP_PORT="3000"` in `.env`, then run `docker compose up -d app`. Open WebUI would then need a different port if you still want it running.

---

## 1. Quick start (Docker, recommended)

Requirements: Docker Desktop for Windows (running).

```powershell
cd C:\Users\estel\vessel-portal
docker compose up -d --build
```

What happens on first start:

1. `vessel-portal-db` (PostgreSQL 16) starts and becomes healthy.
2. The `app` image is built (Next.js production build).
3. On container start the entrypoint:
   - applies database migrations (`prisma migrate deploy`),
   - runs the **idempotent** pilot seed only when `RUN_SEED="true"` is set in `.env` (otherwise skipped),
   - starts the Next.js server on port 3000.
4. Open **http://localhost:3001** (or `http://localhost:<APP_PORT>`) and sign in.

Useful commands:

```powershell
docker compose ps                    # status of db + app
docker compose logs -f app           # follow app / scheduler logs
docker compose restart app           # restart the portal
docker compose down                  # stop everything (data is kept in the pgdata volume + .\storage)
docker compose up -d --build         # rebuild and start after code changes
```

> The database lives in the Docker volume `pgdata`; private uploads live in `.\storage`; digest logs in `.\logs`. Both folders are bind-mounted into the container.

---

## 2. What is in the portal

| Module | Highlights |
| --- | --- |
| **Dashboard** | Role-tailored `/` dashboard: every role sees the same data, but KPI cards and panels are ordered and emphasised for the signed-in role — Executive (fleet → OPEX/cost → pending approvals → NCR deadlines), Fleet Manager (fleet → drydock schedule → approvals → OPEX → work orders), Technical Superintendent (open work orders → drydock → fleet → OPEX), Safety / Compliance (NCR & audit deadlines → drill readiness → certificate expiries), Document Controller (certificate expiries → fleet → vault deadlines), System Admin (full view + system status panel). Panels: KPI strip (fleet, certificates needing attention, pending approvals, open NCRs, OPEX this month with delta, drill readiness), fleet grid with certificate health, certificates needing attention, one-click work-order approvals (reject requires a comment), OPEX-by-category breakdown, drydock schedule, NCR deadlines, drill readiness, recent activity feed, system status, fleet-status export (CSV/PDF). A role focus strip at the top names the signed-in role. |
| **Vessels** | Register with search/status/type filters, add/edit vessel details, certificate health per vessel, next expiry, open items, export. Vessel profile page with KPIs, active certificates, recent work orders, equipment, particulars, open NCRs, drill status and notes; deep links into each module. |
| **Certificates** | Private vault with PDF upload, version history (renewing creates version + 1 and archives the previous file — nothing is deleted), colour-coded expiry (Green > 90 days, Yellow 30–90, Orange < 30, Red expired), active/archived tabs, vessel/type/status/search filters, short-lived signed download links, export. |
| **Defects & Maintenance** | Work orders: Reported → Pending Approval → In Progress / Rejected (comment required) → Closed (closure notes + actual cost); withdraw / reopen; high-value flag at or above the configurable threshold (default ₱50,000). Equipment register per vessel. Filters apply instantly (no Apply button; search debounces ~250 ms) and the vessel list narrows to vessels under the selected status/severity or equipment category. Exports follow the active filters. |
| **Audits & NCRs** | NCR tracker (audit type, severity, finding, root cause, corrective / preventive action, owner, target closure, closure notes, evidence PDF/images with captions), overdue indicators, reopen, CSV/PDF export. Safety-drill readiness matrix (Fire 30d, Abandon Ship 30d, Enclosed Space 60d, Man Overboard / Collision-Grounding / Oil Spill / Other 90d) with due-soon / overdue status, quick log from each cell, and drill log. Top of page: month-switchable colour-coded operational calendar (`?month=YYYY-MM`) showing NCR due dates, safety drills (past and upcoming), certificate expiries within a −45/+60-day window and maintenance items; hover a day for details. |
| **Drydock** | Two-level Gantt: **month overview** (vessel lanes, Jan–Dec columns, light planned bar vs. solid actual bar, status colours, today line, hover tooltips, year/vessel/status filters) and a **per-vessel full-year week/day grid** (Monday-start weeks, ISO week headers, day cells like "23 W", auto-scrolls to today in the current year). Every vessel has a **Pre-drydock plan / Actual drydock** toggle: the plan view edits **job orders** (planned repair items sequenced by repair order) with per-order estimated costs; the actual view records each job order's status and actual cost. Job orders are presented as a **WBS table**: Job, Contractor, Start, End, WorkingDays, Days Spent, % Done and Status (plus estimated/actual cost). Contractor and per-order planned Start/End are optional (blank dates inherit the job's window); WorkingDays is auto-counted Monday–Friday inclusive and never stored; Days Spent and % Done are entered manually in the actual view. Job totals are summed from job orders; a positive actual total is auto-posted to OPEX & Fuel as a **Drydock** entry and kept in sync. **Pre-drydock plan workflow**: new jobs start as a Draft plan → Submit → the Drydock Superintendent (Technical Superintendent) or System Admin approves or requests a revision with comments → edited plans carry a subtle amber revision footprint (`rev` tag, "Revised by …"). Plan editing (job orders and job details) is open to the Superintendent, Fleet Manager and System Admin until approval — edits made while Submitted are flagged for the reviewer. Once approved the plan is locked (status, actual dates, actual costs and progress stay editable); Fleet Manager, System Admin or Superintendent use **Revise plan** to start a revision that must be resubmitted and approved again by the Superintendent or System Admin before it replaces the approved plan. **Fleet Manager authority**: only a Fleet Manager or System Admin can set a job *In Progress* (moving the vessel to **Drydock** status); completing, cancelling or deleting the last active job returns it to **In Service** (audit-logged). Completed jobs — or jobs whose non-cancelled job orders are all Completed (releasing then marks the job Completed with actual end today when blank) — use **Release Vessel** to move to **Drydock History** (`/drydock/history`): a read-only archive grouped by vessel with job-order breakdown, CSV/PDF register and a per-vessel PDF (executive report first, then detailed breakdown). The Pre-drydock plan toggle is gray and the Actual drydock toggle is green when selected. Export (CSV/PDF). |
| **Bunkering Logs** | Fuel purchase register: vessel, date, port, grade (VLSFO, LSMFO, MGO, MDO, IFO380, Other), quantity in metric tons, price per MT, supplier, BDN/invoice reference and remarks. Total cost is calculated automatically and **auto-posted to OPEX & Fuel as a linked FUEL entry** (liters estimated from the grade density — e.g. VLSFO 1010 L/MT, MGO 1176 L/MT); edits keep the OPEX entry in sync and deletes remove both. Period (3/6/12 months), vessel and grade filters, KPIs (total bunker spend, volume bunkered, blended ₱/MT, OPEX postings), monthly spend and volume charts, export (CSV/PDF). |
| **OPEX & Fuel** | Add/edit/delete fuel and operating-cost entries, CSV import with preview and per-row validation errors + template download, period (3/6/12 months) and vessel filters, KPIs (total OPEX, fuel spend, litres, blended ₱/L), fuel-per-month and stacked OPEX-by-category bar charts, export. Entries auto-posted from Drydock or Bunkering Logs show a linked badge and are read-only here — edit or delete the source drydock/bunker record instead. |
| **Tasks** | To-do list under Fleet Operations with an Eisenhower **2×2 urgency × importance matrix** (Do First / Schedule / Delegate / Later) and KPI strip. **Active certificates inside the 90-day renewal window (`EXPIRING_SOON`, `CRITICAL`, `EXPIRED`) automatically get one renewal task per certificate + expiry cycle** — deduped by `CERT_RENEWAL` source key, synced with title, due date, vessel and responsible owner, and auto-closed when the certificate is renewed, archived or extended outside the window. Sync runs after certificate actions, during the daily digest and on Tasks page load; task status, description and priority overrides are preserved. Any signed-in user can create tasks, assign an owner and set a due date; edit/delete is limited to the creator, assignee, certificate manager (for renewal tasks) or a System Admin. Assignees are notified in-app on assignment/reassignment. Includes search, status, assignee and quadrant filters, status transitions, audit logging and `?focus=` deep links. |
| **Notifications** | Bell in the top bar (desktop and mobile) with an unread count, linking to `/notifications` (all/unread filter, mark one/all read, delete, deep links to the related record). Assignment/reassignment creates an immediate in-app notification; the daily digest creates itemized in-app notifications and emails each assigned owner a summary of their items. |
| **Audit Log** | Append-only trail of sign-ins, approvals, uploads, edits and deletions; filters by table, action, user and free text; pagination; export. Written automatically by the server — entries cannot be edited from the portal. |
| **Settings** | Admin: portal settings (company name, approval threshold, expiry alert marks, digest recipients), users & roles (invite-only, no public sign-up, self-lockout and last-admin guards), one-time password reset link generation per active user (single-use, 60-minute expiry, copyable for secure sharing), role-change approval queue for Executives and System Admins, role permission matrix, daily expiry digest preview / "Run digest now" / SMTP delivery status, optional test email (enabled once SMTP is configured), backup & restore instructions. Every role under Account & security: edit own profile (name, sign-in email, job title, department), reading text size (Small/Normal/Large, saved per user), request a role change (non-approvers), permissions and change password. Changing the sign-in email requires the current password; when SMTP is configured, security notices go to both the old and new address. |
| **Weather** | Dedicated top-level `/weather` map module with a macro-to-micro flow. **Macro:** whole-Philippines Leaflet/OpenStreetMap map with a coarse Open-Meteo forecast-model grid overlay (2° cells), **Wind / Rain / Waves** layer toggle with legend, **All / Luzon / Visayas / Mindanao** shortcuts, major Philippine port markers (risk-coloured by nearest grid sample) and a nationwide summary (strongest wind, highest waves, heaviest rain, watch/warning cells, average temperature). **Micro:** click a port marker, search/select one of 28 curated ports, or turn on **Pin a point** and click the map; the map zooms in and a side panel (desktop) or bottom sheet (mobile) opens with **Live / Hourly / 7-Day** tabs — current conditions, marine wave/swell/sea-temperature data, pilot advisory chips, last-updated time, Refresh, stale-cache notice, and shareable URLs (`/weather?port=manila` or `/weather?lat=…&lon=…`) plus **Back to Philippines**. Cached 15 minutes in `weather_cache`, scheduler warms the overview every 15 minutes, page auto-refreshes every 5 minutes while visible, manual refresh has a 5-minute cooldown, and stale cache is shown if Open-Meteo is unreachable. Clearly attributes Open-Meteo, links PAGASA for official warnings and labels the overview/advisories as advisory only — not live radar. All signed-in roles can view and refresh; no API key or `.env` setting is needed. |
| **User Guide** | Always available from the sidebar. Generated from the live role-permission matrix (`rbac.ts`) so it reflects the signed-in user's role: role summary, step-by-step cards for every module they can manage, read-only module list, permission checklist and role comparison. Updates automatically after an approved role change. |

### Priority classification (urgency × importance)

- **Scope:** work orders, NCRs, drydock job orders, active certificate renewals (auto-created as to-do tasks in the 90-day window, deduped per certificate/expiry cycle), due drill items (derived, with one-click conversion to a to-do task) and standalone tasks.
- **Mode:** every item shows an auto-suggested urgency and importance (`Auto`), with a manual `Low / Medium / High` override stored per item. Overrides feed the derived Eisenhower quadrant: **Do First / Schedule / Delegate / Later**.
- **Rules:** urgency is High when overdue or due within 7 days, Medium at 8–30 days, otherwise Low (work orders fall back to severity when no due date is set). Importance is High for Critical/High severity or cost at/above the high-value threshold, Medium for Medium, otherwise Low; certificates, drills and tasks default to High/Medium as appropriate.
- **UI:** badges and quadrant filters appear on the Certificates, Defects & Maintenance, Audits & NCRs, Drydock and Tasks pages; the Tasks page adds the 2×2 matrix view and full to-do CRUD.
- **Assignees:** certificates, work orders, job orders, NCRs and tasks all carry an owner/assignee. Assignment/reassignment sends an in-app notification immediately.

### Readability

- Base body text is ~17px; labels and table text were raised +1–2px. All sizes use `rem`, so the per-user **Small / Normal / Large** reading-size preference in Settings scales the entire portal. Tailwind's `--text-xs`, `--text-sm`, `--text-base`, etc. were raised in `src/app/globals.css` to keep utility classes consistent.

### Roles and permissions

All signed-in users can **view** every module. Roles control who can **change** things:

| Permission | System Admin | Executive | Fleet Manager | Technical Superintendent | Safety / Compliance | Document Controller |
| --- | :-: | :-: | :-: | :-: | :-: | :-: |
| Manage vessels & status | ✓ | | ✓ | | | ✓ |
| Manage certificate vault | ✓ | | ✓ | | | ✓ |
| Manage equipment | ✓ | | ✓ | ✓ | | |
| Manage defects & work orders | ✓ | | ✓ | ✓ | | |
| Approve / reject work orders | ✓ | ✓ | ✓ | | | |
| Manage audits & NCRs | ✓ | | | | ✓ | |
| Log safety drills | ✓ | | | | ✓ | |
| Manage fuel & OPEX entries | ✓ | | ✓ | ✓ | | |
| Manage drydock jobs | ✓ | | ✓ | ✓ | | |
| Manage bunkering logs | ✓ | | ✓ | ✓ | | |
| Manage users & roles | ✓ | | | | | |
| Manage settings & expiry digest | ✓ | | | | | |

Permission checks are enforced in every server action, not only hidden in the UI.

Drydock-specific authority (in addition to `drydock.manage`): only a **Fleet Manager** or **System Admin** can set a drydock job *In Progress* and move a vessel to **Drydock**; the **Drydock Superintendent** is the existing `TECHNICAL_SUPERINTENDENT` role (plus System Admin) and approves or requests revisions on submitted pre-drydock plans. System Admins can access every drydock, job-order and history action.

Role changes: System Admins assign roles directly under Settings → Users & roles. Every other role can request a role change under Settings → My profile; an Executive or System Admin approves or rejects it in the Settings approval queue (changes to the System Admin role can only be approved by a System Admin). Approved changes take effect immediately.

---

## 3. Security model

- **Invite-only auth** - there is no sign-up route. Users are created by a System Admin under Settings → Users & roles. Passwords are hashed with bcrypt.
- **Password recovery** - the login page links to **Forgot email or password?**. Forgot email shows contact-your-System-Admin guidance only (no public account/email lookup). Forgot password accepts an email address with a generic response (no account enumeration), is rate-limited per email/IP, and — when SMTP is configured — emails a single-use, SHA-256-hashed reset link that expires in 60 minutes. Resetting a password consumes the token, invalidates the user's other unused tokens and is audit-logged. Before SMTP is configured (or as an admin fallback), System Admins can generate a one-time reset link per active user under Settings → Users & roles via **Reset link**; the full link is shown once for secure sharing. Changing a password or a user's password invalidates outstanding reset links.
- **Sessions** — `vp_session` cookie holds a signed HS256 JWT (7 days, `httpOnly`, `SameSite=Lax`, `Secure` by default; set `COOKIE_SECURE="false"` only when serving plain HTTP on a non-localhost host). Every page in `(app)/layout.tsx` requires a valid session; the user record is re-checked on each request so deactivation takes effect immediately.
- **Private file storage** — certificate PDFs and NCR evidence are stored on disk under `storage/uploads/…`, never in `public/`. Downloads go through `/api/files/<token>` using HMAC-signed, short-lived (5 minute) URLs issued only to signed-in users; `/api/files/open/<fileId>` requires an active session **and** the module permission for that file (`certificates.manage` for certificate files, `audits.manage` for NCR evidence). Uploads are validated by size, extension, MIME and magic bytes (certificates must be real PDFs; evidence PDF/JPG/PNG/WebP).
- **Audit logging** — sign-ins/outs and every create/update/approve/reject/close/archive/upload/delete action writes an entry to `AuditLog` automatically inside the server action.
- **Email delivery** — when `SMTP_HOST` and `MAIL_FROM` (or `SMTP_USER`) are set in `.env`, the daily digest is emailed to configured recipients and each assigned owner receives a summary of their items, using `nodemailer`. Without SMTP settings the digest runs in **log-only mode** (`logs/expiry-digest.log`, visible in Settings) and Settings shows "Email not configured" with the test-email button disabled. In-app notifications and assignment alerts work regardless of email configuration; an SMTP failure is recorded on the `DigestRun` without losing the digest or in-app notifications.

---

## 4. Configuration (`.env`)

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string. Host dev: `…@localhost:5432/vessel_portal`; `docker compose` overrides the host to `db` for the app container. |
| `POSTGRES_PASSWORD` | Database password interpolated by `docker compose` into the `db` service and the app container's `DATABASE_URL`. Keep identical to the password in `DATABASE_URL`. |
| `AUTH_SECRET` | Signs the session JWT. Use a long random value. |
| `FILE_SIGNING_SECRET` | HMAC secret for signed file download URLs. Use a different long random value. |
| `CRON_SECRET` | Bearer token protecting `POST /api/cron/expiry`. |
| `STORAGE_DIR` | Root of private uploads (`./storage` on host, `/app/storage` in Docker). |
| `LOG_DIR` | Digest log directory (`./logs` on host, `/app/logs` in Docker). |
| `APP_TIMEZONE` | Portal timezone, default `Asia/Manila`. |
| `SHOW_DEMO_HINTS` | `"true"` shows the demo account list and demo password on the login page; when unset or anything else, both hints and the password are withheld from the browser. Set `"false"` for real use. |
| `APP_PORT` | Host port published by `docker compose` (default `3001`; the app listens on 3000 inside the container). |
| `COOKIE_SECURE` | Optional. The session cookie is `Secure` by default; set `"false"` only when serving plain HTTP on a non-localhost host. |
| `ENABLE_SCHEDULER` | Optional. `"false"` disables the in-process scheduler (daily expiry digest and 15-minute weather overview refresh). |
| `RUN_SEED` | Optional (Docker entrypoint). `"true"` runs the idempotent pilot seed on container start (it still skips when data already exists). Default is to skip seeding. |
| `SMTP_HOST` | Optional. SMTP server hostname. Leave blank for log-only mode. |
| `SMTP_PORT` | Optional. SMTP port (default `587`; use `465` with `SMTP_SECURE="true"`). |
| `SMTP_SECURE` | Optional. `"true"` for implicit TLS (port 465), `"false"` for STARTTLS (default). |
| `SMTP_USER` | Optional. SMTP username; leave blank for an unauthenticated relay. |
| `SMTP_PASS` | Optional. SMTP password (required when `SMTP_USER` is set). |
| `MAIL_FROM` | Optional. Sender address for outgoing mail; falls back to `SMTP_USER`. |
| `APP_URL` | Optional. Public portal URL used for deep links and password-reset links in emails (default `http://localhost:3001`). |

The database credentials (`vessel` / `${POSTGRES_PASSWORD}` / `vessel_portal`) are read from `.env`: `docker compose` interpolates `POSTGRES_PASSWORD` into the `db` service and the app container's `DATABASE_URL`. Update `DATABASE_URL` in `.env` as well if you change the password for host development.

---

## 5. Daily expiry digest

- Runs **every day at 08:00 Asia/Manila** from an in-process `node-cron` job started when the Next.js server boots (`src/instrumentation.ts` → `src/lib/scheduler.ts`).
- Buckets active certificates by days remaining: already expired, 0–7, 8–30, 31–60, 61–90 days (the “90 / 60 / 30 / 7” marks), then lists overdue NCRs and work orders pending approval.
- Output is appended to `logs/expiry-digest.log` and stored in `DigestRun` so the latest copy is visible under Settings. It can also be triggered on demand from Settings → Daily expiry digest → **Run digest now** (audit-logged). Runs are locked to one per portal day (`DigestRun.runDate` is unique): a repeat or concurrent trigger returns the day's existing digest instead of writing a duplicate.
- **Notifications & email:** each run creates itemized in-app notifications for assigned/overdue items (deduplicated per person/item/day) and — when SMTP is configured — emails the configured digest recipients plus one summary email per responsible user for their items. Email delivery status/errors are stored on the `DigestRun` (`emailStatus`, `emailError`, `notifiedCount`) and shown in Settings. If SMTP is not configured, email is marked `SKIPPED` and the digest still completes; a failed send never discards the digest or in-app notifications.
- **Assignment alerts:** assigning or reassigning an owner on a certificate, work order, NCR, job order or task immediately creates an in-app notification for the new assignee; the bell in the top bar shows the unread count and links to `/notifications`.
- External trigger (optional, e.g. Windows Task Scheduler or an uptime monitor):

  ```powershell
  $headers = @{ Authorization = "Bearer $((Get-Content .env | Select-String '^CRON_SECRET=') -replace '^CRON_SECRET="?|"?$','')" }
  Invoke-RestMethod -Method Post -Uri http://localhost:3001/api/cron/expiry -Headers $headers
  ```

- Because delivery is **log-to-file only**, the PC (or at least Docker Desktop and the app container) must be running at 08:00 for the scheduled run to fire. If the machine is usually off, either keep it on or call the API endpoint from a machine that is always on.

### Weather refresh scheduler

- The same in-process scheduler (`src/lib/scheduler.ts`) refreshes the nationwide weather overview **every 15 minutes** and once shortly after server boot, calling Open-Meteo forecast (`api.open-meteo.com`) and marine (`marine-api.open-meteo.com`) with no API key. No new `.env` keys are required.
- Local port/pin forecasts are fetched on demand and cached for **15 minutes** in the `weather_cache` table. The `/weather` page automatically refreshes visible data every **5 minutes**; manual **Refresh** / **Refresh overview** bypasses the cache but is limited by a **5-minute cooldown** per cache entry. If Open-Meteo is unreachable or times out, the last cached payload is served with a **Cached** badge and notice.
- Browser clients need internet access for OpenStreetMap map tiles (`tile.openstreetmap.org`); the app container needs outbound HTTPS to Open-Meteo. No vessel locations or tracking data are used in this first pass.

---

## 6. Backup and restore

Everything that matters lives in three places:

| Data | Location |
| --- | --- |
| Database (users, vessels, certificates metadata, work orders, NCRs, drills, drydock jobs, bunker entries, OPEX, audit log, digest history) | Docker volume `pgdata` in container `vessel-portal-db` |
| Private files (certificate PDFs, NCR evidence) | `.\storage` (bind-mounted to `/app/storage`) |
| Digest log | `.\logs` (bind-mounted to `/app/logs`) |

### Backup

```powershell
cd C:\Users\estel\vessel-portal
powershell -ExecutionPolicy Bypass -File scripts\backup.ps1
```

Creates in `.\backups`:

- `db_<timestamp>.dump` — `pg_dump` custom-format dump of `vessel_portal`,
- `storage_<timestamp>.zip` — the `storage` folder,
- `logs_<timestamp>.zip` — the `logs` folder.

Backups older than 14 days are pruned by default (`-KeepDays 30` to change). Copy `backups\` to a USB drive or cloud storage regularly — a backup on the same disk does not survive disk failure. Schedule it daily with Windows Task Scheduler for hands-off operation.

Manual equivalent:

```powershell
New-Item -ItemType Directory -Force backups | Out-Null
docker exec vessel-portal-db pg_dump -U vessel -d vessel_portal -F c -f /tmp/vessel_portal.dump
docker cp vessel-portal-db:/tmp/vessel_portal.dump backups\db_$(Get-Date -Format yyyyMMdd_HHmmss).dump
Compress-Archive -Path storage, logs -DestinationPath backups\files_$(Get-Date -Format yyyyMMdd_HHmmss).zip
```

### Restore

```powershell
powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 `
  -DbDump backups\db_20261222_080000.dump `
  -StorageZip backups\storage_20261222_080000.zip
```

The restore script stops the app container, terminates connections, drops and recreates the `vessel_portal` database, loads the dump with `pg_restore`, replaces `.\storage` with the archive contents (keeping the old folder as `storage.before-restore-<timestamp>`), and starts the app again. After restoring, sign in and spot-check the Dashboard, a certificate PDF and the Audit Log. Test a restore on a spare copy at least once a quarter.

Without the storage zip the script restores only the database (`-StorageZip` is optional). If the database dump is older than the current schema, the app entrypoint applies any newer migrations on next start.

---

## 7. Local development (without the app container)

The database container is enough for development on the host:

```powershell
docker compose up -d db          # PostgreSQL on 127.0.0.1:5432
npm install
npx prisma migrate deploy        # apply migrations
npm run db:seed                  # pilot data (skips if the database already has data)
npm run dev                      # http://localhost:3000 (Next.js picks the next free port if 3000 is busy)
```

Other scripts: `npm run build`, `npm run start`, `npm run typecheck`, `npm run lint`, `npm run db:studio` (Prisma Studio), `npm run db:reset` (drops, re-migrates and re-seeds the database — **destroys all data**).

Starting from an **empty** database (no demo users / sample vessel):

1. `docker compose down`, make sure `RUN_SEED` is not `"true"` in `.env`, and remove the volume: `docker volume rm vessel-portal_pgdata` (**deletes all portal data**).
2. Start with `docker compose up -d --build`. Migrations run and the pilot seed is skipped, leaving an empty portal.
3. Create the first System Admin account directly in the database (or temporarily set `RUN_SEED="true"` in `.env`, let the seed run, sign in as `admin@vesselportal.local`, change its password, and delete the sample records/users from the portal).
4. Optionally delete the sample PDFs under `storage\uploads\certificates` and `storage\uploads\evidence` when starting clean.

The seed only populates a completely empty database: it skips itself whenever any user or vessel already exists, so a running portal will never be overwritten by it.

---

## 8. Architecture and project layout

- **Next.js 16.5** (App Router, Turbopack) + **React 19** + **TypeScript** + **Tailwind CSS 4** + shadcn/ui (Radix) + Recharts + jsPDF (client-side PDF exports) + Sonner toasts + Leaflet 1.9 (OpenStreetMap tiles).
- **Prisma 6** ORM with **PostgreSQL 16** (Docker). Schema: `prisma/schema.prisma`; migrations: `prisma/migrations/` (init, phase-2 integrity/profile, drydock/bunkering `20261223090000_drydock_bunkering`, drydock plan workflow + job orders `20261223120000_drydock_plan_workflow`, job order WBS fields `20261223130000_job_order_wbs`, notifications/priority/tasks, certificate renewal tasks, password reset tokens `20261228022539_password_reset_tokens`, and weather cache `20261228032131_weather_cache`).
- **Server Actions** in `src/actions/` perform all writes; each validates input, enforces RBAC via `requirePermission`, records audit entries and returns a typed `ActionResult`.
- **Auth** in `src/lib/auth.ts` (JWT cookie via `jose`, bcrypt hashes, session guard in `src/app/(app)/layout.tsx`), with password-recovery token helpers in `src/lib/password-reset.ts` and public routes `/forgot-password` and `/reset-password`. `src/lib/rbac.ts` holds the role matrix.
- **Files** in `src/lib/storage.ts` + routes `src/app/api/files/[token]/route.ts` (signed URL) and `src/app/api/files/open/[fileId]/route.ts` (session + module-permission-checked open).
- **Weather** in `src/lib/weather.ts` (Open-Meteo forecast/marine fetch, parsing, cache, cooldown and stale fallback), `src/lib/weather-shared.ts` (client-safe types, layers/legend, advisory thresholds), `src/lib/ph-ports.ts` (31 curated Philippine ports, including RoRo inter-island hubs tagged by operator), `src/actions/weather.ts` (authenticated pin/overview actions), and `src/app/(app)/weather/` (Leaflet map, forecast panel, macro summary and client orchestrator).
- **Digest** in `src/lib/digest.ts`, scheduler in `src/lib/scheduler.ts`, API in `src/app/api/cron/expiry/route.ts`.

```
prisma/            schema, migrations, seed.ts (pilot data)
scripts/           backup.ps1, restore.ps1
src/actions/       server actions per module (including weather.ts)
src/app/(app)/     authenticated pages: dashboard, vessels, certificates, maintenance, drydock, drydock/history, audits, opex, bunkering, tasks, notifications, weather, audit-log, settings, guide
src/app/api/       file delivery + cron endpoints
src/app/login/     sign-in page
src/components/    layout shell + shared UI (badges, dialogs, weather icon, export buttons…)
src/lib/           auth, rbac, storage, digest, weather, ph-ports, constants, dates, formatting, prisma client
storage/           private uploads (runtime, git-ignored)
logs/              digest log (runtime, git-ignored)
```

### Data model (core tables)

`users`, `vessels`, `certificates`, `stored_files` (private file registry), `equipment`, `defects_work_orders`, `audits_ncrs`, `ncr_evidence`, `safety_drills`, `fuel_opex_logs`, `drydock_jobs` (planned/actual dates, pre-drydock plan status and review trail, release/archive fields, optional link to its auto-posted OPEX drydock entry), `job_orders` (repair work items sequenced by repair order with estimated and actual cost), `bunker_entries` (quantity MT, price/MT, total, optional link to its auto-posted OPEX FUEL entry), `tasks` (standalone to-dos with urgency/importance overrides, assignee and optional drill source), `notifications` (in-app inbox with per-user dedupe keys), `password_reset_tokens` (hashed single-use recovery links with expiry and audit-friendly requester), `weather_cache` (Open-Meteo macro/location JSON payloads with `fetched_at`, `expires_at`, `last_attempt_at`, `last_error` — cache only, safe to rebuild), `audit_logs`, `digest_runs`, `settings`. Operational records are tied to a vessel (`vessel_id`) and users (`created_by_id`, approver, owner, etc.).

---

## 9. Known limitations and hardening checklist

This is a single-PC pilot build. Before exposing it beyond localhost:

- **Email** uses SMTP via `nodemailer` and is optional; set the `SMTP_*` / `MAIL_FROM` variables in `.env` to enable sending (log-only fallback otherwise).
- **Scheduler** runs in-process and assumes one app instance. If you scale to multiple app replicas, disable `ENABLE_SCHEDULER` and call `POST /api/cron/expiry` from an external scheduler instead.
- **HTTPS** - serve behind a reverse proxy (Caddy, Nginx, IIS ARR) with TLS, leave `COOKIE_SECURE` unset (the session cookie is `Secure` by default), and restrict who can reach port 3000. Password-reset requests have per-email/per-IP rate limiting (in-process and database-backed), but there is no general login throttling or MFA in this build; use strong passwords and a VPN if accessed remotely.
- **Secrets** — rotate `AUTH_SECRET`, `FILE_SIGNING_SECRET`, `CRON_SECRET` and the database password before production use; never commit `.env`.
- **Docker Desktop on Windows** must stay running for the portal and the 08:00 digest.
- **Single currency / timezone** — amounts are PHP, dates are Asia/Manila; no multi-currency or per-user timezone support.
- **No offline/PWA mode**, no SMS/push notifications, and exports are generated in the browser.
- **Weather** is a forecast-model overview from Open-Meteo on a coarse 2° grid — it is **not** live PAGASA radar/satellite, and pilot advisories are threshold-based planning hints only. Browser internet access is required for OpenStreetMap tiles and server outbound HTTPS for Open-Meteo. Vessel/tracking markers are intentionally not shown yet; add them with the tracking integration in a later pass. Weather cache payloads are transient and can be cleared by deleting `weather_cache` rows.
- **Restore testing** — run `scripts\restore.ps1` against a scratch copy before relying on it in an emergency, and keep backups off the PC.
- **Demo data** — delete or replace the seeded vessel, placeholder certificates/PDFs and demo accounts before any real operational use.

---

## 10. Seed content reference

The pilot seed (run at container start only when `RUN_SEED="true"`, and skipped automatically if any user or vessel exists) creates:

- 6 demo users (one per role), portal settings (company `Demo Shipping Lines`, approval threshold ₱50,000, digest recipients, alert marks 90/60/30/7),
- 1 vessel: **MV Island Horizon** (IMO 9876543, RORO, 1,250.50 GT, built 2008) — seeded as In Service and moved to **Drydock** status by the demo in-progress drydock job,
- 10 equipment items, 11 certificates (including one archived version with placeholder PDFs marked *SAMPLE PLACEHOLDER DOCUMENT*), 6 work orders across all statuses (including a high-value pending approval), 4 NCRs with sample evidence, 8 safety-drill records across the readiness matrix, 22 fuel / OPEX entries across recent months for the charts, and a few audit-log entries,
- 3 drydock jobs with 4 job orders each (WBS rows with contractor, per-order Start/End and — for the in-progress job — Days Spent and % Done): one completed job with a linked OPEX Drydock posting (₱5,125,000) released to **Drydock History** for the archive/PDF demo, one in-progress job with a partial actual cost (₱620,000, linked OPEX) and three open job orders, and one draft pre-drydock plan (four job orders, ₱1,250,000 estimated) awaiting submission to the Drydock Superintendent,
- 6 bunkering entries (VLSFO and MGO across six months), each linked to its auto-posted OPEX FUEL entry.

Databases that were seeded before the Drydock and Bunkering modules existed only need the migration applied (`npx prisma migrate deploy` or restart the app container); the seed does not add new rows to a database that already has users or vessels.
