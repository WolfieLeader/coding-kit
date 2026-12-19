# Copy to `.env.tpl` (safe to commit — contains secret references, never raw values).
# Run commands with blind secret injection so agents and shell histories never see plaintext values:
#   op run --env-file=.env.tpl -- pnpm dev
#   2password run --env-file=.env.tpl -- pnpm test:integration

DATABASE_URL="op://dev-vault/app-postgres/connection-url"
VALKEY_URL="op://dev-vault/app-valkey/connection-url"
JWT_SIGNING_KEY="op://dev-vault/app-auth/jwt-signing-key"
OTEL_EXPORTER_OTLP_ENDPOINT="http://127.0.0.1:4318"
