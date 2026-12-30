package api

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"weddinghub/backend/models"
	"weddinghub/backend/repository"
)

func TestOwnerTimeZone(t *testing.T) {
	handler := New(repository.NewMemoryRepository())
	token := coupleSignup(t, handler, "ada@example.com")
	expect(t, handler, 201, "POST", "/api/weddings", token, "",
		`{"slug":"a-b","title":"A & B","partner_one":"A","partner_two":"B","status":"published","time_zone":"Not/AZone",
		"events":[{"name":"Ceremony","starts_at":"2027-01-15T13:00:00Z","ends_at":"2027-01-15T15:00:00Z","status":"published"},
		{"name":"Picnic","starts_at":"2027-07-15T13:00:00Z","status":"published"}]}`)
	workspace := func() models.Wedding {
		var wedding models.Wedding
		if err := json.Unmarshal([]byte(expect(t, handler, 200, "GET", "/api/owner/workspace", token, "", "")), &wedding); err != nil {
			t.Fatal(err)
		}
		return wedding
	}
	if zone := workspace().TimeZone; zone != "" {
		t.Fatalf("an unknown zone was stored: %q", zone)
	}
	expect(t, handler, 401, "PUT", "/api/owner/time-zone", "", "", `{"time_zone":"Africa/Lagos"}`)
	for _, bad := range []string{"", "Local", "../etc", "Mars/Base"} {
		expect(t, handler, 400, "PUT", "/api/owner/time-zone", token, "", `{"time_zone":"`+bad+`"}`)
	}
	expect(t, handler, 200, "PUT", "/api/owner/time-zone", token, "", `{"time_zone":"Africa/Lagos"}`)
	if got := expect(t, handler, 200, "PUT", "/api/owner/time-zone", token, "", `{"time_zone":"Asia/Tokyo"}`); !strings.Contains(got, "Africa/Lagos") {
		t.Fatalf("a recorded zone was replaced: %s", got)
	}

	at := func(want string, got time.Time) {
		t.Helper()
		if got.UTC().Format(time.RFC3339) != want {
			t.Errorf("event at %s, want %s", got.UTC().Format(time.RFC3339), want)
		}
	}
	names := `"partner_one":"A","partner_two":"B","status":"published"`
	expect(t, handler, 200, "PUT", "/api/owner/workspace", token, "", `{`+names+`}`)
	saved := workspace()
	if saved.TimeZone != "Africa/Lagos" {
		t.Fatalf("a save without a zone changed it to %q", saved.TimeZone)
	}
	at("2027-01-15T13:00:00Z", saved.Events[0].StartsAt)

	// 2 pm in Lagos becomes 2 pm in New York, in winter and in summer.
	expect(t, handler, 200, "PUT", "/api/owner/workspace", token, "", `{`+names+`,"time_zone":"America/New_York"}`)
	saved = workspace()
	at("2027-01-15T19:00:00Z", saved.Events[0].StartsAt)
	at("2027-01-15T21:00:00Z", *saved.Events[0].EndsAt)
	at("2027-07-15T18:00:00Z", saved.Events[1].StartsAt)
	expect(t, handler, 400, "PUT", "/api/owner/workspace", token, "", `{`+names+`,"time_zone":"Mars/Base"}`)
	// Pages opened before the change still hold Lagos times. Neither may undo the new details.
	expect(t, handler, 200, "PUT", "/api/owner/workspace?edited=design", token, "", `{"partner_one":"Old","date":"2027-01-15T10:00:00Z","time_zone":"Africa/Lagos","template_id":"rose"}`)
	expect(t, handler, 200, "PUT", "/api/owner/workspace?edited=events", token, "", `{"partner_one":"Old","time_zone":"Africa/Lagos","events":[{"name":"Dinner","starts_at":"2027-01-15T18:00:00Z","status":"published"}]}`)
	saved = workspace()
	if saved.PartnerOne != "A" || saved.Date != nil || saved.TimeZone != "America/New_York" || saved.TemplateID != "rose" || len(saved.Events) != 1 {
		t.Errorf("an older page undid newer details: %+v", saved)
	}
	at("2027-01-16T00:00:00Z", saved.Events[0].StartsAt)
	expect(t, handler, 400, "PUT", "/api/owner/workspace?edited=everything", token, "", `{}`)
	if got := expect(t, handler, 200, "GET", "/api/dashboard", token, "", ""); !strings.Contains(got, `"timeZone":"America/New_York"`) {
		t.Errorf("the dashboard does not name the zone: %s", got)
	}
}
