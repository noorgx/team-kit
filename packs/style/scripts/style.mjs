#!/usr/bin/env node
// Stop hook for the team's writing rules: no em dashes, no hype words, no filler openers. Blocks
// once with the exact offenders so Claude rewrites the reply. Words: TEAMKIT_STYLE_WORDS (comma list)
// replaces the default list.
import { readFileSync } from 'node:fs';

const DEFAULT_WORDS = ['seamless', 'seamlessly', 'robust', 'leverage', 'cutting-edge', 'elevate', 'unlock', 'delve', 'game-changer', 'supercharge'];
const OPENERS = /^(great question|certainly!|absolutely!|i'd be happy to)/i;

export function problems(text) {
  const words = (process.env.TEAMKIT_STYLE_WORDS ?? '').split(',').map((w) => w.trim()).filter(Boolean);
  const list = words.length ? words : DEFAULT_WORDS;
  // Code is exempt: strip fenced and inline code first.
  const prose = text.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '');
  const out = [];
  if (prose.includes('—')) out.push('em dash (use a colon, comma or period)');
  for (const w of list) if (new RegExp(`\\b${w.replace('-', '[- ]')}\\b`, 'i').test(prose)) out.push(`"${w}"`);
  if (OPENERS.test(prose.trim())) out.push('filler opener');
  return out;
}

if (process.argv[1]?.endsWith('style.mjs')) {
  const event = JSON.parse(readFileSync(0, 'utf8') || '{}');
  if (!event.stop_hook_active) {
    const p = problems(String(event.last_assistant_message ?? ''));
    if (p.length) {
      process.stderr.write(`Rewrite the reply without: ${p.join(', ')}.`);
      process.exit(2);
    }
  }
}
