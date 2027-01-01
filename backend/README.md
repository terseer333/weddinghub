# WeddingHub backend MVP

A Go standard-library HTTP API backed by PostgreSQL. Run from this directory:

```sh
go run ./cmd
```

Configuration comes from the environment. A `.env` file is loaded first when one is present —
`.env` in the working directory, or `../.env` so a file in the repository root works for a run
from this directory — and values already set in the environment always win, so a deployment's
variables are never overridden by a checked-in file. Copy the root template to start:

```sh
cp ../.env.example ../.env     # then set WEDDINGHUB_DATABASE_URL
```

The default address is `:8080`. When `WEDDINGHUB_ADDR` is unset, a `PORT` injected by a host such
as Render is used and the server binds `0.0.0.0` on that port.

`WEDDINGHUB_DATABASE_URL` is required and must be a PostgreSQL connection string, for example `postgres://weddinghub:secret@localhost:5432/weddinghub?sslmode=disable`. The process pings the database and applies the embedded migrations at startup, and it exits with a fatal error when the database is missing or unreachable.

Development CORS permits browser origins on `localhost`, `127.0.0.1`, and other loopback IPs (with any port) by default. Set `WEDDINGHUB_ALLOWED_ORIGINS` to a comma-separated exact allowlist to replace that default, for example `https://app.example.test,http://localhost:5173`. The legacy single-value `WEDDINGHUB_ALLOWED_ORIGIN` is also supported when the plural setting is unset. CORS never uses a wildcard, and preflight requests are restricted to `GET`, `POST`, `PUT`, `PATCH`, and `DELETE` with `Accept`, `Authorization`, and `Content-Type` request headers.

## API

