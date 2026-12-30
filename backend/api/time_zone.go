package api

import (
	"errors"
	"net/http"
	"strings"
	"time"
	_ "time/tzdata" // Hosting machines may have no time zone list of their own.

	"weddinghub/backend/models"
)

var errTimeZone = errors.New("time zone must be a place name such as Africa/Lagos")

func loadTimeZone(name string) (*time.Location, error) {
	if name == "" || name == "Local" || len(name) > 64 {
		return nil, errTimeZone
	}
	zone, err := time.LoadLocation(name)
	if err != nil {
		return nil, errTimeZone
	}
	return zone, nil
}

// recordOwnerTimeZone stores the time zone of the owner's browser for a wedding that has none yet.
// Saved times were typed in that zone, so they keep reading as they were typed. A zone that is
// already recorded is never replaced here; the answer always carries the one in force.
func (a *API) recordOwnerTimeZone(w http.ResponseWriter, r *http.Request) {
	_, wedding, ok := a.ownerWedding(w, r)
	if !ok {
		return
	}
	var input struct {
		TimeZone string `json:"time_zone"`
	}
	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	name := strings.TrimSpace(input.TimeZone)
	if _, err := loadTimeZone(name); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	current, err := a.repo.RecordTimeZone(wedding.ID, name)
	if err != nil {
		writeRepositoryError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"time_zone": current})
}

// moveEvents keeps every event at the same time of day when the venue's time zone is corrected: a
// ceremony at 2 pm stays at 2 pm.
func moveEvents(events []models.Event, from, to string) ([]models.Event, error) {
	oldZone, err := loadTimeZone(from)
	if err != nil {
		return nil, err
	}
	newZone, err := loadTimeZone(to)
	if err != nil {
		return nil, err
	}
	move := func(at time.Time) time.Time {
		at = at.In(oldZone)
		return time.Date(at.Year(), at.Month(), at.Day(), at.Hour(), at.Minute(), at.Second(), at.Nanosecond(), newZone).UTC()
	}
	moved := append([]models.Event(nil), events...)
	for i := range moved {
		moved[i].StartsAt = move(moved[i].StartsAt)
		if moved[i].EndsAt != nil {
			ends := move(*moved[i].EndsAt)
			moved[i].EndsAt = &ends
		}
	}
	return moved, nil
}
