package api

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"weddinghub/backend/models"
	"weddinghub/backend/repository"
)

// Google sign-in uses the OpenID Connect authorization code flow with PKCE. The browser sends the
// visitor to Google, Google returns them to /google-callback with a one-time code, and this server
// exchanges that code using the client secret.
// See https://developers.google.com/identity/openid-connect/openid-connect

const (
	googleCallbackPath = "/google-callback"
	googlePendingTTL   = 10 * time.Minute
)

// googleTokenURL is a variable only so tests can stand in for Google.
var googleTokenURL = "https://oauth2.googleapis.com/token"

type googleSignIn struct {
	clientID     string
	clientSecret string
	client       *http.Client
}

// googleFromEnv returns nil when sign-in is not configured; the pages then hide the Google button.
func googleFromEnv() *googleSignIn {
	id := strings.TrimSpace(os.Getenv("WEDDINGHUB_GOOGLE_CLIENT_ID"))
	secret := strings.TrimSpace(os.Getenv("WEDDINGHUB_GOOGLE_CLIENT_SECRET"))
	if id == "" || secret == "" {
		return nil
	}
	return &googleSignIn{clientID: id, clientSecret: secret, client: &http.Client{Timeout: 8 * time.Second}}
}

type googleIdentity struct {
	Subject string `json:"sub"`
	Email   string `json:"email"`
	Name    string `json:"name"`
}

