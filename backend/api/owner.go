package api

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"strings"

	"weddinghub/backend/models"
	"weddinghub/backend/repository"
)

// weddingHeader names the wedding a planner is working on. Accounts with one wedding never need it.
const weddingHeader = "X-Wedding-ID"

// ownerWedding resolves the wedding an owner request is about: the one named by X-Wedding-ID, or
// the account's first wedding when the header is absent. A wedding the account does not administer
// is refused rather than replaced, so an edit can never land on a different couple's wedding.
func (a *API) ownerWedding(w http.ResponseWriter, r *http.Request) (models.User, models.Wedding, bool) {
	user, ok := a.requireUser(w, r)
	if !ok {
		return models.User{}, models.Wedding{}, false
	}
	if selected := strings.TrimSpace(r.Header.Get(weddingHeader)); selected != "" {
		if !a.repo.IsWeddingAdmin(selected, user.ID) {
			writeError(w, http.StatusForbidden, "this account does not manage that wedding")
			return models.User{}, models.Wedding{}, false
		}
		wedding, err := a.repo.GetWedding(selected)
		if err != nil {
			writeRepositoryError(w, err)
			return models.User{}, models.Wedding{}, false
		}
		return user, wedding, true
	}
	weddings := a.repo.WeddingsForUser(user.ID)
	if len(weddings) == 0 {
		writeError(w, http.StatusNotFound, "no wedding is linked to this account")
		return models.User{}, models.Wedding{}, false
	}
	return user, weddings[0], true
}

// ownerWorkspaceResponse is the wedding plus a version for each of its photos, in the same order.
type ownerWorkspaceResponse struct {
	models.Wedding
	PhotoVersions []string `json:"photo_versions"`
}

// withoutKnownPhotos leaves out the content of photos the browser says it already holds. Photos are
// stored inside the wedding and can add megabytes to every page.
func withoutKnownPhotos(wedding models.Wedding, known string) ownerWorkspaceResponse {
	held := make(map[string]bool)
	for _, version := range strings.Split(known, ",") {
		held[version] = true
	}
	response := ownerWorkspaceResponse{Wedding: wedding, PhotoVersions: make([]string, len(wedding.Photos))}
	response.Photos = append([]models.Photo{}, wedding.Photos...)
	for i := range response.Photos {
		sum := sha256.Sum256([]byte(response.Photos[i].URL))
		version := hex.EncodeToString(sum[:8])
		response.PhotoVersions[i] = version
		if held[version] {
			response.Photos[i].URL = ""
		}
	}
	return response
}

func (a *API) ownerWorkspace(w http.ResponseWriter, r *http.Request) {
	_, wedding, ok := a.ownerWedding(w, r)
	if !ok {
		return
	}
	if wedding.Admins == nil {
		wedding.Admins = []models.Admin{}
	}
	if wedding.Guests == nil {
		wedding.Guests = []models.Guest{}
	}
	if wedding.CommitteeMembers == nil {
		wedding.CommitteeMembers = []models.CommitteeMember{}
	}
	if wedding.CommitteeRoles == nil {
		wedding.CommitteeRoles = []models.CommitteeRole{}
	}
	if wedding.Invitations == nil {
		wedding.Invitations = []models.Invitation{}
	}
	if wedding.Events == nil {
		wedding.Events = []models.Event{}
	}
	if wedding.Photos == nil {
		wedding.Photos = []models.Photo{}
	}
	if wedding.StorySections == nil {
		wedding.StorySections = []models.StorySection{}
	}
	if wedding.Announcements == nil {
		wedding.Announcements = []models.Announcement{}
	}
	if wedding.PlanningTasks == nil {
		wedding.PlanningTasks = []models.PlanningTask{}
	}
	if wedding.CommitteeChat == nil {
		wedding.CommitteeChat = []models.CommitteeMessage{}
	}
	if wedding.RSVPs == nil {
		wedding.RSVPs = []models.RSVP{}
	}
	if wedding.GuestMessages == nil {
		wedding.GuestMessages = []models.GuestMessage{}
	}
	if query := r.URL.Query(); query.Has("photos") {
		writeJSON(w, http.StatusOK, withoutKnownPhotos(wedding, query.Get("photos")))
		return
	}
	writeJSON(w, http.StatusOK, wedding)
}

