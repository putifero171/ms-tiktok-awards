-- Install after publishing the secret-results public frontend.
-- Existing votes, payments, vouchers and nominees are untouched.
BEGIN;

CREATE OR REPLACE FUNCTION public.admin_get_private_vote_totals()
RETURNS TABLE(nominee_id uuid, vote_count bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
STABLE
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role IN ('super_admin', 'admin')
  ) THEN
    RAISE EXCEPTION 'Sem permissões para consultar resultados.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT v.nominee_id, v.vote_count::bigint
    FROM public.approved_vote_totals v;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_get_private_vote_totals() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_private_vote_totals() TO authenticated;
-- Public and ordinary logged-in members must not query the leaderboard view.
REVOKE SELECT ON public.approved_vote_totals FROM PUBLIC, anon, authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
