import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { apply, exportEdits, mcpCommands, prepare, sha, status } from '../src/install.js';
import { checkMarketplace, pinMarketplace } from '../src/marketplace.js';
import { deepMerge, upsertBlock } from '../src/profiles.js';
import { bundle, newer, update } from '../src/release.js';
import { schedule } from '../src/schedule.js';
import { scanText } from '../src/secrets.js';

const repo = join(import.meta.dirname, '..', '..', '..');
const tmp = (p: string) => mkdtempSync(join(tmpdir(), p));
/** A copy of the kit, so tests can change it freely. */
function kitCopy(): string {
  const k = tmp('tk-kit-');
  for (const d of ['profiles', 'packs', '.claude-plugin']) cpSync(join(repo, d), join(k, d), { recursive: true });
  return k;
}
const read = (t: string, p: string) => readFileSync(join(t, p), 'utf8');

describe('profiles', () => {
  it('deep merge unions arrays, personal wins, locked keys stay', () => {
    const team = { permissions: { deny: ['A'], allow: ['x'] }, model: 'sonnet' };
    const mine = { permissions: { deny: [], allow: ['y', 'x'] }, model: 'opus' };
    assert.deepEqual(deepMerge(team, mine, new Set(['permissions.deny'])), { permissions: { deny: ['A'], allow: ['x', 'y'] }, model: 'opus' });
  });
  it('CLAUDE.md blocks replace themselves and keep user text', () => {
    const once = upsertBlock('My own notes', 'team', 'Rule 1');
    const twice = upsertBlock(once, 'team', 'Rule 2');
    assert.match(twice, /^My own notes/);
    assert.doesNotMatch(twice, /Rule 1/);
    assert.equal(twice.match(/teamkit:team:begin/g)!.length, 1);
  });
});

