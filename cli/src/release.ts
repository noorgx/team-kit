/**
 * Releases: `teamkit bundle` packs the kit (profiles + packs) into one JSON file with a SHA256SUMS
 * line; CI attaches both to a GitHub release on every v* tag. `teamkit update` reads the latest
 * release, downloads both, refuses a bundle whose hash differs, unpacks it under
 * .teamkit/releases/<tag>/ and installs it with the profile recorded at the last install.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { apply, configDir, readManifest, sha } from './install.js';

type Bundle = { name: string; version: string; files: Record<string, string> };

function collect(root: string, sub: string, out: Record<string, string>) {
  const dir = join(root, sub);
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir, { recursive: true })) {
    const abs = join(dir, String(e));
    if (statSync(abs).isFile() && !/(^|[\\/])(test|node_modules)([\\/]|$)/.test(String(e))) {
      out[relative(root, abs).split(sep).join('/')] = readFileSync(abs).toString('base64');
    }
  }
}

export function bundle(kit: string, outDir: string): { file: string; sums: string; version: string } {
  const team = JSON.parse(readFileSync(join(kit, 'profiles', 'team', 'teamkit.json'), 'utf8')) as { name: string; version: string };
  const files: Record<string, string> = {};
  collect(kit, 'profiles', files);
  collect(kit, 'packs', files);
  const body = JSON.stringify({ name: team.name, version: team.version, files } satisfies Bundle);
  mkdirSync(outDir, { recursive: true });
  const name = `teamkit-${team.version}.json`;
  writeFileSync(join(outDir, name), body);
  const sums = `${sha(body)}  ${name}\n`;
  writeFileSync(join(outDir, 'SHA256SUMS'), sums);
  return { file: join(outDir, name), sums, version: team.version };
}

export function newer(a: string, b: string): boolean {
  const pa = a.replace(/^v/, '').split('.').map(Number);
  const pb = b.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
}

type Release = { tag_name: string; assets: { name: string; browser_download_url: string }[] };

export async function update(o: { target?: string; api?: string; checkOnly?: boolean }): Promise<{ status: 'current' | 'available' | 'updated'; from: string; to: string }> {
  const target = configDir(o.target);
  const m = readManifest(target);
  if (!m) throw new Error('kit not installed here; run teamkit install first');
  const api = o.api ?? process.env.TEAMKIT_RELEASE_API ?? (m.repo ? `https://api.github.com/repos/${m.repo}/releases/latest` : null);
  if (!api) throw new Error('no release source: set release.repo in teamkit.json or TEAMKIT_RELEASE_API');
  const rel = (await (await fetch(api, { headers: { 'user-agent': 'teamkit' }, signal: AbortSignal.timeout(15_000) })).json()) as Release;
  const to = rel.tag_name.replace(/^v/, '');
  if (!newer(to, m.version)) return { status: 'current', from: m.version, to };
  if (o.checkOnly) return { status: 'available', from: m.version, to };
  const asset = (n: string) => rel.assets.find((a) => a.name === n)?.browser_download_url;
  const bundleUrl = asset(`teamkit-${to}.json`);
  const sumsUrl = asset('SHA256SUMS');
  if (!bundleUrl || !sumsUrl) throw new Error(`release ${rel.tag_name} has no bundle or SHA256SUMS`);
  const [body, sums] = await Promise.all([fetch(bundleUrl).then((r) => r.text()), fetch(sumsUrl).then((r) => r.text())]);
  const expected = sums.split('\n').find((l) => l.endsWith(`teamkit-${to}.json`))?.split(/\s+/)[0];
  if (!expected || expected !== sha(body)) throw new Error(`checksum mismatch for teamkit-${to}.json: refusing to install`);
  const b = JSON.parse(body) as Bundle;
  const dir = join(target, '.teamkit', 'releases', to);
  for (const [path, b64] of Object.entries(b.files)) {
    if (path.includes('..')) throw new Error(`unsafe path in bundle: ${path}`);
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), Buffer.from(b64, 'base64'));
  }
  apply({ kit: dir, target, personal: m.personal && existsSync(join(dir, 'profiles', 'personal', m.personal)) ? m.personal : null });
  return { status: 'updated', from: m.version, to };
}
