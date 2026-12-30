(() => {
    "use strict";

    // Google returns the visitor here with a one-time code. The server confirms it, then either
    // opens the account or asks for the one thing still missing.
    const API = window.WeddingHubAPI;
    const Auth = window.WeddingHubAuth;
    const byID = id => document.getElementById(id);
    const message = byID("form-message");
    const accountForm = byID("google-account-form");
    const passwordForm = byID("google-password-form");
    let started = {};
    let pending = "";

    function show(title, subtitle, form) {
        byID("google-title").textContent = title;
        byID("google-subtitle").textContent = subtitle;
        [accountForm, passwordForm].forEach(item => { item.hidden = item !== form; });
        byID("google-title").focus();
    }

    function stop(text) {
        show("We couldn\u2019t sign you in", text, null);
        message.textContent = "";
        byID("google-retry").hidden = false;
    }

    async function open(user) {
        const isNewHere = Auth.savedEmail() !== user.email;
        // Never open this account on top of a wedding someone else left in this browser.
        if (isNewHere && !API.isPlanner()) API.clearWorkspace();
        Auth.storeProfile({ fullName: user.display_name || user.email, email: user.email });
        // Names typed on the sign-up form create the wedding now. Otherwise the dashboard asks.
        if (!API.isPlanner() && started.partnerOne && started.partnerTwo) {
            try {
                const mine = await API.myWeddings();
                if (!mine || !mine.length) await API.startWedding({ partnerOne: started.partnerOne, partnerTwo: started.partnerTwo, date: started.date });
            } catch (error) { console.warn("Wedding setup will finish on the dashboard.", error); }
        }
        if (!API.isPlanner()) Auth.markTourPending();
        window.location.replace(Auth.homePath(user));
    }

    async function next(step) {
        if (step.user) return open(step.user);
        pending = step.pending;
        byID("google-email").textContent = step.email;
        if (step.next === "connect") {
            show("Connect Google", "Enter your WeddingHub password to finish. After that you can log in with this Google account.", passwordForm);
            passwordForm.querySelector('button[type="submit"]').textContent = "Connect Google";
            return;
        }
        if (step.next === "password") {
            show("Connect your account", "You already have a WeddingHub account with this email. Enter its password once, and Google will work from now on.", passwordForm);
            return;
        }
        if (started.accountType === "planner") {
            return next(await API.finishGoogle({ pending, account_type: "planner", company_name: started.companyName || "" }));
        }
        show("Create your account", "There is no WeddingHub account with this email yet. Tell us who it is for.", accountForm);
    }

    function handle(form, details) {
        form.addEventListener("submit", async event => {
            event.preventDefault();
            const button = form.querySelector('button[type="submit"]');
            button.disabled = true;
            message.textContent = "One moment\u2026";
            try {
                if (started.connect) {
                    await API.account.connectGoogle(pending, details().password);
                    window.location.replace("/account?google=connected");
                    return;
                }
                await next(await API.finishGoogle({ pending, ...details() }));
            } catch (error) {
                if (error.status === 410 || error.status === 409) { stop(Auth.describeError(error)); return; }
                message.textContent = Auth.describeError(error);
                button.disabled = false;
            }
        });
    }

    handle(passwordForm, () => ({ password: passwordForm.elements.password.value }));
    const accountType = Auth.accountChoice(accountForm);
    handle(accountForm, () => ({ account_type: accountType(), company_name: accountType() === "planner" ? accountForm.elements.companyName.value.trim() : "" }));

    async function run() {
        const answer = new URLSearchParams(window.location.search);
        // The code works once, so it does not stay in the address bar or history.
        window.history.replaceState(null, "", window.location.pathname);
        started = Auth.takeGoogleRequest() || {};
        if (started.connect) {
            const back = document.querySelector(".auth-back");
            back.href = "/account";
            back.lastChild.textContent = " Back to my account";
            byID("google-retry").innerHTML = '<a href="/account">Return to my account</a>';
        }
        if (answer.get("error") === "access_denied") { stop("Google sign-in was cancelled. You can try again or use your email."); return; }
        if (!answer.get("code") || !started.state || answer.get("state") !== started.state) {
            stop("This Google sign-in is no longer valid. Please start again.");
            return;
        }
        try {
            await next(await API.google({
                code: answer.get("code"), code_verifier: started.verifier, nonce: started.nonce,
                redirect_uri: Auth.googleRedirect(), account_type: started.accountType || "", connect: Boolean(started.connect)
            }));
        } catch (error) {
            stop(Auth.describeError(error));
        }
    }
    run();
})();
