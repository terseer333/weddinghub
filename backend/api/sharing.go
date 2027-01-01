package api

import (
	"encoding/base64"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"weddinghub/backend/models"
	"weddinghub/backend/repository"
)

// joinLimiter slows down one address filling in a shared form again and again. The limit is high
// because mobile networks put many phones behind one address.
type joinLimiter struct {
	mu      sync.Mutex
	entries map[string]resetLimitEntry
}

const (
	joinLimit       = 200
	joinLimitWindow = time.Hour
)

func (l *joinLimiter) allow(key string, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	for other, entry := range l.entries {
		if now.Sub(entry.started) >= joinLimitWindow {
			delete(l.entries, other)
		}
	}
	entry, ok := l.entries[key]
	if !ok {
		entry.started = now
	}
	entry.count++
	l.entries[key] = entry
	return entry.count <= joinLimit
}

// joinView is what anyone holding a shared link may see: enough for the invitation and its form.
type joinView struct {
	Type           models.InvitationType `json:"type"`
	CommitteeTitle string                `json:"committee_title,omitempty"`
	MaxPartySize   int                   `json:"max_party_size"`
	NeedsApproval  bool                  `json:"needs_approval"`
	AskSide        bool                  `json:"ask_side"`
	Wedding        publicWedding         `json:"wedding"`
}

// sharedLink resolves the shared link in the path, or writes why it cannot be used.
func (a *API) sharedLink(w http.ResponseWriter, r *http.Request) (models.Wedding, models.SharedLink, bool) {
	token := r.PathValue("link")
	if decoded, err := base64.RawURLEncoding.DecodeString(token); err != nil || len(decoded) != 16 {
		writeError(w, http.StatusNotFound, "resource not found")
		return models.Wedding{}, models.SharedLink{}, false
	}
	wedding, link, err := a.repo.SharedLinkByToken(token)
	if err != nil {
		writeRepositoryError(w, err)
		return wedding, link, false
	}
	if wedding.Status == models.StatusHidden {
		writeError(w, http.StatusNotFound, "resource not found")
		return wedding, link, false
	}
	if !link.Active {
		writeError(w, http.StatusGone, "this link has been turned off")
		return wedding, link, false
	}
	return wedding, link, true
}

func (a *API) getJoin(w http.ResponseWriter, r *http.Request) {
	wedding, link, ok := a.sharedLink(w, r)
	if !ok {
		return
	}
	view := joinView{Type: link.Type, CommitteeTitle: link.CommitteeTitle, MaxPartySize: link.MaxPartySize, NeedsApproval: link.NeedsApproval, AskSide: link.AskSide}
	shown := models.Wedding{PartnerOne: wedding.PartnerOne, PartnerTwo: wedding.PartnerTwo, Title: wedding.Title, Date: wedding.Date, TimeZone: wedding.TimeZone}
	if link.Type == models.InvitationGuest {
		shown.Venue, shown.Address, shown.City, shown.State, shown.Country = wedding.Venue, wedding.Address, wedding.City, wedding.State, wedding.Country
		shown.Message, shown.Verse, shown.DressCode = wedding.Message, wedding.Verse, wedding.DressCode
		shown.TemplateID, shown.CardConfig = wedding.TemplateID, wedding.CardConfig
		// The card prints where the reception is. The rest of the schedule is for the guest page.
		for _, event := range wedding.Events {
			if event.Status == models.StatusPublished && strings.Contains(strings.ToLower(event.Name), "reception") {
				shown.Events = append(shown.Events, models.Event{Name: event.Name, Venue: event.Venue, StartsAt: event.StartsAt, Status: event.Status})
			}
		}
	}
	view.Wedding = publishedWedding(shown)
	writeJSON(w, http.StatusOK, view)
}

type joinInput struct {
	Name      string            `json:"name"`
	Phone     string            `json:"phone"`
	Email     string            `json:"email"`
	Reply     models.RSVPStatus `json:"reply"`
	PartySize int               `json:"party_size"`
	Side      string            `json:"guest_side"`
	Message   string            `json:"message"`
}

type joinResult struct {
	Token string `json:"token,omitempty"`
	// State is "waiting" until the couple approves, then "joined".
	State string                `json:"state"`
	Type  models.InvitationType `json:"type"`
	Reply models.RSVPStatus     `json:"reply,omitempty"`
}

// plausiblePhone accepts the ways people write phone numbers, in any country.
func plausiblePhone(value string) bool {
	digits := 0
	for _, char := range value {
		switch {
		case unicode.IsDigit(char):
			digits++
		case !strings.ContainsRune("+-(). ", char):
			return false
		}
	}
	return digits >= 7 && digits <= 15 && len(value) <= 40
}

