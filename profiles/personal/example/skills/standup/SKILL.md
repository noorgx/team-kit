---
name: standup
description: Yesterday, today and blockers from my git activity and open PRs.
allowed-tools: Bash(git log:*)
---

List my commits since yesterday morning (`git log --author="$(git config user.email)" --since=yesterday.6am`), group by repo, then today's plan from open branches, then blockers. Three short sections.
