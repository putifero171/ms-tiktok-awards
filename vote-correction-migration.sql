-- Install once in the Supabase SQL Editor for the awards project.
-- Moves an approved submission as a whole; never creates votes or changes payments.
BEGIN;

CREATE TABLE IF NOT EXISTS public.vote_correction_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  corrected_at timestamptz NOT NULL DEFAULT now(),
  corrected_by uuid NOT NULL,
  submission_id uuid NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  old_nominee_id uuid NOT NULL,
  old_category_id uuid NOT NULL,
  old_nominee_name text NOT NULL,
  old_category_title text NOT NULL,
  new_nominee_id uuid NOT NULL,
  new_category_id uuid NOT NULL,
  new_nominee_name text NOT NULL,
  new_category_title text NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500)
);

ALTER TABLE public.vote_correction_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.vote_correction_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.vote_correction_audit TO authenticated;
DROP POLICY IF EXISTS vote_correction_admin_read ON public.vote_correction_audit;
CREATE POLICY vote_correction_admin_read ON public.vote_correction_audit
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role IN ('super_admin', 'admin'))
  );

CREATE OR REPLACE FUNCTION public.admin_transfer_approved_votes(
  p_submission_id uuid,
  p_expected_nominee_id uuid,
  p_expected_category_id uuid,
  p_expected_quantity integer,
  p_new_nominee_id uuid,
  p_new_category_id uuid,
  p_reason text
) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  actor uuid := auth.uid();
  original public.vote_submissions%ROWTYPE;
  old_name text;
  old_title text;
  new_name text;
  new_title text;
  correction_id bigint;
BEGIN
  IF actor IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = actor AND p.role IN ('super_admin', 'admin')
  ) THEN
    RAISE EXCEPTION 'Sem permissões para corrigir votos.' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Indica o motivo da correcção (1 a 500 caracteres).';
  END IF;

  SELECT v.* INTO original FROM public.vote_submissions v
  WHERE v.id = p_submission_id FOR UPDATE;
  IF NOT FOUND OR original.status IS DISTINCT FROM 'approved'
    OR original.quantity IS NULL OR original.quantity <= 0 THEN
    RAISE EXCEPTION 'A submissão não existe ou não está aprovada.';
  END IF;
  IF original.nominee_id IS DISTINCT FROM p_expected_nominee_id
    OR original.category_id IS DISTINCT FROM p_expected_category_id
    OR original.quantity IS DISTINCT FROM p_expected_quantity THEN
    RAISE EXCEPTION 'A submissão foi alterada. Actualiza a lista e confirma os dados novamente.';
  END IF;
  IF original.nominee_id IS NOT DISTINCT FROM p_new_nominee_id THEN
    RAISE EXCEPTION 'Escolhe um nomeado diferente.';
  END IF;

  SELECT n.name, c.title INTO old_name, old_title
    FROM public.nominees n JOIN public.categories c ON c.id = original.category_id
    WHERE n.id = original.nominee_id AND n.category_id = original.category_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'O nomeado ou a categoria original é inválido.'; END IF;

  SELECT n.name, c.title INTO new_name, new_title
    FROM public.nominees n JOIN public.categories c ON c.id = n.category_id
    WHERE n.id = p_new_nominee_id AND n.category_id = p_new_category_id
      AND n.is_active IS TRUE AND c.is_active IS TRUE
    FOR SHARE OF n, c;
  IF NOT FOUND THEN RAISE EXCEPTION 'O nomeado de destino não está activo nesta categoria.'; END IF;

  UPDATE public.vote_submissions
    SET nominee_id = p_new_nominee_id, category_id = p_new_category_id
    WHERE id = original.id;

  INSERT INTO public.vote_correction_audit (
    corrected_by, submission_id, quantity,
    old_nominee_id, old_category_id, old_nominee_name, old_category_title,
    new_nominee_id, new_category_id, new_nominee_name, new_category_title, reason
  ) VALUES (
    actor, original.id, original.quantity,
    original.nominee_id, original.category_id, old_name, old_title,
    p_new_nominee_id, p_new_category_id, new_name, new_title, btrim(p_reason)
  ) RETURNING id INTO correction_id;
  RETURN correction_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_transfer_approved_votes(uuid,uuid,uuid,integer,uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_transfer_approved_votes(uuid,uuid,uuid,integer,uuid,uuid,text) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
