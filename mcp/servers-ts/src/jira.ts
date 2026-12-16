#!/usr/bin/env node
/** Jira Cloud MCP server (stdio). JIRA_BASE_URL (https://<site>.atlassian.net), JIRA_EMAIL and
 * JIRA_API_TOKEN (basic auth, as Atlassian documents for API tokens), JIRA_ALLOW_WRITE=1 to
 * register add_comment. Uses REST API v3 (search/jql) and turns ADF bodies into plain text. */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { guarded, request } from './http.js';

const BASE = (process.env.JIRA_BASE_URL ?? '').replace(/\/$/, '');
const auth = () => 'Basic ' + Buffer.from(`${process.env.JIRA_EMAIL ?? ''}:${process.env.JIRA_API_TOKEN ?? ''}`).toString('base64');
const jira = <T>(path: string, init: RequestInit = {}) =>
  request<T>(`${BASE}/rest/api/3${path}`, { ...init, headers: { authorization: auth(), accept: 'application/json', 'content-type': 'application/json' } });
const key = z.string().regex(/^[A-Z][A-Z0-9_]+-\d+$/).describe('issue key, for example OPS-42');

type Adf = { type: string; text?: string; content?: Adf[] };
/** Atlassian Document Format to plain text: paragraphs and list items on their own lines. */
export function adfText(node: Adf | null | undefined): string {
  if (!node) return '';
  if (node.type === 'text') return node.text ?? '';
  const inner = (node.content ?? []).map(adfText).join('');
  return ['paragraph', 'heading', 'listItem', 'codeBlock', 'blockquote'].includes(node.type) ? inner + '\n' : inner;
}
export const textAdf = (text: string): Adf => ({ type: 'doc', content: text.split('\n\n').map((p) => ({ type: 'paragraph', content: [{ type: 'text', text: p }] })) } as Adf & { version?: number });

type Fields = { summary: string; status: { name: string }; assignee: { displayName: string } | null; priority: { name: string } | null; issuetype: { name: string }; updated: string; description?: Adf | null; labels?: string[] };

export function server(): McpServer {
  const s = new McpServer({ name: 'teamkit-jira', version: '0.1.0' });

  s.registerTool('search_issues', {
    description: 'Search issues with JQL, for example: project = OPS AND status != Done ORDER BY updated DESC',
    inputSchema: { jql: z.string().min(1).max(2000), limit: z.number().int().min(1).max(100).default(20) },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, ({ jql, limit }) => guarded(async () => {
    const r = await jira<{ issues: { key: string; fields: Fields }[] }>(`/search/jql`, {
      method: 'POST',
      body: JSON.stringify({ jql, maxResults: limit, fields: ['summary', 'status', 'assignee', 'priority', 'issuetype', 'updated', 'labels'] }),
    });
    return r.issues.map((i) => ({ key: i.key, type: i.fields.issuetype.name, summary: i.fields.summary, status: i.fields.status.name, assignee: i.fields.assignee?.displayName ?? null, priority: i.fields.priority?.name ?? null, updated: i.fields.updated, url: `${BASE}/browse/${i.key}` }));
  }));

  s.registerTool('get_issue', {
    description: 'One issue with its description and the last comments as plain text',
    inputSchema: { key },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, ({ key }) => guarded(async () => {
    const i = await jira<{ key: string; fields: Fields & { comment: { comments: { author: { displayName: string }; body: Adf; created: string }[] } } }>(`/issue/${key}?fields=summary,status,assignee,priority,issuetype,updated,description,labels,comment`);
    return {
      key: i.key, type: i.fields.issuetype.name, summary: i.fields.summary, status: i.fields.status.name, assignee: i.fields.assignee?.displayName ?? null,
      labels: i.fields.labels ?? [], description: adfText(i.fields.description).trim().slice(0, 6000),
      comments: i.fields.comment.comments.slice(-10).map((c) => ({ by: c.author.displayName, at: c.created, text: adfText(c.body).trim().slice(0, 2000) })),
      url: `${BASE}/browse/${i.key}`,
    };
  }));

  if (process.env.JIRA_ALLOW_WRITE === '1') {
    s.registerTool('add_comment', {
      description: 'Add a comment to an issue (enabled with JIRA_ALLOW_WRITE=1)',
      inputSchema: { key, body: z.string().min(1).max(20000) },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    }, ({ key, body }) => guarded(async () => {
      const c = await jira<{ id: string }>(`/issue/${key}/comment`, { method: 'POST', body: JSON.stringify({ body: { ...textAdf(body), version: 1 } }) });
      return { id: c.id, url: `${BASE}/browse/${key}?focusedCommentId=${c.id}` };
    }));
  }
  return s;
}

if (process.argv[1]?.endsWith('jira.js')) {
  if (!BASE) {
    console.error('set JIRA_BASE_URL, JIRA_EMAIL and JIRA_API_TOKEN');
    process.exit(1);
  }
  await server().connect(new StdioServerTransport());
}