All request and response bodies are JSON unless noted.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/healthz` | Health check |
| `POST` | `/api/auth/signup` | Create an account and return a session token once |
| `POST` | `/api/auth/login` | Verify email and password and return a session token |
| `POST` | `/api/auth/forgot-password` | Request a generic, rate-limited password reset email |
| `POST` | `/api/auth/reset-password` | Set a new password using a one-time reset token |
| `POST` | `/api/auth/logout` | Invalidate the session token used for the request |
| `GET` | `/api/auth/me` | Read the account behind a session token |
| `POST` | `/api/admin/login` | Sign in as the configured platform administrator |
| `POST` | `/api/admin/logout` | Invalidate the administrator session |
| `GET` | `/api/admin/me` | Confirm the administrator session |
| `GET` | `/api/admin/dashboard` | Real account and wedding statistics and recent records |
| `GET` | `/api/admin/users` | Search and filter registered accounts |
| `PATCH` | `/api/admin/users/{userID}/status` | Suspend or reactivate an account |
| `DELETE` | `/api/admin/users/{userID}` | Delete an account |
| `GET` | `/api/admin/weddings` | List wedding pages and linked owners |
| `PATCH` | `/api/admin/weddings/{weddingID}/status` | Change wedding visibility |
| `DELETE` | `/api/admin/weddings/{weddingID}` | Delete a wedding and its related records |
| `GET` | `/api/admin/audit-logs` | Read administrator audit history |
| `GET` | `/api/admin/login-attempts` | Read recent failed administrator sign-ins |
| `POST` | `/api/weddings` | Create a wedding aggregate |
| `GET` | `/api/weddings` | List weddings |
| `GET` | `/api/weddings/{weddingID}` | Read a wedding aggregate |
| `PUT` | `/api/weddings/{weddingID}` | Replace editable wedding/admin/content fields; invitations and guest responses are preserved |
| `DELETE` | `/api/weddings/{weddingID}` | Delete a wedding |
| `POST` | `/api/weddings/{weddingID}/invitations` | Create an invitation and return its raw token once |
| `POST` | `/api/weddings/{weddingID}/invitations/{invitationID}/send` | Deliver an invitation over the configured email/WhatsApp channels |
| `GET` | `/api/invitations/{token}` | Read the invitation and guest-safe wedding projection |
| `POST` | `/api/invitations/{token}/accept` | Accept an invitation |
| `POST` | `/api/invitations/{token}/decline` | Decline an invitation |
| `GET` | `/api/guest/{token}/dashboard` | For accepted invitations, read invitation, RSVP, guest-facing wedding fields, and published content |
| `PUT` | `/api/guest/{token}/rsvp` | Create or update the accepted invitation's RSVP |
| `POST` | `/api/guest/{token}/messages` | For accepted invitations, create a wedding-scoped guest message using `message` or `body` |
| `GET` | `/api/weddings/{weddingID}/admin/overview` | Invitation and attendance totals |

Content statuses are `draft`, `published`, and `hidden`. RSVP statuses are `attending`, `not_attending`, and `maybe`.

### Guest response contracts

`GET /api/invitations/{token}` returns:

```json
{
  "wedding": {
    "id": "...",
    "slug": "...",
    "title": "...",
    "partner_one": "...",
    "partner_two": "...",
    "date": "...",
    "venue": "...",
    "address": "...",
    "city": "...",
    "state": "...",
    "country": "...",
    "message": "...",
    "verse": "...",
    "dress_code": "...",
    "hero_image": "...",
    "template_id": "...",
    "events": [],
    "photos": [],
    "story_sections": [],
    "announcements": []
  },
  "invitation": { "id": "...", "guest_name": "...", "status": "pending", "max_party_size": 2 }
}
```

Optional scalar fields use `omitempty`. The four content arrays are always present and contain only `published` items. The projection does not serialize the wedding status, administrators, guest collection, invitations collection, RSVPs, guest messages, timestamps, or invitation token hashes.

`GET /api/guest/{token}/dashboard` returns the same `wedding` and `invitation` objects plus an optional `rsvp`. Pending or declined invitations receive `403 Forbidden`.

`POST /api/guest/{token}/messages` accepts exactly one non-empty alias, either `{"message":"Best wishes"}` or `{"body":"Best wishes"}`. Messages are trimmed and limited to 2,000 Unicode characters. The response is `201 Created` with `{"id":"...","wedding_id":"...","invitation_id":"...","body":"...","created_at":"..."}`. Pending or declined invitations receive `403 Forbidden`; the repository also rechecks invitation state atomically before storing the message.

### Invitation delivery

### Shared links

One link can be given to many people, who fill in their own details. Its address is `/join?link=...`.

- `GET /api/join/{link}` returns what the invitation and its form need, `404` for an unknown link and `410` for one that is turned off.
- `POST /api/join/{link}` takes `name`, `phone`, `email` and, for guests, `reply` (`attending`, `maybe`, `not_attending`), `party_size`, `guest_side` and `message`. It returns a personal token and the state `waiting` or `joined`. Committee members always wait.
- `GET /api/join-status/{token}` returns that state, or `404` once the request was declined.
- Owners use `GET /api/owner/sharing`, `/api/owner/shared-links`, `/api/owner/join-requests/{id}` and `PUT /api/owner/whatsapp-group`. Every change returns the full sharing state. The group link is only sent to the owner and to approved committee members.

Waiting people are kept in `join_requests`, apart from guests and members, until they are approved. The committee chat endpoints and messages still exist, but the pages no longer show them.

`POST /api/weddings/{weddingID}/invitations/{invitationID}/send` delivers an existing invitation. It is admin-authenticated and takes:

```json
{ "token": "<raw invitation token>", "channels": ["email", "whatsapp"] }
```

Only the token hash is stored, so the admin supplies the raw token and the API verifies `SHA-256(token)` against the stored hash before sending anything. `channels` is optional and defaults to every known channel. The response reports one result per requested channel:

```json
{ "wedding_id": "...", "invitation_id": "...", "results": [ { "channel": "email", "to": "guest@example.com", "status": "sent" } ] }
```

`status` is `sent`, `skipped` (channel not configured, or no recipient on file), or `failed`. Delivery is opt-in: with no channel configured the endpoint returns `503`, and when `WEDDINGHUB_PUBLIC_BASE_URL` is unset it cannot build the personal link and also returns `503`. A blank or mismatched token returns `400`/`403` and nothing is sent.

Delivery configuration (every variable is optional; a channel without complete configuration stays inactive):

| Variable | Purpose |
|---|---|
| `WEDDINGHUB_PUBLIC_BASE_URL` | Public origin used to build `.../event?token=...` links |
| `WEDDINGHUB_INVITATION_PATH` | Invitation path, default `/event` |
| `WEDDINGHUB_GOOGLE_CLIENT_ID` | Enables Google sign-in together with the secret; see `docs/GOOGLE_SIGN_IN.md` |
| `WEDDINGHUB_GOOGLE_CLIENT_SECRET` | Google client secret |
| `WEDDINGHUB_SMTP_HOST` | Enables the email channel; requires a from address or username |
| `WEDDINGHUB_SMTP_PORT` | SMTP port, default `587` |
| `WEDDINGHUB_SMTP_USERNAME` / `WEDDINGHUB_SMTP_PASSWORD` | SMTP credentials (PLAIN auth when a username is set) |
| `WEDDINGHUB_EMAIL_FROM` | From address, defaulting to the SMTP username |
| `WEDDINGHUB_WHATSAPP_TOKEN` / `WEDDINGHUB_WHATSAPP_PHONE_NUMBER_ID` | Enables the WhatsApp Cloud API channel |
| `WEDDINGHUB_WHATSAPP_API_VERSION` | Graph API version, default `v21.0` |
| `WEDDINGHUB_WHATSAPP_API_BASE` | Graph API base URL, default `https://graph.facebook.com` |

