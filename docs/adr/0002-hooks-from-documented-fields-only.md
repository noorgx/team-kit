# 2. Hook packs use only documented hook fields; one source, two delivery paths

Date: 2026-12-16 · Status: accepted

## Decision
- Hooks read the documented stdin fields (`tool_name`, `tool_input`, `prompt`, `last_assistant_message`, `stop_hook_active`, `session_id`, `cwd`) and answer with documented outputs (exit 2 + stderr, or `permissionDecision` / `additionalContext` JSON). The transcript file format is not documented, so nothing parses it; the VS Code panel reads an index the `sessions` pack writes from documented fields instead.
- Stop hooks block at most once per turn (`stop_hook_active`), so a hook can never trap a session in a loop.
- Each pack is a valid Claude Code plugin (`claude plugin validate` passes). The same folder is installed two ways: copied by `teamkit install` (hooks merged into settings with absolute paths), or installed from the kit's marketplace.
- Hooks are plain Node with no dependencies: Claude Code users have Node; nothing to install.

## Consequences
- 34 pack tests run each script as Claude Code would (stdin JSON, exit codes, outputs).
- A new Claude Code version that changes field names breaks loudly in those tests rather than silently in sessions.
