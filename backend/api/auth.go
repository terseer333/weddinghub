package api

import (
	"crypto/subtle"
	"errors"
	"net/http"
	"strings"

	"weddinghub/backend/models"
	"weddinghub/backend/repository"
)

// actor is the authenticated caller resolved for a single wedding. Roles are wedding-scoped:
// the same person can be a committee member for one wedding and a guest for another, so an
// actor is only ever produced together with the wedding it applies to.
type actor struct {
	Role         models.Role
	WeddingID    string
	InvitationID string
	MemberID     string
	Name         string
}

func (a actor) isAdmin() bool { return a.Role == models.RoleAdmin }

// canReadCommittee reports whether the actor may see private planning content.
// Guests never satisfy this, which is what keeps committee data out of guest responses.
func (a actor) canReadCommittee() bool {
	return a.Role == models.RoleAdmin || a.Role == models.RoleCommitteeMember
}

// bearerToken extracts a capability token from the Authorization header.
func bearerToken(r *http.Request) string {
	header := r.Header.Get("Authorization")
	if len(header) < 7 || !strings.EqualFold(header[:7], "Bearer ") {
		return ""
	}
	return strings.TrimSpace(header[7:])
}

func constantTimeMatch(a, b string) bool {
	return a != "" && len(a) == len(b) && subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1
}

// requireAdmin authenticates a wedding administrator for weddingID.
// Administration always requires the wedding's admin capability token; a wedding without an
// admin token hash cannot be administered at all rather than falling open.
func (a *API) requireAdmin(w http.ResponseWriter, r *http.Request, weddingID string) (models.Wedding, bool) {
	token := bearerToken(r)
	if token == "" || !validToken(token) {
		writeUnauthorized(w)
		return models.Wedding{}, false
	}
	wedding, err := a.repo.GetWedding(weddingID)
	if err != nil {
		writeRepositoryError(w, err)
		return models.Wedding{}, false
	}
	if constantTimeMatch(wedding.AdminTokenHash, models.HashToken(token)) {
		return wedding, true
	}
	// A signed-in account that administers this wedding needs no browser-local token; this is
	// how an owner keeps administering after signing in on a new browser or device.
	if user, ok := a.sessionUser(token); ok && a.repo.IsWeddingAdmin(weddingID, user.ID) {
		return wedding, true
	}
	writeError(w, http.StatusForbidden, "wedding administration requires this wedding's admin token")
	return models.Wedding{}, false
}

// requireCommittee authenticates an admin or an accepted committee member of weddingID.
// Guest invitation tokens are rejected here, so committee routes are protected by the backend
// regardless of what the frontend chooses to display.
func (a *API) requireCommittee(w http.ResponseWriter, r *http.Request, weddingID string) (models.Wedding, actor, bool) {
	token := bearerToken(r)
	if token == "" || !validToken(token) {
		writeUnauthorized(w)
		return models.Wedding{}, actor{}, false
	}
	hash := models.HashToken(token)
	inviteWedding, invitation, err := a.repo.InvitationByHash(hash)
	if err == nil {
		if inviteWedding.ID != weddingID || invitation.Type.Normalized() != models.InvitationCommittee {
			writeError(w, http.StatusForbidden, "committee access requires an accepted committee invitation for this wedding")
			return models.Wedding{}, actor{}, false
		}
		if invitation.Status != models.InvitationAccepted {
			writeError(w, http.StatusForbidden, "accept your committee invitation to use the planning workspace")
			return models.Wedding{}, actor{}, false
		}
		resolved := actor{Role: models.RoleCommitteeMember, WeddingID: inviteWedding.ID, InvitationID: invitation.ID, Name: invitation.GuestName}
		for _, member := range inviteWedding.CommitteeMembers {
			if member.InvitationID == invitation.ID {
				resolved.MemberID = member.ID
				if strings.TrimSpace(member.Name) != "" {
					resolved.Name = member.Name
				}
				break
			}
		}
		return inviteWedding, resolved, true
	}
	if !errors.Is(err, repository.ErrNotFound) {
		writeRepositoryError(w, err)
		return models.Wedding{}, actor{}, false
	}

	// Admin tokens and sessions are not invitation records, so resolve the wedding
	// only on this less common path. Committee invitation lookups already returned
	// the full wedding aggregate and can authorize in one database read.
	wedding, err := a.repo.GetWedding(weddingID)
	if err != nil {
		writeRepositoryError(w, err)
		return models.Wedding{}, actor{}, false
	}
	if constantTimeMatch(wedding.AdminTokenHash, hash) {
		return wedding, actor{Role: models.RoleAdmin, WeddingID: wedding.ID, Name: weddingAdminName(wedding)}, true
	}
	if user, ok := a.sessionUser(token); ok && a.repo.IsWeddingAdmin(weddingID, user.ID) {
		return wedding, actor{Role: models.RoleAdmin, WeddingID: wedding.ID, Name: weddingAdminName(wedding)}, true
	}
	writeError(w, http.StatusForbidden, "committee access requires an accepted committee invitation for this wedding")
	return models.Wedding{}, actor{}, false
}

// sessionUser resolves a browser session token to its account without writing a response.
// It backs endpoints where a session is an alternative credential, so an unknown or
// expired token simply fails instead of ending the request with an error.
func (a *API) sessionUser(token string) (models.User, bool) {
	if token == "" || !validToken(token) {
		return models.User{}, false
	}
	session, err := a.repo.SessionByHash(models.HashToken(token))
	if err != nil {
		return models.User{}, false
	}
	user, err := a.repo.UserByID(session.UserID)
	// A suspended account must not keep administering weddings through an old session.
	if err != nil || user.Status == "suspended" {
		return models.User{}, false
	}
	return user, true
}

// weddingAdminName is the display name for the wedding's admin actor.
func weddingAdminName(wedding models.Wedding) string {
	name := strings.TrimSpace(wedding.PartnerOne + " & " + wedding.PartnerTwo)
	if name == "&" || name == "" {
		return "Wedding admin"
	}
	return name
}

func writeUnauthorized(w http.ResponseWriter) {
	w.Header().Set("WWW-Authenticate", "Bearer")
	writeError(w, http.StatusUnauthorized, "a valid capability token is required")
}
