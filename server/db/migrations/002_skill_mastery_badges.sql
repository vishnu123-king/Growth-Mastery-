-- Growth-Mastery Skill Mastery Engine & Achievement Badges Schema (PostgreSQL reference)
-- Extends existing public schema alongside public.gm_user_access.

CREATE TABLE IF NOT EXISTS public.gm_student_badges (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  badge_id TEXT NOT NULL,
  criteria_version TEXT NOT NULL DEFAULT '1.0.0',
  evidence_summary TEXT NOT NULL,
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  earned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, badge_id)
);

CREATE INDEX IF NOT EXISTS gm_student_badges_student_idx
  ON public.gm_student_badges (student_id);

CREATE TABLE IF NOT EXISTS public.gm_student_mastery_snapshots (
  student_id TEXT PRIMARY KEY,
  overall_mastery INTEGER,
  overall_classification TEXT NOT NULL,
  assessed_competencies INTEGER NOT NULL DEFAULT 0,
  mastered_count INTEGER NOT NULL DEFAULT 0,
  developing_count INTEGER NOT NULL DEFAULT 0,
  needs_support_count INTEGER NOT NULL DEFAULT 0,
  completed_assessments_count INTEGER NOT NULL DEFAULT 0,
  earned_badges_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
