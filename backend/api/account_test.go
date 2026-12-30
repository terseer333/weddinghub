package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"weddinghub/backend/models"
	"weddinghub/backend/repository"
)

func coupleSignup(t *testing.T, handler http.Handler, email string) string {
	t.Helper()
	response := postJSON(handler, "/api/auth/signup", `{"email":"`+email+`","password":"supersecret","display_name":"Ada"}`)
	var session sessionResponse
	if err := json.Unmarshal(response.Body.Bytes(), &session); err != nil || response.Code != http.StatusCreated {
		t.Fatalf("signup = %d %s", response.Code, response.Body)
	}
	return session.SessionToken
}

func loginCode(handler http.Handler, email, password string) int {
	return postJSON(handler, "/api/auth/login", `{"email":"`+email+`","password":"`+password+`"}`).Code
}

// expect sends a request and fails unless it answers with the wanted status.
func expect(t *testing.T, handler http.Handler, want int, method, path, token, weddingID, body string) string {
	t.Helper()
	response := onWedding(handler, method, path, token, weddingID, body)
	if response.Code != want {
		t.Fatalf("%s %s = %d, want %d: %s", method, path, response.Code, want, response.Body)
	}
	return response.Body.String()
}

func TestAccountDetailsAndType(t *testing.T) {
	handler := New(repository.NewMemoryRepository())
	token := coupleSignup(t, handler, "ada@example.com")
	expect(t, handler, 401, "GET", "/api/account", "", "", "")
	expect(t, handler, 400, "PUT", "/api/account", token, "", `{"display_name":" ","account_type":"couple"}`)
	clientWedding(t, handler, token, "first")
	got := expect(t, handler, 200, "PUT", "/api/account", token, "", `{"display_name":"Ada Love","account_type":"planner","company_name":"Love Events"}`)
	for _, want := range []string{`"display_name":"Ada Love"`, `"account_type":"planner"`, `"company_name":"Love Events"`, `"weddings":1`, `"has_password":true`} {
		if !strings.Contains(got, want) {
			t.Fatalf("account lacks %s: %s", want, got)
		}
	}
	clientWedding(t, handler, token, "second")
	expect(t, handler, 409, "PUT", "/api/account", token, "", `{"display_name":"Ada","account_type":"couple"}`)
}

func TestAccountPasswordChangeSignsOutOtherDevices(t *testing.T) {
	handler := New(repository.NewMemoryRepository())
	here := coupleSignup(t, handler, "ada@example.com")
	var other sessionResponse
	_ = json.Unmarshal(postJSON(handler, "/api/auth/login", `{"email":"ada@example.com","password":"supersecret"}`).Body.Bytes(), &other)
	expect(t, handler, 403, "PUT", "/api/account/password", here, "", `{"current_password":"wrong","new_password":"brand-new-one"}`)
	expect(t, handler, 400, "PUT", "/api/account/password", here, "", `{"current_password":"supersecret","new_password":"short"}`)
	expect(t, handler, 200, "GET", "/api/account", other.SessionToken, "", "")
	expect(t, handler, 200, "PUT", "/api/account/password", here, "", `{"current_password":"supersecret","new_password":"brand-new-one"}`)
	expect(t, handler, 200, "GET", "/api/account", here, "", "")
	expect(t, handler, 401, "GET", "/api/account", other.SessionToken, "", "")
	if old, fresh := loginCode(handler, "ada@example.com", "supersecret"), loginCode(handler, "ada@example.com", "brand-new-one"); old != 401 || fresh != 200 {
		t.Fatalf("old password = %d, new password = %d", old, fresh)
	}
}

func TestAccountEmailChange(t *testing.T) {
	t.Setenv("WEDDINGHUB_ADMIN_EMAIL", "boss@example.com")
	handler := New(repository.NewMemoryRepository())
	token := coupleSignup(t, handler, "ada@example.com")
	coupleSignup(t, handler, "taken@example.com")
	change := func(want int, email, password string) {
		t.Helper()
		expect(t, handler, want, "PUT", "/api/account/email", token, "", `{"email":"`+email+`","password":"`+password+`"}`)
	}
	change(403, "new@example.com", "wrong")
	change(409, "taken@example.com", "supersecret")
	change(409, "boss@example.com", "supersecret") // never becomes the administrator
	change(400, "nonsense", "supersecret")
	change(200, "New@Example.com", "supersecret")
	if old, fresh := loginCode(handler, "ada@example.com", "supersecret"), loginCode(handler, "new@example.com", "supersecret"); old != 401 || fresh != 200 {
		t.Fatalf("old email = %d, new email = %d", old, fresh)
	}
}

