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

-- ============================================================================
-- 14. Security Advisor Hardening (Idempotent)
-- Fixes ALL "RLS Policy Always True" and handle_new_user() Security Advisor
-- warnings without breaking frontend/backend flows.
-- ============================================================================

-- 14a. Add ownership columns where needed & backfill from profiles by email
ALTER TABLE IF EXISTS public.rooms
  ADD COLUMN IF NOT EXISTS host_user_id UUID,
  ADD COLUMN IF NOT EXISTS host_email TEXT;

ALTER TABLE IF EXISTS public.events
  ADD COLUMN IF NOT EXISTS host_user_id UUID,
  ADD COLUMN IF NOT EXISTS host_email TEXT;

ALTER TABLE IF EXISTS public.guests
  ADD COLUMN IF NOT EXISTS user_id UUID;

ALTER TABLE IF EXISTS public.event_guests
  ADD COLUMN IF NOT EXISTS user_id UUID;

ALTER TABLE IF EXISTS public.media
  ADD COLUMN IF NOT EXISTS user_id UUID;

ALTER TABLE IF EXISTS public.event_media
  ADD COLUMN IF NOT EXISTS user_id UUID;

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    IF to_regclass('public.rooms') IS NOT NULL THEN
      UPDATE public.rooms r
      SET host_user_id = p.id
      FROM public.profiles p
      WHERE r.host_user_id IS NULL
        AND r.host_email IS NOT NULL
        AND lower(r.host_email) = lower(p.email);
    END IF;

    IF to_regclass('public.events') IS NOT NULL THEN
      UPDATE public.events e
      SET host_user_id = p.id
      FROM public.profiles p
      WHERE e.host_user_id IS NULL
        AND e.host_email IS NOT NULL
        AND lower(e.host_email) = lower(p.email);
    END IF;

    IF to_regclass('public.guests') IS NOT NULL THEN
      UPDATE public.guests g
      SET user_id = p.id
      FROM public.profiles p
      WHERE g.user_id IS NULL
        AND g.email IS NOT NULL
        AND g.email <> ''
        AND lower(g.email) = lower(p.email);
    END IF;

    IF to_regclass('public.event_guests') IS NOT NULL THEN
      UPDATE public.event_guests g
      SET user_id = p.id
      FROM public.profiles p
      WHERE g.user_id IS NULL
        AND g.email IS NOT NULL
        AND g.email <> ''
        AND lower(g.email) = lower(p.email);
    END IF;
  END IF;
END $$;

-- 14b. Drop ALL old permissive USING(true) / WITH CHECK(true) write policies
--      (and any stale policies on payments/payouts) across all app tables
DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname, cmd, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (
        'payments',
        'payouts',
        'events',
        'rooms',
        'profiles',
        'guests',
        'event_guests',
        'expenses',
        'media',
        'event_media',
        'messages',
        'event_messages'
      )
  LOOP
    -- Always wipe existing policies on payments & payouts so only strict SELECT policies remain
    IF pol.tablename IN ('payments', 'payouts') THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
    -- On all other tables, drop any permissive write policy (INSERT/UPDATE/DELETE/ALL with true)
    ELSIF pol.cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL') AND (
      lower(trim(coalesce(pol.qual, ''))) IN ('true', '(true)')
      OR lower(trim(coalesce(pol.with_check, ''))) IN ('true', '(true)')
    ) THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
    END IF;
  END LOOP;
END $$;

