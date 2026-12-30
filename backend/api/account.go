package api

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"weddinghub/backend/models"
	"weddinghub/backend/repository"
)

// These routes let a couple or a planner manage their own account. Changing how the account is
// opened, or deleting it, asks for the password again so an unlocked screen is not enough.

type accountView struct {
	User            models.User `json:"user"`
	HasPassword     bool        `json:"has_password"`
	GoogleConnected bool        `json:"google_connected"`
	GoogleAvailable bool        `json:"google_available"`
	Weddings        int         `json:"weddings"`
}

func (a *API) writeAccount(w http.ResponseWriter, userID string) {
	user, err := a.repo.UserByID(userID)
	if err != nil {
		writeRepositoryError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, accountView{
		User: a.markAdmin(user), HasPassword: user.PasswordHash != "", GoogleConnected: user.GoogleID != "",
		GoogleAvailable: a.google != nil, Weddings: len(a.repo.WeddingsForUser(userID)),
	})
}

func (a *API) getAccount(w http.ResponseWriter, r *http.Request) {
	if user, ok := a.requireUser(w, r); ok {
		a.writeAccount(w, user.ID)
	}
}

func (a *API) updateAccount(w http.ResponseWriter, r *http.Request) {
	user, ok := a.requireUser(w, r)
	if !ok {
		return
	}
	var input struct {
		DisplayName string `json:"display_name"`
		AccountType string `json:"account_type"`
		CompanyName string `json:"company_name"`
	}
	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	name, valid := models.NormalizeProfileDisplayName(input.DisplayName)
	if !valid {
		writeError(w, http.StatusBadRequest, fmt.Sprintf("Enter your name, using at most %d characters.", models.MaxProfileDisplayNameLength))
		return
	}
	accountType, companyName, err := accountDetails(input.AccountType, input.CompanyName)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	weddings := a.repo.WeddingsForUser(user.ID)
	if accountType == models.AccountCouple && user.AccountType == models.AccountPlanner && len(weddings) > 1 {
		writeError(w, http.StatusConflict, "A personal account holds one wedding, and you have several client weddings. Remove the others first.")
		return
	}
	if err := a.repo.UpdateAccount(user.ID, name, accountType, companyName); err != nil {
		writeRepositoryError(w, err)
		return
	}
	// A name chosen earlier for one wedding would otherwise keep hiding the new one.
	for _, wedding := range weddings {
		profile, err := a.repo.GetProfile(wedding.ID, models.ProfileKeyAdmin)
		if err != nil || profile.DisplayName == name {
			continue
		}
		profile.DisplayName, profile.UpdatedAt = name, a.now()
		if _, err := a.repo.UpsertProfile(profile); err != nil {
			log.Printf("account name could not be copied to a wedding profile: %v", err)
		}
	}
	a.writeAccount(w, user.ID)
}

// confirmPassword checks the password of the signed-in account, sharing the sign-in limit on guesses.
// A wrong password answers 403 because 401 means the session itself has ended.
func (a *API) confirmPassword(w http.ResponseWriter, r *http.Request, user models.User, password string) bool {
	if user.PasswordHash == "" {
		writeError(w, http.StatusConflict, "Set a password for this account first.")
		return false
	}
	key := loginGuardKey(user.Email, clientAddress(r))
	if wait, blocked := a.userLoginGuard.blocked(key); blocked {
		w.Header().Set("Retry-After", fmt.Sprintf("%d", int(wait.Seconds())+1))
		writeError(w, http.StatusTooManyRequests, "Too many attempts. Wait a few minutes and try again.")
		return false
	}
	if err := models.VerifyPassword(user.PasswordHash, password); err != nil {
		a.userLoginGuard.failed(key)
		writeError(w, http.StatusForbidden, "That password is incorrect.")
		return false
	}
	a.userLoginGuard.succeeded(key)
	return true
}

