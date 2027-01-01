package api

import (
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"context"

	"weddinghub/backend/models"
	"weddinghub/backend/repository"
)

func decoded[T any](t *testing.T, body string) (value T) {
	t.Helper()
	if err := json.Unmarshal([]byte(body), &value); err != nil {
		t.Fatalf("%v in %s", err, body)
	}
	return value
}

// eachRepository runs a test against the in-memory store and PostgreSQL. It has its own database setting,
// because the repository tests empty theirs while these run.
func eachRepository(t *testing.T, run func(t *testing.T, handler http.Handler, suffix string)) {
	t.Run("memory", func(t *testing.T) { run(t, New(repository.NewMemoryRepository()), "") })
	dsn := os.Getenv("WEDDINGHUB_TEST_API_DATABASE_URL")
	if dsn == "" {
		return
	}
	t.Run("postgres", func(t *testing.T) {
		repo, err := repository.NewPostgresRepository(context.Background(), dsn)
		if err != nil {
			t.Fatal(err)
		}
		defer repo.Close()
		run(t, New(repo), time.Now().Format("150405.000000"))
	})
}

func sharingWedding(t *testing.T, handler http.Handler, name string) (owner, weddingID string) {
	t.Helper()
	slug := strings.ReplaceAll(name, ".", "-")
	owner = signupSession(t, handler, slug+"@example.com")
	return owner, clientWedding(t, handler, owner, slug)
}

func TestGuestsFillInTheSharedLink(t *testing.T) {
	eachRepository(t, func(t *testing.T, handler http.Handler, suffix string) {
		owner, _ := sharingWedding(t, handler, "shared-guests"+suffix)
		sharing := decoded[models.Sharing](t, expect(t, handler, 200, "POST", "/api/owner/shared-links", owner, "", `{"type":"guest","max_party_size":3,"ask_side":true}`))
		link := sharing.Links[0]
		join := "/api/join/" + link.Token
		expect(t, handler, 409, "POST", "/api/owner/shared-links", owner, "", `{"type":"guest","max_party_size":3}`)

		view := expect(t, handler, 200, "GET", join, "", "", "")
		for _, private := range []string{"whatsapp", `"invitations"`, `"guests"`} {
			if strings.Contains(view, private) {
				t.Fatalf("shared link shows %s: %s", private, view)
			}
		}
		for _, bad := range []string{
			`{"name":" ","phone":"08012345678","reply":"attending","party_size":1,"guest_side":"bride"}`,
			`{"name":"Ada","phone":"call me","reply":"attending","party_size":1,"guest_side":"bride"}`,
			`{"name":"Ada","phone":"08012345678","reply":"attending","party_size":4,"guest_side":"bride"}`,
			`{"name":"Ada","phone":"08012345678","reply":"","party_size":1,"guest_side":"bride"}`,
			`{"name":"Ada","phone":"08012345678","reply":"attending","party_size":1}`,
		} {
			expect(t, handler, 400, "POST", join, "", "", bad)
		}
		ada := decoded[joinResult](t, expect(t, handler, 201, "POST", join, "", "", `{"name":"Ada  Obi","phone":"+234 801 234 5678","reply":"attending","party_size":2,"guest_side":"bride","message":"So happy!"}`))
		if ada.State != "joined" {
			t.Fatalf("without approval a guest joins at once: %#v", ada)
		}
		expect(t, handler, 200, "GET", "/api/guest/"+ada.Token+"/dashboard", "", "", "")
		no := decoded[joinResult](t, expect(t, handler, 201, "POST", join, "", "", `{"name":"Ben","phone":"08012345679","reply":"not_attending","party_size":0,"guest_side":"groom"}`))
		expect(t, handler, 403, "GET", "/api/guest/"+no.Token+"/dashboard", "", "", "")
		decoded[joinResult](t, expect(t, handler, 201, "POST", join, "", "", `{"name":"Maya","phone":"08012345670","reply":"maybe","party_size":1,"guest_side":"groom"}`))

		wedding := decoded[models.Wedding](t, expect(t, handler, 200, "GET", "/api/owner/workspace", owner, "", ""))
		if len(wedding.Invitations) != 3 || wedding.Invitations[0].GuestName != "Ada Obi" || wedding.Invitations[0].Side != "bride" ||
			wedding.Invitations[0].MaxPartySize != 3 || wedding.Invitations[1].Status != models.InvitationDeclined || len(wedding.RSVPs) != 2 || len(wedding.GuestMessages) != 1 {
			t.Fatalf("guest list after replies = %#v %#v %#v", wedding.Invitations, wedding.RSVPs, wedding.GuestMessages)
		}

		// With approval on, nobody is listed or let in until the couple approves.
		update := func(body string) models.SharedLink {
			return decoded[models.Sharing](t, expect(t, handler, 200, "PUT", "/api/owner/shared-links/"+link.ID, owner, "", body)).Links[0]
		}
		update(`{"max_party_size":2,"needs_approval":true,"active":true}`)
		waiting := decoded[joinResult](t, expect(t, handler, 201, "POST", join, "", "", `{"name":"Chidi","phone":"08012345671","reply":"attending","party_size":2}`))
		if waiting.State != "waiting" || !strings.Contains(expect(t, handler, 200, "GET", "/api/join-status/"+waiting.Token, "", "", ""), "waiting") {
			t.Fatalf("approval state = %#v", waiting)
		}
		expect(t, handler, 404, "GET", "/api/guest/"+waiting.Token+"/dashboard", "", "", "")
		if dashboard := expect(t, handler, 200, "GET", "/api/dashboard", owner, "", ""); !strings.Contains(dashboard, `"waiting":{"guests":1,"committee":0}`) || !strings.Contains(dashboard, `"households":3`) {
			t.Fatalf("dashboard = %s", dashboard)
		}
		requests := decoded[models.Sharing](t, expect(t, handler, 200, "GET", "/api/owner/sharing", owner, "", "")).Requests
		approve := "/api/owner/join-requests/" + requests[0].ID + "/approve"
		stranger, _ := sharingWedding(t, handler, "shared-stranger"+suffix)
		expect(t, handler, 404, "POST", approve, stranger, "", "")
		expect(t, handler, 404, "PUT", "/api/owner/shared-links/"+link.ID, stranger, "", `{"max_party_size":2,"active":false}`)
		expect(t, handler, 200, "POST", approve, owner, "", "")
		expect(t, handler, 404, "POST", approve, owner, "", "")
		expect(t, handler, 200, "GET", "/api/guest/"+waiting.Token+"/dashboard", "", "", "")

		// Turning the link off or replacing it stops new replies, not the people already in.
		update(`{"max_party_size":2}`)
		expect(t, handler, 410, "GET", join, "", "", "")
		expect(t, handler, 410, "POST", join, "", "", `{"name":"Late","phone":"08012345672","reply":"attending","party_size":1}`)
		renewed := update(`{"max_party_size":2,"active":true,"new_token":true}`)
		expect(t, handler, 404, "GET", join, "", "", "")
		expect(t, handler, 200, "GET", "/api/join/"+renewed.Token, "", "", "")
		expect(t, handler, 200, "GET", "/api/guest/"+waiting.Token+"/dashboard", "", "", "")
	})
}

