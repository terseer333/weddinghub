// A planner's client weddings: add one, see how each is going, and open it to manage it.
(() => {
  const owner = window.WeddingHubOwner;
  if (!owner || !owner.api.isPlanner()) return;
  const { api, esc, toast } = owner;
  const root = document.getElementById("owner-content");
  root.innerHTML = `<div class="owner-page"><header class="page-intro"><div><span class="owner-eyebrow">Wedding planner</span><h1>Client weddings</h1><p>Create a wedding for each client, then open it to manage the invitation, guests, events and tasks.</p></div><button class="owner-button primary" id="add-wedding" type="button" aria-expanded="false" aria-controls="wedding-form-card">Add a wedding</button></header>
    <article class="owner-card wedding-form-card" id="wedding-form-card" hidden><div class="owner-card-head"><div><h2>Add a client wedding</h2><p>Start with the couple’s names. You can fill in everything else later.</p></div></div>
      <form class="owner-form" id="wedding-form"><label class="owner-field">Bride’s name<input name="partnerOne" maxlength="100" required></label><label class="owner-field">Groom’s name<input name="partnerTwo" maxlength="100" required></label><label class="owner-field">Wedding date<input name="date" type="date"><small>Leave this empty if the date is not set yet.</small></label><p class="owner-state error wide" id="wedding-form-error" role="alert" hidden></p><div class="owner-actions wide"><button class="owner-button primary" type="submit">Create wedding</button><button class="owner-button" type="button" id="cancel-wedding">Cancel</button></div></form></article>
    <p class="owner-state" id="weddings-state" role="status">Loading your client weddings…</p><section class="wedding-grid" id="wedding-grid" aria-label="Client weddings"></section></div>`;
  const $ = id => document.getElementById(id);
  const form = $("wedding-form");
  const state = $("weddings-state");

  function showForm(open) {
    $("wedding-form-card").hidden = !open;
    $("add-wedding").setAttribute("aria-expanded", String(open));
    if (open) form.elements.partnerOne.focus();
  }

  const today = () => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), now.getDate()); };
  const weddingDay = wedding => {
    if (!wedding.date) return null;
    const [year, month, day] = window.WeddingHub.venueTime(wedding.date, window.WeddingHub.venueZone(wedding)).day.split("-").map(Number);
    return new Date(year, month - 1, day);
  };
  function timing(wedding) {
    const day = weddingDay(wedding);
    if (!day) return "Date to be set";
    const label = day.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    const left = Math.round((day - today()) / 86400000);
    if (left < 0) return `${label} · Completed`;
    return `${label} · ${left === 0 ? "Today" : left === 1 ? "Tomorrow" : `${left} days to go`}`;
  }
  // The next wedding comes first, then weddings with no date, then past ones.
  function order(a, b) {
    const rank = wedding => { const day = weddingDay(wedding); return !day ? 1 : day < today() ? 2 : 0; };
    return rank(a) - rank(b) || (weddingDay(a) || 0) - (weddingDay(b) || 0);
  }
  const initials = wedding => [wedding.partner_one, wedding.partner_two].map(name => (name || "").trim()[0] || "").join("").toUpperCase();

  function card(wedding) {
    const names = `${wedding.partner_one} & ${wedding.partner_two}`;
    const unread = wedding.unread_messages ? `<span class="owner-badge unread">${wedding.unread_messages} new ${wedding.unread_messages === 1 ? "message" : "messages"}</span>` : "";
    return `<article class="owner-card wedding-card" data-searchable><div class="wedding-card-head"><span class="couple-monogram" aria-hidden="true">${esc(initials(wedding))}</span><div><h2>${esc(names)}</h2><p>${esc(timing(wedding))}</p></div></div>${unread}
      <dl class="wedding-facts"><div><dt>Guests</dt><dd>${wedding.guests}</dd></div><div><dt>Attending</dt><dd>${wedding.attending}</dd></div><div><dt>Awaiting reply</dt><dd>${wedding.pending}</dd></div><div><dt>Tasks done</dt><dd>${wedding.tasks_done} of ${wedding.tasks_total}</dd></div></dl>
      <div class="wedding-progress"><span>Wedding details</span><span>${wedding.setup_percent}%</span><div class="progress-track"><span style="width:${wedding.setup_percent}%"></span></div></div>
      <button class="owner-button primary" type="button" data-open-wedding="${esc(wedding.id)}" aria-label="Manage ${esc(names)}">Manage wedding</button><button class="wedding-remove" type="button" data-remove-wedding="${esc(wedding.id)}" data-names="${esc(names)}" aria-label="Delete the wedding of ${esc(names)}">Delete wedding</button></article>`;
  }

  async function load() {
    try {
      const weddings = (await api.myWeddings() || []).sort(order);
      $("wedding-grid").innerHTML = weddings.map(card).join("");
      state.hidden = weddings.length > 0;
      state.textContent = weddings.length ? "" : "You have no client weddings yet. Add your first one to get started.";
      if (!weddings.length) showForm(true);
    } catch (error) {
      if (error.status === 401) { location.replace("/login"); return; }
      state.hidden = false; state.className = "owner-state error";
      state.textContent = error.message || "Your client weddings could not be loaded. Refresh the page to try again.";
    }
  }

  function open(id) { api.selectWedding(id); location.assign("/dashboard"); }

  $("add-wedding").addEventListener("click", () => showForm($("wedding-form-card").hidden));
  $("cancel-wedding").addEventListener("click", () => { form.reset(); showForm(false); });
  $("wedding-grid").addEventListener("click", event => { const button = event.target.closest("[data-open-wedding]"); if (button) open(button.dataset.openWedding);
    const remove = event.target.closest("[data-remove-wedding]"); if (remove) confirmRemoval(remove.dataset.removeWedding, remove.dataset.names);
  });

  // Deleting a wedding also deletes its guests and replies, so the names have to be typed first.
  function confirmRemoval(id, names) {
    const dialog = document.createElement("dialog"); dialog.className = "owner-dialog";
    dialog.innerHTML = `<form><div class="owner-card-head"><div><h2>Delete this wedding?</h2><p>This removes ${esc(names)}, with every guest, reply, message, task and photo. Guest links stop working. It cannot be undone.</p></div></div><label class="owner-field">To confirm, type: ${esc(names)}<input name="names" autocomplete="off" required></label><p class="owner-state error" role="alert" hidden></p><div class="owner-actions"><button class="owner-button danger" type="submit">Delete wedding</button><button class="owner-button" type="button" data-close>Keep it</button></div></form>`;
    document.body.append(dialog);
    const removal = dialog.querySelector("form"), failure = dialog.querySelector("[role=alert]"), button = dialog.querySelector("[type=submit]");
    dialog.querySelector("[data-close]").onclick = () => dialog.close();
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    removal.addEventListener("submit", async event => {
      event.preventDefault(); failure.hidden = true;
      const plain = value => value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
      if (plain(removal.elements.names.value) !== plain(names)) { failure.textContent = "The names do not match."; failure.hidden = false; return; }
      button.disabled = true;
      try { await api.deleteClientWedding(id); dialog.close(); toast(`${names} deleted.`); await load(); }
      catch (error) { failure.textContent = error.message || "The wedding could not be deleted. Try again."; failure.hidden = false; button.disabled = false; }
    });
    dialog.showModal();
  }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const failure = $("wedding-form-error"), button = form.querySelector("button[type=submit]");
    const partnerOne = form.elements.partnerOne.value.trim(), partnerTwo = form.elements.partnerTwo.value.trim();
    failure.hidden = true;
    if (!partnerOne || !partnerTwo) { failure.textContent = "Enter both names."; failure.hidden = false; return; }
    button.disabled = true;
    try {
      await api.addClientWedding({ partnerOne, partnerTwo, date: form.elements.date.value });
      form.reset(); showForm(false);
      toast(`${partnerOne} & ${partnerTwo} added.`);
      await load();
    } catch (error) {
      if (error.status === 401) { location.replace("/login"); return; }
      failure.textContent = error.message || "The wedding could not be created. Try again."; failure.hidden = false;
    } finally { button.disabled = false; }
  });
  load();
})();
