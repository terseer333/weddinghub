package repository

import (
	"context"
	"database/sql"
	"time"

	"weddinghub/backend/models"
)

func (r *PostgresRepository) AddInvitationLink(weddingID, invitationID, hash string, cancelOld bool, at time.Time) (models.Invitation, error) {
	if hash == "" {
		return models.Invitation{}, ErrConflict
	}
	ctx, cancel := r.ctx()
	defer cancel()
	var invitation models.Invitation
	err := r.withTx(ctx, func(tx *sql.Tx) error {
		var previous string
		if err := tx.QueryRowContext(ctx, `SELECT token_hash FROM invitations WHERE id = $1 AND wedding_id = $2 FOR UPDATE`,
			invitationID, weddingID).Scan(&previous); err != nil {
			return mapError(err)
		}
		if cancelOld {
			if _, err := tx.ExecContext(ctx, `DELETE FROM invitation_links WHERE invitation_id = $1`, invitationID); err != nil {
				return mapError(err)
			}
		} else if _, err := tx.ExecContext(ctx, `INSERT INTO invitation_links (token_hash, invitation_id, created_at) VALUES ($1,$2,$3)`,
			previous, invitationID, at); err != nil {
			return mapError(err)
		}
		if _, err := tx.ExecContext(ctx, `UPDATE invitations SET token_hash = $2 WHERE id = $1`, invitationID, hash); err != nil {
			return mapError(err)
		}
		var err error
		_, invitation, err = invitationByHash(ctx, tx, hash)
		return err
	})
	if err != nil {
		return models.Invitation{}, err
	}
	return invitation, nil
}

// updateUser runs one statement about a single account and reports a missing account.
func (r *PostgresRepository) updateUser(ctx context.Context, q querier, query string, args ...any) error {
	var id string
	return mapError(q.QueryRowContext(ctx, query+` RETURNING id`, args...).Scan(&id))
}

func (r *PostgresRepository) UpdateAccount(id, displayName, accountType, companyName string) error {
	ctx, cancel := r.ctx()
	defer cancel()
	return r.updateUser(ctx, r.db, `UPDATE users SET display_name = $2, account_type = $3, company_name = $4 WHERE id = $1`,
		id, displayName, accountType, companyName)
}

func (r *PostgresRepository) SetUserEmail(id, email string) error {
	email = models.NormalizeEmail(email)
	if email == "" {
		return ErrConflict
	}
	ctx, cancel := r.ctx()
	defer cancel()
	return r.withTx(ctx, func(tx *sql.Tx) error {
		if err := r.updateUser(ctx, tx, `UPDATE users SET email = $2 WHERE id = $1`, id, email); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `DELETE FROM password_reset_tokens WHERE user_id = $1`, id)
		return mapError(err)
	})
}

func (r *PostgresRepository) UnlinkGoogle(id string) error {
	ctx, cancel := r.ctx()
	defer cancel()
	return r.updateUser(ctx, r.db, `UPDATE users SET google_id = NULL WHERE id = $1`, id)
}

func (r *PostgresRepository) DeleteOtherSessions(id, keepHash string) error {
	ctx, cancel := r.ctx()
	defer cancel()
	_, err := r.db.ExecContext(ctx, `DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2`, id, keepHash)
	return mapError(err)
}

func (r *PostgresRepository) DeleteAccount(id string) error {
	ctx, cancel := r.ctx()
	defer cancel()
	return r.withTx(ctx, func(tx *sql.Tx) error {
		for _, statement := range []string{
			`DELETE FROM weddings w WHERE EXISTS (SELECT 1 FROM wedding_admins WHERE wedding_id = w.id AND user_id = $1)
				AND NOT EXISTS (SELECT 1 FROM wedding_admins WHERE wedding_id = w.id AND user_id <> $1)`,
			`DELETE FROM wedding_admins WHERE user_id = $1`,
		} {
			if _, err := tx.ExecContext(ctx, statement, id); err != nil {
				return mapError(err)
			}
		}
		return r.updateUser(ctx, tx, `DELETE FROM users WHERE id = $1`, id)
	})
}

func (r *MemoryRepository) AddInvitationLink(weddingID, invitationID, hash string, cancelOld bool, _ time.Time) (models.Invitation, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	w := cloneWedding(r.weddings[weddingID])
	for i := range w.Invitations {
		if w.Invitations[i].ID != invitationID {
			continue
		}
		if cancelOld {
			for old, id := range r.invitationLinks {
				if id == invitationID {
					delete(r.invitationLinks, old)
				}
			}
		} else {
			r.invitationLinks[w.Invitations[i].TokenHash] = invitationID
		}
		w.Invitations[i].TokenHash = hash
		r.weddings[weddingID] = w
		return w.Invitations[i], nil
	}
	return models.Invitation{}, ErrNotFound
}

func (r *MemoryRepository) changeUser(id string, change func(*models.User)) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	user, ok := r.users[id]
	if !ok {
		return ErrNotFound
	}
	change(&user)
	r.users[id] = user
	return nil
}

func (r *MemoryRepository) UpdateAccount(id, displayName, accountType, companyName string) error {
	return r.changeUser(id, func(user *models.User) {
		user.DisplayName, user.AccountType, user.CompanyName = displayName, accountType, companyName
	})
}

func (r *MemoryRepository) UnlinkGoogle(id string) error {
	return r.changeUser(id, func(user *models.User) { user.GoogleID = "" })
}

func (r *MemoryRepository) SetUserEmail(id, email string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	email = models.NormalizeEmail(email)
	user, ok := r.users[id]
	if !ok {
		return ErrNotFound
	}
	if holder, taken := r.emails[email]; email == "" || (taken && holder != id) {
		return ErrConflict
	}
	delete(r.emails, user.Email)
	user.Email = email
	r.users[id], r.emails[email] = user, id
	for hash, reset := range r.passwordResets {
		if reset.UserID == id {
			delete(r.passwordResets, hash)
		}
	}
	return nil
}

func (r *MemoryRepository) DeleteOtherSessions(id, keepHash string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	for hash, session := range r.sessions {
		if session.UserID == id && hash != keepHash {
			delete(r.sessions, hash)
		}
	}
	return nil
}

func (r *MemoryRepository) DeleteAccount(id string) error {
	r.mu.Lock()
	for weddingID, wedding := range r.weddings {
		others := make([]models.Admin, 0, len(wedding.Admins))
		for _, admin := range wedding.Admins {
			if admin.UserID != id {
				others = append(others, admin)
			}
		}
		switch {
		case len(others) == len(wedding.Admins):
		case len(others) == 0:
			delete(r.weddings, weddingID)
		default:
			wedding.Admins = others
			r.weddings[weddingID] = wedding
		}
	}
	r.mu.Unlock()
	return r.DeleteUser(id)
}
