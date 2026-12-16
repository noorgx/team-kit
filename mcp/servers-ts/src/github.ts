#!/usr/bin/env node
/** GitHub MCP server (stdio). GITHUB_TOKEN (fine-grained, read access is enough by default),
 * GITHUB_API_URL (default https://api.github.com, or GitHub Enterprise), GITHUB_ALLOW_WRITE=1 to
 * register the comment tool. Results are trimmed to the fields a coding agent uses. */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { guarded, request } from './http.js';

const API = (process.env.GITHUB_API_URL ?? 'https://api.github.com').replace(/\/$/, '');
const headers = (): Record<string, string> => ({
  accept: 'application/vnd.github+json',
  'x-github-api-version': '2022-11-28',
  'user-agent': 'teamkit-mcp',
  ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
});
const gh = <T>(path: string, init: RequestInit = {}) => request<T>(`${API}${path}`, { ...init, headers: { ...headers(), 'content-type': 'application/json' } });
const repo = z.string().regex(/^[\w.-]+\/[\w.-]+$/).describe('owner/name');

type User = { login: string };
type PR = { number: number; title: string; state: string; draft: boolean; user: User; head: { ref: string }; base: { ref: string }; html_url: string; updated_at: string; body: string | null; merged_at: string | null; mergeable_state?: string };
type Issue = { number: number; title: string; state: string; user: User; labels: { name: string }[]; html_url: string; updated_at: string; pull_request?: unknown; comments: number };

export function server(): McpServer {
  const s = new McpServer({ name: 'teamkit-github', version: '0.1.0' });

  s.registerTool('list_pull_requests', {
    description: 'Pull requests of a repository, newest update first',
    inputSchema: { repo, state: z.enum(['open', 'closed', 'all']).default('open'), limit: z.number().int().min(1).max(100).default(20) },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, ({ repo, state, limit }) => guarded(async () => {
    const prs = await gh<PR[]>(`/repos/${repo}/pulls?state=${state}&sort=updated&direction=desc&per_page=${limit}`);
    return prs.map((p) => ({ number: p.number, title: p.title, state: p.state, draft: p.draft, author: p.user.login, branch: `${p.head.ref} -> ${p.base.ref}`, updated: p.updated_at, url: p.html_url }));
  }));

  s.registerTool('get_pull_request', {
    description: 'One pull request with its description, changed files (additions/deletions) and review state',
    inputSchema: { repo, number: z.number().int().positive() },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, ({ repo, number }) => guarded(async () => {
    const [p, files, reviews] = await Promise.all([
      gh<PR>(`/repos/${repo}/pulls/${number}`),
      gh<{ filename: string; status: string; additions: number; deletions: number }[]>(`/repos/${repo}/pulls/${number}/files?per_page=100`),
      gh<{ user: User; state: string }[]>(`/repos/${repo}/pulls/${number}/reviews?per_page=100`),
    ]);
    return {
      number: p.number, title: p.title, state: p.merged_at ? 'merged' : p.state, author: p.user.login, branch: `${p.head.ref} -> ${p.base.ref}`,
      body: (p.body ?? '').slice(0, 4000), url: p.html_url,
      files: files.map((f) => ({ file: f.filename, status: f.status, added: f.additions, removed: f.deletions })),
      reviews: reviews.map((r) => ({ by: r.user.login, state: r.state })),
    };
  }));

  s.registerTool('list_issues', {
    description: 'Issues (not pull requests) of a repository, optionally by label',
    inputSchema: { repo, state: z.enum(['open', 'closed', 'all']).default('open'), labels: z.string().optional().describe('comma-separated'), limit: z.number().int().min(1).max(100).default(20) },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, ({ repo, state, labels, limit }) => guarded(async () => {
    const q = new URLSearchParams({ state, per_page: String(limit), sort: 'updated' });
    if (labels) q.set('labels', labels);
    const issues = await gh<Issue[]>(`/repos/${repo}/issues?${q}`);
    return issues.filter((i) => !i.pull_request).map((i) => ({ number: i.number, title: i.title, state: i.state, author: i.user.login, labels: i.labels.map((l) => l.name), comments: i.comments, updated: i.updated_at, url: i.html_url }));
  }));

  if (process.env.GITHUB_ALLOW_WRITE === '1') {
    s.registerTool('comment_on_issue', {
      description: 'Post a comment on an issue or pull request (enabled with GITHUB_ALLOW_WRITE=1)',
      inputSchema: { repo, number: z.number().int().positive(), body: z.string().min(1).max(20000) },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    }, ({ repo, number, body }) => guarded(async () => {
      const c = await gh<{ html_url: string; id: number }>(`/repos/${repo}/issues/${number}/comments`, { method: 'POST', body: JSON.stringify({ body }) });
      return { id: c.id, url: c.html_url };
    }));
  }
  return s;
}

if (process.argv[1]?.endsWith('github.js')) {
  await server().connect(new StdioServerTransport());
}
