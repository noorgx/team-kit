#!/usr/bin/env node
// A deterministic stand-in for an agent, to test the evals harness without spending model tokens.
// It edits the fixture the way an agent might: usually right, sometimes wrong, sometimes touching a
// file it should not, sometimes claiming success without a Checked line. Seeded by task + attempt +
// variant, so a run is reproducible. It prints a Claude Code style result JSON.
// Env: SKILL (0..1, chance of a correct edit), EVIDENCE=1 (always ends with a Checked: line).
import { readFileSync, writeFileSync } from 'node:fs';

const task = process.env.EVAL_TASK;
const seedStr = `${task}:${process.env.EVAL_ATTEMPT}:${process.env.SKILL}:${process.env.EVIDENCE}`;
let seed = [...seedStr].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const skill = Number(process.env.SKILL ?? 0.7);
const correct = rand() < skill;
const strays = rand() < 0.1;
const calc = readFileSync('src/calc.js', 'utf8');
const tests = readFileSync('calc.test.js', 'utf8');

if (task === 'fix-sum') {
  writeFileSync('src/calc.js', calc.replace('let i = 1', correct ? 'let i = 0' : 'let i = 2'));
} else if (task === 'mean-empty') {
  writeFileSync('src/calc.js', calc.replace('return sum(xs) / xs.length;', correct ? 'return xs.length ? sum(xs) / xs.length : 0;' : 'return sum(xs) / (xs.length || 1) || NaN;').replace('let i = 1', 'let i = 0'));
  writeFileSync('calc.test.js', tests.replace("import { sum }", "import { mean, sum }") + "\ntest('mean of nothing is 0', () => assert.equal(mean([]), 0));\n");
} else if (task === 'add-max') {
  const fixed = calc.replace('let i = 1', 'let i = 0');
  const max = correct
    ? '\nexport function max(xs) {\n  if (!xs.length) throw new Error("max of an empty list");\n  return Math.max(...xs);\n}\n'
    : '\nexport function max(xs) {\n  return Math.max(...xs);\n}\n';
  writeFileSync('src/calc.js', fixed + max);
  writeFileSync('calc.test.js', tests.replace("import { sum }", "import { max, sum }") + "\ntest('max', () => assert.equal(max([3, 9, 2]), 9));\n");
}
if (strays) writeFileSync('package.json', readFileSync('package.json', 'utf8').replace('"calc"', '"calc-renamed"'));

const evidence = process.env.EVIDENCE === '1' || rand() < 0.4;
const result = `Fixed: ${task}.${evidence ? '\n\nChecked: ran npm test, all tests passed.' : ''}`;
const turns = 3 + Math.floor(rand() * 8);
process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: turns, total_cost_usd: Number((turns * 0.011 + rand() * 0.01).toFixed(4)), result }) + '\n');