Recipient email addresses are parsed with `net/mail` before use, which rejects the CR/LF characters a header-injection attempt would need, and phone numbers are reduced to digits for the Cloud API.

### Invitation token handling

Invitation creation uses `crypto/rand` to generate a 256-bit URL-safe opaque token. Only its SHA-256 hash is retained in the repository and the hash is excluded from JSON. The raw token is returned only in the invitation-creation response. Treat that response and guest URLs as secrets; avoid logging them or placing them in analytics/referrer data. TLS is required outside local development.

## Authentication

`POST /api/auth/signup` accepts `{"email":"...","password":"...","display_name":"..."}`. Addresses are normalized (trimmed, lowercased) and must contain one `@` and a dotted domain; passwords must be at least 8 characters; `display_name` is optional and derived from the address when omitted. The response is `201 Created`:

```json
{ "user": { "id": "...", "email": "ada@example.com", "display_name": "Ada Admin", "role": "owner", "created_at": "..." },
  "session_token": "...", "expires_at": "..." }
```

`POST /api/auth/login` takes `{"email":"...","password":"..."}` and returns the same shape with `200 OK`. A wrong password and an unknown address both return `401` with `{"error":"email or password is incorrect"}`; the unknown-address path still performs a password verification so response timing does not reveal which addresses have accounts. A duplicate signup returns `409`.

Sessions last 30 days. `GET /api/auth/me` requires `Authorization: Bearer <session_token>` and returns the account; `POST /api/auth/logout` invalidates that one session. Session tokens are generated with the same 256-bit `crypto/rand` scheme as invitations and only their SHA-256 hash is stored. Suspended accounts cannot use their sessions.

Signup passwords use PBKDF2-HMAC-SHA256 (210,000 iterations, 16-byte random salt, 32-byte derived key) implemented on the standard library. The configured platform administrator may use a bcrypt hash supplied with `WEDDINGHUB_ADMIN_PASSWORD_HASH`; verification supports both formats. Generate that hash from `backend/` with:

Password reset email is sent using Brevo's HTTP API and has a separate provider from invitation SMTP. Configure `BREVO_API_KEY`, a Brevo-verified `EMAIL_FROM`, optional `EMAIL_FROM_NAME` (defaults to `WeddingHub`), and the public origin in `APP_BASE_URL`. Missing mail settings disable reset email with a startup warning, but do not stop the API. The endpoints intentionally return a generic response for known and unknown accounts. A reset link expires in 30 minutes, can be used once, invalidates other reset links and active sessions, and triggers a password-changed notification. Brevo 401 responses usually indicate a bad key; 400 often indicates an unverified sender. Check spam and Brevo email logs if delivery is delayed. Brevo's free tier has a daily limit of about 300 emails and may add a footer.

For Render, create a Brevo account, verify a sender under **Senders, Domains & Dedicated IPs → Senders**, and create an API key under **SMTP & API → API Keys**. Add the four environment variables above from the Render service's **Environment** page, then redeploy. Do not place real values in `.env.example` or commit them.

