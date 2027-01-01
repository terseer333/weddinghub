const WH = WeddingHub;
const API = WeddingHubAPI;
const Photos = WeddingHubPhotos;
let data = WH.getData();
let guest = WH.guestByToken(data);
let wedding = data.wedding;
const token = WH.query("token");
// The reply the server holds for this guest, and how many people it may cover.
let reply = null;
let maxPartySize = 1;

// Resolve this guest from the API by their invitation token. An accepted guest can
// open their private space directly; an unaccepted link stays behind the gate. Any
// API failure propagates so the page can show a blocking error instead of falling
// back to local data.
async function resolveGuestFromAPI() {
  if (!token) return;
  const invitationView = await API.invitation(token);
  const invitation = invitationView?.invitation;
  maxPartySize = Math.max(1, invitation?.max_party_size || 1);
  if (!invitation || invitation.type === "committee") return;
  data = API.mergeAPI(data, invitationView);
  wedding = data.wedding;
  guest = WH.guestByToken(data) || guest;
  if (!guest) {
    guest = {
      id: invitation.id, name: invitation.guest_name, type: "guest",
      email: invitation.guest_email || "", category: "Guest",
      invitationStatus: invitation.status, token,
      rsvp: invitation.status === "accepted" ? "attending" : invitation.status === "declined" ? "declined" : "pending",
      partySize: invitation.max_party_size > 0 ? invitation.max_party_size : 1
    };
    data.guests.push(guest);
  } else if (invitation.status !== "pending") {
    guest.invitationStatus = invitation.status;
    if (invitation.status === "accepted") guest.rsvp = "attending";
    if (invitation.status === "declined") guest.rsvp = "declined";
  }
  WH.saveData(data);
  if (guest.rsvp === "attending") {
    const view = await API.dashboard(token);
    data = API.mergeAPI(data, view);
    wedding = data.wedding;
    if (view.rsvp) { reply = view.rsvp; if (reply.party_size) guest.partySize = reply.party_size; }
    WH.saveData(data);
  }
}

async function initializeGuestDashboard() {
  try {
    await resolveGuestFromAPI();
  } catch (error) {
    if (error.status === 404 || error.status === 410) API.showFatalError("This invitation link is invalid or has expired.", "This link doesn\u2019t work", "Ask the couple to send you a new one.");
    else API.showFatalError(error.message);
    return;
  }
  if (!guest || guest.rsvp !== "attending") return showAccessGate();
  document.getElementById("accessGate").style.display = "none";
  renderGuestDashboard();
}

function showAccessGate() {
  document.getElementById("guestExperience").style.display = "none";
  document.getElementById("accessGate").innerHTML = `<div><span class="brand-mark">W</span><p class="eyebrow">Private wedding experience</p>
    <h1>${guest ? "Accept your invitation to enter." : "This guest link is invalid."}</h1>
    <p>Only invited guests who are attending can access this private space.</p>
    <a class="button primary" href="${guest ? `/event?token=${guest.token}` : "/"}">${guest ? "Return to invitation" : "Return home"}</a></div>`;
}

// coupleMark draws the couple's initials around the styled ampersand used by the logo.
function coupleMark(bride, groom) {
  const initial = name => WH.escape(WH.initials(name)[0] || "•");
  return `${initial(bride)} <i>&</i> ${initial(groom)}`;
}

// showPhoto puts one whole photo in host at its own shape. --ratio lets the stylesheet size it
// without ever cropping. A photo that cannot be loaded is left out and onMissing is called.
function showPhoto(host, url, alt, onMissing) {
  host.querySelector(":scope > .whole-photo")?.remove();
  if (!url) return onMissing();
  const image = new Image();
  image.className = "whole-photo";
  image.alt = alt;
  image.onload = () => { if (image.naturalHeight) host.style.setProperty("--ratio", image.naturalWidth / image.naturalHeight); };
  image.onerror = () => { image.remove(); onMissing(); };
  image.src = url;
  host.prepend(image);
}

// renderPerson shows one of the couple with their portrait. Without one, their initial stands in.
function renderPerson(id, name, photo) {
  const host = document.getElementById(id);
  host.querySelector("strong").textContent = name;
  host.classList.remove("no-photo");
  host.querySelector(".couple-initial")?.remove();
  showPhoto(host, photo?.url, name, () => {
    const initial = document.createElement("span");
    initial.className = "couple-initial";
    initial.setAttribute("aria-hidden", "true");
    initial.textContent = WH.initials(name)[0] || "";
    host.classList.add("no-photo");
    host.prepend(initial);
  });
}

// showLine fills one row of the details list and hides the row when there is nothing to say.
function showLine(id, text) {
  const value = document.getElementById(id);
  value.textContent = text;
  value.parentElement.hidden = !text;
}

