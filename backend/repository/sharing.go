package repository

import (
	"context"
	"database/sql"
	"sort"
	"strings"
	"time"

	"weddinghub/backend/models"
)

// maxPeople stops a public form from filling the database. It counts invitations and requests.
const maxPeople = 5000

// answeredInvitation is the invitation a person gets from what they filled in.
func answeredInvitation(request models.JoinRequest, at time.Time) models.Invitation {
	invitation := models.Invitation{
		ID: request.ID, Type: request.Type, GuestName: request.Name, GuestEmail: request.Email, GuestPhone: request.Phone,
		CommitteeTitle: request.CommitteeTitle, MaxPartySize: request.MaxPartySize, Side: request.Side,
		Status: models.InvitationAccepted, TokenHash: request.TokenHash, CreatedAt: request.CreatedAt, RespondedAt: &at,
	}
	if request.Type == models.InvitationGuest && request.Reply == models.RSVPNotAttending {
		invitation.Status = models.InvitationDeclined
	}
	return invitation
}

const sharedLinkColumns = `id, wedding_id, link_type, committee_title, token, max_party_size, needs_approval, ask_side, active, created_at`

func scanSharedLink(row interface{ Scan(...any) error }) (link models.SharedLink, err error) {
	err = row.Scan(&link.ID, &link.WeddingID, &link.Type, &link.CommitteeTitle, &link.Token, &link.MaxPartySize,
		&link.NeedsApproval, &link.AskSide, &link.Active, &link.CreatedAt)
	return link, mapError(err)
}

const joinRequestColumns = `id, wedding_id, token_hash, request_type, name, phone, email, committee_title, reply, party_size,
	max_party_size, guest_side, message, created_at`

func scanJoinRequest(row interface{ Scan(...any) error }) (request models.JoinRequest, err error) {
	err = row.Scan(&request.ID, &request.WeddingID, &request.TokenHash, &request.Type, &request.Name, &request.Phone, &request.Email,
		&request.CommitteeTitle, &request.Reply, &request.PartySize, &request.MaxPartySize, &request.Side, &request.Message, &request.CreatedAt)
	return request, mapError(err)
}

func (r *PostgresRepository) Sharing(weddingID string) (models.Sharing, error) {
	ctx, cancel := r.ctx()
	defer cancel()
	sharing := models.Sharing{Links: []models.SharedLink{}, Requests: []models.JoinRequest{}}
	if err := r.db.QueryRowContext(ctx, `SELECT whatsapp_group FROM weddings WHERE id = $1`, weddingID).Scan(&sharing.WhatsAppGroup); err != nil {
		return sharing, mapError(err)
	}
	links, err := r.db.QueryContext(ctx, `SELECT `+sharedLinkColumns+` FROM shared_links WHERE wedding_id = $1 ORDER BY created_at, id`, weddingID)
	if err != nil {
		return sharing, mapError(err)
	}
	defer links.Close()
	for links.Next() {
		link, err := scanSharedLink(links)
		if err != nil {
			return sharing, err
		}
		sharing.Links = append(sharing.Links, link)
	}
	if err := links.Err(); err != nil {
		return sharing, mapError(err)
	}
	requests, err := r.db.QueryContext(ctx, `SELECT `+joinRequestColumns+` FROM join_requests WHERE wedding_id = $1 ORDER BY created_at, id`, weddingID)
	if err != nil {
		return sharing, mapError(err)
	}
	defer requests.Close()
	for requests.Next() {
		request, err := scanJoinRequest(requests)
		if err != nil {
			return sharing, err
		}
		sharing.Requests = append(sharing.Requests, request)
	}
	return sharing, mapError(requests.Err())
}

func (r *PostgresRepository) WaitingCounts(weddingID string) (guests, committee int, err error) {
	ctx, cancel := r.ctx()
	defer cancel()
	err = r.db.QueryRowContext(ctx, `SELECT count(*) FILTER (WHERE request_type <> 'committee'), count(*) FILTER (WHERE request_type = 'committee')
		FROM join_requests WHERE wedding_id = $1`, weddingID).Scan(&guests, &committee)
	return guests, committee, mapError(err)
}

