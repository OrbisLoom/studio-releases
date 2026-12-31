# Changelog

## v0.1.3 (2026-12-31)

- **Headless & Bring-Your-Own-Browser Mode**: Local daemon now serves Studio's built Web UI SPA natively via `staticDir`, with seamless same-origin `?token=` session bootstrap and URL token scrubbing.
- **Zero-Electron CLI Launcher**: Added `npx github:OrbisLoom/studio-releases` (`orbis-studio`) — ~1.1 MB runtime download, no unsigned OS prompts, supports `--headless`, `--no-open`, `--port`, `--lan`.
- **Clean External Paths**: Fixed default Creative OS workspace directory so external Windows machines always store workspaces under `~/.orbisloom/creative-workspaces` instead of maintainer-local paths.
- **Optional Lazy `esbuild`**: Deferred `esbuild` loading to on-demand TS slot compilation so the core daemon boots cleanly in pure Node.js 20+.
- **Cloudflare R2 CDN & Auto-Prune**: All installers and Ed25519-signed Layer-2 OTA payloads are distributed via `https://dl.orbisloom.com/studio/`, automatically pruning superseded versioned artifacts on release.
