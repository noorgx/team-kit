/**
 * The kit's plugin marketplace (.claude-plugin/marketplace.json). Every hook pack is a plugin
 * sourced from this repository's subdirectory and pinned to a full commit SHA, so a team installs
 * exactly the reviewed code: a later push to the branch changes nothing until the pin moves.
 * `pin` moves our own sources to a commit (CI runs it on release); `check` fails if any remote
 * source (ours or third party) lacks a 40-character SHA.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

type Source = string | { source: string; repo?: string; url?: string; path?: string; ref?: string; sha?: string };
type Market = { name: string; owner: { name: string }; plugins: { name: string; source: Source; description?: string; version?: string }[]; metadata?: Record<string, unknown> };

/** Our own repository URL, from release.repo in profiles/team/teamkit.json. */
const ownUrl = (kit: string) => {
  const repo = (JSON.parse(readFileSync(join(kit, 'profiles', 'team', 'teamkit.json'), 'utf8')) as { release?: { repo?: string } }).release?.repo;
  return repo ? `https://github.com/${repo}.git` : '';
};

const file = (kit: string) => join(kit, '.claude-plugin', 'marketplace.json');
const read = (kit: string) => JSON.parse(readFileSync(file(kit), 'utf8')) as Market;
const SHA = /^[0-9a-f]{40}$/;

export function pinMarketplace(kit: string, sha: string): number {
  if (!SHA.test(sha)) throw new Error(`not a full commit SHA: ${sha}`);
  const m = read(kit);
  const ownRepo = ownUrl(kit);
  let n = 0;
  for (const p of m.plugins) {
    if (typeof p.source === 'object' && p.source.url === ownRepo) {
      p.source.sha = sha;
      n++;
    }
  }
  writeFileSync(file(kit), JSON.stringify(m, null, 2) + '\n');
  return n;
}

export function checkMarketplace(kit: string): string[] {
  const m = read(kit);
  const problems: string[] = [];
  for (const p of m.plugins) {
    if (typeof p.source === 'string') {
      if (!p.source.startsWith('./')) problems.push(`${p.name}: string source must be a relative path`);
      continue;
    }
    if (['github', 'url', 'git-subdir'].includes(p.source.source) && !SHA.test(p.source.sha ?? '')) problems.push(`${p.name}: ${p.source.source} source is not pinned to a commit (sha)`);
  }
  return problems;
}
