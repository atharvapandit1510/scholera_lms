# Scholera LMS

A small course page for modules, course files, and announcements. It keeps the prototype's blue, gray, and status colors and uses persistent server-side data instead of generated records.

## Run locally

Requires Node.js 20 or newer.

```powershell
npm install
npm start
```

Open http://localhost:3000. Create modules, upload files (up to 50 MB each locally), publish modules, and post announcements. Local data is stored in `data/`; set `DATA_DIR` to move it. Local development allows edits without a password.

## Deploy on Vercel

Import this repository into Vercel (or deploy it with the Vercel CLI), then connect two storage integrations:

1. Create/connect a Neon Postgres database and make sure `DATABASE_URL` is available to the project.
2. Create and connect a **private** Vercel Blob store. The connection supplies `BLOB_STORE_ID` and Vercel-managed credentials; no public file URLs are exposed.
3. Add a strong `ADMIN_PASSWORD` environment variable in Vercel's project settings.
4. Deploy. The API creates its tables on the first request.

Vercel serves `index.html` and rewrites `/api/*` requests through the shared serverless function in `api/index.js`, which forwards to the Express API in `vercel-app.js`. Vercel's function request limit means this server-upload flow accepts files up to 4 MB. Local uploads allow up to 50 MB. The existing local JSON data in `data/` is not automatically copied to Neon; add that course content after deployment or migrate it separately.

The professor password is a shared write gate, not individual accounts or role-based identity. Course pages and published files are readable by anyone with the site URL; do not put sensitive student records in this app. Neon and Vercel Blob retain data across deployments.

## Scope

Course modules, publishing, file uploads/downloads, and announcements are persisted. Student/professor mode is a frontend view switch; the shared password protects writes. Email, phone notifications, student rosters, read receipts, and delivery reports from the prototype are not simulated or connected to external services.

## Verify

```powershell
npm test
```
