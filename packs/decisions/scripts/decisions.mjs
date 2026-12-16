#!/usr/bin/env node
// Decisions log. UserPromptSubmit: lines starting "Decided:" or "Decision:" in the user's prompt are
// appended, dated, to <project>/.claude/decisions.md. SessionStart: the last 20 decisions are given
// to Claude as context so settled questions are not reopened.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function extract(prompt) {
  return prompt.split(/\r?\n/).map((l) => l.match(/^\s*(?:decided|decision)\s*:\s*(.+)$/i)?.[1]?.trim()).filter(Boolean);
}

export function run(event, today = new Date().toISOString().slice(0, 10)) {
  const dir = join(process.env.CLAUDE_PROJECT_DIR || event.cwd || '.', '.claude');
  const file = join(dir, 'decisions.md');
  if (event.hook_event_name === 'UserPromptSubmit') {
    const found = extract(String(event.prompt ?? ''));
    if (!found.length) return null;
    mkdirSync(dir, { recursive: true });
    if (!existsSync(file)) appendFileSync(file, '# Decisions\n\n');
    for (const d of found) appendFileSync(file, `- ${today}: ${d}\n`);
    return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: `Logged ${found.length} decision(s) to .claude/decisions.md.` } };
  }
  if (event.hook_event_name === 'SessionStart' && existsSync(file)) {
    const lines = readFileSync(file, 'utf8').split('\n').filter((l) => l.startsWith('- ')).slice(-20);
    if (!lines.length) return null;
    return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `Decisions already made in this project (do not reopen):\n${lines.join('\n')}` } };
  }
  return null;
}

if (process.argv[1]?.endsWith('decisions.mjs')) {
  const out = run(JSON.parse(readFileSync(0, 'utf8') || '{}'));
  if (out) process.stdout.write(JSON.stringify(out));
}
