-- Mass access code generation support (batch grouping, browser binding, and lookup indexes)
-- Run in Supabase SQL Editor or via `supabase db push`

ALTER TABLE public.access_codes
  ADD COLUMN IF NOT EXISTS used_at timestamptz,
  ADD COLUMN IF NOT EXISTS bound_browser_hash text,
  ADD COLUMN IF NOT EXISTS bound_at timestamptz,
  ADD COLUMN IF NOT EXISTS batch_id uuid;

ALTER TABLE public.access_sessions
  ADD COLUMN IF NOT EXISTS browser_hash text;

CREATE INDEX IF NOT EXISTS idx_access_codes_unused
  ON public.access_codes (code_hash)
  WHERE used_at IS NULL AND is_active = true AND revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_access_codes_bound_browser
  ON public.access_codes (bound_browser_hash)
  WHERE bound_browser_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_access_codes_batch_id
  ON public.access_codes (batch_id, created_at DESC)
  WHERE batch_id IS NOT NULL;