func (a *API) updateOwnerWorkspace(w http.ResponseWriter, r *http.Request) {
	user, current, ok := a.ownerWedding(w, r)
	if !ok {
		return
	}
	var input models.Wedding
	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	// A planner may have two weddings open in different tabs. Details loaded from one of their
	// weddings must not overwrite another.
	if input.ID != "" && input.ID != current.ID && a.repo.IsWeddingAdmin(input.ID, user.ID) {
		writeError(w, http.StatusConflict, "these details belong to a different wedding; reload the page and try again")
		return
	}
	if edited := r.URL.Query().Get("edited"); edited != "" {
		merged, err := mergeEdited(edited, input, current)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		input = merged
	}
	input.ID = current.ID
	input.Slug = current.Slug
	input.AdminTokenHash = current.AdminTokenHash
	input.CreatedAt = current.CreatedAt
	input.Admins = current.Admins
	input.Guests = current.Guests
	input.CommitteeMembers = current.CommitteeMembers
	input.CommitteeRoles = current.CommitteeRoles
	input.Invitations = current.Invitations
	input.PlanningTasks = current.PlanningTasks
	input.CommitteeChat = current.CommitteeChat
	input.RSVPs = current.RSVPs
	input.GuestMessages = current.GuestMessages
	if input.Events == nil {
		input.Events = current.Events
		if input.TimeZone != "" && current.TimeZone != "" && input.TimeZone != current.TimeZone {
			moved, err := moveEvents(current.Events, current.TimeZone, input.TimeZone)
			if err != nil {
				writeError(w, http.StatusBadRequest, err.Error())
				return
			}
			input.Events = moved
		}
	}
	if input.Photos == nil {
		input.Photos = current.Photos
	}
	if input.StorySections == nil {
		input.StorySections = current.StorySections
	}
	if input.Announcements == nil {
		input.Announcements = current.Announcements
	}
	a.dateAnnouncements(input.Announcements, current.Announcements)
	input.PartnerOne = strings.TrimSpace(input.PartnerOne)
	input.PartnerTwo = strings.TrimSpace(input.PartnerTwo)
	input.Title = strings.TrimSpace(input.PartnerOne + " & " + input.PartnerTwo)
	if input.Title == "&" {
		writeError(w, http.StatusBadRequest, "both couple names are required")
		return
	}
	input.UpdatedAt = a.now()
	if err := prepareWedding(&input); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	updated, err := a.repo.UpdateWedding(input)
	if err != nil {
		if err == repository.ErrNotFound {
			writeError(w, http.StatusNotFound, "wedding not found")
			return
		}
		writeRepositoryError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

// mergeEdited changes one part of the current wedding, so a page opened earlier cannot undo details
// saved somewhere else since.
func mergeEdited(edited string, input, current models.Wedding) (models.Wedding, error) {
	merged := current
	switch edited {
	case "design":
		merged.TemplateID, merged.CardConfig = input.TemplateID, input.CardConfig
	case "story_sections":
		merged.StorySections = input.StorySections
	case "announcements":
		merged.Announcements = input.Announcements
	case "events":
		merged.Events = input.Events
		// The page may have been opened before the time zone was corrected.
		if input.TimeZone != "" && current.TimeZone != "" && input.TimeZone != current.TimeZone {
			moved, err := moveEvents(input.Events, input.TimeZone, current.TimeZone)
			merged.Events = moved
			return merged, err
		}
	default:
		return merged, errors.New("edited must be design, events, story_sections, or announcements")
	}
	return merged, nil
}

// dateAnnouncements records when each announcement was written and when it was published.
func (a *API) dateAnnouncements(items, current []models.Announcement) {
	before := make(map[string]models.Announcement, len(current))
	for _, item := range current {
		before[item.ID] = item
	}
	now := a.now()
	for i := range items {
		item := &items[i]
		previous, known := before[item.ID]
		if !known && item.CreatedAt.IsZero() {
			item.CreatedAt = now
		}
		if item.Status == models.StatusPublished && previous.Status != models.StatusPublished {
			item.PublishedAt = &now
		}
	}
}
