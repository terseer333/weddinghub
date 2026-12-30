(() => {
    "use strict";

    const API = window.WeddingHubAPI;
    const profileKey = "weddinghub_local_profile";
    const googleKey = "weddinghub_google_request";

    // Credentials are verified by the API, so an unreachable backend is reported as an
    // error rather than silently letting the visitor through.
    function describeError(error) {
        const text = String((error && error.message) || "").trim();
        if (!text || error instanceof TypeError || /failed to fetch|network ?error|load failed/i.test(text)) {
            return "We can\u2019t reach WeddingHub right now. Check your internet connection and try again.";
        }
        if (/no api url|api url is not configured/i.test(text)) {
            return "WeddingHub can\u2019t be reached from this page. Open the main website and try again.";
        }
        return text;
    }

    function storeProfile(profile) {
        localStorage.setItem(profileKey, JSON.stringify(profile));
        localStorage.setItem("weddinghub_user", JSON.stringify(profile));
    }

    // Planners start from their list of client weddings; couples go straight to their own.
    const homePath = user => (user && user.account_type === "planner" ? "/weddings" : "/dashboard");

    function openWorkspace(user) {
        window.setTimeout(() => window.location.assign(homePath(user)), 450);
    }

    // The dashboard offers its guided tour to anyone who has never completed it, so a
    // first sign-in on this browser queues it up.
    function markTourPending() {
        try {
            if (localStorage.getItem("weddinghub_tour_done") !== "1") {
                localStorage.setItem("weddinghub_tour_pending", "1");
            }
        } catch (_) {}
    }

    function savedEmail() {
        try { return JSON.parse(localStorage.getItem(profileKey)).email || ""; } catch (_) { return ""; }
    }

    // Asks who the account is for. A planner adds client weddings later, so the couple's fields
    // are switched off and never block the form. Returns a function that reads the choice.
    function accountChoice(target) {
        const choices = Array.from(target.querySelectorAll('input[name="accountType"]'));
        const chosen = () => (choices.find(choice => choice.checked) || {}).value || "couple";
        function showFields() {
            target.querySelectorAll("[data-account]").forEach(group => {
                const shown = group.dataset.account === chosen();
                group.hidden = !shown;
                group.querySelectorAll("input").forEach(input => { input.disabled = !shown; });
            });
        }
        if (choices.length) {
            if (new URLSearchParams(window.location.search).get("for") === "planner") {
                choices.forEach(choice => { choice.checked = choice.value === "planner"; });
            }
            choices.forEach(choice => choice.addEventListener("change", showFields));
            showFields();
        }
        return chosen;
    }

    // Google sign-in: the random state and nonce tie Google's answer to this tab, and the verifier
    // proves to Google that the same browser started the sign-in (PKCE).
    const googleRedirect = () => `${window.location.origin}/google-callback`;
    const base64URL = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const randomText = () => base64URL(crypto.getRandomValues(new Uint8Array(32)));

    async function startGoogle(clientID, details) {
        const request = { ...details, state: randomText(), nonce: randomText(), verifier: randomText() };
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(request.verifier));
        sessionStorage.setItem(googleKey, JSON.stringify(request));
        window.location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
            client_id: clientID, redirect_uri: googleRedirect(), response_type: "code", scope: "openid email profile",
            state: request.state, nonce: request.nonce, prompt: "select_account",
            code_challenge: base64URL(new Uint8Array(digest)), code_challenge_method: "S256"
        })}`);
    }

    function takeGoogleRequest() {
        try {
            const request = JSON.parse(sessionStorage.getItem(googleKey));
            sessionStorage.removeItem(googleKey);
            return request;
        } catch (_) { return null; }
    }

    document.querySelectorAll('.auth-form input[type="password"]').forEach(input => {
        const wrap = document.createElement("div");
        const toggle = document.createElement("button");
        wrap.className = "password-wrap";
        toggle.type = "button";
        toggle.className = "password-toggle";
        toggle.textContent = "Show";
        toggle.setAttribute("aria-label", "Show password");
        input.replaceWith(wrap);
        wrap.append(input, toggle);
        toggle.addEventListener("click", () => {
            const show = input.type === "password";
            input.type = show ? "text" : "password";
            toggle.textContent = show ? "Hide" : "Show";
            toggle.setAttribute("aria-label", show ? "Hide password" : "Show password");
        });
    });

    window.WeddingHubAuth = { describeError, storeProfile, savedEmail, homePath, markTourPending, accountChoice, googleRedirect, startGoogle, takeGoogleRequest };

    // The rest runs the login and sign-up forms.
    const form = document.querySelector("[data-auth-form]");
    if (!form) return;
    const message = document.getElementById("form-message");
    const submitButton = form.querySelector('button[type="submit"]');
    const mode = form.dataset.authForm; // "login" or "signup"
    const weddingDate = form.elements.weddingDate;
    if (weddingDate) weddingDate.min = new Date().toISOString().slice(0, 10);
    const accountType = accountChoice(form);

    // Signing up starts a fresh wedding for this account.
    function initializeWedding(response) {
        storeProfile({
            fullName: response.user.display_name || form.elements.fullName.value.trim() || "Wedding Admin",
            email: response.user.email
        });
        if (!window.WeddingHub) return;
        const data = window.WeddingHub.resetData();
        const partnerOne = form.elements.partnerOne.value.trim();
        const partnerTwo = form.elements.partnerTwo.value.trim();
        data.wedding.brideName = partnerOne;
        data.wedding.groomName = partnerTwo;
        data.wedding.date = `${form.elements.weddingDate.value}T10:00:00`;
        data.wedding.slug = API.weddingSlug(partnerOne, partnerTwo);
        data.wedding.message = `${partnerOne} & ${partnerTwo} invite you to share in the joy of their wedding celebration.`;
        data.wedding.venue = "";
        data.wedding.address = "";
        data.wedding.city = "";
        data.wedding.state = "";
        data.wedding.verse = "";
        data.wedding.dressCode = "";
        data.wedding.heroImage = "";
        data.events = [];
        data.photos = [];
        data.stories = [];
        data.announcements = [];
        data.guests = [];
        data.messages = [];
        window.WeddingHub.saveData(data);
        localStorage.removeItem("weddinghub_api_wedding_id");
    }

    // A visitor who is already signed in goes straight to the workspace instead of the form.
    if (API && API.sessionToken()) {
        API.currentUser().then(user => { if (user) { API.rememberAccount(user); window.location.replace(homePath(user)); } }).catch(() => {});
    }

    // The Google button appears only when the server has Google sign-in set up.
    const googleOption = document.getElementById("google-option");
    const googleButton = document.getElementById("google-button");
    if (API && googleOption && window.crypto && crypto.subtle) {
        API.authProviders().then(({ google_client_id: clientID }) => {
            if (!clientID) return;
            googleOption.hidden = false;
            googleButton.addEventListener("click", async () => {
                googleButton.disabled = true;
                const value = name => (mode === "signup" && form.elements[name] ? form.elements[name].value.trim() : "");
                try {
                    await startGoogle(clientID, {
                        accountType: mode === "signup" ? accountType() : "", companyName: value("companyName"),
                        partnerOne: value("partnerOne"), partnerTwo: value("partnerTwo"), date: value("weddingDate")
                    });
                } catch (_) {
                    message.textContent = "Google sign-in could not start in this browser. Please use your email.";
                    googleButton.disabled = false;
                }
            });
        }).catch(() => {});
        // Coming back with the browser's Back button must not leave the button switched off.
        window.addEventListener("pageshow", () => { googleButton.disabled = false; });
    }

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!form.reportValidity()) return;

        if (!API) {
            message.textContent = "This page did not load fully. Reload it and try again.";
            return;
        }

        submitButton.disabled = true;
        message.textContent = mode === "signup" ? "Creating your account\u2026" : "Logging you in\u2026";

        const email = form.elements.email.value.trim();
        const password = form.elements.password.value;

        try {
            let account;
            if (mode === "signup" && accountType() === "planner") {
                const response = await API.signup({
                    email,
                    password,
                    display_name: form.elements.fullName.value.trim(),
                    account_type: "planner",
                    company_name: form.elements.companyName.value.trim()
                });
                account = response.user;
                storeProfile({ fullName: account.display_name, email: account.email });
                message.textContent = "Account created. Opening your client weddings\u2026";
            } else if (mode === "signup") {
                const response = await API.signup({
                    email,
                    password,
                    display_name: form.elements.fullName.value.trim()
                });
                initializeWedding(response);
                // Create the wedding on the server now so every page and device can load it.
                try { await API.bootstrap(window.WeddingHub.getData()); } catch (error) { console.warn("Wedding setup will finish on the dashboard.", error); }
                message.textContent = "Account created. Opening your dashboard\u2026";
            } else {
                const response = await API.login({ email, password });
                account = response.user;
                storeProfile({
                    fullName: response.user.display_name || email,
                    email: response.user.email
                });
                message.textContent = "Welcome back. Opening your dashboard\u2026";
            }
            if (!API.isPlanner()) markTourPending();
            openWorkspace(account);
        } catch (error) {
            message.textContent = describeError(error);
            if (mode === "login" && error.status === 401 && googleOption && !googleOption.hidden) {
                message.textContent += ". If you signed up with Google, use the Google button.";
            }
            submitButton.disabled = false;
        }
    });
})();
