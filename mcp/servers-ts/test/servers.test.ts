import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

// One mock for both APIs. Records requests so tests can check auth headers and bodies.
const seen: { method: string; url: string; auth?: string; body?: string }[] = [];
let throttleOnce = true;
let mock: Server;
const routes: Record<string, (body: string) => [number, unknown, Record<string, string>?]> = {
  'GET /repos/acme/app/pulls?state=open&sort=updated&direction=desc&per_page=20': () => [200, [
    { number: 7, title: 'Fix login', state: 'open', draft: false, user: { login: 'ana' }, head: { ref: 'fix-login' }, base: { ref: 'main' }, html_url: 'https://gh/7', updated_at: '2026-12-01T10:00:00Z', body: 'x', merged_at: null },
  ]],
  'GET /repos/acme/app/pulls/7': () => [200, { number: 7, title: 'Fix login', state: 'closed', draft: false, user: { login: 'ana' }, head: { ref: 'fix-login' }, base: { ref: 'main' }, html_url: 'https://gh/7', updated_at: 'x', body: 'Fixes #3', merged_at: '2026-12-02T00:00:00Z' }],
  'GET /repos/acme/app/pulls/7/files?per_page=100': () => [200, [{ filename: 'src/login.ts', status: 'modified', additions: 12, deletions: 3 }]],
  'GET /repos/acme/app/pulls/7/reviews?per_page=100': () => [200, [{ user: { login: 'ben' }, state: 'APPROVED' }]],
  'GET /repos/acme/app/issues?state=open&per_page=20&sort=updated&labels=bug': () => {
    if (throttleOnce) {
      throttleOnce = false;
      return [429, { message: 'slow down' }, { 'retry-after': '0' }];
    }
    return [200, [
      { number: 3, title: 'Login fails', state: 'open', user: { login: 'cy' }, labels: [{ name: 'bug' }], html_url: 'https://gh/3', updated_at: 'x', comments: 2 },
      { number: 7, title: 'PR shows here too', state: 'open', user: { login: 'ana' }, labels: [], html_url: 'x', updated_at: 'x', comments: 0, pull_request: {} },
    ]];
  },
  'GET /repos/acme/missing/pulls?state=open&sort=updated&direction=desc&per_page=20': () => [404, { message: 'Not Found' }],
  'POST /repos/acme/app/issues/3/comments': () => [201, { id: 99, html_url: 'https://gh/3#c99' }],
  'POST /rest/api/3/search/jql': () => [200, { issues: [{ key: 'OPS-42', fields: { summary: 'Rotate certs', status: { name: 'In Progress' }, assignee: { displayName: 'Ana' }, priority: { name: 'High' }, issuetype: { name: 'Task' }, updated: 'x' } }] }],
  'GET /rest/api/3/issue/OPS-42?fields=summary,status,assignee,priority,issuetype,updated,description,labels,comment': () => [200, {
    key: 'OPS-42',
    fields: {
      summary: 'Rotate certs', status: { name: 'In Progress' }, assignee: null, priority: null, issuetype: { name: 'Task' }, updated: 'x', labels: ['infra'],
      description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Certs expire on ' }, { type: 'text', text: 'Friday.' }] }, { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'staging first' }] }] }] }] },
      comment: { comments: [{ author: { displayName: 'Ben' }, created: 'x', body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Staging done' }] }] } }] },
    },
  }],
  'POST /rest/api/3/issue/OPS-42/comment': () => [201, { id: '10001' }],
};

before(async () => {
  mock = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen.push({ method: req.method!, url: req.url!, auth: req.headers.authorization, body });
      const route = routes[`${req.method} ${req.url}`];
      const [status, data, headers] = route ? route(body) : [404, { message: `no mock for ${req.method} ${req.url}` }];
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify(data));
    });
  });
  await new Promise<void>((r) => mock.listen(0, '127.0.0.1', r));
  const port = (mock.address() as { port: number }).port;
  process.env.GITHUB_API_URL = `http://127.0.0.1:${port}`;
  process.env.GITHUB_TOKEN = 'test-token-not-real';
  process.env.JIRA_BASE_URL = `http://127.0.0.1:${port}`;
  process.env.JIRA_EMAIL = 'bot@example.com';
  process.env.JIRA_API_TOKEN = 'test-token-not-real';
});
after(() => mock.close());

async function connect(mod: string) {
  const { server } = (await import(mod)) as { server: () => { connect: (t: unknown) => Promise<void> } };
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server().connect(a);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(b);
  return client;
}
const json = (r: unknown) => JSON.parse(((r as { content: { text: string }[] }).content)[0].text);

