-- ==============================================================================
-- RUANG PULIH OS V3 — MIGRATION 008: DUAL-CLINIC ISOLATION (TOTOK SARAF VS HIPNOTERAPI)
-- Lokasi: Jl. Batua Raya 10B No. 9, Makassar (WITA / Asia/Makassar)
-- Praktisi: Ahmad Jawahir Zain, CHt
--
-- GUARDRAIL MUTLAK:
-- 1. Zero Data Loss & 100% Backward Compatible: tidak pernah DROP/ubah tabel lama.
-- 2. Isolasi penuh domain Totok Saraf (ts_*) vs Hipnoterapi Klinis (hp_*).
-- 3. Idempoten penuh (aman dijalankan berulang kali di Supabase SQL Editor).
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ==============================================================================
-- 1. ATOMIC MRN SEQUENCE GENERATOR (RM-TS-YYYY-NNNN & RM-HP-YYYY-NNNN)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS clinic_mrn_sequences (
    domain TEXT NOT NULL CHECK (domain IN ('totok_saraf', 'hipnoterapi')),
    year INT NOT NULL CHECK (year >= 2020 AND year <= 2100),
    last_number INT NOT NULL DEFAULT 0 CHECK (last_number >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    PRIMARY KEY (domain, year)
);

CREATE OR REPLACE FUNCTION generate_clinic_mrn(
    p_domain TEXT,
    p_year INT DEFAULT EXTRACT(YEAR FROM timezone('Asia/Makassar', now()))::INT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_prefix TEXT;
    v_next INT;
BEGIN
    IF p_domain = 'totok_saraf' THEN
        v_prefix := 'RM-TS';
    ELSIF p_domain = 'hipnoterapi' THEN
        v_prefix := 'RM-HP';
    ELSE
        RAISE EXCEPTION 'Invalid clinic domain for MRN generation: %', p_domain;
    END IF;

    INSERT INTO clinic_mrn_sequences (domain, year, last_number, updated_at)
    VALUES (p_domain, p_year, 1, timezone('utc'::text, now()))
    ON CONFLICT (domain, year)
    DO UPDATE SET
        last_number = clinic_mrn_sequences.last_number + 1,
        updated_at = timezone('utc'::text, now())
    RETURNING last_number INTO v_next;

    RETURN v_prefix || '-' || p_year::TEXT || '-' || LPAD(v_next::TEXT, 4, '0');
END;
$$;

-- Shared updated_at trigger helper
CREATE OR REPLACE FUNCTION set_dual_clinic_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = timezone('utc'::text, now());
    RETURN NEW;
END;
$$;

-- ==============================================================================
-- 2. DOMAIN 1 — KLINIK TOTOK SARAF & METABOLIK (ts_*)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS ts_patients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mrn TEXT NOT NULL UNIQUE,
    legacy_patient_id UUID REFERENCES patients(id) ON DELETE SET NULL,
    full_name TEXT NOT NULL,
    wa_number TEXT NOT NULL,
    age INT CHECK (age IS NULL OR (age >= 1 AND age <= 120)),
    gender TEXT CHECK (gender IS NULL OR gender IN ('L', 'P', 'LAINNYA', 'Laki-laki', 'Perempuan')),
    occupation_posture TEXT,
    allergies_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    medical_history_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    active_medications_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ts_patients_wa_unique
    ON ts_patients(wa_number);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ts_patients_legacy_unique
    ON ts_patients(legacy_patient_id)
    WHERE legacy_patient_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ts_patients_full_name
    ON ts_patients(full_name);

DROP TRIGGER IF EXISTS trg_ts_patients_updated_at ON ts_patients;
CREATE TRIGGER trg_ts_patients_updated_at
    BEFORE UPDATE ON ts_patients
    FOR EACH ROW
    EXECUTE FUNCTION set_dual_clinic_updated_at();

CREATE TABLE IF NOT EXISTS ts_encounters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ts_patient_id UUID NOT NULL REFERENCES ts_patients(id) ON DELETE CASCADE,
    appointment_id UUID REFERENCES appointments(id) ON DELETE SET NULL,
    visit_number INT NOT NULL DEFAULT 1 CHECK (visit_number >= 1),
    encounter_date TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SIGNED_LOCKED')),
    subjective_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    objective_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    safety_screening_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    lifestyle_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    ai_reasoning_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    ai_protocol_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    practitioner_execution_notes TEXT,
    post_session_vas INT CHECK (post_session_vas IS NULL OR (post_session_vas >= 0 AND post_session_vas <= 10)),
    signed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_ts_encounters_patient_date
    ON ts_encounters(ts_patient_id, encounter_date DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ts_encounters_appointment_unique
    ON ts_encounters(appointment_id)
    WHERE appointment_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_ts_encounters_updated_at ON ts_encounters;
CREATE TRIGGER trg_ts_encounters_updated_at
    BEFORE UPDATE ON ts_encounters
    FOR EACH ROW
    EXECUTE FUNCTION set_dual_clinic_updated_at();

-- ==============================================================================
-- 3. DOMAIN 2 — KLINIK HIPNOTERAPI KLINIS (hp_*) — ISOLASI PRIVASI TINGGI
-- ==============================================================================

CREATE TABLE IF NOT EXISTS hp_patients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mrn TEXT NOT NULL UNIQUE,
    legacy_patient_id UUID REFERENCES patients(id) ON DELETE SET NULL,
    full_name TEXT NOT NULL,
    wa_number TEXT NOT NULL,
    age INT CHECK (age IS NULL OR (age >= 1 AND age <= 120)),
    gender TEXT CHECK (gender IS NULL OR gender IN ('L', 'P', 'LAINNYA', 'Laki-laki', 'Perempuan')),
    life_role_occupation TEXT,
    vakog_dominant TEXT CHECK (vakog_dominant IS NULL OR vakog_dominant IN ('VISUAL', 'AUDITORI', 'KINESTETIK', 'CAMPURAN')),
    safe_place_description TEXT,
    value_preference TEXT CHECK (value_preference IS NULL OR value_preference IN ('ISLAMI_DOA', 'NETRAL_UNIVERSAL')),
    psychiatric_meds_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_hp_patients_wa_unique
    ON hp_patients(wa_number);
CREATE UNIQUE INDEX IF NOT EXISTS idx_hp_patients_legacy_unique
    ON hp_patients(legacy_patient_id)
    WHERE legacy_patient_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_hp_patients_full_name
    ON hp_patients(full_name);

DROP TRIGGER IF EXISTS trg_hp_patients_updated_at ON hp_patients;
CREATE TRIGGER trg_hp_patients_updated_at
    BEFORE UPDATE ON hp_patients
    FOR EACH ROW
    EXECUTE FUNCTION set_dual_clinic_updated_at();

CREATE TABLE IF NOT EXISTS hp_encounters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    hp_patient_id UUID NOT NULL REFERENCES hp_patients(id) ON DELETE CASCADE,
    appointment_id UUID REFERENCES appointments(id) ON DELETE SET NULL,
    visit_number INT NOT NULL DEFAULT 1 CHECK (visit_number >= 1),
    encounter_date TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SIGNED_LOCKED')),
    client_intake_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    mind_profile_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    safety_screening_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    ai_formulation_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    ai_script_protocol_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    session_response_notes TEXT,
    suds_post INT CHECK (suds_post IS NULL OR (suds_post >= 0 AND suds_post <= 10)),
    anchor_cue_established TEXT,
    signed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_hp_encounters_patient_date
    ON hp_encounters(hp_patient_id, encounter_date DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_hp_encounters_appointment_unique
    ON hp_encounters(appointment_id)
    WHERE appointment_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_hp_encounters_updated_at ON hp_encounters;
CREATE TRIGGER trg_hp_encounters_updated_at
    BEFORE UPDATE ON hp_encounters
    FOR EACH ROW
    EXECUTE FUNCTION set_dual_clinic_updated_at();

-- ==============================================================================
-- 4. PENANDA DOMAIN DI APPOINTMENTS & AUDIT RUJUKAN LINTAS KLINIK
-- ==============================================================================

ALTER TABLE appointments ADD COLUMN IF NOT EXISTS clinic_domain TEXT;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS domain_patient_id UUID;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'appointments_clinic_domain_check'
    ) THEN
        ALTER TABLE appointments
            ADD CONSTRAINT appointments_clinic_domain_check
            CHECK (clinic_domain IS NULL OR clinic_domain IN ('totok_saraf', 'hipnoterapi'));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_appointments_clinic_domain
    ON appointments(clinic_domain);
CREATE INDEX IF NOT EXISTS idx_appointments_domain_patient_id
    ON appointments(domain_patient_id);

-- Auto-fill clinic_domain on existing appointments safely
UPDATE appointments
SET clinic_domain = CASE
    WHEN COALESCE(notes, '') ~* 'hipnoterapi|hipno|konseling'
      OR COALESCE(package_type, '') ~* 'hipnoterapi|hipno'
      OR to_char(slot_start AT TIME ZONE 'Asia/Makassar', 'HH24:MI') IN ('12:30', '20:30')
    THEN 'hipnoterapi'
    ELSE 'totok_saraf'
END
WHERE clinic_domain IS NULL;

-- Auto-fill clinic_domain on future inserts if caller omits it (100% backward compatible)
CREATE OR REPLACE FUNCTION set_appointment_clinic_domain_default()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.clinic_domain IS NULL THEN
        IF COALESCE(NEW.notes, '') ~* 'hipnoterapi|hipno|konseling'
           OR COALESCE(NEW.package_type, '') ~* 'hipnoterapi|hipno'
           OR (NEW.slot_start IS NOT NULL AND to_char(NEW.slot_start AT TIME ZONE 'Asia/Makassar', 'HH24:MI') IN ('12:30', '20:30'))
        THEN
            NEW.clinic_domain := 'hipnoterapi';
        ELSE
            NEW.clinic_domain := 'totok_saraf';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_appointments_default_clinic_domain ON appointments;
CREATE TRIGGER trg_appointments_default_clinic_domain
    BEFORE INSERT ON appointments
    FOR EACH ROW
    EXECUTE FUNCTION set_appointment_clinic_domain_default();

-- Audit log for cross-clinic referrals (STRICTLY metadata only — NEVER copies clinical notes/trauma)
CREATE TABLE IF NOT EXISTS clinic_cross_referrals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    from_domain TEXT NOT NULL CHECK (from_domain IN ('totok_saraf', 'hipnoterapi')),
    from_patient_id UUID NOT NULL,
    to_domain TEXT NOT NULL CHECK (to_domain IN ('totok_saraf', 'hipnoterapi')),
    to_patient_id UUID NOT NULL,
    referral_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CHECK (from_domain <> to_domain)
);

CREATE INDEX IF NOT EXISTS idx_cross_referrals_from
    ON clinic_cross_referrals(from_domain, from_patient_id);
CREATE INDEX IF NOT EXISTS idx_cross_referrals_to
    ON clinic_cross_referrals(to_domain, to_patient_id);

-- ==============================================================================
-- 5. ROW LEVEL SECURITY (RLS) & PRIVILEGES — STRICT ADMIN/SERVICE ONLY
-- ==============================================================================

ALTER TABLE clinic_mrn_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE ts_patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE ts_encounters ENABLE ROW LEVEL SECURITY;
ALTER TABLE hp_patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE hp_encounters ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinic_cross_referrals ENABLE ROW LEVEL SECURITY;

-- Service role full access
DROP POLICY IF EXISTS "Service role full access: clinic_mrn_sequences" ON clinic_mrn_sequences;
CREATE POLICY "Service role full access: clinic_mrn_sequences"
    ON clinic_mrn_sequences FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access: ts_patients" ON ts_patients;
CREATE POLICY "Service role full access: ts_patients"
    ON ts_patients FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access: ts_encounters" ON ts_encounters;
CREATE POLICY "Service role full access: ts_encounters"
    ON ts_encounters FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access: hp_patients" ON hp_patients;
CREATE POLICY "Service role full access: hp_patients"
    ON hp_patients FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access: hp_encounters" ON hp_encounters;
CREATE POLICY "Service role full access: hp_encounters"
    ON hp_encounters FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access: clinic_cross_referrals" ON clinic_cross_referrals;
CREATE POLICY "Service role full access: clinic_cross_referrals"
    ON clinic_cross_referrals FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Authenticated admin full access (NO anon access on V3 medical records)
DROP POLICY IF EXISTS "Admin full access: clinic_mrn_sequences" ON clinic_mrn_sequences;
CREATE POLICY "Admin full access: clinic_mrn_sequences"
    ON clinic_mrn_sequences FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Admin full access: ts_patients" ON ts_patients;
CREATE POLICY "Admin full access: ts_patients"
    ON ts_patients FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Admin full access: ts_encounters" ON ts_encounters;
CREATE POLICY "Admin full access: ts_encounters"
    ON ts_encounters FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Admin full access: hp_patients" ON hp_patients;
CREATE POLICY "Admin full access: hp_patients"
    ON hp_patients FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Admin full access: hp_encounters" ON hp_encounters;
CREATE POLICY "Admin full access: hp_encounters"
    ON hp_encounters FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Admin full access: clinic_cross_referrals" ON clinic_cross_referrals;
CREATE POLICY "Admin full access: clinic_cross_referrals"
    ON clinic_cross_referrals FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Explicit Grants (no anon grants on V3 clinical tables)
GRANT ALL ON TABLE
    clinic_mrn_sequences,
    ts_patients,
    ts_encounters,
    hp_patients,
    hp_encounters,
    clinic_cross_referrals
TO service_role, authenticated, postgres;

REVOKE ALL ON TABLE
    clinic_mrn_sequences,
    ts_patients,
    ts_encounters,
    hp_patients,
    hp_encounters,
    clinic_cross_referrals
FROM anon;

GRANT EXECUTE ON FUNCTION generate_clinic_mrn(TEXT, INT) TO service_role, authenticated, postgres;

NOTIFY pgrst, 'reload schema';
