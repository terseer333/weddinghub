(() => {
  const owner = window.WeddingHubOwner;
  if (!owner) return;
  const page = document.body.dataset.page;
  const root = document.getElementById("owner-content");
  const esc = owner.esc;
  const intro = (eyebrow, title, text, action = "") => `<header class="page-intro"><div><span class="owner-eyebrow">${eyebrow}</span><h1>${title}</h1><p>${text}</p></div>${action}</header>`;
  const state = '<div class="owner-state" id="extra-state">Loading your wedding details…</div><section class="owner-card" id="extra-main" hidden></section>';
  const ready = () => { document.getElementById("extra-state").hidden = true; document.getElementById("extra-main").hidden = false; };
  const failed = error => { const box = document.getElementById("extra-state"); box.textContent = error.message || "Could not load this page."; box.classList.add("error"); };

  async function messages() {
    root.innerHTML = `${intro("Guests", "Guest messages", "Read notes sent by guests with their RSVP.")} ${state}`;
    try {
      const data = await owner.loadWorkspace(); const box = document.getElementById("extra-main"); ready();
      const messages = data.guest_messages || [];
      box.innerHTML = `<div class="owner-card-head"><div><h2>Inbox</h2><p>${messages.filter(m => !m.read).length} unread · ${messages.length} total</p></div></div><div class="owner-list">${messages.length ? messages.map(m => { const guest = (data.invitations || []).find(i => i.id === m.invitation_id); return `<article class="owner-row" data-searchable><div class="owner-row-main"><strong>${esc(guest?.guest_name || "Guest")}</strong><p>${esc(m.body)}</p><small>${esc(m.created_at ? new Date(m.created_at).toLocaleString() : "")}</small></div><span class="owner-badge ${m.read ? "accepted" : "pending"}">${m.read ? "Read" : "Unread"}</span><div class="owner-row-actions"><button data-read="${esc(m.id)}" data-value="${!m.read}">${m.read ? "Mark unread" : "Mark read"}</button><button data-delete="${esc(m.id)}">Delete</button></div></article>`; }).join("") : '<p class="owner-empty">Guest messages will appear here.</p>'}</div>`;
      box.addEventListener("click", async event => { const read = event.target.closest("[data-read]"); const remove = event.target.closest("[data-delete]"); try { if (read) await owner.api.setOwnerMessageRead(read.dataset.read, read.dataset.value === "true"); if (remove && confirm("Delete this guest message?")) await owner.api.deleteOwnerMessage(remove.dataset.delete); if (read || remove) { owner.toast("Inbox updated."); messages(); } } catch (e) { owner.toast(e.message, "error"); } });
    } catch (e) { failed(e); }
  }

  async function content(kind) {
    const announcements = kind === "announcements";
    const title = announcements ? "Announcements" : "Photos & story";
    root.innerHTML = `${intro("Content", title, announcements ? "Share updates with guests or your planning committee." : "Tell your story for guests visiting your wedding page.", `<button class="owner-button primary" id="add-item" type="button">Add ${announcements ? "announcement" : "story section"}</button>`)} ${state}`;
    try {
      let data = await owner.loadWorkspace(); ready();
      const box = document.getElementById("extra-main");
      const key = announcements ? "announcements" : "story_sections";
      const list = () => data[key] || [];
      const photos = () => data.photos || [];
      function draw() {
        box.innerHTML = `${announcements ? "" : `<article class="owner-card"><div class="owner-card-head"><div><h2>Couple photos</h2><p>Published photos appear in your guests’ gallery. Portraits also fill the couple section, and a photo appears on your admin overview.</p></div></div><form id="couple-photo-form" class="owner-form"><label class="owner-field">Where should it appear?<select name="placement"><option value="gallery">Guest photo gallery</option><option value="bride">Bride portrait</option><option value="groom">Groom portrait</option></select></label><label class="owner-field">Caption<input name="caption" maxlength="400" placeholder="A moment from our celebration"></label><label class="owner-field wide">Choose a photo<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" required></label><div class="owner-actions wide"><button class="owner-button primary" type="submit">Upload and publish photo</button><span class="owner-hint" id="photo-upload-status" aria-live="polite"></span></div></form><div class="owner-list" id="couple-photo-list"></div></article>`}<article class="owner-card"><div class="owner-card-head"><div><h2>${announcements ? "Updates" : "Story sections"}</h2><p>Draft items stay private until published.</p></div></div><div class="owner-list">${list().length ? list().map(item => `<article class="owner-row"><div class="owner-row-main"><strong>${esc(item.title)}</strong><p>${esc(item.body)}</p><small>${announcements ? esc(item.audience || "public") : esc(item.photo_url || "")}</small></div><span class="owner-badge ${esc(item.status)}">${esc(item.status)}</span><div class="owner-row-actions"><button data-edit="${esc(item.id)}">Edit</button><button data-toggle="${esc(item.id)}">${item.status === "published" ? "Unpublish" : "Publish"}</button><button data-remove="${esc(item.id)}">Delete</button></div></article>`).join("") : '<p class="owner-empty">Nothing here yet. Add your first item above.</p>'}</div></article>`;
        if (!announcements) {
          const photoList = document.getElementById("couple-photo-list");
          photoList.innerHTML = photos().length ? photos().map(photo => `<article class="owner-row"><img src="${esc(photo.url)}" alt="${esc(photo.caption || "Wedding photo")}" style="width:76px;height:76px;object-fit:contain;border-radius:9px;background:var(--paper-soft)"><div class="owner-row-main"><strong>${esc(photo.caption || "Wedding photo")}</strong><p>${/^bride portrait$/i.test(photo.caption || "") ? "Bride portrait" : /^groom portrait$/i.test(photo.caption || "") ? "Groom portrait" : "Guest gallery"}</p></div><span class="owner-badge ${esc(photo.status)}">${esc(photo.status)}</span><div class="owner-row-actions"><button type="button" data-photo-toggle="${esc(photo.id)}">${photo.status === "published" ? "Unpublish" : "Publish"}</button><button type="button" data-photo-remove="${esc(photo.id)}">Delete</button></div></article>`).join("") : '<p class="owner-empty">No couple photos yet. Upload a photo to show it on your wedding page.</p>';
        }
      }
      function onClick(event) {
        const edit = event.target.closest("[data-edit]"), toggle = event.target.closest("[data-toggle]"), remove = event.target.closest("[data-remove]");
        if (edit) formFor(list().find(x => x.id === edit.dataset.edit));
        else if (toggle) save(items => items.map(x => x.id === toggle.dataset.toggle ? { ...x, status: x.status === "published" ? "draft" : "published" } : x));
        else if (remove && confirm("Delete this item?")) save(items => items.filter(x => x.id !== remove.dataset.remove));
      }
      // Each change is made to the newest list, because a helper may have added to it meanwhile.
      async function save(change) { try { data = await owner.loadWorkspace(); data[key] = change(list()); data = await owner.saveWorkspace(data, key); draw(); owner.toast("Content saved."); } catch (e) { owner.toast(e.message || "Could not save content.", "error"); } }
      if (!announcements) {
        box.addEventListener("submit", async event => {
          if (event.target.id !== "couple-photo-form") return;
          event.preventDefault();
          const form = event.target, button = form.querySelector("button[type=submit]"), status = document.getElementById("photo-upload-status");
          const file = form.elements.photo.files[0];
          if (!file) return;
          button.disabled = true; status.textContent = "Preparing photo…";
          try {
            let url = "";
            for (const [size, quality] of [[1200, 0.72], [1000, 0.68], [800, 0.62], [640, 0.55]]) {
              url = await window.WeddingHub.resizeImage(file, size, quality);
              if (url.length <= 300000) break;
              url = "";
            }
            if (!url) throw new Error("This image is too large to upload. Please choose a smaller photo.");
            const placement = form.elements.placement.value;
            const caption = placement === "bride" ? "Bride portrait" : placement === "groom" ? "Groom portrait" : (form.elements.caption.value.trim() || "Wedding photo");
            data.photos = await owner.api.saveOwnerPhoto({ url, caption, portrait: placement !== "gallery" });
            draw(); owner.toast("Photo uploaded and published.");
          } catch (error) {
            status.textContent = error.message || "Could not upload this photo.";
            owner.toast(error.message || "Could not upload this photo.", "error");
          } finally {
            const liveButton = document.querySelector('#couple-photo-form button[type="submit"]');
            if (liveButton) liveButton.disabled = false;
          }
        });
        box.addEventListener("click", async event => {
          const toggle = event.target.closest("[data-photo-toggle]"), remove = event.target.closest("[data-photo-remove]");
          if (!toggle && !remove) return;
          if (remove && !confirm("Delete this photo?")) return;
          try {
            const shown = toggle && photos().find(photo => photo.id === toggle.dataset.photoToggle)?.status === "published";
            data.photos = remove ? await owner.api.deleteOwnerPhoto(remove.dataset.photoRemove) : await owner.api.setOwnerPhotoStatus(toggle.dataset.photoToggle, shown ? "draft" : "published");
            draw(); owner.toast("Photo changes saved.");
          } catch (error) { owner.toast(error.message || "Could not save photos.", "error"); }
        });
      }
      function formFor(item = {}) {
        const dialog = document.createElement("dialog"); dialog.className = "owner-dialog";
        dialog.innerHTML = `<form method="dialog"><div class="owner-card-head"><h2>${item.id ? "Edit" : "Add"} ${announcements ? "announcement" : "story section"}</h2><button type="button" class="owner-button" data-close>Close</button></div><div class="owner-form"><label class="owner-field">Title<input name="title" maxlength="${announcements ? 200 : 160}" required></label>${announcements ? '<label class="owner-field">Audience<select name="audience"><option value="public">Guests</option><option value="committee">Committee</option></select></label>' : '<label class="owner-field">Photo URL<input name="photo_url" placeholder="https://…"></label>'}<label class="owner-field wide">${announcements ? "Message" : "Story"}<textarea name="body" required></textarea></label><div class="owner-actions wide"><button class="owner-button primary" type="submit">Save</button></div></div></form>`;
        document.body.append(dialog); const form = dialog.querySelector("form"); form.elements.title.value = item.title || ""; form.elements.body.value = item.body || ""; if (announcements) form.elements.audience.value = item.audience || "public"; else form.elements.photo_url.value = item.photo_url || "";
        dialog.querySelector("[data-close]").onclick = () => dialog.close(); form.onsubmit = event => { event.preventDefault(); const value = { ...item, id: item.id || "", title: form.elements.title.value.trim(), body: form.elements.body.value.trim(), status: item.status || "draft" }; if (announcements) { value.audience = form.elements.audience.value; value.author_name ||= "Wedding owner"; } else value.photo_url = form.elements.photo_url.value.trim(); dialog.close(); dialog.remove(); save(items => item.id ? items.map(x => x.id === item.id ? value : x) : [...items, value]); }; dialog.addEventListener("close", () => dialog.remove(), { once: true }); dialog.showModal();
      }
      box.addEventListener("click", onClick);
      document.getElementById("add-item").onclick = () => formFor(); draw();
    } catch (e) { failed(e); }
  }

  // One dialog for the short forms on the committee page. onSave throws to keep it open.
  function formDialog(title, body, save, onSave) {
    const dialog = document.createElement("dialog"); dialog.className = "owner-dialog";
    dialog.innerHTML = `<form><div class="owner-card-head"><h2>${title}</h2><button type="button" class="owner-button" data-close>Close</button></div><div class="owner-form">${body}<p class="owner-state error wide" role="alert" hidden></p><div class="owner-actions wide"><button class="owner-button primary" type="submit">${save}</button></div></div></form>`;
    document.body.append(dialog);
    const form = dialog.querySelector("form"), failure = dialog.querySelector("[role=alert]"), button = dialog.querySelector("[type=submit]");
    dialog.querySelector("[data-close]").onclick = () => dialog.close();
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    form.addEventListener("submit", async event => {
      event.preventDefault(); button.disabled = true; failure.hidden = true;
      const values = Object.fromEntries([...new FormData(form)].map(([name, value]) => [name, value.trim()]));
      try { await onSave(values); dialog.close(); }
      catch (error) { failure.textContent = error.message || "That could not be saved. Try again."; failure.hidden = false; button.disabled = false; }
    });
    dialog.showModal();
  }

  let chatTimer;
  async function committee() {
    root.innerHTML = `${intro("Planning", "Planning committee", "Invite helpers, share out the tasks, and talk to your team in one place.", '<div class="owner-actions"><button class="owner-button primary" id="invite-member" type="button">Invite helper</button><button class="owner-button" id="add-task" type="button">Add task</button></div>')} ${state}`;
    try {
      let data = await owner.loadWorkspace(); ready(); const box = document.getElementById("extra-main");
      box.classList.remove("owner-card");
      const inviteTokens = new Map();
      const waiting = () => (data.invitations || []).filter(invitation => invitation.type === "committee" && invitation.status !== "accepted");
      const members = () => data.committee_members || [];
      const tasks = () => data.planning_tasks || [];
      const statusName = { todo: "To do", in_progress: "In progress", done: "Done" };
      const now = new Date(), today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const reload = async () => { data = await owner.loadWorkspace(); draw(); };
      async function copyCommitteeInvite(id) {
        let token = inviteTokens.get(id);
        if (!token) { token = (await owner.api.refreshOwnerInvitationLink(id)).token; inviteTokens.set(id, token); }
        const url = new URL(`/event?token=${encodeURIComponent(token)}`, WeddingHubAPI.baseURL()).href;
        const linkNode = [...box.querySelectorAll("[data-committee-invite-link]")].find(node => node.dataset.committeeInviteLink === id);
        if (linkNode) { linkNode.href = url; linkNode.textContent = url; linkNode.target = "_blank"; linkNode.rel = "noopener"; linkNode.hidden = false; }
        try { await navigator.clipboard.writeText(url); owner.toast("Private link copied. Send it to your helper."); }
        catch (_) { owner.toast("The private link is shown on the page. Copy it to share.", "error"); }
      }
      const link = id => `<a class="owner-hint" data-committee-invite-link="${esc(id)}" hidden></a>`;
      function dueText(task) {
        if (!task.due_on) return "No due date";
        const date = new Date(`${task.due_on}T12:00:00`);
        const text = Number.isNaN(date.valueOf()) ? esc(task.due_on) : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
        return task.status !== "done" && task.due_on < today ? `<span class="task-late">Overdue, was due ${text}</span>` : `Due ${text}`;
      }
      function draw() {
        const order = [...tasks()].sort((a, b) => (a.status === "done") - (b.status === "done") || (a.due_on || "9999").localeCompare(b.due_on || "9999"));
        const done = tasks().filter(task => task.status === "done").length;
        box.innerHTML = `<div class="owner-grid"><article class="owner-card half"><div class="owner-card-head"><div><h2>Your team</h2><p>Helpers open their own workspace with a private link.</p></div></div><div class="owner-list">${members().map(m => `<article class="owner-row"><div class="owner-row-main"><strong>${esc(m.name)}</strong><p>${esc(m.title || "Committee member")}${m.email ? ` · ${esc(m.email)}` : ""}</p>${m.invitation_id ? link(m.invitation_id) : ""}</div><div class="owner-row-actions">${m.invitation_id ? `<button type="button" data-copy-committee-invite="${esc(m.invitation_id)}">Copy link</button>` : ""}<button type="button" data-remove-member="${esc(m.id)}">Remove</button></div></article>`).join("")}${waiting().map(invitation => `<article class="owner-row"><div class="owner-row-main"><strong>${esc(invitation.guest_name)}</strong><p>${esc(invitation.committee_title || "Committee member")}${invitation.guest_email ? ` · ${esc(invitation.guest_email)}` : ""}</p>${link(invitation.id)}</div><span class="owner-badge ${esc(invitation.status)}">${invitation.status === "declined" ? "Declined" : "Invited"}</span><div class="owner-row-actions"><button type="button" data-copy-committee-invite="${esc(invitation.id)}">Copy link</button><button type="button" data-remove-invite="${esc(invitation.id)}">Remove</button></div></article>`).join("")}${members().length || waiting().length ? "" : '<p class="owner-empty"><strong>No helpers yet</strong>Invite a friend, relative or colleague to share the work.</p>'}</div></article>
          <article class="owner-card half"><div class="owner-card-head"><div><h2>Team chat</h2><p>Only you and your helpers can read this.</p></div></div><div class="committee-chat-list" id="chat-list" role="log" aria-label="Team chat"></div><form class="committee-chat-form" id="chat-form"><input class="owner-control" name="message" maxlength="2000" aria-label="Message to your team" placeholder="Write to your team" autocomplete="off" required><button class="owner-button primary" type="submit">Send</button></form></article>
          <article class="owner-card"><div class="owner-card-head"><div><h2>Tasks</h2><p>${tasks().length ? `${done} of ${tasks().length} done` : "Keep track of what has to happen, and who is doing it."}</p></div></div><div class="owner-list">${order.map(t => `<article class="owner-row" data-searchable><div class="owner-row-main"><strong>${esc(t.title)}</strong><p>${esc(t.assigned_to || "Nobody assigned")} · ${dueText(t)}</p>${t.details ? `<small>${esc(t.details)}</small>` : ""}</div><span class="owner-badge ${t.status === "done" ? "published" : "pending"}">${statusName[t.status] || "To do"}</span><div class="owner-row-actions"><button type="button" data-toggle-task="${esc(t.id)}">${t.status === "done" ? "Reopen" : "Mark done"}</button><button type="button" data-edit-task="${esc(t.id)}">Edit</button><button type="button" data-remove-task="${esc(t.id)}">Delete</button></div></article>`).join("") || '<p class="owner-empty"><strong>No tasks yet</strong>Add the first thing that needs doing.</p>'}</div></article></div>`;
        drawChat(data.committee_chat || []);
      }
      function drawChat(messages) {
        const list = document.getElementById("chat-list");
        list.innerHTML = messages.map(m => `<article class="${m.author_role === "admin" ? "mine" : ""}"><strong>${m.author_role === "admin" ? "You" : esc(m.author_name)}</strong><small>${esc(new Date(m.created_at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }))}</small><p>${esc(m.body)}</p></article>`).join("") || '<p class="owner-hint">No messages yet. Say hello to your team.</p>';
        list.scrollTop = list.scrollHeight;
      }
      function taskForm(task) {
        const names = [...new Set([...members().map(m => m.name), task?.assigned_to].filter(Boolean))];
        const option = (value, text, current) => `<option value="${esc(value)}"${value === current ? " selected" : ""}>${esc(text)}</option>`;
        formDialog(task ? "Edit task" : "Add task", `<label class="owner-field wide">What needs doing?<input name="title" maxlength="160" required value="${esc(task?.title)}"></label><label class="owner-field">Who is doing it?<select name="assigned_to">${option("", "Nobody yet", task?.assigned_to || "")}${names.map(name => option(name, name, task?.assigned_to)).join("")}</select></label><label class="owner-field">Due date<input name="due_on" type="date" value="${esc(task?.due_on)}"></label><label class="owner-field">Progress<select name="status">${Object.entries(statusName).map(([value, text]) => option(value, text, task?.status || "todo")).join("")}</select></label><label class="owner-field wide">Notes<textarea name="details" maxlength="4000">${esc(task?.details)}</textarea></label>`, "Save task", async values => {
          if (!values.title) throw new Error("Write what needs doing.");
          if (task) await owner.api.updateOwnerTask(task.id, values); else await owner.api.createOwnerTask(values);
          await reload(); owner.toast("Task saved.");
        });
      }
      document.getElementById("invite-member").onclick = () => formDialog("Invite a helper", '<label class="owner-field">Name<input name="guest_name" maxlength="160" required></label><label class="owner-field">What will they do?<input name="committee_title" maxlength="100" placeholder="Food, music, transport…"></label><label class="owner-field wide">Email (optional)<input name="guest_email" type="email" maxlength="254"></label><p class="owner-hint wide">You will get a private link to send them. WeddingHub does not email it for you.</p>', "Create invitation", async values => {
        if (!values.guest_name) throw new Error("Enter their name.");
        const created = await owner.api.createOwnerInvitation({ ...values, committee_title: values.committee_title || "Committee member", type: "committee", max_party_size: 1 });
        inviteTokens.set(created.invitation.id, created.token);
        await reload(); await copyCommitteeInvite(created.invitation.id);
      });
      document.getElementById("add-task").onclick = () => taskForm();
      box.addEventListener("submit", async event => {
        if (event.target.id !== "chat-form") return;
        event.preventDefault();
        const input = event.target.elements.message, button = event.target.querySelector("button"), message = input.value.trim();
        if (!message) return;
        button.disabled = true;
        try {
          await owner.api.sendCommitteeMessage(data.id, message, owner.api.sessionToken());
          input.value = "";
          data.committee_chat = await owner.api.committeeChat(data.id, "", owner.api.sessionToken()) || [];
          drawChat(data.committee_chat);
        } catch (error) { owner.toast(error.message || "Your message was not sent.", "error"); }
        finally { button.disabled = false; input.focus(); }
      });
      box.addEventListener("click", async event => {
        const pick = name => event.target.closest(`[data-${name}]`)?.getAttribute(`data-${name}`);
        const copy = pick("copy-committee-invite"), member = pick("remove-member"), invite = pick("remove-invite"), toggle = pick("toggle-task"), edit = pick("edit-task"), remove = pick("remove-task");
        try {
          if (copy) await copyCommitteeInvite(copy);
          else if (edit) taskForm(tasks().find(task => task.id === edit));
          else if (member && confirm("Remove this helper? Their link stops working.")) { await owner.api.deleteOwnerCommitteeMember(member); await reload(); }
          else if (invite && confirm("Remove this invitation? The link stops working.")) { await owner.api.deleteOwnerInvitation(invite); await reload(); }
          else if (toggle) {
            const { title, details = "", assigned_to = "", due_on = "", status } = tasks().find(task => task.id === toggle);
            await owner.api.updateOwnerTask(toggle, { title, details, assigned_to, due_on, status: status === "done" ? "todo" : "done" }); await reload();
          } else if (remove && confirm("Delete this task?")) { await owner.api.deleteOwnerTask(remove); await reload(); }
        } catch (error) { owner.toast(error.message || "That did not work. Try again.", "error"); }
      });
      draw();
      // New messages from helpers appear while the page is open, without disturbing a half-written one.
      clearInterval(chatTimer);
      chatTimer = setInterval(async () => {
        if (document.hidden) return;
        try {
          const latest = await owner.api.committeeChat(data.id, "", owner.api.sessionToken()) || [];
          if (latest.length !== (data.committee_chat || []).length) { data.committee_chat = latest; drawChat(latest); }
        } catch (_) { /* The next check tries again. */ }
      }, 20000);
    } catch (e) { failed(e); }
  }

  if (page === "messages") owner.openPage(messages);
  if (page === "committee") owner.openPage(committee);
  if (page === "story") owner.openPage(() => content("story"));
  if (page === "announcements") owner.openPage(() => content("announcements"));
})();