func TestAccountDeleteRemovesItsWeddingsOnly(t *testing.T) {
	repo := repository.NewMemoryRepository()
	handler := New(repo)
	token := coupleSignup(t, handler, "ada@example.com")
	mine := clientWedding(t, handler, token, "mine")
	someone := coupleSignup(t, handler, "someone@example.com")
	theirs := clientWedding(t, handler, someone, "theirs")
	expect(t, handler, 400, "DELETE", "/api/account", token, "", `{"email":"other@example.com","password":"supersecret"}`)
	expect(t, handler, 403, "DELETE", "/api/account", token, "", `{"email":"ada@example.com","password":"wrong"}`)
	expect(t, handler, 204, "DELETE", "/api/account", token, "", `{"email":"ada@example.com","password":"supersecret"}`)
	expect(t, handler, 401, "GET", "/api/account", token, "", "")
	if _, err := repo.GetWedding(mine); err != repository.ErrNotFound {
		t.Fatalf("own wedding still exists: %v", err)
	}
	if _, err := repo.GetWedding(theirs); err != nil {
		t.Fatalf("another account's wedding was removed: %v", err)
	}
}

func TestAccountConnectsAndDisconnectsGoogle(t *testing.T) {
	handler := fakeGoogle(t, googleClaims())
	token := coupleSignup(t, handler, "different@example.com")
	begin := func() string {
		step := nextStep(t, postJSON(handler, "/api/auth/google",
			`{"code":"one-time","code_verifier":"verifier","redirect_uri":"https://wedding.example/google-callback","nonce":"n","connect":true}`))
		if step.Next != "connect" {
			t.Fatalf("next = %q", step.Next)
		}
		return step.Pending
	}
	pending := begin()
	expect(t, handler, 403, "POST", "/api/account/google", token, "", `{"pending":"`+pending+`","password":"wrong"}`)
	got := expect(t, handler, 200, "POST", "/api/account/google", token, "", `{"pending":"`+pending+`","password":"supersecret"}`)
	if !strings.Contains(got, `"google_connected":true`) {
		t.Fatal(got)
	}
	if signIn := googlePost(handler, ""); signIn.Code != http.StatusOK || !strings.Contains(signIn.Body.String(), "different@example.com") {
		t.Fatalf("Google sign-in = %d %s", signIn.Code, signIn.Body)
	}
	other := coupleSignup(t, handler, "other@example.com")
	expect(t, handler, 409, "POST", "/api/account/google", other, "", `{"pending":"`+begin()+`","password":"supersecret"}`)
	if got := expect(t, handler, 200, "DELETE", "/api/account/google", token, "", ""); !strings.Contains(got, `"google_connected":false`) {
		t.Fatal(got)
	}
}

func TestGoogleOnlyAccountKeepsItsOnlyWayIn(t *testing.T) {
	handler := fakeGoogle(t, googleClaims())
	var session sessionResponse
	_ = json.Unmarshal(googlePost(handler, "couple").Body.Bytes(), &session)
	expect(t, handler, 409, "DELETE", "/api/account/google", session.SessionToken, "", "")
	expect(t, handler, 409, "PUT", "/api/account/password", session.SessionToken, "", `{"current_password":"","new_password":"brand-new-one"}`)
	expect(t, handler, 204, "DELETE", "/api/account", session.SessionToken, "", `{"email":"ada@example.com"}`)
}

