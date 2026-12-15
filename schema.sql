-- LeadLoop CRM schema (PostgreSQL).
-- Apply this once to Neon / Supabase (SQL editor) or run: npm run db:init
--
-- One row per person. sender_id is unique, so a repeat message from the same
-- phone number (WhatsApp) or browser (web chat) updates the existing row.

CREATE TABLE IF NOT EXISTS leads (
  id              SERIAL PRIMARY KEY,
  sender_id       TEXT NOT NULL UNIQUE,
  channel         TEXT NOT NULL CHECK (channel IN ('web', 'whatsapp')),
  phone           TEXT,
  name            TEXT,
  first_message   TEXT NOT NULL,
  last_reply      TEXT NOT NULL,
  stage           TEXT NOT NULL DEFAULT 'New' CHECK (stage IN ('New', 'Engaged', 'Booked')),
  booking_time    TIMESTAMPTZ,
  booking_link    TEXT,
  booking_details TEXT,
  message_count   INTEGER NOT NULL DEFAULT 1,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS leads_created_at_idx ON leads (created_at DESC);
CREATE INDEX IF NOT EXISTS leads_stage_idx ON leads (stage);
