-- Growth-Mastery Authorization & Identity Mapping Schema
-- Better Auth core tables (user, account, session, verification) live in schema `better_auth`.
-- Growth-Mastery application authorization lives in `public.gm_user_access`.

CREATE SCHEMA IF NOT EXISTS better_auth;

CREATE TABLE IF NOT EXISTS public.gm_user_access (
  id BIGSERIAL PRIMARY KEY,
  auth_user_id TEXT NOT NULL UNIQUE,
  legacy_user_id TEXT,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'teacher', 'admin')),
  disabled BOOLEAN NOT NULL DEFAULT FALSE,
  pending_claim_legacy_id TEXT,
  pending_claim_role TEXT CHECK (pending_claim_role IN ('student', 'teacher', 'admin') OR pending_claim_role IS NULL),
  claim_verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS gm_user_access_legacy_user_id_uq
  ON public.gm_user_access (legacy_user_id)
  WHERE legacy_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS gm_user_access_role_idx
  ON public.gm_user_access (role);