func TestCopyingALinkKeepsLinksAlreadySent(t *testing.T) {
	handler := New(repository.NewMemoryRepository())
	token := coupleSignup(t, handler, "ada@example.com")
	clientWedding(t, handler, token, "mine")
	read := func(body string) (link invitationCreated) {
		t.Helper()
		if err := json.Unmarshal([]byte(body), &link); err != nil || link.Token == "" {
			t.Fatalf("no link in %s", body)
		}
		return link
	}
	sent := read(expect(t, handler, 201, "POST", "/api/owner/invitations", token, "", `{"type":"guest","guest_name":"Bo","max_party_size":3}`))
	refresh := "/api/owner/invitations/" + sent.Invitation.ID + "/refresh-link"
	copied := read(expect(t, handler, 200, "POST", refresh, token, "", ""))
	expect(t, handler, 200, "GET", "/api/invitations/"+copied.Token, "", "", "")
	expect(t, handler, 200, "POST", "/api/invitations/"+sent.Token+"/accept", "", "", "")

	// Accepted, then not coming: all three places count as declined.
	expect(t, handler, 200, "PUT", "/api/guest/"+sent.Token+"/rsvp", "", "", `{"status":"not_attending","party_size":0}`)
	var summary dashboardResponse
	_ = json.Unmarshal([]byte(expect(t, handler, 200, "GET", "/api/dashboard", token, "", "")), &summary)
	if summary.Guests.Declined != 3 || summary.Guests.Attending != 0 || summary.Guests.Pending != 0 {
		t.Fatalf("guest counts = %+v", summary.Guests)
	}

	fresh := read(expect(t, handler, 200, "POST", refresh+"?cancel_old=true", token, "", ""))
	expect(t, handler, 404, "GET", "/api/invitations/"+sent.Token, "", "", "")
	expect(t, handler, 404, "GET", "/api/invitations/"+copied.Token, "", "", "")
	expect(t, handler, 200, "GET", "/api/invitations/"+fresh.Token, "", "", "")
}

func TestGuestCanAcceptAfterDeclining(t *testing.T) {
	handler := New(repository.NewMemoryRepository())
	token := coupleSignup(t, handler, "ada@example.com")
	clientWedding(t, handler, token, "mine")
	var sent invitationCreated
	_ = json.Unmarshal([]byte(expect(t, handler, 201, "POST", "/api/owner/invitations", token, "", `{"type":"guest","guest_name":"Bo","max_party_size":1}`)), &sent)
	expect(t, handler, 200, "POST", "/api/invitations/"+sent.Token+"/decline", "", "", "")
	expect(t, handler, 200, "POST", "/api/invitations/"+sent.Token+"/accept", "", "", "")
	expect(t, handler, 409, "POST", "/api/invitations/"+sent.Token+"/decline", "", "", "")
}

func TestOwnerPhotosAreSavedOneAtATime(t *testing.T) {
	handler := New(repository.NewMemoryRepository())
	token := coupleSignup(t, handler, "ada@example.com")
	clientWedding(t, handler, token, "mine")
	image := "data:image/jpeg;base64," + strings.Repeat("AAAA", 95_000)
	var photos []models.Photo
	for range 8 {
		_ = json.Unmarshal([]byte(expect(t, handler, 200, "POST", "/api/owner/photos", token, "", `{"url":"`+image+`","caption":"Us"}`)), &photos)
	}
	if len(photos) != 8 || photos[7].SortOrder <= photos[6].SortOrder {
		t.Fatalf("photos were not all saved in order: %d", len(photos))
	}
	expect(t, handler, 409, "POST", "/api/owner/photos", token, "", `{"url":"`+image+`","caption":"Us"}`)
	expect(t, handler, 400, "POST", "/api/owner/photos", token, "", `{"url":"data:image/jpeg;base64,`+strings.Repeat("AAAA", 101_000)+`"}`)
	expect(t, handler, 400, "POST", "/api/owner/photos", token, "", `{"url":"javascript:alert(1)"}`)
	expect(t, handler, 200, "PATCH", "/api/owner/photos/"+photos[0].ID, token, "", `{"status":"draft"}`)
	_ = json.Unmarshal([]byte(expect(t, handler, 200, "DELETE", "/api/owner/photos/"+photos[1].ID, token, "", "")), &photos)
	if len(photos) != 7 || photos[0].Status != models.StatusDraft {
		t.Fatalf("photo changes were not kept: %d %s", len(photos), photos[0].Status)
	}
	// Saving other details without the photos keeps them.
	expect(t, handler, 200, "PUT", "/api/owner/workspace", token, "", `{"title":"A & B","partner_one":"A","partner_two":"B","status":"published"}`)
	if got := expect(t, handler, 200, "GET", "/api/owner/workspace", token, "", ""); strings.Count(got, `"caption":"Us"`) != 7 {
		t.Fatal("saving wedding details lost photos")
	}
}

// Without email settings, asking for a reset link must not bring the server down.
func TestForgotPasswordWithoutEmailSettings(t *testing.T) {
	handler := New(repository.NewMemoryRepository())
	coupleSignup(t, handler, "ada@example.com")
	t.Setenv("VERCEL", "1") // sends before replying, so a crash would show here
	if got := postJSON(handler, "/api/auth/forgot-password", `{"email":"ada@example.com"}`); got.Code != http.StatusAccepted {
		t.Fatalf("forgot password = %d %s", got.Code, got.Body)
	}
}
