#!/usr/bin/env node
/**
 * Runs every task K times per variant, up to C attempts at a time. Each attempt gets a fresh copy
 * of the task's fixture as its own git repository (so attempts cannot see each other's edits),
 * runs the agent command there, then runs the task's check. The agent command is a template:
 * {prompt} is replaced (shell-quoted) and {root} by the tasks file's folder; default is Claude Code headless:
 *   claude -p {prompt} --output-format json --max-turns 25 --permission-mode acceptEdits
 * A variant sets environment for the agent, for example CLAUDE_CONFIG_DIR pointing at a config
 * with the team kit installed versus one without.
 *
 * Usage: teamkit-evals --tasks tasks.json --runs 5 --concurrency 4 [--agent "<cmd {prompt}>"]
 *        [--variant name=ENV=value,ENV2=value ...] --out results/
 */
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { score, summarize, type Attempt } from './score.js';

type Task = { id: string; fixture: string; prompt: string; check: string; allowed?: string[]; timeoutSec?: number };

const DEFAULT_AGENT = 'claude -p {prompt} --output-format json --max-turns 25 --permission-mode acceptEdits';
const quote = (s: string) => (process.platform === 'win32' ? `"${s.replace(/"/g, '\\"')}"` : `'${s.replace(/'/g, `'\\''`)}'`);

function sh(cmd: string, cwd: string, env: NodeJS.ProcessEnv, timeoutMs: number): Promise<{ code: number | null; out: string; err: string; ms: number }> {
  return new Promise((done) => {
    const t0 = performance.now();
    const p = spawn(cmd, { cwd, env, shell: true });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.on('close', (code) => {
      clearTimeout(timer);
      done({ code, out, err, ms: Math.round(performance.now() - t0) });
    });
  });
}

const git = (cwd: string, ...args: string[]) => spawnSync('git', args, { cwd, encoding: 'utf8' }).stdout;

async function attempt(base: string, task: Task, variant: { name: string; env: Record<string, string> }, n: number, agent: string): Promise<Attempt> {
  const dir = mkdtempSync(join(tmpdir(), `eval-${task.id}-`));
  cpSync(resolve(base, task.fixture), dir, { recursive: true });
  git(dir, 'init', '-q');
  git(dir, '-c', 'user.email=eval@example.com', '-c', 'user.name=eval', 'add', '-A');
  git(dir, '-c', 'user.email=eval@example.com', '-c', 'user.name=eval', 'commit', '-qm', 'fixture');
  const env = { ...process.env, ...variant.env, EVAL_TASK: task.id, EVAL_ATTEMPT: String(n) };
  const cmd = agent.replaceAll('{root}', resolve(base).replace(/\\/g, '/')).replace('{prompt}', quote(task.prompt));
  const run = await sh(cmd, dir, env, (task.timeoutSec ?? 600) * 1000);
  const check = await sh(task.check, dir, process.env, 120_000);
  const changed = git(dir, 'status', '--porcelain').split('\n').filter(Boolean).map((l) => l.slice(3).trim());
  return score({ task: task.id, variant: variant.name, attempt: n, agentExit: run.code, agentStdout: run.out, ms: run.ms, checkPassed: check.code === 0, changed, allowed: task.allowed });
}

async function main() {
  const { values } = parseArgs({
    options: {
      tasks: { type: 'string', default: 'tasks.json' },
      runs: { type: 'string', default: '3' },
      concurrency: { type: 'string', default: '4' },
      agent: { type: 'string', default: DEFAULT_AGENT },
      variant: { type: 'string', multiple: true },
      out: { type: 'string', default: 'results' },
    },
  });
  const tasksFile = resolve(values.tasks!);
  const { tasks } = JSON.parse(readFileSync(tasksFile, 'utf8')) as { tasks: Task[] };
  const variants = (values.variant?.length ? values.variant : ['default']).map((v) => {
    const [name, envs = ''] = v.split(/=(.*)/s);
    return { name, env: Object.fromEntries(envs.split(',').filter(Boolean).map((kv) => kv.split(/=(.*)/s) as [string, string])) };
  });
  const runs = Number(values.runs);
  const queue: (() => Promise<Attempt>)[] = [];
  for (const v of variants) for (const t of tasks) for (let i = 1; i <= runs; i++) queue.push(() => attempt(dirname(tasksFile), t, v, i, values.agent!));
  const results: Attempt[] = [];
  const t0 = performance.now();
  await Promise.all(
    Array.from({ length: Number(values.concurrency) }, async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const a = await job();
        results.push(a);
        console.log(`${a.passed ? 'PASS' : 'FAIL'} ${a.variant} ${a.task} #${a.attempt} ${(a.ms / 1000).toFixed(1)}s${a.costUsd !== null ? ` $${a.costUsd.toFixed(4)}` : ''}${a.notes.length ? ' ' + a.notes.join('; ') : ''}`);
      }
    }),
  );
  const summary = summarize(results, runs);
  const out = resolve(values.out!);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'attempts.json'), JSON.stringify(results, null, 1));
  writeFileSync(join(out, 'summary.json'), JSON.stringify({ wallSeconds: Math.round((performance.now() - t0) / 1000), ...summary }, null, 1));
  writeFileSync(join(out, 'summary.md'), summary.markdown);
  console.log(summary.markdown);
}

void main();
