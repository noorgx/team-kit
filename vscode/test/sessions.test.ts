import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { load, render, summarize } from '../src/sessions';

const now = new Date('2026-12-16T12:00:00Z');
describe('sessions', () => {
  it('summarizes prompts, last reply and state', () => {
    const s = summarize('abc', [
      { t: '2026-12-16T11:50:00Z', event: 'SessionStart', cwd: '/work/billing' },
      { t: '2026-12-16T11:51:00Z', event: 'UserPromptSubmit', prompt: 'fix the refund bug' },
      { t: '2026-12-16T11:55:00Z', event: 'Stop', reply: 'Fixed.\nChecked: 12 tests passed' },
    ], now, 15)!;
    assert.deepEqual([s.project, s.prompts, s.lastPrompt, s.state], ['billing', 1, 'fix the refund bug', 'active']);
    assert.match(s.lastReply, /Checked/);
    assert.equal(summarize('x', [{ t: '2026-12-16T09:00:00Z', event: 'SessionStart', cwd: '/w/a' }], now, 15)!.state, 'idle');
    assert.equal(summarize('x', [{ t: '2026-12-16T11:59:00Z', event: 'SessionEnd', cwd: '/w/a' }], now, 15)!.state, 'ended');
  });

  it('reads the index the hook pack writes, skipping a broken last line', () => {
    const cfg = mkdtempSync(join(tmpdir(), 'tk-vs-'));
    const hook = join(__dirname, '..', '..', '..', 'packs', 'sessions', 'scripts', 'record.mjs');
    for (const e of [{ hook_event_name: 'SessionStart', session_id: 's-1', cwd: '/w/api' }, { hook_event_name: 'UserPromptSubmit', session_id: 's-1', cwd: '/w/api', prompt: 'add rate limits' }]) {
      const r = spawnSync(process.execPath, [hook], { input: JSON.stringify(e), env: { ...process.env, CLAUDE_CONFIG_DIR: cfg } });
      assert.equal(r.status, 0, String(r.stderr));
    }
    const dir = join(cfg, 'teamkit', 'sessions');
    appendFileSync(join(dir, 's-1.jsonl'), '{"t":"2026-');
    mkdirSync(dir, { recursive: true });
    const list = load(dir, new Date(), 15);
    assert.equal(list.length, 1);
    assert.deepEqual([list[0].project, list[0].prompts, list[0].lastPrompt], ['api', 1, 'add rate limits']);
  });

  it('escapes text in the panel and uses a nonce for the script', () => {
    const s = summarize('id-1', [{ t: '2026-12-16T11:59:00Z', event: 'UserPromptSubmit', cwd: '/w/p', prompt: '<img src=x onerror=alert(1)>' }], now, 15)!;
    const html = render([s], now, 'n0nce');
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
    assert.ok(!html.includes('<img src=x'));
    assert.match(html, /script-src 'nonce-n0nce'/);
  });
});
