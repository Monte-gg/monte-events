import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import {
  sendAccountBannedEmail,
  sendAccountUnbannedEmail,
  sendAdminOtpEmail,
} from './mailer.js';
import {
  getProwlpayB2cTopupStatus,
  getProwlpayDirectStkStatus,
  getProwlpayTransferStatus,
  isProwlpayConfigured,
} from './prowlpay.js';

const ADMIN_OTP_SENTINEL_EVENT_ID = '00000000-0000-0000-0000-000000000000';
const ADMIN_OTP_TTL_MS = 10 * 60 * 1000;
const ADMIN_OTP_MAX_ATTEMPTS = 5;
const adminOtpMemory = new Map();

function hashOtp(code) {
  return crypto.createHash('sha256').update(String(code || '').trim()).digest('hex');
}

function safeEqualHex(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

export function getAdminEmailAllowlist() {
  return new Set(
    String(process.env.ADMIN_EMAILS || '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function createRequireAdmin(requireAuth) {
  return (req, res, next) => {
    requireAuth(req, res, () => {
      const allowlist = getAdminEmailAllowlist();
      const email = String(req.user?.email || '').trim().toLowerCase();
      if (!email || !allowlist.has(email)) {
        return res.status(403).json({
          success: false,
          error: 'Admin access denied',
        });
      }
      return next();
    });
  };
}

export function registerAdminRoutes(app, deps) {
  const {
    supabase,
    requireSupabase,
    requireAuth,
    getPlatformSettings,
    syncInFlightPayoutRow,
    confirmAttendeePayment,
    incrementEventWalletField,
    listAllAuthUsers,
  } = deps;

  const requireAdmin = createRequireAdmin(requireAuth);

  const adminLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 90,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => String(req.user?.id || req.ip || 'admin'),
    message: {
      success: false,
      error: 'Too many admin requests. Please slow down and try again shortly.',
    },
  });

  const adminOtpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 6,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => String(req.user?.id || req.ip || 'admin-otp'),
    message: {
      success: false,
      error: 'Too many admin OTP requests. Please wait 15 minutes.',
    },
  });

  async function logAdminAction(adminEmail, action, targetId = null, metadata = {}) {
    try {
      await supabase.from('admin_audit_logs').insert({
        admin_email: String(adminEmail || '').toLowerCase(),
        action: String(action),
        target_id: targetId ? String(targetId) : null,
        metadata: metadata || {},
      });
    } catch (err) {
      console.warn('[admin] audit log warning:', err?.message);
    }
  }

  async function verifyAdminOtp(adminUser, rawOtp) {
    const cleanOtp = String(rawOtp || '').trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      return {
        ok: false,
        status: 400,
        error: 'A valid 6-digit admin OTP is required for this sensitive action.',
      };
    }

    const candidateHash = hashOtp(cleanOtp);

    // Try DB payout_otps first
    const { data: otpRow, error: dbErr } = await supabase
      .from('payout_otps')
      .select('*')
      .eq('event_id', ADMIN_OTP_SENTINEL_EVENT_ID)
      .eq('host_user_id', adminUser.id)
      .eq('used', false)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!dbErr && otpRow) {
      if (Number(otpRow.attempts || 0) >= ADMIN_OTP_MAX_ATTEMPTS) {
        await supabase.from('payout_otps').update({ used: true }).eq('id', otpRow.id);
        return {
          ok: false,
          status: 429,
          error: 'Admin OTP locked after 5 failed attempts. Request a new code.',
        };
      }
      if (new Date(otpRow.expires_at).getTime() < Date.now()) {
        await supabase.from('payout_otps').update({ used: true }).eq('id', otpRow.id);
        return {
          ok: false,
          status: 400,
          error: 'Admin OTP expired. Request a new 6-digit code.',
        };
      }
      if (!safeEqualHex(candidateHash, String(otpRow.otp_hash || ''))) {
        const nextAttempts = Number(otpRow.attempts || 0) + 1;
        await supabase
          .from('payout_otps')
          .update({
            attempts: nextAttempts,
            ...(nextAttempts >= ADMIN_OTP_MAX_ATTEMPTS ? { used: true } : {}),
          })
          .eq('id', otpRow.id);
        return {
          ok: false,
          status: 400,
          error: `Incorrect admin OTP (${Math.max(0, ADMIN_OTP_MAX_ATTEMPTS - nextAttempts)} attempts left).`,
        };
      }
      const { data: consumed } = await supabase
        .from('payout_otps')
        .update({ used: true })
        .eq('id', otpRow.id)
        .eq('used', false)
        .select('id')
        .maybeSingle();
      if (!consumed) {
        return { ok: false, status: 409, error: 'Admin OTP already used.' };
      }
      return { ok: true };
    }

    // Fallback to in-memory store (if payout_otps table hasn't been created yet)
    const mem = adminOtpMemory.get(adminUser.id);
    if (!mem || mem.used) {
      return {
        ok: false,
        status: 400,
        error: 'No active admin OTP found. Request a new 6-digit code first.',
      };
    }
    if (mem.attempts >= ADMIN_OTP_MAX_ATTEMPTS) {
      mem.used = true;
      return {
        ok: false,
        status: 429,
        error: 'Admin OTP locked after 5 failed attempts. Request a new code.',
      };
    }
    if (mem.expiresAt < Date.now()) {
      mem.used = true;
      return { ok: false, status: 400, error: 'Admin OTP expired. Request a new code.' };
    }
    if (!safeEqualHex(candidateHash, mem.hash)) {
      mem.attempts += 1;
      if (mem.attempts >= ADMIN_OTP_MAX_ATTEMPTS) mem.used = true;
      return { ok: false, status: 400, error: 'Incorrect admin OTP.' };
    }
    mem.used = true;
    return { ok: true };
  }

  // 1. POST /api/admin/otp/request
  app.post('/api/admin/otp/request', requireAdmin, adminOtpLimiter, async (req, res) => {
    if (!requireSupabase(res)) return;
    try {
      const adminUser = req.user;
      const actionLabel = String(req.body?.action || '').trim();
      const otpCode = String(crypto.randomInt(100000, 999999));
      const otpHash = hashOtp(otpCode);
      const expiresAtIso = new Date(Date.now() + ADMIN_OTP_TTL_MS).toISOString();

      adminOtpMemory.set(adminUser.id, {
        hash: otpHash,
        expiresAt: Date.now() + ADMIN_OTP_TTL_MS,
        attempts: 0,
        used: false,
      });

      try {
        await supabase
          .from('payout_otps')
          .update({ used: true })
          .eq('event_id', ADMIN_OTP_SENTINEL_EVENT_ID)
          .eq('host_user_id', adminUser.id)
          .eq('used', false);

        await supabase.from('payout_otps').insert({
          event_id: ADMIN_OTP_SENTINEL_EVENT_ID,
          host_user_id: adminUser.id,
          otp_hash: otpHash,
          expires_at: expiresAtIso,
          attempts: 0,
          used: false,
        });
      } catch {
        // in-memory fallback already saved
      }

      const mailRes = await sendAdminOtpEmail({
        email: adminUser.email,
        adminName: adminUser.user_metadata?.full_name || adminUser.email,
        otpCode,
        actionLabel,
      });

      if (!mailRes?.sent) {
        return res.status(502).json({
          success: false,
          error: mailRes?.error || 'Failed to send admin OTP email via Brevo.',
        });
      }

      await logAdminAction(adminUser.email, 'admin_otp_requested', adminUser.id, {
        actionLabel,
      });

      return res.json({
        success: true,
        message: `6-digit admin OTP sent to ${adminUser.email} (valid 10 minutes).`,
        expiresInMinutes: 10,
      });
    } catch (err) {
      console.error('POST /api/admin/otp/request failed:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 2. GET /api/admin/overview
  app.get('/api/admin/overview', requireAdmin, adminLimiter, async (_req, res) => {
    if (!requireSupabase(res)) return;
    try {
      const [
        paymentsRes,
        payoutsRes,
        roomsRes,
        eventsRes,
        reportsRes,
        authUsers,
        platformSettings,
      ] = await Promise.all([
        supabase
          .from('payments')
          .select('amount, service_fee, total_charged, status, payment_purpose')
          .then((r) => r)
          .catch(() => ({ data: [] })),
        supabase
          .from('payouts')
          .select('amount, fee, status')
          .then((r) => r)
          .catch(() => ({ data: [] })),
        supabase
          .from('rooms')
          .select('id, wallet_balance, wallet_withdrawn, payouts_frozen')
          .then((r) => r)
          .catch(() => ({ data: [] })),
        supabase
          .from('events')
          .select('id, wallet_balance, wallet_withdrawn, payouts_frozen')
          .then((r) => r)
          .catch(() => ({ data: [] })),
        supabase
          .from('event_reports')
          .select('id, status')
          .eq('status', 'open')
          .then((r) => r)
          .catch(() => ({ data: [] })),
        listAllAuthUsers().catch(() => []),
        getPlatformSettings(),
      ]);

      const paidPayments = (paymentsRes?.data || []).filter(
        (p) => String(p.status || '').toLowerCase() === 'paid'
      );
      const totalCollected = paidPayments.reduce(
        (sum, p) => sum + Math.round(Number(p.total_charged || p.amount || 0)),
        0
      );
      const serviceFeeRevenue = paidPayments.reduce(
        (sum, p) => sum + Math.round(Number(p.service_fee || 0)),
        0
      );
      const directUnlockRevenue = paidPayments
        .filter((p) => String(p.payment_purpose || '').toLowerCase() === 'host_direct_unlock')
        .reduce((sum, p) => sum + Math.round(Number(p.amount || 0)), 0);

      const completedPayoutFees = (payoutsRes?.data || [])
        .filter((p) => String(p.status || '').toUpperCase() === 'COMPLETED')
        .reduce((sum, p) => sum + Math.round(Number(p.fee || 0)), 0);

      const estimatedNetProfit =
        serviceFeeRevenue + directUnlockRevenue - completedPayoutFees;

      const allRooms = [
        ...(roomsRes?.data || []),
        ...(eventsRes?.data || []).filter(
          (e) => !(roomsRes?.data || []).some((r) => r.id === e.id)
        ),
      ];
      const openRoomWalletsOwed = allRooms.reduce((sum, r) => {
        const bal = Math.max(
          0,
          Math.round(Number(r.wallet_balance || 0) - Number(r.wallet_withdrawn || 0))
        );
        return sum + bal;
      }, 0);

      return res.json({
        success: true,
        kpis: {
          totalCollected,
          openRoomWalletsOwed,
          estimatedNetProfit,
          serviceFeeRevenue,
          directUnlockRevenue,
          completedPayoutFees,
          activeRoomsCount: allRooms.length,
          totalUsersCount: authUsers.length,
          openReportsCount: (reportsRes?.data || []).length,
        },
        platformSettings,
        health: {
          supabase: true,
          prowlpay: isProwlpayConfigured(),
          timestamp: new Date().toISOString(),
        },
      });
    } catch (err) {
      console.error('GET /api/admin/overview failed:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 3. GET /api/admin/transactions
  app.get('/api/admin/transactions', requireAdmin, adminLimiter, async (req, res) => {
    if (!requireSupabase(res)) return;
    try {
      const search = String(req.query.search || '').trim().toLowerCase();
      const statusFilter = String(req.query.status || '').trim().toLowerCase();

      const [paymentsRes, payoutsRes] = await Promise.all([
        supabase
          .from('payments')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200),
        supabase
          .from('payouts')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200),
      ]);

      let payments = paymentsRes.data || [];
      let payouts = payoutsRes.data || [];

      if (statusFilter && statusFilter !== 'all') {
        payments = payments.filter(
          (p) => String(p.status || '').toLowerCase() === statusFilter
        );
        payouts = payouts.filter(
          (p) => String(p.status || '').toLowerCase() === statusFilter
        );
      }

      if (search) {
        payments = payments.filter((p) =>
          [p.reference, p.provider_reference, p.mpesa_receipt, p.phone, p.customer_name]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(search))
        );
        payouts = payouts.filter((p) =>
          [p.idempotency_key, p.provider_transfer_id, p.provider_reference, p.phone_number]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(search))
        );
      }

      const csvRows = [
        ['type', 'id', 'event_id', 'phone', 'amount', 'fee', 'status', 'reference', 'created_at'],
        ...payments.map((p) => [
          'payment',
          p.id,
          p.event_id || '',
          p.phone || '',
          p.total_charged || p.amount || 0,
          p.service_fee || 0,
          p.status || '',
          p.mpesa_receipt || p.reference || '',
          p.created_at || '',
        ]),
        ...payouts.map((p) => [
          'payout',
          p.id,
          p.event_id || '',
          p.phone_number || '',
          p.amount || 0,
          p.fee || 0,
          p.status || '',
          p.provider_reference || p.provider_transfer_id || '',
          p.created_at || '',
        ]),
      ];
      const csv = csvRows
        .map((row) =>
          row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')
        )
        .join('\n');

      return res.json({ success: true, payments, payouts, csv });
    } catch (err) {
      console.error('GET /api/admin/transactions failed:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 4. POST /api/admin/transactions/:type/:id/recheck
  app.post(
    '/api/admin/transactions/:type/:id/recheck',
    requireAdmin,
    adminLimiter,
    async (req, res) => {
      if (!requireSupabase(res)) return;
      try {
        const type = String(req.params.type || '').toLowerCase();
        const id = String(req.params.id || '').trim();

        if (type === 'payout') {
          const { data: payout } = await supabase
            .from('payouts')
            .select('*')
            .eq('id', id)
            .maybeSingle();
          if (!payout) {
            return res.status(404).json({ success: false, error: 'Payout not found.' });
          }
          let synced = await syncInFlightPayoutRow(payout);
          if (payout.provider_transfer_id && synced.status === payout.status) {
            const live = await getProwlpayTransferStatus(payout.provider_transfer_id);
            if (live?.status && live.status !== payout.status) {
              const { data: updated } = await supabase
                .from('payouts')
                .update({
                  status: live.status,
                  provider_reference: live.providerReference || payout.provider_reference,
                  fee: live.fee ?? payout.fee,
                  error_message: live.errorMessage || payout.error_message,
                })
                .eq('id', payout.id)
                .select()
                .single();
              if (updated) synced = updated;
              if (live.status === 'COMPLETED' && payout.status !== 'COMPLETED') {
                await incrementEventWalletField(
                  payout.event_id,
                  'wallet_withdrawn',
                  Number(payout.amount || 0)
                );
              }
            }
          }
          await logAdminAction(req.user.email, 'recheck_payout', id, {
            status: synced.status,
          });
          return res.json({ success: true, type: 'payout', record: synced });
        }

        if (type === 'payment') {
          const { data: payment } = await supabase
            .from('payments')
            .select('*')
            .eq('id', id)
            .maybeSingle();
          if (!payment) {
            return res.status(404).json({ success: false, error: 'Payment not found.' });
          }
          const providerRef = String(payment.provider_reference || '').trim();
          if (!providerRef) {
            return res.json({ success: true, type: 'payment', record: payment });
          }
          const isDirect = String(payment.provider || '') === 'prowlpay_direct_stk';
          const live = isDirect
            ? await getProwlpayDirectStkStatus(providerRef)
            : await getProwlpayB2cTopupStatus(providerRef);

          let updatedRecord = payment;
          if (live?.status && live.status !== payment.status) {
            const { data: updated } = await supabase
              .from('payments')
              .update({
                status: live.status,
                mpesa_receipt: live.receipt || payment.mpesa_receipt,
              })
              .eq('id', payment.id)
              .select()
              .single();
            if (updated) updatedRecord = updated;

            if (
              live.status === 'paid' &&
              payment.status !== 'paid' &&
              payment.event_id &&
              String(payment.payment_purpose || 'guest_ticket') === 'guest_ticket'
            ) {
              if (!isDirect) {
                await incrementEventWalletField(
                  payment.event_id,
                  'wallet_balance',
                  Number(payment.amount || 0)
                );
              }
              await confirmAttendeePayment({
                eventId: payment.event_id,
                userEmail: payment.user_email || null,
                customerName: payment.customer_name || 'Guest',
                phone: payment.phone || '',
                amount: Number(payment.amount || 0),
                receipt: live.receipt || payment.reference,
              });
            }
          }
          await logAdminAction(req.user.email, 'recheck_payment', id, {
            status: updatedRecord.status,
          });
          return res.json({ success: true, type: 'payment', record: updatedRecord });
        }

        return res.status(400).json({
          success: false,
          error: 'type must be "payment" or "payout".',
        });
      } catch (err) {
        console.error('POST /api/admin/transactions/:type/:id/recheck failed:', err);
        return res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 5. GET /api/admin/rooms
  app.get('/api/admin/rooms', requireAdmin, adminLimiter, async (_req, res) => {
    if (!requireSupabase(res)) return;
    try {
      const [roomsRes, eventsRes, guestsRes] = await Promise.all([
        supabase.from('rooms').select('*').order('created_at', { ascending: false }),
        supabase.from('events').select('*').order('created_at', { ascending: false }).then((r) => r).catch(() => ({ data: [] })),
        supabase.from('guests').select('id, room_id, paid').then((r) => r).catch(() => ({ data: [] })),
      ]);

      const guestCounts = new Map();
      for (const g of guestsRes?.data || []) {
        const cur = guestCounts.get(g.room_id) || { total: 0, paid: 0 };
        cur.total += 1;
        if (g.paid) cur.paid += 1;
        guestCounts.set(g.room_id, cur);
      }

      const byId = new Map();
      for (const r of roomsRes?.data || []) {
        const gc = guestCounts.get(r.id) || { total: 0, paid: 0 };
        byId.set(r.id, {
          id: r.id,
          name: r.name,
          type: r.type,
          date: r.date,
          location: r.location,
          inviteCode: r.invite_code,
          hostName: r.created_by || 'Host',
          hostEmail: r.host_email || '',
          payoutType: r.payout_type || 'room_wallet',
          costPerPerson: Number(r.cost_per_person || 0),
          totalBudget: Number(r.total_budget || 0),
          walletBalance: Number(r.wallet_balance || 0),
          walletWithdrawn: Number(r.wallet_withdrawn || 0),
          guestCount: gc.total,
          paidCount: gc.paid,
          payoutsFrozen: Boolean(r.payouts_frozen),
          createdAt: r.created_at,
        });
      }
      for (const e of eventsRes?.data || []) {
        if (byId.has(e.id)) continue;
        byId.set(e.id, {
          id: e.id,
          name: e.title || e.name || 'Monte Event',
          type: e.type || 'Custom',
          date: e.date || '',
          location: e.location || '',
          inviteCode: e.invite_code || '',
          hostName: e.created_by || 'Host',
          hostEmail: e.host_email || '',
          payoutType: e.payout_type || 'room_wallet',
          costPerPerson: Number(e.cost_per_person || e.ticket_price || 0),
          totalBudget: Number(e.total_budget || 0),
          walletBalance: Number(e.wallet_balance || 0),
          walletWithdrawn: Number(e.wallet_withdrawn || 0),
          guestCount: 0,
          paidCount: 0,
          payoutsFrozen: Boolean(e.payouts_frozen),
          createdAt: e.created_at,
        });
      }

      return res.json({ success: true, rooms: Array.from(byId.values()) });
    } catch (err) {
      console.error('GET /api/admin/rooms failed:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 6. POST /api/admin/rooms/:eventId/freeze
  app.post('/api/admin/rooms/:eventId/freeze', requireAdmin, adminLimiter, async (req, res) => {
    if (!requireSupabase(res)) return;
    try {
      const { eventId } = req.params;
      const { data: room } = await supabase
        .from('rooms')
        .select('id, name, payouts_frozen')
        .eq('id', eventId)
        .maybeSingle();
      const { data: ev } = await supabase
        .from('events')
        .select('id, payouts_frozen')
        .eq('id', eventId)
        .maybeSingle();

      if (!room && !ev) {
        return res.status(404).json({ success: false, error: 'Room not found.' });
      }
      const currentFrozen = Boolean(room?.payouts_frozen ?? ev?.payouts_frozen ?? false);
      const nextFrozen =
        typeof req.body?.frozen === 'boolean' ? req.body.frozen : !currentFrozen;

      await Promise.allSettled([
        supabase.from('rooms').update({ payouts_frozen: nextFrozen }).eq('id', eventId),
        supabase.from('events').update({ payouts_frozen: nextFrozen }).eq('id', eventId),
      ]);

      await logAdminAction(req.user.email, nextFrozen ? 'freeze_room_payouts' : 'unfreeze_room_payouts', eventId, {
        roomName: room?.name || '',
        payoutsFrozen: nextFrozen,
      });

      return res.json({ success: true, eventId, payoutsFrozen: nextFrozen });
    } catch (err) {
      console.error('POST /api/admin/rooms/:eventId/freeze failed:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 7. DELETE /api/admin/rooms/:eventId
  app.delete('/api/admin/rooms/:eventId', requireAdmin, adminLimiter, async (req, res) => {
    if (!requireSupabase(res)) return;
    try {
      const { eventId } = req.params;
      const reason = String(req.body?.reason || 'Removed by admin').trim();
      await Promise.allSettled([
        supabase.from('guests').delete().eq('room_id', eventId),
        supabase.from('expenses').delete().eq('room_id', eventId),
        supabase.from('messages').delete().eq('room_id', eventId),
        supabase.from('rooms').delete().eq('id', eventId),
        supabase.from('events').delete().eq('id', eventId),
      ]);

      await logAdminAction(req.user.email, 'delete_room', eventId, { reason });
      return res.json({ success: true, eventId });
    } catch (err) {
      console.error('DELETE /api/admin/rooms/:eventId failed:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 8. GET /api/admin/users
  app.get('/api/admin/users', requireAdmin, adminLimiter, async (_req, res) => {
    if (!requireSupabase(res)) return;
    try {
      const [authUsers, profilesRes, roomsRes, paymentsRes] = await Promise.all([
        listAllAuthUsers(),
        supabase.from('profiles').select('*').then((r) => r).catch(() => ({ data: [] })),
        supabase.from('rooms').select('id, host_email, created_by').then((r) => r).catch(() => ({ data: [] })),
        supabase.from('payments').select('id, user_id, status').then((r) => r).catch(() => ({ data: [] })),
      ]);

      const profileById = new Map();
      for (const p of profilesRes?.data || []) {
        profileById.set(p.id, p);
      }

      const eventCountByEmail = new Map();
      for (const r of roomsRes?.data || []) {
        const em = String(r.host_email || '').trim().toLowerCase();
        if (em) eventCountByEmail.set(em, (eventCountByEmail.get(em) || 0) + 1);
      }

      const paymentCountByUid = new Map();
      for (const p of paymentsRes?.data || []) {
        if (p.user_id) {
          paymentCountByUid.set(p.user_id, (paymentCountByUid.get(p.user_id) || 0) + 1);
        }
      }

      const users = authUsers.map((u) => {
        const p = profileById.get(u.id);
        const emailLower = String(u.email || '').trim().toLowerCase();
        const meta = u.user_metadata || {};
        return {
          id: u.id,
          name: p?.name || meta.full_name || meta.name || emailLower.split('@')[0] || 'Member',
          username: p?.username || meta.username || '',
          email: u.email || p?.email || '',
          phone: p?.phone || meta.phone || '',
          avatarUrl: p?.avatar_url || meta.avatar_url || meta.picture || '',
          isBanned: Boolean(p?.is_banned),
          eventsCount: eventCountByEmail.get(emailLower) || 0,
          paymentsCount: paymentCountByUid.get(u.id) || 0,
          createdAt: u.created_at,
        };
      });

      return res.json({ success: true, users });
    } catch (err) {
      console.error('GET /api/admin/users failed:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 9. POST /api/admin/users/:userId/ban (requires valid admin OTP)
  app.post('/api/admin/users/:userId/ban', requireAdmin, adminLimiter, async (req, res) => {
    if (!requireSupabase(res)) return;
    try {
      const { userId } = req.params;
      const otpCheck = await verifyAdminOtp(req.user, req.body?.otp);
      if (!otpCheck.ok) {
        return res.status(otpCheck.status).json({ success: false, error: otpCheck.error });
      }

      const { data: existing } = await supabase
        .from('profiles')
        .select('id, name, email, is_banned')
        .eq('id', userId)
        .maybeSingle();

      let targetEmail = String(existing?.email || '').trim();
      let targetName = String(existing?.name || '').trim();
      if (!targetEmail || !targetName) {
        try {
          const { data: authData } = await supabase.auth.admin.getUserById(userId);
          if (authData?.user) {
            if (!targetEmail) targetEmail = String(authData.user.email || '').trim();
            if (!targetName) {
              targetName = String(
                authData.user.user_metadata?.full_name ||
                  authData.user.user_metadata?.name ||
                  targetEmail.split('@')[0] ||
                  'Member'
              ).trim();
            }
          }
        } catch {
          // ignore lookup failure
        }
      }

      const nextBanned =
        typeof req.body?.banned === 'boolean' ? req.body.banned : !Boolean(existing?.is_banned);

      if (existing) {
        await supabase.from('profiles').update({ is_banned: nextBanned }).eq('id', userId);
      } else {
        await supabase.from('profiles').upsert({
          id: userId,
          name: targetName || 'Suspended User',
          email: targetEmail || null,
          username: `user_${userId.slice(0, 6)}`,
          is_banned: nextBanned,
        });
      }

      // Enforce full Supabase Auth login lockout on ban (and cleanly restore on unban)
      try {
        await supabase.auth.admin.updateUserById(userId, {
          ban_duration: nextBanned ? '876000h' : 'none',
        });
      } catch (authBanErr) {
        console.warn('[admin] Supabase auth ban_duration warning:', authBanErr?.message);
      }

      // Send Brevo notification email to the user on ban or unban
      let emailSent = false;
      if (targetEmail) {
        const mailRes = nextBanned
          ? await sendAccountBannedEmail({
              email: targetEmail,
              name: targetName,
              reason: String(req.body?.reason || '').trim(),
            })
          : await sendAccountUnbannedEmail({
              email: targetEmail,
              name: targetName,
              frontendUrl:
                (process.env.FRONTEND_URL || 'https://monte-gg.github.io/monte-events').replace(
                  /\/+$/,
                  ''
                ),
            });
        emailSent = Boolean(mailRes?.sent);
      }

      await logAdminAction(
        req.user.email,
        nextBanned ? 'ban_user' : 'unban_user',
        userId,
        { email: targetEmail, isBanned: nextBanned, emailSent }
      );

      return res.json({ success: true, userId, isBanned: nextBanned, emailSent });
    } catch (err) {
      console.error('POST /api/admin/users/:userId/ban failed:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 10. GET /api/admin/reports & PATCH /api/admin/reports/:reportId
  app.get('/api/admin/reports', requireAdmin, adminLimiter, async (req, res) => {
    if (!requireSupabase(res)) return;
    try {
      const statusFilter = String(req.query.status || '').trim().toLowerCase();
      let query = supabase
        .from('event_reports')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);
      if (statusFilter && statusFilter !== 'all') {
        query = query.eq('status', statusFilter);
      }
      const { data: reports, error } = await query;
      if (error) throw error;
      return res.json({ success: true, reports: reports || [] });
    } catch (err) {
      console.error('GET /api/admin/reports failed:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  app.patch('/api/admin/reports/:reportId', requireAdmin, adminLimiter, async (req, res) => {
    if (!requireSupabase(res)) return;
    try {
      const { reportId } = req.params;
      const status = String(req.body?.status || '').trim().toLowerCase();
      if (!['open', 'dismissed', 'resolved'].includes(status)) {
        return res.status(400).json({
          success: false,
          error: 'status must be open, dismissed, or resolved.',
        });
      }
      const { data: updated, error } = await supabase
        .from('event_reports')
        .update({ status })
        .eq('id', reportId)
        .select()
        .single();
      if (error) throw error;

      await logAdminAction(req.user.email, 'update_report_status', reportId, { status });
      return res.json({ success: true, report: updated });
    } catch (err) {
      console.error('PATCH /api/admin/reports/:reportId failed:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 11. PATCH /api/admin/settings (requires valid admin OTP when toggling payouts_frozen or changing fees)
  app.patch('/api/admin/settings', requireAdmin, adminLimiter, async (req, res) => {
    if (!requireSupabase(res)) return;
    try {
      const current = await getPlatformSettings();
      const body = req.body || {};

      const isSensitiveChange =
        (body.payouts_frozen !== undefined &&
          Boolean(body.payouts_frozen) !== Boolean(current.payouts_frozen)) ||
        (body.direct_unlock_fee !== undefined &&
          Number(body.direct_unlock_fee) !== Number(current.direct_unlock_fee)) ||
        (body.max_payout_kes !== undefined &&
          Number(body.max_payout_kes) !== Number(current.max_payout_kes));

      if (isSensitiveChange) {
        const otpCheck = await verifyAdminOtp(req.user, body.otp);
        if (!otpCheck.ok) {
          return res.status(otpCheck.status).json({ success: false, error: otpCheck.error });
        }
      }

      const patch = {
        id: 1,
        payouts_frozen:
          body.payouts_frozen !== undefined
            ? Boolean(body.payouts_frozen)
            : Boolean(current.payouts_frozen),
        announcement_text:
          body.announcement_text !== undefined
            ? String(body.announcement_text).trim()
            : current.announcement_text,
        announcement_active:
          body.announcement_active !== undefined
            ? Boolean(body.announcement_active)
            : Boolean(current.announcement_active),
        direct_unlock_fee:
          body.direct_unlock_fee !== undefined
            ? Math.max(1, Math.round(Number(body.direct_unlock_fee) || 40))
            : Number(current.direct_unlock_fee || 40),
        max_payout_kes:
          body.max_payout_kes !== undefined
            ? Math.max(100, Math.round(Number(body.max_payout_kes) || 50000))
            : Number(current.max_payout_kes || 50000),
        updated_at: new Date().toISOString(),
      };

      const { data: saved, error } = await supabase
        .from('platform_settings')
        .upsert(patch)
        .select()
        .single();
      if (error) throw error;

      await logAdminAction(req.user.email, 'update_platform_settings', '1', {
        payouts_frozen: saved.payouts_frozen,
        announcement_active: saved.announcement_active,
        direct_unlock_fee: saved.direct_unlock_fee,
        max_payout_kes: saved.max_payout_kes,
      });

      return res.json({ success: true, settings: saved });
    } catch (err) {
      console.error('PATCH /api/admin/settings failed:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 12. GET /api/admin/audit-logs
  app.get('/api/admin/audit-logs', requireAdmin, adminLimiter, async (_req, res) => {
    if (!requireSupabase(res)) return;
    try {
      const { data: logs, error } = await supabase
        .from('admin_audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      return res.json({ success: true, logs: logs || [] });
    } catch (err) {
      console.error('GET /api/admin/audit-logs failed:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });
}