func (a *API) submitJoin(w http.ResponseWriter, r *http.Request) {
	wedding, link, ok := a.sharedLink(w, r)
	if !ok {
		return
	}
	var input joinInput
	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	request := models.JoinRequest{
		WeddingID: wedding.ID, Type: link.Type, CommitteeTitle: link.CommitteeTitle, MaxPartySize: 1,
		Name: strings.Join(strings.Fields(input.Name), " "), Phone: strings.TrimSpace(input.Phone), Email: strings.TrimSpace(input.Email), CreatedAt: a.now(),
	}
	if request.Name == "" || !ownerTextLength(request.Name, 160) {
		writeError(w, http.StatusBadRequest, "Please enter your full name.")
		return
	}
	if !plausiblePhone(request.Phone) {
		writeError(w, http.StatusBadRequest, "Please enter a valid phone number.")
		return
	}
	if request.Email != "" && (!validEmail(request.Email) || !ownerTextLength(request.Email, 254)) {
		writeError(w, http.StatusBadRequest, "Please check your email address, or leave it blank.")
		return
	}
	if link.Type == models.InvitationGuest {
		request.Reply, request.PartySize, request.MaxPartySize, request.Message = input.Reply, input.PartySize, link.MaxPartySize, strings.TrimSpace(input.Message)
		switch request.Reply {
		case models.RSVPAttending, models.RSVPMaybe:
			if request.PartySize < 1 || request.PartySize > link.MaxPartySize {
				writeError(w, http.StatusBadRequest, "Please choose how many people are coming.")
				return
			}
		case models.RSVPNotAttending:
			request.PartySize = 0
		default:
			writeError(w, http.StatusBadRequest, "Please say whether you are coming.")
			return
		}
		if utf8.RuneCountInString(request.Message) > maxGuestMessageLength {
			writeError(w, http.StatusBadRequest, "Please keep your message under 2,000 characters.")
			return
		}
		if link.AskSide {
			if input.Side != "bride" && input.Side != "groom" {
				writeError(w, http.StatusBadRequest, "Please choose whose guest you are.")
				return
			}
			request.Side = input.Side
		}
	}
	if !a.joinLimiter.allow(link.ID+" "+clientAddress(r), a.now()) {
		writeError(w, http.StatusTooManyRequests, "Too many replies came from your network. Please try again in an hour.")
		return
	}
	token, hash, err := models.NewOpaqueToken()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not save this reply")
		return
	}
	if request.ID = mustID(w); request.ID == "" {
		return
	}
	request.TokenHash = hash
	result := joinResult{Token: token, State: "joined", Type: link.Type, Reply: request.Reply}
	if link.NeedsApproval || link.Type == models.InvitationCommittee {
		result.State = "waiting"
		err = a.repo.AddJoinRequest(request)
	} else {
		_, err = a.repo.Admit(request, a.now())
	}
	if errors.Is(err, repository.ErrFull) {
		writeError(w, http.StatusTooManyRequests, "This wedding cannot take more replies online. Please contact the couple.")
		return
	}
	if err != nil {
		writeRepositoryError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, result)
}

// joinStatus tells someone who filled in a form whether they have been let in yet.
func (a *API) joinStatus(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	if !validToken(token) {
		writeError(w, http.StatusNotFound, "resource not found")
		return
	}
	request, err := a.repo.JoinRequestByHash(models.HashToken(token))
	if err == nil {
		writeJSON(w, http.StatusOK, joinResult{State: "waiting", Type: request.Type, Reply: request.Reply})
		return
	}
	if !errors.Is(err, repository.ErrNotFound) {
		writeRepositoryError(w, err)
		return
	}
	_, invitation, err := a.invitation(token)
	if err != nil {
		writeRepositoryError(w, err)
		return
	}
	result := joinResult{State: "joined", Type: invitation.Type.Normalized()}
	if invitation.Status == models.InvitationDeclined {
		result.Reply = models.RSVPNotAttending
	}
	writeJSON(w, http.StatusOK, result)
}

// writeSharing answers every change with the whole, current state, so the page never has to guess it.
func (a *API) writeSharing(w http.ResponseWriter, weddingID string, err error) {
	var sharing models.Sharing
	if err == nil {
		sharing, err = a.repo.Sharing(weddingID)
	}
	if err != nil {
		writeRepositoryError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, sharing)
}

func (a *API) ownerSharing(w http.ResponseWriter, r *http.Request) {
	if _, wedding, ok := a.ownerWedding(w, r); ok {
		a.writeSharing(w, wedding.ID, nil)
	}
}

