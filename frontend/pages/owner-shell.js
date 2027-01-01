(() => {
  const planner = Boolean(window.WeddingHubAPI?.isPlanner());
  const page = document.body.dataset.page || "dashboard";
  // A planner's list of weddings is the only page that is not about one wedding.
  const allWeddings = page === "weddings";
  if (allWeddings && !planner && window.WeddingHubAPI?.sessionToken()) {
    // Another browser may not know the account type yet, so ask before sending a couple away.
    window.WeddingHubAPI.currentUser().then(user => {
      if (!user) { location.replace("/login"); return; }
      if (window.WeddingHubAPI.rememberAccount(user)) location.reload(); else location.replace("/dashboard");
    }).catch(() => {});
    return;
  }
  if (planner && !allWeddings && page !== "help" && page !== "account" && !window.WeddingHubAPI.selectedWedding()) { location.replace("/weddings"); return; }
  const weddingNav = [
    { group: "Overview", items: [["dashboard", "Dashboard", "grid", "/dashboard"]] },
    { group: "Invitations", items: [["wedding-info", "Wedding information", "heart", "/wedding-info"], ["card-studio", "Card Studio & Templates", "card", "/card-studio"], ["preview-card", "Preview Card", "eye", "/preview-card"]] },
    { group: "Guests", items: [["guests", "Guests & RSVP", "users", "/guests"], ["messages", "Guest messages", "message", "/messages"]] },
    { group: "Planning", items: [["events", "Events", "calendar", "/events"], ["committee", "Planning committee", "committee", "/committee"]] },
    { group: "Content", items: [["story", "Photos & story", "image", "/story"], ["announcements", "Announcements", "megaphone", "/announcements"]] }
  ];
  const nav = [...(planner ? [{ group: "Planner", items: [["weddings", "Client weddings", "heart", "/weddings"]] }] : []), ...(allWeddings || (planner && !window.WeddingHubAPI.selectedWedding()) ? [] : weddingNav), { group: "Account", items: [["account", "My account", "user", "/account"]] }];
  const symbols = `<svg class="owner-symbols" aria-hidden="true"><symbol id="i-grid" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></symbol><symbol id="i-heart" viewBox="0 0 24 24"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/></symbol><symbol id="i-card" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/></symbol><symbol id="i-calendar" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></symbol><symbol id="i-users" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/></symbol><symbol id="i-committee" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0M5 8H2M22 8h-3"/></symbol><symbol id="i-user" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></symbol><symbol id="i-share" viewBox="0 0 24 24"><path d="M12 15V3M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></symbol><symbol id="i-image" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></symbol><symbol id="i-megaphone" viewBox="0 0 24 24"><path d="m3 11 18-5v12L3 14v-3ZM11.6 16.1 13 21H7l-1-6"/></symbol><symbol id="i-message" viewBox="0 0 24 24"><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v8Z"/></symbol><symbol id="i-eye" viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></symbol><symbol id="i-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></symbol><symbol id="i-bell" viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM14 21h-4"/></symbol><symbol id="i-moon" viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z"/></symbol><symbol id="i-sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></symbol><symbol id="i-menu" viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></symbol><symbol id="i-close" viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></symbol><symbol id="i-chevron" viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></symbol><symbol id="i-arrow" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></symbol><symbol id="i-check" viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></symbol><symbol id="i-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></symbol><symbol id="i-map" viewBox="0 0 24 24"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2"/></symbol><symbol id="i-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></symbol></svg>`;
  const itemMarkup = nav.map(group => `<div class="nav-group"><div class="nav-label">${group.group}</div>${group.items.map(([key, title, icon, href]) => `<a class="nav-item${key === page ? " active" : ""}" ${key === page ? 'aria-current="page"' : ""} href="${href}"><svg class="icon" width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${icon}"/></svg><span>${title}</span>${key === "messages" ? '<b id="unread-badge" hidden></b>' : ""}</a>`).join("")}</div>`).join("");
  const app = document.createElement("div");
  app.className = "app";
  app.innerHTML = `${symbols}<button class="sidebar-scrim" id="sidebar-scrim" aria-label="Close menu" hidden></button><aside class="sidebar" id="sidebar"><div class="brand-row"><div class="brand-mark">W</div><div class="brand-name">WeddingHub</div><button class="icon-button sidebar-close" id="sidebar-close" aria-label="Close navigation"><svg class="icon" width="18" height="18" viewBox="0 0 24 24"><use href="#i-close"/></svg></button></div><div class="couple-card"><div class="couple-monogram" id="couple-monogram">W</div><div><strong id="couple-names">Your wedding</strong><small id="couple-date">Date to be set</small></div></div><nav class="nav" aria-label="Main">${itemMarkup}</nav><a class="sidebar-help" href="/help" style="text-decoration:none;color:inherit"><div class="help-icon">♡</div><div><strong>Need a hand?</strong><small>Visit the help centre</small></div><svg class="icon" width="15" height="15" viewBox="0 0 24 24"><use href="#i-chevron"/></svg></a></aside><main class="main"><header class="topbar"><button class="icon-button mobile-menu" id="sidebar-open" aria-label="Open navigation"><svg class="icon" width="18" height="18" viewBox="0 0 24 24"><use href="#i-menu"/></svg></button><div class="mobile-brand"><div class="brand-mark">W</div><span>WeddingHub</span></div><label class="search"><svg class="icon" width="17" height="17" viewBox="0 0 24 24"><use href="#i-search"/></svg><input id="search-input" aria-label="Search this page" placeholder="Search this page…"><kbd>⌘ K</kbd></label><div class="top-actions"><button class="icon-button theme-toggle" id="theme-toggle" aria-label="Use dark mode"><svg class="icon i-moon" width="18" height="18" viewBox="0 0 24 24"><use href="#i-moon"/></svg><svg class="icon i-sun" width="18" height="18" viewBox="0 0 24 24"><use href="#i-sun"/></svg></button><button class="icon-button notification" id="notification-button" type="button" aria-label="Notifications" aria-expanded="false" aria-controls="notification-menu"><svg class="icon" width="18" height="18" viewBox="0 0 24 24"><use href="#i-bell"/></svg></button><div class="notification-menu" id="notification-menu" hidden></div><div class="profile" id="profile-trigger" tabindex="0" role="button" aria-expanded="false" aria-controls="profile-menu" aria-label="Account menu"><div class="avatar rose" id="user-initials">WH</div><div><strong id="user-name">My account</strong><small id="user-role" hidden></small></div><svg class="icon" width="14" height="14" viewBox="0 0 24 24"><use href="#i-chevron"/></svg></div><div class="profile-menu" id="profile-menu" hidden><a href="/account">My account</a>${planner ? '<a href="/weddings">Client weddings</a>' : ""}<a href="/help">Help centre</a><button id="logout-button" type="button">Log out</button></div></div></header><div class="content" id="owner-content"></div></main>`;
  const mount = document.getElementById("app-shell");
  const template = document.getElementById("page-template");
  if (!mount) return;
  mount.replaceWith(app);
  if (template) app.querySelector("#owner-content").append(template.content.cloneNode(true));
  const login = () => location.replace("/login");
  const api = window.WeddingHubAPI;
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const toast = (message, type = "success") => {
    let node = document.getElementById("owner-toast");
    if (!node) { node = document.createElement("div"); node.id = "owner-toast"; node.className = "owner-toast"; node.setAttribute("role", "status"); document.body.append(node); }
    node.textContent = message; node.dataset.type = type; node.classList.add("is-visible");
    clearTimeout(node.timer); node.timer = setTimeout(() => node.classList.remove("is-visible"), 3200);
  };
  const loading = (loadingID = "page-loading") => { const state = document.getElementById(loadingID); if (state) { state.hidden = false; state.innerHTML = '<span class="loading-dots">Loading your wedding details…</span>'; } };
  const fail = (error, id = "page-error") => { const state = document.getElementById(id); if (state) { state.hidden = false; state.innerHTML = `<div class="empty-state"><div><strong>We could not load this page.</strong><p>${esc(error?.message || "Please try again.")}</p><button class="button button-secondary" type="button" data-retry>Try again</button></div></div>`; state.querySelector("[data-retry]")?.addEventListener("click", () => location.reload()); } };
  // An account with no wedding yet (new browser, cleared storage) gets a short setup form
  // instead of a dead-end error; the page reloads once the wedding exists.
  let setupShown = false;
  const showWeddingSetup = () => new Promise(() => {
    if (setupShown) return;
    setupShown = true;
    const content = app.querySelector("#owner-content");
    content.innerHTML = `<header class="page-intro"><div><span class="owner-eyebrow">Welcome</span><h1>Set up your wedding</h1><p>Add the couple's names to create your wedding workspace. You can change everything later.</p></div></header><article class="owner-card"><form id="wedding-setup-form" class="owner-form"><label class="owner-field">Bride’s name<input name="partnerOne" maxlength="100" required></label><label class="owner-field">Groom’s name<input name="partnerTwo" maxlength="100" required></label><label class="owner-field">Wedding date<input name="date" type="date"></label><div class="owner-actions wide"><button class="owner-button primary" type="submit">Create my wedding</button></div><p class="owner-state error" id="wedding-setup-error" hidden></p></form></article>`;
    const form = content.querySelector("#wedding-setup-form");
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const button = form.querySelector("button[type=submit]");
      const failure = form.querySelector("#wedding-setup-error");
      button.disabled = true;
      failure.hidden = true;
      try {
        const linked = await api.startWedding({ partnerOne: form.elements.partnerOne.value.trim(), partnerTwo: form.elements.partnerTwo.value.trim(), date: form.elements.date.value });
        if (!linked || !linked.weddingID) throw new Error("Your wedding could not be created. Try again.");
        location.reload();
      } catch (error) {
        if (error.status === 401) { login(); return; }
        failure.textContent = error.message || "Your wedding could not be created. Try again.";
        failure.hidden = false;
        button.disabled = false;
      }
    });
  });
  // Links this account to a wedding: adopt or create one from this browser's copy, else ask.
  const ensureWedding = async () => {
    if (planner) { api.closeWedding(); return new Promise(() => {}); }
    try {
      const linked = await api.bootstrap(window.WeddingHub.getData());
      if (linked && linked.weddingID) { window.WeddingHub.saveData(linked.data); return true; }
    } catch (error) { if (error.status === 401) { login(); return false; } }
    return showWeddingSetup();
  };
  // The server is asked for everything a page needs at the same time, as soon as the page opens.
  // The page and this menu share the answers instead of each asking again.
  const quietly = promise => { promise?.catch(() => {}); return promise; }; // whoever awaits it handles the error
  const hasWedding = Boolean(api.sessionToken()) && !allWeddings && (!planner || Boolean(api.selectedWedding()));
  const opening = hasWedding ? quietly(api.ownerWorkspace()) : null;
  const summarising = hasWedding ? quietly(api.ownerDashboard()) : null;
  let first = opening, copy = null;
  const loadSummary = () => summarising.catch(error => { if (error.status === 404) return api.ownerDashboard(); throw error; });
  // Shows a page at once from what the previous page loaded, then checks it with the server and draws
  // it again if something changed. Nothing in it can be pressed until then, so an edit never starts
  // from old details.
  const openPage = async render => {
    copy = api.keptWorkspace();
    if (!copy) return render();
    const before = JSON.stringify(copy), content = app.querySelector("#owner-content");
    content.inert = true;
    try {
      await render();
      copy = null;
      const latest = await opening.catch(() => null);
      if (latest && JSON.stringify(latest) === before) first = null;
      else await render();
    } finally { copy = null; content.inert = false; }
  };
  const loadWorkspace = async () => {
    if (copy) return structuredClone(copy);
    const shared = first;
    first = null;
    try { return shared ? structuredClone(await shared) : await api.ownerWorkspace(); }
    catch (error) {
      if (error.status === 401) { login(); throw error; }
      if (error.status === 404 && await ensureWedding()) return api.ownerWorkspace();
      throw error;
    }
  };
  const saveWorkspace = async (data, edited) => {
    try { return await api.saveOwnerWorkspace(data, edited); }
    catch (error) { if (error.status === 401) login(); throw error; }
  };
  window.WeddingHubOwner = { api, esc, toast, loading, fail, loadWorkspace, loadSummary, openPage, saveWorkspace, ensureWedding };
  const menuButton = app.querySelector("#sidebar-open");
  const sidebar = app.querySelector("#sidebar");
  const closeSidebar = () => { sidebar.classList.remove("is-open"); app.querySelector("#sidebar-scrim").hidden = true; document.body.classList.remove("menu-open"); menuButton.setAttribute("aria-expanded", "false"); menuButton.setAttribute("aria-label", "Open navigation"); };
  menuButton.setAttribute("aria-controls", "sidebar");
  menuButton.setAttribute("aria-expanded", "false");
  menuButton.addEventListener("click", () => {
    if (sidebar.classList.contains("is-open")) { closeSidebar(); return; }
    sidebar.classList.add("is-open");
    app.querySelector("#sidebar-scrim").hidden = false;
    document.body.classList.add("menu-open");
    menuButton.setAttribute("aria-expanded", "true");
    menuButton.setAttribute("aria-label", "Close navigation");
  });
  app.querySelector("#sidebar-close").addEventListener("click", closeSidebar);
  app.querySelector("#sidebar-scrim").addEventListener("click", closeSidebar);
  document.addEventListener("keydown", event => { if (event.key === "Escape") closeSidebar(); });
  app.querySelector("#theme-toggle").addEventListener("click", () => {
    const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("weddinghub-theme", theme); } catch (_) {}
  });
  // The bell and the account menu open one at a time and close on Escape or a click elsewhere.
  const menus = [["#profile-trigger", "#profile-menu"], ["#notification-button", "#notification-menu"]].map(ids => ids.map(id => app.querySelector(id)));
  const showMenu = (chosen, open) => menus.forEach(([trigger, menu]) => { menu.hidden = !(open && menu === chosen); trigger.setAttribute("aria-expanded", String(!menu.hidden)); });
  menus.forEach(([trigger, menu]) => {
    trigger.addEventListener("click", () => showMenu(menu, menu.hidden));
    trigger.addEventListener("keydown", event => { if (trigger.tagName !== "BUTTON" && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); showMenu(menu, menu.hidden); } });
  });
  document.addEventListener("click", event => { if (!menus.flat().some(node => node.contains(event.target))) showMenu(null, false); });
  document.addEventListener("keydown", event => { if (event.key === "Escape") showMenu(null, false); });
  function showNotifications(summary) {
    const unread = summary?.unreadMessages || 0;
    const due = summary?.committee?.tasksDueToday || 0;
    const guests = summary?.waiting?.guests || 0, helpers = summary?.waiting?.committee || 0;
    const attention = unread || due || guests || helpers;
    const items = [];
    if (guests) items.push(["/guests", `${guests} ${guests === 1 ? "guest is" : "guests are"} waiting for your approval`, "Open your guest list"]);
    if (helpers) items.push(["/committee", `${helpers} ${helpers === 1 ? "person wants" : "people want"} to join your committee`, "Open your committee"]);
    if (unread) items.push(["/messages", `${unread} unread guest ${unread === 1 ? "message" : "messages"}`, "Open your messages"]);
    if (due) items.push(["/committee", `${due} ${due === 1 ? "task is" : "tasks are"} due today`, "Open your tasks"]);
    (summary?.activity || []).filter(item => item.text !== "left a guest message").forEach(item => items.push(["/guests", `${item.name} ${item.text}`, item.time]));
    app.querySelector("#notification-menu").innerHTML = `<strong>Notifications</strong>${items.map(([href, title, note]) => `<a href="${href}"><span>${esc(title)}</span><small>${esc(note)}</small></a>`).join("") || "<p>Nothing new. Guest replies and messages will show here.</p>"}`;
    app.querySelector("#notification-button > span")?.remove();
    app.querySelector("#notification-button").insertAdjacentHTML("beforeend", attention ? "<span></span>" : "");
    app.querySelector("#notification-button").setAttribute("aria-label", attention ? "Notifications, something needs your attention" : "Notifications");
  }
  showNotifications(null);
  app.querySelector("#logout-button").addEventListener("click", async () => { try { await api.logout(); } finally { login(); } });
  const search = app.querySelector("#search-input");
  search.addEventListener("input", () => {
    const q = search.value.trim().toLocaleLowerCase();
    app.querySelectorAll("[data-searchable]").forEach(row => { row.hidden = q && !row.textContent.toLocaleLowerCase().includes(q); });
  });
  function showUser(user) {
    app.querySelector("#user-name").textContent = user.display_name || user.email;
    app.querySelector("#user-role").textContent = planner ? (user.company_name || "Wedding planner") : "";
    app.querySelector("#user-role").hidden = !planner;
    app.querySelector("#user-initials").textContent = (user.display_name || user.email).split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase();
  }
  function showSummary(summary) {
    showNotifications(summary);
    const names = summary.couple?.names || "Your wedding";
    app.querySelector("#couple-names").textContent = names;
    app.querySelector("#couple-date").textContent = summary.couple?.at ? new Date(summary.couple.at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: window.WeddingHub.venueZone({ timeZone: summary.couple.timeZone }) }) : "Date to be set";
    app.querySelector("#couple-monogram").textContent = names.split(/\s+/).filter(word => word !== "&").map(part => part[0]).join("").slice(0, 2).toUpperCase();
    const badge = app.querySelector("#unread-badge");
    if (badge) { badge.hidden = !summary.unreadMessages; badge.textContent = summary.unreadMessages > 99 ? "99+" : summary.unreadMessages || ""; }
  }
  // The names and badges stay in place between pages instead of appearing a moment later.
  const keptUser = api.kept("user"), keptSummary = hasWedding && !api.kept("stale") ? api.kept("summary") : null;
  if (keptUser) showUser(keptUser);
  if (keptSummary) showSummary(keptSummary);
  const keptWedding = api.keptWorkspace();
  // Where the browser supports it, a page starts loading when its link is pointed at or touched.
  if (HTMLScriptElement.supports?.("speculationrules")) {
    const rules = document.createElement("script");
    rules.type = "speculationrules";
    rules.textContent = JSON.stringify({ prefetch: [{ source: "document", where: { selector_matches: ".app a[href^='/']" }, eagerness: "moderate" }] });
    document.head.append(rules);
  }
  (async () => {
    const token = api.sessionToken();
    if (!token) { login(); return; }
    let user;
    try { user = await api.currentUser(); }
    catch (_) { toast("WeddingHub is slow to respond. Refresh the page in a moment.", "error"); return; }
    if (!user) { login(); return; }
    if (api.rememberAccount(user)) { location.reload(); return; }
    api.keep("user", user);
    showUser(user);
    if (planner && (allWeddings || !api.selectedWedding())) {
      const business = user.company_name || user.display_name || "Your business";
      app.querySelector("#couple-names").textContent = business;
      app.querySelector("#couple-date").textContent = "Wedding planner";
      app.querySelector("#couple-monogram").textContent = business.split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase();
      return;
    }
    try { showSummary(await summarising); }
    catch (error) {
      if (error.status === 403 && planner) { api.closeWedding(); return; }
      if (error.status === 401) { login(); return; }
      /* The page-level loader shows other request failures. */
    }
    try {
      const workspace = await opening;
      const local = window.WeddingHub.getData() || {};
      // This browser's working copy only needs writing when the details are new to it.
      if (local.wedding?.id !== workspace.id || JSON.stringify(keptWedding) !== JSON.stringify(workspace)) api.mergeAPI(local, workspace);
    } catch (error) { if (error.status === 401) login(); }
  })();
})();
