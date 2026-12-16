/** Reads the session index written by the teamkit-sessions hook pack and summarizes each session.
 * Pure functions (no vscode import) so they are tested with node:test. */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

export type Row = { t: string; event: string; cwd?: string; prompt?: string; reply?: string; model?: string };
export type Session = {
  id: string;
  project: string;
  cwd: string;
  started: string;
  lastActivity: string;
  prompts: number;
  lastPrompt: string;
  lastReply: string;
  model: string;
  state: 'active' | 'idle' | 'ended';
};

export const indexDir = (configDir?: string) => join(configDir || process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'teamkit', 'sessions');

export function summarize(id: string, rows: Row[], now: Date, activeMinutes: number): Session | null {
  if (!rows.length) return null;
  const cwd = rows.find((r) => r.cwd)?.cwd ?? '';
  const prompts = rows.filter((r) => r.event === 'UserPromptSubmit');
  const last = rows[rows.length - 1];
  const ended = rows.some((r) => r.event === 'SessionEnd');
  const recent = now.getTime() - new Date(last.t).getTime() < activeMinutes * 60_000;
  return {
    id,
    project: basename(cwd.replace(/[\\/]+$/, '')) || '(unknown)',
    cwd,
    started: rows[0].t,
    lastActivity: last.t,
    prompts: prompts.length,
    lastPrompt: prompts.at(-1)?.prompt ?? '',
    lastReply: [...rows].reverse().find((r) => r.reply)?.reply ?? '',
    model: rows.find((r) => r.model)?.model ?? '',
    state: ended ? 'ended' : recent ? 'active' : 'idle',
  };
}

export function load(dir: string, now = new Date(), activeMinutes = 15): Session[] {
  if (!existsSync(dir)) return [];
  const out: Session[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
    const rows = readFileSync(join(dir, f), 'utf8')
      .split('\n')
      .filter(Boolean)
      .flatMap((l) => {
        try {
          return [JSON.parse(l) as Row];
        } catch {
          return []; // a line cut by a crash: skip it
        }
      });
    const s = summarize(f.replace(/\.jsonl$/, ''), rows, now, activeMinutes);
    if (s) out.push(s);
  }
  return out.sort((a, b) => b.lastActivity.localeCompare(a.lastActivity));
}

export const mtime = (dir: string) => (existsSync(dir) ? statSync(dir).mtimeMs : 0);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const ago = (iso: string, now: Date) => {
  const m = Math.round((now.getTime() - new Date(iso).getTime()) / 60_000);
  return m < 1 ? 'now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

/** Panel HTML. Uses VS Code theme variables; a CSP nonce guards the one inline script. */
export function render(sessions: Session[], now: Date, nonce: string): string {
  const byProject = new Map<string, Session[]>();
  for (const s of sessions) byProject.set(s.project, [...(byProject.get(s.project) ?? []), s]);
  const active = sessions.filter((s) => s.state === 'active').length;
  const rows = [...byProject]
    .map(
      ([project, list]) => `
    <tr class="group"><td colspan="5">${esc(project)} <span class="muted">${list.length} session${list.length === 1 ? '' : 's'}</span></td></tr>
    ${list
      .map(
        (s) => `<tr>
      <td><span class="dot ${s.state}" title="${s.state}"></span>${s.state}</td>
      <td title="${esc(s.lastActivity)}">${ago(s.lastActivity, now)}</td>
      <td class="num">${s.prompts}</td>
      <td><div class="clip">${esc(s.lastPrompt) || '<span class="muted">no prompt yet</span>'}</div><div class="clip muted">${esc(s.lastReply)}</div></td>
      <td class="actions"><button data-cmd="resume" data-id="${esc(s.id)}" data-cwd="${esc(s.cwd)}">Resume</button><button class="secondary" data-cmd="copy" data-id="${esc(s.id)}">Copy id</button></td>
    </tr>`,
      )
      .join('')}`,
    )
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>
  body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); padding: 12px 16px; }
  h1 { font-size: 1.15em; margin: 0 0 4px; } .muted { color: var(--vscode-descriptionForeground); }
  .stats { margin-bottom: 12px; } table { width: 100%; border-collapse: collapse; }
  th { text-align: left; font-weight: 600; padding: 6px 8px; border-bottom: 1px solid var(--vscode-panel-border); }
  td { padding: 6px 8px; border-bottom: 1px solid var(--vscode-panel-border); vertical-align: top; }
  tr.group td { font-weight: 600; background: var(--vscode-sideBarSectionHeader-background); }
  .clip { max-width: 620px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .num { text-align: right; }
  .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; }
  .dot.active { background: var(--vscode-testing-iconPassed, #3fb950); } .dot.idle { background: var(--vscode-editorWarning-foreground, #d29922); } .dot.ended { border: 1px solid var(--vscode-descriptionForeground); }
  button { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; padding: 3px 10px; margin-right: 6px; cursor: pointer; border-radius: 2px; }
  button.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
  .actions { white-space: nowrap; }
</style></head><body>
<h1>Claude Code sessions</h1>
<div class="stats muted">${sessions.length} sessions in ${byProject.size} projects · ${active} active</div>
${sessions.length ? `<table><thead><tr><th>State</th><th>Last activity</th><th class="num">Prompts</th><th>Last prompt / reply</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="muted">No sessions recorded yet. Install the teamkit-sessions pack (teamkit install) and start Claude Code.</p>'}
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  document.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) vscode.postMessage({ cmd: b.dataset.cmd, id: b.dataset.id, cwd: b.dataset.cwd }); });
</script></body></html>`;
}