describe('github server', () => {
  it('is read-only unless writes are enabled', async () => {
    delete process.env.GITHUB_ALLOW_WRITE;
    const c = await connect('../src/github.js');
    assert.deepEqual((await c.listTools()).tools.map((t) => t.name).sort(), ['get_pull_request', 'list_issues', 'list_pull_requests']);
    process.env.GITHUB_ALLOW_WRITE = '1';
    const w = await connect('../src/github.js?w');
    assert.ok((await w.listTools()).tools.some((t) => t.name === 'comment_on_issue'));
    const r = await w.callTool({ name: 'comment_on_issue', arguments: { repo: 'acme/app', number: 3, body: 'Reproduced on main' } });
    assert.equal(json(r).id, 99);
    assert.equal(JSON.parse(seen.at(-1)!.body!).body, 'Reproduced on main');
    delete process.env.GITHUB_ALLOW_WRITE;
  });

  it('trims pull requests and sends the token', async () => {
    const c = await connect('../src/github.js');
    const list = json(await c.callTool({ name: 'list_pull_requests', arguments: { repo: 'acme/app' } }));
    assert.deepEqual(list[0], { number: 7, title: 'Fix login', state: 'open', draft: false, author: 'ana', branch: 'fix-login -> main', updated: '2026-12-01T10:00:00Z', url: 'https://gh/7' });
    assert.equal(seen.find((s) => s.url.includes('/pulls?'))!.auth, 'Bearer test-token-not-real');
    const pr = json(await c.callTool({ name: 'get_pull_request', arguments: { repo: 'acme/app', number: 7 } }));
    assert.equal(pr.state, 'merged');
    assert.deepEqual(pr.files, [{ file: 'src/login.ts', status: 'modified', added: 12, removed: 3 }]);
    assert.deepEqual(pr.reviews, [{ by: 'ben', state: 'APPROVED' }]);
  });

  it('retries once on 429 and drops pull requests from the issue list', async () => {
    const c = await connect('../src/github.js');
    const issues = json(await c.callTool({ name: 'list_issues', arguments: { repo: 'acme/app', labels: 'bug' } }));
    assert.deepEqual(issues.map((i: { number: number }) => i.number), [3]);
  });

  it('returns API errors as tool errors and rejects bad input', async () => {
    const c = await connect('../src/github.js');
    const r = await c.callTool({ name: 'list_pull_requests', arguments: { repo: 'acme/missing' } });
    assert.equal(r.isError, true);
    assert.match((r.content as { text: string }[])[0].text, /404: Not Found/);
    const bad = await c.callTool({ name: 'list_pull_requests', arguments: { repo: 'not a repo' } });
    assert.equal(bad.isError, true);
  });
});

describe('jira server', () => {
  it('searches with JQL and basic auth', async () => {
    const c = await connect('../src/jira.js');
    const r = json(await c.callTool({ name: 'search_issues', arguments: { jql: 'project = OPS' } }));
    assert.equal(r[0].key, 'OPS-42');
    const req = seen.find((s) => s.url === '/rest/api/3/search/jql')!;
    assert.equal(req.auth, 'Basic ' + Buffer.from('bot@example.com:test-token-not-real').toString('base64'));
    assert.equal(JSON.parse(req.body!).jql, 'project = OPS');
  });

  it('turns ADF descriptions and comments into text', async () => {
    const c = await connect('../src/jira.js');
    const i = json(await c.callTool({ name: 'get_issue', arguments: { key: 'OPS-42' } }));
    assert.equal(i.description, 'Certs expire on Friday.\nstaging first');
    assert.deepEqual(i.comments, [{ by: 'Ben', at: 'x', text: 'Staging done' }]);
  });

  it('writes only when enabled', async () => {
    const ro = await connect('../src/jira.js?ro');
    assert.ok(!(await ro.listTools()).tools.some((t) => t.name === 'add_comment'));
    process.env.JIRA_ALLOW_WRITE = '1';
    const c = await connect('../src/jira.js?w');
    const r = json(await c.callTool({ name: 'add_comment', arguments: { key: 'OPS-42', body: 'Done in staging' } }));
    assert.equal(r.id, '10001');
    assert.equal(JSON.parse(seen.at(-1)!.body!).body.content[0].content[0].text, 'Done in staging');
    delete process.env.JIRA_ALLOW_WRITE;
  });
});
