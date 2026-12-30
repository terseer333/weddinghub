package api

import (
	"testing"
	"time"

	"weddinghub/backend/models"
)

func TestDateAnnouncements(t *testing.T) {
	now := time.Date(2026, 12, 30, 12, 0, 0, 0, time.UTC)
	earlier := now.Add(-48 * time.Hour)
	a := &API{now: func() time.Time { return now }}
	current := []models.Announcement{
		{ID: "live", Status: models.StatusPublished, CreatedAt: earlier, PublishedAt: &earlier},
		{ID: "draft", Status: models.StatusDraft, CreatedAt: earlier},
	}
	items := []models.Announcement{
		{ID: "live", Status: models.StatusPublished, CreatedAt: earlier, PublishedAt: &earlier},
		{ID: "draft", Status: models.StatusPublished, CreatedAt: earlier},
		{Status: models.StatusDraft},
	}
	a.dateAnnouncements(items, current)
	if !items[0].PublishedAt.Equal(earlier) {
		t.Error("an announcement that was already published keeps its date")
	}
	if items[1].PublishedAt == nil || !items[1].PublishedAt.Equal(now) || !items[1].CreatedAt.Equal(earlier) {
		t.Error("publishing a draft records the moment and keeps when it was written")
	}
	if !items[2].CreatedAt.Equal(now) || items[2].PublishedAt != nil {
		t.Error("a new draft records when it was written and has no published date")
	}
}
