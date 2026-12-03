-- Bind each access code and visitor session to the first browser that redeems it.
-- Run in Supabase SQL Editor or via `supabase db push`

ALTER TABLE public.access_codes
  ADD COLUMN IF NOT EXISTS bound_browser_hash text,
  ADD COLUMN IF NOT EXISTS bound_at timestamptz;

ALTER TABLE public.access_sessions
  ADD COLUMN IF NOT EXISTS browser_hash text;

CREATE INDEX IF NOT EXISTS idx_access_codes_bound_browser
  ON public.access_codes (bound_browser_hash)
  WHERE bound_browser_hash IS NOT NULL;
