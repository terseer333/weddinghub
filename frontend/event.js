const WH = WeddingHub;
const API = WeddingHubAPI;
let data = WH.getData();
let guest = WH.guestByToken(data) || null;
let member = WH.committeeMemberByToken(data) || null;
let wedding = data.wedding;
const token = WH.query("token");
const adminPreview = WH.query("preview") === "admin";
if (adminPreview && !guest) guest = { id: "preview", name: "Guest preview", token: "", rsvp: "pending", invitationStatus: "pending", partySize: 1, type: "guest" };
const modal = document.getElementById("rsvpModal");
const content = document.getElementById("rsvpContent");

// The role this link was issued for: committee members live in data.committeeMembers,
// guests live in data.guests. Online invitations carry a validated type from the API.
function inviteeType() {
  if (member) return "committee";
  return guest?.type === "committee" ? "committee" : "guest";
}
function invitee() { return member || guest; }

async function loadInvitation() {
  if (!token) return startInvitationFlow();
  try {
    const view = await API.invitation(token);
    data = API.mergeAPI(data, view);
    wedding = data.wedding;
    const invitationType = view.invitation?.type === "committee" ? "committee" : (view.invitation?.type || "guest");
    if (invitationType === "committee") {
      member = data.committeeMembers.find(item => item.token === token);
      if (!member) {
        member = {
          id: view.invitation.id, name: view.invitation.guest_name, title: view.invitation.committee_title || "",
          email: view.invitation.guest_email || "", invitationStatus: view.invitation.status, token, type: "committee",
          apiInvitationId: view.invitation.id
        };
        data.committeeMembers = data.committeeMembers || [];
        data.committeeMembers.push(member);
      } else {
        if (view.invitation.status !== "pending") member.invitationStatus = view.invitation.status;
      }
    } else {
      guest = data.guests.find(item => item.token === token);
      if (!guest) {
        guest = {
          id: view.invitation.id, name: view.invitation.guest_name, type: "guest",
          email: view.invitation.guest_email || "", category: "Guest",
          invitationStatus: view.invitation.status, token,
          rsvp: view.invitation.status === "accepted" ? "attending" : view.invitation.status === "declined" ? "declined" : "pending",
          partySize: view.invitation.max_party_size > 0 ? view.invitation.max_party_size : 1,
          maxPartySize: view.invitation.max_party_size > 0 ? view.invitation.max_party_size : 1
        };
        data.guests.push(guest);
      } else {
        guest.maxPartySize = view.invitation.max_party_size > 0 ? view.invitation.max_party_size : 1;
        if (view.invitation.status !== "pending") {
          guest.invitationStatus = view.invitation.status;
          guest.rsvp = view.invitation.status === "accepted" ? "attending" : view.invitation.status === "declined" ? "declined" : guest.rsvp;
        }
      }
    }
    // Someone who already replied may have changed the reply since, so show what the couple sees now.
    if (guest && !member && view.invitation.status === "accepted") {
      try {
        const saved = (await API.dashboard(token)).rsvp;
        if (saved?.party_size) guest.partySize = saved.party_size;
        if (saved && saved.status !== "attending") guest.rsvp = saved.status;
      } catch (error) { console.warn("Saved reply could not be loaded:", error); }
    }
    if ((guest || member)?.invitationStatus === "sent") {
      (guest || member).invitationStatus = "opened";
      (guest || member).openedAt = new Date().toISOString();
    }
    WH.saveData(data);
  } catch (error) {
    console.warn("Invitation lookup failed:", error);
    if (error.status === 404 || error.status === 410) API.showFatalError("This invitation link is invalid or has expired.", "This link doesn\u2019t work", "Ask the couple to send you a new one.");
    else API.showFatalError(error.message);
    return;
  }
  startInvitationFlow();
}

function startInvitationFlow() {
  // Committee invitation tokens already carry their assigned role; show the
  // designed invitation directly instead of covering it with a role form.
  if (adminPreview || inviteeType() === "committee") return renderInvitation();
  const inviteePerson = invitee();
  if (!inviteePerson || !token) return renderInvitation();
  if (guest?.invitationStatus === "accepted" || guest?.rsvp === "attending") return renderInvitation();
  if (WeddingRoleSelector.selectedRole() === "guest") return renderInvitation();
  WeddingRoleSelector.show({ invitationType: "guest", invitedName: inviteePerson.name, onSelected: renderInvitation });
}

