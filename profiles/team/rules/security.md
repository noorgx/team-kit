# Security rules

- Read secrets from the environment or the secret manager; never paste them into code, logs or chat.
- Example config files end in `.example` and hold placeholders only.
- Parameterize every SQL query. No string-built SQL with user input.
- New endpoints check the caller's access to the specific record, not just that they are signed in.
