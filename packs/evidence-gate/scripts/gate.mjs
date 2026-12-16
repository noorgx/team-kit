#!/usr/bin/env node
// Stop hook. A final message that claims a result ("done", "fixed", "passing", "deployed",
// "merged") must carry a "Checked:" line saying what was run and what it showed. Blocks once per
// turn (stop_hook_active stops a loop); the reason tells Claude what to add.
import { readFileSync } from 'node:fs';

const CLAIM = /\b(done|fixed|works now|is working|passing|all tests pass|deployed|is live|merged|shipped|resolved|verified)\b/i;
const EVIDENCE = /^\s*(\*\*)?checked:?(\*\*)?\s*\S/im;
const HEDGE = /\bshould (now )?work\b/i;

export function verdict(event) {
  if (event.stop_hook_active) return null;
  const msg = String(event.last_assistant_message ?? '');
  if (HEDGE.test(msg)) return 'Replace "should work" with what you ran and what it showed, in a "Checked:" line, or say plainly that you could not check.';
  if (CLAIM.test(msg) && !EVIDENCE.test(msg)) return 'Your reply claims a result. Add a "Checked:" line: what you ran or looked at, and what it showed. If you could not check, say so instead of claiming it.';
  return null;
}

if (process.argv[1]?.endsWith('gate.mjs')) {
  const reason = verdict(JSON.parse(readFileSync(0, 'utf8') || '{}'));
  if (reason) {
    process.stderr.write(reason);
    process.exit(2);
  }
}