func (a *API) updateAccountEmail(w http.ResponseWriter, r *http.Request) {
	user, ok := a.requireUser(w, r)
	if !ok {
		return
	}
	var input struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	email := models.NormalizeEmail(input.Email)
	if !validEmail(email) || len(email) > 254 {
		writeError(w, http.StatusBadRequest, "Enter a valid email address.")
		return
	}
	// Administration is granted by address, so that address can be neither left nor taken here.
	if a.isAdminEmail(user.Email) {
		writeError(w, http.StatusConflict, "The administrator's email is changed in the hosting settings.")
		return
	}
	if !a.confirmPassword(w, r, user, input.Password) {
		return
	}
	err := repository.ErrConflict
	if !a.isAdminEmail(email) {
		err = a.repo.SetUserEmail(user.ID, email)
	}
	if errors.Is(err, repository.ErrConflict) {
		writeError(w, http.StatusConflict, "Another account already uses that email address.")
		return
	}
	if err != nil {
		writeRepositoryError(w, err)
		return
	}
	a.writeAccount(w, user.ID)
}

func (a *API) updateAccountPassword(w http.ResponseWriter, r *http.Request) {
	user, ok := a.requireUser(w, r)
	if !ok {
		return
	}
	var input struct {
		CurrentPassword string `json:"current_password"`
		NewPassword     string `json:"new_password"`
	}
	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if len(input.NewPassword) < models.MinPasswordLength {
		writeError(w, http.StatusBadRequest, fmt.Sprintf("Use at least %d characters for the new password.", models.MinPasswordLength))
		return
	}
	// The administrator's password is set again from the hosting settings at every start.
	if a.isAdminEmail(user.Email) {
		writeError(w, http.StatusConflict, "The administrator's password is changed in the hosting settings.")
		return
	}
	if !a.confirmPassword(w, r, user, input.CurrentPassword) {
		return
	}
	hash, err := models.HashPassword(input.NewPassword)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not secure this password")
		return
	}
	if err := a.repo.SetUserPasswordHash(user.ID, hash); err != nil {
		writeRepositoryError(w, err)
		return
	}
	if err := a.repo.DeleteOtherSessions(user.ID, models.HashToken(bearerToken(r))); err != nil {
		writeRepositoryError(w, err)
		return
	}
	a.notifyPasswordChanged(user)
	a.writeAccount(w, user.ID)
}

// notifyPasswordChanged emails the account holder, so a change they did not make is noticed.
func (a *API) notifyPasswordChanged(user models.User) {
	if a.passwordMailer == nil {
		return
	}
	notify := func() {
		ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
		defer cancel()
		if err := a.passwordMailer.SendPasswordChanged(ctx, user.Email, user.DisplayName); err != nil {
			log.Printf("password change notification delivery failed")
		}
	}
	if serverless() {
		notify()
	} else {
		go notify()
	}
}

