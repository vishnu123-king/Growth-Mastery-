-- Growth Mastery: Smart Study Planner schema parity migration (PostgreSQL)
-- Runtime persistence currently mirrors these entities in db.json via server/planner/planner.repository.ts

CREATE TABLE IF NOT EXISTS study_tasks (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  title VARCHAR(160) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  course_id TEXT,
  course_name TEXT,
  competency_id TEXT,
  competency_name TEXT,
  scheduled_date DATE NOT NULL,
  start_time VARCHAR(5),
  end_time VARCHAR(5),
  estimated_duration INTEGER NOT NULL CHECK (estimated_duration > 0 AND estimated_duration <= 600),
  priority VARCHAR(10) NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High')),
  status VARCHAR(20) NOT NULL DEFAULT 'Not Started' CHECK (status IN ('Not Started', 'In Progress', 'Completed')),
  notes TEXT, -- Private to student; excluded from teacher queries
  source_type VARCHAR(24) NOT NULL DEFAULT 'personal' CHECK (source_type IN ('personal', 'teacher_recommended')),
  assigned_by_id TEXT,
  assigned_by_name TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_study_tasks_student_date ON study_tasks (student_id, scheduled_date);

CREATE TABLE IF NOT EXISTS study_goals (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  title VARCHAR(160) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  target_value NUMERIC NOT NULL CHECK (target_value > 0),
  current_value NUMERIC NOT NULL DEFAULT 0 CHECK (current_value >= 0),
  unit VARCHAR(40) NOT NULL DEFAULT 'sessions',
  start_date DATE NOT NULL,
  target_date DATE NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'overdue')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_study_goals_student ON study_goals (student_id, target_date);

CREATE TABLE IF NOT EXISTS study_sessions (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  task_id TEXT REFERENCES study_tasks(id) ON DELETE SET NULL,
  task_title TEXT,
  course_id TEXT,
  competency_id TEXT,
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ NOT NULL,
  session_date DATE NOT NULL,
  actual_duration INTEGER NOT NULL CHECK (actual_duration > 0 AND actual_duration <= 720),
  completion_status VARCHAR(16) NOT NULL DEFAULT 'completed' CHECK (completion_status IN ('completed', 'partial', 'stopped')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_study_sessions_student_date ON study_sessions (student_id, session_date);

CREATE TABLE IF NOT EXISTS study_reminders (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  reminder_key TEXT NOT NULL,
  type VARCHAR(32) NOT NULL,
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  due_date DATE NOT NULL,
  severity VARCHAR(16) NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'urgent')),
  reference_id TEXT,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  dismissed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, reminder_key)
);