```sh
read -r -s -p 'Admin password: ' ADMIN_PASSWORD; printf '\n'
printf '%s' "$ADMIN_PASSWORD" | go run ./cmd/admin-hash
unset ADMIN_PASSWORD
```

Set the printed hash alongside `WEDDINGHUB_ADMIN_EMAIL` in Render. Startup creates or updates that account and resets it to active. Admin account changes and wedding moderation actions are recorded in the append-only audit log. Failed admin sign-ins are rate-limited per email and address and exposed to the admin console.

Account owners can restore and manage their linked wedding on another device with their session; high-entropy wedding capability tokens remain supported for legacy workspaces and invitation-based roles.

## Security and MVP limitations

This is an API foundation, **not complete production authentication or authorization**.

- Wedding endpoints accept either the wedding admin capability token or an active owner account session linked to that wedding; committee access still requires the matching wedding token or an accepted committee invitation. Sessions are stored in PostgreSQL and survive restarts.
- Guest links are bearer capabilities: anyone holding a valid invitation token can read that invitation's public projection and accept or decline it. Dashboard, RSVP, and message access additionally require the invitation to be accepted. Add revocation/rotation and rate limiting in production.
- The API requires PostgreSQL and no longer runs on an in-memory repository. `repository.MemoryRepository` is kept only as a test double for the API and domain tests, and is never used by `cmd`.
- SHA-256 is used only for high-entropy random session and invitation tokens. Signup passwords use PBKDF2; the configured platform administrator may use bcrypt.
- Input body size, unknown JSON fields, server timeouts, cache behavior, and basic browser security headers are constrained, but validation, audit logging, abuse protection, observability, CSRF/origin policy, and TLS termination still need production design.
- Photos are URL metadata only. Use private object storage, signed upload/download flows, MIME inspection, size limits, and malware scanning rather than accepting files into the API process.

## PostgreSQL storage

The API requires PostgreSQL and fails fast without it; there is no in-memory fallback. `repository.NewPostgresRepository` opens the connection pool, verifies connectivity with a ping, and applies the embedded migrations in `repository/migrations` before serving traffic. Applied migrations are recorded in `schema_migrations`, so startup is idempotent.

The wedding aggregate is normalized into `users`, `sessions`, `weddings`, `wedding_admins`, `committee_roles`, `guests`, `committee_members`, `invitations`, `events`, `photos`, `story_sections`, `announcements`, `planning_tasks`, `committee_messages`, `rsvps`, `guest_messages`, `shared_links`, and `join_requests`. Every child table carries a `wedding_id` foreign key with `ON DELETE CASCADE`, so deleting a wedding removes its whole aggregate.

Storage guarantees:

1. Invitation and admin capability hashes live in uniquely indexed text columns and are compared by equality; raw tokens are never stored.
2. Invitation acceptance, RSVP upsert, guest/committee materialization, and guest messages run in transactions. State transitions lock the invitation row with `SELECT ... FOR UPDATE` before reading it, so concurrent acceptance or RSVP writes cannot interleave.
3. Unique constraints enforce one normalized email per user and one slug and one admin hash per wedding. PostgreSQL errors are mapped onto the repository's `ErrNotFound`/`ErrConflict`/`ErrInvalidStatus` sentinels.
4. Each repository call runs with its own context deadline, `timestamptz` is used throughout, and the pool is bounded.
5. `UpdateWedding` replaces the editable content collections and admin roster while preserving invitations, guests, committee state, planning tasks, RSVPs, guest messages, the admin token hash, and the creation time, matching the previous in-memory semantics.

`repository.MemoryRepository` is kept only as a test double for the API and domain tests.

### Testing against PostgreSQL

Unit tests are hermetic. The PostgreSQL repository tests run only when `WEDDINGHUB_TEST_DATABASE_URL` is set, and they truncate the aggregate tables before each test:

```sh
cd backend
WEDDINGHUB_TEST_DATABASE_URL="postgres://localhost:5432/weddinghub_test?sslmode=disable" go test ./repository/ -run Postgres -v
```

## Validation

```sh
go test ./...
go test -race ./...
go vet ./...
```

The PostgreSQL repository tests are skipped unless `WEDDINGHUB_TEST_DATABASE_URL` points at a disposable database (see above).
