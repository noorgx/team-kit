---
paths: ["**/*.test.*", "**/*.spec.*", "**/tests/**"]
---
# Tests

- One behaviour per test, named after the behaviour ("refuses an expired token").
- Use the real database in integration tests (containers), not mocks of the ORM.
- A flaky test is a bug: fix the cause or delete the test, do not add retries.
