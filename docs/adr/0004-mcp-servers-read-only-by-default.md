# 4. MCP servers: read-only by default, enforced where it counts

Date: 2026-12-16 · Status: accepted

## Decision
- Postgres (Rust, official `rmcp` SDK): every query runs in `BEGIN READ ONLY` with `SET LOCAL statement_timeout`, wrapped in `json_agg` with a row cap. A statement check refuses anything but one SELECT/WITH/VALUES/TABLE first, for a clear message. One connection behind a mutex, so concurrent calls cannot interleave transactions.
- GitHub and Jira (TypeScript, official SDK): read tools always; write tools (comment) are registered only with `GITHUB_ALLOW_WRITE=1` / `JIRA_ALLOW_WRITE=1`. Results are trimmed to the fields an agent uses; Jira ADF is turned into plain text.
- Refusals and API errors are tool results with `isError`, not protocol errors, so the model reads the reason.

## Why Rust for Postgres
A single static binary per platform, no runtime to install, and the database server is the one most likely to run on locked-down machines.

## Consequences
- Tested over real stdio against Postgres 17: 11 checks, including a role that may DELETE still being refused by the read-only transaction, and 20 concurrent calls.
