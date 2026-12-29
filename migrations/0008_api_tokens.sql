-- Token API cá nhân cho MCP (/mcp) và REST (/api/v1) (29/12/2026).
-- Chỉ lưu SHA-256 của token; token gốc chỉ hiện một lần lúc tạo.
CREATE TABLE api_tokens (
  id TEXT PRIMARY KEY,
  user_email TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);
CREATE INDEX idx_api_tokens_user ON api_tokens(user_email, created_at);
