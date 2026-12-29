-- Bản sao đầy đủ của dự án trước khi xoá vĩnh viễn (27/12/2026).
CREATE TABLE deleted_projects (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  name TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  deleted_by TEXT NOT NULL,
  deleted_at TEXT NOT NULL
);
CREATE INDEX idx_deleted_projects_project ON deleted_projects(project_id, deleted_at);
