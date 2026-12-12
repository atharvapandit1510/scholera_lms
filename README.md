# Scholera LMS

A small, deployable course page for modules, course files, and announcements. It keeps the prototype's blue, gray, and status colors, but replaces generated demo records and browser-only storage with a Node API and persistent server-side data.

## Run locally

Requires Node.js 20 or newer.

```powershell
npm install
npm start
```

Open http://localhost:3000. Create modules, upload files (up to 50 MB each), publish modules, and post announcements. The default local data directory is `data/`; set `DATA_DIR` to move it. Local development allows edits without a password.

## Deploy on Render

The included `render.yaml` configures a Node web service and a 1 GB persistent disk at `/var/data`. In Render, create a Blueprint from this repository and set a strong `ADMIN_PASSWORD` secret in the service environment before the first deploy. Production startup intentionally fails without it. Professor write actions prompt for this shared password; students can view published modules, download files, and read announcements without it. Use HTTPS, which Render provides.

The shared password is a simple small-course gate, not individual accounts or role-based identity. Do not put sensitive student records in this app. Course data and uploads live on the mounted disk; back that disk up before significant use. A persistent disk requires a paid Render service and supports one app instance.

## Scope

Course modules, publishing, file uploads/downloads, and announcements are persisted. Student/professor mode is a frontend view switch; the shared password protects writes. Email, phone notifications, student rosters, read receipts, and delivery reports from the prototype are not simulated or connected to external services.

## Verify

```powershell
npm test
```