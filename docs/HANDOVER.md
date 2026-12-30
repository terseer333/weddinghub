# WeddingHub handover

## Owner dashboard

The refreshed owner dashboard is served at `/dashboard`. Its plain HTML,
CSS, and JavaScript live in `frontend/pages/dashboard.html`,
`frontend/pages/dashboard.css`, and `frontend/pages/dashboard.js`. The previous owner dashboard is preserved at
`/dashboard.old` and continues using the original root scripts.

`GET /api/dashboard` requires `Authorization: Bearer <session_token>`. It selects the
first wedding linked to the authenticated user through `wedding_admins`; it does not
accept a wedding identifier from the browser. Session validation and owner lookup use
the existing auth and repository methods.

### Sidebar navigation check

The current sidebar routes dashboard sections to the matching anchors on
`/dashboard`; the invitation preview opens `/event?preview=admin`
and its return button goes back to the dashboard. Existing `rsvps.html` and
`create-event.html` aliases redirect to the new dashboard. Dashboard requests retain
the browser session token and redirect to `/login` after a `401`.

Guests, messages, events, committee, photos and story, announcements, wedding
information, Card Studio and Help each have their own page.

### My account

`/account` lets couples and planners change their name, login email and password,
connect or disconnect Google, log out other devices, switch between a personal and a
planner account, and delete the account. The API is in `backend/api/account.go`.
The administrator's email and password are changed in the hosting settings instead.

### Guest links

Copying a guest link or sending a reminder creates a new link and keeps the earlier ones
working (migration 009). "Cancel old links" on the Guests page stops them.

Every visitor sees the wedding date and event times as they are at the venue. Each wedding stores the
venue's time zone (migration 010), which the couple can change on the Wedding information page. A wedding
from before that takes the zone of the couple's browser the next time they open their pages.

The response is assembled from the existing wedding aggregate: invitations, RSVP
records, committee members and tasks, events, published announcements, photos, story
sections, guest messages, wedding details, and the owner's profile. Date/time activity
labels are formatted by Go.

## Current data limitations

- Invitation views are not tracked, so the dashboard shows unread guest messages instead.
- `shareUrl` is empty. Existing guest links require an individual token, and only its
  one-way hash is stored, so a generic wedding invitation URL cannot be recovered.
- `households` counts guest invitations. `guests.total` sums each invitation's
  `max_party_size`, which is invitation capacity, since the schema has no household
  model and does not store every expected party member before RSVP.

## Local checks

The API module is `backend/`. Set `WEDDINGHUB_DATABASE_URL` to a local PostgreSQL
database before starting the app. The current dashboard endpoint returns `404` when a
valid owner session has no linked wedding, and `401` for missing, expired, or suspended
sessions.
