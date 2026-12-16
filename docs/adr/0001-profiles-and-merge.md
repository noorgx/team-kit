# 1. Profiles layered into the real config dir, with a manifest

Date: 2026-12-16 · Status: accepted

## Context
A team wants one baseline (rules, skills, agents, hooks, permissions) and each developer wants extras. People also edit their own `~/.claude`. The kit must not destroy those edits, and must be safe to run every hour.

## Decision
- Profiles are folders laid out like `~/.claude`: team baseline first, then one personal profile.
- `settings.json` is deep-merged into the user's existing file: arrays unioned, personal scalars win, keys in `teamkit.json` `locked` (for example `permissions.deny`, `hooks`) cannot be overridden by personal profiles.
- `CLAUDE.md` gets one marked block per layer; text outside the markers is the user's and is kept.
- Every other file is copied. `.teamkit/manifest.json` records each file's hash at install. A file whose hash changed locally is a conflict: left alone and reported, unless `--force`. `teamkit export` sends such edits back into a profile for a pull request.
- Anything about to be overwritten is copied to `.teamkit/backups/<time>/` first. A second run with no kit change writes nothing.

## Options considered
- Symlinks into a checkout: no copies, but edits change the shared checkout directly, Windows needs developer mode, and one broken link breaks Claude Code's config.
- A full replace of `~/.claude`: simple, and it deletes people's own settings.

## Consequences
- Tested: 16 installer tests in temporary config dirs (idempotency, conflicts, backups, locked keys, user text kept).
