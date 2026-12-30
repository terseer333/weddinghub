# Deploying WeddingHub on Vercel (free)

Vercel serves the static frontend from `dist/` and runs the Go API as one serverless function
(`api/index.go`). You do not need to buy a domain: the free `https://<project>.vercel.app`
address works for invitation links and password-reset emails.

## 1. Create a free PostgreSQL database

The old Render database ended with the free plan, so create a new one. Neon's free plan works
(no card needed): create a project and copy the **pooled** connection string. It looks like
`postgresql://user:password@ep-xxxx-pooler.region.aws.neon.tech/neondb?sslmode=require`.

The API creates every table itself on first start (embedded migrations).

## 2. Import the repository into Vercel

1. vercel.com → Add New → Project → import `terseer333/weddinghub`.
2. Leave Framework Preset as **Other** and Root Directory as the repository root.
   `vercel.json` already sets the build command, output folder, and API routing.

## 3. Environment variables (Project → Settings → Environment Variables)

| Name | Value |
| --- | --- |
| `WEDDINGHUB_DATABASE_URL` | the Neon pooled connection string |
| `WEDDINGHUB_ALLOWED_ORIGINS` | `https://<project>.vercel.app` |
| `WEDDINGHUB_PUBLIC_BASE_URL` | `https://<project>.vercel.app` |
| `APP_BASE_URL` | `https://<project>.vercel.app` |
| `WEDDINGHUB_GOOGLE_CLIENT_ID` | optional; turns on Google sign-in (see `docs/GOOGLE_SIGN_IN.md`) |
| `WEDDINGHUB_GOOGLE_CLIENT_SECRET` | optional; the matching Google client secret |
| `WEDDINGHUB_ADMIN_EMAIL` | your admin email |
| `WEDDINGHUB_ADMIN_PASSWORD_HASH` | output of `cd backend && go run ./cmd/admin-hash` |
| `BREVO_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME` | only if you use password-reset email |

Never commit real values. `.env` stays local and is ignored by git.

## 4. Deploy and check

- `https://<project>.vercel.app/healthz` should return `{"status":"ok"}`.
- `/login`, `/dashboard`, `/event?token=…` and `/reset-password?token=…` should load.

## Notes

- The Hobby plan is free for personal, non-commercial projects.
- Sign-in throttling is kept in memory, so on serverless it resets when an instance restarts.
- Local development is unchanged: `cd backend && go run ./cmd`.