function renderInvitation() {
  const greeting = document.getElementById("personalGreeting");
  const actions = document.getElementById("inviteActions");
  const note = document.getElementById("acceptedNote");
  const guestPanel = document.getElementById("guestPanel");

  // The guest link presents the designed invitation card and RSVP actions.
  // Wedding details, schedule and countdown live in the guest space after RSVP.
  if (adminPreview) {
    document.body.classList.add("invite-preview-mode");
    if (guestPanel) guestPanel.hidden = true;
  } else if (!guest && !member) {
    if (greeting) greeting.textContent = "This invitation link is invalid or has expired.";
    if (actions) actions.innerHTML = '<a class="button primary" href="/">Return to WeddingHub</a>';
    if (note) note.textContent = "";
  } else if (member) {
    if (greeting) greeting.textContent = `Dear ${member.name.split(" ")[0]}, you're invited to help plan and organize this wedding.`;
    updateResponseState();
  } else {
    if (greeting) greeting.textContent = `Dear ${guest.name.split(" ")[0]}, this celebration would not be complete without you.`;
    updateResponseState();
  }

  const cardMount = document.getElementById("invitationCardMount");
  if (cardMount && window.WeddingInvitation) {
    cardMount.innerHTML = WeddingInvitation.card(data);
  }
  const downloadBtn = document.getElementById("downloadCardBtn");
  if (downloadBtn && window.WeddingInvitation) {
    downloadBtn.onclick = async () => {
      try {
        downloadBtn.disabled = true;
        downloadBtn.textContent = "Generating card...";
        const blob = await WeddingInvitation.imageBlob(data);
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `${wedding.slug || "wedding"}-invitation-card.png`;
        link.click();
        URL.revokeObjectURL(link.href);
        WH.toast("Invitation card downloaded successfully!");
      } catch (err) {
        console.error(err);
        WH.toast("Could not download invitation card.");
      } finally {
        downloadBtn.disabled = false;
        downloadBtn.textContent = "↓ Download Invitation Card";
      }
    };
  }
}

function updateResponseState() {
  if (!member && !guest) return;
  const note = document.getElementById("acceptedNote");
  const actions = document.getElementById("inviteActions");
  if (member) {
    if (member.invitationStatus === "accepted") {
      if (actions) actions.innerHTML = `<a class="button ivory" href="/committee-dashboard?token=${member.token}">Open committee workspace</a>`;
      if (note) note.textContent = "You've joined the wedding committee — your planning workspace is unlocked.";
    } else if (member.invitationStatus === "declined") {
      if (note) note.textContent = "Thank you for letting the couple know.";
    }
    return;
  }
  if (guest.rsvp === "attending") {
    if (actions) actions.innerHTML = `<a class="button ivory" href="/guest-dashboard?token=${guest.token}">Open your guest dashboard</a>`;
    if (note) note.textContent = `Your RSVP is confirmed for ${guest.partySize} ${guest.partySize === 1 ? "guest" : "guests"}.`;
  } else if (guest.invitationStatus === "accepted") {
    if (actions) actions.innerHTML = `<a class="button ivory" href="/guest-dashboard?token=${guest.token}">Open your guest dashboard</a>`;
    if (note) note.textContent = guest.rsvp === "maybe" ? "You told the couple you are not sure yet. You can update your reply in your guest dashboard." : "You told the couple you can’t come. You can change your reply in your guest dashboard.";
  } else if (guest.rsvp === "declined") {
    if (note) note.textContent = "Thank you for letting the couple know. You can change your response anytime.";
  }
}