// exchange trades the one-time code for the visitor's verified identity. The ID token comes straight
// from Google over HTTPS in answer to a request holding the client secret, which is what proves it
// is genuine; its claims are still checked.
func (g *googleSignIn) exchange(ctx context.Context, code, verifier, redirectURI, nonce string, now time.Time) (googleIdentity, error) {
	form := url.Values{
		"code": {code}, "client_id": {g.clientID}, "client_secret": {g.clientSecret},
		"redirect_uri": {redirectURI}, "grant_type": {"authorization_code"}, "code_verifier": {verifier},
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, googleTokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return googleIdentity{}, err
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	response, err := g.client.Do(request)
	if err != nil {
		return googleIdentity{}, fmt.Errorf("reach Google: %w", err)
	}
	defer response.Body.Close()
	var body struct {
		IDToken string `json:"id_token"`
		Error   string `json:"error"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&body); err != nil {
		return googleIdentity{}, fmt.Errorf("read Google's answer (status %d): %w", response.StatusCode, err)
	}
	if response.StatusCode != http.StatusOK {
		return googleIdentity{}, fmt.Errorf("Google refused the sign-in: %s", body.Error)
	}
	return g.identity(body.IDToken, nonce, now)
}

func (g *googleSignIn) identity(idToken, nonce string, now time.Time) (googleIdentity, error) {
	parts := strings.Split(idToken, ".")
	if len(parts) != 3 {
		return googleIdentity{}, errors.New("malformed ID token")
	}
	payload, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(parts[1], "="))
	if err != nil {
		return googleIdentity{}, errors.New("malformed ID token")
	}
	var claims struct {
		googleIdentity
		Issuer        string `json:"iss"`
		Audience      string `json:"aud"`
		Expires       int64  `json:"exp"`
		Nonce         string `json:"nonce"`
		EmailVerified bool   `json:"email_verified"`
	}
	if err := json.Unmarshal(payload, &claims); err != nil {
		return googleIdentity{}, errors.New("malformed ID token")
	}
	switch {
	case claims.Issuer != "https://accounts.google.com" && claims.Issuer != "accounts.google.com":
		return googleIdentity{}, errors.New("unexpected ID token issuer")
	case claims.Audience != g.clientID:
		return googleIdentity{}, errors.New("ID token was issued to another app")
	case now.Unix() >= claims.Expires:
		return googleIdentity{}, errors.New("ID token has expired")
	case nonce == "" || claims.Nonce != nonce:
		return googleIdentity{}, errors.New("ID token nonce does not match")
	case claims.Subject == "":
		return googleIdentity{}, errors.New("ID token has no subject")
	case !claims.EmailVerified || !validEmail(models.NormalizeEmail(claims.Email)):
		return googleIdentity{}, errors.New("Google has not verified this email address")
	}
	claims.Email = models.NormalizeEmail(claims.Email)
	return claims.googleIdentity, nil
}

// pending tokens carry a verified Google identity between the two steps of a sign-in that needs
// one more answer from the visitor. They are signed, so the browser cannot change the identity.
type googlePending struct {
	googleIdentity
	Expires int64 `json:"exp"`
}

func (g *googleSignIn) sign(encoded string) string {
	key := sha256.Sum256([]byte("weddinghub google pending sign-in\n" + g.clientSecret))
	mac := hmac.New(sha256.New, key[:])
	mac.Write([]byte(encoded))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func (g *googleSignIn) hold(identity googleIdentity, now time.Time) (string, error) {
	payload, err := json.Marshal(googlePending{googleIdentity: identity, Expires: now.Add(googlePendingTTL).Unix()})
	if err != nil {
		return "", err
	}
	encoded := base64.RawURLEncoding.EncodeToString(payload)
	return encoded + "." + g.sign(encoded), nil
}

func (g *googleSignIn) resume(token string, now time.Time) (googleIdentity, bool) {
	encoded, signature, ok := strings.Cut(token, ".")
	if !ok || !hmac.Equal([]byte(signature), []byte(g.sign(encoded))) {
		return googleIdentity{}, false
	}
	payload, err := base64.RawURLEncoding.DecodeString(encoded)
	if err != nil {
		return googleIdentity{}, false
	}
	var pending googlePending
	if err := json.Unmarshal(payload, &pending); err != nil || now.Unix() >= pending.Expires {
		return googleIdentity{}, false
	}
	return pending.googleIdentity, true
}

// validGoogleRedirect accepts only this app's callback page. Google also refuses any address that
// is not registered for the client.
func validGoogleRedirect(raw string) bool {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Path != googleCallbackPath || parsed.RawQuery != "" || parsed.Fragment != "" || parsed.User != nil {
		return false
	}
	if parsed.Scheme == "https" {
		return parsed.Host != ""
	}
	ip := net.ParseIP(parsed.Hostname())
	return parsed.Scheme == "http" && (parsed.Hostname() == "localhost" || (ip != nil && ip.IsLoopback()))
}

// authProviders tells the sign-in pages whether to show the Google button. A client ID is public.
func (a *API) authProviders(w http.ResponseWriter, _ *http.Request) {
	clientID := ""
	if a.google != nil {
		clientID = a.google.clientID
	}
	writeJSON(w, http.StatusOK, map[string]string{"google_client_id": clientID})
}

type googleAuthRequest struct {
	Code         string `json:"code"`
	CodeVerifier string `json:"code_verifier"`
	RedirectURI  string `json:"redirect_uri"`
	Nonce        string `json:"nonce"`
	// AccountType is set when the visitor already chose one on the sign-up page.
	AccountType string `json:"account_type"`
	// Connect is set when a signed-in person is adding Google to the account they already use.
	Connect bool `json:"connect"`
}

// googleNextStep asks the browser for the one thing still missing: the password of an existing
// account, or the kind of account to create.
type googleNextStep struct {
	Next    string `json:"next"`
	Pending string `json:"pending"`
	Email   string `json:"email"`
	Name    string `json:"name"`
}

func (a *API) googleAuth(w http.ResponseWriter, r *http.Request) {
	if a.google == nil {
		writeError(w, http.StatusNotFound, "Google sign-in is not available")
		return
	}
	var input googleAuthRequest
	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if input.Code == "" || input.CodeVerifier == "" || !validGoogleRedirect(input.RedirectURI) {
		writeError(w, http.StatusBadRequest, "this Google sign-in is incomplete; please start again")
		return
	}
	identity, err := a.google.exchange(r.Context(), input.Code, input.CodeVerifier, input.RedirectURI, input.Nonce, a.now())
	if err != nil {
		log.Printf("google sign-in failed: %v", err)
		writeError(w, http.StatusBadGateway, "Google could not confirm your account. Please try again.")
		return
	}
	if input.Connect {
		pending, err := a.google.hold(identity, a.now())
		if err != nil {
			writeError(w, http.StatusInternalServerError, "could not continue this sign-in")
			return
		}
		writeJSON(w, http.StatusOK, googleNextStep{Next: "connect", Pending: pending, Email: identity.Email, Name: identity.Name})
		return
	}
	user, err := a.repo.UserByGoogleID(identity.Subject)
	if err == nil {
		a.openGoogleSession(w, user, http.StatusOK)
		return
	}
	if !errors.Is(err, repository.ErrNotFound) {
		writeRepositoryError(w, err)
		return
	}
	// WeddingHub does not confirm email addresses at sign-up, so an existing account with this
	// email may not belong to the same person. Its password must be entered once to connect them.
	next := "account_type"
	if _, err := a.repo.UserByEmail(identity.Email); err == nil {
		next = "password"
	} else if !errors.Is(err, repository.ErrNotFound) {
		writeRepositoryError(w, err)
		return
	} else if input.AccountType == models.AccountCouple {
		a.createGoogleUser(w, identity, models.AccountCouple, "")
		return
	}
	pending, err := a.google.hold(identity, a.now())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not continue this sign-in")
		return
	}
	writeJSON(w, http.StatusOK, googleNextStep{Next: next, Pending: pending, Email: identity.Email, Name: identity.Name})
}

type googleFinishRequest struct {
	Pending     string `json:"pending"`
	Password    string `json:"password"`
	AccountType string `json:"account_type"`
	CompanyName string `json:"company_name"`
}

// finishGoogleAuth completes a held sign-in: it connects an existing account once its password is
// given, or creates the account once the visitor has said who it is for.
func (a *API) finishGoogleAuth(w http.ResponseWriter, r *http.Request) {
	if a.google == nil {
		writeError(w, http.StatusNotFound, "Google sign-in is not available")
		return
	}
	var input googleFinishRequest
	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	identity, ok := a.google.resume(input.Pending, a.now())
	if !ok {
		writeError(w, http.StatusGone, "this Google sign-in has expired; please start again")
		return
	}
	user, err := a.repo.UserByEmail(identity.Email)
	if errors.Is(err, repository.ErrNotFound) {
		if input.AccountType == "" {
			writeError(w, http.StatusBadRequest, "choose who this account is for")
			return
		}
		accountType, companyName, err := accountDetails(input.AccountType, input.CompanyName)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		a.createGoogleUser(w, identity, accountType, companyName)
		return
	}
	if err != nil {
		writeRepositoryError(w, err)
		return
	}
	guardKey := loginGuardKey(identity.Email, clientAddress(r))
	if wait, blocked := a.userLoginGuard.blocked(guardKey); blocked {
		w.Header().Set("Retry-After", fmt.Sprintf("%d", int(wait.Seconds())+1))
		writeError(w, http.StatusTooManyRequests, "too many sign-in attempts; try again later")
		return
	}
	if err := models.VerifyPassword(user.PasswordHash, input.Password); err != nil {
		a.userLoginGuard.failed(guardKey)
		writeError(w, http.StatusUnauthorized, "that password is incorrect")
		return
	}
	a.userLoginGuard.succeeded(guardKey)
	if user.Status == "suspended" {
		writeError(w, http.StatusForbidden, "this account is suspended")
		return
	}
	if err := a.repo.LinkGoogle(user.ID, identity.Subject); err != nil {
		if errors.Is(err, repository.ErrConflict) {
			writeError(w, http.StatusConflict, "this account is already connected to a different Google account")
			return
		}
		writeRepositoryError(w, err)
		return
	}
	a.openGoogleSession(w, user, http.StatusOK)
}

func (a *API) createGoogleUser(w http.ResponseWriter, identity googleIdentity, accountType, companyName string) {
	userID := mustID(w)
	if userID == "" {
		return
	}
	name := strings.TrimSpace(identity.Name)
	if name == "" {
		name = displayNameFromEmail(identity.Email)
	}
	// The password hash stays empty, which no password can match. "Forgot password" can add one.
	user, err := a.repo.CreateUser(models.User{
		ID: userID, Email: identity.Email, DisplayName: name, Role: models.RoleOwner, CreatedAt: a.now(),
		AccountType: accountType, CompanyName: companyName, GoogleID: identity.Subject,
	})
	if err != nil {
		if errors.Is(err, repository.ErrConflict) {
			writeError(w, http.StatusConflict, "an account with this email already exists; please start again")
			return
		}
		writeRepositoryError(w, err)
		return
	}
	a.openGoogleSession(w, user, http.StatusCreated)
}

func (a *API) openGoogleSession(w http.ResponseWriter, user models.User, status int) {
	if user.Status == "suspended" {
		writeError(w, http.StatusForbidden, "this account is suspended")
		return
	}
	a.issueSession(w, user, status)
}
