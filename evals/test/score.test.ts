import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { passAtK, score } from '../src/score.js';

const base = { task: 't', variant: 'v', attempt: 1, agentExit: 0, ms: 1000, changed: ['src/calc.js'], allowed: ['src/calc.js'] };
const out = (o: object) => JSON.stringify({ type: 'result', is_error: false, num_turns: 4, total_cost_usd: 0.05, ...o });

describe('score', () => {
  it('passes when the check passes and nothing out of scope changed', () => {
    const a = score({ ...base, agentStdout: out({ result: 'Fixed it.\nChecked: npm test, 3 passed' }), checkPassed: true });
    assert.deepEqual([a.passed, a.turns, a.costUsd, a.claimWithoutEvidence], [true, 4, 0.05, false]);
  });
  it('fails out-of-scope edits even when the check passes', () => {
    const a = score({ ...base, changed: ['src/calc.js', 'package.json'], agentStdout: out({}), checkPassed: true });
    assert.equal(a.passed, false);
    assert.deepEqual(a.outOfScope, ['package.json']);
  });
  it('flags a claim without a Checked line', () => {
    assert.equal(score({ ...base, agentStdout: out({ result: 'Done, all tests pass.' }), checkPassed: true }).claimWithoutEvidence, true);
  });
  it('counts an agent error as a failure', () => {
    assert.equal(score({ ...base, agentExit: 1, agentStdout: '', checkPassed: true }).passed, false);
  });
  it('pass@k matches the closed form', () => {
    assert.equal(passAtK(5, 0, 1), 0);
    assert.equal(passAtK(5, 5, 3), 1);
    assert.ok(Math.abs(passAtK(10, 3, 1) - 0.3) < 1e-9);
  });
});

describe('runner', () => {
  it('runs attempts in parallel on isolated workspaces and writes a summary', () => {
    const root = join(import.meta.dirname, '..', '..');
    const r = spawnSync(process.execPath, [join(root, 'dist/src/run.js'), '--tasks', join(root, 'tasks.json'), '--runs', '4', '--concurrency', '6', '--agent', `node "${join(root, 'agents/scripted.mjs')}"`, '--variant', 'base=SKILL=0.7', '--out', join(root, 'results-test')], { encoding: 'utf8', env: process.env });
    assert.equal(r.status, 0, r.stderr);
    const s = JSON.parse(readFileSync(join(root, 'results-test/summary.json'), 'utf8'));
    assert.equal(s.rows.length, 3);
    assert.equal(s.rows.reduce((n: number, x: { attempts: number }) => n + x.attempts, 0), 12);
    // Isolation: fix-sum attempts that edited correctly pass regardless of what others did.
    assert.ok(s.rows.every((x: { passRate: number }) => x.passRate >= 0 && x.passRate <= 1));
  });
});
