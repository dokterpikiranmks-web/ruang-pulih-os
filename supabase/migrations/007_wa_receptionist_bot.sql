-- ==============================================================================
-- RUANG PULIH OS — MIGRATION 007: AI WHATSAPP RECEPTIONIST (FONNTE + GEMINI)
-- Mode Aman Nomor Campuran (Strict Trigger Gate & Real-time WITA Booking)
-- Lokasi: Jl. Batua Raya 10B No. 9, Makassar (WITA / Asia/Makassar)
-- ==============================================================================

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ==============================================================================
-- 2. TABLE DEFINITIONS
-- ==============================================================================

-- 1. WA BOT SETTINGS (Singleton global config)
CREATE TABLE IF NOT EXISTS wa_bot_settings (
    id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    mode VARCHAR(30) NOT NULL DEFAULT 'MIXED_SAFE' CHECK (mode IN ('MIXED_SAFE', 'DEDICATED_CLINIC')),
    trigger_keywords TEXT[] NOT NULL DEFAULT ARRAY[
        'totok', 'saraf', 'syaraf', 'ruang pulih', 'terapi', 'tarif', 'biaya',
        'harga', 'jadwal', 'alamat', 'batua', 'kebas', 'kesemutan', 'pinggang',
        'kejepit', 'tensi', 'gula', 'lambung', 'gerd', 'daftar', 'booking',
        'klinik', 'praktik', 'praktek', 'hipnoterapi', '[sumber: website', 'ref:'
    ],
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Insert initial singleton settings (Disabled by default upon migration for safe deployment)
INSERT INTO wa_bot_settings (id, is_enabled, mode, trigger_keywords)
VALUES (
    1,
    FALSE,
    'MIXED_SAFE',
    ARRAY[
        'totok', 'saraf', 'syaraf', 'ruang pulih', 'terapi', 'tarif', 'biaya',
        'harga', 'jadwal', 'alamat', 'batua', 'kebas', 'kesemutan', 'pinggang',
        'kejepit', 'tensi', 'gula', 'lambung', 'gerd', 'daftar', 'booking',
        'klinik', 'praktik', 'praktek', 'hipnoterapi', '[sumber: website', 'ref:'
    ]
)
ON CONFLICT (id) DO NOTHING;


-- 2. WA BOT IGNORED NUMBERS (Personal / Family Blacklist)
CREATE TABLE IF NOT EXISTS wa_bot_ignored_numbers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone VARCHAR(30) NOT NULL UNIQUE,
    label VARCHAR(100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_wa_bot_ignored_phone ON wa_bot_ignored_numbers(phone);


-- 3. WA BOT SESSIONS (Per-phone conversation status & draft tracking)
CREATE TABLE IF NOT EXISTS wa_bot_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone VARCHAR(30) NOT NULL UNIQUE,
    sender_name VARCHAR(100),
    status VARCHAR(30) NOT NULL DEFAULT 'BOT_ACTIVE' CHECK (status IN ('BOT_ACTIVE', 'HUMAN_HANDOVER', 'PAUSED')),
    paused_until TIMESTAMPTZ,
    source_attribution TEXT DEFAULT 'wa_ctwa_or_direct',
    draft_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_interaction_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_wa_bot_sessions_phone ON wa_bot_sessions(phone);
CREATE INDEX IF NOT EXISTS idx_wa_bot_sessions_status ON wa_bot_sessions(status);
CREATE INDEX IF NOT EXISTS idx_wa_bot_sessions_last_interaction ON wa_bot_sessions(last_interaction_at DESC);


-- 4. WA BOT MESSAGES (Recent conversation history for Gemini context & Admin monitoring)
CREATE TABLE IF NOT EXISTS wa_bot_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_phone VARCHAR(30) NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_wa_bot_messages_phone_time ON wa_bot_messages(session_phone, created_at DESC);


-- ==============================================================================
-- 3. ROW LEVEL SECURITY (RLS) POLICIES
-- ==============================================================================

ALTER TABLE wa_bot_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_bot_ignored_numbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_bot_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_bot_messages ENABLE ROW LEVEL SECURITY;

-- 1. wa_bot_settings
DROP POLICY IF EXISTS "Service role full access on wa_bot_settings" ON wa_bot_settings;
CREATE POLICY "Service role full access on wa_bot_settings"
ON wa_bot_settings
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated admin read wa_bot_settings" ON wa_bot_settings;
CREATE POLICY "Authenticated admin read wa_bot_settings"
ON wa_bot_settings
FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Authenticated admin update wa_bot_settings" ON wa_bot_settings;
CREATE POLICY "Authenticated admin update wa_bot_settings"
ON wa_bot_settings
FOR UPDATE
TO authenticated
USING (true)
WITH CHECK (true);

-- 2. wa_bot_ignored_numbers
DROP POLICY IF EXISTS "Service role full access on wa_bot_ignored_numbers" ON wa_bot_ignored_numbers;
CREATE POLICY "Service role full access on wa_bot_ignored_numbers"
ON wa_bot_ignored_numbers
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated admin manage wa_bot_ignored_numbers" ON wa_bot_ignored_numbers;
CREATE POLICY "Authenticated admin manage wa_bot_ignored_numbers"
ON wa_bot_ignored_numbers
FOR ALL
TO authenticated
USING (true)
WITH CHECK (true);

-- 3. wa_bot_sessions
DROP POLICY IF EXISTS "Service role full access on wa_bot_sessions" ON wa_bot_sessions;
CREATE POLICY "Service role full access on wa_bot_sessions"
ON wa_bot_sessions
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated admin manage wa_bot_sessions" ON wa_bot_sessions;
CREATE POLICY "Authenticated admin manage wa_bot_sessions"
ON wa_bot_sessions
FOR ALL
TO authenticated
USING (true)
WITH CHECK (true);

-- 4. wa_bot_messages
DROP POLICY IF EXISTS "Service role full access on wa_bot_messages" ON wa_bot_messages;
CREATE POLICY "Service role full access on wa_bot_messages"
ON wa_bot_messages
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated admin manage wa_bot_messages" ON wa_bot_messages;
CREATE POLICY "Authenticated admin manage wa_bot_messages"
ON wa_bot_messages
FOR ALL
TO authenticated
USING (true)
WITH CHECK (true);
