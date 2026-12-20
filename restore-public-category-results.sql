-- Restore public, aggregate vote counts per candidate.
-- No votes, payments, vouchers, nominees or individual payment records are modified.
BEGIN;
GRANT SELECT ON public.approved_vote_totals TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
