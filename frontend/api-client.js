(() => {
  const API_URL_KEY = "weddinghub_api_url";
  const API_ID_KEY = "weddinghub_api_wedding_id";
  const ADMIN_TOKEN_KEY = "weddinghub_admin_token";
  const SESSION_KEY = "weddinghub_session_token";
  const ACCOUNT_KEY = "weddinghub_account_type";
  const PLANNER_WEDDING_KEY = "weddinghub_planner_wedding";
  const LOOPBACK_HOST = /^(localhost|0\.0\.0\.0|::1|\[::1\]|127(?:\.\d{1,3}){3})$/i;
  const baseURL = () => {
      const configured = localStorage.getItem(API_URL_KEY) || window.WEDDINGHUB_API_URL;
      if (configured) return configured.replace(/\/$/, "");
      // A loopback page is usually fronted by a separate dev server (for example
      // `python3 -m http.server 5500`), so it falls back to the API's default port.
      if (LOOPBACK_HOST.test(location.hostname || "")) return "http://localhost:8080";
      // Otherwise the backend is serving this page and /api from one origin (a deployed
      // host such as Render), so reuse it. A file:// page has no origin and needs an
      // explicit URL in Settings.
      if (location.protocol === "http:" || location.protocol === "https:") return location.origin;
      return "";
    };

  // The API is mandatory: WeddingHub stores every wedding in PostgreSQL behind this
  // API, so there is no offline mode and no local demo fallback. Every failure here
  // is surfaced to the user instead of being swallowed.
  const ERROR_STYLE_ID = "weddinghub-api-error-style";
  const ERROR_ID = "weddinghub-api-error";
  let fatalShown = false;

  function ensureErrorStyles() {
    if (document.getElementById(ERROR_STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = ERROR_STYLE_ID;
    style.textContent = [
      "#" + ERROR_ID + "{position:fixed;inset:0;z-index:100000;display:none;align-items:center;justify-content:center;padding:1.5rem;background:rgba(24,19,14,.82);backdrop-filter:blur(5px)}",
      "#" + ERROR_ID + ".show{display:flex}",
      "#" + ERROR_ID + " .weddinghub-api-error__card{max-width:32rem;width:100%;background:#fbf7ef;color:#2c2418;border:1px solid rgba(180,150,90,.5);border-radius:18px;padding:2rem;box-shadow:0 30px 80px rgba(0,0,0,.35);font-family:inherit;text-align:center}",
      "#" + ERROR_ID + " h1{font-size:1.4rem;margin:0 0 .75rem}",
      "#" + ERROR_ID + " p{margin:.5rem 0;line-height:1.5}",
      "#" + ERROR_ID + " .weddinghub-api-error__hint{opacity:.75;font-size:.9rem}",
      "#" + ERROR_ID + " button{margin-top:1.25rem;cursor:pointer;border:0;border-radius:999px;padding:.75rem 1.5rem;background:#2d4030;color:#f7f4ed;font:inherit}"
    ].join("");
    document.head.appendChild(style);
  }

  // showFatalError covers the page with a blocking explanation when the API cannot be
  // reached. It is the only "degraded" state: the app never falls back to local data.
  function showFatalError(message, title, hint) {
    if (fatalShown) return;
    fatalShown = true;
    const build = () => {
      ensureErrorStyles();
      let overlay = document.getElementById(ERROR_ID);
      if (!overlay) {
        overlay = document.createElement("div");
        overlay.id = ERROR_ID;
        overlay.setAttribute("role", "alertdialog");
        overlay.setAttribute("aria-modal", "true");
        overlay.innerHTML = '<div class="weddinghub-api-error__card">' +
          "<h1></h1>" +
          '<p class="weddinghub-api-error__message"></p>' +
          '<p class="weddinghub-api-error__hint"></p>' +
          '<button type="button" class="weddinghub-api-error__retry">Reload</button></div>';
        document.body.appendChild(overlay);
        overlay.querySelector(".weddinghub-api-error__retry").addEventListener("click", () => location.reload());
      }
      overlay.querySelector("h1").textContent = title || "WeddingHub can\u2019t be reached";
      overlay.querySelector(".weddinghub-api-error__hint").textContent = hint || "Check your internet connection, then reload the page.";
      overlay.querySelector(".weddinghub-api-error__message").textContent = message || "The API is unavailable.";
      overlay.classList.add("show");
    };
    if (document.body) build();
    else document.addEventListener("DOMContentLoaded", build);
  }

  async function request(path, options = {}) {
    const endpoint = baseURL();
    if (!endpoint) throw new Error("No API URL is configured for this page. Open WeddingHub through its server, or set an API URL in Settings.");
    if (/^\/api\/(owner\/|dashboard(\?|$))/.test(path)) options = { ...options, headers: { ...weddingHeader(), ...(options.headers || {}) } };
    const writes = options.method && options.method !== "GET";
    if (writes) markKeptStale();
    let response;
    try {
      response = await fetch(endpoint + path, {
        ...options,
        // Content-Type is not CORS-safelisted. Adding it to bodyless GET requests
        // forces a preflight round trip when the frontend and API use different
        // origins (common in local development and split hosting).
        headers: { ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) }
      });
    } catch (_) {
      const error = new Error("WeddingHub API is unreachable at " + endpoint + ". Start the API server and reload.");
      error.status = 0;
      throw error;
    }
    if (writes) markKeptStale(); // again, for a read that started while this was being saved
    // A static host answers /api paths with its own HTML, so treat non-JSON success
    // responses as an unreachable API instead of parsing markup as data.
    const contentType = response.headers.get("content-type") || "";
    if (response.ok && response.status !== 204 && !contentType.includes("application/json")) {
      const error = new Error("WeddingHub API is unreachable at " + endpoint + ". This page is not served by the WeddingHub API; set its URL in Settings.");
      error.status = 0;
      throw error;
    }
    const body = response.status === 204 ? null : await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(body?.error || `API request failed (${response.status})`);
      error.status = response.status;
      if (response.status === 403 && response.url.includes("/api/owner/") && isPlanner()) closeWedding();
      throw error;
    }
    return body;
  }

  // A planner manages several client weddings, so every page works on the wedding chosen on
  // /weddings. The choice is read once per page load and kept per tab, so choosing another
  // wedding in a second tab never redirects edits already open in the first.
  const read = (store, key) => { try { return store.getItem(key) || ""; } catch (_) { return ""; } };
  const isPlanner = () => read(localStorage, ACCOUNT_KEY) === "planner";
  let plannerWedding = read(sessionStorage, PLANNER_WEDDING_KEY) || read(localStorage, PLANNER_WEDDING_KEY);
  if (plannerWedding && isPlanner()) sessionStorage.setItem(PLANNER_WEDDING_KEY, plannerWedding);
  function selectedWedding() { return isPlanner() ? plannerWedding : ""; }
  function weddingHeader() { const id = selectedWedding(); return id ? { "X-Wedding-ID": id } : {}; }
  function currentWeddingID() { return isPlanner() ? plannerWedding : localStorage.getItem(API_ID_KEY); }
  function rememberWeddingID(id) { if (isPlanner()) selectWedding(id); else localStorage.setItem(API_ID_KEY, id); }
  function forgetWeddingID() { if (isPlanner()) forgetSelection(); else localStorage.removeItem(API_ID_KEY); }
  function selectWedding(id) {
    plannerWedding = id;
    sessionStorage.setItem(PLANNER_WEDDING_KEY, id);
    localStorage.setItem(PLANNER_WEDDING_KEY, id);
  }
  function forgetSelection() {
    plannerWedding = "";
    sessionStorage.removeItem(PLANNER_WEDDING_KEY);
    localStorage.removeItem(PLANNER_WEDDING_KEY);
  }
  function closeWedding() { forgetSelection(); location.replace("/weddings"); }
  // Remembers what kind of account is signed in. Returns true when it changed.
  function rememberAccount(user) {
    const type = user && user.account_type === "planner" ? "planner" : "couple";
    const changed = (read(localStorage, ACCOUNT_KEY) || "couple") !== type;
    localStorage.setItem(ACCOUNT_KEY, type);
    return changed;
  }
  // Clears another account's wedding from this browser before someone else starts working in it.
  function clearWorkspace() {
    forgetSelection();
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    localStorage.removeItem(API_ID_KEY);
    if (window.WeddingHub) window.WeddingHub.resetData();
  }

  // Each tab keeps what it last loaded, so the next page opens at once while the server is asked for
  // anything newer. It belongs to one sign-in and one wedding, and anyone else's is ignored.
  const KEPT_PREFIX = "weddinghub_kept_";
  const keptOwner = () => `${sessionToken().slice(-12)}:${selectedWedding()}`;
  let changes = 0;
  function kept(name) {
    try { const copy = JSON.parse(sessionStorage.getItem(KEPT_PREFIX + name)); return copy && copy.owner === keptOwner() ? copy.value : null; }
    catch (_) { return null; }
  }
  function keep(name, value) {
    try { sessionStorage.setItem(KEPT_PREFIX + name, JSON.stringify({ owner: keptOwner(), value })); }
    catch (_) { try { sessionStorage.removeItem(KEPT_PREFIX + name); } catch (_) { /* storage is off; pages load as usual */ } }
  }
  // After a change is saved, the kept details are out of date and must not be shown again.
  function markKeptStale() { changes++; keep("stale", true); }
  function forgetKept() { ["workspace", "summary", "user", "stale"].forEach(name => { try { sessionStorage.removeItem(KEPT_PREFIX + name); } catch (_) { /* nothing was kept */ } }); }

  // requireAPI verifies the backend is reachable before a page renders or acts. It
  // throws so callers can show showFatalError rather than silently degrade.
  async function requireAPI() {
    await request("/healthz");
    return true;
  }

  // Admin capability token issued once when the wedding is created.
  function adminToken() { return localStorage.getItem(ADMIN_TOKEN_KEY) || ""; }
  function storeAdminToken(token) { if (token) localStorage.setItem(ADMIN_TOKEN_KEY, token); }

  // Browser session issued by /api/auth/login or /api/auth/signup. Session tokens are
  // deliberately kept separate from the wedding admin capability token.
  function sessionToken() { return localStorage.getItem(SESSION_KEY) || ""; }
  function storeSession(token) { forgetKept(); if (token) localStorage.setItem(SESSION_KEY, token); }
  function clearSession() {
    // A planner's client details must not be left behind for the next person on this browser.
    if (isPlanner()) clearWorkspace();
    forgetKept();
    localStorage.removeItem(ACCOUNT_KEY);
    localStorage.removeItem(SESSION_KEY);
  }
  function sessionHeader() { const value = sessionToken(); return value ? { Authorization: `Bearer ${value}` } : {}; }

  // Every way of signing in answers with a session, except a Google sign-in that still needs an
  // answer from the visitor.
  async function signIn(path, details) {
    const response = await request(path, { method: "POST", body: JSON.stringify(details) });
    if (!response || !response.session_token) return response;
    storeSession(response.session_token);
    rememberAccount(response.user);
    if (isPlanner()) clearWorkspace();
    return response;
  }
  async function signup(credentials) { return signIn("/api/auth/signup", credentials); }
  async function login(credentials) { return signIn("/api/auth/login", credentials); }
  async function google(details) { return signIn("/api/auth/google", details); }
  async function finishGoogle(details) { return signIn("/api/auth/google/finish", details); }
  async function authProviders() { return request("/api/auth/providers"); }

  // Lists the weddings this account manages, with each one's progress.
  async function myWeddings() { return request("/api/weddings/mine", { headers: sessionHeader() }); }

  // Creates a client's wedding for the signed-in planner. The account itself manages the wedding,
  // so the one-time admin token is not kept. A repeated pair of names gets a unique address.
  async function addClientWedding({ partnerOne, partnerTwo, date }) {
    const blank = JSON.parse(JSON.stringify(window.WeddingHub.resetData()));
    const base = weddingSlug(partnerOne, partnerTwo) || "wedding";
    Object.assign(blank.wedding, { brideName: partnerOne, groomName: partnerTwo, date: date ? `${date}T10:00:00` : "",
      message: `${partnerOne} & ${partnerTwo} invite you to share in the joy of their wedding celebration.` });
    for (let attempt = 0; ; attempt++) {
      blank.wedding.slug = attempt ? `${base}-${Math.random().toString(36).slice(2, 7)}` : base;
      try {
        const created = await request("/api/weddings", { method: "POST", headers: sessionHeader(), body: JSON.stringify({ ...toAPI(blank), time_zone: window.WeddingHub.browserZone() }) });
        return created.wedding;
      } catch (error) { if (error.status !== 409 || attempt >= 3) throw error; }
    }
  }

  async function forgotPassword(email) {
    return request("/api/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) });
  }
  async function resetPassword(token, password) {
    return request("/api/auth/reset-password", { method: "POST", body: JSON.stringify({ token, password }) });
  }

  async function logout() {
    try {
      if (sessionToken()) await request("/api/auth/logout", { method: "POST", headers: sessionHeader() });
    } finally {
      clearSession();
    }
  }

  // Resolves the stored session to its account, or null when it is missing, expired, or
  // rejected. A null result means the visitor must sign in again.
  // Only a 401 means signed out; a slow or failing server is retried once, then reported.
  async function currentUser() {
    if (!sessionToken()) return null;
    for (let attempt = 0; ; attempt++) {
      try { return await request("/api/auth/me", { headers: sessionHeader() }); }
      catch (error) {
        if (error.status === 401) return null;
        if (attempt >= 1) throw error;
        await new Promise(resolve => setTimeout(resolve, 1200));
      }
    }
  }
  function authHeader(token) {
    // A browser session is a valid fallback credential: the API accepts it for accounts that
    // administer the wedding, so an owner never depends on the one-time admin token.
    const value = token || adminToken() || sessionToken();
    return value ? { Authorization: `Bearer ${value}` } : {};
  }

  function toAPI(data) {
    const w = data.wedding;
    return {
      slug: w.slug, title: `${w.brideName} & ${w.groomName}`, partner_one: w.brideName,
      partner_two: w.groomName, date: w.date ? new Date(w.date).toISOString() : null, status: w.status,
      venue: w.venue, address: w.address, city: w.city, state: w.state, country: w.country,
      message: w.message, verse: w.verse, dress_code: w.dressCode, hero_image: w.heroImage,
      template_id: w.templateId, card_config: w.cardConfig || null, committee_roles: data.committeeRoles || [],
      admins: [], guests: [], invitations: [], rsvps: [], guest_messages: [],
      events: data.events.map(e => ({ id: apiID(e.id), name: e.name, description: e.description,
        starts_at: window.WeddingHub.venueMoment(`${e.date}T${e.time || "00:00"}`, window.WeddingHub.venueZone(w)), venue: e.venue,
        address: e.address, status: e.status })),
      photos: data.photos.map((p, i) => ({ id: apiID(p.id), url: p.url, alt_text: p.caption,
        caption: p.caption, sort_order: i + 1, status: p.status })),
      story_sections: data.stories.map((s, i) => ({ id: apiID(s.id), title: s.title,
        body: s.content, sort_order: s.order || i + 1, status: s.status })),
      announcements: data.announcements.map(a => ({ id: apiID(a.id), title: a.title, body: a.message,
        audience: a.audience || "public", author_name: a.authorName || "",
        created_at: a.createdAt ? new Date(a.createdAt).toISOString() : null,
        published_at: a.status === "published" && a.date ? new Date(`${a.date}T12:00:00Z`).toISOString() : null,
        status: a.status }))
    };
  }

  function apiID(value) {
    return /^[a-f0-9]{32}$/.test(value || "") ? value : "";
  }

  // weddingSlug is the single place the couple's names become a wedding address. Signup writes it
  // first; bootstrap re-derives it whenever a working copy has lost it.
  function weddingSlug(brideName, groomName) {
    return `${brideName}-and-${groomName}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }

  // notLinked marks a workspace with no server wedding behind it. That is a state the visitor can
  // act on, not an API outage, so callers report it instead of blocking the page.
  function notLinked(message) {
    const error = new Error(message);
    error.code = "wedding_not_linked";
    return error;
  }

  function normalizeProfile(profile) {
    return { id: profile.id || "", role: profile.role || "", displayName: profile.display_name || "",
      avatar: profile.avatar || "", updatedAt: profile.updated_at || "" };
  }

  // Announcements saved before dates were recorded carry the year 1; show no date for those.
  function announcementDay(item) {
    const at = [item.published_at, item.created_at].find(value => value && !String(value).startsWith("0001"));
    return at ? window.WeddingHub.localDay(at) : "";
  }

  function mergeAPI(data, source) {
    // The committee view sends its shared lists beside the wedding rather than inside it.
    const shared = {};
    if (source.wedding && source.actor) {
      ["planning_tasks", "committee_members", "announcements"].forEach(key => { if (Array.isArray(source[key])) shared[key] = source[key]; });
    }
    const w = source.wedding ? { ...source.wedding, ...shared } : source;
    // Blank fields keep the working copy's value, so the copy starts clean for each wedding. Planners,
    // helpers and guests can all open more than one wedding in the same browser.
    if (w.id && (isPlanner() || data.wedding?.id) && data.wedding?.id !== w.id) data = window.WeddingHub.resetData();
    if (source.profile) data.myProfile = normalizeProfile(source.profile);
    if (Array.isArray(source.profiles)) data.profiles = source.profiles.map(normalizeProfile);
    data.wedding = { ...data.wedding, id: w.id, slug: w.slug, brideName: w.partner_one,
      groomName: w.partner_two, date: w.date, timeZone: w.time_zone || "", status: data.wedding.status,
      venue: w.venue || data.wedding.venue, address: w.address || data.wedding.address,
      city: w.city || data.wedding.city, state: w.state || data.wedding.state,
      country: w.country || data.wedding.country, message: w.message || data.wedding.message,
      verse: w.verse || data.wedding.verse, dressCode: w.dress_code || data.wedding.dressCode,
      heroImage: Object.hasOwn(w, "hero_image") ? (w.hero_image || "") : data.wedding.heroImage, templateId: w.template_id || data.wedding.templateId,
      cardConfig: w.card_config || data.wedding.cardConfig };
    if (w.committee_roles) {
      data.committeeRoles = w.committee_roles.map(r => ({ id: r.id, name: r.name, description: r.description || "" }));
    }
    if (w.events) data.events = w.events.map(e => {
      const { day, time } = window.WeddingHub.venueTime(e.starts_at, window.WeddingHub.venueZone(w));
      return { id: e.id, name: e.name, description: e.description, date: day, time, venue: e.venue, address: e.address, status: e.status };
    });
    if (w.photos) data.photos = w.photos.map(p => ({ id: p.id, url: p.url, caption: p.caption || p.alt_text, status: p.status }));
    if (w.story_sections) data.stories = w.story_sections.map((s, i) => ({ id: s.id, year: data.stories[i]?.year || "Our story",
      title: s.title, content: s.body, order: s.sort_order, status: s.status }));
    if (w.announcements) data.announcements = w.announcements.map(a => ({ id: a.id, title: a.title,
      message: a.body, audience: a.audience || "public", authorName: a.author_name || "", createdAt: a.created_at || "",
      date: announcementDay(a), status: a.status }));
    if (w.committee_members) {
      data.committeeMembers = w.committee_members.map((member, index) => {
        const local = data.committeeMembers?.find(item => item.apiInvitationId === member.invitation_id);
        return { id: local?.id || `cm_${member.id || index}`, apiMembershipId: member.id, apiInvitationId: member.invitation_id,
          name: local?.name || member.name, email: local?.email || member.email || "", title: local?.title || member.title || "",
          phone: member.phone || "", invitationStatus: data.committeeMembers?.find(item => item.apiInvitationId === member.invitation_id)?.invitationStatus || "accepted",
          token: local?.token || "", joinedAt: member.joined_at || "" };
      });
    }
    if (w.planning_tasks) data.planningTasks = w.planning_tasks.map(t => ({ id: t.id, title: t.title, details: t.details || "",
      assignedTo: t.assigned_to || "", dueOn: t.due_on || "", status: t.status, createdBy: t.created_by || "" }));
    if (w.committee_chat) data.committeeChat = w.committee_chat.map(c => ({ id: c.id, authorId: c.author_id || c.author_name,
      authorName: c.author_name, authorRole: c.author_role, body: c.body, createdAt: c.created_at }));
    if (w.invitations) {
      w.invitations.forEach(invitation => {
        if (invitation.type === "committee") {
          const member = data.committeeMembers?.find(item => item.apiInvitationId === invitation.id || item.email === invitation.guest_email);
          if (!member) return;
          member.apiInvitationId = invitation.id;
          member.invitationStatus = invitation.status;
        } else {
          const guest = data.guests.find(item => item.apiInvitationId === invitation.id || item.email === invitation.guest_email);
          if (!guest) return;
          guest.apiInvitationId = invitation.id;
          if (invitation.status === "accepted") { guest.invitationStatus = "accepted"; guest.rsvp = "attending"; }
          if (invitation.status === "declined") { guest.invitationStatus = "declined"; guest.rsvp = "declined"; }
          const response = (w.rsvps || []).find(item => item.invitation_id === invitation.id);
          if (response) { guest.rsvp = response.status === "not_attending" ? "declined" : response.status; guest.partySize = response.party_size; }
        }
      });
    }
    if (w.guest_messages) {
      const invitations = w.invitations || [];
      const existingStatus = new Map(data.messages.map(item => [item.id, item.status]));
      data.messages = w.guest_messages.map(message => {
        const invitation = invitations.find(item => item.id === message.invitation_id);
        return { id: message.id, guestId: message.invitation_id, name: invitation?.guest_name || "Invited guest",
          message: message.body, status: existingStatus.get(message.id) || "pending", date: String(message.created_at).slice(0, 10) };
      });
    }
    WeddingHub.saveData(data);
    return data;
  }

  // bootstrap loads the wedding from the API and seeds it on first run. It throws when
  // the API is unreachable; there is no local demo fallback.
  async function bootstrap(data) {
    const working = data.wedding || (data.wedding = {});
    // Signup is the only place a slug is ever written, so a working copy that lost it (a seed
    // reset, cleared storage, or a second device) cannot be matched against the API at all.
    // Re-deriving it from the couple's names keeps that browser able to find or create the wedding.
    if (!working.slug && working.brideName && working.groomName) {
      working.slug = weddingSlug(working.brideName, working.groomName);
    }
    let weddingID = currentWeddingID();
    const adminHeaders = authHeader();
    if (weddingID && (adminToken() || sessionToken())) {
      try {
        const remote = await request(`/api/weddings/${weddingID}`, { headers: adminHeaders });
        return { data: mergeAPI(data, remote), weddingID };
      } catch (error) {
        // 404 means it is gone; 403 means this account does not administer it. Either way,
        // start over rather than trapping the page behind a blocking API error.
        if (error.status !== 404 && error.status !== 403) throw error;
        console.info("Stored API wedding is not available to this account; re-bootstrapping.", error);
        forgetWeddingID();
        weddingID = null;
      }
    }
    // A signed-in account adopts the wedding it already administers, so signing in again or
    // using a new browser does not need the one-time admin capability token.
    // A planner chooses or adds a wedding on /weddings; nothing is created on their behalf here.
    if (isPlanner()) return { data, weddingID: "" };
    let remote = null;
    if (sessionToken()) {
      try {
        const owned = await request("/api/weddings/mine", { headers: sessionHeader() });
        const mine = Array.isArray(owned) ? owned.find(item => item && item.id) : null;
        if (mine) remote = await request(`/api/weddings/${mine.id}`, { headers: adminHeaders });
      } catch (_) { remote = null; }
    }
    if (!remote && data.wedding.slug) {
      // The public lookup only returns { id, slug }, so load the full record with this
      // browser's admin token and keep local names if that is not possible.
      const weddings = await request(`/api/weddings?slug=${encodeURIComponent(data.wedding.slug)}`);
      const found = Array.isArray(weddings) ? weddings.find(w => w.slug === data.wedding.slug) : null;
      if (found) {
        // Adopt only a wedding this browser can administer; another couple's slug gets a unique suffix.
        try { remote = await request(`/api/weddings/${found.id}`, { headers: adminHeaders }); }
        catch (_) { data.wedding.slug = `${data.wedding.slug}-${Math.random().toString(36).slice(2, 6)}`; }
      }
    }
    let createdNow = false;
    if (!remote) {
      // A wedding is created from the working copy, which signup fills with real details.
      // Without those, do not invent a placeholder wedding on a fresh deployment.
      if (!data.wedding.slug || !data.wedding.brideName || !data.wedding.groomName) {
        return { data, weddingID: "" };
      }
      const created = await request("/api/weddings", { method: "POST", headers: sessionHeader(), body: JSON.stringify({ ...toAPI(data), time_zone: window.WeddingHub.browserZone() }) });
      storeAdminToken(created.admin_token);
      remote = created.wedding;
      createdNow = true;
    }
    weddingID = remote.id; rememberWeddingID(weddingID);
    // Only a wedding this browser just created receives the working copy's invitations; an
    // adopted wedding already has its own.
    for (const guest of (createdNow ? data.guests : [])) {
      const created = await createInvitation(weddingID, guest);
      guest.token = created.token;
      guest.apiInvitationId = created.invitation.id;
      if (guest.rsvp === "attending") {
        await respond(guest.token, "accept", "guest");
        await updateRSVP(guest.token, "attending", guest.partySize);
      } else if (guest.rsvp === "declined") await respond(guest.token, "decline");
    }
    for (const member of (createdNow ? data.committeeMembers || [] : [])) {
      const created = await createInvitation(weddingID, { ...member, type: "committee", committeeTitle: member.title });
      member.token = created.token;
      member.apiInvitationId = created.invitation.id;
      if (member.invitationStatus === "accepted") await respond(member.token, "accept", "committee");
      else if (member.invitationStatus === "declined") await respond(member.token, "decline");
    }
    WeddingHub.saveData(data);
    return { data: mergeAPI(data, remote), weddingID };
  }

  // Fills a blank working copy with the couple's details, then creates the wedding for this account.
  async function startWedding({ partnerOne, partnerTwo, date }) {
    const data = WeddingHub.resetData();
    Object.assign(data.wedding, {
      brideName: partnerOne, groomName: partnerTwo, date: date ? `${date}T10:00:00` : "",
      slug: weddingSlug(partnerOne, partnerTwo),
      message: `${partnerOne} & ${partnerTwo} invite you to share in the joy of their wedding celebration.`
    });
    WeddingHub.saveData(data);
    forgetWeddingID();
    const linked = await bootstrap(data);
    if (linked && linked.data) WeddingHub.saveData(linked.data);
    return linked;
  }

  async function saveWedding(data) {
    const id = currentWeddingID();
    if (!id) {
      // Nothing can be written without a wedding to write to, so a first save asks bootstrap to
      // resolve one. When even that finds no wedding, say so instead of reporting a sync.
      const linked = await bootstrap(data);
      if (!linked.weddingID) {
        throw notLinked("This workspace is not linked to a wedding on the server yet, so nothing was saved. Reload the page to reconnect, then try again.");
      }
      return linked.data;
    }
    const remote = await request(`/api/weddings/${id}`, { method: "PUT", body: JSON.stringify(toAPI(data)), headers: authHeader() });
    return mergeAPI(data, remote);
  }
  async function ownerWorkspace() {
    const before = changes, old = kept("workspace");
    const photos = new Map((old?.versions || []).map((version, i) => [version, old.wedding.photos[i].url]));
    // Photos are by far the largest part, so the server leaves out the ones named here.
    const wedding = await request(`/api/owner/workspace?photos=${[...photos.keys()].join(",")}`, { headers: sessionHeader() });
    const versions = wedding.photo_versions || [];
    delete wedding.photo_versions;
    versions.forEach((version, i) => { wedding.photos[i].url ||= photos.get(version) || ""; });
    wedding.time_zone ||= await ownerTimeZone();
    // couples have one wedding; older pages look its id up in this browser
    if (!isPlanner()) rememberWeddingID(wedding.id);
    if (before === changes) { keep("workspace", { wedding, versions }); keep("stale", false); }
    return wedding;
  }
  // The details the previous page loaded, or null when there are none or they have changed since.
  function keptWorkspace() { return kept("stale") ? null : kept("workspace")?.wedding || null; }
  // A wedding from before zones were recorded takes the zone of its owner's browser, because that is
  // where its times were typed. The server records it once; from then on every visitor sees those times.
  let recordingZone = null;
  function ownerTimeZone() {
    const zone = window.WeddingHub.browserZone();
    return recordingZone ||= request("/api/owner/time-zone", { method: "PUT", headers: sessionHeader(), body: JSON.stringify({ time_zone: zone }) })
      .then(saved => saved.time_zone, error => { console.warn("The time zone could not be recorded:", error); return zone; });
  }
  // The server changes only the part named as edited: a list, the "design", or every detail when none is named.
  // Only the list being edited is sent; the server keeps the ones left out. Sending the rest would undo
  // what a helper changed since this page was opened. Photos are saved one at a time by the functions below.
  async function saveOwnerWorkspace(data, edited) {
    const lists = {};
    for (const key of ["events", "story_sections", "announcements"]) if (key !== edited) lists[key] = undefined;
    return request(`/api/owner/workspace${edited ? `?edited=${edited}` : ""}`, { method: "PUT", headers: sessionHeader(), body: JSON.stringify({ ...data, ...lists, photos: undefined }) });
  }
  async function saveOwnerPhoto(photo) {
    return request("/api/owner/photos", { method: "POST", headers: sessionHeader(), body: JSON.stringify(photo) });
  }
  async function setOwnerPhotoStatus(id, status) {
    return request(`/api/owner/photos/${encodeURIComponent(id)}`, { method: "PATCH", headers: sessionHeader(), body: JSON.stringify({ status }) });
  }
  async function deleteOwnerPhoto(id) {
    return request(`/api/owner/photos/${encodeURIComponent(id)}`, { method: "DELETE", headers: sessionHeader() });
  }
  async function ownerDashboard() {
    const summary = await request("/api/dashboard?image=no", { headers: sessionHeader() });
    summary.couple.timeZone ||= await ownerTimeZone();
    keep("summary", summary);
    return summary;
  }

  // The signed-in person's own account.
  const accountRequest = (method, path = "", body) => request(`/api/account${path}`, { method, headers: sessionHeader(), body: body && JSON.stringify(body) });
  const account = {
    load: () => accountRequest("GET"),
    save: details => accountRequest("PUT", "", details),
    changeEmail: (email, password) => accountRequest("PUT", "/email", { email, password }),
    changePassword: (current, next) => accountRequest("PUT", "/password", { current_password: current, new_password: next }),
    signOutOthers: () => accountRequest("POST", "/sign-out-others"),
    connectGoogle: (pending, password) => accountRequest("POST", "/google", { pending, password }),
    disconnectGoogle: () => accountRequest("DELETE", "/google"),
    remove: (email, password) => accountRequest("DELETE", "", { email, password })
  };
  async function deleteClientWedding(id) {
    await request(`/api/weddings/${encodeURIComponent(id)}`, { method: "DELETE", headers: sessionHeader() });
    if (selectedWedding() === id) clearWorkspace();
  }
  async function createOwnerInvitation(invitation) {
    return request("/api/owner/invitations", { method: "POST", headers: sessionHeader(), body: JSON.stringify(invitation) });
  }
  async function updateOwnerInvitation(id, invitation) {
    return request(`/api/owner/invitations/${encodeURIComponent(id)}`, { method: "PUT", headers: sessionHeader(), body: JSON.stringify(invitation) });
  }
  async function deleteOwnerInvitation(id) {
    return request(`/api/owner/invitations/${encodeURIComponent(id)}`, { method: "DELETE", headers: sessionHeader() });
  }
  // Links already sent keep working, unless cancelOld is true.
  async function refreshOwnerInvitationLink(id, cancelOld = false) {
    return request(`/api/owner/invitations/${encodeURIComponent(id)}/refresh-link${cancelOld ? "?cancel_old=true" : ""}`, { method: "POST", headers: sessionHeader() });
  }
  async function sendOwnerInvitation(id, token, channels) {
    return request(`/api/owner/invitations/${encodeURIComponent(id)}/send`, { method: "POST", headers: sessionHeader(), body: JSON.stringify({ token, channels }) });
  }
  async function createOwnerTask(task) {
    return request("/api/owner/tasks", { method: "POST", headers: sessionHeader(), body: JSON.stringify(task) });
  }
  async function updateOwnerTask(id, task) {
    return request(`/api/owner/tasks/${encodeURIComponent(id)}`, { method: "PUT", headers: sessionHeader(), body: JSON.stringify(task) });
  }
  async function deleteOwnerTask(id) {
    return request(`/api/owner/tasks/${encodeURIComponent(id)}`, { method: "DELETE", headers: sessionHeader() });
  }
  // Shared links, the people waiting for approval, and the committee's WhatsApp group. Every change
  // answers with the whole current state.
  const sharingCall = (path, method = "GET", body) => request(`/api/owner/${path}`, { method, headers: sessionHeader(), body: body && JSON.stringify(body) });
  const ownerSharing = {
    load: () => sharingCall("sharing"),
    createLink: link => sharingCall("shared-links", "POST", link),
    updateLink: (id, link) => sharingCall(`shared-links/${encodeURIComponent(id)}`, "PUT", link),
    deleteLink: id => sharingCall(`shared-links/${encodeURIComponent(id)}`, "DELETE"),
    approve: id => sharingCall(`join-requests/${encodeURIComponent(id)}/approve`, "POST"),
    decline: id => sharingCall(`join-requests/${encodeURIComponent(id)}`, "DELETE"),
    saveWhatsAppGroup: link => sharingCall("whatsapp-group", "PUT", { link })
  };
  async function createOwnerCommitteeRole(role) {
    return request("/api/owner/committee/roles", { method: "POST", headers: sessionHeader(), body: JSON.stringify(role) });
  }
  async function deleteOwnerCommitteeRole(id) {
    return request(`/api/owner/committee/roles/${encodeURIComponent(id)}`, { method: "DELETE", headers: sessionHeader() });
  }
  async function updateOwnerCommitteeMember(id, member) {
    return request(`/api/owner/committee/members/${encodeURIComponent(id)}`, { method: "PUT", headers: sessionHeader(), body: JSON.stringify(member) });
  }
  async function deleteOwnerCommitteeMember(id) {
    return request(`/api/owner/committee/members/${encodeURIComponent(id)}`, { method: "DELETE", headers: sessionHeader() });
  }
  async function setOwnerMessageRead(id, read) {
    return request(`/api/owner/messages/${encodeURIComponent(id)}`, { method: "PATCH", headers: sessionHeader(), body: JSON.stringify({ read }) });
  }
  async function deleteOwnerMessage(id) {
    return request(`/api/owner/messages/${encodeURIComponent(id)}`, { method: "DELETE", headers: sessionHeader() });
  }
  async function createInvitation(id, guest) {
    return request(`/api/weddings/${id}/invitations`, { method: "POST", headers: authHeader(), body: JSON.stringify({
      type: guest.type || "guest",
      guest_name: guest.name,
      guest_email: guest.email || "",
      guest_phone: guest.phone || "",
      committee_title: guest.committeeTitle || guest.title || "",
      max_party_size: Math.max(1, guest.partySize || 1)
    }) });
  }
  async function addGuest(guest) {
    const id = currentWeddingID();
    if (!id) throw notLinked("This workspace is not linked to your wedding on the server yet, so the invitation was not created. Reload the page to reconnect, then try again.");
    return createInvitation(id, guest);
  }
  async function sendInvitation(weddingID, invitationID, token, channels) {
    const id = weddingID || currentWeddingID();
    if (!id || !invitationID || !token) return null;
    return request(`/api/weddings/${encodeURIComponent(id)}/invitations/${encodeURIComponent(invitationID)}/send`, {
      method: "POST", headers: authHeader(), body: JSON.stringify({ token, channels: channels || [] })
    });
  }
  async function respond(token, decision, role) {
    const body = decision === "accept" && role ? JSON.stringify({ role }) : undefined;
    return request(`/api/invitations/${encodeURIComponent(token)}/${decision}`, { method: "POST", body });
  }
  async function updateRSVP(token, status, partySize, dietaryNotes = "") { return request(`/api/guest/${encodeURIComponent(token)}/rsvp`, { method: "PUT", body: JSON.stringify({ status, party_size: partySize, dietary_notes: dietaryNotes }) }); }
  async function invitation(token) { return request(`/api/invitations/${encodeURIComponent(token)}`); }
  async function sharedInvitation(link) { return request(`/api/join/${encodeURIComponent(link)}`); }
  async function join(link, details) { return request(`/api/join/${encodeURIComponent(link)}`, { method: "POST", body: JSON.stringify(details) }); }
  async function joinStatus(token) { return request(`/api/join-status/${encodeURIComponent(token)}`); }
  async function dashboard(token) { return request(`/api/guest/${encodeURIComponent(token)}/dashboard`); }
  async function sendMessage(token, message) { return request(`/api/guest/${encodeURIComponent(token)}/messages`, { method: "POST", body: JSON.stringify({ message }) }); }

  // Platform administration. These reuse the same session store, but every /api/admin/* request
  // is authorized on the server against the configured administrator address, so a session alone
  // is never enough.
  async function adminLogin(credentials) {
    const response = await request("/api/admin/login", { method: "POST", body: JSON.stringify(credentials) });
    storeSession(response && response.session_token);
    return response;
  }
  async function adminLogout() {
    try {
      if (sessionToken()) await request("/api/admin/logout", { method: "POST", headers: sessionHeader() });
    } finally {
      clearSession();
    }
  }
  async function adminMe() {
    return request("/api/admin/me", { headers: sessionHeader() });
  }
  async function adminDashboard() { return request("/api/admin/dashboard", { headers: sessionHeader() }); }
  async function adminUsers(search = "", status = "") {
    const query = new URLSearchParams({ search, status });
    return request(`/api/admin/users?${query}`, { headers: sessionHeader() });
  }
  async function adminSetUserStatus(id, status) {
    return request(`/api/admin/users/${encodeURIComponent(id)}/status`, { method: "PATCH", headers: sessionHeader(), body: JSON.stringify({ status }) });
  }
  async function adminDeleteUser(id) { return request(`/api/admin/users/${encodeURIComponent(id)}`, { method: "DELETE", headers: sessionHeader() }); }
  async function adminWeddings() { return request("/api/admin/weddings", { headers: sessionHeader() }); }
  async function adminSetWeddingStatus(id, status) {
    return request(`/api/admin/weddings/${encodeURIComponent(id)}/status`, { method: "PATCH", headers: sessionHeader(), body: JSON.stringify({ status }) });
  }
  async function adminDeleteWedding(id) { return request(`/api/admin/weddings/${encodeURIComponent(id)}`, { method: "DELETE", headers: sessionHeader() }); }
  async function adminAuditLogs() { return request("/api/admin/audit-logs", { headers: sessionHeader() }); }
  async function adminLoginAttempts() { return request("/api/admin/login-attempts", { headers: sessionHeader() }); }

  async function adminOverview() {
    const id = currentWeddingID();
    if (!id || !adminToken()) return null;
    return request(`/api/weddings/${id}/admin/overview`, { headers: authHeader() });
  }
  async function adminRoster() {
    const id = currentWeddingID();
    if (!id || !adminToken()) return null;
    return request(`/api/weddings/${id}/admin/roster`, { headers: authHeader() });
  }

  async function profile(weddingID, token) {
    const id = weddingID || currentWeddingID();
    if (!id) return null;
    return request(`/api/weddings/${encodeURIComponent(id)}/profile`, { headers: authHeader(token || committeeToken()) });
  }
  async function saveProfile(weddingID, payload, token) {
    const id = weddingID || currentWeddingID();
    if (!id) return null;
    return request(`/api/weddings/${encodeURIComponent(id)}/profile`, { method: "PUT", headers: authHeader(token || committeeToken()), body: JSON.stringify(payload) });
  }
  function committeeToken() { return sessionStorage.getItem("weddinghub_invitation_token") || adminToken() || ""; }
  async function committeeDashboard(weddingID, token) {
    return request(`/api/weddings/${encodeURIComponent(weddingID)}/committee/dashboard`, { headers: authHeader(token || committeeToken()) });
  }
  async function createTask(weddingID, task, token) {
    return request(`/api/weddings/${encodeURIComponent(weddingID)}/committee/tasks`, { method: "POST", headers: authHeader(token || committeeToken()), body: JSON.stringify(task) });
  }
  async function updateTask(weddingID, taskID, task, token) {
    return request(`/api/weddings/${encodeURIComponent(weddingID)}/committee/tasks/${encodeURIComponent(taskID)}`, { method: "PUT", headers: authHeader(token || committeeToken()), body: JSON.stringify(task) });
  }
  async function deleteTask(weddingID, taskID, token) {
    return request(`/api/weddings/${encodeURIComponent(weddingID)}/committee/tasks/${encodeURIComponent(taskID)}`, { method: "DELETE", headers: authHeader(token || committeeToken()) });
  }
  async function createAnnouncement(weddingID, announcement, token) {
    return request(`/api/weddings/${encodeURIComponent(weddingID)}/committee/announcements`, { method: "POST", headers: authHeader(token || committeeToken()), body: JSON.stringify(announcement) });
  }
  async function updateAnnouncement(weddingID, announcementID, announcement, token) {
    return request(`/api/weddings/${encodeURIComponent(weddingID)}/committee/announcements/${encodeURIComponent(announcementID)}`, { method: "PUT", headers: authHeader(token || committeeToken()), body: JSON.stringify(announcement) });
  }
  async function deleteAnnouncement(weddingID, announcementID, token) {
    return request(`/api/weddings/${encodeURIComponent(weddingID)}/committee/announcements/${encodeURIComponent(announcementID)}`, { method: "DELETE", headers: authHeader(token || committeeToken()) });
  }
  async function saveCardConfig(weddingID, config) {
    const id = weddingID || currentWeddingID();
    if (!id) return null;
    return request(`/api/weddings/${encodeURIComponent(id)}/card`, { method: "PUT", headers: authHeader(), body: JSON.stringify(config) });
  }
  async function getCardConfig(weddingID) {
    const id = weddingID || currentWeddingID();
    if (!id) return null;
    return request(`/api/weddings/${encodeURIComponent(id)}/card`);
  }
  async function createCommitteeRole(weddingID, role) {
    const id = weddingID || currentWeddingID();
    if (!id) return null;
    return request(`/api/weddings/${encodeURIComponent(id)}/committee/roles`, { method: "POST", headers: authHeader(), body: JSON.stringify(role) });
  }
  async function deleteCommitteeRole(weddingID, roleID) {
    const id = weddingID || currentWeddingID();
    if (!id) return null;
    return request(`/api/weddings/${encodeURIComponent(id)}/committee/roles/${encodeURIComponent(roleID)}`, { method: "DELETE", headers: authHeader() });
  }
  async function updateCommitteeMember(weddingID, memberID, member) {
    const id = weddingID || currentWeddingID();
    if (!id) return null;
    return request(`/api/weddings/${encodeURIComponent(id)}/committee/members/${encodeURIComponent(memberID)}`, { method: "PUT", headers: authHeader(), body: JSON.stringify(member) });
  }
  async function deleteCommitteeMember(weddingID, memberID) {
    const id = weddingID || currentWeddingID();
    if (!id) return null;
    return request(`/api/weddings/${encodeURIComponent(id)}/committee/members/${encodeURIComponent(memberID)}`, { method: "DELETE", headers: authHeader() });
  }

  window.WeddingHubAPI = { baseURL, requireAPI, showFatalError, bootstrap, saveWedding, ownerWorkspace, keptWorkspace, kept, keep, ownerTimeZone, saveOwnerWorkspace,
    ownerDashboard, saveOwnerPhoto, setOwnerPhotoStatus, deleteOwnerPhoto, account, deleteClientWedding,
    isPlanner, selectedWedding, weddingHeader, selectWedding, closeWedding, rememberAccount, myWeddings, addClientWedding,
    createOwnerInvitation, updateOwnerInvitation, deleteOwnerInvitation, refreshOwnerInvitationLink, sendOwnerInvitation,
    createOwnerTask, updateOwnerTask, deleteOwnerTask, setOwnerMessageRead, deleteOwnerMessage,
    createOwnerCommitteeRole, deleteOwnerCommitteeRole, updateOwnerCommitteeMember, deleteOwnerCommitteeMember,
    addGuest, sendInvitation, respond, updateRSVP, invitation, ownerSharing, sharedInvitation, join, joinStatus, dashboard, sendMessage,
    forgotPassword, resetPassword,
    signup, login, google, finishGoogle, authProviders, clearWorkspace, logout, currentUser, sessionToken, clearSession, startWedding,
    adminLogin, adminLogout, adminMe, adminDashboard, adminUsers, adminSetUserStatus, adminDeleteUser,
    adminWeddings, adminSetWeddingStatus, adminDeleteWedding, adminAuditLogs, adminLoginAttempts,
    adminOverview, adminRoster, committeeDashboard, createTask, updateTask, deleteTask,
    createAnnouncement, updateAnnouncement, deleteAnnouncement,
    saveCardConfig, getCardConfig, createCommitteeRole, deleteCommitteeRole, updateCommitteeMember, deleteCommitteeMember,
    profile, saveProfile,
    mergeAPI, toAPI, baseURL, adminToken, storeAdminToken, weddingSlug };
})();
