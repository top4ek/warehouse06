# warehouse06

A catalog of retro software for Soviet home computers: Vector-06C, BK, Radio-86RK, and more.
Content lives in the `storage/` git tree (markdown + files), is indexed in SQLite, and is served via a Go API and React SPA.
Content repo can be found [here](https://github.com/top4ek/retro_files).

Inspired by [caglrc.cc/scalar](https://caglrc.cc/scalar/categories/all/).

WARNING: Neuroslop ahead.

## Stack

| Layer | Technologies |
|-------|--------------|
| Backend | Go 1.27.4, chi, SQLite (FTS5), goldmark, bluemonday |
| Frontend | React 19, TypeScript, Vite, Ant Design |
| Emulator | [vector06js](https://github.com/svofski/vector06js) — vendored in `frontend/emulator-src/`, bundled at build time |
| Containers | Podman/Docker, Alpine 3.24/3.25; Debian 13 (E2E); Node.js 24 LTS; reflex (dev) |

## Repository layout

```
cmd/server/           — HTTP server entry point
internal/
  config/             — config (YAML + env)
  delivery/http/      — REST API
  parser/             — README.md and frontmatter parsing
  repository/         — SQLite + FTS
  sync/               — storage sync from git remote
  staticfiles/        — storage, frontend/dist, and emulator static files
frontend/
  src/                — React SPA
  emulator-src/       — vector06js sources (vendored, no nested .git)
  scripts/            — emulator bundle build and vendor updates
  public/emulator/    — build output (gitignored)
  dist/               — production SPA + emulator build
storage/              — content (platforms, authors, ROM/FDD/zip)
build/
  dev/                — dev image, reflex
  prod/               — production Containerfile, compose example
```

## Quick start

### Requirements

- Docker or Podman (with Compose)
- git
- make

Go, Node.js, and CGO toolchains run inside containers — nothing extra on the host.

Run `make help` for all targets.

### First-time setup

```bash
make setup
```

### Development

```bash
make dev
# or: make setup && make up-build
```

- Backend: http://localhost:8080 (reflex restarts Go on changes)
- Frontend: http://localhost:5173 (Vite HMR)

Health check: `curl http://localhost:8080/ping` → `pong`.

On a cold Go build cache, the backend compiles SQLite before `/ping` comes up.
Compose waits for that health check before it starts the frontend.

### Production

```bash
make prod    # copies build/prod/config.yaml.example if needed, then compose up --build
```

Compose file: [`build/prod/docker.compose.example.yaml`](build/prod/docker.compose.example.yaml). Example config: [`build/prod/config.yaml.example`](build/prod/config.yaml.example).

Production uses a persistent SQLite database in the `warehouse06-data` Docker volume (`file:/app/data/warehouse06.db`). Content is mounted from `storage/` at the repository root.

The image is built from [`build/prod/Containerfile`](build/prod/Containerfile): Node frontend build → Go server build → Alpine runtime.

Production JS and CSS bundles, imported UI assets, and generated emulator
bundles use content-hashed filenames. The browser revalidates the HTML and
can cache hashed files long-term. Missing hashes return `404` rather than
serving a different version under an old URL; reload an old tab if it
requests a lazy bundle that was removed in a deployment.

Import UI artwork from `frontend/src/assets/`. Use `?no-inline` when the
browser should cache it as a separate file.

Container images are not pinned by digest or software patch version:
`golang:1.27-alpine` and `node:24-alpine` follow the latest patches in their
supported software branches and the newest Alpine variant published upstream;
`alpine:latest` follows the latest stable Alpine release. E2E uses
`node:24-trixie` (Debian 13, the current stable Debian release), and the linter
uses `golangci/golangci-lint:v2.15-alpine`. Build with `--pull` to refresh
these moving tags; Make build targets already do this. CI checks for the
latest Go 1.27 patch.

`make ci` also pulls the frontend image and rebuilds the E2E image before
running browser tests, so cached images cannot retain browsers from an older
Playwright version after a dependency update.
The frontend CI container installs `patch` before running vendor script tests,
which exercise applying emulator patches.
The E2E image uses `C.UTF-8` so Chromium preserves Unicode download filenames.

### Dependency maintenance

The December 5, 2026 refresh rechecked [Go releases](https://go.dev/dl/),
[Node 24 releases](https://nodejs.org/dist/index.json) and
[Alpine stable](https://dl-cdn.alpinelinux.org/alpine/latest-stable/releases/x86_64/latest-releases.yaml):
The selected branches ship Go 1.27.4 and Node 24.23.0. The Go builder
uses Alpine 3.24.4; the Node Alpine images and production runtime use Alpine 3.25.0.
Go module and npm lockfiles record the library updates; the emulator pins
[zip.js 2.25.1](https://github.com/gildas-lormeau/zip.js/releases/tag/v2.25.1).
Playwright is kept aligned between the frontend package and E2E image.

Supported compatible branches take precedence over the newest major:
Node stays on 24 LTS, goldmark on v1, and YAML on the maintained
`go.yaml.in/yaml/v3` path. `cleanenv` still requires the old YAML module
transitively. TypeScript stays on 6.0 because the selected stable
`typescript-eslint` does not support TypeScript 7.

The refreshed npm lockfile reports **zero vulnerabilities** in `npm audit`,
including development dependencies. Updating `typescript-eslint` to 8.74.0
also removes the previous minimatch advisory chain; no overrides are needed.

## Configuration

Example YAML config: [`build/dev/config.yaml.example`](build/dev/config.yaml.example).

| Parameter | Description |
|-----------|-------------|
| `storage_dir` | Path to the content directory (default `storage`) |
| `storage_url` | Git remote for periodic sync |
| `server.port` | HTTP port (8080) |
| `gopher.enabled` | Enable the read-only Gopher TCP service (default `true`, env `GOPHER_ENABLED`) |
| `gopher.listen_addr` | Internal TCP bind address (default `:7070`, env `GOPHER_LISTEN_ADDR`) |
| `gopher.host` | Public hostname advertised in menus (default `localhost`, env `GOPHER_HOST`) |
| `gopher.port` | Public port advertised in menus (default `7070`, env `GOPHER_PORT`) |
| `database.dsn` | SQLite DSN (`:memory:` or file path) |
| `sync.interval_hours` | Sync interval in hours; `0` — startup only |

Precedence: defaults → YAML → environment variables (env wins).

To load a YAML file, set `CONFIG_PATH` to its path. If `CONFIG_PATH` is unset or points to a missing file, the app uses only defaults + environment variables.

## Gopher

Gopher is enabled by default in development and production. Set `gopher.enabled: false` or `GOPHER_ENABLED=false` to disable it.
Connect to `gopher://localhost:7070/` in the development stack.
Menus provide platforms, authors, tags, search, entry cards, full text and original file downloads.
The service shares the current library catalog with HTTP and follows the same file extension restrictions.
Menus and generated text use UTF-8; menus are paginated and limited to 32 KiB, 800 lines, 255 bytes per line and 72 display columns per label.
Full texts larger than 24 KiB after conversion open directly on the first page of a text menu, with previous/next page and entry-card links at the bottom.
Shorter texts retain the plain-text view.
The threshold counts UTF-8 text after normalization and wrapping, including CRLF line endings but excluding dot-stuffing and the protocol terminator.
Pages preserve paragraphs where possible, then sentences; a long sentence may exceed the 24 KiB target, but the complete menu must still fit the limits above.
When a hard limit requires splitting a sentence, pages split at word boundaries, or at UTF-8 character boundaries for an oversized word.
Page links use a zero-based `page` parameter and read the current catalog content on each request; updating a document can change its page boundaries.
Legacy `/text?path=...` selectors follow the same rules, so a long document now returns a menu rather than plain text; reopen its entry card if an old bookmark declares text type `0`.

For Lynx in a UTF-8 terminal, explicitly set the assumed document and display charsets:

```sh
lynx -assume_charset=UTF-8 -display_charset=UTF-8 gopher://localhost:7070/
```

Lynx's default assumed charset can garble Cyrillic Gopher menus even when the terminal uses UTF-8.

For a public deployment, set `gopher.host` in `build/prod/config.yaml` to the hostname clients can reach. Production Compose publishes `70:7070` by default, and the sample config advertises port 70 while keeping `gopher.listen_addr: ":7070"`.
The advertised public address is independent of the listener address.
Long search queries use compact page links backed by an in-memory FIFO cache of 512 distinct long queries.
Those links expire on restart or after eviction; the client receives an explicit search-expired error and can re-enter the query.
Short search queries remain embedded in their page links.
Requests must fit within 4096 bytes including CRLF and arrive within 60 seconds.
Transfers refresh a 60-second write timeout for each chunk of at most 512 bytes, allowing downloads to continue beyond one minute.
An enabled Gopher listener that cannot start causes the backend startup to fail.
Gopher closes its connections during backend shutdown.

This is a native Gopher TCP service; it does not expose Gopher menus over HTTP(S).
Acceptance is covered by automated TCP tests; testing on a physical Vector-06C is outside the scope of this feature.

## API

Interactive documentation (schemas, parameters, try-it-out) is served at `/api/docs` when the server is running, generated from the OpenAPI spec at [`internal/delivery/http/docs/openapi.yaml`](internal/delivery/http/docs/openapi.yaml).

All routes are under the `/api` prefix:

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/status` | Sync status |
| GET | `/api/entries` | Entry list (filters, pagination) |
| GET | `/api/entries/search` | Full-text search (FTS) |
| GET | `/api/entries/{path}` | Single entry by path |
| GET | `/api/authors` | Author list |
| GET | `/api/authors/{dir}` | Author page |
| GET | `/api/tags` | Tags |
| GET | `/api/platforms` | Platforms |

Static files:

- `/` — React SPA from `frontend/dist`
- `/emulator/` — vector06js (build bundle)
- `/{platform}/...` — files from `storage/` (ROM, FDD, zip, images)

## Content (`storage/`)

Each entry is a directory with a `README.md` (frontmatter + markdown). Top-level platforms include `vector06c`, `bk`, `rk86`, `authors`, …

The syncer can pull updates from `storage_url` on startup (and on a schedule).

`Added` / `Date added` uses the author date of the commit that first added the
entry's README, following Git-detected renames and moves. Later edits do not
change that date. Dates are recomputed when the catalog is rebuilt, including
on server startup, so restarting an updated server corrects previously
misdated entries. If Git history provides no date, the rebuild time is used.

`Updated` uses the latest commit author date affecting the card's own contents:
description, metadata, images, and added, changed, or deleted files. Changes to
parent directories or separate nested cards do not update it. Without history,
it falls back to the added date. Rebuilding alone does not refresh Git-backed dates.

Home shows the 12 most recently updated cards, including newly added cards,
once each, with both added and updated dates. Platforms, popular tags, and authors
appear below this list, with equal-height panels when arranged in one row.
Browse supports updated, added, work date, and name sorting in either direction;
cards without a work date always come last. Updated, newest first, is the default
unless a visitor already has a saved sorting preference.

## Vector-06C cassette audio

In **Files**, press the play/download icon next to a `.rom`, `.com`, `.bin` or
`.r0m` to open the cassette panel. Choose **Regular** or **Turbo** to play through the
computer’s cassette input, or use the download icon on that row to save the
complete `.wav` or `-turbo.wav` without interrupting playback.

**Turbo** sends one recording: the standard ROM loads LOADFM,
then LOADFM receives the program. Once LOADFM signals completion, reset with
the boot ROM disabled (Blk+SBR, or F12 in vector06js) to run the loaded program.
Turbo loads at `$0100` and supports nonempty binaries up to 64,256 bytes.
Use **Regular** for `.r0m` (address `$0000`) and other files that
cannot use Turbo.

Press the active mode again to cancel or stop. Choosing a different file or
mode stops the previous recording and starts the new one from the beginning.
Opening or closing the panel does not affect playback or a WAV download.
The panel opens without changing the page’s scroll position. Keyboard focus
starts on **Regular**; press **Esc** to close the panel and return to the cassette button.

## Vector-06C emulator

The built-in emulator is vendored upstream code without a nested git repo:

1. Sources in [`frontend/emulator-src/`](frontend/emulator-src/), pinned versions in [`vendor.lock.json`](frontend/emulator-src/vendor.lock.json).
2. `npm run build:emulator` (via `make dev` or `make ci`) — concatenates JS and copies zip.js (Web Workers) and assets into `public/emulator/`.
3. Vite copies `public/emulator/` to `dist/emulator/`.

### Updating emulator upstream

```bash
make vendor-emulator                  # use refs from vendor.lock.json
make vendor-emulator REF=<sha>        # bump vector06js to a commit
```

Vendoring downloads the pinned GitHub commit tarballs over HTTPS and applies the
local iframe/input and zip.js integration patch from
`frontend/scripts/emulator.patch` with GNU `patch`; Git is not required, and
`REF` must be a full commit SHA. It also generates bin2wav types from
`frontend/scripts/bin2wav-tape.d.ts`. The check downloads the pinned archives
and compares the complete generated contents, including stale files, against
the pinned upstream sources and adaptations.
The vector06js pin includes [PR #1](https://github.com/svofski/vector06js/pull/1)
(`04caef171ce0d32e6815c98282847e5e11f6175e`), which fixes COM loading from URLs.
The existing loader regression runs as part of `npm run test:vendor`.

Commit vendored sources, the lock and adaptation changes together. Do not commit
`public/emulator/`.

## Tests

```bash
make test    # Go tests in dev backend container
make ci      # frontend build + tests (same as CI)
```

Go tests require CGO and the `sqlite_fts5` build tag (enabled automatically via `make test` / `make ci`):

```bash
CGO_ENABLED=1 go test -tags sqlite_fts5 ./...
```

Running bare `go test ./...` without these flags will fail on FTS5 schema initialization.

CI (`.github/workflows/ci.yml`) runs Go and frontend checks on GitHub runners,
Playwright E2E, vendor verification, production image build, Trivy scan and smoke test.
Successful pushes to `master` publish the Docker image. `make ci` runs the same
build and test checks locally in containers; vulnerability checks run separately
with `make vuln`, `npm audit` and Trivy.

Known pre-existing limitation: staging database filename construction does
not handle SQLite DSNs with query parameters (including the production
example's `?_journal_mode=WAL`); indexing fails with `Invalid _journal:
WAL.next`. This occurs with both old and refreshed images. The dependency
refresh smoke check used an isolated file-backed database without query
parameters; this limitation is not fixed by the upgrade.

## Make targets (summary)

| Target | Description |
|--------|-------------|
| `make help` | List all targets |
| `make setup` | Copy dev `.env` if missing |
| `make dev` | Start dev stack (`docker compose up --build`) |
| `make build` | Build production Docker image (`warehouse06:local`) |
| `make test` / `make ci` | Go tests / CI pipeline (in containers) |
| `make up` / `make prod` | Docker dev / production compose |
| `make vendor-emulator` | Refresh emulator sources (in container) |
| `make clean` | Remove build artifacts on bind mounts |

## Third-party licenses

- **vector06js** — BSD-style, Viacheslav Slavinsky ([svofski/vector06js](https://github.com/svofski/vector06js), [README](frontend/emulator-src/README.md))
- **i8080-js** — Alexander Demin ([begoon/i8080-js](https://github.com/begoon/i8080-js))
- **zip.js** — Gildas Lormeau ([gildas-lormeau/zip.js](https://github.com/gildas-lormeau/zip.js))
- **bin2wav** — Viacheslav Slavinsky ([svofski/bin2wav](https://github.com/svofski/bin2wav))
