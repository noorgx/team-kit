#!/usr/bin/env node
// SessionStart: tells Claude (and so the user) when a newer kit release exists. Checks GitHub at
// most once an hour (cached in .teamkit/latest.json), with a 3 s timeout; never blocks a session.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const dir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
const state = join(dir, '.teamkit');
const newer = (a, b) => {
  const pa = a.replace(/^v/, '').split('.').map(Number);
  const pb = b.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
};

try {
  const manifest = JSON.parse(readFileSync(join(state, 'manifest.json'), 'utf8'));
  const cacheFile = join(state, 'latest.json');
  let cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : null;
  if (!cache || Date.now() - cache.checkedAt > 3600_000) {
    const api = process.env.TEAMKIT_RELEASE_API || (manifest.repo ? `https://api.github.com/repos/${manifest.repo}/releases/latest` : null);
    if (api) {
      const r = await fetch(api, { headers: { 'user-agent': 'teamkit' }, signal: AbortSignal.timeout(3000) });
      if (r.ok) {
        cache = { tag: (await r.json()).tag_name, checkedAt: Date.now() };
        writeFileSync(cacheFile, JSON.stringify(cache));
      }
    }
  }
  if (cache?.tag && newer(cache.tag, manifest.version)) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `Team kit ${cache.tag} is available (installed ${manifest.version}). Tell the user once: run "teamkit update".` },
    }));
  }
} catch {
  // Offline, no install yet, or GitHub unreachable: say nothing.
}
