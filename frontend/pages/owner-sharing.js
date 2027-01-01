// Shared links, approvals and the committee's WhatsApp group, used on the guests and committee pages.
// The functions return markup for the current state; wire() handles every button and form in it.
(() => {
  const owner = window.WeddingHubOwner;
  if (!owner) return;
  const esc = owner.esc, calls = owner.api.ownerSharing;
  const url = link => new URL(`/join?link=${encodeURIComponent(link.token)}`, owner.api.baseURL()).href;
  let current = null;
  const load = () => current ||= calls.load().catch(error => { current = null; console.warn("Shared links could not be loaded:", error); return null; });
  const unavailable = '<p class="owner-state error">The shared links could not be loaded. Refresh the page to try again.</p>';
  const digits = phone => String(phone || "").replace(/\D/g, "").slice(-9);
  const samePhone = (a, b) => digits(a).length >= 7 && digits(a) === digits(b);
  const sideName = side => ({ bride: "Bride’s guest", groom: "Groom’s guest" })[side] || "";

  function shareButtons(link, couple) {
    const text = link.type === "committee" ? `Please join ${couple}'s wedding team (${link.committee_title}): ${url(link)}` : `You are invited to the wedding of ${couple}. Please open your invitation and reply here: ${url(link)}`;
    return `<button type="button" class="owner-button primary" data-share-copy="${esc(link.id)}">Copy link</button><a class="owner-button" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">Share on WhatsApp</a>`;
  }
  const couple = data => [data.partner_one, data.partner_two].filter(Boolean).join(" & ");
  const onOff = link => `<span class="owner-badge ${link.active ? "published" : "declined"}">${link.active ? "On" : "Off"}</span>`;

  function guestLink(state, data) {
    if (!state) return `<article class="owner-card sharing-card">${unavailable}</article>`;
    const link = state.links.find(item => item.type === "guest");
    const head = (badge = "") => `<div class="owner-card-head"><div><h2>One link for all your guests</h2><p>Post it on WhatsApp or print its QR code. Guests see the invitation, fill in their own details, and appear in your guest list.</p></div>${badge}</div>`;
    if (!link) return `<article class="owner-card sharing-card">${head()}<button type="button" class="owner-button primary" data-create-guest-link>Create guest link</button></article>`;
    const check = (name, text, on) => `<label class="owner-check"><input type="checkbox" name="${name}"${on ? " checked" : ""}><span>${text}</span></label>`;
    return `<article class="owner-card sharing-card">${head(onOff(link))}
      ${link.active ? `<a class="sharing-url" href="${esc(url(link))}" target="_blank" rel="noopener">${esc(url(link))}</a><div class="owner-actions">${shareButtons(link, couple(data))}<button type="button" class="owner-button" data-qr="${esc(link.id)}">QR code</button></div>` : `<p>Nobody can reply with this link while it is off. Guests who already replied keep their pages.</p><button type="button" class="owner-button primary" data-link-switch="${esc(link.id)}">Turn on</button>`}
      <details class="sharing-settings"><summary>Link settings</summary><form data-link-settings="${esc(link.id)}"><label class="owner-field">Most people one guest can bring, including themselves<input name="max_party_size" type="number" min="1" max="20" value="${link.max_party_size}" required></label>
      ${check("needs_approval", "I approve each guest before they join the list", link.needs_approval)}${check("ask_side", "Ask whether they are the bride’s or groom’s guest", link.ask_side)}
      <div class="owner-actions"><button type="submit" class="owner-button primary">Save settings</button>${link.active ? `<button type="button" class="owner-button" data-link-switch="${esc(link.id)}">Turn off link</button>` : ""}<button type="button" class="owner-button" data-link-renew="${esc(link.id)}">Replace link</button></div></form></details></article>`;
  }

  function requests(state, type, data) {
    const waiting = (state?.requests || []).filter(item => (item.type === "committee") === (type === "committee"));
    if (!waiting.length) return "";
    const known = [...(data.invitations || []).map(item => ({ id: item.id, name: item.guest_name, phone: item.guest_phone })), ...state.requests];
    const reply = item => ({ attending: `Coming, party of ${item.party_size}`, maybe: `Maybe, party of ${item.party_size}`, not_attending: "Not coming" })[item.reply];
    return `<article class="owner-card sharing-card"><div class="owner-card-head"><div><h2>Waiting for your approval</h2><p>${type === "committee" ? "They can open your planning page and WhatsApp group only after you approve them." : "They join your guest list after you approve them."}</p></div>${type !== "committee" && waiting.length > 1 ? `<button type="button" class="owner-button" data-approve-all>Approve all ${waiting.length}</button>` : ""}</div><div class="owner-list">${waiting.map(item => {
      const twin = known.find(other => other.id !== item.id && samePhone(other.phone, item.phone));
      return `<article class="owner-row"><div class="owner-row-main"><strong>${esc(item.name)}</strong><p>${[item.committee_title, reply(item), sideName(item.guest_side), item.phone, item.email].filter(Boolean).map(esc).join(" · ")}</p>${item.message ? `<small>“${esc(item.message)}”</small>` : ""}${twin ? `<small class="task-late">Same phone number as ${esc(twin.name)}</small>` : ""}</div><div class="owner-row-actions"><button type="button" data-approve="${esc(item.id)}">Approve</button><button type="button" data-decline="${esc(item.id)}">Decline</button></div></article>`;
    }).join("")}</div></article>`;
  }

  function teamLinks(state, data) {
    const links = (state?.links || []).filter(link => link.type === "committee");
    return `<article class="owner-card"><div class="owner-card-head"><div><h2>Links for each role</h2><p>Share a role’s link. People fill in their own details, and you approve them before they get in.</p></div></div>${!state ? unavailable : `
      <div class="owner-list">${links.map(link => `<article class="owner-row"><div class="owner-row-main"><strong>${esc(link.committee_title)}</strong>${link.active ? `<p><a class="sharing-url plain" href="${esc(url(link))}" target="_blank" rel="noopener">${esc(url(link))}</a></p>` : "<p>Nobody can join with this link while it is off.</p>"}</div>${onOff(link)}<div class="owner-row-actions">${link.active ? shareButtons(link, couple(data)) : ""}<button type="button" data-link-switch="${esc(link.id)}">Turn ${link.active ? "off" : "on"}</button><button type="button" data-link-delete="${esc(link.id)}">Delete</button></div></article>`).join("")}</div>
      <form class="sharing-inline" data-role-link><label class="owner-field">Role<input name="committee_title" maxlength="100" list="sharing-roles" placeholder="Decoration, food, music…" required></label><datalist id="sharing-roles">${["Decoration", "Food and drinks", "Music", "Photography", "Transport", "Ushers", "Welfare"].map(role => `<option value="${role}">`).join("")}</datalist><button type="submit" class="owner-button primary">Create link</button></form>`}</article>`;
  }

  function group(state) {
    const link = state?.whatsapp_group;
    const form = `<form class="sharing-inline" data-whatsapp-group><label class="owner-field">Group invite link<input name="link" maxlength="600" placeholder="https://chat.whatsapp.com/…" value="${esc(link)}" required></label><button type="submit" class="owner-button primary">Save link</button></form>`;
    return `<article class="owner-card half"><div class="owner-card-head"><div><h2>Committee WhatsApp group</h2><p>${link ? "Approved committee members see a button to join. Guests never see it." : "Chat with your team on WhatsApp. Only approved committee members will see the button to join."}</p></div></div>${!state ? unavailable : link ? `<div class="owner-actions"><a class="owner-button primary" href="${esc(link)}" target="_blank" rel="noopener">Open the group</a><button type="button" class="owner-button" data-group-remove>Remove link</button></div><details class="sharing-settings"><summary>Change the link</summary>${form}</details>` : `<ol class="sharing-steps"><li>Create a group in WhatsApp.</li><li>Open the group’s info and choose <strong>Invite via link</strong>, then <strong>Copy link</strong>. <a href="https://faq.whatsapp.com/3242937609289432/" target="_blank" rel="noopener">WhatsApp’s guide</a></li><li>Paste the link here.</li></ol>${form}`}</article>`;
  }

  function showQR(link, names) {
    const code = window.qrcode(0, "M");
    code.addData(url(link)); code.make();
    const count = code.getModuleCount(), cell = Math.floor(1000 / (count + 8)), size = cell * (count + 8);
    const canvas = Object.assign(document.createElement("canvas"), { width: size, height: size });
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#fff"; pen.fillRect(0, 0, size, size); pen.fillStyle = "#000";
    for (let row = 0; row < count; row++) for (let column = 0; column < count; column++) if (code.isDark(row, column)) pen.fillRect((column + 4) * cell, (row + 4) * cell, cell, cell);
    const image = canvas.toDataURL("image/png");
    const dialog = document.createElement("dialog"); dialog.className = "owner-dialog sharing-qr";
    dialog.innerHTML = `<div class="owner-card-head"><div><h2>QR code for your guests</h2><p class="owner-hint">Print it on your card. Guests scan it with their phone camera.</p></div><button type="button" class="owner-button" data-close>Close</button></div><img src="${image}" alt="QR code that opens the guest invitation link"><a class="owner-button primary" href="${image}" download="${esc(names.replace(/[^\p{L}\p{N}]+/gu, "-") || "wedding")}-qr-code.png">Download</a><p class="owner-hint">If you replace the link later, a printed code stops working.</p>`;
    document.body.append(dialog);
    dialog.querySelector("[data-close]").onclick = () => dialog.close();
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.showModal();
  }

  // wire handles the buttons in root. changed(state, letIn) draws the page again; letIn is true when
  // someone was approved, so the guest or team list has to be loaded again too.
  function wire(root, data, changed) {
    const act = async (button, call, message, letIn = false) => {
      button.disabled = true;
      try { const state = await call(); current = Promise.resolve(state); await changed(state, letIn); if (message) owner.toast(message); }
      catch (error) {
        owner.toast(error.message || "That did not work. Try again.", "error");
        if (error.status === 404) { current = null; const state = await load(); if (state) await changed(state, true); } // already handled in another tab
      } finally { button.disabled = false; }
    };
    const find = async id => (await load())?.links.find(link => link.id === id);
    const settings = link => ({ max_party_size: link.max_party_size, needs_approval: link.needs_approval, ask_side: link.ask_side, active: link.active });
    root.addEventListener("submit", async event => {
      const form = event.target, button = form.querySelector("[type=submit]");
      if (form.matches("[data-link-settings]")) {
        event.preventDefault();
        const link = await find(form.dataset.linkSettings);
        act(button, () => calls.updateLink(link.id, { max_party_size: Number(form.elements.max_party_size.value), needs_approval: form.elements.needs_approval.checked, ask_side: form.elements.ask_side.checked, active: link.active }), "Link settings saved.");
      } else if (form.matches("[data-role-link]")) {
        event.preventDefault();
        act(button, () => calls.createLink({ type: "committee", committee_title: form.elements.committee_title.value.trim() }), "Link created. Copy it and send it.");
      } else if (form.matches("[data-whatsapp-group]")) {
        event.preventDefault();
        act(button, () => calls.saveWhatsAppGroup(form.elements.link.value.trim()), "WhatsApp group saved. Your committee can join it now.");
      }
    });
    root.addEventListener("click", async event => {
      const button = event.target.closest("button"); if (!button) return;
      const { shareCopy, qr, linkSwitch, linkRenew, linkDelete, approve, decline } = button.dataset;
      if (button.matches("[data-create-guest-link]")) act(button, () => calls.createLink({ type: "guest", max_party_size: 2 }), "Guest link created.");
      else if (shareCopy) { try { await navigator.clipboard.writeText(url(await find(shareCopy))); owner.toast("Link copied."); } catch (_) { owner.toast("Copy the link shown on the page.", "error"); } }
      else if (qr) showQR(await find(qr), couple(data()));
      else if (linkSwitch) {
        const link = await find(linkSwitch);
        if (!link.active || confirm("Turn this link off? Nobody new can use it until you turn it on again.")) act(button, () => calls.updateLink(link.id, { ...settings(link), active: !link.active }), link.active ? "Link turned off." : "Link turned on.");
      } else if (linkRenew) {
        if (confirm("Replace this link? The old link and any printed QR code stop working. Guests who already replied are not affected.")) act(button, async () => calls.updateLink(linkRenew, { ...settings(await find(linkRenew)), active: true, new_token: true }), "New link ready. Share this one.");
      } else if (linkDelete) { if (confirm("Delete this link? People who already joined stay in your team.")) act(button, () => calls.deleteLink(linkDelete), "Link deleted."); }
      else if (button.matches("[data-group-remove]")) { if (confirm("Remove the WhatsApp button from your committee’s page? The group itself stays in WhatsApp.")) act(button, () => calls.saveWhatsAppGroup(""), "WhatsApp group link removed."); }
      else if (approve) act(button, () => calls.approve(approve), "Approved.", true);
      else if (decline) { if (confirm("Decline this person? Their details are deleted.")) act(button, () => calls.decline(decline), "Declined."); }
      else if (button.matches("[data-approve-all]")) act(button, async () => {
        let state = await load();
        for (const item of state.requests.filter(request => request.type !== "committee")) state = await calls.approve(item.id);
        return state;
      }, "Everyone is approved.", true);
    });
  }

  window.WeddingHubSharing = { load, guestLink, requests, teamLinks, group, wire, sideName, samePhone };
})();
