-- MoodBooster Ground — database schema (SQLite)

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','general_manager','finance','marketing')),
  created_at TEXT DEFAULT (datetime('now'))
);

-- KPI definitions: the framework from KPI_Breakdown_MBG_Cafe.xlsx (per role, weight, target)
CREATE TABLE IF NOT EXISTS kpi_definitions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL CHECK (role IN ('general_manager','finance','marketing')),
  kpi_name TEXT NOT NULL,
  weight REAL,
  target TEXT,
  category TEXT NOT NULL CHECK (category IN ('core','monthly')),
  sort_order INTEGER DEFAULT 0
);

-- Actual monthly values, filled manually through the web form
CREATE TABLE IF NOT EXISTS kpi_monthly_values (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kpi_definition_id INTEGER NOT NULL REFERENCES kpi_definitions(id),
  period TEXT NOT NULL,          -- format: 'YYYY-MM'
  value TEXT NOT NULL,           -- stored as text so it can hold numbers, %, or currency
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT DEFAULT (datetime('now')),
  UNIQUE(kpi_definition_id, period)
);

-- Weekly reports (Draft -> Submitted -> Reviewed -> Approved / Revision Requested)
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_code TEXT NOT NULL UNIQUE,
  department TEXT NOT NULL CHECK (department IN ('general_manager','finance','marketing')),
  title TEXT NOT NULL,
  period TEXT NOT NULL,
  pic_id INTEGER REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','reviewed','approved','revision_requested')),
  summary TEXT,
  attachment_path TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS report_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id INTEGER NOT NULL REFERENCES reports(id),
  action TEXT NOT NULL,
  actor_id INTEGER REFERENCES users(id),
  note TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

-- Master Project Tracker tasks
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL UNIQUE,
  department TEXT NOT NULL CHECK (department IN ('general_manager','finance','marketing')),
  name TEXT NOT NULL,
  description TEXT,
  pic_id INTEGER REFERENCES users(id),
  start_date TEXT,
  deadline TEXT,
  priority TEXT CHECK (priority IN ('Low','Medium','High')),
  status TEXT DEFAULT 'Draft',
  progress INTEGER DEFAULT 0,
  approval_status TEXT DEFAULT 'Draft',
  attachment_path TEXT,
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id),  -- NULL = broadcast to all (e.g. Owner)
  type TEXT NOT NULL,                    -- deadline | overdue | budget | report_submitted | approval | revision
  message TEXT NOT NULL,
  is_read INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