-- 14c. Protection triggers (search_path locked to public) preventing non-service-role
--      clients from modifying privileged ban, payment, or wallet fields
CREATE OR REPLACE FUNCTION public.protect_profile_admin_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF coalesce(current_setting('request.jwt.claim.role', true), '') IN ('anon', 'authenticated') THEN
    IF NEW.is_banned IS DISTINCT FROM OLD.is_banned THEN
      RAISE EXCEPTION 'Only administrators can modify account ban status';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.protect_room_financial_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF coalesce(current_setting('request.jwt.claim.role', true), '') IN ('anon', 'authenticated') THEN
    IF NEW.wallet_balance IS DISTINCT FROM OLD.wallet_balance
      OR NEW.wallet_withdrawn IS DISTINCT FROM OLD.wallet_withdrawn
      OR NEW.payouts_frozen IS DISTINCT FROM OLD.payouts_frozen
      OR NEW.direct_unlock_paid IS DISTINCT FROM OLD.direct_unlock_paid
      OR NEW.direct_unlock_reference IS DISTINCT FROM OLD.direct_unlock_reference
      OR NEW.prowlpay_channel_id IS DISTINCT FROM OLD.prowlpay_channel_id
    THEN
      RAISE EXCEPTION 'Only the server can modify wallet, payout, or freeze fields';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.protect_guest_payment_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF coalesce(current_setting('request.jwt.claim.role', true), '') IN ('anon', 'authenticated') THEN
    IF coalesce(NEW.paid, false) = true AND coalesce(OLD.paid, false) = false THEN
      RAISE EXCEPTION 'Only verified server payments can mark a guest as paid';
    END IF;
    IF to_jsonb(NEW) ? 'payment_status' THEN
      IF coalesce(to_jsonb(NEW) ->> 'payment_status', '') = 'confirmed'
        AND coalesce(to_jsonb(OLD) ->> 'payment_status', '') <> 'confirmed'
      THEN
        RAISE EXCEPTION 'Only verified server payments can confirm guest payment status';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- 14d. Strict ownership-based RLS policies on every table (guarded by table existence)
