package api

import (
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"weddinghub/backend/repository"
)

// fakeGoogle answers the code exchange with the given claims, as Google's token endpoint would.
func fakeGoogle(t *testing.T, claims map[string]any) http.Handler {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		want := url.Values{"code": {"one-time"}, "client_id": {"client"}, "client_secret": {"secret"}, "code_verifier": {"verifier"}, "grant_type": {"authorization_code"}, "redirect_uri": {"https://wedding.example/google-callback"}}
		if r.PostForm.Encode() != want.Encode() {
			t.Errorf("token request = %s", r.PostForm.Encode())
		}
		payload, _ := json.Marshal(claims)
		writeJSON(w, http.StatusOK, map[string]string{"id_token": "e30." + base64.RawURLEncoding.EncodeToString(payload) + ".sig"})
	}))
	previous := googleTokenURL
	googleTokenURL = server.URL
	t.Cleanup(func() { googleTokenURL = previous; server.Close() })
	t.Setenv("WEDDINGHUB_GOOGLE_CLIENT_ID", "client")
	t.Setenv("WEDDINGHUB_GOOGLE_CLIENT_SECRET", "secret")
	return New(repository.NewMemoryRepository())
}

func googleClaims() map[string]any {
	return map[string]any{"iss": "https://accounts.google.com", "aud": "client", "sub": "g-1", "email": "Ada@Example.com",
		"email_verified": true, "name": "Ada Love", "nonce": "n", "exp": time.Now().Add(time.Hour).Unix()}
}

func googlePost(handler http.Handler, accountType string) *httptest.ResponseRecorder {
	return postJSON(handler, "/api/auth/google",
		`{"code":"one-time","code_verifier":"verifier","redirect_uri":"https://wedding.example/google-callback","nonce":"n","account_type":"`+accountType+`"}`)
}

func nextStep(t *testing.T, response *httptest.ResponseRecorder) googleNextStep {
	t.Helper()
	var step googleNextStep
	if err := json.Unmarshal(response.Body.Bytes(), &step); err != nil || response.Code != http.StatusOK || step.Pending == "" {
		t.Fatalf("expected a next step, got %d %s", response.Code, response.Body)
	}
	return step
}

func TestGoogleIsHiddenUntilConfigured(t *testing.T) {
	handler := New(repository.NewMemoryRepository())
	request := httptest.NewRequest(http.MethodGet, "/api/auth/providers", nil)
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	if response.Code != http.StatusOK || !strings.Contains(response.Body.String(), `"google_client_id":""`) {
		t.Fatalf("providers = %d %s", response.Code, response.Body)
	}
	if got := googlePost(handler, "couple"); got.Code != http.StatusNotFound {
		t.Fatalf("unconfigured Google sign-in status = %d, want 404", got.Code)
	}
}

func TestGoogleCreatesCoupleThenSignsBackIn(t *testing.T) {
	handler := fakeGoogle(t, googleClaims())
	created := googlePost(handler, "couple")
	if created.Code != http.StatusCreated || !strings.Contains(created.Body.String(), `"email":"ada@example.com"`) {
		t.Fatalf("create = %d %s", created.Code, created.Body)
	}
	if again := googlePost(handler, ""); again.Code != http.StatusOK || !strings.Contains(again.Body.String(), "session_token") {
		t.Fatalf("sign back in = %d %s", again.Code, again.Body)
	}
	// An account made with Google has no password that could be guessed.
	if got := postJSON(handler, "/api/auth/login", `{"email":"ada@example.com","password":""}`); got.Code != http.StatusUnauthorized {
		t.Fatalf("empty password login = %d, want 401", got.Code)
	}
}

func TestGoogleAsksWhoTheAccountIsFor(t *testing.T) {
	handler := fakeGoogle(t, googleClaims())
	step := nextStep(t, googlePost(handler, ""))
	if step.Next != "account_type" {
		t.Fatalf("next = %q", step.Next)
	}
	created := postJSON(handler, "/api/auth/google/finish", `{"pending":"`+step.Pending+`","account_type":"planner","company_name":"Ada Events"}`)
	if created.Code != http.StatusCreated || !strings.Contains(created.Body.String(), `"company_name":"Ada Events"`) {
		t.Fatalf("finish = %d %s", created.Code, created.Body)
	}
}

func TestGoogleNeedsThePasswordOfAnExistingAccount(t *testing.T) {
	handler := fakeGoogle(t, googleClaims())
	if got := postJSON(handler, "/api/auth/signup", `{"email":"ada@example.com","password":"supersecret"}`); got.Code != http.StatusCreated {
		t.Fatal(got.Body)
	}
	step := nextStep(t, googlePost(handler, "couple"))
	if step.Next != "password" {
		t.Fatalf("next = %q", step.Next)
	}
	finish := func(password string) int {
		return postJSON(handler, "/api/auth/google/finish", `{"pending":"`+step.Pending+`","password":"`+password+`"}`).Code
	}
	if got := finish("wrong-password"); got != http.StatusUnauthorized {
		t.Fatalf("wrong password = %d, want 401", got)
	}
	if got := finish("supersecret"); got != http.StatusOK {
		t.Fatalf("right password = %d, want 200", got)
	}
	if got := googlePost(handler, ""); got.Code != http.StatusOK || !strings.Contains(got.Body.String(), "session_token") {
		t.Fatalf("connected sign-in = %d %s", got.Code, got.Body)
	}
}

func TestGoogleRejectsUntrustedTokens(t *testing.T) {
	for name, change := range map[string]func(map[string]any){
		"other app":        func(c map[string]any) { c["aud"] = "someone-else" },
		"other issuer":     func(c map[string]any) { c["iss"] = "https://evil.example" },
		"expired":          func(c map[string]any) { c["exp"] = time.Now().Add(-time.Minute).Unix() },
		"wrong nonce":      func(c map[string]any) { c["nonce"] = "other" },
		"unverified email": func(c map[string]any) { c["email_verified"] = false },
	} {
		t.Run(name, func(t *testing.T) {
			claims := googleClaims()
			change(claims)
			if got := googlePost(fakeGoogle(t, claims), "couple"); got.Code != http.StatusBadGateway {
				t.Fatalf("status = %d, want 502", got.Code)
			}
		})
	}
}

func TestGooglePendingSignInCannotBeForged(t *testing.T) {
	handler := fakeGoogle(t, googleClaims())
	step := nextStep(t, googlePost(handler, ""))
	_, signature, _ := strings.Cut(step.Pending, ".")
	forged := base64.RawURLEncoding.EncodeToString([]byte(`{"sub":"g-2","email":"victim@example.com","exp":9999999999}`)) + "." + signature
	if got := postJSON(handler, "/api/auth/google/finish", `{"pending":"`+forged+`","account_type":"couple"}`); got.Code != http.StatusGone {
		t.Fatalf("forged pending sign-in = %d, want 410", got.Code)
	}
}

func TestGoogleRedirectMustBeTheCallbackPage(t *testing.T) {
	for raw, want := range map[string]bool{
		"https://wedding.example/google-callback": true, "http://localhost:8080/google-callback": true,
		"http://wedding.example/google-callback": false, "https://wedding.example/other": false, "https://a@b.example/google-callback": false,
	} {
		if validGoogleRedirect(raw) != want {
			t.Errorf("validGoogleRedirect(%q) = %v", raw, !want)
		}
	}
}
