-- Người dùng đã đăng nhập qua Cloudflare Access (16/12/2026)
CREATE TABLE IF NOT EXISTS users (
  email TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0
);
-- Richard luôn có trong danh sách chọn (người duyệt mặc định), kể cả khi chưa đăng nhập
INSERT OR IGNORE INTO users (email, name, first_seen, last_seen, hits) VALUES ('khanhpv@holatech.tech', 'Phạm Văn Khánh', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 0);