func (a *API) signOutOthers(w http.ResponseWriter, r *http.Request) {
	user, ok := a.requireUser(w, r)
	if !ok {
		return
	}
	if err := a.repo.DeleteOtherSessions(user.ID, models.HashToken(bearerToken(r))); err != nil {
		writeRepositoryError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// connectGoogle adds the Google identity confirmed a moment ago to the signed-in account.
func (a *API) connectGoogle(w http.ResponseWriter, r *http.Request) {
	user, ok := a.requireUser(w, r)
	if !ok {
		return
	}
	if a.google == nil {
		writeError(w, http.StatusNotFound, "Google sign-in is not available")
		return
	}
	var input struct {
		Pending  string `json:"pending"`
		Password string `json:"password"`
	}
	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	identity, ok := a.google.resume(input.Pending, a.now())
	if !ok {
		writeError(w, http.StatusGone, "This Google sign-in has expired. Please start again.")
		return
	}
	if !a.confirmPassword(w, r, user, input.Password) {
		return
	}
	if err := a.repo.LinkGoogle(user.ID, identity.Subject); err != nil {
		if errors.Is(err, repository.ErrConflict) {
			writeError(w, http.StatusConflict, "That Google account is already connected to a WeddingHub account.")
			return
		}
		writeRepositoryError(w, err)
		return
	}
	a.writeAccount(w, user.ID)
}

func (a *API) disconnectGoogle(w http.ResponseWriter, r *http.Request) {
	user, ok := a.requireUser(w, r)
	if !ok {
		return
	}
	// Without a password, Google is the only way into the account.
	if user.PasswordHash == "" {
		writeError(w, http.StatusConflict, "Set a password first, so you can still log in without Google.")
		return
	}
	if err := a.repo.UnlinkGoogle(user.ID); err != nil {
		writeRepositoryError(w, err)
		return
	}
	a.writeAccount(w, user.ID)
}

func (a *API) deleteAccount(w http.ResponseWriter, r *http.Request) {
	user, ok := a.requireUser(w, r)
	if !ok {
		return
	}
	var input struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if a.isAdminEmail(user.Email) {
		writeError(w, http.StatusConflict, "The administrator's account cannot be deleted.")
		return
	}
	if models.NormalizeEmail(input.Email) != user.Email {
		writeError(w, http.StatusBadRequest, "Type the email address of this account to confirm.")
		return
	}
	if user.PasswordHash != "" && !a.confirmPassword(w, r, user, input.Password) {
		return
	}
	if err := a.repo.DeleteAccount(user.ID); err != nil {
		writeRepositoryError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// maxPhotoBytes and maxPhotosBytes keep a wedding small enough to load in one response: the
// hosting limits a response to 4.5 MB, and photos are stored inside the wedding.
const (
	maxPhotoBytes  = 400_000
	maxPhotosBytes = 3_200_000
)

// saveOwnerPhoto stores one photo per request, so the number of photos is not limited by the size
// of a single request. A portrait replaces the earlier portrait with the same caption.
func (a *API) saveOwnerPhoto(w http.ResponseWriter, r *http.Request) {
	_, wedding, ok := a.ownerWedding(w, r)
	if !ok {
		return
	}
	var input struct {
		URL      string `json:"url"`
		Caption  string `json:"caption"`
		Portrait bool   `json:"portrait"`
	}
	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, "This photo is too large to upload. Please choose a smaller one.")
		return
	}
	if input.URL == "" || len(input.URL) > maxPhotoBytes {
		writeError(w, http.StatusBadRequest, "This photo is too large to upload. Please choose a smaller one.")
		return
	}
	photo := models.Photo{ID: mustID(w), URL: input.URL, Caption: strings.TrimSpace(input.Caption), Status: models.StatusPublished}
	if photo.ID == "" {
		return
	}
	photo.AltText = photo.Caption
	total, replaced := len(photo.URL), false
	for i, existing := range wedding.Photos {
		if input.Portrait && !replaced && existing.Caption == photo.Caption {
			photo.ID, photo.SortOrder, replaced = existing.ID, existing.SortOrder, true
			wedding.Photos[i] = photo
			continue
		}
		photo.SortOrder = max(photo.SortOrder, existing.SortOrder+1)
		total += len(existing.URL)
	}
	if total > maxPhotosBytes {
		writeError(w, http.StatusConflict, "Your photo space is full. Delete a photo you no longer need, then try again.")
		return
	}
	if !replaced {
		wedding.Photos = append(wedding.Photos, photo)
	}
	a.saveOwnerPhotos(w, wedding)
}

func (a *API) setOwnerPhotoStatus(w http.ResponseWriter, r *http.Request) {
	_, wedding, ok := a.ownerWedding(w, r)
	if !ok {
		return
	}
	var input struct {
		Status models.PublicationStatus `json:"status"`
	}
	if err := decodeJSON(w, r, &input); err != nil || !input.Status.Valid() {
		writeError(w, http.StatusBadRequest, "status must be draft, published, or hidden")
		return
	}
	for i := range wedding.Photos {
		if wedding.Photos[i].ID == r.PathValue("photoID") {
			wedding.Photos[i].Status = input.Status
			a.saveOwnerPhotos(w, wedding)
			return
		}
	}
	writeError(w, http.StatusNotFound, "photo not found")
}

func (a *API) deleteOwnerPhoto(w http.ResponseWriter, r *http.Request) {
	_, wedding, ok := a.ownerWedding(w, r)
	if !ok {
		return
	}
	for i := range wedding.Photos {
		if wedding.Photos[i].ID == r.PathValue("photoID") {
			wedding.Photos = append(wedding.Photos[:i:i], wedding.Photos[i+1:]...)
			a.saveOwnerPhotos(w, wedding)
			return
		}
	}
	writeError(w, http.StatusNotFound, "photo not found")
}

func (a *API) saveOwnerPhotos(w http.ResponseWriter, wedding models.Wedding) {
	wedding.UpdatedAt = a.now()
	if err := prepareWedding(&wedding); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	updated, err := a.repo.UpdateWedding(wedding)
	if err != nil {
		writeRepositoryError(w, err)
		return
	}
	photos := updated.Photos
	if photos == nil {
		photos = []models.Photo{}
	}
	writeJSON(w, http.StatusOK, photos)
}
