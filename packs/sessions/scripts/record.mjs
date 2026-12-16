#!/usr/bin/env node
// Session index for the VS Code panel, built only from documented hook fields (session_id, cwd,
// hook_event_name, prompt, last_assistant_message). One JSONL file per session under
// <config>/teamkit/sessions/. Prompts and replies are cut to 300 characters; nothing else is kept.
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const e = JSON.parse(readFileSync(0, 'utf8') || '{}');
if (e.session_id && /^[\w-]+$/.test(e.session_id)) {
  const dir = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'teamkit', 'sessions');
  mkdirSync(dir, { recursive: true });
  const cut = (s) => (typeof s === 'string' ? s.slice(0, 300) : undefined);
  const row = { t: new Date().toISOString(), event: e.hook_event_name, cwd: e.cwd, prompt: cut(e.prompt), reply: cut(e.last_assistant_message), model: e.model?.id ?? e.model };
  appendFileSync(join(dir, `${e.session_id}.jsonl`), JSON.stringify(row) + '\n');
}