func (r *PostgresRepository) SaveSharedLink(link models.SharedLink) error {
	ctx, cancel := r.ctx()
	defer cancel()
	_, err := r.db.ExecContext(ctx, `INSERT INTO shared_links (`+sharedLinkColumns+`) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
		ON CONFLICT (id) DO UPDATE SET token = EXCLUDED.token, max_party_size = EXCLUDED.max_party_size,
		needs_approval = EXCLUDED.needs_approval, ask_side = EXCLUDED.ask_side, active = EXCLUDED.active`,
		link.ID, link.WeddingID, link.Type, link.CommitteeTitle, link.Token, link.MaxPartySize, link.NeedsApproval, link.AskSide, link.Active, link.CreatedAt)
	return mapError(err)
}

// changeOne runs a statement that must affect one of the wedding's rows.
func (r *PostgresRepository) changeOne(query string, args ...any) error {
	ctx, cancel := r.ctx()
	defer cancel()
	result, err := r.db.ExecContext(ctx, query, args...)
	if err != nil {
		return mapError(err)
	}
	if affected, err := result.RowsAffected(); err != nil || affected == 0 {
		if err != nil {
			return err
		}
		return ErrNotFound
	}
	return nil
}

func (r *PostgresRepository) DeleteSharedLink(weddingID, linkID string) error {
	return r.changeOne(`DELETE FROM shared_links WHERE id = $1 AND wedding_id = $2`, linkID, weddingID)
}

func (r *PostgresRepository) SharedLinkByToken(token string) (models.Wedding, models.SharedLink, error) {
	ctx, cancel := r.ctx()
	defer cancel()
	link, err := scanSharedLink(r.db.QueryRowContext(ctx, `SELECT `+sharedLinkColumns+` FROM shared_links WHERE token = $1`, token))
	if err != nil {
		return models.Wedding{}, link, err
	}
	wedding, err := scanWedding(r.db.QueryRowContext(ctx, `SELECT `+weddingColumns+` FROM weddings WHERE id = $1`, link.WeddingID))
	if err != nil {
		return models.Wedding{}, link, err
	}
	return wedding, link, loadEvents(ctx, r.db, &wedding)
}

// roomForOne refuses another person once a wedding has reached maxPeople.
func roomForOne(ctx context.Context, tx *sql.Tx, weddingID string) error {
	var people int
	if err := tx.QueryRowContext(ctx, `SELECT (SELECT count(*) FROM invitations WHERE wedding_id = $1) +
		(SELECT count(*) FROM join_requests WHERE wedding_id = $1)`, weddingID).Scan(&people); err != nil {
		return mapError(err)
	}
	if people >= maxPeople {
		return ErrFull
	}
	return nil
}

