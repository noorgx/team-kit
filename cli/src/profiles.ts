/**
 * A profile is a directory laid out like ~/.claude: CLAUDE.md, settings.json, rules/, skills/,
 * agents/, output-styles/, hooks/, plus mcp.json (servers to register). Installing layers the team
 * baseline and then a personal profile on top:
 *   - settings.json: deep merge; arrays are unioned (team entries first); personal values win,
 *     except keys listed in the team's teamkit.json "locked" (for example permissions.deny).
 *   - CLAUDE.md: team text, then the personal text, each between markers so later installs
 *     replace only their own block and keep anything the user wrote outside the markers.
 *   - every other file: personal overrides team at the same path, unless the path is locked.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type Layer = { name: string; dir: string };
export type Planned = { path: string; content: string; from: string[] };
export type TeamConfig = { locked?: string[]; version?: string; name?: string; packs?: string[]; release?: { repo: string } };

export function readTeamConfig(teamDir: string): TeamConfig {
  const p = join(teamDir, 'teamkit.json');
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as TeamConfig) : {};
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const rel = (dir: string, p: string) => relative(dir, p).split(sep).join('/');
const isObj = (v: Json | undefined): v is { [k: string]: Json } => !!v && typeof v === 'object' && !Array.isArray(v);

export function deepMerge(base: Json, over: Json, locked: Set<string>, path = ''): Json {
  if (isObj(base) && isObj(over)) {
    const out: { [k: string]: Json } = { ...base };
    for (const [k, v] of Object.entries(over)) {
      const p = path ? `${path}.${k}` : k;
      if (locked.has(p) && k in base) continue;
      out[k] = k in base ? deepMerge(base[k], v, locked, p) : v;
    }
    return out;
  }
  if (Array.isArray(base) && Array.isArray(over)) {
    if (locked.has(path)) return base;
    const seen = new Set(base.map((x) => JSON.stringify(x)));
    return [...base, ...over.filter((x) => !seen.has(JSON.stringify(x)))];
  }
  return locked.has(path) ? base : over;
}

export const MARK = (layer: string, edge: 'begin' | 'end') => `<!-- teamkit:${layer}:${edge} -->`;

/** Replaces this layer's block in an existing CLAUDE.md, or appends it; user text is kept. */
export function upsertBlock(existing: string, layer: string, body: string): string {
  const block = `${MARK(layer, 'begin')}\n${body.trim()}\n${MARK(layer, 'end')}`;
  const re = new RegExp(`${escape(MARK(layer, 'begin'))}[\\s\\S]*?${escape(MARK(layer, 'end'))}`);
  if (re.test(existing)) return existing.replace(re, block);
  return existing.trim() ? `${existing.trimEnd()}\n\n${block}\n` : `${block}\n`;
}
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What the layers produce, relative to the config dir. CLAUDE.md is planned as blocks. */
export function plan(layers: Layer[]): { files: Planned[]; claudeBlocks: { layer: string; body: string }[]; settings: Json; mcp: Json; locked: string[] } {
  const team = readTeamConfig(layers[0].dir);
  const locked = new Set(team.locked ?? []);
  const files = new Map<string, Planned>();
  const claudeBlocks: { layer: string; body: string }[] = [];
  let settings: Json = {};
  let mcp: Json = {};
  layers.forEach((layer, i) => {
    for (const abs of walk(layer.dir)) {
      const path = rel(layer.dir, abs);
      const content = readFileSync(abs, 'utf8');
      if (path === 'teamkit.json') continue;
      if (path === 'CLAUDE.md') claudeBlocks.push({ layer: layer.name, body: content });
      else if (path === 'settings.json') settings = deepMerge(settings, JSON.parse(content) as Json, i === 0 ? new Set() : locked);
      else if (path === 'mcp.json') mcp = deepMerge(mcp, JSON.parse(content) as Json, i === 0 ? new Set() : locked);
      else if (i > 0 && files.has(path) && [...locked].some((l) => path === l || path.startsWith(l.replace(/\/?$/, '/')))) continue;
      else files.set(path, { path, content, from: [...(files.get(path)?.from ?? []), layer.name] });
    }
  });
  return { files: [...files.values()].sort((a, b) => a.path.localeCompare(b.path)), claudeBlocks, settings, mcp, locked: [...locked] };
}
