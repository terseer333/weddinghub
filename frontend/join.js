// The page behind a shared link. Guests see the invitation first and committee members a welcome;
// both then fill in a short form. What they get back is their own personal link.
(() => {
  "use strict";
  const WH = window.WeddingHub, API = window.WeddingHubAPI;
  const link = WH.query("link") || "";
  const main = document.getElementById("joinMain");
  const esc = WH.escape;
  // This browser remembers who replied here, so opening the link again shows their reply.
  const KEY = `weddinghub_joined_${link}`;
  const recall = () => { try { return localStorage.getItem(KEY) || ""; } catch (_) { return ""; } };
  const remember = token => { try { if (token) localStorage.setItem(KEY, token); else localStorage.removeItem(KEY); } catch (_) { /* private browsing */ } };
  let view = null, timer;

  const wedding = () => view?.wedding || {};
  const couple = () => [wedding().partner_one, wedding().partner_two].filter(Boolean).join(" & ") || "the couple";
  const isTeam = () => view?.type === "committee";

  function show(markup) {
    clearInterval(timer);
    main.innerHTML = markup;
    window.scrollTo(0, 0);
    const heading = main.querySelector("h1");
    if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
  }
  const panel = (title, text, actions = "") => `<section class="join-panel centred"><p class="join-couple">${esc(couple())}</p><h1>${title}</h1>${text}<div class="join-actions">${actions}</div></section>`;

  function welcome() {
    if (isTeam()) {
      show(panel(`You’re invited to join ${esc(couple())}’s wedding team`, `<p>Your role: <strong>${esc(view.committee_title)}</strong></p><p>You’ll see the plans and share the tasks. The couple approves each person before they get in.</p>`, '<button class="guest-button" id="respond" type="button">Join the team</button>'));
    } else {
      const w = wedding();
      const data = {
        wedding: { brideName: w.partner_one, groomName: w.partner_two, date: w.date, timeZone: w.time_zone, country: w.country, venue: w.venue, address: w.address, city: w.city, state: w.state, message: w.message, verse: w.verse, dressCode: w.dress_code, templateId: w.template_id, cardConfig: w.card_config },
        events: w.events || []
      };
      show(`<section><div class="join-card">${window.WeddingInvitation.card(data)}</div><div class="join-open"><button class="guest-button" id="respond" type="button">Respond to invitation</button></div></section>`);
    }
    document.getElementById("respond").onclick = form;
  }

  function form() {
    const choice = (name, value, text) => `<label><input type="radio" name="${name}" value="${value}" required> ${text}</label>`;
    const guest = `<fieldset><legend>Are you coming?</legend>${choice("reply", "attending", "Yes")}${choice("reply", "not_attending", "No")}${choice("reply", "maybe", "Maybe")}</fieldset>
      <div data-coming hidden><label>How many people are coming, including you?<select name="party_size">${Array.from({ length: view.max_party_size }, (_, i) => `<option>${i + 1}</option>`).join("")}</select></label></div>
      ${view.ask_side ? `<fieldset><legend>Whose guest are you?</legend>${choice("guest_side", "bride", "The bride’s")}${choice("guest_side", "groom", "The groom’s")}</fieldset>` : ""}`;
    show(`<section class="join-panel"><p class="join-couple">${esc(couple())}</p><h1>${isTeam() ? "Join the team" : "Your reply"}</h1>
      <form class="join-form"><label>Full name<input name="name" autocomplete="name" maxlength="160" required></label>
      <label>Phone number (WhatsApp)<input name="phone" type="tel" autocomplete="tel" inputmode="tel" maxlength="40" required></label>
      ${isTeam() ? "" : guest}
      <label>Email (optional)<input name="email" type="email" autocomplete="email" maxlength="254"></label>
      ${isTeam() ? "" : '<label>Message to the couple (optional)<textarea name="message" maxlength="2000"></textarea></label>'}
      <small>Only ${isTeam() ? "the couple, their planner and the wedding team" : "the couple and their planner"} can see your details. <a href="/privacy" target="_blank" rel="noopener"><u>Privacy</u></a></small>
      <p role="alert" hidden></p>
      <div class="join-actions"><button class="guest-button" type="submit">${isTeam() ? "Send my details" : "Send my reply"}</button><button class="join-again" type="button" data-back>Back</button></div></form></section>`);
    const node = main.querySelector("form"), problem = node.querySelector("[role=alert]"), send = node.querySelector("[type=submit]");
    node.querySelector("[data-back]").onclick = welcome;
    const coming = () => ["attending", "maybe"].includes(node.elements.reply?.value);
    node.addEventListener("change", () => { const size = node.querySelector("[data-coming]"); if (size) size.hidden = !coming() || view.max_party_size < 2; });
    node.onsubmit = async event => {
      event.preventDefault();
      send.disabled = true; problem.hidden = true;
      const value = name => String(node.elements[name]?.value || "").trim();
      const details = { name: value("name"), phone: value("phone"), email: value("email") };
      if (!isTeam()) Object.assign(details, { reply: value("reply"), party_size: coming() ? Number(value("party_size")) : 0, guest_side: value("guest_side"), message: value("message") });
      try {
        const result = await API.join(link, details);
        remember(result.token);
        answer(result, result.token);
      } catch (error) {
        console.warn("Reply failed:", error);
        problem.textContent = error.status === 410 ? "The couple has turned this link off. Please contact them." : error.status === 400 || error.status === 429 ? error.message : "Your reply was not sent. Check your connection and try again.";
        problem.hidden = false; send.disabled = false;
      }
    };
  }

  const again = () => view ? `<button class="join-again" type="button" data-again>${isTeam() ? "Send details for someone else" : "Reply for someone else"}</button>` : "";

  // answer shows where someone stands after sending the form, or when they open the link again.
  function answer(result, token) {
    const team = result.type === "committee";
    if (result.state === "waiting") {
      show(panel("Waiting for approval", `<p>Thank you. ${esc(couple() === "the couple" ? "The couple" : couple())} will check your details${team ? " before you join the team" : ""}.</p><p>You can close this page. Open the same link again on this phone to see if you’re in.</p>`, again()));
      timer = setInterval(async () => { if (!document.hidden) await check(token, false); }, 20000);
    } else {
      const page = team ? "/committee-dashboard" : result.reply === "not_attending" ? "/event" : "/guest-dashboard";
      const href = `${page}?token=${encodeURIComponent(token)}`;
      const title = team ? "You’re in the team" : result.reply === "not_attending" ? "Thank you for letting us know" : "Thank you for your reply";
      const text = team ? "<p>Your planning page is ready.</p>" : result.reply === "not_attending" ? "<p>You’ll be missed. If your plans change, you can change your reply.</p>" : "<p>The couple has your reply. See the wedding details, photos and schedule on your guest page.</p>";
      const label = team ? "Open my planning page" : result.reply === "not_attending" ? "Change my reply" : "See the wedding details";
      show(panel(title, text, `<a class="guest-button" href="${esc(href)}">${label}</a><button class="guest-button outline" type="button" data-copy>Copy my personal link</button>${again()}`));
      main.querySelector("[data-copy]").onclick = async () => {
        try { await navigator.clipboard.writeText(new URL(href, location.origin).href); WH.toast("Link copied. Keep it to open your page on any device."); }
        catch (_) { WH.toast("Your browser would not copy it. Open your page and bookmark it instead."); }
      };
    }
    // The next page would otherwise ask whether someone is a guest or a helper, which this link already said.
    if (!team) try { sessionStorage.setItem("weddinghub_selected_role", "guest"); } catch (_) { /* it asks instead */ }
    const other = main.querySelector("[data-again]");
    if (other) other.onclick = welcome;
  }

  // check asks where an earlier reply stands. It returns false when there is nothing to show.
  async function check(token, first) {
    let result;
    try { result = await API.joinStatus(token); }
    catch (error) {
      if (error.status !== 404) { if (first) throw error; return true; }
      remember("");
      show(panel("This request is closed", "<p>The couple did not approve it, or has removed it. Please contact them if you think this is a mistake.</p>", view ? '<button class="guest-button" type="button" data-again>Open the invitation</button>' : ""));
      const open = main.querySelector("[data-again]");
      if (open) open.onclick = welcome;
      return true;
    }
    if (first || result.state !== "waiting") answer(result, token);
    return true;
  }

  async function start() {
    const token = recall();
    try {
      try { view = await API.sharedInvitation(link); }
      catch (error) { if (!token || ![404, 410].includes(error.status)) throw error; }
      if (token) return await check(token, true);
      welcome();
    } catch (error) {
      if (error.status === 410) show(panel("This link is turned off", "<p>The couple is no longer taking replies here. Please contact them.</p>"));
      else if (error.status === 404) show(panel("This link doesn’t work", "<p>Please ask the couple to send you a new one.</p>"));
      else API.showFatalError("Your invitation could not be opened.");
    }
  }
  start();
})();
