# Working on warehouse06

## Use the Makefile

Run `make` targets from the repository root. The [Makefile](Makefile) is the default entry point for starting the app, building it, and running checks. Use `make help` to find the appropriate target instead of reconstructing its Docker Compose, Go, or npm commands.

- **Run the app:** Reuse the running dev stack if it is already up. Otherwise run `make dev`; it creates missing dev configuration, builds the images, and starts the backend and frontend. Do not start the services manually with Docker Compose. Open <http://localhost:5173> for the UI or check <http://localhost:8080/ping> for backend readiness. Use `make down` when you need to stop the stack.
- **Check a feature while developing:** Prefer the relevant Make target (`make test` for Go, `make fe-test` for frontend unit tests, `make e2e` for browser tests). For a fast iteration, you may run one specific test directly inside the appropriate project container, selecting it by name. Use the same environment and required flags as the corresponding Make target; the recipes in `Makefile` are the reference. This exception is for one selected test, not for launching the app or replacing a full test run.
- **Final verification:** Run `make ci` for the full check before handing off code changes. It runs the frontend and Go checks and tests, browser E2E tests, emulator vendor checks, and a production image build and smoke test. A passing focused test or a subset of targets does not replace `make ci`. If it fails or cannot run, report that explicitly rather than claiming full verification.

For production configuration and dependency maintenance, see [README.md](README.md#quick-start).
