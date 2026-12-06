package repository

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"warehouse06/internal/domain"
)

func TestEntryDates_roundTripAndOrdering(t *testing.T) {
	repo := newTestRepo(t)
	ctx := context.Background()
	first := time.Date(2026, 1, 1, 12, 0, 0, 0, time.FixedZone("test", 3*60*60))
	second := first.Add(24 * time.Hour)
	third := second.Add(24 * time.Hour)
	entries := []*domain.Entry{
		{Path: "v/old", Name: "Old", Description: "searchable", Date: "1988", CreatedAt: first, UpdatedAt: third,
			Files: []domain.File{{Filename: "game.rom", Filepath: "v/old/game.rom", SHA256: "abc123"}}},
		{Path: "v/new", Name: "New", Date: "1990", CreatedAt: second, UpdatedAt: second},
		{Path: "v/undated", Name: "Undated", CreatedAt: third, UpdatedAt: third},
		{Path: "v/null", Name: "Null", CreatedAt: third, UpdatedAt: third},
	}
	require.NoError(t, repo.SaveEntriesAndAuthors(ctx, entries, nil))
	_, err := repo.db.ExecContext(ctx, "UPDATE entries SET date = NULL WHERE path = ?", "v/null")
	require.NoError(t, err)
	paths := func(sort, order string) []string {
		t.Helper()
		items, err := repo.GetEntries(ctx, EntryListOptions{Sort: sort, Order: order, Limit: 10})
		require.NoError(t, err)
		result := make([]string, 0, len(items))
		for _, item := range items {
			result = append(result, item.Path)
		}
		return result
	}
	assert.Equal(t, []string{"v/null", "v/old", "v/undated", "v/new"}, paths("updated_at", "desc"))
	assert.Equal(t, []string{"v/new", "v/null", "v/old", "v/undated"}, paths("updated_at", "asc"))
	assert.Equal(t, []string{"v/old", "v/new", "v/null", "v/undated"}, paths("date", "asc"))
	assert.Equal(t, []string{"v/new", "v/old", "v/null", "v/undated"}, paths("date", "desc"))
	assert.Equal(t, "v/old", paths("created_at", "asc")[0])

	check := func(item *domain.Entry) {
		t.Helper()
		assert.True(t, item.CreatedAt.Equal(first), "added timestamp must survive round trip")
		assert.True(t, item.UpdatedAt.Equal(third), "updated timestamp must survive round trip")
	}
	entry, err := repo.GetEntryByPath(ctx, "v/old")
	require.NoError(t, err)
	check(entry)
	items, err := repo.GetEntries(ctx, EntryListOptions{Sort: "name", Limit: 10})
	require.NoError(t, err)
	for _, item := range items {
		if item.Path == "v/old" {
			check(item)
		}
	}
	items, err = repo.SearchEntries(ctx, FormatFTSQuery("searchable"), 10, 0)
	require.NoError(t, err)
	require.Len(t, items, 1)
	check(items[0])
	items, err = repo.SearchEntriesBySHA256(ctx, "abc123", 10, 0)
	require.NoError(t, err)
	require.Len(t, items, 1)
	check(items[0])

	entries[0].UpdatedAt = third.Add(24 * time.Hour)
	require.NoError(t, repo.SaveEntriesAndAuthors(ctx, entries[:1], nil))
	entry, err = repo.GetEntryByPath(ctx, "v/old")
	require.NoError(t, err)
	assert.True(t, entry.CreatedAt.Equal(first))
	assert.True(t, entry.UpdatedAt.Equal(entries[0].UpdatedAt))
}
