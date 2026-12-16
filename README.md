# Team Kit for Claude Code

Showcase project (MIT). One versioned Claude Code setup for a whole dev team, built from scratch.

![VS Code session panel](docs/screenshots/vscode-session-panel.png)

- **Profiles**: a team baseline (CLAUDE.md, rules, skills, agents, output styles, settings, MCP servers) plus a personal profile on top; locked keys personal profiles cannot override
- **Installer** (`teamkit`): dry run, backups, idempotent, conflicts instead of overwrites, export edits back, secret scan
- **Releases**: checksum-verified bundle, hourly update (session hook, plus Task Scheduler, launchd or systemd)
- **Hook packs**: guard, evidence gate, style rules, decisions log, updater, session index
- **Marketplace**: every pack is a validated plugin; remote sources pinned by commit
- **Evals**: parallel agent attempts on isolated repos; pass@k, cost per pass, scope violations, unproven claims
- **VS Code panel**: sessions per project, last prompt and reply, resume in a terminal
- **MCP servers**: PostgreSQL in Rust (read-only enforced by the database), GitHub and Jira in TypeScript (writes opt-in)

## Numbers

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

## Install and keep up to date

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
- **settings.json**: merged into the user's own file (arrays unioned, personal values win). Team-locked keys such as `permissions.deny` and `hooks` cannot be overridden.
- **CLAUDE.md**: one marked block per profile; anything the user wrote outside the markers is kept.
- **A file the user edited** since the last install is a conflict: kept and reported, never overwritten silently.

## Hook packs

| Pack | Event | What it does |
|---|---|---|
| guard | PreToolUse | denies `rm -rf ~`, force push to main, `git reset --hard origin/main`, `curl \| sh`, destructive SQL, `--no-verify`, reading `.env` and keys; team patterns via env |
| evidence-gate | Stop | a reply claiming "done/fixed/passing" without a `Checked:` line is sent back once |
| style | Stop | em dashes, hype words and filler openers sent back once; code is exempt |
| decisions | UserPromptSubmit, SessionStart | "Decided: ..." lines go to `.claude/decisions.md`; the last 20 are given to each new session |
| updater | SessionStart | says when a newer release exists (checked hourly, 3 s timeout) |
| sessions | 4 events | session index for the VS Code panel, from documented fields only |

Hooks use only documented hook inputs and outputs. The transcript format is undocumented, so nothing parses it.

## Evals: compare setups on the same tasks

```text
$ teamkit-evals --tasks tasks.json --runs 10 --concurrency 8 \
    --variant "baseline=CLAUDE_CONFIG_DIR=/cfg/plain" --variant "kit=CLAUDE_CONFIG_DIR=/cfg/with-kit"
```

Each attempt:
1. gets a fresh git copy of the fixture;
2. runs `claude -p ... --output-format json`;
3. is scored on the task's check command, files touched outside the allowed list, turns, cost, and whether a claim came with evidence.

The repo includes a deterministic scripted agent for testing the harness: 60 attempts in 11 s at 8 in parallel. Those numbers measure the harness, not Claude. Running it against real Claude Code uses your plan quota.

## Architecture

| | |
|---|---|
| ![Context](docs/diagrams/1-context.png) | ![Containers](docs/diagrams/2-containers.png) |
| ![Deployment](docs/diagrams/3-deployment.png) | ![Data flow](docs/diagrams/4-data-flow.png) |
| ![Sequence](docs/diagrams/5-sequence.png) | ![Use cases](docs/diagrams/6-use-cases.png) |
| ![Modules](docs/diagrams/7-modules.png) | ![Data model](docs/diagrams/8-data-model.png) |
| ![State machines](docs/diagrams/9-state-machines.png) | |

Decisions: `docs/adr/` (profiles and merge, documented hook fields only, releases and pinning, read-only MCP servers).

## Layout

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

## Limits

- Not run inside a live Claude Code session here. Hooks are tested by running the scripts the way Claude Code runs them, and plugins pass `claude plugin validate`.
- Evals against real Claude Code, and the GitHub and Jira servers against real accounts, are not measured yet; they need a plan quota and tokens.
- CI and release workflows are committed but have not run (GitHub Actions billing).