function openRSVP(mode) {
  if (!guest && !member) return;
  const role = WeddingRoleSelector.selectedRole() || inviteeType();
  const name = (member || guest).name;
  const messageField = `<label>Message for the couple<textarea name="message" rows="3" placeholder="Share a wish or note..."></textarea></label>`;
  if (role === "committee") {
    content.innerHTML = `<p class="eyebrow">Join the planning team</p><h2>${mode === "attending" ? "Welcome to the committee!" : "We'll miss your help"}</h2>
      <p>Your response confirms you are joining this wedding as a committee member.</p><form id="rsvpForm" class="modal-form">
      <label>Your name<input value="${WH.escape(name)}" disabled></label>
      ${mode === "attending" ? messageField : ""}
      <button class="button primary">Confirm response</button></form>`;
  } else {
    content.innerHTML = `<p class="eyebrow">Your response</p><h2>${mode === "attending" ? "Wonderful, we can't wait!" : "We'll miss you"}</h2>
      <p>This response stays connected to your private invitation.</p><form id="rsvpForm" class="modal-form">
      <label>Your name<input value="${WH.escape(name)}" disabled></label>
      ${mode === "attending" ? `<label>Number attending<select name="partySize">${Array.from({length:guest.maxPartySize||guest.partySize||1},(_,index)=>index+1).map(number => `<option value="${number}" ${guest.partySize === number ? "selected" : ""}>${number}</option>`).join("")}</select></label>` : ""}
      ${messageField}
      <button class="button primary">Confirm response</button></form>`;
  }
  modal.classList.add("open");
  document.getElementById("rsvpForm").onsubmit = event => submitResponse(event, mode, role);
}

async function submitResponse(event, mode, role = WeddingRoleSelector.selectedRole() || inviteeType()) {
  event.preventDefault();
  const form = new FormData(event.target);
  let partySize = mode === "attending" && role === "guest" ? Number(form.get("partySize") || 1) : 0;
  const message = String(form.get("message") || "").trim();
  let response;
  try {
    response = await API.respond(token, mode === "attending" ? "accept" : "decline", role);
  } catch (error) {
    console.warn("Invitation response failed:", error);
    WH.toast(error.status === 410 ? "This invitation has expired." : error.status === 404 ? "This invitation link is invalid." : error.status === 403 ? "This invitation is not for the selected role." : error.status === 409 ? "This invitation has already been responded to." : "We couldn't save your response. Check your connection and try again.");
    return;
  }
  // Acceptance is the primary state transition. Save optional RSVP details separately so a
  // transient second request cannot make a successful acceptance appear to have failed.
  const invitationStatus = response?.invitation?.status || (mode === "attending" ? "accepted" : "declined");
  if (role === "committee" && member) member.invitationStatus = invitationStatus;
  else if (guest) guest.invitationStatus = invitationStatus;
  if (mode === "attending" && role === "guest") {
    try {
      const savedRSVP = await API.updateRSVP(token, "attending", partySize);
      if (savedRSVP?.party_size) partySize = savedRSVP.party_size;
    } catch (error) {
      console.warn("RSVP details could not be saved after acceptance:", error);
      WH.toast("Invitation accepted. Your party size could not be saved; you can update it from your dashboard.");
    }
  }
  if (role === "guest" && message) {
    try { await API.sendMessage(token, message); }
    catch (error) { console.warn("Guest message could not be saved:", error); }
  }
  if (mode === "attending" && role === "committee" && message) {
    try { await API.sendCommitteeMessage(remoteWeddingID(), message, token); }
    catch (error) { console.warn("Committee message could not be saved:", error); }
  }
  if (role === "committee" && member) {
    member.invitationStatus = invitationStatus;
  } else if (guest) {
    guest.rsvp = mode;
    guest.invitationStatus = invitationStatus;
    guest.partySize = partySize;
  }
  if (message && guest) data.messages.unshift({ id: `msg_${Date.now()}`, guestId: guest.id, name: (member || guest).name, message, status: "pending", date: new Date().toISOString().slice(0, 10) });
  WH.saveData(data);
  modal.classList.remove("open");
  updateResponseState();
  WH.toast(mode === "attending" ? "Invitation accepted — your dashboard is unlocked" : "Your response has been saved");
  if (mode === "attending") {
    const target = role === "committee"
      ? `/committee-dashboard?token=${(member || { token }).token}`
      : `/guest-dashboard?token=${(guest || { token }).token}`;
    setTimeout(() => location.href = target, 600);
  }
}

function remoteWeddingID() {
  return data.wedding.id || localStorage.getItem("weddinghub_api_wedding_id") || "";
}

document.getElementById("acceptButton").addEventListener("click", () => { if (!adminPreview) openRSVP("attending"); });
document.getElementById("declineButton").addEventListener("click", () => { if (!adminPreview) openRSVP("declined"); });
document.getElementById("closeModal").addEventListener("click", () => modal.classList.remove("open"));
modal.addEventListener("click", event => { if (event.target === modal) modal.classList.remove("open"); });
loadInvitation();
