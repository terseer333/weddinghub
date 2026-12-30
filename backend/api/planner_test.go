package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"weddinghub/backend/repository"
)

func onWedding(handler http.Handler, method, path, token, weddingID, body string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	request.Header.Set("Authorization", "Bearer "+token)
	request.Header.Set("Content-Type", "application/json")
	if weddingID != "" {
		request.Header.Set(weddingHeader, weddingID)
	}
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	return response
}

func plannerSignup(t *testing.T, handler http.Handler, email string) string {
	t.Helper()
	response := postJSON(handler, "/api/auth/signup",
		`{"email":"`+email+`","password":"supersecret","display_name":"Pat","account_type":"planner","company_name":" Pat Events "}`)
	if response.Code != http.StatusCreated {
		t.Fatalf("planner signup status = %d: %s", response.Code, response.Body)
	}
	var session sessionResponse
	if err := json.Unmarshal(response.Body.Bytes(), &session); err != nil {
		t.Fatal(err)
	}
	if session.User.AccountType != "planner" || session.User.CompanyName != "Pat Events" {
		t.Fatalf("planner account = %#v", session.User)
	}
	return session.SessionToken
}

func clientWedding(t *testing.T, handler http.Handler, token, slug string) string {
	t.Helper()
	response := onWedding(handler, http.MethodPost, "/api/weddings", token, "",
		`{"slug":"`+slug+`","title":"A & B","partner_one":"`+slug+`","partner_two":"B","status":"published"}`)
	if response.Code != http.StatusCreated {
		t.Fatalf("create wedding status = %d: %s", response.Code, response.Body)
	}
	var created weddingCreated
	if err := json.Unmarshal(response.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	return created.Wedding.ID
}

func TestPlannerManagesEachClientWeddingSeparately(t *testing.T) {
	handler := New(repository.NewMemoryRepository())
	planner := plannerSignup(t, handler, "planner@example.com")
	first := clientWedding(t, handler, planner, "first")
	second := clientWedding(t, handler, planner, "second")

	invite := onWedding(handler, http.MethodPost, "/api/owner/invitations", planner, second,
		`{"type":"guest","guest_name":"Only Second","max_party_size":3}`)
	if invite.Code != http.StatusCreated {
		t.Fatalf("invite status = %d: %s", invite.Code, invite.Body)
	}
	if got := onWedding(handler, http.MethodGet, "/api/owner/workspace", planner, first, ""); strings.Contains(got.Body.String(), "Only Second") {
		t.Fatal("a guest of the second wedding appeared in the first")
	}
	if got := onWedding(handler, http.MethodGet, "/api/dashboard", planner, second, ""); got.Code != http.StatusOK || !strings.Contains(got.Body.String(), `"names":"second `) {
		t.Fatalf("dashboard ignored the selected wedding: %d %s", got.Code, got.Body)
	}
	var list []weddingSummary
	mine := onWedding(handler, http.MethodGet, "/api/weddings/mine", planner, "", "")
	if err := json.Unmarshal(mine.Body.Bytes(), &list); err != nil || len(list) != 2 {
		t.Fatalf("planner weddings = %s (%v)", mine.Body, err)
	}
	for _, wedding := range list {
		if want := map[string]int{first: 0, second: 3}[wedding.ID]; wedding.Guests != want {
			t.Fatalf("wedding %s guests = %d, want %d", wedding.PartnerOne, wedding.Guests, want)
		}
	}
	// Details loaded from the first wedding must never be saved over the second.
	crossed := onWedding(handler, http.MethodPut, "/api/owner/workspace", planner, second,
		`{"id":"`+first+`","partner_one":"first","partner_two":"B","status":"published"}`)
	if crossed.Code != http.StatusConflict {
		t.Fatalf("cross-wedding save status = %d, want 409", crossed.Code)
	}
}

func TestSelectedWeddingMustBelongToTheAccount(t *testing.T) {
	handler := New(repository.NewMemoryRepository())
	planner := plannerSignup(t, handler, "planner-a@example.com")
	clientWedding(t, handler, planner, "mine")
	stranger := plannerSignup(t, handler, "planner-b@example.com")
	theirs := clientWedding(t, handler, stranger, "theirs")
	for _, path := range []string{"/api/owner/workspace", "/api/dashboard"} {
		if got := onWedding(handler, http.MethodGet, path, planner, theirs, ""); got.Code != http.StatusForbidden {
			t.Fatalf("%s for another planner's wedding = %d, want 403", path, got.Code)
		}
	}
}

func TestSignupDefaultsToCoupleAndRejectsUnknownAccountTypes(t *testing.T) {
	handler := New(repository.NewMemoryRepository())
	couple := postJSON(handler, "/api/auth/signup", `{"email":"couple@example.com","password":"supersecret"}`)
	if couple.Code != http.StatusCreated || !strings.Contains(couple.Body.String(), `"account_type":"couple"`) {
		t.Fatalf("couple signup = %d %s", couple.Code, couple.Body)
	}
	if got := postJSON(handler, "/api/auth/signup", `{"email":"x@example.com","password":"supersecret","account_type":"admin"}`); got.Code != http.StatusBadRequest {
		t.Fatalf("unknown account type status = %d, want 400", got.Code)
	}
}
