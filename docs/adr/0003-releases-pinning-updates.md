# 3. Releases with checksums, a marketplace pinned by commit, hourly updates

Date: 2026-12-16 · Status: accepted

## Decision
- A `v*` tag builds a single JSON bundle (profiles + packs) and `SHA256SUMS`, plus Rust binaries for 3 platforms and the `.vsix`. `teamkit update` downloads the bundle and refuses it if the hash differs.
- Marketplace entries for our packs are `git-subdir` sources with a full 40-character `sha`; the release job pins them to the tagged commit. `teamkit marketplace check` fails CI on any remote source without a `sha`, third-party ones included.
- Updates arrive two ways: the `updater` pack tells the session when a newer release exists (checked at most hourly, 3 s timeout), and `teamkit schedule` sets up an hourly job (Task Scheduler, launchd, systemd user timer), printed unless `--apply`.

## Options considered
- npm package for the kit content: versioned, but the content is config, not code, and teams would need a registry for private kits.
- Branch-tracking plugins: always fresh, and a bad push reaches everyone at once.

## Consequences
- A team reviews a release once; everyone runs exactly those bytes.
- Tested: a tampered bundle is refused and nothing is installed; a good one updates from 0.1.0 to 0.2.0 with the personal profile kept.
