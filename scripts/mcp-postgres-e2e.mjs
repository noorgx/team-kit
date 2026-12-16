// End to end over stdio: the Rust Postgres MCP server in a container against a real Postgres.
// Needs docker network tk-e2e with container tk-pg loaded from scripts/fixtures/shop.sql.
// node scripts/mcp-postgres-e2e.mjs
import assert from 'node:assert/strict';
import { Client } from '../mcp/servers-ts/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import { StdioClientTransport } from '../mcp/servers-ts/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js';

const transport = new StdioClientTransport({
  command: 'docker',
  args: ['run', '-i', '--rm', '--network', 'tk-e2e', '-e', 'DATABASE_URL=postgres://reader:reader@tk-pg:5432/shop', '-e', 'MAX_ROWS=50', '-e', 'STATEMENT_TIMEOUT_MS=1000', 'teamkit-mcp-postgres'], // teamkit-allow: test container
});
const c = new Client({ name: 'e2e', version: '1' });
await c.connect(transport);
const text = (r) => r.content[0].text;
const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push([name, true]);
    console.log('PASS', name);
  } catch (e) {
    results.push([name, false]);
    console.log('FAIL', name, e.message);
  }
};

await check('lists 4 tools', async () => assert.deepEqual((await c.listTools()).tools.map((t) => t.name).sort(), ['describe_table', 'explain', 'list_tables', 'query']));
await check('list_tables', async () => {
  const t = JSON.parse(text(await c.callTool({ name: 'list_tables', arguments: {} })));
  assert.deepEqual(t.map((x) => x.name), ['customers', 'orders']);
});
await check('describe_table shows columns, keys and indexes', async () => {
  const d = JSON.parse(text(await c.callTool({ name: 'describe_table', arguments: { table: 'orders' } })));
  assert.ok(d.columns.some((x) => x.name === 'total' && x.type === 'numeric'));
  assert.ok(d.constraints.some((x) => x.definition.startsWith('FOREIGN KEY')));
  assert.ok(d.indexes.some((x) => x.includes('orders_customer')));
});
await check('query returns rows as JSON, capped at MAX_ROWS', async () => {
  const r = JSON.parse(text(await c.callTool({ name: 'query', arguments: { sql: 'select id from orders order by id' } })));
  assert.equal(r.rows.length, 50);
  assert.equal(r.capped_at, 50);
  const agg = JSON.parse(text(await c.callTool({ name: 'query', arguments: { sql: 'select c.name, count(*) as n from orders o join customers c on c.id = o.customer_id group by 1 order by 1 limit 2' } })));
  assert.deepEqual(agg.rows[0], { name: 'Customer 1', n: 20 });
});
await check('writes refused by the guard', async () => {
  const r = await c.callTool({ name: 'query', arguments: { sql: 'delete from orders' } });
  assert.equal(r.isError, true);
  assert.match(text(r), /only SELECT/);
});
await check('stacked statements refused', async () => {
  const r = await c.callTool({ name: 'query', arguments: { sql: 'select 1; drop table orders' } });
  assert.equal(r.isError, true);
});
await check('a writing CTE is refused', async () => {
  const r = await c.callTool({ name: 'query', arguments: { sql: 'with d as (delete from orders returning *) select count(*) from d' } });
  assert.equal(r.isError, true);
});
await check('a SELECT that writes is stopped by the read-only transaction (the role may write)', async () => {
  const r = await c.callTool({ name: 'query', arguments: { sql: "select nextval('orders_id_seq')" } });
  assert.equal(r.isError, true);
  assert.match(text(r), /read-only transaction/);
});
await check('statement timeout applies', async () => {
  const r = await c.callTool({ name: 'query', arguments: { sql: 'select pg_sleep(3)' } });
  assert.equal(r.isError, true);
  assert.match(text(r), /statement timeout/);
});
await check('20 concurrent calls do not interleave transactions', async () => {
  const rs = await Promise.all(Array.from({ length: 20 }, (_, i) => c.callTool({ name: 'query', arguments: { sql: `select ${i} as i` } })));
  assert.deepEqual(rs.map((r) => JSON.parse(text(r)).rows[0].i), Array.from({ length: 20 }, (_, i) => i));
});
await check('explain returns a JSON plan', async () => {
  const p = JSON.parse(text(await c.callTool({ name: 'explain', arguments: { sql: 'select * from orders where customer_id = 3' } })));
  assert.ok(p[0].Plan['Node Type']);
});
await c.close();
const failed = results.filter(([, ok]) => !ok).length;
console.log(`${results.length - failed} of ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
