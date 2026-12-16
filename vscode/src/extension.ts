import { randomBytes } from 'node:crypto';
import { existsSync, watch, type FSWatcher } from 'node:fs';
import * as vscode from 'vscode';
import { indexDir, load, render } from './sessions';

let panel: vscode.WebviewPanel | undefined;
let watcher: FSWatcher | undefined;

const settings = () => vscode.workspace.getConfiguration('teamkit');
const dir = () => indexDir(settings().get<string>('configDir') || undefined);

function refresh() {
  if (!panel) return;
  const sessions = load(dir(), new Date(), settings().get<number>('activeMinutes') ?? 15);
  panel.webview.html = render(sessions, new Date(), randomBytes(16).toString('hex'));
}

function open() {
  if (panel) return panel.reveal();
  panel = vscode.window.createWebviewPanel('teamkitSessions', 'Claude Code sessions', vscode.ViewColumn.One, { enableScripts: true });
  panel.webview.onDidReceiveMessage((m: { cmd: string; id: string; cwd?: string }) => {
    if (!/^[\w-]+$/.test(m.id)) return;
    if (m.cmd === 'copy') void vscode.env.clipboard.writeText(m.id).then(() => vscode.window.setStatusBarMessage('Session id copied', 2000));
    if (m.cmd === 'resume') {
      const term = vscode.window.createTerminal({ name: `claude ${m.id.slice(0, 8)}`, cwd: m.cwd && existsSync(m.cwd) ? m.cwd : undefined });
      term.show();
      term.sendText(`claude --resume ${m.id}`);
    }
  });
  panel.onDidDispose(() => (panel = undefined));
  refresh();
}

export function activate(ctx: vscode.ExtensionContext) {
  ctx.subscriptions.push(vscode.commands.registerCommand('teamkit.sessions.open', open), vscode.commands.registerCommand('teamkit.sessions.refresh', refresh));
  // New hook events append to the index; refresh the panel a moment later.
  let timer: NodeJS.Timeout | undefined;
  const d = dir();
  if (existsSync(d)) {
    watcher = watch(d, () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 300);
    });
  }
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 50);
  status.text = '$(comment-discussion) Sessions';
  status.command = 'teamkit.sessions.open';
  status.tooltip = 'Claude Code sessions';
  status.show();
  ctx.subscriptions.push(status, { dispose: () => watcher?.close() });
}

export function deactivate() {
  watcher?.close();
}