func TestCommitteeWaitsForApprovalAndOnlyThenSeesTheWhatsAppGroup(t *testing.T) {
	eachRepository(t, func(t *testing.T, handler http.Handler, suffix string) {
		owner, weddingID := sharingWedding(t, handler, "shared-team"+suffix)
		const group = "https://chat.whatsapp.com/AbCdEf1234567890"
		for _, bad := range []string{"https://example.com/AbCdEf1234567890", "https://evilchat.whatsapp.com.example/abc", "javascript:alert(1)"} {
			expect(t, handler, 400, "PUT", "/api/owner/whatsapp-group", owner, "", `{"link":"`+bad+`"}`)
		}
		saved := expect(t, handler, 200, "PUT", "/api/owner/whatsapp-group", owner, "", `{"link":"Join my group: `+group+`?mode=ac_t"}`)
		if got := decoded[models.Sharing](t, saved).WhatsAppGroup; got != group {
			t.Fatalf("group = %q", got)
		}
		expect(t, handler, 400, "POST", "/api/owner/shared-links", owner, "", `{"type":"committee"}`)
		sharing := decoded[models.Sharing](t, expect(t, handler, 200, "POST", "/api/owner/shared-links", owner, "", `{"type":"committee","committee_title":"Decoration"}`))
		expect(t, handler, 409, "POST", "/api/owner/shared-links", owner, "", `{"type":"committee","committee_title":"decoration"}`)
		join := "/api/join/" + sharing.Links[0].Token
		if view := expect(t, handler, 200, "GET", join, "", "", ""); !strings.Contains(view, "Decoration") || strings.Contains(view, "whatsapp") {
			t.Fatalf("committee link view = %s", view)
		}
		joined := decoded[joinResult](t, expect(t, handler, 201, "POST", join, "", "", `{"name":"Dami","phone":"08012345678"}`))
		workspace := "/api/weddings/" + weddingID + "/committee/dashboard"
		if joined.State != "waiting" || strings.Contains(expect(t, handler, 403, "GET", workspace, joined.Token, "", ""), group) {
			t.Fatalf("a committee member got in before approval: %#v", joined)
		}
		requests := decoded[models.Sharing](t, expect(t, handler, 200, "GET", "/api/owner/sharing", owner, "", "")).Requests
		expect(t, handler, 200, "POST", "/api/owner/join-requests/"+requests[0].ID+"/approve", owner, "", "")
		if view := expect(t, handler, 200, "GET", workspace, joined.Token, "", ""); !strings.Contains(view, group) || !strings.Contains(view, `"title":"Decoration"`) {
			t.Fatalf("approved member's workspace = %s", view)
		}

		// Editing the wedding keeps the group link, and a guest never receives it.
		expect(t, handler, 200, "PUT", "/api/owner/workspace", owner, "", `{"partner_one":"A","partner_two":"B","title":"A & B","status":"published"}`)
		guest := decoded[invitationCreated](t, expect(t, handler, 201, "POST", "/api/owner/invitations", owner, "", `{"type":"guest","guest_name":"Gigi","max_party_size":1}`))
		pages := expect(t, handler, 200, "GET", "/api/invitations/"+guest.Token, "", "", "") +
			expect(t, handler, 200, "POST", "/api/invitations/"+guest.Token+"/accept", "", "", "") +
			expect(t, handler, 200, "GET", "/api/guest/"+guest.Token+"/dashboard", "", "", "")
		if strings.Contains(strings.ToLower(pages), "whatsapp") {
			t.Fatalf("a guest can see the group link: %s", pages)
		}
		if got := decoded[models.Sharing](t, expect(t, handler, 200, "GET", "/api/owner/sharing", owner, "", "")).WhatsAppGroup; got != group {
			t.Fatalf("group after an edit = %q", got)
		}
		declined := decoded[joinResult](t, expect(t, handler, 201, "POST", join, "", "", `{"name":"Eve","phone":"08012345670"}`))
		requests = decoded[models.Sharing](t, expect(t, handler, 200, "GET", "/api/owner/sharing", owner, "", "")).Requests
		expect(t, handler, 200, "DELETE", "/api/owner/join-requests/"+requests[0].ID, owner, "", "")
		expect(t, handler, 404, "GET", "/api/join-status/"+declined.Token, "", "", "")
	})
}
