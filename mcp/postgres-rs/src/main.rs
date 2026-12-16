//! MCP server over stdio. Config: DATABASE_URL (a read-only role is recommended), MAX_ROWS
//! (default 200), STATEMENT_TIMEOUT_MS (default 5000).

mod guard;

use std::sync::Arc;

use rmcp::{
    ErrorData as McpError, ServerHandler, ServiceExt,
    handler::server::{router::tool::ToolRouter, wrapper::Parameters},
    model::{CallToolResult, Content, Implementation, ServerCapabilities, ServerInfo},
    schemars::JsonSchema,
    tool, tool_handler, tool_router,
    transport::stdio,
};
use serde::Deserialize;
use tokio::sync::Mutex;
use tokio_postgres::{Client, NoTls};

#[derive(Clone)]
struct Pg {
    // One connection; the lock keeps each BEGIN READ ONLY ... ROLLBACK from interleaving with
    // another tool call's statements.
    db: Arc<Mutex<Client>>,
    max_rows: i64,
    timeout_ms: u64,
    tool_router: ToolRouter<Self>,
}

#[derive(Deserialize, JsonSchema)]
struct Schema {
    /// Schema name, for example "public"
    schema: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
struct Table {
    /// Table name, optionally schema-qualified ("public.users")
    table: String,
}

#[derive(Deserialize, JsonSchema)]
struct Query {
    /// One read-only statement: SELECT, WITH, VALUES or TABLE
    sql: String,
    /// Row cap for this call (at most the server's MAX_ROWS)
    limit: Option<i64>,
}

fn err(msg: impl ToString) -> McpError {
    McpError::invalid_params(msg.to_string(), None)
}

/// A refused statement or a database error is a tool result with isError set (the model reads the
/// reason and can correct the query), not a protocol error.
fn tool_error(msg: impl ToString) -> CallToolResult {
    CallToolResult::error(vec![Content::text(msg.to_string())])
}

fn db_message(e: tokio_postgres::Error) -> String {
    e.as_db_error()
        .map(|d| d.message().to_string())
        .unwrap_or_else(|| e.to_string())
}

#[tool_router]
impl Pg {
    fn new(db: Client, max_rows: i64, timeout_ms: u64) -> Self {
        Self {
            db: Arc::new(Mutex::new(db)),
            max_rows,
            timeout_ms,
            tool_router: Self::tool_router(),
        }
    }

    /// Runs `inner` (a statement returning one json column) in a read-only transaction with a timeout.
    async fn json(
        &self,
        inner: &str,
        params: &[&(dyn tokio_postgres::types::ToSql + Sync)],
    ) -> Result<CallToolResult, McpError> {
        let db = self.db.lock().await;
        db.batch_execute(&format!(
            "BEGIN READ ONLY; SET LOCAL statement_timeout = {}",
            self.timeout_ms
        ))
        .await
        .map_err(err)?;
        let result = db.query_one(inner, params).await;
        let _ = db.batch_execute("ROLLBACK").await;
        let row = match result {
            Ok(row) => row,
            Err(e) => return Ok(tool_error(db_message(e))),
        };
        let value: serde_json::Value = row.get(0);
        Ok(CallToolResult::success(vec![Content::text(
            value.to_string(),
        )]))
    }

