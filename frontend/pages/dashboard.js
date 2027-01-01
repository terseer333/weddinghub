(() => {
  const API = window.WeddingHubAPI;
  const WH = window.WeddingHub;
  const owner = window.WeddingHubOwner;
  const SAMPLE_DATA = {
    couple: { names: "Your wedding", at: null }, unreadMessages: 0,
    guests: { total: 0, households: 0, attending: 0, pending: 0, declined: 0, recentResponses: 0 },
    views: { total: 0, thisWeek: 0 }, setup: { percent: 0, done: [], remaining: 5 },
    committee: { count: 0, tasksDone: 0, tasksTotal: 0, tasksDueToday: 0, members: [], nextTask: null },
    activity: [], events: [], announcements: [], shareUrl: "", storyImage: ""
  };
  // The same steps, by name, that the server counts as done.
  const SETUP_STEPS = [["Couple names", "/wedding-info"], ["Wedding date", "/wedding-info"], ["Venue", "/wedding-info"], ["Invitation design", "/card-studio"], ["Wedding story", "/story"]];
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const token = (() => { try { return localStorage.getItem("weddinghub_session_token") || ""; } catch (_) { return ""; } })();
  const first = value => String(value || "there").trim().split(/\s+/)[0];
  const initials = value => String(value || "WH").trim().split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase();
  const shortDate = value => {
    if (!value) return "Date to be set";
    const date = new Date(`${value}T12:00:00`);
    return Number.isNaN(date.valueOf()) ? "Date to be set" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  };

  function render(data) {
    const names = data.couple?.names || "Your wedding";
    const zone = WH.venueZone(data.couple);
    const weddingDay = WH.venueTime(data.couple?.at, zone).day;
    const user = data.user?.name || "My account";
    $("couple-names").textContent = names;
    $("couple-date").textContent = shortDate(weddingDay);
    $("couple-monogram").textContent = initials(names.replace("&", " "));
    $("user-name").textContent = user;
    $("user-first-name").textContent = first(user);
    $("user-initials").textContent = initials(user);
    $("today-date").textContent = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
    $("welcome-sub").textContent = `Here’s what’s happening with ${names}’s wedding.`;

    const guests = data.guests || SAMPLE_DATA.guests;
    $("stat-guests").textContent = guests.total || 0;
    $("stat-guests-note").textContent = `${guests.households || 0} ${guests.households === 1 ? "household" : "households"}`;
    $("stat-attending").textContent = guests.attending || 0;
    $("stat-attending-note").textContent = `${guests.recentResponses || 0} recent ${guests.recentResponses === 1 ? "response" : "responses"}`;
    $("stat-pending").textContent = guests.pending || 0;
    $("stat-pending-note").textContent = guests.total ? "Not answered yet" : "";
    $("stat-messages").textContent = data.unreadMessages || 0;
    $("stat-messages-note").textContent = data.unreadMessages ? "Waiting to be read" : "All read";
    $("stat-committee").textContent = data.committee?.count || 0;
    $("stat-committee-note").textContent = `${data.committee?.tasksDueToday || 0} ${data.committee?.tasksDueToday === 1 ? "task" : "tasks"} due today`;

    const date = weddingDay ? new Date(`${weddingDay}T00:00:00`) : null;
    const days = date && !Number.isNaN(date.valueOf()) ? Math.max(0, Math.ceil((date - new Date()) / 86400000)) : 0;
    $("stat-days").textContent = days;
    $("days-word").textContent = days === 1 ? "day" : "days";
    $("stat-days-note").textContent = date ? (days ? `${API.isPlanner() ? "The wedding is" : "Your day is"} ${shortDate(weddingDay)}` : "Your celebration is here") : "Set your wedding date";

    const setup = data.setup || SAMPLE_DATA.setup;
    $("setup-percent").textContent = `${setup.percent || 0}%`;
    $("setup-ring").style.setProperty("--pct", setup.percent || 0);
    $("setup-title").textContent = !setup.remaining ? "Your wedding space is ready" : setup.percent >= 60 ? "You’re almost ready to share" : "Let’s set up your wedding";
    $("setup-text").textContent = setup.remaining ? `${setup.remaining} setup ${setup.remaining === 1 ? "step" : "steps"} left to complete.` : "Your wedding details are ready to share with guests.";
    $("setup-track").firstElementChild.style.width = `${setup.percent || 0}%`;
    const done = setup.done || [];
    const nextStep = SETUP_STEPS.find(([name]) => !done.includes(name));
    $("setup-steps").innerHTML = SETUP_STEPS.map(([name, href]) => done.includes(name)
      ? `<span><svg class="icon" width="14" height="14" viewBox="0 0 24 24"><use href="#i-check"/></svg>${esc(name)}</span>`
      : `<a class="remaining" href="${href}"><svg class="icon" width="14" height="14" viewBox="0 0 24 24"><use href="#i-plus"/></svg>Add ${esc(name.toLowerCase())}</a>`).join("");
    $("setup-continue").hidden = !nextStep;
    if (nextStep) $("setup-continue").href = nextStep[1];

    const total = guests.total || 0;
    const attending = guests.attending || 0;
    const pending = guests.pending || 0;
    const declined = guests.declined || 0;
    const percentages = total ? [attending, pending, declined].map(value => value / total * 100) : [0, 0, 0];
    $("donut").style.setProperty("--att", percentages[0]);
    $("donut").style.setProperty("--pen", percentages[1]);
    $("donut").style.setProperty("--dec", percentages[2]);
    $("donut").classList.toggle("empty", total === 0);
    $("donut-total").textContent = total;
    [["lg-att", attending, percentages[0]], ["lg-pen", pending, percentages[1]], ["lg-dec", declined, percentages[2]]].forEach(([id, count, pct]) => {
      $(`${id}-n`).textContent = `${count} ${count === 1 ? "guest" : "guests"}`;
      $(`${id}-p`).textContent = `${Math.round(pct)}%`;
    });
    $("recent-responses").textContent = `${guests.recentResponses || 0} ${guests.recentResponses === 1 ? "response" : "responses"}`;
    $("empty-guests").hidden = total > 0;

    $("activity-list").innerHTML = (data.activity || []).length ? data.activity.map(item => `<article class="activity-row"><span class="avatar ${esc(item.color)}">${esc(item.initials)}</span><p><strong>${esc(item.name)}</strong><span>${esc(item.text)}</span></p><time>${esc(item.time)}</time></article>`).join("") : '<p class="empty-inline">Guest responses and messages will appear here.</p>';
    $("events-list").innerHTML = (data.events || []).length ? data.events.map(item => { const at = new Date(item.startsAt); return `<article class="event"><span class="event-date"><strong>${at.toLocaleString("en", { day: "numeric", timeZone: zone })}</strong><span>${esc(at.toLocaleString("en", { month: "short", timeZone: zone }).toUpperCase())}</span></span><div><strong>${esc(item.title)}</strong><p>${esc([at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: zone }), item.place].filter(Boolean).join(" · "))}</p></div></article>`; }).join("") : '<p class="empty-inline">Add a published event to build your schedule.</p>';
    const committee = data.committee || SAMPLE_DATA.committee;
    $("member-stack").innerHTML = (committee.members || []).slice(0, 5).map(member => `<span class="avatar ${esc(member.color)}">${esc(member.initials)}</span>`).join("");
    const memberCount = committee.count || 0;
    $("committee-count").textContent = `${memberCount} ${memberCount === 1 ? "person" : "people"}`;
    document.querySelector(".committee-copy").lastChild.textContent = ` ${memberCount === 1 ? "is" : "are"} helping make the day special.`;
    $("tasks-text").textContent = `${committee.tasksDone || 0} of ${committee.tasksTotal || 0}`;
    $("tasks-track").firstElementChild.style.width = committee.tasksTotal ? `${committee.tasksDone / committee.tasksTotal * 100}%` : "0%";
    if (committee.nextTask) {
      $("next-task").hidden = false;
      $("next-task-title").textContent = committee.nextTask.title || "";
      $("next-task-meta").textContent = committee.nextTask.meta ? `Due ${shortDate(committee.nextTask.meta)}` : "Next task";
    } else $("next-task").hidden = true;
    $("announcement-list").innerHTML = (data.announcements || []).length ? data.announcements.map(item => `<article class="announcement"><span class="announcement-icon"><svg class="icon" width="16" height="16" viewBox="0 0 24 24"><use href="#i-megaphone"/></svg></span><p><strong>${esc(item.title)}</strong><span>${esc(item.meta)}</span></p><time>${esc(item.time)}</time></article>`).join("") : '<p class="empty-inline">Published announcements will appear here.</p>';
  }

  // The couple sees the photos they have published, or a story picture when there are none.
  const photoKey = wedding => JSON.stringify([wedding.photos, wedding.story_sections]);
  function renderPhotos(wedding) {
    const published = WH.published(wedding.photos).map(photo => ({ ...photo, caption: photo.caption || photo.alt_text }));
    const storyImage = (wedding.story_sections || []).find(story => story.photo_url)?.photo_url;
    const photos = published.length ? published : storyImage ? [{ url: storyImage, caption: "Our story" }] : [];
    window.WeddingHubPhotos.mount($("story-photos"), photos, {
      onEmpty: () => { $("story-photos").innerHTML = '<a class="story-empty" href="/story"><svg class="icon" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-plus"/></svg><strong>Add your first photo</strong><span>Your published photos will play here as a slideshow.</span></a>'; }
    });
  }

  function wireNavigation() {
    const search = $("search-input");
    search.addEventListener("keydown", event => { if (event.key === "Escape") search.blur(); });
  }

  async function load() {
    wireNavigation();
    if (!token) { location.replace("/login"); return; }
    try {
      if (!API || !WH || !owner) throw new Error("WeddingHub could not load its API client.");
      // What the previous page loaded is shown at once, then replaced by the latest.
      const keptWedding = API.keptWorkspace(), keptSummary = API.kept("summary");
      if (keptWedding && keptSummary) { render(keptSummary); renderPhotos(keptWedding); }
      const wedding = await owner.loadWorkspace(); // also sets up a wedding when the account has none
      render(await owner.loadSummary());
      if (!keptWedding || !keptSummary || photoKey(wedding) !== photoKey(keptWedding)) renderPhotos(wedding);
      if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "start" });
    } catch (error) {
      if (error.status === 401) { location.replace("/login"); return; }
      console.error(error);
      // Zeros would look like real numbers, so say plainly that nothing was loaded.
      $("dashboard-error").hidden = false;
      $("dashboard-error").textContent = "Your dashboard could not be loaded, so the numbers below are not up to date. Refresh the page to try again.";
    }
  }
  load();
})();
