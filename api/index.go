// Package handler is the Vercel serverless entry point. vercel.json rewrites every /api/* request
// (and /healthz) here; the static frontend is served by Vercel from dist/.
package handler

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/bcrypt"

	"weddinghub/frontend/templates"

	"weddinghub/backend/api"
	"weddinghub/backend/config"
	"weddinghub/backend/mailer"
	"weddinghub/backend/repository"
)

var (
	mu  sync.Mutex
	app http.Handler
)

// Handler serves the WeddingHub API. The database connection and migrations run once per warm
// instance; a failed start is retried on the next request instead of being cached.
func Handler(w http.ResponseWriter, r *http.Request) {
	handler, err := getApp()
	if err != nil {
		log.Printf("weddinghub start-up failed: %v", err)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte(`{"error":"service temporarily unavailable"}`))
		return
	}
	handler.ServeHTTP(w, r)
}

func getApp() (http.Handler, error) {
	mu.Lock()
	defer mu.Unlock()
	if app != nil {
		return app, nil
	}
	handler, err := build()
	if err != nil {
		return nil, err
	}
	app = handler
	return app, nil
}

// build mirrors backend/cmd/main.go without the HTTP listener and static file server.
func build() (http.Handler, error) {
	dsn := strings.TrimSpace(os.Getenv("WEDDINGHUB_DATABASE_URL"))
	if dsn == "" {
		return nil, errors.New("WEDDINGHUB_DATABASE_URL is required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	repo, err := repository.NewPostgresRepository(ctx, dsn)
	if err != nil {
		return nil, err
	}

	adminEmail := config.AdminEmail()
	adminHash := strings.TrimSpace(os.Getenv("WEDDINGHUB_ADMIN_PASSWORD_HASH"))
	if adminHash != "" {
		if adminEmail == "" {
			return nil, errors.New("WEDDINGHUB_ADMIN_EMAIL is required when WEDDINGHUB_ADMIN_PASSWORD_HASH is set")
		}
		if _, err := bcrypt.Cost([]byte(adminHash)); err != nil {
			return nil, errors.New("WEDDINGHUB_ADMIN_PASSWORD_HASH must be a bcrypt hash")
		}
		if err := repo.EnsurePlatformAdmin(adminEmail, adminHash, time.Now().UTC()); err != nil {
			return nil, err
		}
	}

	passwordMailer, mailerErr := mailer.FromEnv()
	if mailerErr != nil {
		log.Printf("password recovery email is disabled: %v", mailerErr)
	}
	api.SetTemplatesCatalogJSON(templates.JSON)
	return api.NewWithPasswordMailer(repo, passwordMailer), nil
}
