/**
 * Install a kit (team profile + optional personal profile + hook packs) into a Claude Code config
 * dir. Idempotent: running it twice changes nothing the second time. Safe:
 *   - every file it would overwrite is copied to .teamkit/backups/<stamp>/ first;
 *   - a managed file the user edited since the last install is a conflict: left alone and
 *     reported (use --force to overwrite, or `teamkit export` to send the edit back to the kit);
 *   - dry run (plan) prints the same actions without writing.
 * State: .teamkit/manifest.json records each managed file's hash, the kit version and the profile.
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { deepMerge, plan, readTeamConfig, upsertBlock, type Json, type Layer } from './profiles.js';
import { scanText, type Finding } from './secrets.js';

export type Action = { path: string; kind: 'create' | 'update' | 'unchanged' | 'conflict'; from: string[] };
export type Manifest = { version: string; kit: string; repo: string | null; personal: string | null; installedAt: string; files: Record<string, string> };
export type Options = { kit: string; target?: string; personal?: string | null; force?: boolean; dryRun?: boolean; now?: Date };

export const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export const configDir = (target?: string) => target ?? process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
const stateDir = (target: string) => join(target, '.teamkit');
const manifestPath = (target: string) => join(stateDir(target), 'manifest.json');
const fwd = (p: string) => p.replace(/\\/g, '/');

export function readManifest(target: string): Manifest | null {
  const p = manifestPath(target);
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as Manifest) : null;
}

/** Hook packs: scripts are copied under teamkit/packs/<name>/ and each pack's hooks.json is merged
 * into settings.hooks with ${CLAUDE_PLUGIN_ROOT} replaced by that absolute path. */
function packFiles(kit: string, target: string, packs: string[]) {
  const files: { path: string; content: string; from: string[] }[] = [];
  let hooks: Json = {};
  for (const name of packs) {
    const dir = join(kit, 'packs', name);
    if (!existsSync(dir)) throw new Error(`pack not found: ${name}`);
    for (const f of readdirSync(join(dir, 'scripts'))) {
      files.push({ path: `teamkit/packs/${name}/scripts/${f}`, content: readFileSync(join(dir, 'scripts', f), 'utf8'), from: [`pack:${name}`] });
    }
    const root = fwd(join(target, 'teamkit', 'packs', name));
    const raw = readFileSync(join(dir, 'hooks', 'hooks.json'), 'utf8').replaceAll('${CLAUDE_PLUGIN_ROOT}', root);
    hooks = deepMerge(hooks, (JSON.parse(raw) as { hooks: Json }).hooks, new Set());
  }
  return { files, hooks };
}

export type Planned = {
  target: string;
  version: string;
  actions: Action[];
  writes: Map<string, string>;
  mcp: { name: string; command: string; args: string[]; env: Record<string, string> }[];
};

export function prepare(o: Options): Planned {
  const target = configDir(o.target);
  const team = readTeamConfig(join(o.kit, 'profiles', 'team'));
  const layers: Layer[] = [{ name: 'team', dir: join(o.kit, 'profiles', 'team') }];
  if (o.personal) {
    const dir = join(o.kit, 'profiles', 'personal', o.personal);
    if (!existsSync(dir)) throw new Error(`personal profile not found: ${o.personal}`);
    layers.push({ name: `personal:${o.personal}`, dir });
  }
  const p = plan(layers);
  const packs = packFiles(o.kit, target, team.packs ?? []);
  const writes = new Map<string, string>();
  for (const f of [...p.files, ...packs.files]) writes.set(f.path, f.content);

  // settings.json: the user's own settings stay; kit values are merged on top; arrays unioned.
  const settingsPath = join(target, 'settings.json');
  const current = existsSync(settingsPath) ? (JSON.parse(readFileSync(settingsPath, 'utf8')) as Json) : {};
  const kitSettings = deepMerge(p.settings, { hooks: packs.hooks }, new Set());
  writes.set('settings.json', JSON.stringify(deepMerge(current, kitSettings, new Set()), null, 2) + '\n');

  // CLAUDE.md: one marked block per layer, user text kept.
  const claudePath = join(target, 'CLAUDE.md');
  let claude = existsSync(claudePath) ? readFileSync(claudePath, 'utf8') : '';
  for (const b of p.claudeBlocks) claude = upsertBlock(claude, b.layer, b.body);
  if (p.claudeBlocks.length) writes.set('CLAUDE.md', claude);

  const manifest = readManifest(target);
  const from = new Map([...p.files, ...packs.files].map((f) => [f.path, f.from]));
  const actions: Action[] = [];
  for (const [path, content] of writes) {
    const abs = join(target, path);
    const exists = existsSync(abs);
    const now = exists ? readFileSync(abs, 'utf8') : null;
    let kind: Action['kind'] = !exists ? 'create' : now === content ? 'unchanged' : 'update';
    // Merged files (settings.json, CLAUDE.md) keep user edits by design; plain files are conflicts
    // when the user changed them after the last install.
    const merged = path === 'settings.json' || path === 'CLAUDE.md';
    if (kind === 'update' && !merged && manifest?.files[path] && sha(now!) !== manifest.files[path] && !o.force) kind = 'conflict';
    if (kind === 'update' && !merged && exists && !manifest?.files[path] && !o.force) kind = 'conflict';
    actions.push({ path, kind, from: from.get(path) ?? ['merge'] });
  }
  const mcp = Object.entries((p.mcp ?? {}) as Record<string, { command: string; args?: string[]; env?: Record<string, string> }>).map(([name, s]) => ({
    name,
    command: s.command,
    args: s.args ?? [],
    env: s.env ?? {},
  }));
  return { target, version: team.version ?? '0.0.0', actions: actions.sort((a, b) => a.path.localeCompare(b.path)), writes, mcp };
}

