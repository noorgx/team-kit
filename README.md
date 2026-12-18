# Team Kit for Claude Code: one versioned setup for a whole dev team

Showcase project (MIT). One versioned Claude Code setup for a whole dev team, built from scratch.

- **Profiles:** a team baseline (CLAUDE.md, rules, skills, agents, output styles, settings, MCP servers) plus a personal profile on top; locked keys personal profiles cannot override.
- **Installer** (`teamkit`): dry run, backups, idempotent, conflicts instead of overwrites, export edits back, secret scan.
- **Releases:** checksum-verified bundle, hourly update (session hook, plus Task Scheduler, launchd or systemd).
- **Hook packs:** guard, evidence gate, style rules, decisions log, updater, session index.
- **Marketplace:** every pack is a validated plugin; remote sources pinned by commit.
- **Evals:** parallel agent attempts on isolated repos; pass@k, cost per pass, scope violations, unproven claims.
- **VS Code panel:** sessions per project, last prompt and reply, resume in a terminal.
- **MCP servers:** PostgreSQL in Rust (read-only enforced by the database), GitHub and Jira in TypeScript (writes opt-in).

![VS Code session panel](docs/screenshots/01-vscode-session-panel.png)

## Results

| Part | Check | Result |
|---|---|---|
| Installer | tests in temporary config dirs (layering, idempotency, conflicts, backups, export, secret scan, update, schedule, marketplace) | **16 of 16** |
| Hook packs | each script run as Claude Code runs it (stdin JSON, exit codes, outputs) | **34 of 34** |
| Plugins | `claude plugin validate` (Claude Code 2.1.348): 6 packs + marketplace | **all pass** |
| Postgres MCP (Rust) | end to end over stdio against Postgres 17 + unit tests | **11 of 11** + 3 |
| GitHub / Jira MCP | real MCP clients against a mock API (trimming, ADF to text, write gating, 429 retry, errors) | **7 of 7** |
| Evals | scoring, pass@k, parallel runner | **6 of 6** |
| VS Code panel | session index, XSS escaping, CSP nonce; packaged `.vsix` 7.3 KB | **3 of 3** |
| Release | tampered bundle refused, nothing installed; good bundle 0.1.0 to 0.2.0 with personal profile kept | pass |

80 automated checks. `clippy -D warnings` and `rustfmt` are clean, and the repo's own secret scan is clean.

## What testing found

- **Release:** a tampered bundle is refused and nothing is installed (see Results).
- **Broken `teamkit` command (fixed):** `bin` pointed to `dist/cli.js`, but the build writes `dist/src/cli.js`. CI called the right path, so tests passed while an installed `teamkit` command would fail. Found on a fresh run for the screenshots; `bin` now points to the built file.
- **Local edits:** a CLAUDE.md note outside the kit's markers stayed after re-plan (15 unchanged); an edited agent file became a conflict, not an overwrite.

## How it works

Install and keep up to date:

```text
$ teamkit plan --personal example
teamkit 0.1.0 -> C:/Users/dev/.claude (dry run, nothing written)
  create    CLAUDE.md
  create    agents/reviewer.md
  ...
16 files: 16 new, 0 changed, 0 unchanged, 0 conflicts
  mcp: claude mcp add --scope user --env DATABASE_URL=${TEAMKIT_PG_URL} postgres -- teamkit-mcp-postgres

$ teamkit install --personal example        # backups first; MCP commands printed (--mcp apply runs them)
$ teamkit install --personal example
16 files: 0 new, 0 changed, 16 unchanged, 0 conflicts

$ teamkit status                             # files changed since the install
$ teamkit export --to personal               # send local edits back to the kit (secret scan first)
$ teamkit update                             # latest release, SHA-256 checked
$ teamkit schedule --apply                   # hourly update job for this OS
```

How install handles each kind of file:
- **settings.json:** merged into the user's own file (arrays unioned, personal values win). Team-locked keys such as `permissions.deny` and `hooks` cannot be overridden.
- **CLAUDE.md:** one marked block per profile; anything the user wrote outside the markers is kept.
- **A file the user edited** since the last install is a conflict: kept and reported, never overwritten silently.

Hook packs:

| Pack | Event | What it does |
|---|---|---|
| guard | PreToolUse | denies `rm -rf ~`, force push to main, `git reset --hard origin/main`, `curl \| sh`, destructive SQL, `--no-verify`, reading `.env` and keys; team patterns via env |
| evidence-gate | Stop | a reply claiming "done/fixed/passing" without a `Checked:` line is sent back once |
| style | Stop | em dashes, hype words and filler openers sent back once; code is exempt |
| decisions | UserPromptSubmit, SessionStart | "Decided: ..." lines go to `.claude/decisions.md`; the last 20 are given to each new session |
| updater | SessionStart | says when a newer release exists (checked hourly, 3 s timeout) |
| sessions | 4 events | session index for the VS Code panel, from documented fields only |

Hooks use only documented hook inputs and outputs. The transcript format is undocumented, so nothing parses it.

Evals: compare setups on the same tasks.

```text
$ teamkit-evals --tasks tasks.json --runs 10 --concurrency 8 \
    --variant "baseline=CLAUDE_CONFIG_DIR=/cfg/plain" --variant "kit=CLAUDE_CONFIG_DIR=/cfg/with-kit"
```

Each attempt:
1. gets a fresh git copy of the fixture;
2. runs `claude -p ... --output-format json`;
3. is scored on the task's check command, files touched outside the allowed list, turns, cost, and whether a claim came with evidence.

