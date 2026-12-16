---
name: release-notes
description: Draft release notes from merged pull requests since the last tag. Use when preparing a release or when asked what changed.
allowed-tools: Bash(git log:*), Bash(git describe:*), Bash(git tag:*)
---

# Release notes

1. `git describe --tags --abbrev=0` for the last tag; `git log <tag>..HEAD --merges --pretty=%s%n%b`.
2. Group into Added, Changed, Fixed. One line each, user-facing words, PR number at the end.
3. Leave out refactors and CI changes unless they change behaviour.