type sharedLinkInput struct {
	Type           models.InvitationType `json:"type"`
	CommitteeTitle string                `json:"committee_title"`
	MaxPartySize   int                   `json:"max_party_size"`
	NeedsApproval  bool                  `json:"needs_approval"`
	AskSide        bool                  `json:"ask_side"`
	Active         bool                  `json:"active"`
	// NewToken replaces the address, so the one already shared stops working.
	NewToken bool `json:"new_token"`
}

func (input sharedLinkInput) apply(link *models.SharedLink) error {
	link.Active = input.Active
	if link.Type == models.InvitationCommittee {
		link.MaxPartySize, link.NeedsApproval = 1, true
		return nil
	}
	if input.MaxPartySize < 1 || input.MaxPartySize > 20 {
		return errors.New("max_party_size must be between 1 and 20")
	}
	link.MaxPartySize, link.NeedsApproval, link.AskSide = input.MaxPartySize, input.NeedsApproval, input.AskSide
	return nil
}

func (a *API) createSharedLink(w http.ResponseWriter, r *http.Request) {
	_, wedding, ok := a.ownerWedding(w, r)
	if !ok {
		return
	}
	var input sharedLinkInput
	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	title := strings.Join(strings.Fields(input.CommitteeTitle), " ")
	if input.Type == models.InvitationGuest {
		title = ""
	} else if input.Type != models.InvitationCommittee || title == "" || !ownerTextLength(title, 100) {
		writeError(w, http.StatusBadRequest, "a committee link needs a role of at most 100 characters")
		return
	}
	link := models.SharedLink{WeddingID: wedding.ID, Type: input.Type, CommitteeTitle: title, CreatedAt: a.now()}
	input.Active = true
	err := input.apply(&link)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if link.ID = mustID(w); link.ID == "" {
		return
	}
	if link.Token, err = models.NewSharedToken(); err == nil {
		err = a.repo.SaveSharedLink(link)
	}
	if errors.Is(err, repository.ErrConflict) {
		writeError(w, http.StatusConflict, "You already have a link for this. Refresh the page to see it.")
		return
	}
	a.writeSharing(w, wedding.ID, err)
}

func (a *API) updateSharedLink(w http.ResponseWriter, r *http.Request) {
	_, wedding, ok := a.ownerWedding(w, r)
	if !ok {
		return
	}
	var input sharedLinkInput
	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	sharing, err := a.repo.Sharing(wedding.ID)
	if err != nil {
		writeRepositoryError(w, err)
		return
	}
	for _, link := range sharing.Links {
		if link.ID != r.PathValue("linkID") {
			continue
		}
		link.WeddingID = wedding.ID
		if err := input.apply(&link); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		if input.NewToken {
			link.Token, err = models.NewSharedToken()
		}
		if err == nil {
			err = a.repo.SaveSharedLink(link)
		}
		a.writeSharing(w, wedding.ID, err)
		return
	}
	writeError(w, http.StatusNotFound, "link not found")
}

func (a *API) deleteSharedLink(w http.ResponseWriter, r *http.Request) {
	if _, wedding, ok := a.ownerWedding(w, r); ok {
		a.writeSharing(w, wedding.ID, a.repo.DeleteSharedLink(wedding.ID, r.PathValue("linkID")))
	}
}

func (a *API) approveJoinRequest(w http.ResponseWriter, r *http.Request) {
	if _, wedding, ok := a.ownerWedding(w, r); ok {
		_, err := a.repo.ApproveJoinRequest(wedding.ID, r.PathValue("requestID"), a.now())
		a.writeSharing(w, wedding.ID, err)
	}
}

func (a *API) declineJoinRequest(w http.ResponseWriter, r *http.Request) {
	if _, wedding, ok := a.ownerWedding(w, r); ok {
		a.writeSharing(w, wedding.ID, a.repo.DeleteJoinRequest(wedding.ID, r.PathValue("requestID")))
	}
}

// whatsAppGroupCode finds the invite code in a group link, or in the whole message WhatsApp copies.
var whatsAppGroupCode = regexp.MustCompile(`(?i)(?:^|[\s/])chat\.whatsapp\.com/(?:invite/)?([A-Za-z0-9_-]{10,64})`)

func (a *API) setWhatsAppGroup(w http.ResponseWriter, r *http.Request) {
	_, wedding, ok := a.ownerWedding(w, r)
	if !ok {
		return
	}
	var input struct {
		Link string `json:"link"`
	}
	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	link := ""
	if strings.TrimSpace(input.Link) != "" {
		found := whatsAppGroupCode.FindStringSubmatch(input.Link)
		if found == nil {
			writeError(w, http.StatusBadRequest, "That is not a WhatsApp group link. It should start with https://chat.whatsapp.com/")
			return
		}
		link = "https://chat.whatsapp.com/" + found[1]
	}
	a.writeSharing(w, wedding.ID, a.repo.SetWhatsAppGroup(wedding.ID, link))
}
