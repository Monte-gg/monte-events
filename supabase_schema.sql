-- Monte Events — Unified 100% ProwlPay Payment System Schema
-- Run this in your Supabase SQL Editor (safe & idempotent).

-- 1. Add unified ProwlPay payout & Room Wallet columns to public.events
ALTER TABLE IF EXISTS public.events
  ADD COLUMN IF NOT EXISTS payout_type TEXT DEFAULT 'room_wallet',
  ADD COLUMN IF NOT EXISTS host_mpesa_phone TEXT,
  ADD COLUMN IF NOT EXISTS prowlpay_channel_id TEXT,
  ADD COLUMN IF NOT EXISTS payout_account TEXT,
  ADD COLUMN IF NOT EXISTS payout_reference TEXT,
  ADD COLUMN IF NOT EXISTS direct_unlock_paid BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS direct_unlock_reference TEXT,
  ADD COLUMN IF NOT EXISTS wallet_balance INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS wallet_withdrawn INTEGER DEFAULT 0;

ALTER TABLE IF EXISTS public.events DROP CONSTRAINT IF EXISTS events_payout_type_check;
UPDATE public.events
  SET payout_type = 'room_wallet'
  WHERE payout_type IS NOT NULL
    AND payout_type NOT IN ('room_wallet', 'till_direct', 'paybill_direct', 'bank_direct');
ALTER TABLE IF EXISTS public.events
  ADD CONSTRAINT events_payout_type_check
  CHECK (payout_type IS NULL OR payout_type IN ('room_wallet', 'till_direct', 'paybill_direct', 'bank_direct'));

-- 2. Add matching unified ProwlPay payout & Room Wallet columns to public.rooms
ALTER TABLE IF EXISTS public.rooms
  ADD COLUMN IF NOT EXISTS payout_type TEXT DEFAULT 'room_wallet',
  ADD COLUMN IF NOT EXISTS host_mpesa_phone TEXT,
  ADD COLUMN IF NOT EXISTS prowlpay_channel_id TEXT,
  ADD COLUMN IF NOT EXISTS payout_account TEXT,
  ADD COLUMN IF NOT EXISTS payout_reference TEXT,
  ADD COLUMN IF NOT EXISTS direct_unlock_paid BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS direct_unlock_reference TEXT,
  ADD COLUMN IF NOT EXISTS wallet_balance INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS wallet_withdrawn INTEGER DEFAULT 0;

ALTER TABLE IF EXISTS public.rooms DROP CONSTRAINT IF EXISTS rooms_payout_type_check;
UPDATE public.rooms
  SET payout_type = 'room_wallet'
  WHERE payout_type IS NOT NULL
    AND payout_type NOT IN ('room_wallet', 'till_direct', 'paybill_direct', 'bank_direct');
ALTER TABLE IF EXISTS public.rooms
  ADD CONSTRAINT rooms_payout_type_check
  CHECK (payout_type IS NULL OR payout_type IN ('room_wallet', 'till_direct', 'paybill_direct', 'bank_direct'));

-- 3. Helpful indexes for ProwlPay channel lookups
CREATE INDEX IF NOT EXISTS idx_events_prowlpay_channel_id ON public.events (prowlpay_channel_id);
CREATE INDEX IF NOT EXISTS idx_rooms_prowlpay_channel_id ON public.rooms (prowlpay_channel_id);

-- 4. Create public.payouts table for ProwlPay B2C Host M-PESA Withdrawals
CREATE TABLE IF NOT EXISTS public.payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL,
  host_user_id UUID NOT NULL,
  amount INTEGER NOT NULL,
  fee INTEGER DEFAULT 0,
  phone_number TEXT NOT NULL,
  idempotency_key TEXT UNIQUE NOT NULL,
  provider_transfer_id TEXT,
  provider_reference TEXT,
  status TEXT DEFAULT 'PROCESSING', -- 'PENDING' | 'PROCESSING' | 'SUBMITTED' | 'COMPLETED' | 'FAILED'
  error_message TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payouts_event_id ON public.payouts (event_id);