describe('install', () => {
  it('dry run writes nothing and lists every file', () => {
    const target = tmp('tk-cfg-');
    const p = prepare({ kit: repo, target, personal: 'example' });
    assert.ok(p.actions.length >= 15);
    assert.ok(p.actions.every((a) => a.kind === 'create'));
    assert.deepEqual(readdirSync(target), []);
  });

  it('installs team + personal + packs; hooks point at the installed scripts', () => {
    const target = tmp('tk-cfg-');
    apply({ kit: repo, target, personal: 'example' });
    const s = JSON.parse(read(target, 'settings.json'));
    assert.equal(s.model, 'opus', 'personal value');
    assert.equal(s.outputStyle, 'Explanatory', 'personal overrides team scalar');
    assert.ok(s.permissions.allow.includes('Bash(npm test:*)') && s.permissions.allow.includes('Bash(pytest:*)'), 'arrays unioned');
    assert.ok(s.permissions.deny.includes('Read(./.env)'), 'locked team deny list kept');
    const cmd: string = s.hooks.PreToolUse[0].hooks[0].command;
    assert.ok(cmd.includes(join(target, 'teamkit/packs/guard').replace(/\\/g, '/')), cmd);
    assert.ok(existsSync(join(target, 'teamkit/packs/guard/scripts/guard.mjs')));
    assert.ok(existsSync(join(target, 'skills/code-review/SKILL.md')) && existsSync(join(target, 'skills/standup/SKILL.md')));
    assert.match(read(target, 'CLAUDE.md'), /teamkit:team:begin[\s\S]*teamkit:personal:example:begin/);
    assert.equal(status(target).drift.length, 0);
  });

  it('is idempotent: a second install changes nothing', () => {
    const target = tmp('tk-cfg-');
    apply({ kit: repo, target, personal: 'example' });
    const before = read(target, 'settings.json');
    const again = apply({ kit: repo, target, personal: 'example' });
    assert.ok(again.planned.actions.every((a) => a.kind === 'unchanged'), JSON.stringify(again.planned.actions.filter((a) => a.kind !== 'unchanged')));
    assert.equal(read(target, 'settings.json'), before);
    assert.equal(again.backup, null);
  });

  it('keeps the user\'s own settings and CLAUDE.md text', () => {
    const target = tmp('tk-cfg-');
    writeFileSync(join(target, 'settings.json'), JSON.stringify({ theme: 'dark', permissions: { allow: ['Bash(make:*)'] } }));
    writeFileSync(join(target, 'CLAUDE.md'), '# Mine\nAlways use tabs.\n');
    apply({ kit: repo, target });
    const s = JSON.parse(read(target, 'settings.json'));
    assert.equal(s.theme, 'dark');
    assert.ok(s.permissions.allow.includes('Bash(make:*)'));
    assert.match(read(target, 'CLAUDE.md'), /^# Mine\nAlways use tabs\./);
  });

  it('backs up files it replaces after a kit change', () => {
    const kit = kitCopy();
    const target = tmp('tk-cfg-');
    apply({ kit, target });
    writeFileSync(join(kit, 'profiles/team/agents/reviewer.md'), '---\nname: reviewer\ndescription: v2\n---\nNew text\n');
    const r = apply({ kit, target });
    assert.equal(r.planned.actions.find((a) => a.path === 'agents/reviewer.md')!.kind, 'update');
    assert.ok(r.backup && readFileSync(join(r.backup, 'agents/reviewer.md'), 'utf8').includes('Independent reviewer'));
    assert.match(read(target, 'agents/reviewer.md'), /New text/);
  });

  it('a file the user edited is a conflict: left alone unless --force', () => {
    const kit = kitCopy();
    const target = tmp('tk-cfg-');
    apply({ kit, target });
    writeFileSync(join(target, 'rules/testing.md'), 'my local rule\n');
    writeFileSync(join(kit, 'profiles/team/rules/testing.md'), 'team v2\n');
    const r = apply({ kit, target });
    assert.equal(r.planned.actions.find((a) => a.path === 'rules/testing.md')!.kind, 'conflict');
    assert.equal(read(target, 'rules/testing.md'), 'my local rule\n');
    apply({ kit, target, force: true });
    assert.equal(read(target, 'rules/testing.md'), 'team v2\n');
  });

  it('prints user-scope MCP commands with env references, not values', () => {
    const p = prepare({ kit: repo, target: tmp('tk-cfg-') });
    const pg = mcpCommands(p).find((c) => c.includes('postgres'))!;
    assert.deepEqual(pg.slice(0, 5), ['claude', 'mcp', 'add', '--scope', 'user']);
    assert.ok(pg.includes('DATABASE_URL=${TEAMKIT_PG_URL}'));
  });
});

describe('status and export', () => {
  it('reports drift and exports edits back to the personal profile', () => {
    const kit = kitCopy();
    const target = tmp('tk-cfg-');
    apply({ kit, target, personal: 'example' });
    writeFileSync(join(target, 'skills/standup/SKILL.md'), read(target, 'skills/standup/SKILL.md') + '\nAlso list open reviews.\n');
    assert.deepEqual(status(target).drift, [{ path: 'skills/standup/SKILL.md', state: 'modified' }]);
    const r = exportEdits({ kit, target, to: 'personal' });
    assert.deepEqual(r.exported, ['skills/standup/SKILL.md']);
    assert.match(readFileSync(join(kit, 'profiles/personal/example/skills/standup/SKILL.md'), 'utf8'), /open reviews/);
  });

  it('refuses to export a file with a secret, naming file and line only', () => {
    const kit = kitCopy();
    const target = tmp('tk-cfg-');
    apply({ kit, target });
    writeFileSync(join(target, 'rules/security.md'), 'token: ghp_' + 'a'.repeat(36) + '\n');
    const r = exportEdits({ kit, target, to: 'team' });
    assert.deepEqual(r.exported, []);
    assert.equal(r.findings[0].kind, 'GitHub token');
    assert.equal(r.findings[0].line, 1);
    assert.ok(!r.findings[0].preview.includes('a'.repeat(10)));
  });
});

describe('secret scan', () => {
  it('finds common key formats and ignores placeholders', () => {
    const hits = scanText('x', [
      'ANTHROPIC_API_KEY=sk-ant-api03-' + 'Z'.repeat(40),
      'aws AKIA' + 'B'.repeat(16),
      '-----BEGIN OPENSSH PRIVATE KEY-----', // teamkit-allow: scanner fixture
      'postgres://app:s3cretpass@db:5432/x', // teamkit-allow: scanner fixture
      'GITHUB_TOKEN=${GITHUB_TOKEN}',
      'key: <your-key>',
    ].join('\n'));
    assert.deepEqual(hits.map((h) => h.kind), ['Anthropic API key', 'AWS access key id', 'private key', 'password in URL']);
  });
});

describe('releases and update', () => {
  it('bundles, verifies the checksum, refuses a tampered bundle, and updates', async () => {
    const kit = kitCopy();
    const target = tmp('tk-cfg-');
    apply({ kit, target });
    const tj = join(kit, 'profiles/team/teamkit.json');
    writeFileSync(tj, read(kit, 'profiles/team/teamkit.json').replace('"version": "0.1.0"', '"version": "0.2.0"'));
    writeFileSync(join(kit, 'profiles/team/rules/new-rule.md'), '# New in 0.2.0\n');
    const out = tmp('tk-rel-');
    const b = bundle(kit, out);
    let tamper = false;
    const srv = createServer((req, res) => {
      const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
      if (req.url === '/latest') return res.end(JSON.stringify({ tag_name: 'v0.2.0', assets: [{ name: 'teamkit-0.2.0.json', browser_download_url: `${base}/b` }, { name: 'SHA256SUMS', browser_download_url: `${base}/s` }] }));
      if (req.url === '/b') return res.end(tamper ? readFileSync(b.file, 'utf8').replace('"version":"0.2.0"', '"version":"0.2.0","evil":1') : readFileSync(b.file));
      if (req.url === '/s') return res.end(b.sums);
      res.statusCode = 404;
      res.end();
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const api = `http://127.0.0.1:${(srv.address() as { port: number }).port}/latest`;
    try {
      assert.equal((await update({ target, api, checkOnly: true })).status, 'available');
      tamper = true;
      await assert.rejects(update({ target, api }), /checksum mismatch/);
      assert.ok(!existsSync(join(target, 'rules/new-rule.md')));
      tamper = false;
      const r = await update({ target, api });
      assert.deepEqual([r.status, r.from, r.to], ['updated', '0.1.0', '0.2.0']);
      assert.equal(read(target, 'rules/new-rule.md'), '# New in 0.2.0\n');
      assert.equal(status(target).manifest!.version, '0.2.0');
      assert.equal((await update({ target, api })).status, 'current');
    } finally {
      srv.close();
    }
  });
  it('compares versions numerically', () => {
    assert.ok(newer('0.10.0', '0.9.9'));
    assert.ok(!newer('v1.2.0', '1.2.0'));
  });
});

describe('schedule', () => {
  it('hourly job per OS', () => {
    assert.match(schedule('win32', 'C:/Users/a').commands[0], /schtasks \/Create \/F \/SC HOURLY/);
    const mac = schedule('darwin', '/Users/a');
    assert.match(mac.files[0].content, /<key>StartInterval<\/key><integer>3600<\/integer>/);
    const linux = schedule('linux', '/home/a');
    assert.match(linux.files[1].content, /OnUnitActiveSec=1h/);
    assert.deepEqual(linux.commands.at(-1), 'systemctl --user enable --now teamkit-update.timer');
  });
});

describe('marketplace', () => {
  it('every source is pinned after pin; check catches an unpinned one', () => {
    const kit = kitCopy();
    const commit = sha('release').slice(0, 40);
    assert.equal(pinMarketplace(kit, commit), 6);
    assert.deepEqual(checkMarketplace(kit), []);
    const m = JSON.parse(read(kit, '.claude-plugin/marketplace.json'));
    m.plugins.push({ name: 'third-party', source: { source: 'github', repo: 'someone/plugin', ref: 'main' } });
    mkdirSync(join(kit, '.claude-plugin'), { recursive: true });
    writeFileSync(join(kit, '.claude-plugin/marketplace.json'), JSON.stringify(m));
    assert.deepEqual(checkMarketplace(kit), ['third-party: github source is not pinned to a commit (sha)']);
    assert.throws(() => pinMarketplace(kit, 'abc123'), /full commit SHA/);
  });
});