func (r *PostgresRepository) AddJoinRequest(request models.JoinRequest) error {
	ctx, cancel := r.ctx()
	defer cancel()
	return r.withTx(ctx, func(tx *sql.Tx) error {
		if err := roomForOne(ctx, tx, request.WeddingID); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `INSERT INTO join_requests (`+joinRequestColumns+`) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
			request.ID, request.WeddingID, request.TokenHash, request.Type, request.Name, request.Phone, request.Email, request.CommitteeTitle,
			request.Reply, request.PartySize, request.MaxPartySize, request.Side, request.Message, request.CreatedAt)
		return mapError(err)
	})
}

func (r *PostgresRepository) JoinRequestByHash(hash string) (models.JoinRequest, error) {
	ctx, cancel := r.ctx()
	defer cancel()
	return scanJoinRequest(r.db.QueryRowContext(ctx, `SELECT `+joinRequestColumns+` FROM join_requests WHERE token_hash = $1`, hash))
}

func (r *PostgresRepository) DeleteJoinRequest(weddingID, requestID string) error {
	return r.changeOne(`DELETE FROM join_requests WHERE id = $1 AND wedding_id = $2`, requestID, weddingID)
}

func (r *PostgresRepository) ApproveJoinRequest(weddingID, requestID string, at time.Time) (invitation models.Invitation, err error) {
	ctx, cancel := r.ctx()
	defer cancel()
	err = r.withTx(ctx, func(tx *sql.Tx) error {
		// Removing the request first means a second approval at the same moment finds nothing.
		request, err := scanJoinRequest(tx.QueryRowContext(ctx, `DELETE FROM join_requests WHERE id = $1 AND wedding_id = $2 RETURNING `+joinRequestColumns,
			requestID, weddingID))
		if err != nil {
			return err
		}
		invitation, err = admit(ctx, tx, request, at)
		return err
	})
	return invitation, err
}

func (r *PostgresRepository) Admit(request models.JoinRequest, at time.Time) (invitation models.Invitation, err error) {
	ctx, cancel := r.ctx()
	defer cancel()
	err = r.withTx(ctx, func(tx *sql.Tx) error {
		if err := roomForOne(ctx, tx, request.WeddingID); err != nil {
			return err
		}
		invitation, err = admit(ctx, tx, request, at)
		return err
	})
	return invitation, err
}

// admit stores the invitation, membership, reply and message that someone's answers amount to.
func admit(ctx context.Context, tx *sql.Tx, request models.JoinRequest, at time.Time) (models.Invitation, error) {
	invitation := answeredInvitation(request, at)
	position, err := nextPosition(ctx, tx, "invitations", request.WeddingID)
	if err != nil {
		return invitation, err
	}
	if err := insertInvitation(ctx, tx, request.WeddingID, invitation, position); err != nil {
		return invitation, err
	}
	if request.Type == models.InvitationCommittee {
		err = materializeCommitteeMember(ctx, tx, request.WeddingID, request.ID, request.Name, request.Email, request.Phone, request.CommitteeTitle, at)
	} else if invitation.Status == models.InvitationAccepted {
		if err = materializeGuest(ctx, tx, request.WeddingID, request.ID, request.Name, request.Email, request.Phone); err == nil {
			_, err = tx.ExecContext(ctx, `INSERT INTO rsvps (invitation_id, wedding_id, status, party_size, dietary_notes, updated_at) VALUES ($1,$2,$3,$4,'',$5)`,
				request.ID, request.WeddingID, request.Reply, request.PartySize, request.CreatedAt)
		}
	}
	if err != nil {
		return invitation, mapError(err)
	}
	if request.Message != "" {
		messageID, err := models.NewID()
		if err != nil {
			return invitation, err
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO guest_messages (id, wedding_id, invitation_id, body, created_at, is_read) VALUES ($1,$2,$3,$4,$5,false)`,
			messageID, request.WeddingID, request.ID, request.Message, request.CreatedAt); err != nil {
			return invitation, mapError(err)
		}
	}
	_, err = tx.ExecContext(ctx, `UPDATE weddings SET updated_at = $2 WHERE id = $1`, request.WeddingID, at)
	return invitation, mapError(err)
}

func (r *PostgresRepository) WhatsAppGroup(weddingID string) (link string, err error) {
	ctx, cancel := r.ctx()
	defer cancel()
	err = r.db.QueryRowContext(ctx, `SELECT whatsapp_group FROM weddings WHERE id = $1`, weddingID).Scan(&link)
	return link, mapError(err)
}

func (r *PostgresRepository) SetWhatsAppGroup(weddingID, link string) error {
	return r.changeOne(`UPDATE weddings SET whatsapp_group = $2 WHERE id = $1`, weddingID, link)
}

func (r *MemoryRepository) Sharing(weddingID string) (models.Sharing, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	sharing := models.Sharing{Links: []models.SharedLink{}, Requests: []models.JoinRequest{}, WhatsAppGroup: r.whatsAppGroups[weddingID]}
	if _, ok := r.weddings[weddingID]; !ok {
		return sharing, ErrNotFound
	}
	for _, link := range r.sharedLinks {
		if link.WeddingID == weddingID {
			sharing.Links = append(sharing.Links, link)
		}
	}
	for _, request := range r.joinRequests {
		if request.WeddingID == weddingID {
			sharing.Requests = append(sharing.Requests, request)
		}
	}
	sort.Slice(sharing.Links, func(i, j int) bool { return sharing.Links[i].CreatedAt.Before(sharing.Links[j].CreatedAt) })
	sort.Slice(sharing.Requests, func(i, j int) bool {
		return sharing.Requests[i].CreatedAt.Before(sharing.Requests[j].CreatedAt)
	})
	return sharing, nil
}

