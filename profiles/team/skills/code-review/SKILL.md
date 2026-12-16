---
name: code-review
description: Review the current diff for correctness, security and missing tests before a pull request. Use when asked to review changes, check a branch, or before opening a PR.
allowed-tools: Bash(git diff:*), Bash(git log:*), Read, Grep, Glob
---

# Code review

1. `git diff main...HEAD --stat`, then read each changed file in full, not only the hunks.
2. For each change ask: what input breaks it, what happens on failure, who can call it.
3. Check: tests cover the new behaviour; errors are handled, not swallowed; no secrets; queries parameterized; access checked per record.
4. Report findings as a numbered list, most severe first: file:line, the problem, a concrete failing case, the fix. Say "no findings" when there are none.
