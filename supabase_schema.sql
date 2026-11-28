-- Monte Events — Host Direct Payout, Room Wallet & ProwlPay B2C Withdrawals
-- Run this in your Supabase SQL Editor (safe & idempotent).

-- 1. Add host payout & Room Wallet columns to public.events
ALTER TABLE IF EXISTS public.events
  ADD COLUMN IF NOT EXISTS payout_type TEXT DEFAULT 'room_wallet',
  ADD COLUMN IF NOT EXISTS wallet_balance INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS wallet_withdrawn INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS host_mpesa_phone TEXT;

ALTER TABLE IF EXISTS public.events DROP CONSTRAINT IF EXISTS events_payout_type_check;
ALTER TABLE IF EXISTS public.events
  ADD CONSTRAINT events_payout_type_check
  CHECK (payout_type IS NULL OR payout_type IN ('room_wallet', 'pochi_manual', 'bank', 'till', 'paybill', 'personal_mpesa'));

-- 2. Add matching host payout & Room Wallet columns to public.rooms
ALTER TABLE IF EXISTS public.rooms
  ADD COLUMN IF NOT EXISTS payout_type TEXT DEFAULT 'room_wallet',
  ADD COLUMN IF NOT EXISTS wallet_balance INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS wallet_withdrawn INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS host_mpesa_phone TEXT;

ALTER TABLE IF EXISTS public.rooms DROP CONSTRAINT IF EXISTS rooms_payout_type_check;
ALTER TABLE IF EXISTS public.rooms
  ADD CONSTRAINT rooms_payout_type_check
  CHECK (payout_type IS NULL OR payout_type IN ('room_wallet', 'pochi_manual', 'bank', 'till', 'paybill', 'personal_mpesa'));

-- 3. Helpful indexes for PayHero channel lookups
CREATE INDEX IF NOT EXISTS idx_events_payhero_channel_id ON public.events (payhero_channel_id);
CREATE INDEX IF NOT EXISTS idx_rooms_payhero_channel_id ON public.rooms (payhero_channel_id);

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
  status TEXT DEFAULT 'PROCESSING', -- 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED'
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
  USING (auth.uid() = host_user_id);

-- 6. Add ProwlPay B2C Top-Up & transparent service fee columns to public.payments
ALTER TABLE IF EXISTS public.payments
  ADD COLUMN IF NOT EXISTS service_fee INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_charged INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS provider_reference TEXT;

CREATE INDEX IF NOT EXISTS idx_payments_provider_reference ON public.payments (provider_reference);
