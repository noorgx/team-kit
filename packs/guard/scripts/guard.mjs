#!/usr/bin/env node
// PreToolUse guard. Denies commands that are hard to undo or leak secrets; everything else passes
// untouched. Reads the hook event from stdin; answers with a PreToolUse permission decision.
// Extra patterns: TEAMKIT_GUARD_EXTRA (JSON array of {pattern, reason}).
import { readFileSync } from 'node:fs';

export const RULES = [
  [/\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r)[a-z]*\s+(\/|~|\$HOME|\/\*|\.\s*$|\*\s*$)(\s|$)/i, 'recursive delete of a root, home or whole directory'],
  [/\bgit\s+push\b(?=.*\s(--force|-f|--force-with-lease)\b)(?=.*\b(main|master|production|release)\b)/i, 'force push to a protected branch'],
  [/\bgit\s+reset\s+--hard\s+(origin\/)?(main|master)\b/i, 'hard reset onto main discards local work'],
  [/\bgit\s+clean\s+-[a-z]*f[a-z]*d|\bgit\s+clean\s+-[a-z]*d[a-z]*f/i, 'git clean -fd deletes untracked files'],
  [/\b(curl|wget)\b[^|]*\|\s*(sudo\s+)?(ba|z)?sh\b/i, 'piping a download into a shell'],
  [/\b(drop\s+(table|database|schema)|truncate\s+table)\b/i, 'destructive SQL'],
  [/--no-verify\b/, 'skipping git hooks'],
  [/\bchmod\s+(-R\s+)?777\b/, 'world-writable permissions'],
  [/\b(cat|less|more|type|head|tail)\s+[^|;&]*(\.env(?!\.(example|sample|template)\b)(\.[a-z]+)?|id_rsa|id_ed25519|\.pem|credentials(\.json)?)\b/i, 'printing a secrets file'],
];
const SECRET_FILE = /(^|[\\/])(\.env(\.[a-z]+)?|id_rsa|id_ed25519|[^\\/]+\.pem|credentials\.json|\.npmrc|\.pypirc)$/i;

export function decide(event) {
  const extra = JSON.parse(process.env.TEAMKIT_GUARD_EXTRA ?? '[]').map((r) => [new RegExp(r.pattern, 'i'), r.reason]);
  const input = event.tool_input ?? {};
  if (event.tool_name === 'Bash') {
    const cmd = String(input.command ?? '');
    for (const [re, reason] of [...RULES, ...extra]) if (re.test(cmd)) return reason;
  }
  if (['Read', 'Edit', 'Write'].includes(event.tool_name)) {
    const path = String(input.file_path ?? '');
    if (SECRET_FILE.test(path) && !/\.example$|\.sample$|\.template$/i.test(path)) return `reading or writing ${path.split(/[\\/]/).pop()} (secrets file)`;
  }
  return null;
}

if (process.argv[1]?.endsWith('guard.mjs')) {
  const event = JSON.parse(readFileSync(0, 'utf8') || '{}');
  const reason = decide(event);
  if (reason) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `Blocked by the team guard: ${reason}. If this is intended, ask the user to run it.` },
    }));
  }
}
