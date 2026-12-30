package repository

import (
	"errors"
	"testing"
	"time"

	"weddinghub/backend/models"
)

func TestPostgresAccountManagement(t *testing.T) {
	repo := newTestPostgres(t)
	now := time.Now().UTC().Truncate(time.Microsecond)
	for _, user := range []models.User{{ID: "u1", Email: "a@example.com", GoogleID: "g1"}, {ID: "u2", Email: "b@example.com"}} {
		user.Role, user.CreatedAt = models.RoleOwner, now
		if _, err := repo.CreateUser(user); err != nil {
			t.Fatal(err)
		}
	}
	check := func(what string, err, want error) {
		t.Helper()
		if !errors.Is(err, want) {
			t.Fatalf("%s error = %v, want %v", what, err, want)
		}
	}
	check("update", repo.UpdateAccount("u1", "Ada", models.AccountPlanner, "Ada Events"), nil)
	check("update missing", repo.UpdateAccount("nobody", "Ada", models.AccountPlanner, ""), ErrNotFound)
	check("taken email", repo.SetUserEmail("u1", "B@example.com"), ErrConflict)
	check("reset token", repo.CreatePasswordResetToken(models.PasswordResetToken{UserID: "u1", TokenHash: "reset", CreatedAt: now, ExpiresAt: now.Add(time.Hour)}), nil)
	check("email", repo.SetUserEmail("u1", "New@example.com"), nil)
	_, err := repo.CompletePasswordReset("reset", "hash", now)
	check("reset link sent to the old address", err, ErrResetTokenInvalid)
	user, err := repo.UserByID("u1")
	if err != nil || user.Email != "new@example.com" || user.DisplayName != "Ada" || user.AccountType != models.AccountPlanner || user.CompanyName != "Ada Events" || user.GoogleID != "g1" {
		t.Fatalf("account = %#v, %v", user, err)
	}
	check("unlink", repo.UnlinkGoogle("u1"), nil)
	if user, _ = repo.UserByID("u1"); user.GoogleID != "" {
		t.Fatal("Google is still connected")
	}
	for _, hash := range []string{"here", "there"} {
		check("session", repo.AddSession(models.Session{TokenHash: hash, UserID: "u1", CreatedAt: now, ExpiresAt: now.Add(time.Hour)}), nil)
	}
	check("sign out others", repo.DeleteOtherSessions("u1", "here"), nil)
	_, err = repo.SessionByHash("there")
	check("other session", err, ErrNotFound)
	_, err = repo.SessionByHash("here")
	check("this session", err, nil)

	own := models.Admin{UserID: "u1", Role: models.RoleOwner}
	mustWedding(t, repo, models.Wedding{ID: "w1", Slug: "own", AdminTokenHash: "a1", Status: models.StatusPublished, Admins: []models.Admin{own}, CreatedAt: now, UpdatedAt: now})
	mustWedding(t, repo, models.Wedding{ID: "w2", Slug: "shared", AdminTokenHash: "a2", Status: models.StatusPublished, Admins: []models.Admin{own, {UserID: "u2", Role: models.RoleOwner}}, CreatedAt: now, UpdatedAt: now})
	check("delete", repo.DeleteAccount("u1"), nil)
	check("delete again", repo.DeleteAccount("u1"), ErrNotFound)
	_, err = repo.GetWedding("w1")
	check("own wedding", err, ErrNotFound)
	if shared, err := repo.GetWedding("w2"); err != nil || len(shared.Admins) != 1 || shared.Admins[0].UserID != "u2" {
		t.Fatalf("shared wedding = %#v, %v", shared.Admins, err)
	}
}

func TestPostgresInvitationLinks(t *testing.T) {
	repo := newTestPostgres(t)
	now := time.Now().UTC().Truncate(time.Microsecond)
	mustWedding(t, repo, models.Wedding{ID: "w1", Slug: "own", AdminTokenHash: "a1", Status: models.StatusPublished, CreatedAt: now, UpdatedAt: now})
	if _, err := repo.AddInvitation("w1", models.Invitation{ID: "i1", Type: models.InvitationGuest, GuestName: "Bo", MaxPartySize: 2, Status: models.InvitationPending, TokenHash: "one", CreatedAt: now}); err != nil {
		t.Fatal(err)
	}
	for _, hash := range []string{"two", "three"} {
		if got, err := repo.AddInvitationLink("w1", "i1", hash, false, now); err != nil || got.GuestName != "Bo" || got.TokenHash != hash {
			t.Fatalf("add link = %#v, %v", got, err)
		}
	}
	if _, _, err := repo.RespondToInvitation("one", models.InvitationDeclined, now); err != nil {
		t.Fatalf("decline with the first link: %v", err)
	}
	if _, _, err := repo.RespondToInvitation("two", models.InvitationAccepted, now); err != nil {
		t.Fatalf("accept with an earlier link: %v", err)
	}
	if _, _, err := repo.UpdateRSVP("one", models.RSVP{Status: models.RSVPAttending, PartySize: 2, UpdatedAt: now}); err != nil {
		t.Fatalf("reply with the first link: %v", err)
	}
	if _, _, err := repo.AddGuestMessage("three", models.GuestMessage{ID: "m1", Body: "Hi", CreatedAt: now}); err != nil {
		t.Fatalf("message with the newest link: %v", err)
	}
	if _, err := repo.AddInvitationLink("other", "i1", "four", false, now); !errors.Is(err, ErrNotFound) {
		t.Fatalf("link through another wedding error = %v", err)
	}
	if _, err := repo.AddInvitationLink("w1", "i1", "five", true, now); err != nil {
		t.Fatal(err)
	}
	for hash, want := range map[string]error{"one": ErrNotFound, "two": ErrNotFound, "three": ErrNotFound, "five": nil} {
		if _, _, err := repo.InvitationByHash(hash); !errors.Is(err, want) {
			t.Fatalf("link %s error = %v, want %v", hash, err, want)
		}
	}
}