/** `claude mcp add` commands for the kit's servers (user scope). The installer prints or runs them:
 * user-scope MCP config lives in ~/.claude.json, which the CLI owns. */
export function mcpCommands(p: Planned): string[][] {
  return p.mcp.map((s) => ['claude', 'mcp', 'add', '--scope', 'user', ...Object.entries(s.env).flatMap(([k, v]) => ['--env', `${k}=${v}`]), s.name, '--', s.command, ...s.args]);
}

export function apply(o: Options): { planned: Planned; backup: string | null } {
  const planned = prepare(o);
  const stamp = (o.now ?? new Date()).toISOString().replace(/[:.]/g, '-');
  const backupDir = join(stateDir(planned.target), 'backups', stamp);
  let backedUp = false;
  const manifest: Manifest = {
    version: planned.version,
    kit: o.kit,
    repo: readTeamConfig(join(o.kit, 'profiles', 'team')).release?.repo ?? null,
    personal: o.personal ?? null,
    installedAt: (o.now ?? new Date()).toISOString(),
    files: { ...(readManifest(planned.target)?.files ?? {}) },
  };
  for (const a of planned.actions) {
    if (a.kind === 'conflict' || a.kind === 'unchanged') {
      if (a.kind === 'unchanged') manifest.files[a.path] = sha(planned.writes.get(a.path)!);
      continue;
    }
    const abs = join(planned.target, a.path);
    if (a.kind === 'update') {
      const dest = join(backupDir, a.path);
      mkdirSync(dirname(dest), { recursive: true });
      cpSync(abs, dest);
      backedUp = true;
    }
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, planned.writes.get(a.path)!);
    manifest.files[a.path] = sha(planned.writes.get(a.path)!);
  }
  mkdirSync(stateDir(planned.target), { recursive: true });
  writeFileSync(manifestPath(planned.target), JSON.stringify(manifest, null, 2) + '\n');
  return { planned, backup: backedUp ? backupDir : null };
}

export type Drift = { path: string; state: 'modified' | 'missing' };

/** Managed plain files that changed or vanished since the last install. */
export function status(target?: string): { manifest: Manifest | null; drift: Drift[] } {
  const t = configDir(target);
  const m = readManifest(t);
  if (!m) return { manifest: null, drift: [] };
  const drift: Drift[] = [];
  for (const [path, hash] of Object.entries(m.files)) {
    if (path === 'settings.json' || path === 'CLAUDE.md') continue;
    const abs = join(t, path);
    if (!existsSync(abs)) drift.push({ path, state: 'missing' });
    else if (sha(readFileSync(abs, 'utf8')) !== hash) drift.push({ path, state: 'modified' });
  }
  return { manifest: m, drift };
}

/**
 * Sends local edits of managed files back into the kit checkout (the personal profile by default,
 * or the team profile), so they can go through a pull request. Refuses if any file has a secret.
 */
export function exportEdits(o: { kit: string; target?: string; to: 'team' | 'personal'; personal?: string | null }): { exported: string[]; findings: Finding[] } {
  const t = configDir(o.target);
  const { manifest, drift } = status(t);
  if (!manifest) throw new Error('nothing installed here');
  const edits = drift.filter((d) => d.state === 'modified' && !d.path.startsWith('teamkit/'));
  const findings = edits.flatMap((d) => scanText(d.path, readFileSync(join(t, d.path), 'utf8')));
  if (findings.length) return { exported: [], findings };
  const name = o.personal ?? manifest.personal;
  const dest = o.to === 'team' ? join(o.kit, 'profiles', 'team') : join(o.kit, 'profiles', 'personal', name ?? 'unnamed');
  for (const d of edits) {
    const out = join(dest, d.path);
    mkdirSync(dirname(out), { recursive: true });
    cpSync(join(t, d.path), out);
  }
  return { exported: edits.map((d) => d.path), findings: [] };
}

/** Every file under a path, for `teamkit scan`. */
export function scanPath(path: string): Finding[] {
  const st = statSync(path);
  if (st.isFile()) return scanText(path, readFileSync(path, 'utf8'));
  return readdirSync(path, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !/(^|[\\/])(node_modules|\.git|target|dist)([\\/]|$)/.test(join(e.parentPath, e.name)))
    .flatMap((e) => {
      const p = join(e.parentPath, e.name);
      const text = readFileSync(p, 'utf8');
      return text.includes('\u0000') ? [] : scanText(p, text);
    });
}
