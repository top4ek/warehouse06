package gitdate

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"strings"
	"time"
)

// BatchDirectoryLastCommitTimes returns the latest author date for each card's
// own contents. Files belong to the nearest card directory, so changes to a
// parent or a separate nested card do not update this card.
func BatchDirectoryLastCommitTimes(ctx context.Context, repoDir string, directories []string) (map[string]time.Time, error) {
	result := make(map[string]time.Time, len(directories))
	if len(directories) == 0 {
		return result, nil
	}
	if _, err := os.Stat(filepath.Join(repoDir, ".git")); os.IsNotExist(err) {
		return result, nil
	}

	cmd := exec.CommandContext(ctx, "git",
		"-c", "core.hooksPath=/dev/null",
		"-c", "safe.directory="+repoDir,
		"log", "--no-renames", "--format=COMMIT\t%aI", "--name-status", "-z", "--",
	)
	cmd.Dir = repoDir
	cmd.WaitDelay = 10 * time.Second
	out, err := cmd.Output()
	if err != nil {
		if exitErr, ok := err.(*exec.ExitError); ok && len(exitErr.Stderr) > 0 {
			return nil, fmt.Errorf("git log updates: %w: %s", err, strings.TrimSpace(string(exitErr.Stderr)))
		}
		return nil, fmt.Errorf("git log updates: %w", err)
	}

	wanted := make(map[string]bool, len(directories))
	for _, directory := range directories {
		wanted[filepath.ToSlash(directory)] = true
	}
	// Historical README paths also define card boundaries: a deleted card or
	// one rejected by the parser must not donate its updates to its parent.
	boundaries := make(map[string]bool, len(wanted))
	for directory := range wanted {
		boundaries[directory] = true
	}
	history := string(out)
	for remaining := history; remaining != ""; {
		token, rest, _ := strings.Cut(remaining, "\x00")
		remaining = rest
		if path.Base(token) == "README.md" {
			boundaries[path.Dir(token)] = true
		}
	}
	var current time.Time
	remaining := history
	for remaining != "" {
		token, rest, _ := strings.Cut(remaining, "\x00")
		remaining = rest
		token = strings.TrimPrefix(token, "\n")
		if token == "" {
			continue
		}
		if strings.HasPrefix(token, "COMMIT\t") {
			current, err = time.Parse(time.RFC3339, strings.TrimPrefix(token, "COMMIT\t"))
			if err != nil {
				return nil, fmt.Errorf("parse git update date %q: %w", token, err)
			}
			continue
		}
		filename, rest, ok := strings.Cut(remaining, "\x00")
		if !ok {
			return nil, fmt.Errorf("missing path in git update history for status %q", token)
		}
		remaining = rest
		for directory := path.Dir(filename); ; directory = path.Dir(directory) {
			if boundaries[directory] {
				if wanted[directory] && current.After(result[directory]) {
					result[directory] = current
				}
				break
			}
			if directory == "." {
				break
			}
		}
	}
	return result, nil
}