func (r *MemoryRepository) WaitingCounts(weddingID string) (guests, committee int, err error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	for _, request := range r.joinRequests {
		if request.WeddingID != weddingID {
			continue
		}
		if request.Type == models.InvitationCommittee {
			committee++
		} else {
			guests++
		}
	}
	return guests, committee, nil
}

func (r *MemoryRepository) SaveSharedLink(link models.SharedLink) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, other := range r.sharedLinks {
		if other.ID != link.ID && other.WeddingID == link.WeddingID && other.Type == link.Type && strings.EqualFold(other.CommitteeTitle, link.CommitteeTitle) {
			return ErrConflict
		}
	}
	r.sharedLinks[link.ID] = link
	return nil
}

func (r *MemoryRepository) DeleteSharedLink(weddingID, linkID string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.sharedLinks[linkID].WeddingID != weddingID {
		return ErrNotFound
	}
	delete(r.sharedLinks, linkID)
	return nil
}

func (r *MemoryRepository) SharedLinkByToken(token string) (models.Wedding, models.SharedLink, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	for _, link := range r.sharedLinks {
		if wedding, ok := r.weddings[link.WeddingID]; ok && link.Token == token {
			return cloneWedding(wedding), link, nil
		}
	}
	return models.Wedding{}, models.SharedLink{}, ErrNotFound
}

func (r *MemoryRepository) AddJoinRequest(request models.JoinRequest) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.joinRequests[request.ID] = request
	return nil
}

func (r *MemoryRepository) JoinRequestByHash(hash string) (models.JoinRequest, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	for _, request := range r.joinRequests {
		if request.TokenHash == hash {
			return request, nil
		}
	}
	return models.JoinRequest{}, ErrNotFound
}

func (r *MemoryRepository) takeJoinRequest(weddingID, requestID string) (models.JoinRequest, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	request, ok := r.joinRequests[requestID]
	if !ok || request.WeddingID != weddingID {
		return models.JoinRequest{}, ErrNotFound
	}
	delete(r.joinRequests, requestID)
	return request, nil
}

func (r *MemoryRepository) DeleteJoinRequest(weddingID, requestID string) error {
	_, err := r.takeJoinRequest(weddingID, requestID)
	return err
}

func (r *MemoryRepository) ApproveJoinRequest(weddingID, requestID string, at time.Time) (models.Invitation, error) {
	request, err := r.takeJoinRequest(weddingID, requestID)
	if err != nil {
		return models.Invitation{}, err
	}
	return r.Admit(request, at)
}

func (r *MemoryRepository) Admit(request models.JoinRequest, at time.Time) (models.Invitation, error) {
	invitation := answeredInvitation(request, at)
	pending := invitation
	pending.Status, pending.RespondedAt = models.InvitationPending, nil
	if _, err := r.AddInvitation(request.WeddingID, pending); err != nil {
		return invitation, err
	}
	if _, _, err := r.RespondToInvitation(request.TokenHash, invitation.Status, at); err != nil {
		return invitation, err
	}
	if request.Type == models.InvitationGuest && invitation.Status == models.InvitationAccepted {
		if _, _, err := r.UpdateRSVP(request.TokenHash, models.RSVP{Status: request.Reply, PartySize: request.PartySize, UpdatedAt: request.CreatedAt}); err != nil {
			return invitation, err
		}
	}
	if request.Message != "" {
		_, _, err := r.AddGuestMessage(request.TokenHash, models.GuestMessage{ID: "message-" + request.ID, Body: request.Message, CreatedAt: request.CreatedAt})
		return invitation, err
	}
	return invitation, nil
}

func (r *MemoryRepository) WhatsAppGroup(weddingID string) (string, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.whatsAppGroups[weddingID], nil
}

func (r *MemoryRepository) SetWhatsAppGroup(weddingID, link string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.weddings[weddingID]; !ok {
		return ErrNotFound
	}
	r.whatsAppGroups[weddingID] = link
	return nil
}
