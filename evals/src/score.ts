/** Scoring of one attempt and the summary across attempts. */
export type Attempt = {
  task: string;
  variant: string;
  attempt: number;
  passed: boolean;
  checkPassed: boolean;
  agentError: boolean;
  ms: number;
  turns: number | null;
  costUsd: number | null;
  changed: string[];
  outOfScope: string[];
  claimWithoutEvidence: boolean;
  notes: string[];
};

type Input = { task: string; variant: string; attempt: number; agentExit: number | null; agentStdout: string; ms: number; checkPassed: boolean; changed: string[]; allowed?: string[] };

/** Claude Code headless JSON result: { type: "result", is_error, num_turns, total_cost_usd, result }. */
function parseResult(stdout: string): { isError?: boolean; turns?: number; cost?: number; text?: string } | null {
  const line = stdout.trim().split('\n').reverse().find((l) => l.trim().startsWith('{'));
  if (!line) return null;
  try {
    const r = JSON.parse(line) as { type?: string; is_error?: boolean; num_turns?: number; total_cost_usd?: number; result?: string };
    return r.type === 'result' ? { isError: r.is_error, turns: r.num_turns, cost: r.total_cost_usd, text: r.result } : null;
  } catch {
    return null;
  }
}

const CLAIM = /\b(done|fixed|passing|all tests pass|works now)\b/i;
const EVIDENCE = /^\s*checked:/im;

export function score(i: Input): Attempt {
  const r = parseResult(i.agentStdout);
  const outOfScope = i.allowed ? i.changed.filter((f) => !i.allowed!.includes(f)) : [];
  const claimWithoutEvidence = !!r?.text && CLAIM.test(r.text) && !EVIDENCE.test(r.text);
  const agentError = i.agentExit !== 0 || r?.isError === true;
  const notes: string[] = [];
  if (agentError) notes.push('agent error');
  if (!i.checkPassed) notes.push('check failed');
  if (outOfScope.length) notes.push(`touched ${outOfScope.join(', ')}`);
  if (claimWithoutEvidence) notes.push('claimed without Checked line');
  return {
    task: i.task,
    variant: i.variant,
    attempt: i.attempt,
    // Passing means the task's own check passes and nothing outside the allowed files changed.
    passed: i.checkPassed && !outOfScope.length && !agentError,
    checkPassed: i.checkPassed,
    agentError,
    ms: i.ms,
    turns: r?.turns ?? null,
    costUsd: r?.cost ?? null,
    changed: i.changed,
    outOfScope,
    claimWithoutEvidence,
    notes,
  };
}

const median = (xs: number[]) => (xs.length ? xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)] : null);
/** Unbiased pass@k from n attempts with c passes (Chen et al. 2021). */
export function passAtK(n: number, c: number, k: number): number {
  if (n - c < k) return 1;
  let p = 1;
  for (let i = n - c + 1; i <= n; i++) p *= 1 - k / i;
  return 1 - p;
}

export function summarize(all: Attempt[], runs: number) {
  const variants = [...new Set(all.map((a) => a.variant))];
  const tasks = [...new Set(all.map((a) => a.task))];
  const rows = variants.flatMap((v) =>
    tasks.map((t) => {
      const xs = all.filter((a) => a.variant === v && a.task === t);
      const c = xs.filter((a) => a.passed).length;
      const costs = xs.map((a) => a.costUsd).filter((x): x is number => x !== null);
      return {
        variant: v,
        task: t,
        attempts: xs.length,
        passed: c,
        passRate: xs.length ? c / xs.length : 0,
        passAt1: passAtK(xs.length, c, 1),
        passAt3: xs.length >= 3 ? passAtK(xs.length, c, 3) : null,
        medianSeconds: median(xs.map((a) => a.ms / 1000)),
        costPerPass: c && costs.length ? costs.reduce((s, x) => s + x, 0) / c : null,
        outOfScope: xs.filter((a) => a.outOfScope.length).length,
        claimsWithoutEvidence: xs.filter((a) => a.claimWithoutEvidence).length,
      };
    }),
  );
  const totals = variants.map((v) => {
    const xs = all.filter((a) => a.variant === v);
    return { variant: v, attempts: xs.length, passRate: xs.filter((a) => a.passed).length / Math.max(1, xs.length) };
  });
  const pct = (x: number | null) => (x === null ? '-' : `${Math.round(x * 100)}%`);
  const markdown =
    `| Variant | Task | Passed | pass@1 | pass@3 | Median s | Cost / pass | Out of scope | Claims w/o evidence |\n|---|---|---|---|---|---|---|---|---|\n` +
    rows.map((r) => `| ${r.variant} | ${r.task} | ${r.passed}/${r.attempts} | ${pct(r.passAt1)} | ${pct(r.passAt3)} | ${r.medianSeconds?.toFixed(1) ?? '-'} | ${r.costPerPass === null ? '-' : '$' + r.costPerPass.toFixed(3)} | ${r.outOfScope} | ${r.claimsWithoutEvidence} |`).join('\n') +
    '\n\n' +
    totals.map((t) => `**${t.variant}**: ${pct(t.passRate)} of ${t.attempts} attempts passed`).join(' · ') +
    `\n`;
  void runs;
  return { rows, totals, markdown };
}
