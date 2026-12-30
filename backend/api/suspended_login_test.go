package api

import (
	"net/http/httptest"
	"testing"

	"weddinghub/backend/models"
)

func TestSuspendedAccountIsToldWhy(t *testing.T) {
	w := httptest.NewRecorder()
	if !refuseSuspended(w, models.User{Status: "suspended"}) || w.Code != 403 {
		t.Fatalf("suspended account: got status %d, want a 403 refusal", w.Code)
	}
	if refuseSuspended(httptest.NewRecorder(), models.User{Status: "active"}) {
		t.Fatal("an active account was refused")
	}
}
