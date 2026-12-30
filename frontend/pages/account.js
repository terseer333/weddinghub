// Lets a couple or a planner look after their own account.
(() => {
  const owner = window.WeddingHubOwner;
  if (!owner) return;
  const { api, esc, toast } = owner;
  const root = document.getElementById("owner-content");
  const field = (label, name, attributes, hint = "") => `<label class="owner-field">${label}<input name="${name}" ${attributes}>${hint && `<small>${hint}</small>`}</label>`;
  const password = (label, name, use, hint) => field(label, name, `type="password" autocomplete="${use}" required${use === "new-password" ? ' minlength="8"' : ""}`, hint);
  const failure = '<p class="owner-state error wide" role="alert" hidden></p>';
  const card = (title, text, body, size = "half") => `<article class="owner-card ${size}"><div class="owner-card-head"><div><h2>${title}</h2><p>${text}</p></div></div>${body}</article>`;
  let account;

  function draw() {
    const { user, has_password: hasPassword, google_connected: google, google_available: googleAvailable, weddings } = account;
    const planner = user.account_type === "planner";
    const setPassword = '<button class="owner-button primary" type="button" data-action="set-password">Email me a link to set a password</button>';

    const details = card("Your details", "This is the name shown on your dashboard.", `<form class="owner-form single" data-form="details">${field("Your name", "display_name", `maxlength="80" autocomplete="name" required value="${esc(user.display_name)}"`)}${planner ? field("Business name", "company_name", `maxlength="120" autocomplete="organization" value="${esc(user.company_name)}"`) : ""}${failure}<div class="owner-actions"><button class="owner-button primary" type="submit">Save details</button></div></form>`);

    const email = card("Login email", `You log in as <strong>${esc(user.email)}</strong>.`, hasPassword
      ? `<form class="owner-form single" data-form="email">${field("New email address", "email", 'type="email" autocomplete="email" maxlength="254" required')}${password("Your password", "password", "current-password")}${failure}<div class="owner-actions"><button class="owner-button primary" type="submit">Change email</button></div></form>`
      : "<p>To change this email, set a password for your account first.</p>");

    const secret = hasPassword
      ? card("Password", "Changing it logs you out on every other device.", `<form class="owner-form single" data-form="password">${password("Current password", "current", "current-password")}${password("New password", "next", "new-password", "Use at least 8 characters.")}${password("New password again", "again", "new-password")}${failure}<div class="owner-actions"><button class="owner-button primary" type="submit">Change password</button></div></form>`)
      : card("Password", "You log in with Google, so this account has no password yet.", `<p>We will email a link to ${esc(user.email)}. Once you choose a password, log in again.</p><div class="owner-actions">${setPassword}</div>`);

    const googleCard = google
      ? card("Google", "Connected. You can log in with your Google account.", hasPassword ? '<div class="owner-actions"><button class="owner-button" type="button" data-action="disconnect-google">Disconnect Google</button></div>' : "<p>Google is the only way into this account until you set a password.</p>")
      : googleAvailable ? card("Google", "Not connected. Connect it to log in without typing your password.", '<div class="owner-actions"><button class="owner-button" type="button" data-action="connect-google">Connect Google</button></div>') : "";

    const devices = card("Other devices", "Used a shared computer, or lost your phone?", '<p>This logs you out everywhere except here.</p><div class="owner-actions"><button class="owner-button" type="button" data-action="sign-out-others">Log out other devices</button></div>');

    const type = planner
      ? card("Account type", "Wedding planner. You manage your clients’ weddings.", weddings > 1 ? "<p>A personal account holds one wedding. To switch, first delete the weddings you no longer manage.</p>" : '<p>Planning your own wedding instead? You can switch to a personal account.</p><div class="owner-actions"><button class="owner-button" type="button" data-action="become-couple">Switch to a personal account</button></div>')
      : card("Account type", "Personal. You plan your own wedding.", `<p>Do you plan weddings for clients? Switch to a planner account to manage several weddings.${weddings ? " Your current wedding stays, as the first on your list." : ""}</p><div class="owner-actions"><button class="owner-button" type="button" data-action="become-planner">Switch to a planner account</button></div>`);

    const lost = !weddings ? "your account" : planner ? `your account and ${weddings === 1 ? "your client wedding" : `all ${weddings} client weddings`}` : "your account and your wedding";
    const danger = card("Delete account", `This permanently deletes ${lost}, including guests, replies, messages and photos. Guest links stop working.`, `<details class="danger-details"><summary>I want to delete my account</summary><form class="owner-form single" data-form="remove">${field("Type your email address to confirm", "email", 'type="email" autocomplete="off" required')}${hasPassword ? password("Your password", "password", "current-password") : ""}${failure}<div class="owner-actions"><button class="owner-button danger" type="submit">Delete my account forever</button></div></form></details>`, "");

    root.innerHTML = `<div class="owner-page account-page"><header class="page-intro"><div><span class="owner-eyebrow">${planner ? "Wedding planner" : "Your account"}</span><h1>My account</h1><p>Your details, how you log in, and what happens to your data.</p></div></header><div class="owner-grid">${details}${email}${secret}<div class="account-stack">${googleCard}${devices}${type}</div>${user.is_admin ? "" : danger}</div></div>`;
  }

  function showIdentity() {
    const { user } = account, name = user.display_name || user.email;
    document.getElementById("user-name").textContent = name;
    document.getElementById("user-initials").textContent = name.split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase();
    if (user.account_type === "planner") document.getElementById("user-role").textContent = user.company_name || "Wedding planner";
    window.WeddingHubAuth.storeProfile({ fullName: name, email: user.email });
  }
  const update = (next, message) => { account = next; draw(); showIdentity(); toast(message); };
  const leave = () => { api.clearWorkspace(); api.clearSession(); };

  const details = change => ({ display_name: account.user.display_name || account.user.email, account_type: account.user.account_type, company_name: account.user.company_name || "", ...change });
  async function switchType(type, question) {
    if (!window.confirm(question)) return;
    const next = await api.account.save(details({ account_type: type }));
    // The two kinds of account keep their open wedding differently, so this browser starts afresh.
    api.clearWorkspace();
    api.rememberAccount(next.user);
    location.assign(type === "planner" ? "/weddings" : "/dashboard");
  }

  const forms = {
    details: async values => update(await api.account.save(details({ display_name: values.display_name, company_name: values.company_name || "" })), "Your details are saved."),
    email: async values => update(await api.account.changeEmail(values.email, values.password), "Your login email is changed."),
    password: async values => {
      if (values.next !== values.again) throw new Error("The two new passwords do not match.");
      update(await api.account.changePassword(values.current, values.next), "Your password is changed.");
    },
    remove: async values => {
      if (!window.confirm("Delete your account forever? This cannot be undone.")) return;
      await api.account.remove(values.email, values.password || "");
      leave();
      location.replace("/");
    }
  };
  const actions = {
    "set-password": async button => { await api.forgotPassword(account.user.email); button.textContent = "Link requested"; toast(`Check the inbox of ${account.user.email}, and the spam folder.`); return true; },
    "sign-out-others": async () => { await api.account.signOutOthers(); toast("Every other device is logged out."); },
    "disconnect-google": async () => { if (window.confirm("Disconnect Google? You will log in with your email and password.")) update(await api.account.disconnectGoogle(), "Google is disconnected."); },
    "connect-google": async () => {
      const { google_client_id: clientID } = await api.authProviders();
      await window.WeddingHubAuth.startGoogle(clientID, { connect: true });
    },
    "become-planner": () => switchType("planner", "Switch to a planner account? You will be able to manage several weddings."),
    "become-couple": () => switchType("couple", "Switch to a personal account? It holds one wedding.")
  };

  root.addEventListener("submit", async event => {
    const form = event.target.closest("[data-form]");
    if (!form) return;
    event.preventDefault();
    const button = form.querySelector("[type=submit]"), problem = form.querySelector("[role=alert]");
    const secrets = new Set([...form.querySelectorAll('[type="password"]')].map(input => input.name));
    const values = Object.fromEntries([...new FormData(form)].map(([name, value]) => [name, secrets.has(name) ? value : value.trim()]));
    problem.hidden = true; button.disabled = true;
    try { await forms[form.dataset.form](values); }
    catch (error) {
      if (error.status === 401) { location.replace("/login"); return; }
      problem.textContent = error.message || "That did not work. Please try again."; problem.hidden = false;
    } finally { button.disabled = false; }
  });
  root.addEventListener("click", async event => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    button.disabled = true;
    let keepOff = false;
    try { keepOff = await actions[button.dataset.action](button); }
    catch (error) {
      if (error.status === 401) { location.replace("/login"); return; }
      toast(error.message || "That did not work. Please try again.", "error");
    } finally { button.disabled = Boolean(keepOff); }
  });

  (async () => {
    root.innerHTML = '<p class="owner-state" role="status">Loading your account…</p>';
    try { account = await api.account.load(); }
    catch (error) {
      if (error.status === 401) { location.replace("/login"); return; }
      root.innerHTML = '<p class="owner-state error" role="alert">Your account could not be loaded. Refresh the page to try again.</p>';
      return;
    }
    draw();
    if (new URLSearchParams(location.search).get("google") === "connected") { history.replaceState(null, "", "/account"); toast("Google is connected."); }
  })();
})();