    #[tool(description = "List tables and views with estimated row counts")]
    async fn list_tables(
        &self,
        Parameters(Schema { schema }): Parameters<Schema>,
    ) -> Result<CallToolResult, McpError> {
        let schema = schema.unwrap_or_else(|| "public".into());
        self.json(
            "SELECT coalesce(json_agg(t ORDER BY t.name), '[]'::json) FROM (
               SELECT c.relname AS name, CASE c.relkind WHEN 'v' THEN 'view' WHEN 'm' THEN 'materialized view' ELSE 'table' END AS kind,
                      greatest(c.reltuples, 0)::bigint AS estimated_rows
               FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
               WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'v', 'm')) t",
            &[&schema],
        )
        .await
    }

    #[tool(
        description = "Columns, types, nullability, defaults, primary and foreign keys of one table"
    )]
    async fn describe_table(
        &self,
        Parameters(Table { table }): Parameters<Table>,
    ) -> Result<CallToolResult, McpError> {
        let (schema, name) = table
            .split_once('.')
            .map(|(s, n)| (s.to_string(), n.to_string()))
            .unwrap_or(("public".into(), table.clone()));
        self.json(
            "SELECT json_build_object(
               'table', $1 || '.' || $2,
               'columns', (SELECT coalesce(json_agg(json_build_object('name', column_name, 'type', data_type, 'nullable', is_nullable = 'YES', 'default', column_default) ORDER BY ordinal_position), '[]'::json)
                           FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2),
               'constraints', (SELECT coalesce(json_agg(json_build_object('name', conname, 'definition', pg_get_constraintdef(oid))), '[]'::json)
                               FROM pg_constraint WHERE conrelid = to_regclass(quote_ident($1) || '.' || quote_ident($2))),
               'indexes', (SELECT coalesce(json_agg(indexdef), '[]'::json) FROM pg_indexes WHERE schemaname = $1 AND tablename = $2))",
            &[&schema, &name],
        )
        .await
    }

    #[tool(
        description = "Run one read-only SQL statement; returns rows as JSON (capped, with a timeout)"
    )]
    async fn query(
        &self,
        Parameters(Query { sql, limit }): Parameters<Query>,
    ) -> Result<CallToolResult, McpError> {
        let sql = match guard::single_select(&sql) {
            Ok(s) => s,
            Err(e) => return Ok(tool_error(e)),
        };
        let cap = limit.unwrap_or(self.max_rows).clamp(1, self.max_rows);
        let wrapped = format!(
            "SELECT json_build_object('rows', coalesce(json_agg(q), '[]'::json), 'capped_at', {cap}::int) FROM (SELECT * FROM ({sql}) s LIMIT {cap}) q"
        );
        self.json(&wrapped, &[]).await
    }

    #[tool(description = "EXPLAIN (no ANALYZE) for one read-only statement")]
    async fn explain(
        &self,
        Parameters(Query { sql, .. }): Parameters<Query>,
    ) -> Result<CallToolResult, McpError> {
        let sql = match guard::single_select(&sql) {
            Ok(s) => s,
            Err(e) => return Ok(tool_error(e)),
        };
        let db = self.db.lock().await;
        db.batch_execute(&format!(
            "BEGIN READ ONLY; SET LOCAL statement_timeout = {}",
            self.timeout_ms
        ))
        .await
        .map_err(err)?;
        let rows = db.query(&format!("EXPLAIN (FORMAT JSON) {sql}"), &[]).await;
        let _ = db.batch_execute("ROLLBACK").await;
        let rows = match rows {
            Ok(r) => r,
            Err(e) => return Ok(tool_error(db_message(e))),
        };
        let plan: serde_json::Value = rows[0].get(0);
        Ok(CallToolResult::success(vec![Content::text(
            plan.to_string(),
        )]))
    }
}

#[tool_handler]
impl ServerHandler for Pg {
    fn get_info(&self) -> ServerInfo {
        ServerInfo {
            capabilities: ServerCapabilities::builder().enable_tools().build(),
            server_info: Implementation { name: "teamkit-postgres".into(), version: env!("CARGO_PKG_VERSION").into(), ..Default::default() },
            instructions: Some("Read-only access to one PostgreSQL database. Start with list_tables and describe_table.".into()),
            ..Default::default()
        }
    }
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    // Logs go to stderr: stdout carries the MCP protocol.
    tracing_subscriber::fmt()
        .with_writer(std::io::stderr)
        .with_env_filter("info")
        .init();
    let url = std::env::var("DATABASE_URL").map_err(|_| anyhow::anyhow!("set DATABASE_URL"))?;
    let max_rows = std::env::var("MAX_ROWS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(200);
    let timeout_ms = std::env::var("STATEMENT_TIMEOUT_MS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(5000);
    let (client, conn) = tokio_postgres::connect(&url, NoTls).await?;
    tokio::spawn(async move {
        if let Err(e) = conn.await {
            tracing::error!("database connection closed: {e}");
        }
    });
    let service = Pg::new(client, max_rows, timeout_ms).serve(stdio()).await?;
    service.waiting().await?;
    Ok(())
}
