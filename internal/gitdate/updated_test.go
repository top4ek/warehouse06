package gitdate

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestBatchDirectoryLastCommitTimes_ownContentsOnly(t *testing.T) {
	dir := t.TempDir()
	runGit(t, dir, "init")
	runGit(t, dir, "config", "user.email", "test@example.com")
	runGit(t, dir, "config", "user.name", "Test")
	write := func(name, contents string) {
		t.Helper()
		full := filepath.Join(dir, name)
		require.NoError(t, os.MkdirAll(filepath.Dir(full), 0o755))
		require.NoError(t, os.WriteFile(full, []byte(contents), 0o644))
	}
	commit := func(date string) {
		t.Helper()
		runGit(t, dir, "add", ".")
		runGit(t, dir, "commit", "--date="+date, "-m", "Update catalog")
	}
	const first = "2026-01-01T10:00:00+03:00"
	const added = "2026-02-01T10:00:00+03:00"
	const replaced = "2026-03-01T10:00:00+03:00"
	const removed = "2026-04-01T10:00:00+03:00"
	const edited = "2026-05-01T10:00:00+03:00"
	const nested = "2026-06-01T10:00:00+03:00"
	const parent = "2026-07-01T10:00:00+03:00"
	write("README.md", "Archive")
	write("vector06c/README.md", "Platform")
	write("vector06c/игра\t test/README.md", "Card")
	write("vector06c/игра\t test/child/README.md", "Nested card")
	commit(first)
	directories := []string{".", "vector06c", "vector06c/игра\t test", "vector06c/игра\t test/child", "missing"}
	check := func(cardDate, childDate, platformDate, rootDate string) {
		t.Helper()
		dates, err := BatchDirectoryLastCommitTimes(context.Background(), dir, directories)
		require.NoError(t, err)
		assert.Equal(t, mustDate(t, cardDate), dates[directories[2]])
		assert.Equal(t, mustDate(t, childDate), dates[directories[3]])
		assert.Equal(t, mustDate(t, platformDate), dates[directories[1]])
		assert.Equal(t, mustDate(t, rootDate), dates[directories[0]])
		assert.NotContains(t, dates, "missing")
	}
	write("vector06c/игра\t test/program.rom", "First version")
	commit(added)
	check(added, first, first, first)
	write("vector06c/игра\t test/program.rom", "Replacement")
	commit(replaced)
	check(replaced, first, first, first)
	require.NoError(t, os.Remove(filepath.Join(dir, "vector06c/игра\t test/program.rom")))
	commit(removed)
	check(removed, first, first, first)
	write("vector06c/игра\t test/README.md", "Corrected description and metadata")
	commit(edited)
	check(edited, first, first, first)
	write("vector06c/игра\t test/child/cover.png", "New picture")
	commit(nested)
	check(edited, nested, first, first)
	write("vector06c/README.md", "Changed platform description")
	write("README.md", "Changed archive description")
	commit(parent)
	check(edited, nested, parent, parent)
	write("vector06c/rejected/README.md", "Invalid metadata: not in parsed cards")
	write("vector06c/rejected/file.rom", "New program")
	commit("2026-08-01T10:00:00+03:00")
	check(edited, nested, parent, parent)
	require.NoError(t, os.RemoveAll(filepath.Join(dir, "vector06c/rejected")))
	commit("2026-09-01T10:00:00+03:00")
	check(edited, nested, parent, parent)
	write("vector06c/игра\t test/README.md", "Uncommitted description")
	check(edited, nested, parent, parent)
}
