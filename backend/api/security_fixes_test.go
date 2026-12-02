package api

import (
	"net/http"
	"strings"
	"testing"

	"weddinghub/backend/repository"
)

// Anonymous callers may resolve a slug to an id, but must not read couples' names or dates.
func TestListWeddingsDoesNotExposeCouples(t *testing.T) {
	handler := New(repository.NewMemoryRepository())
	owner := signupSession(t, handler, "owner@example.com")
	created := withToken(handler, http.MethodPost, "/api/weddings", owner,
		`{"slug":"ada-and-sam","title":"Ada & Sam","partner_one":"Ada","partner_two":"Sam","status":"published"}`)
	if created.Code != http.StatusCreated {
		t.Fatalf("create status = %d: %s", created.Code, created.Body)
	}

	all := withToken(handler, http.MethodGet, "/api/weddings", "", "")
	if strings.TrimSpace(all.Body.String()) != "[]" {
		t.Fatalf("listing without a slug = %s, want []", all.Body)
	}
	one := withToken(handler, http.MethodGet, "/api/weddings?slug=ada-and-sam", "", "")
	body := one.Body.String()
	if !strings.Contains(body, `"slug":"ada-and-sam"`) || strings.Contains(body, "Ada") {
		t.Fatalf("slug lookup = %s, want only id and slug", body)
	}
}

// Repeated wrong passwords lock further attempts for that email and address.
func TestOwnerLoginIsThrottled(t *testing.T) {
	handler := New(repository.NewMemoryRepository())
	signupSession(t, handler, "owner@example.com")
	for i := 0; i < adminLoginMaxFailures; i++ {
		response := postJSON(handler, "/api/auth/login", `{"email":"owner@example.com","password":"wrong-password"}`)
		if response.Code != http.StatusUnauthorized {
			t.Fatalf("attempt %d status = %d", i, response.Code)
		}
	}
	locked := postJSON(handler, "/api/auth/login", `{"email":"owner@example.com","password":"supersecret"}`)
	if locked.Code != http.StatusTooManyRequests {
		t.Fatalf("after lockout status = %d, want 429", locked.Code)
	}
}
