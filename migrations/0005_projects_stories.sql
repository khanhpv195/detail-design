-- Dự án và user story (27/12/2026). Giữ designs.project để tương thích với API cũ.
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  owner TEXT NOT NULL DEFAULT '',
  default_reviewer TEXT NOT NULL DEFAULT 'Phạm Văn Khánh',
  lark_webhook_url TEXT NOT NULL DEFAULT '',
  jira_url TEXT NOT NULL DEFAULT '',
  goals TEXT NOT NULL DEFAULT '',
  scope_in TEXT NOT NULL DEFAULT '',
  scope_out TEXT NOT NULL DEFAULT '',
  group_id TEXT, -- dành cho nhóm dự án dùng chung webhook sau này
  sort_order INTEGER NOT NULL DEFAULT 0,
  story_counter INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_projects_name_nocase ON projects(lower(name));
CREATE INDEX idx_projects_group ON projects(group_id);

CREATE TABLE project_aliases (
  name TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id)
);

CREATE TABLE user_stories (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  as_role TEXT NOT NULL DEFAULT '',
  want TEXT NOT NULL DEFAULT '',
  benefit TEXT NOT NULL DEFAULT '',
  acceptance_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','review','approved')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('high','medium','low')),
  author TEXT NOT NULL DEFAULT '',
  author_email TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(project_id, number)
);
CREATE INDEX idx_user_stories_project ON user_stories(project_id, status, priority);

CREATE TABLE story_design_links (
  story_id TEXT NOT NULL REFERENCES user_stories(id) ON DELETE CASCADE,
  design_id TEXT NOT NULL REFERENCES designs(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  PRIMARY KEY(story_id, design_id)
);
CREATE INDEX idx_story_design_links_design ON story_design_links(design_id);

CREATE TABLE story_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  story_id TEXT NOT NULL REFERENCES user_stories(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_story_comments_story ON story_comments(story_id, id);

ALTER TABLE designs ADD COLUMN project_id TEXT REFERENCES projects(id);
CREATE INDEX idx_designs_project_id ON designs(project_id);

INSERT INTO projects (id,name,owner,default_reviewer,sort_order,created_by,created_at,updated_at) VALUES
('ahad-mobile','Ahad mobile','Phạm Văn Khánh','Phạm Văn Khánh',1,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('ai-first-engineering-playbook-ai-playbook','AI-first Engineering Playbook (AI-Playbook)','Phạm Văn Khánh','Phạm Văn Khánh',2,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('aiu','AIU','Phạm Văn Khánh','Phạm Văn Khánh',3,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('azurova','Azurova','Phạm Văn Khánh','Phạm Văn Khánh',4,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('grassco','Grassco','Phạm Văn Khánh','Phạm Văn Khánh',5,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('halal-wallet','Halal Wallet','Phạm Văn Khánh','Phạm Văn Khánh',6,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('hct-concierge','HCT Concierge','Phạm Văn Khánh','Phạm Văn Khánh',7,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('juuse','Juuse','Phạm Văn Khánh','Phạm Văn Khánh',8,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('landing-page-hola-remake','landing page Hola remake','Phạm Văn Khánh','Phạm Văn Khánh',9,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('lebebe','LeBebe','Phạm Văn Khánh','Phạm Văn Khánh',10,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('musu','Musu','Phạm Văn Khánh','Phạm Văn Khánh',11,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('neuron-staffing','Neuron (staffing)','Phạm Văn Khánh','Phạm Văn Khánh',12,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('omet','Omet','Phạm Văn Khánh','Phạm Văn Khánh',13,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('parsca','Parsca','Phạm Văn Khánh','Phạm Văn Khánh',14,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('morpheus-ws1','Morpheus - WS1','Phạm Văn Khánh','Phạm Văn Khánh',15,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('open-merch-ws2','Open Merch - WS2','Phạm Văn Khánh','Phạm Văn Khánh',16,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('nexst-io-bridge','Nexst.io Bridge','Phạm Văn Khánh','Phạm Văn Khánh',17,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('singular','Singular Vaults & Options Trading Development','Phạm Văn Khánh','Phạm Văn Khánh',18,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('stockhunt','Stockhunt','Phạm Văn Khánh','Phạm Văn Khánh',19,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('gc-phenikka','GC - Phenikka','Phạm Văn Khánh','Phạm Văn Khánh',20,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('levu','Levu','Phạm Văn Khánh','Phạm Văn Khánh',21,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('sample-project','Sample Project','Phạm Văn Khánh','Phạm Văn Khánh',22,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
('sample-project-2','Sample Project 2','Phạm Văn Khánh','Phạm Văn Khánh',23,'migration',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));

-- Giữ lại mọi tên dự án cũ nếu có design đang tham chiếu.
INSERT INTO projects (id,name,owner,default_reviewer,sort_order,created_by,created_at,updated_at)
SELECT 'legacy-' || lower(hex(randomblob(6))), d.project, 'Phạm Văn Khánh', 'Phạm Văn Khánh', 1000, 'migration', strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM (SELECT DISTINCT project FROM designs WHERE COALESCE(project,'') <> '') d
WHERE NOT EXISTS (SELECT 1 FROM projects p WHERE p.name=d.project);

UPDATE designs SET project_id=(SELECT p.id FROM projects p WHERE p.name=designs.project);

CREATE TRIGGER designs_project_after_insert AFTER INSERT ON designs
BEGIN
  UPDATE designs SET project_id=(SELECT id FROM projects WHERE name=NEW.project) WHERE id=NEW.id;
END;

CREATE TRIGGER designs_project_after_update AFTER UPDATE OF project ON designs
WHEN NEW.project IS NOT OLD.project OR NEW.project_id IS NULL
BEGIN
  UPDATE designs SET project_id=(SELECT id FROM projects WHERE name=NEW.project) WHERE id=NEW.id;
  DELETE FROM story_design_links WHERE design_id=NEW.id AND story_id IN (
    SELECT s.id FROM user_stories s WHERE s.project_id IS NOT (SELECT id FROM projects WHERE name=NEW.project)
  );
END;

CREATE TRIGGER story_design_links_same_project BEFORE INSERT ON story_design_links
WHEN NOT EXISTS (
  SELECT 1 FROM user_stories s JOIN designs d ON d.id=NEW.design_id
  WHERE s.id=NEW.story_id AND s.project_id=d.project_id
)
BEGIN
  SELECT RAISE(ABORT, 'story and design must belong to the same project');
END;

CREATE TRIGGER designs_delete_story_links BEFORE DELETE ON designs
BEGIN
  DELETE FROM story_design_links WHERE design_id=OLD.id;
END;

CREATE TRIGGER user_stories_delete_children BEFORE DELETE ON user_stories
BEGIN
  DELETE FROM story_design_links WHERE story_id=OLD.id;
  DELETE FROM story_comments WHERE story_id=OLD.id;
END;
