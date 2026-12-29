-- Tài liệu dự án (PRD, FDD, câu hỏi mở, tài liệu khác) và lịch sử phiên bản (27/12/2026).
CREATE TABLE project_documents (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'other' CHECK(kind IN ('prd','fdd','questions','other')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(project_id, slug)
);
CREATE INDEX idx_project_documents_project ON project_documents(project_id, kind, sort_order, title);

CREATE TABLE document_versions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES project_documents(id) ON DELETE CASCADE,
  version_label TEXT NOT NULL,
  body_md TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(document_id, version_label)
);
CREATE INDEX idx_document_versions_doc ON document_versions(document_id, created_at DESC, id DESC);