// revealOnScroll fades sections in as they reach the viewport. Only sections that start
// below the fold are hidden, so this can never blank content that is already on screen.
function revealOnScroll() {
  if (!("IntersectionObserver" in window)) return;
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.setAttribute("data-reveal", "in");
      observer.unobserve(entry.target);
    });
  }, { rootMargin: "0px 0px -10% 0px" });
  document.querySelectorAll("main > section").forEach(section => {
    if (!section.hidden && section.getBoundingClientRect().top <= window.innerHeight * 0.92) return;
    section.setAttribute("data-reveal", "");
    observer.observe(section);
  });
}

function renderGuestDashboard() {
  const galleryPhotos = WH.published(data.photos).filter(photo => !/^(bride|groom) portrait$/i.test(photo.caption || ''));
  // Prefer the couple's chosen hero image, with their current published uploads as a
  // live fallback when no hero image is set.
  const heroImage = wedding.heroImage || galleryPhotos[0]?.url || "";
  const visibility = { story: WH.published(data.stories).length > 0, gallery: galleryPhotos.length > 0, events: WH.published(data.events).length > 0, announcements: WH.publicAnnouncements(data.announcements).length > 0 };
  Object.entries(visibility).forEach(([id, visible]) => { const section=document.getElementById(id); if(section)section.hidden=!visible; const link=document.querySelector(`.guest-links a[href="#${id}"]`); if(link)link.hidden=!visible; });
  const heroPhoto = document.getElementById("heroPhoto");
  const showHero = visible => { heroPhoto.hidden = !visible; document.getElementById("home").classList.toggle("has-photo", visible); };
  showHero(Boolean(heroImage));
  showPhoto(heroPhoto, heroImage, `${wedding.brideName} and ${wedding.groomName}`, () => showHero(false));
  const zone = WH.venueZone(wedding);
  const date = WH.formatDate(wedding.date, undefined, zone);
  const joined = (...parts) => parts.filter(Boolean).join(", ");
  document.getElementById("welcomeName").textContent = `Welcome, ${guest.name.split(" ")[0]}`;
  document.getElementById("heroBride").textContent = wedding.brideName;
  document.getElementById("heroGroom").textContent = wedding.groomName;
  // The longest word sets the largest size at which the names still fit without breaking a word.
  const longest = Math.max(...`${wedding.brideName} ${wedding.groomName}`.split(/[\s-]+/).map(word => word.length), 1);
  document.querySelector(".hero-copy").style.setProperty("--longest", longest);
  document.getElementById("guestDate").textContent = [date, joined(wedding.city, wedding.state)].filter(Boolean).join(" · ");
  document.getElementById("weddingMessage").textContent = wedding.message;
  document.getElementById("signature").textContent = `${wedding.brideName} & ${wedding.groomName}`;
  showLine("fullDate", date);
  showLine("fullLocation", joined(wedding.venue, wedding.city));
  showLine("dressCode", wedding.dressCode);
  showReply();
  document.getElementById("footerDate").textContent = [date, wedding.city].filter(Boolean).join(" · ");
  document.getElementById("myInvitation").href = `/event?token=${guest.token}`;
  if (visibility.events) Object.assign(document.getElementById("exploreLink"), { href: "#events", textContent: "See the events" });
  document.getElementById("guestLogo").innerHTML = coupleMark(wedding.brideName, wedding.groomName);
  document.getElementById("footerLogo").innerHTML = coupleMark(wedding.brideName, wedding.groomName);
  const portrait = role => WH.published(data.photos).find(photo => (photo.caption || "").toLowerCase() === `${role} portrait`);
  renderPerson("bridePerson", wedding.brideName, portrait("bride"));
  renderPerson("groomPerson", wedding.groomName, portrait("groom"));
  const verse = document.getElementById("coupleVerse");
  verse.textContent = wedding.verse || "";
  verse.hidden = !wedding.verse;

  WH.countdown(wedding.date, value => {
    document.getElementById("countdown").hidden = false;
    if (value.passed) {
      const today = WH.venueTime(wedding.date, zone).day === WH.venueTime(new Date(), zone).day;
      document.getElementById("countdownTitle").textContent = today ? "Today is the day" : "Our wedding day";
      document.getElementById("weddingCountdown").innerHTML = `<p class="countdown-date">${WH.escape(date)}</p>`;
      return;
    }
    document.getElementById("weddingCountdown").innerHTML =
      [["Days", value.days], ["Hours", value.hours], ["Minutes", value.minutes], ["Seconds", value.seconds]]
        .map(([label, number]) => `<div><b>${String(number).padStart(2, "0")}</b><span>${label}</span></div>`).join("");
  });

  document.getElementById("storyTimeline").innerHTML = WH.published(data.stories).sort((a,b) => a.order - b.order).map(story => `
    <article>${story.image ? `<img src="${WH.escape(story.image)}" alt="">` : ""}<h3>${WH.escape(story.title)}</h3><p>${WH.escape(story.content)}</p></article>`).join("");
  Photos.mount(document.getElementById("galleryStage"), galleryPhotos);
  document.getElementById("guestEventList").innerHTML = WH.published(data.events).map(event => {
    const day = new Date(`${event.date}T12:00`);
    const place = joined(event.venue, event.address);
    return `<article><div class="event-day"><strong>${day.getDate()}</strong><span>${day.toLocaleString("en", { month: "short" })}</span></div>
      <div class="event-info"><h3>${WH.escape(event.name)}</h3><p>${WH.escape([event.time, place].filter(Boolean).join(" · "))}</p></div>
      ${place ? `<a class="guest-button outline" href="https://maps.google.com/?q=${encodeURIComponent(place)}" target="_blank" rel="noopener">Open map</a>` : ""}</article>`;
  }).join("");
  WH.showVenueTimeNote(document.getElementById("guestEventList"), wedding, data.events);
  document.getElementById("guestAnnouncements").innerHTML = WH.publicAnnouncements(data.announcements).map(item => `
    <article><h3>${WH.escape(item.title)}</h3><p>${WH.escape(item.message)}</p><small>${WH.formatDate(item.date)}</small></article>`).join("");

  revealOnScroll();
}

