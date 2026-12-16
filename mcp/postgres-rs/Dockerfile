FROM rust:1-slim AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo build --release --locked

FROM debian:bookworm-slim
COPY --from=build /src/target/release/teamkit-mcp-postgres /usr/local/bin/teamkit-mcp-postgres
USER nobody
ENTRYPOINT ["teamkit-mcp-postgres"]
