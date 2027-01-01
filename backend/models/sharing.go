package models

import (
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"time"
)

// SharedLink is one link that many people can open and fill in themselves. A wedding has at most one
// for its guests and one for each committee role.
type SharedLink struct {
	ID             string         `json:"id"`
	WeddingID      string         `json:"-"`
	Type           InvitationType `json:"type"`
	CommitteeTitle string         `json:"committee_title,omitempty"`
	Token          string         `json:"token"`
	MaxPartySize   int            `json:"max_party_size"`
	// NeedsApproval is always true for committee links, which lead to private planning.
	NeedsApproval bool      `json:"needs_approval"`
	AskSide       bool      `json:"ask_side"`
	Active        bool      `json:"active"`
	CreatedAt     time.Time `json:"created_at"`
}

// JoinRequest is what someone filled in through a shared link. TokenHash belongs to the personal link
// they were given, which becomes their invitation link once they are let in.
type JoinRequest struct {
	ID             string         `json:"id"`
	WeddingID      string         `json:"-"`
	TokenHash      string         `json:"-"`
	Type           InvitationType `json:"type"`
	Name           string         `json:"name"`
	Phone          string         `json:"phone"`
	Email          string         `json:"email,omitempty"`
	CommitteeTitle string         `json:"committee_title,omitempty"`
	Reply          RSVPStatus     `json:"reply,omitempty"`
	PartySize      int            `json:"party_size"`
	MaxPartySize   int            `json:"max_party_size"`
	Side           string         `json:"guest_side,omitempty"`
	Message        string         `json:"message,omitempty"`
	CreatedAt      time.Time      `json:"created_at"`
}

// Sharing is everything a couple manages about shared links.
type Sharing struct {
	Links         []SharedLink  `json:"links"`
	Requests      []JoinRequest `json:"requests"`
	WhatsAppGroup string        `json:"whatsapp_group"`
}

// NewSharedToken returns a 128-bit token, short enough for a QR code that scans easily.
func NewSharedToken() (string, error) {
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generate token: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}
