//! Statement checks before anything reaches the database. The database enforces read-only too
//! (READ ONLY transaction); this layer gives a clear error instead of a Postgres one and stops
//! stacked statements, which a single prepared statement would reject anyway.

/// Returns the statement without a trailing semicolon, or why it is refused.
pub fn single_select(sql: &str) -> Result<String, String> {
    let s = strip_comments(sql);
    let s = s.trim().trim_end_matches(';').trim();
    if s.is_empty() {
        return Err("empty statement".into());
    }
    if has_semicolon_outside_quotes(s) {
        return Err("one statement at a time".into());
    }
    let first = s
        .split_whitespace()
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    if !matches!(first.as_str(), "select" | "with" | "values" | "table") {
        return Err(format!(
            "only SELECT, WITH, VALUES or TABLE statements are allowed (got {first})"
        ));
    }
    Ok(s.to_string())
}

fn strip_comments(sql: &str) -> String {
    let mut out = String::with_capacity(sql.len());
    let mut chars = sql.chars().peekable();
    let mut in_quote = false;
    while let Some(c) = chars.next() {
        if c == '\'' {
            in_quote = !in_quote;
            out.push(c);
        } else if !in_quote && c == '-' && chars.peek() == Some(&'-') {
            for n in chars.by_ref() {
                if n == '\n' {
                    out.push('\n');
                    break;
                }
            }
        } else if !in_quote && c == '/' && chars.peek() == Some(&'*') {
            chars.next();
            let mut prev = ' ';
            for n in chars.by_ref() {
                if prev == '*' && n == '/' {
                    break;
                }
                prev = n;
            }
            out.push(' ');
        } else {
            out.push(c);
        }
    }
    out
}

fn has_semicolon_outside_quotes(s: &str) -> bool {
    let mut in_single = false;
    let mut in_double = false;
    for c in s.chars() {
        match c {
            '\'' if !in_double => in_single = !in_single,
            '"' if !in_single => in_double = !in_double,
            ';' if !in_single && !in_double => return true,
            _ => {}
        }
    }
    false
}

/// A quoted identifier, safe to splice into SQL.
#[cfg(test)]
pub fn ident(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_reads() {
        assert_eq!(single_select("select 1;").unwrap(), "select 1");
        assert!(single_select("WITH x AS (SELECT 1) SELECT * FROM x").is_ok());
        assert!(single_select("select ';' as semi").is_ok());
        assert!(single_select("-- note\nselect 1").is_ok());
    }

    #[test]
    fn refuses_writes_and_stacking() {
        assert!(single_select("delete from users").is_err());
        assert!(single_select("select 1; drop table users").is_err());
        assert!(single_select("/* hi */ update t set a = 1").is_err());
        assert!(single_select("  ").is_err());
    }

    #[test]
    fn quotes_identifiers() {
        assert_eq!(ident("we\"ird"), "\"we\"\"ird\"");
    }
}
