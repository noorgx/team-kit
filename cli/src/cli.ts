#!/usr/bin/env node
/** teamkit: install and keep a team's Claude Code setup up to date. */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { apply, exportEdits, mcpCommands, prepare, scanPath, status } from './install.js';
import { checkMarketplace, pinMarketplace } from './marketplace.js';
import { bundle, update } from './release.js';
import { schedule } from './schedule.js';

const HELP = `teamkit <command> [options]

  plan       show what install would change (dry run)
  install    install the team profile, a personal profile and the hook packs
  status     installed version and files changed since the install
  export     copy local edits of kit files back into the kit (secret scan first)
  update     install the latest release (checksum verified); --check to only look
  schedule   hourly update job for this OS (printed; --apply to install it)
  scan       secret scan a file or folder
  bundle     build a release bundle and SHA256SUMS (for CI)
  marketplace pin|check   pin plugin sources to a commit / verify every source is pinned

options: --kit <dir> (default: current folder)  --target <claude config dir>  --personal <name>
         --force  --mcp print|apply  --to team|personal  --out <dir>  --sha <commit>  --json`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    kit: { type: 'string', default: '.' },
    target: { type: 'string' },
    personal: { type: 'string' },
    force: { type: 'boolean', default: false },
    mcp: { type: 'string', default: 'print' },
    to: { type: 'string', default: 'personal' },
    out: { type: 'string', default: 'dist' },
    sha: { type: 'string' },
    check: { type: 'boolean', default: false },
    apply: { type: 'boolean', default: false },
    quiet: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});

const kit = resolve(values.kit!);
const say = (s: string) => values.quiet || console.log(s);
const [cmd, sub] = positionals;

function showPlan(p: ReturnType<typeof prepare>) {
  const counts = { create: 0, update: 0, unchanged: 0, conflict: 0 };
  for (const a of p.actions) {
    counts[a.kind]++;
    if (a.kind !== 'unchanged') say(`  ${a.kind.padEnd(9)} ${a.path}`);
  }
  say(`${p.actions.length} files: ${counts.create} new, ${counts.update} changed, ${counts.unchanged} unchanged, ${counts.conflict} conflicts`);
  if (counts.conflict) say('Conflicts are files you edited locally. Keep them with `teamkit export`, or overwrite with --force.');
}

async function main(): Promise<number> {
  if (!cmd || values.help) {
    console.log(HELP);
    return cmd ? 0 : 1;
  }
  switch (cmd) {
    case 'plan': {
      const p = prepare({ kit, target: values.target, personal: values.personal });
      if (values.json) console.log(JSON.stringify({ target: p.target, version: p.version, actions: p.actions, mcp: mcpCommands(p) }, null, 2));
      else {
        say(`teamkit ${p.version} -> ${p.target} (dry run, nothing written)`);
        showPlan(p);
        for (const c of mcpCommands(p)) say(`  mcp: ${c.join(' ')}`);
      }
      return 0;
    }
    case 'install': {
      const { planned, backup } = apply({ kit, target: values.target, personal: values.personal, force: values.force });
      say(`teamkit ${planned.version} installed into ${planned.target}`);
      showPlan(planned);
      if (backup) say(`backup of replaced files: ${backup}`);
      for (const c of mcpCommands(planned)) {
        if (values.mcp === 'apply') {
          spawnSync(c[0], ['mcp', 'remove', '--scope', 'user', c[c.indexOf('--') - 1]], { stdio: 'ignore', shell: process.platform === 'win32' });
          const r = spawnSync(c[0], c.slice(1), { stdio: 'inherit', shell: process.platform === 'win32' });
          if (r.status !== 0) say(`  mcp add failed: ${c.join(' ')}`);
        } else say(`  run to add MCP server: ${c.join(' ')}`);
      }
      return planned.actions.some((a) => a.kind === 'conflict') ? 3 : 0;
    }
    case 'status': {
      const s = status(values.target);
      if (!s.manifest) {
        say('teamkit is not installed here');
        return 1;
      }
      if (values.json) console.log(JSON.stringify(s, null, 2));
      else {
        say(`teamkit ${s.manifest.version} (profile: ${s.manifest.personal ?? 'team only'}) installed ${s.manifest.installedAt}`);
        for (const d of s.drift) say(`  ${d.state.padEnd(9)} ${d.path}`);
        say(s.drift.length ? `${s.drift.length} files differ from the kit` : 'no local changes');
      }
      return 0;
    }
    case 'export': {
      const r = exportEdits({ kit, target: values.target, to: values.to === 'team' ? 'team' : 'personal', personal: values.personal });
      for (const f of r.findings) console.error(`secret? ${f.file}:${f.line} ${f.kind} (${f.preview})`);
      if (r.findings.length) {
        console.error('export refused: remove the secrets first');
        return 2;
      }
      say(r.exported.length ? `exported ${r.exported.length} file(s) to profiles/${values.to}: ${r.exported.join(', ')}` : 'nothing to export');
      return 0;
    }
    case 'update': {
      const r = await update({ target: values.target, checkOnly: values.check });
      say(r.status === 'current' ? `up to date (${r.from})` : r.status === 'available' ? `${r.to} available (installed ${r.from})` : `updated ${r.from} -> ${r.to}`);
      return 0;
    }
    case 'schedule': {
      const s = schedule(process.platform, homedir());
      for (const f of s.files) {
        say(`# ${f.path}\n${f.content}`);
        if (values.apply) {
          mkdirSync(dirname(f.path), { recursive: true });
          writeFileSync(f.path, f.content);
        }
      }
      for (const c of s.commands) {
        say(values.apply ? `running: ${c}` : c);
        if (values.apply && spawnSync(c, { shell: true, stdio: 'inherit' }).status !== 0) return 1;
      }
      if (!values.apply) say('(printed only; add --apply to install for this user)');
      return 0;
    }
    case 'scan': {
      const findings = scanPath(resolve(sub ?? '.'));
      for (const f of findings) console.log(`${f.file}:${f.line} ${f.kind} (${f.preview})`);
      say(findings.length ? `${findings.length} possible secret(s)` : 'no secrets found');
      return findings.length ? 2 : 0;
    }
    case 'bundle': {
      const b = bundle(kit, resolve(values.out!));
      say(`${b.file}\n${b.sums.trim()}`);
      return 0;
    }
    case 'marketplace': {
      if (sub === 'pin') {
        const sha = values.sha ?? spawnSync('git', ['rev-parse', 'HEAD'], { cwd: kit, encoding: 'utf8' }).stdout.trim();
        const n = pinMarketplace(kit, sha);
        say(`pinned ${n} plugin source(s) to ${sha}`);
        return 0;
      }
      const problems = checkMarketplace(kit);
      for (const p of problems) console.error(p);
      say(problems.length ? `${problems.length} unpinned or invalid source(s)` : 'every plugin source is pinned to a commit');
      return problems.length ? 2 : 0;
    }
    default:
      console.log(HELP);
      return 1;
  }
}

main().then(
  (code) => process.exit(code),
  (e: Error) => {
    console.error(`teamkit: ${e.message}`);
    process.exit(1);
  },
);