const guestLinks = document.getElementById("guestLinks"), guestMenu = document.getElementById("guestMenu");
function openMenu(open) { guestLinks.classList.toggle("open", open); guestMenu.setAttribute("aria-expanded", String(open)); }
guestMenu.onclick = () => openMenu(!guestLinks.classList.contains("open"));
guestLinks.onclick = event => { if (event.target.closest("a")) openMenu(false); };
function showReply() {
  const status = reply?.status || "attending";
  const label = { attending: `Attending · Party of ${guest.partySize}`, not_attending: "Not attending", maybe: "Not sure yet" }[status];
  document.getElementById("rsvpSummary").textContent = label;
  document.getElementById("rsvpPill").textContent = { attending: "Attending", not_attending: "Not attending", maybe: "Not sure yet" }[status];
}

// Guests change their own reply here, without opening the invitation again.
function openReply() {
  const status = ["not_attending", "maybe"].includes(reply?.status) ? reply.status : "attending";
  const size = Math.min(guest.partySize || 1, maxPartySize);
  const dialog = document.createElement("dialog");
  dialog.className = "reply-dialog";
  dialog.setAttribute("aria-labelledby", "replyTitle");
  dialog.innerHTML = `<form><h2 id="replyTitle">Update your RSVP</h2>
    <fieldset><legend>Will you be there?</legend>
    <label><input type="radio" name="status" value="attending" ${status === "attending" ? "checked" : ""}> Yes, I’m coming</label>
    <label><input type="radio" name="status" value="not_attending" ${status === "not_attending" ? "checked" : ""}> Sorry, I can’t come</label>
    <label><input type="radio" name="status" value="maybe" ${status === "maybe" ? "checked" : ""}> Not sure yet</label></fieldset>
    <div data-coming><label>How many people are coming, including you?<select name="size">${Array.from({ length: maxPartySize }, (_, index) => `<option ${index + 1 === size ? "selected" : ""}>${index + 1}</option>`).join("")}</select></label>
    <label>Food needs or allergies (optional)<input name="diet" maxlength="300"></label></div>
    <p role="alert" hidden></p><div class="reply-actions"><button type="submit">Save my reply</button><button type="button" data-close>Cancel</button></div></form>`;
  document.body.append(dialog);
  const form = dialog.querySelector("form");
  const problem = form.querySelector("[role=alert]");
  form.elements.diet.value = reply?.dietary_notes || "";
  const coming = () => form.elements.status.value !== "not_attending";
  const showFields = () => { form.querySelector("[data-coming]").hidden = !coming(); };
  form.addEventListener("change", showFields);
  showFields();
  dialog.querySelector("[data-close]").onclick = () => dialog.close();
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector("[type=submit]");
    button.disabled = true; problem.hidden = true;
    try {
      reply = await API.updateRSVP(token, form.elements.status.value, coming() ? Number(form.elements.size.value) : 0, coming() ? form.elements.diet.value.trim() : "");
      if (reply.party_size) guest.partySize = reply.party_size;
      showReply(); dialog.close(); WH.toast("Your reply is saved. The couple can see it now.");
    } catch (error) {
      console.warn("RSVP update failed:", error);
      problem.textContent = "We couldn’t save your reply. Check your connection and try again.";
      problem.hidden = false; button.disabled = false;
    }
  };
  dialog.showModal();
}
document.getElementById("changeRSVP").onclick = openReply;
document.getElementById("rsvpPill").onclick = openReply;
document.getElementById("wishForm").onsubmit = async event => {
  event.preventDefault();
  const message = document.getElementById("wishMessage").value.trim();
  if (!message) return;
  try { await API.sendMessage(token, message); }
  catch (error) {
    console.warn("Message send failed:", error);
    WH.toast("We couldn't send your message. Please try again.");
    return;
  }
  data.messages.unshift({ id: `msg_${Date.now()}`, guestId: guest.id, name: guest.name, message, status: "pending", date: new Date().toISOString().slice(0, 10) });
  WH.saveData(data);
  event.target.reset();
  WH.toast("Your wish was sent to the couple");
};
initializeGuestDashboard();
