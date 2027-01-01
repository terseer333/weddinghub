package repository

import (
	"errors"
	"time"

	"weddinghub/backend/models"
)

var (
	ErrNotFound          = errors.New("not found")
	ErrConflict          = errors.New("conflict")
	ErrExpired           = errors.New("invitation expired")
	ErrInvalidStatus     = errors.New("invalid status transition")
	ErrWrongRole         = errors.New("invitation role mismatch")
	ErrFull              = errors.New("too many people for one wedding")
	ErrResetTokenInvalid = errors.New("password reset token is invalid or used")
	ErrResetTokenExpired = errors.New("password reset token has expired")
)

type Repository interface {
	CreateWedding(models.Wedding) (models.Wedding, error)
	ListWeddings() []models.Wedding
	GetWedding(id string) (models.Wedding, error)
	UpdateWedding(models.Wedding) (models.Wedding, error)
	// RecordTimeZone sets the wedding's time zone if it has none and returns the one in force.
	RecordTimeZone(weddingID, zone string) (string, error)
	DeleteWedding(id string) error
	// WeddingByAdminHash resolves the wedding an admin capability token administers.
	WeddingByAdminHash(hash string) (models.Wedding, error)
	// IsWeddingAdmin reports whether an account administers the wedding. Session-based
	// administration relies on this so an owner never depends on a browser-local token.
	IsWeddingAdmin(weddingID, userID string) bool
	// UserByGoogleID finds the account a Google identity signs in to.
	UserByGoogleID(googleID string) (models.User, error)
	// LinkGoogle connects a Google identity to an account that has none yet.
	LinkGoogle(userID, googleID string) error
	// WeddingsForUser returns the weddings an account administers.
	WeddingsForUser(userID string) []models.Wedding
	AddInvitation(weddingID string, invitation models.Invitation) (models.Invitation, error)
	UpdateInvitation(weddingID string, invitation models.Invitation) (models.Invitation, error)
	// AddInvitationLink gives an invitation a new link. Links already sent keep working unless
	// cancelOld is set, which is how an owner cuts off a link that reached the wrong person.
	AddInvitationLink(weddingID, invitationID, hash string, cancelOld bool, at time.Time) (models.Invitation, error)
	DeleteInvitation(weddingID, invitationID string) error
	// Shared links, which many people open and fill in themselves, and the people waiting to be let in.
	Sharing(weddingID string) (models.Sharing, error)
	// WaitingCounts returns how many guests and committee members wait for approval.
	WaitingCounts(weddingID string) (guests, committee int, err error)
	// SaveSharedLink adds a link or updates it. ErrConflict means the wedding already has that link.
	SaveSharedLink(link models.SharedLink) error
	DeleteSharedLink(weddingID, linkID string) error
	// SharedLinkByToken returns the link with its wedding. Only the wedding's own fields and events
	// are loaded, because photos can add megabytes to a page that strangers open.
	SharedLinkByToken(token string) (models.Wedding, models.SharedLink, error)
	AddJoinRequest(request models.JoinRequest) error
	JoinRequestByHash(hash string) (models.JoinRequest, error)
	DeleteJoinRequest(weddingID, requestID string) error
	// ApproveJoinRequest turns a waiting request into an answered invitation with the same link.
	ApproveJoinRequest(weddingID, requestID string, at time.Time) (models.Invitation, error)
	// Admit does the same for a guest who does not need approval.
	Admit(request models.JoinRequest, at time.Time) (models.Invitation, error)
	WhatsAppGroup(weddingID string) (string, error)
	SetWhatsAppGroup(weddingID, link string) error
	InvitationByHash(hash string) (models.Wedding, models.Invitation, error)
	RespondToInvitation(hash string, status models.InvitationStatus, at time.Time) (models.Wedding, models.Invitation, error)
	UpdateRSVP(hash string, rsvp models.RSVP) (models.Wedding, models.RSVP, error)
	AddGuestMessage(hash string, message models.GuestMessage) (models.Wedding, models.GuestMessage, error)
	SetGuestMessageRead(weddingID, messageID string, read bool) error
	DeleteGuestMessage(weddingID, messageID string) error
	// AddCommitteeMessage appends to the private committee conversation for a wedding.
	AddCommitteeMessage(weddingID string, message models.CommitteeMessage) (models.CommitteeMessage, error)
	// CommitteeMessages returns the conversation ordered oldest first, optionally only messages created after since.
	CommitteeMessages(weddingID string, since time.Time) ([]models.CommitteeMessage, error)
	AddPlanningTask(weddingID string, task models.PlanningTask) (models.PlanningTask, error)
	UpdatePlanningTask(weddingID string, task models.PlanningTask) (models.PlanningTask, error)
	DeletePlanningTask(weddingID, taskID string) error
	ReplacePlanningTasks(weddingID string, tasks []models.PlanningTask) error
	// AddAnnouncement stores a new published or draft update for the wedding.
	AddAnnouncement(weddingID string, announcement models.Announcement) (models.Announcement, error)
	UpdateAnnouncement(weddingID string, announcement models.Announcement) (models.Announcement, error)
	DeleteAnnouncement(weddingID, announcementID string) error
	// Card customization
	UpdateCardConfig(weddingID string, config models.CardConfig) (models.CardConfig, error)
	// Dynamic committee roles and member management
	AddCommitteeRole(weddingID string, role models.CommitteeRole) (models.CommitteeRole, error)
	DeleteCommitteeRole(weddingID, roleID string) error
	UpdateCommitteeMember(weddingID string, member models.CommitteeMember) (models.CommitteeMember, error)
	DeleteCommitteeMember(weddingID, memberID string) error
	// Self-service profiles. profileKey is models.ProfileKeyAdmin or a committee member id.
	// GetProfile returns ErrNotFound when the actor has not customized a profile yet.
	GetProfile(weddingID, profileKey string) (models.Profile, error)
	UpsertProfile(profile models.Profile) (models.Profile, error)
	ListProfiles(weddingID string) ([]models.Profile, error)
	// User accounts and browser sessions. Emails are normalized before storage and lookup.
	CreateUser(user models.User) (models.User, error)
	UserByEmail(email string) (models.User, error)
	UserByID(id string) (models.User, error)
	// AddSession stores a session; SessionByHash returns ErrNotFound for unknown or expired sessions.
	AddSession(session models.Session) error
	SessionByHash(hash string) (models.Session, error)
	DeleteSession(hash string) error
	CreatePasswordResetToken(token models.PasswordResetToken) error
	CompletePasswordReset(tokenHash, passwordHash string, at time.Time) (models.User, error)
	// Platform admin audit trail. AddAuditLog appends; ListAuditLogs returns the newest first.
	// There is no update or delete: the trail is append-only by design.
	AddAuditLog(entry models.AuditLog) error
	ListAuditLogs(limit int) ([]models.AuditLog, error)
	// Platform-owner account controls and statistics.
	ListUsers(search, status string) ([]models.User, error)
	SetUserStatus(id, status string) (models.User, error)
	DeleteUser(id string) error
	SetUserPasswordHash(id, hash string) error
	// Self-service account management.
	UpdateAccount(id, displayName, accountType, companyName string) error
	// SetUserEmail changes the sign-in address and cancels reset links sent to the old one.
	SetUserEmail(id, email string) error
	UnlinkGoogle(id string) error
	// DeleteOtherSessions signs an account out everywhere except the session kept.
	DeleteOtherSessions(id, keepHash string) error
	// DeleteAccount removes an account and every wedding that nobody else manages.
	DeleteAccount(id string) error
	EnsurePlatformAdmin(email, hash string, now time.Time) error
	PlatformStats(adminEmail string, now time.Time) (PlatformStats, error)
}

type PlatformStats struct {
	TotalUsers        int `json:"total_users"`
	ActiveUsers       int `json:"active_users"`
	SuspendedUsers    int `json:"suspended_users"`
	NewUsersThisMonth int `json:"new_users_this_month"`
	TotalWeddings     int `json:"total_weddings"`
}
