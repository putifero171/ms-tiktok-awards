-- Automatic closure: 27 December 2026, 22:50 Lisbon time (22:50 UTC).
-- Run once before the deadline in the Supabase SQL Editor.
-- This closes voting on the database clock, even for outdated/open browser tabs.
BEGIN;

CREATE OR REPLACE FUNCTION public.enforce_awards_vote_deadline()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  received_at timestamptz := clock_timestamp();
BEGIN
  IF received_at >= timestamptz '2026-12-27 22:50:00+00' THEN
    RAISE EXCEPTION 'Votação encerrada. Já não são aceites novos votos ou vouchers.'
      USING ERRCODE = '23514';
  END IF;
  -- Always record the trusted receipt time, not a client-supplied timestamp.
  NEW.created_at := received_at;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS awards_vote_deadline ON public.vote_submissions;
CREATE TRIGGER awards_vote_deadline
BEFORE INSERT ON public.vote_submissions
FOR EACH ROW EXECUTE FUNCTION public.enforce_awards_vote_deadline();

DROP TRIGGER IF EXISTS awards_voucher_deadline ON public.awards_loyalty_redemptions;
CREATE TRIGGER awards_voucher_deadline
BEFORE INSERT ON public.awards_loyalty_redemptions
FOR EACH ROW EXECUTE FUNCTION public.enforce_awards_vote_deadline();

-- Allow late manual approval only for submissions received before closing.
CREATE OR REPLACE FUNCTION public.enforce_awards_approval_deadline()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'A data de recepção da submissão não pode ser alterada.'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved'
     AND (OLD.created_at IS NULL OR OLD.created_at >= timestamptz '2026-12-27 22:50:00+00') THEN
    RAISE EXCEPTION 'Submissão recebida após o encerramento da votação.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS awards_approval_deadline ON public.vote_submissions;
CREATE TRIGGER awards_approval_deadline
BEFORE UPDATE OF status, created_at ON public.vote_submissions
FOR EACH ROW EXECUTE FUNCTION public.enforce_awards_approval_deadline();

COMMIT;
