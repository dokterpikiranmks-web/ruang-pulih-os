-- ==============================================================================
-- RUANG PULIH OS — MIGRATION 009
-- Security Cleanup (RLS Appointment Leak Fix) & Portal V3 Publishing Columns
-- Strictly additive / non-destructive: 100% preserves all existing patient data.
-- ==============================================================================

-- 1. Drop overly permissive anon SELECT policy on appointments (which exposed notes/PII via anon key)
DROP POLICY IF EXISTS "Public can view appointment slot times only" ON public.appointments;
DROP POLICY IF EXISTS "anon_no_access_appointments" ON public.appointments;

CREATE POLICY "anon_no_access_appointments"
  ON public.appointments
  FOR ALL
  TO anon
  USING (false)
  WITH CHECK (false);

-- 2. Safe public RPC returning ONLY slot timestamps & status (ZERO patient_id, ZERO notes, ZERO PII)
CREATE OR REPLACE FUNCTION public.get_public_booked_slots(
  p_start timestamptz,
  p_end timestamptz
)
RETURNS TABLE (
  slot_start timestamptz,
  slot_end timestamptz,
  status text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    a.slot_start,
    a.slot_end,
    a.status::text
  FROM public.appointments a
  WHERE a.slot_start >= p_start
    AND a.slot_start <= p_end
    AND a.status IN ('BOOKED', 'CONFIRMED');
$$;

REVOKE ALL ON FUNCTION public.get_public_booked_slots(timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_booked_slots(timestamptz, timestamptz) TO anon, authenticated;

-- 3. Prepare V3 dual-clinic encounters for Autopilot Patient Portal Publishing (additive only)
ALTER TABLE IF EXISTS public.ts_encounters
  ADD COLUMN IF NOT EXISTS published_to_portal_at timestamptz;

ALTER TABLE IF EXISTS public.hp_encounters
  ADD COLUMN IF NOT EXISTS published_to_portal_at timestamptz;