CREATE INDEX IF NOT EXISTS idx_payouts_host_user_id ON public.payouts (host_user_id);

-- 5. Enable Row Level Security so hosts can read payouts for their own events (service role manages writes)
ALTER TABLE public.payouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Hosts can read own payouts" ON public.payouts;
CREATE POLICY "Hosts can read own payouts"
  ON public.payouts
  FOR SELECT
  TO authenticated
  USING (auth.uid()::text = host_user_id::text);

-- 6. Add unified ProwlPay columns to public.payments
ALTER TABLE IF EXISTS public.payments
  ADD COLUMN IF NOT EXISTS service_fee INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_charged INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS provider TEXT,
  ADD COLUMN IF NOT EXISTS provider_reference TEXT,
  ADD COLUMN IF NOT EXISTS mpesa_receipt TEXT,
  ADD COLUMN IF NOT EXISTS payment_purpose TEXT DEFAULT 'guest_ticket'; -- 'guest_ticket' | 'host_direct_unlock'

CREATE INDEX IF NOT EXISTS idx_payments_provider_reference ON public.payments (provider_reference);
CREATE INDEX IF NOT EXISTS idx_payments_purpose ON public.payments (payment_purpose);

-- 7. Atomic partial unique index on public.payouts so only ONE in-flight payout can exist per event
CREATE UNIQUE INDEX IF NOT EXISTS idx_payouts_one_inflight_per_event
  ON public.payouts (event_id)
  WHERE status IN ('PENDING', 'PROCESSING', 'SUBMITTED');

-- 8. Create public.payout_otps for 6-digit Brevo Email OTP Host Withdrawal Verification
CREATE TABLE IF NOT EXISTS public.payout_otps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL,
  host_user_id UUID NOT NULL,
  otp_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payout_otps_lookup
  ON public.payout_otps (event_id, host_user_id, used);

-- Lock down payout_otps completely to backend service_role (no client read/write policies)
ALTER TABLE public.payout_otps ENABLE ROW LEVEL SECURITY;

-- 9. Harden public.payments RLS (clients can only read their own payments; service_role writes all verified payments)
ALTER TABLE IF EXISTS public.payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can read own payments" ON public.payments;
CREATE POLICY "Users can read own payments"
  ON public.payments
  FOR SELECT
  TO authenticated
  USING (auth.uid()::text = user_id::text);

-- 10. Platform Settings (single-row global config controlled by Monte Admin)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  id INTEGER PRIMARY KEY DEFAULT 1,
  payouts_frozen BOOLEAN NOT NULL DEFAULT FALSE,
  announcement_text TEXT NOT NULL DEFAULT '',
  announcement_active BOOLEAN NOT NULL DEFAULT FALSE,
  direct_unlock_fee INTEGER NOT NULL DEFAULT 40,
  max_payout_kes INTEGER NOT NULL DEFAULT 50000,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.platform_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public can read platform_settings" ON public.platform_settings;
CREATE POLICY "Public can read platform_settings"
  ON public.platform_settings
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- 11. Guest Event Reports (submitted from Event Room, reviewed in Monte Admin)
CREATE TABLE IF NOT EXISTS public.event_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL,
  reporter_id UUID NOT NULL,
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open', -- 'open' | 'dismissed' | 'resolved'
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_event_reports_event_id ON public.event_reports (event_id);
CREATE INDEX IF NOT EXISTS idx_event_reports_status ON public.event_reports (status);

ALTER TABLE public.event_reports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authenticated users can submit event reports" ON public.event_reports;
CREATE POLICY "Authenticated users can submit event reports"
  ON public.event_reports
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid()::text = reporter_id::text);

-- 12. Admin Audit Logs (service role only — zero public/authenticated policies)
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target_id TEXT,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at ON public.admin_audit_logs (created_at DESC);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- 13. Per-room payout freeze & user ban columns
ALTER TABLE IF EXISTS public.events ADD COLUMN IF NOT EXISTS payouts_frozen BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.rooms ADD COLUMN IF NOT EXISTS payouts_frozen BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS is_banned BOOLEAN DEFAULT FALSE;