DO $$
BEGIN
  -- ---- public.payments (SELECT only for payer or host; ZERO client writes) ----
  IF to_regclass('public.payments') IS NOT NULL THEN
    ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

    EXECUTE 'DROP POLICY IF EXISTS "Payers and hosts can read payments" ON public.payments';
    IF to_regclass('public.rooms') IS NOT NULL AND to_regclass('public.events') IS NOT NULL THEN
      EXECUTE $p$
        CREATE POLICY "Payers and hosts can read payments"
          ON public.payments
          FOR SELECT
          TO authenticated
          USING (
            auth.uid()::text = user_id::text
            OR EXISTS (
              SELECT 1 FROM public.rooms r
              WHERE r.id::text = event_id::text
                AND (
                  (r.host_user_id IS NOT NULL AND auth.uid()::text = r.host_user_id::text)
                  OR (r.host_email IS NOT NULL AND lower(r.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
                )
            )
            OR EXISTS (
              SELECT 1 FROM public.events e
              WHERE e.id::text = event_id::text
                AND (
                  (e.host_user_id IS NOT NULL AND auth.uid()::text = e.host_user_id::text)
                  OR (e.host_email IS NOT NULL AND lower(e.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
                )
            )
          )
      $p$;
    ELSIF to_regclass('public.rooms') IS NOT NULL THEN
      EXECUTE $p$
        CREATE POLICY "Payers and hosts can read payments"
          ON public.payments
          FOR SELECT
          TO authenticated
          USING (
            auth.uid()::text = user_id::text
            OR EXISTS (
              SELECT 1 FROM public.rooms r
              WHERE r.id::text = event_id::text
                AND (
                  (r.host_user_id IS NOT NULL AND auth.uid()::text = r.host_user_id::text)
                  OR (r.host_email IS NOT NULL AND lower(r.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
                )
            )
          )
      $p$;
    ELSE
      EXECUTE $p$
        CREATE POLICY "Payers and hosts can read payments"
          ON public.payments
          FOR SELECT
          TO authenticated
          USING (auth.uid()::text = user_id::text)
      $p$;
    END IF;
  END IF;

  -- ---- public.payouts (SELECT only for event host; ZERO client writes) ----
  IF to_regclass('public.payouts') IS NOT NULL THEN
    ALTER TABLE public.payouts ENABLE ROW LEVEL SECURITY;

    EXECUTE 'DROP POLICY IF EXISTS "Hosts can read own payouts" ON public.payouts';
    IF to_regclass('public.rooms') IS NOT NULL THEN
      EXECUTE $p$
        CREATE POLICY "Hosts can read own payouts"
          ON public.payouts
          FOR SELECT
          TO authenticated
          USING (
            auth.uid()::text = host_user_id::text
            OR EXISTS (
              SELECT 1 FROM public.rooms r
              WHERE r.id::text = event_id::text
                AND (
                  (r.host_user_id IS NOT NULL AND auth.uid()::text = r.host_user_id::text)
                  OR (r.host_email IS NOT NULL AND lower(r.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
                )
            )
          )
      $p$;
    ELSE
      EXECUTE $p$
        CREATE POLICY "Hosts can read own payouts"
          ON public.payouts
          FOR SELECT
          TO authenticated
          USING (auth.uid()::text = host_user_id::text)
      $p$;
    END IF;
  END IF;

  -- ---- public.profiles (authenticated SELECT; own INSERT/UPDATE; trigger locks is_banned) ----
  IF to_regclass('public.profiles') IS NOT NULL THEN
    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

    EXECUTE 'DROP POLICY IF EXISTS "Authenticated users can read profiles" ON public.profiles';
    EXECUTE $p$
      CREATE POLICY "Authenticated users can read profiles"
        ON public.profiles
        FOR SELECT
        TO authenticated
        USING (true)
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles';
    EXECUTE $p$
      CREATE POLICY "Users can insert own profile"
        ON public.profiles
        FOR INSERT
        TO authenticated
        WITH CHECK (
          auth.uid()::text = id::text
          AND coalesce(is_banned, false) = false
        )
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles';
    EXECUTE $p$
      CREATE POLICY "Users can update own profile"
        ON public.profiles
        FOR UPDATE
        TO authenticated
        USING (auth.uid()::text = id::text)
        WITH CHECK (auth.uid()::text = id::text)
    $p$;

    DROP TRIGGER IF EXISTS trg_protect_profile_admin_fields ON public.profiles;
    CREATE TRIGGER trg_protect_profile_admin_fields
      BEFORE UPDATE ON public.profiles
      FOR EACH ROW
      EXECUTE FUNCTION public.protect_profile_admin_fields();
  END IF;

  -- ---- public.rooms (public SELECT for invite previews; host-only writes; trigger locks wallet/freeze) ----
  IF to_regclass('public.rooms') IS NOT NULL THEN
    ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;

    EXECUTE 'DROP POLICY IF EXISTS "Allow read rooms" ON public.rooms';
    EXECUTE 'DROP POLICY IF EXISTS "Anyone can view rooms" ON public.rooms';
    EXECUTE $p$
      CREATE POLICY "Anyone can view rooms"
        ON public.rooms
        FOR SELECT
        TO anon, authenticated
        USING (true)
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Authenticated users can create own rooms" ON public.rooms';
    EXECUTE $p$
      CREATE POLICY "Authenticated users can create own rooms"
        ON public.rooms
        FOR INSERT
        TO authenticated
        WITH CHECK (
          (
            (host_user_id IS NOT NULL AND auth.uid()::text = host_user_id::text)
            OR (host_email IS NOT NULL AND lower(host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
          )
          AND coalesce(wallet_balance, 0) = 0
          AND coalesce(wallet_withdrawn, 0) = 0
          AND coalesce(payouts_frozen, false) = false
          AND coalesce(direct_unlock_paid, false) = false
        )
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Hosts can update own rooms" ON public.rooms';
    EXECUTE $p$
      CREATE POLICY "Hosts can update own rooms"
        ON public.rooms
        FOR UPDATE
        TO authenticated
        USING (
          (host_user_id IS NOT NULL AND auth.uid()::text = host_user_id::text)
          OR (host_email IS NOT NULL AND lower(host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
        )
        WITH CHECK (
          (host_user_id IS NOT NULL AND auth.uid()::text = host_user_id::text)
          OR (host_email IS NOT NULL AND lower(host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
        )
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Hosts can delete own rooms" ON public.rooms';
    EXECUTE $p$
      CREATE POLICY "Hosts can delete own rooms"
        ON public.rooms
        FOR DELETE
        TO authenticated
        USING (
          (host_user_id IS NOT NULL AND auth.uid()::text = host_user_id::text)
          OR (host_email IS NOT NULL AND lower(host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
        )
    $p$;

    DROP TRIGGER IF EXISTS trg_protect_room_financial_fields ON public.rooms;
    CREATE TRIGGER trg_protect_room_financial_fields
      BEFORE UPDATE ON public.rooms
      FOR EACH ROW
      EXECUTE FUNCTION public.protect_room_financial_fields();
  END IF;

  -- ---- public.events (legacy mirror of rooms — same strict host ownership) ----
  IF to_regclass('public.events') IS NOT NULL THEN
    ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;

    EXECUTE 'DROP POLICY IF EXISTS "Anyone can view events" ON public.events';
    EXECUTE $p$
      CREATE POLICY "Anyone can view events"
        ON public.events
        FOR SELECT
        TO anon, authenticated
        USING (true)
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Authenticated users can create own events" ON public.events';
    EXECUTE $p$
      CREATE POLICY "Authenticated users can create own events"
        ON public.events
        FOR INSERT
        TO authenticated
        WITH CHECK (
          (
            (host_user_id IS NOT NULL AND auth.uid()::text = host_user_id::text)
            OR (host_email IS NOT NULL AND lower(host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
          )
          AND coalesce(wallet_balance, 0) = 0
          AND coalesce(wallet_withdrawn, 0) = 0
          AND coalesce(payouts_frozen, false) = false
          AND coalesce(direct_unlock_paid, false) = false
        )
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Hosts can update own events" ON public.events';
    EXECUTE $p$
      CREATE POLICY "Hosts can update own events"
        ON public.events
        FOR UPDATE
        TO authenticated
        USING (
          (host_user_id IS NOT NULL AND auth.uid()::text = host_user_id::text)
          OR (host_email IS NOT NULL AND lower(host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
        )
        WITH CHECK (
          (host_user_id IS NOT NULL AND auth.uid()::text = host_user_id::text)
          OR (host_email IS NOT NULL AND lower(host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
        )
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Hosts can delete own events" ON public.events';
    EXECUTE $p$
      CREATE POLICY "Hosts can delete own events"
        ON public.events
        FOR DELETE
        TO authenticated
        USING (
          (host_user_id IS NOT NULL AND auth.uid()::text = host_user_id::text)
          OR (host_email IS NOT NULL AND lower(host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
        )
    $p$;

    DROP TRIGGER IF EXISTS trg_protect_event_financial_fields ON public.events;
    CREATE TRIGGER trg_protect_event_financial_fields
      BEFORE UPDATE ON public.events
      FOR EACH ROW
      EXECUTE FUNCTION public.protect_room_financial_fields();
  END IF;

  -- ---- public.guests (authenticated/preview SELECT; self-join with paid=false; self/host delete; trigger blocks client paid=true) ----
  IF to_regclass('public.guests') IS NOT NULL THEN
    ALTER TABLE public.guests ENABLE ROW LEVEL SECURITY;

    EXECUTE 'DROP POLICY IF EXISTS "Allow read guests" ON public.guests';
    EXECUTE 'DROP POLICY IF EXISTS "Anyone can view room guests" ON public.guests';
    EXECUTE $p$
      CREATE POLICY "Anyone can view room guests"
        ON public.guests
        FOR SELECT
        TO anon, authenticated
        USING (true)
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Users can join rooms as unpaid guest" ON public.guests';
    EXECUTE $p$
      CREATE POLICY "Users can join rooms as unpaid guest"
        ON public.guests
        FOR INSERT
        TO authenticated
        WITH CHECK (
          coalesce(paid, false) = false
          AND coalesce(payment_status, 'pending') = 'pending'
          AND (
            (user_id IS NOT NULL AND auth.uid()::text = user_id::text)
            OR (email IS NOT NULL AND lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
            OR EXISTS (
              SELECT 1 FROM public.rooms r
              WHERE r.id = room_id
                AND (
                  (r.host_user_id IS NOT NULL AND auth.uid()::text = r.host_user_id::text)
                  OR (r.host_email IS NOT NULL AND lower(r.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
                )
            )
          )
        )
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Guests or hosts can update non-payment fields" ON public.guests';
    EXECUTE $p$
      CREATE POLICY "Guests or hosts can update non-payment fields"
        ON public.guests
        FOR UPDATE
        TO authenticated
        USING (
          (user_id IS NOT NULL AND auth.uid()::text = user_id::text)
          OR (email IS NOT NULL AND lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
          OR EXISTS (
            SELECT 1 FROM public.rooms r
            WHERE r.id = room_id
              AND (
                (r.host_user_id IS NOT NULL AND auth.uid()::text = r.host_user_id::text)
                OR (r.host_email IS NOT NULL AND lower(r.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
              )
          )
        )
        WITH CHECK (
          (user_id IS NOT NULL AND auth.uid()::text = user_id::text)
          OR (email IS NOT NULL AND lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
          OR EXISTS (
            SELECT 1 FROM public.rooms r
            WHERE r.id = room_id
              AND (
                (r.host_user_id IS NOT NULL AND auth.uid()::text = r.host_user_id::text)
                OR (r.host_email IS NOT NULL AND lower(r.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
              )
          )
        )
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Guests or hosts can remove guest row" ON public.guests';
    EXECUTE $p$
      CREATE POLICY "Guests or hosts can remove guest row"
        ON public.guests
        FOR DELETE
        TO authenticated
        USING (
          (user_id IS NOT NULL AND auth.uid()::text = user_id::text)
          OR (email IS NOT NULL AND lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
          OR EXISTS (
            SELECT 1 FROM public.rooms r
            WHERE r.id = room_id
              AND (
                (r.host_user_id IS NOT NULL AND auth.uid()::text = r.host_user_id::text)
                OR (r.host_email IS NOT NULL AND lower(r.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
              )
          )
        )
    $p$;

    DROP TRIGGER IF EXISTS trg_protect_guest_payment_fields ON public.guests;
    CREATE TRIGGER trg_protect_guest_payment_fields
      BEFORE UPDATE ON public.guests
      FOR EACH ROW
      EXECUTE FUNCTION public.protect_guest_payment_fields();
  END IF;

  -- ---- public.event_guests (legacy mirror of guests) ----
  IF to_regclass('public.event_guests') IS NOT NULL THEN
    ALTER TABLE public.event_guests ENABLE ROW LEVEL SECURITY;

    EXECUTE 'DROP POLICY IF EXISTS "Anyone can view event guests" ON public.event_guests';
    EXECUTE $p$
      CREATE POLICY "Anyone can view event guests"
        ON public.event_guests
        FOR SELECT
        TO anon, authenticated
        USING (true)
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Users can join events as unpaid guest" ON public.event_guests';
    EXECUTE $p$
      CREATE POLICY "Users can join events as unpaid guest"
        ON public.event_guests
        FOR INSERT
        TO authenticated
        WITH CHECK (
          coalesce(paid, false) = false
          AND (
            (user_id IS NOT NULL AND auth.uid()::text = user_id::text)
            OR (email IS NOT NULL AND lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
            OR EXISTS (
              SELECT 1 FROM public.events e
              WHERE e.id = event_id
                AND (
                  (e.host_user_id IS NOT NULL AND auth.uid()::text = e.host_user_id::text)
                  OR (e.host_email IS NOT NULL AND lower(e.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
                )
            )
          )
        )
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Guests or hosts can update event guest non-payment fields" ON public.event_guests';
    EXECUTE $p$
      CREATE POLICY "Guests or hosts can update event guest non-payment fields"
        ON public.event_guests
        FOR UPDATE
        TO authenticated
        USING (
          (user_id IS NOT NULL AND auth.uid()::text = user_id::text)
          OR (email IS NOT NULL AND lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
          OR EXISTS (
            SELECT 1 FROM public.events e
            WHERE e.id = event_id
              AND (
                (e.host_user_id IS NOT NULL AND auth.uid()::text = e.host_user_id::text)
                OR (e.host_email IS NOT NULL AND lower(e.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
              )
          )
        )
        WITH CHECK (
          (user_id IS NOT NULL AND auth.uid()::text = user_id::text)
          OR (email IS NOT NULL AND lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
          OR EXISTS (
            SELECT 1 FROM public.events e
            WHERE e.id = event_id
              AND (
                (e.host_user_id IS NOT NULL AND auth.uid()::text = e.host_user_id::text)
                OR (e.host_email IS NOT NULL AND lower(e.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
              )
          )
        )
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Guests or hosts can remove event guest row" ON public.event_guests';
    EXECUTE $p$
      CREATE POLICY "Guests or hosts can remove event guest row"
        ON public.event_guests
        FOR DELETE
        TO authenticated
        USING (
          (user_id IS NOT NULL AND auth.uid()::text = user_id::text)
          OR (email IS NOT NULL AND lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
          OR EXISTS (
            SELECT 1 FROM public.events e
            WHERE e.id = event_id
              AND (
                (e.host_user_id IS NOT NULL AND auth.uid()::text = e.host_user_id::text)
                OR (e.host_email IS NOT NULL AND lower(e.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
              )
          )
        )
    $p$;

    DROP TRIGGER IF EXISTS trg_protect_event_guest_payment_fields ON public.event_guests;
    CREATE TRIGGER trg_protect_event_guest_payment_fields
      BEFORE UPDATE ON public.event_guests
      FOR EACH ROW
      EXECUTE FUNCTION public.protect_guest_payment_fields();
  END IF;

  -- ---- public.expenses (ONLY event host can INSERT/UPDATE/DELETE) ----
  IF to_regclass('public.expenses') IS NOT NULL THEN
    ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

    EXECUTE 'DROP POLICY IF EXISTS "Allow read expenses" ON public.expenses';
    EXECUTE 'DROP POLICY IF EXISTS "Authenticated users can view expenses" ON public.expenses';
    EXECUTE $p$
      CREATE POLICY "Authenticated users can view expenses"
        ON public.expenses
        FOR SELECT
        TO anon, authenticated
        USING (true)
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Hosts can insert expenses" ON public.expenses';
    EXECUTE $p$
      CREATE POLICY "Hosts can insert expenses"
        ON public.expenses
        FOR INSERT
        TO authenticated
        WITH CHECK (
          EXISTS (
            SELECT 1 FROM public.rooms r
            WHERE r.id = room_id
              AND (
                (r.host_user_id IS NOT NULL AND auth.uid()::text = r.host_user_id::text)
                OR (r.host_email IS NOT NULL AND lower(r.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
              )
          )
        )
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Hosts can update expenses" ON public.expenses';
    EXECUTE $p$
      CREATE POLICY "Hosts can update expenses"
        ON public.expenses
        FOR UPDATE
        TO authenticated
        USING (
          EXISTS (
            SELECT 1 FROM public.rooms r
            WHERE r.id = room_id
              AND (
                (r.host_user_id IS NOT NULL AND auth.uid()::text = r.host_user_id::text)
                OR (r.host_email IS NOT NULL AND lower(r.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
              )
          )
        )
        WITH CHECK (
          EXISTS (
            SELECT 1 FROM public.rooms r
            WHERE r.id = room_id
              AND (
                (r.host_user_id IS NOT NULL AND auth.uid()::text = r.host_user_id::text)
                OR (r.host_email IS NOT NULL AND lower(r.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
              )
          )
        )
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Hosts can delete expenses" ON public.expenses';
    EXECUTE $p$
      CREATE POLICY "Hosts can delete expenses"
        ON public.expenses
        FOR DELETE
        TO authenticated
        USING (
          EXISTS (
            SELECT 1 FROM public.rooms r
            WHERE r.id = room_id
              AND (
                (r.host_user_id IS NOT NULL AND auth.uid()::text = r.host_user_id::text)
                OR (r.host_email IS NOT NULL AND lower(r.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
              )
          )
        )
    $p$;
  END IF;

  -- ---- public.messages (authenticated INSERT own sender_id; sender or host UPDATE/DELETE) ----
  IF to_regclass('public.messages') IS NOT NULL THEN
    ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

    EXECUTE 'DROP POLICY IF EXISTS "Allow read messages" ON public.messages';
    EXECUTE 'DROP POLICY IF EXISTS "Authenticated users can read messages" ON public.messages';
    EXECUTE $p$
      CREATE POLICY "Authenticated users can read messages"
        ON public.messages
        FOR SELECT
        TO authenticated
        USING (true)
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Authenticated users can insert own messages" ON public.messages';
    EXECUTE $p$
      CREATE POLICY "Authenticated users can insert own messages"
        ON public.messages
        FOR INSERT
        TO authenticated
        WITH CHECK (auth.uid()::text = sender_id::text)
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Senders or hosts can update messages" ON public.messages';
    EXECUTE $p$
      CREATE POLICY "Senders or hosts can update messages"
        ON public.messages
        FOR UPDATE
        TO authenticated
        USING (
          auth.uid()::text = sender_id::text
          OR EXISTS (
            SELECT 1 FROM public.rooms r
            WHERE r.id = room_id
              AND (
                (r.host_user_id IS NOT NULL AND auth.uid()::text = r.host_user_id::text)
                OR (r.host_email IS NOT NULL AND lower(r.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
              )
          )
        )
        WITH CHECK (
          auth.uid()::text = sender_id::text
          OR EXISTS (
            SELECT 1 FROM public.rooms r
            WHERE r.id = room_id
              AND (
                (r.host_user_id IS NOT NULL AND auth.uid()::text = r.host_user_id::text)
                OR (r.host_email IS NOT NULL AND lower(r.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
              )
          )
        )
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Senders or hosts can delete messages" ON public.messages';
    EXECUTE $p$
      CREATE POLICY "Senders or hosts can delete messages"
        ON public.messages
        FOR DELETE
        TO authenticated
        USING (
          auth.uid()::text = sender_id::text
          OR EXISTS (
            SELECT 1 FROM public.rooms r
            WHERE r.id = room_id
              AND (
                (r.host_user_id IS NOT NULL AND auth.uid()::text = r.host_user_id::text)
                OR (r.host_email IS NOT NULL AND lower(r.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
              )
          )
        )
    $p$;
  END IF;

  -- ---- public.event_messages (legacy mirror of messages) ----
  IF to_regclass('public.event_messages') IS NOT NULL THEN
    ALTER TABLE public.event_messages ENABLE ROW LEVEL SECURITY;

    EXECUTE 'DROP POLICY IF EXISTS "Authenticated users can read event messages" ON public.event_messages';
    EXECUTE $p$
      CREATE POLICY "Authenticated users can read event messages"
        ON public.event_messages
        FOR SELECT
        TO authenticated
        USING (true)
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Authenticated users can insert own event messages" ON public.event_messages';
    EXECUTE $p$
      CREATE POLICY "Authenticated users can insert own event messages"
        ON public.event_messages
        FOR INSERT
        TO authenticated
        WITH CHECK (auth.uid()::text = sender_id::text)
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Senders or hosts can update event messages" ON public.event_messages';
    EXECUTE $p$
      CREATE POLICY "Senders or hosts can update event messages"
        ON public.event_messages
        FOR UPDATE
        TO authenticated
        USING (
          auth.uid()::text = sender_id::text
          OR EXISTS (
            SELECT 1 FROM public.events e
            WHERE e.id = event_id
              AND (
                (e.host_user_id IS NOT NULL AND auth.uid()::text = e.host_user_id::text)
                OR (e.host_email IS NOT NULL AND lower(e.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
              )
          )
        )
        WITH CHECK (
          auth.uid()::text = sender_id::text
          OR EXISTS (
            SELECT 1 FROM public.events e
            WHERE e.id = event_id
              AND (
                (e.host_user_id IS NOT NULL AND auth.uid()::text = e.host_user_id::text)
                OR (e.host_email IS NOT NULL AND lower(e.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
              )
          )
        )
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Senders or hosts can delete event messages" ON public.event_messages';
    EXECUTE $p$
      CREATE POLICY "Senders or hosts can delete event messages"
        ON public.event_messages
        FOR DELETE
        TO authenticated
        USING (
          auth.uid()::text = sender_id::text
          OR EXISTS (
            SELECT 1 FROM public.events e
            WHERE e.id = event_id
              AND (
                (e.host_user_id IS NOT NULL AND auth.uid()::text = e.host_user_id::text)
                OR (e.host_email IS NOT NULL AND lower(e.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
              )
          )
        )
    $p$;
  END IF;

  -- ---- public.media (authenticated INSERT own user_id; uploader or host DELETE) ----
  IF to_regclass('public.media') IS NOT NULL THEN
    ALTER TABLE public.media ENABLE ROW LEVEL SECURITY;

    EXECUTE 'DROP POLICY IF EXISTS "Allow read media" ON public.media';
    EXECUTE 'DROP POLICY IF EXISTS "Authenticated users can read media" ON public.media';
    EXECUTE $p$
      CREATE POLICY "Authenticated users can read media"
        ON public.media
        FOR SELECT
        TO authenticated
        USING (true)
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Authenticated users can upload own media" ON public.media';
    EXECUTE $p$
      CREATE POLICY "Authenticated users can upload own media"
        ON public.media
        FOR INSERT
        TO authenticated
        WITH CHECK (auth.uid()::text = user_id::text)
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Uploaders can update own media" ON public.media';
    EXECUTE $p$
      CREATE POLICY "Uploaders can update own media"
        ON public.media
        FOR UPDATE
        TO authenticated
        USING (auth.uid()::text = user_id::text)
        WITH CHECK (auth.uid()::text = user_id::text)
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Uploaders or hosts can delete media" ON public.media';
    EXECUTE $p$
      CREATE POLICY "Uploaders or hosts can delete media"
        ON public.media
        FOR DELETE
        TO authenticated
        USING (
          auth.uid()::text = user_id::text
          OR EXISTS (
            SELECT 1 FROM public.rooms r
            WHERE r.id = room_id
              AND (
                (r.host_user_id IS NOT NULL AND auth.uid()::text = r.host_user_id::text)
                OR (r.host_email IS NOT NULL AND lower(r.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
              )
          )
        )
    $p$;
  END IF;

  -- ---- public.event_media (legacy mirror of media) ----
  IF to_regclass('public.event_media') IS NOT NULL THEN
    ALTER TABLE public.event_media ENABLE ROW LEVEL SECURITY;

    EXECUTE 'DROP POLICY IF EXISTS "Authenticated users can read event media" ON public.event_media';
    EXECUTE $p$
      CREATE POLICY "Authenticated users can read event media"
        ON public.event_media
        FOR SELECT
        TO authenticated
        USING (true)
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Authenticated users can upload own event media" ON public.event_media';
    EXECUTE $p$
      CREATE POLICY "Authenticated users can upload own event media"
        ON public.event_media
        FOR INSERT
        TO authenticated
        WITH CHECK (auth.uid()::text = user_id::text)
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Uploaders can update own event media" ON public.event_media';
    EXECUTE $p$
      CREATE POLICY "Uploaders can update own event media"
        ON public.event_media
        FOR UPDATE
        TO authenticated
        USING (auth.uid()::text = user_id::text)
        WITH CHECK (auth.uid()::text = user_id::text)
    $p$;

    EXECUTE 'DROP POLICY IF EXISTS "Uploaders or hosts can delete event media" ON public.event_media';
    EXECUTE $p$
      CREATE POLICY "Uploaders or hosts can delete event media"
        ON public.event_media
        FOR DELETE
        TO authenticated
        USING (
          auth.uid()::text = user_id::text
          OR EXISTS (
            SELECT 1 FROM public.events e
            WHERE e.id = event_id
              AND (
                (e.host_user_id IS NOT NULL AND auth.uid()::text = e.host_user_id::text)
                OR (e.host_email IS NOT NULL AND lower(e.host_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
              )
          )
        )
    $p$;
  END IF;
END $$;

-- 14e. Harden public.handle_new_user() (lock search_path & revoke direct client execution)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'handle_new_user'
  ) THEN
    ALTER FUNCTION public.handle_new_user() SET search_path = public;
    REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

-- 15. Private / Public Room Visibility Toggle
ALTER TABLE IF EXISTS public.rooms ADD COLUMN IF NOT EXISTS is_private BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE IF EXISTS public.events ADD COLUMN IF NOT EXISTS is_private BOOLEAN NOT NULL DEFAULT FALSE;