The repo includes a deterministic scripted agent for testing the harness: 60 attempts in 11 s at 8 in parallel. Those numbers measure the harness, not Claude. Running it against real Claude Code uses your plan quota.

Layout:

```
profiles/team, profiles/personal/*   the content a team edits
packs/*                              hook packs (each a plugin)
.claude-plugin/marketplace.json      the kit's marketplace, sources pinned by sha
cli/                                 teamkit installer (TypeScript, no runtime dependencies)
mcp/postgres-rs/                     PostgreSQL MCP server (Rust, rmcp)
mcp/servers-ts/                      GitHub and Jira MCP servers (TypeScript)
evals/                               parallel evals harness
vscode/                              session panel extension
.github/workflows/                   ci (3 OS), release (on v* tags)
```

## Screenshots

<!-- gallery:screenshots:start -->
4 screenshots from local runs (showcase, not client data).

<table>
<tr><td width="50%" valign="top"><a href="docs/screenshots/01-vscode-session-panel.png"><img src="docs/screenshots/01-vscode-session-panel.png" alt="VS Code session panel: sessions per project, last prompt and reply, resume in a terminal"></a><br><sub>VS Code session panel: sessions per project, last prompt and reply, resume in a terminal</sub></td><td width="50%" valign="top"><a href="docs/screenshots/02-plan-dry-run.png"><img src="docs/screenshots/02-plan-dry-run.png" alt="Dry run into an empty config dir: 16 new files, MCP add commands printed, nothing written"></a><br><sub>Dry run into an empty config dir: 16 new files, MCP add commands printed, nothing written</sub></td></tr>
<tr><td width="50%" valign="top"><a href="docs/screenshots/03-local-edit-conflict.png"><img src="docs/screenshots/03-local-edit-conflict.png" alt="After a local edit: status flags the file, the next plan reports a conflict instead of overwriting"></a><br><sub>After a local edit: status flags the file, the next plan reports a conflict instead of overwriting</sub></td><td width="50%" valign="top"><a href="docs/screenshots/04-tests.png"><img src="docs/screenshots/04-tests.png" alt="Installer tests 16 of 16, hook pack tests 34 of 34"></a><br><sub>Installer tests 16 of 16, hook pack tests 34 of 34</sub></td></tr>
</table>
<!-- gallery:screenshots:end -->

## Architecture

<!-- gallery:architecture:start -->
Nine draw.io diagrams; source in `docs/diagrams/architecture.drawio`. Click for full size.

<table>
<tr><td width="33%" valign="top"><a href="docs/diagrams/1-context.png"><img src="docs/diagrams/1-context.png" alt="1. System context"></a><br><sub>1. System context</sub></td><td width="33%" valign="top"><a href="docs/diagrams/2-containers.png"><img src="docs/diagrams/2-containers.png" alt="2. Containers"></a><br><sub>2. Containers</sub></td><td width="33%" valign="top"><a href="docs/diagrams/3-deployment.png"><img src="docs/diagrams/3-deployment.png" alt="3. Deployment"></a><br><sub>3. Deployment</sub></td></tr>
<tr><td width="33%" valign="top"><a href="docs/diagrams/4-data-flow.png"><img src="docs/diagrams/4-data-flow.png" alt="4. Data flow"></a><br><sub>4. Data flow</sub></td><td width="33%" valign="top"><a href="docs/diagrams/5-sequence.png"><img src="docs/diagrams/5-sequence.png" alt="5. Sequence: update"></a><br><sub>5. Sequence: update</sub></td><td width="33%" valign="top"><a href="docs/diagrams/6-use-cases.png"><img src="docs/diagrams/6-use-cases.png" alt="6. Use cases"></a><br><sub>6. Use cases</sub></td></tr>
<tr><td width="33%" valign="top"><a href="docs/diagrams/7-modules.png"><img src="docs/diagrams/7-modules.png" alt="7. Modules"></a><br><sub>7. Modules</sub></td><td width="33%" valign="top"><a href="docs/diagrams/8-data-model.png"><img src="docs/diagrams/8-data-model.png" alt="8. Data model"></a><br><sub>8. Data model</sub></td><td width="33%" valign="top"><a href="docs/diagrams/9-state-machines.png"><img src="docs/diagrams/9-state-machines.png" alt="9. State machines"></a><br><sub>9. State machines</sub></td></tr>
</table>
<!-- gallery:architecture:end -->

## Run it

```bash
teamkit plan --personal example      # dry run, nothing written
teamkit install --personal example   # backups first
teamkit status
teamkit update
```

## Cloud version

None. The kit installs into a local Claude Code config directory; releases are checksum-verified bundles from `v*` tags.

## Decisions

<!-- gallery:decisions:start -->
- [1. Profiles layered into the real config dir, with a manifest](docs/adr/0001-profiles-and-merge.md)
- [2. Hook packs use only documented hook fields; one source, two delivery paths](docs/adr/0002-hooks-from-documented-fields-only.md)
- [3. Releases with checksums, a marketplace pinned by commit, hourly updates](docs/adr/0003-releases-pinning-updates.md)
- [4. MCP servers: read-only by default, enforced where it counts](docs/adr/0004-mcp-servers-read-only-by-default.md)
<!-- gallery:decisions:end -->

## Limits

- Not run inside a live Claude Code session here. Hooks are tested by running the scripts the way Claude Code runs them, and plugins pass `claude plugin validate`.
- Evals against real Claude Code, and the GitHub and Jira servers against real accounts, are not measured yet; they need a plan quota and tokens.
- CI and release workflows are committed but have not run (GitHub Actions billing).
