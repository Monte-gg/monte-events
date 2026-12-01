import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { supabase, isSupabaseConfigured } from './supabase.js';
import {
  sendAccountDeletedEmail,
  sendConfirmEmailViaBrevo,
  sendHostWithdrawalAlertEmail,
  sendPasswordResetEmail,
  sendPaymentConfirmedToGuestEmail,
  sendPaymentSubmittedToHostEmail,
  sendRoomJoinedEmail,
  sendWelcomeEmail,
  sendWithdrawalOtpEmail,
} from './mailer.js';
import {
  calculateServiceFee,
  createProwlpayPaymentChannel,
  getProwlpayB2cTopupStatus,
  getProwlpayDirectStkStatus,
  getProwlpayTransferStatus,
  initiateProwlpayB2cTopup,
  initiateProwlpayDirectStk,
  initiateProwlpayTransfer,
  isProwlpayConfigured,
  normalizeKenyanPhone,
} from './prowlpay.js';
import {
  validateEmailWithMx,
  validateKenyanPhone,
  validateStrongPassword,
} from './validation.js';
import { registerAdminRoutes } from './adminRoutes.js';

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT) || 3000;
const FRONTEND_URL = (
  process.env.FRONTEND_URL || 'https://monte-gg.github.io/monte-events'
).replace(/\/+$/, '');

const DEFAULT_CORS_ORIGINS = [
  'https://monte-gg.github.io',
  'https://localhost',
  'capacitor://localhost',
];

const configuredOrigins = (
  process.env.CORS_ORIGIN || DEFAULT_CORS_ORIGINS.join(',')
)
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter((o) => Boolean(o) && o !== '*');

const allowedOrigins = new Set([
  ...DEFAULT_CORS_ORIGINS,
  ...configuredOrigins,
]);

app.use(helmet());

app.use(
  cors({
    origin(origin, callback) {
      // Allow same-origin / server-to-server / native requests without Origin header
      if (!origin) return callback(null, true);
      const normalized = origin.replace(/\/+$/, '');
      if (allowedOrigins.has(normalized)) {
        return callback(null, true);
      }
      return callback(new Error(`CORS blocked for origin: ${origin}`));
    },
    credentials: true,
  })
);

app.use(express.json({ limit: '1mb' }));

// Global & sensitive endpoint rate limiters
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many requests. Please slow down and try again shortly.' },
});

const stkLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => String(req.user?.id || req.ip || 'anon'),
  message: {
    success: false,
    error: 'Too many M-PESA payment attempts. Please wait 10 minutes before trying again.',
  },
});

const payoutLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => String(req.user?.id || req.ip || 'anon'),
  message: {
    success: false,
    error: 'Too many withdrawal requests. Please wait 15 minutes before trying again.',
  },
});

app.use('/api', apiLimiter);

// Shared JWT authentication middleware — verifies Supabase Bearer token and attaches req.user
async function requireAuth(req, res, next) {
  if (!requireSupabase(res)) return;
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required. Please sign in first.',
      });
    }
    const { data: userData, error: userErr } = await supabase.auth.getUser(token);
    if (userErr || !userData?.user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired session. Please sign in again.',
      });
    }
    req.user = userData.user;
    return next();
  } catch (err) {
    console.error('[auth] requireAuth error:', err?.message);
    return res.status(401).json({
      success: false,
      error: 'Authentication verification failed.',
    });
  }
}

async function getPlatformSettings() {
  const defaults = {
    id: 1,
    payouts_frozen: false,
    announcement_text: '',
    announcement_active: false,
    direct_unlock_fee: 40,
    max_payout_kes: 50000,
  };
  if (!supabase) return defaults;
  try {
    const { data, error } = await supabase
      .from('platform_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle();
    if (error || !data) return defaults;
    return {
      ...defaults,
      ...data,
      direct_unlock_fee: Math.max(1, Math.round(Number(data.direct_unlock_fee ?? 40))),
      max_payout_kes: Math.max(100, Math.round(Number(data.max_payout_kes ?? 50000))),
    };
  } catch {
    return defaults;
  }
}

async function isUserBanned(userId) {
  if (!supabase || !userId) return false;
  try {
    const { data } = await supabase
      .from('profiles')
      .select('is_banned')
      .eq('id', userId)
      .maybeSingle();
    return Boolean(data?.is_banned);
  } catch {
    return false;
  }
}

function requireSupabase(res) {
  if (!isSupabaseConfigured || !supabase) {
    res.status(503).json({
      error: 'Database is not configured on the server yet.',
    });
    return false;
  }
  return true;
}

function generateInviteCode() {
  return `MONTE-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
}

function buildInviteLink(code) {
  return `${FRONTEND_URL}/?join=${encodeURIComponent(code)}`;
}

// Health check
app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'monte-events-api',
    database: isSupabaseConfigured ? 'configured' : 'unconfigured',
    timestamp: new Date().toISOString(),
  });
});

// GET /api/members — list registered Monte Events platform members (all auth users incl. Google sign-ups)
async function listAllAuthUsers() {
  const all = [];
  const perPage = 200;
  for (let page = 1; page <= 25; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const batch = data?.users || [];
    all.push(...batch);
    if (batch.length < perPage) break;
  }
  return all;
}

app.get('/api/members', async (_req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const [authUsers, profilesRes] = await Promise.all([
      listAllAuthUsers(),
      supabase
        .from('profiles')
        .select(
          'id, name, username, bio, location, member_since, avatar_url, initials, preferred_types, email'
        )
        .then((r) => r)
        .catch(() => ({ data: null, error: null })),
    ]);

    const usersData = { users: authUsers };

    const profileById = new Map();
    for (const p of profilesRes?.data || []) {
      profileById.set(p.id, p);
    }

    const members = (usersData?.users || []).map((u) => {
      const p = profileById.get(u.id);
      const meta = u.user_metadata || {};
      const name =
        p?.name ||
        meta.full_name ||
        meta.name ||
        (u.email ? u.email.split('@')[0] : 'Monte Member');
      const username =
        p?.username ||
        String(name)
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, '') ||
        'member';
      const parts = String(name).trim().split(/\s+/);
      const initials =
        p?.initials ||
        ((parts[0]?.[0] || 'M') + (parts[1]?.[0] || parts[0]?.[1] || 'E')).toUpperCase();
      const createdDate = u.created_at ? new Date(u.created_at) : new Date();
      const memberSince =
        p?.member_since ||
        createdDate.toLocaleDateString('en-US', {
          month: 'short',
          year: 'numeric',
        });

      return {
        id: u.id,
        name,
        username,
        email: u.email || p?.email || '',
        bio: p?.bio || 'Monte Events community member',
        location: p?.location || 'Nairobi, KE',
        memberSince,
        avatarUrl: p?.avatar_url || meta.avatar_url || meta.picture || '',
        coverUrl: meta.cover_url || '',
        whatsappNumber: meta.whatsapp_number || meta.phone || '',
        initials,
        preferredTypes:
          Array.isArray(p?.preferred_types) && p.preferred_types.length > 0
            ? p.preferred_types
            : ['Roadtrip', 'Birthday'],
      };
    });

    res.json({ members });
  } catch (err) {
    console.error('GET /api/members failed:', err);
    res.status(500).json({ error: err.message || 'Failed to fetch members' });
  }
});

// POST /api/profile/sync — guarantee every signed-in user (incl. Google sign-ups) has a public.profiles row
// so they ALWAYS appear in the Members directory. Uses the service role, so RLS can never block it.
app.post('/api/profile/sync', requireAuth, async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const authUser = req.user;

    const meta = authUser.user_metadata || {};
    const body = req.body || {};
    const email = String(authUser.email || '').trim();
    const name = String(
      body.name || meta.full_name || meta.name || (email ? email.split('@')[0] : 'Monte Member')
    ).trim();
    const parts = name.split(/\s+/);
    const initials = (
      (parts[0]?.[0] || 'M') + (parts[1]?.[0] || parts[0]?.[1] || 'E')
    ).toUpperCase();
    const baseUsername =
      String(body.username || meta.username || name)
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '') || 'member';
    const avatarUrl = String(body.avatarUrl || meta.avatar_url || meta.picture || '');

    const { data: existing } = await supabase
      .from('profiles')
      .select('id, name, username, avatar_url, email')
      .eq('id', authUser.id)
      .maybeSingle();

    if (existing) {
      const patch = {};
      if (!existing.email && email) patch.email = email;
      if (!existing.name) patch.name = name;
      if (!existing.avatar_url && avatarUrl) patch.avatar_url = avatarUrl;
      if (Object.keys(patch).length > 0) {
        await supabase.from('profiles').update(patch).eq('id', authUser.id);
      }
      return res.json({ ok: true, created: false });
    }

    const memberSince = new Date(authUser.created_at || Date.now()).toLocaleDateString('en-US', {
      month: 'short',
      year: 'numeric',
    });
    const row = {
      id: authUser.id,
      name,
      username: baseUsername,
      email,
      bio: String(meta.bio || 'Monte Events community member'),
      location: String(meta.location || 'Nairobi, KE'),
      phone: String(meta.phone || ''),
      member_since: memberSince,
      avatar_url: avatarUrl,
      initials,
      preferred_types: Array.isArray(meta.preferred_types) && meta.preferred_types.length > 0
        ? meta.preferred_types
        : ['Roadtrip', 'Birthday'],
    };
    let { error } = await supabase.from('profiles').upsert(row);
    if (error) {
      // Retry once with a unique username in case of a unique-constraint clash
      row.username = `${baseUsername}_${authUser.id.slice(0, 4)}`;
      ({ error } = await supabase.from('profiles').upsert(row));
    }
    if (error) {
      console.warn('[profile/sync] upsert warning:', error.message);
      return res.status(200).json({ ok: false, error: error.message });
    }
    return res.json({ ok: true, created: true });
  } catch (err) {
    console.error('POST /api/profile/sync failed:', err);
    return res.status(500).json({ ok: false, error: err.message || 'Profile sync failed.' });
  }
});

// GET /api/rooms — list all event rooms with their guests
app.get('/api/rooms', async (_req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const [{ data: rooms, error: roomsErr }, { data: guests, error: guestsErr }, expensesRes] =
      await Promise.all([
        supabase
          .from('rooms')
          .select('*')
          .order('created_at', { ascending: false }),
        supabase
          .from('guests')
          .select('*')
          .order('created_at', { ascending: true }),
        supabase
          .from('expenses')
          .select('*')
          .order('created_at', { ascending: false })
          .then((r) => r)
          .catch(() => ({ data: [], error: null })),
      ]);

    if (roomsErr) throw roomsErr;
    if (guestsErr) throw guestsErr;

    const guestsByRoom = new Map();
    for (const g of guests || []) {
      const list = guestsByRoom.get(g.room_id) || [];
      list.push(g);
      guestsByRoom.set(g.room_id, list);
    }

    const expensesByRoom = new Map();
    for (const ex of expensesRes?.data || []) {
      const list = expensesByRoom.get(ex.room_id) || [];
      list.push(ex);
      expensesByRoom.set(ex.room_id, list);
    }

    const enriched = (rooms || []).map((room) => ({
      ...room,
      invite_link: buildInviteLink(room.invite_code),
      guests: guestsByRoom.get(room.id) || [],
      expenses: expensesByRoom.get(room.id) || [],
    }));

    res.json({ rooms: enriched });
  } catch (err) {
    console.error('GET /api/rooms failed:', err);
    res.status(500).json({ error: err.message || 'Failed to fetch rooms' });
  }
});

// GET /api/rooms/invite/:code — public event preview without requiring login
app.get('/api/rooms/invite/:code', async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const code = String(req.params.code || '').trim();
    if (!code) {
      return res.status(400).json({ error: 'Invite code is required' });
    }

    const { data: room, error: roomErr } = await supabase
      .from('rooms')
      .select('*')
      .ilike('invite_code', code)
      .maybeSingle();

    if (roomErr) throw roomErr;
    if (!room) {
      return res.status(404).json({ error: 'Event invite not found' });
    }

    const { data: guests } = await supabase
      .from('guests')
      .select('paid, payment_status')
      .eq('room_id', room.id);

    const paidCount = (guests || []).filter(
      (g) => g.paid || g.payment_status === 'confirmed'
    ).length;

    res.json({
      preview: {
        id: room.id,
        name: room.name,
        type: room.type,
        custom_type: room.custom_type,
        date: room.date,
        location: room.location,
        description: room.description,
        cover_image: room.cover_image,
        cover_gradient: room.cover_gradient,
        cost_per_person: Number(room.cost_per_person || 0),
        max_guests: Number(room.max_guests || 10),
        guest_count: (guests || []).length,
        paid_count: paidCount,
        invite_code: room.invite_code,
        created_by: room.created_by,
      },
    });
  } catch (err) {
    console.error('GET /api/rooms/invite/:code failed:', err);
    res.status(500).json({ error: err.message || 'Failed to load invite preview' });
  }
});

// POST /api/rooms — create a new event room (+ optional initial guests)
app.post('/api/rooms', async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const {
      name,
      type = 'Roadtrip',
      custom_type = null,
      date,
      location = 'Nairobi, KE',
      description = '',
      cover_image = '',
      cover_gradient = 'from-[#0B2E8F] via-[#1A6BFF] to-[#2B7FFF]',
      total_budget = 0,
      max_guests = 10,
      cost_per_person = 0,
      invite_code,
      budget_breakdown = {
        Transport: 0,
        Food: 0,
        Venue: 0,
        DJ: 0,
        Misc: 0,
      },
      created_by = 'Monte Host',
      host_email = null,
      mpesa_type = null,
      mpesa_number = null,
      mpesa_account = null,
      mpesa_name = null,
      payout_type = 'room_wallet',
      host_mpesa_phone = null,
      prowlpay_channel_id = null,
      payout_account = null,
      payout_reference = null,
      direct_unlock_paid = false,
      direct_unlock_reference = null,
      activities = [],
      main_guests = [],
      sub_events = [],
      location_pin_url = null,
      guests = [],
      expenses = [],
    } = req.body || {};

    if (!name || !date) {
      return res.status(400).json({ error: 'name and date are required' });
    }

    const code = invite_code || generateInviteCode();

    const basePayload = {
      name,
      type,
      custom_type,
      date,
      location,
      description,
      cover_image,
      cover_gradient,
      total_budget: Number(total_budget) || 0,
      max_guests: Number(max_guests) || 10,
      cost_per_person: Number(cost_per_person) || 0,
      invite_code: code,
      budget_breakdown,
      created_by,
    };

    const fullPayload = {
      ...basePayload,
      ...(mpesa_type ? { mpesa_type } : {}),
      ...(mpesa_number ? { mpesa_number } : {}),
      ...(mpesa_account ? { mpesa_account } : {}),
      ...(mpesa_name ? { mpesa_name } : {}),
      ...(payout_type ? { payout_type } : {}),
      ...(host_mpesa_phone ? { host_mpesa_phone } : {}),
      ...(prowlpay_channel_id ? { prowlpay_channel_id } : {}),
      ...(payout_account ? { payout_account } : {}),
      ...(payout_reference ? { payout_reference } : {}),
      ...(direct_unlock_paid ? { direct_unlock_paid: true } : {}),
      ...(direct_unlock_reference ? { direct_unlock_reference } : {}),
      ...(host_email ? { host_email } : {}),
      ...(Array.isArray(activities) && activities.length > 0 ? { activities } : {}),
      ...(Array.isArray(main_guests) && main_guests.length > 0 ? { main_guests } : {}),
      ...(Array.isArray(sub_events) && sub_events.length > 0 ? { sub_events } : {}),
      ...(location_pin_url ? { location_pin_url } : {}),
    };

    let { data: room, error: roomErr } = await supabase
      .from('rooms')
      .insert(fullPayload)
      .select()
      .single();

    // Graceful fallback if new M-PESA columns haven't been migrated yet
    if (roomErr && /column .* does not exist/i.test(roomErr.message || '')) {
      const retry = await supabase
        .from('rooms')
        .insert(basePayload)
        .select()
        .single();
      room = retry.data;
      roomErr = retry.error;
    }

    if (roomErr) throw roomErr;

    let insertedGuests = [];
    if (Array.isArray(guests) && guests.length > 0) {
      const payload = guests.map((g) => ({
        room_id: room.id,
        name: g.name,
        phone: g.phone || '',
        email: g.email || '',
        initials:
          g.initials ||
          String(g.name || 'G')
            .split(' ')
            .map((p) => p[0])
            .join('')
            .slice(0, 2)
            .toUpperCase(),
        avatar_color: g.avatar_color || g.avatarColor || '#1A6BFF',
        amount: Number(g.amount ?? room.cost_per_person) || 0,
        paid: Boolean(g.paid),
        online: Boolean(g.online),
        paid_at: g.paid ? new Date().toISOString() : null,
      }));

      const { data: gData, error: gErr } = await supabase
        .from('guests')
        .insert(payload)
        .select();

      if (gErr) throw gErr;
      insertedGuests = gData || [];
    }

    let insertedExpenses = [];
    if (Array.isArray(expenses) && expenses.length > 0) {
      const expPayload = expenses.map((ex) => ({
        room_id: room.id,
        title: String(ex.title || '').trim(),
        category: ex.category || 'Other',
        amount: Number(ex.amount) || 0,
        paid_by: String(ex.paid_by || ex.paidBy || created_by || 'Host').trim(),
      })).filter((ex) => ex.title && ex.amount > 0);
      if (expPayload.length > 0) {
        const { data: eData } = await supabase
          .from('expenses')
          .insert(expPayload)
          .select();
        insertedExpenses = eData || [];
      }
    }

    res.status(201).json({
      room: {
        ...room,
        invite_link: buildInviteLink(room.invite_code),
        guests: insertedGuests,
        expenses: insertedExpenses,
      },
    });
  } catch (err) {
    console.error('POST /api/rooms failed:', err);
    res.status(500).json({ error: err.message || 'Failed to create room' });
  }
});

// PATCH /api/rooms/:id — update room budget, guest limit, location pin, activities, main guests, or sub-events
app.patch('/api/rooms/:id', async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const { id } = req.params;
    const allowed = [
      'total_budget',
      'max_guests',
      'cost_per_person',
      'location',
      'location_pin_url',
      'activities',
      'main_guests',
      'sub_events',
      'mpesa_type',
      'mpesa_number',
      'mpesa_account',
      'mpesa_name',
      'payout_type',
      'prowlpay_channel_id',
      'payout_account',
      'payout_reference',
      'direct_unlock_paid',
      'direct_unlock_reference',
      'host_mpesa_phone',
    ];
    const updates = {};
    for (const key of allowed) {
      if (req.body && req.body[key] !== undefined) {
        updates[key] = req.body[key];
      }
    }
    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: 'No valid update fields provided' });
    }
    const { data, error } = await supabase
      .from('rooms')
      .update(updates)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    res.json({ room: data });
  } catch (err) {
    console.error('PATCH /api/rooms/:id failed:', err);
    res.status(500).json({ error: err.message || 'Failed to update room' });
  }
});

// DELETE /api/rooms/:id — refund all paid guests via ProwlPay B2C, then permanently delete room
app.delete('/api/rooms/:id', async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const { id } = req.params;
    const inviteCode = String(req.query.inviteCode || '').trim();

    // 1. Refund all paid guests before deleting the room
    const refunds = [];
    if (UUID_RE.test(String(id))) {
      const [{ data: roomRow }, { data: roomGuests }] = await Promise.all([
        supabase.from('rooms').select('id, name, cost_per_person').eq('id', id).maybeSingle(),
        supabase.from('guests').select('*').eq('room_id', id),
      ]);
      const paidGuests = (roomGuests || []).filter(
        (g) => Boolean(g.paid) || g.payment_status === 'confirmed'
      );
      for (const g of paidGuests) {
        const result = await refundPaidGuestViaProwlpay({
          eventId: id,
          eventName: roomRow?.name || 'Monte Event',
          guest: {
            ...g,
            amount: Number(g.amount || roomRow?.cost_per_person || 0),
          },
          reason: 'Room deleted',
        });
        refunds.push(result);
      }
    }

    const ops = [
      supabase.from('rooms').delete().eq('id', id),
      supabase.from('events').delete().eq('id', id),
    ];
    if (inviteCode) {
      ops.push(supabase.from('rooms').delete().eq('invite_code', inviteCode));
      ops.push(supabase.from('events').delete().eq('invite_code', inviteCode));
    }

    await Promise.allSettled(ops);
    res.json({ ok: true, deletedId: id, refunds });
  } catch (err) {
    console.error('DELETE /api/rooms/:id failed:', err);
    res.status(500).json({ error: err.message || 'Failed to delete room' });
  }
});

// GET /api/rooms/:id/guests — list guests in a room
app.get('/api/rooms/:id/guests', async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const { id } = req.params;
    const { data, error } = await supabase
      .from('guests')
      .select('*')
      .eq('room_id', id)
      .order('created_at', { ascending: true });

    if (error) throw error;
    res.json({ guests: data || [] });
  } catch (err) {
    console.error('GET /api/rooms/:id/guests failed:', err);
    res.status(500).json({ error: err.message || 'Failed to fetch guests' });
  }
});

// POST /api/rooms/:id/guests — add a guest to a room
app.post('/api/rooms/:id/guests', async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const { id } = req.params;
    const {
      name,
      phone = '',
      email = '',
      initials,
      avatar_color = '#1A6BFF',
      amount = 0,
      paid = false,
      online = false,
    } = req.body || {};

    if (!name) {
      return res.status(400).json({ error: 'Guest name is required' });
    }

    const computedInitials =
      initials ||
      String(name)
        .split(' ')
        .map((p) => p[0])
        .join('')
        .slice(0, 2)
        .toUpperCase();

    const { data, error } = await supabase
      .from('guests')
      .insert({
        room_id: id,
        name,
        phone,
        email,
        initials: computedInitials,
        avatar_color,
        amount: Number(amount) || 0,
        paid: Boolean(paid),
        online: Boolean(online),
        paid_at: paid ? new Date().toISOString() : null,
      })
      .select()
      .single();

    if (error) throw error;

    // Non-blocking room join confirmation email if guest has an email
    if (email) {
      supabase
        .from('rooms')
        .select('*')
        .eq('id', id)
        .single()
        .then(({ data: room }) => {
          if (room) {
            void sendRoomJoinedEmail({
              email,
              name,
              room,
              frontendUrl: FRONTEND_URL,
            });
          }
        })
        .catch(() => {});
    }

    res.status(201).json({ guest: data });
  } catch (err) {
    console.error('POST /api/rooms/:id/guests failed:', err);
    res.status(500).json({ error: err.message || 'Failed to add guest' });
  }
});

// POST /api/rooms/:id/join — join a room and send confirmation email via Brevo
app.post('/api/rooms/:id/join', async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const { id } = req.params;
    const { name, email = '', phone = '' } = req.body || {};

    const { data: room, error: roomErr } = await supabase
      .from('rooms')
      .select('*')
      .eq('id', id)
      .single();

    if (roomErr || !room) {
      return res.status(404).json({ error: 'Room not found' });
    }

    const guestName = name || (email ? email.split('@')[0] : 'Monte Guest');
    const initials = String(guestName)
      .split(/\s+/)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();

    // Check if guest with same email already exists in room
    let guestRecord = null;
    if (email) {
      const { data: existing } = await supabase
        .from('guests')
        .select('*')
        .eq('room_id', id)
        .eq('email', email)
        .maybeSingle();
      guestRecord = existing;
    }

    if (!guestRecord) {
      const { data: inserted, error: insertErr } = await supabase
        .from('guests')
        .insert({
          room_id: id,
          name: guestName,
          email,
          phone,
          initials,
          avatar_color: '#1A6BFF',
          amount: Number(room.cost_per_person || 0),
          paid: false,
          online: true,
        })
        .select()
        .single();

      if (insertErr) throw insertErr;
      guestRecord = inserted;
    }

    let emailResult = { sent: false };
    if (email) {
      emailResult = await sendRoomJoinedEmail({
        email,
        name: guestName,
        room,
        frontendUrl: FRONTEND_URL,
      });
    }

    res.status(201).json({
      ok: true,
      guest: guestRecord,
      room,
      emailSent: Boolean(emailResult.sent),
    });
  } catch (err) {
    console.error('POST /api/rooms/:id/join failed:', err);
    res.status(500).json({ error: err.message || 'Failed to join room' });
  }
});

// DELETE /api/rooms/:id/guests/:guestId — refund paid guest via ProwlPay B2C, then remove from room
app.delete('/api/rooms/:id/guests/:guestId', async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const { id, guestId } = req.params;
    let refund = null;

    if (UUID_RE.test(String(id)) && UUID_RE.test(String(guestId))) {
      const [{ data: roomRow }, { data: guestRow }] = await Promise.all([
        supabase.from('rooms').select('id, name, cost_per_person').eq('id', id).maybeSingle(),
        supabase
          .from('guests')
          .select('*')
          .eq('id', guestId)
          .eq('room_id', id)
          .maybeSingle(),
      ]);

      if (guestRow && (guestRow.paid || guestRow.payment_status === 'confirmed')) {
        refund = await refundPaidGuestViaProwlpay({
          eventId: id,
          eventName: roomRow?.name || 'Monte Event',
          guest: {
            ...guestRow,
            amount: Number(guestRow.amount || roomRow?.cost_per_person || 0),
          },
          reason: 'Removed by host',
        });
      }
    }

    const { error } = await supabase
      .from('guests')
      .delete()
      .eq('id', guestId)
      .eq('room_id', id);
    if (error) throw error;
    res.json({ ok: true, deletedGuestId: guestId, refund });
  } catch (err) {
    console.error('DELETE /api/rooms/:id/guests/:guestId failed:', err);
    res.status(500).json({ error: err.message || 'Failed to remove guest' });
  }
});

// POST /api/rooms/:id/leave — authenticated guest exits a room & gets automatic M-PESA refund if paid
app.post('/api/rooms/:id/leave', async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const authUser = await getAuthenticatedUser(req, res);
    if (!authUser) return;

    const { id } = req.params;
    const overridePhone = String(req.body?.phoneNumber || '').trim();
    const uEmail = String(authUser.email || '').trim().toLowerCase();
    const uName = String(
      authUser.user_metadata?.full_name || authUser.user_metadata?.name || ''
    )
      .trim()
      .toLowerCase();

    const [{ data: roomRow }, { data: roomGuests }] = await Promise.all([
      supabase.from('rooms').select('id, name, cost_per_person').eq('id', id).maybeSingle(),
      supabase.from('guests').select('*').eq('room_id', id),
    ]);

    const myGuest = (roomGuests || []).find(
      (g) =>
        (uEmail && g.email && String(g.email).trim().toLowerCase() === uEmail) ||
        (uName && g.name && String(g.name).trim().toLowerCase() === uName)
    );

    if (!myGuest) {
      return res.status(404).json({
        ok: false,
        error: 'You are not listed as a guest in this room.',
      });
    }

    let refund = null;
    if (myGuest.paid || myGuest.payment_status === 'confirmed') {
      refund = await refundPaidGuestViaProwlpay({
        eventId: id,
        eventName: roomRow?.name || 'Monte Event',
        guest: {
          ...myGuest,
          amount: Number(myGuest.amount || roomRow?.cost_per_person || 0),
        },
        overridePhone: overridePhone || authUser.user_metadata?.phone || '',
        userId: authUser.id,
        reason: 'Guest exited room',
      });
    }

    const { error: delErr } = await supabase
      .from('guests')
      .delete()
      .eq('id', myGuest.id)
      .eq('room_id', id);
    if (delErr) throw delErr;

    return res.json({
      ok: true,
      leftRoomId: id,
      removedGuestId: myGuest.id,
      refund,
    });
  } catch (err) {
    console.error('POST /api/rooms/:id/leave failed:', err);
    return res
      .status(500)
      .json({ ok: false, error: err.message || 'Failed to exit room.' });
  }
});

// Manual self-confirmation endpoints disabled — all payments are verified via ProwlPay M-PESA STK Push
app.post('/api/rooms/:id/guests/:guestId/submit-payment', (_req, res) => {
  return res.status(403).json({
    ok: false,
    error:
      'Manual M-PESA code submission is disabled. Please pay via verified M-PESA STK Push.',
  });
});

app.patch('/api/rooms/:id/guests/:guestId/payment', (_req, res) => {
  return res.status(403).json({
    ok: false,
    error:
      'Manual payment confirmation is disabled. Payments confirm automatically via ProwlPay M-PESA STK Push.',
  });
});

// Expenses CRUD: GET / POST / DELETE /api/rooms/:id/expenses
app.get('/api/rooms/:id/expenses', async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const { id } = req.params;
    const { data, error } = await supabase
      .from('expenses')
      .select('*')
      .eq('room_id', id)
      .order('created_at', { ascending: false });
    if (error) throw error;
    res.json({ expenses: data || [] });
  } catch (err) {
    console.error('GET /api/rooms/:id/expenses failed:', err);
    res.status(500).json({ error: err.message || 'Failed to fetch expenses' });
  }
});

app.post('/api/rooms/:id/expenses', async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const { id } = req.params;
    const {
      title,
      category = 'Other',
      amount = 0,
      paid_by = 'Host',
    } = req.body || {};

    if (!title || Number(amount) <= 0) {
      return res
        .status(400)
        .json({ error: 'Expense title and positive amount are required' });
    }

    const { data, error } = await supabase
      .from('expenses')
      .insert({
        room_id: id,
        title: String(title).trim(),
        category,
        amount: Number(amount),
        paid_by: String(paid_by).trim() || 'Host',
      })
      .select()
      .single();

    if (error) throw error;
    res.status(201).json({ expense: data });
  } catch (err) {
    console.error('POST /api/rooms/:id/expenses failed:', err);
    res.status(500).json({ error: err.message || 'Failed to add expense' });
  }
});

app.delete('/api/rooms/:id/expenses/:expenseId', async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const { id, expenseId } = req.params;
    const { error } = await supabase
      .from('expenses')
      .delete()
      .eq('id', expenseId)
      .eq('room_id', id);
    if (error) throw error;
    res.json({ ok: true, deletedExpenseId: expenseId });
  } catch (err) {
    console.error('DELETE /api/rooms/:id/expenses/:expenseId failed:', err);
    res.status(500).json({ error: err.message || 'Failed to delete expense' });
  }
});

// GET /api/rooms/:id/messages — list messages for a room
app.get('/api/rooms/:id/messages', async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const { id } = req.params;
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .eq('room_id', id)
      .order('created_at', { ascending: true });

    if (error) throw error;
    res.json({ messages: data || [] });
  } catch (err) {
    console.error('GET /api/rooms/:id/messages failed:', err);
    res.status(500).json({ error: err.message || 'Failed to fetch messages' });
  }
});

// POST /api/rooms/:id/messages — create a chat message in a room
app.post('/api/rooms/:id/messages', async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const { id } = req.params;
    const {
      sender_id = 'me',
      sender_name = 'Monte Member',
      sender_initials = 'ME',
      sender_color = '#1A6BFF',
      text,
      timestamp_label,
      media = null,
      reactions = [],
      reply_to = null,
      pinned = false,
    } = req.body || {};

    if (!text) {
      return res.status(400).json({ error: 'Message text is required' });
    }

    const { data, error } = await supabase
      .from('messages')
      .insert({
        room_id: id,
        sender_id,
        sender_name,
        sender_initials,
        sender_color,
        text,
        timestamp_label:
          timestamp_label ||
          new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }),
        media,
        reactions,
        reply_to,
        pinned: Boolean(pinned),
      })
      .select()
      .single();

    if (error) throw error;
    res.status(201).json({ message: data });
  } catch (err) {
    console.error('POST /api/rooms/:id/messages failed:', err);
    res.status(500).json({ error: err.message || 'Failed to send message' });
  }
});

// GET /api/media — list Media Vault items
app.get('/api/media', async (_req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const { data, error } = await supabase
      .from('media')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw error;
    res.json({ media: data || [] });
  } catch (err) {
    console.error('GET /api/media failed:', err);
    res.status(500).json({ error: err.message || 'Failed to fetch media' });
  }
});

// POST /api/media — create Media Vault metadata
app.post('/api/media', async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const {
      room_id,
      event_name = 'Monte Event',
      type = 'photo',
      url,
      thumbnail,
      title = 'Event Memory',
      uploaded_by = 'Monte Member',
      uploaded_at = 'Just now',
      duration = null,
    } = req.body || {};

    if (!url) {
      return res.status(400).json({ error: 'Media url is required' });
    }

    const { data, error } = await supabase
      .from('media')
      .insert({
        room_id: room_id || null,
        event_name,
        type: type === 'video' ? 'video' : 'photo',
        url,
        thumbnail: thumbnail || url,
        title,
        uploaded_by,
        uploaded_at,
        duration,
      })
      .select()
      .single();

    if (error) throw error;
    res.status(201).json({ media: data });
  } catch (err) {
    console.error('POST /api/media failed:', err);
    res.status(500).json({ error: err.message || 'Failed to save media' });
  }
});

// DELETE /api/media/:id — delete a Media Vault photo or video
app.delete('/api/media/:id', async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ error: 'Media id is required' });
    }
    await Promise.allSettled([
      supabase.from('media').delete().eq('id', id),
      supabase.from('event_media').delete().eq('id', id),
    ]);
    res.json({ ok: true, deletedId: id });
  } catch (err) {
    console.error('DELETE /api/media/:id failed:', err);
    res.status(500).json({ error: err.message || 'Failed to delete media' });
  }
});

// 1. POST /api/emails/welcome — send branded welcome email via Brevo
app.post('/api/emails/welcome', async (req, res) => {
  try {
    const { email, name = '' } = req.body || {};
    if (!email) {
      return res.status(400).json({ error: 'email is required' });
    }
    const result = await sendWelcomeEmail({
      email,
      name,
      frontendUrl: FRONTEND_URL,
    });
    res.json({ ok: true, sent: Boolean(result.sent) });
  } catch (err) {
    console.error('POST /api/emails/welcome failed:', err);
    res.json({ ok: true, sent: false });
  }
});

// 1a. POST /api/auth/validate-signup — Strict Email (MX lookup + disposable), Kenyan Phone & Strong Password check
app.post('/api/auth/validate-signup', async (req, res) => {
  try {
    const { email = '', phone = '', password = '' } = req.body || {};
    const emailCheck = await validateEmailWithMx(email);
    if (!emailCheck.valid) {
      return res.status(400).json({
        ok: false,
        field: 'email',
        error: emailCheck.error,
        suggestion: emailCheck.suggestion || null,
      });
    }
    if (String(phone).trim()) {
      const phoneCheck = validateKenyanPhone(phone);
      if (!phoneCheck.valid) {
        return res.status(400).json({
          ok: false,
          field: 'phone',
          error: phoneCheck.error,
        });
      }
    }
    if (password !== undefined && password !== null && String(password).length > 0) {
      const pwCheck = validateStrongPassword(password);
      if (!pwCheck.valid) {
        return res.status(400).json({
          ok: false,
          field: 'password',
          error: pwCheck.error,
        });
      }
    }
    return res.json({ ok: true, normalizedEmail: emailCheck.normalized });
  } catch (err) {
    console.error('POST /api/auth/validate-signup failed:', err);
    return res.status(500).json({ ok: false, error: 'Validation check failed.' });
  }
});

// 1b. POST /api/auth/signup — Create account & send Confirmation Email via Brevo (never via Supabase default mailer)
app.post('/api/auth/signup', async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const { name = '', email = '', password = '', phone = '' } = req.body || {};
    const cleanName = String(name).trim();
    const cleanPhoneRaw = String(phone).trim();

    const emailCheck = await validateEmailWithMx(email);
    if (!emailCheck.valid) {
      return res.status(400).json({
        ok: false,
        error: emailCheck.error || 'Please enter a valid email address.',
        suggestion: emailCheck.suggestion || null,
      });
    }
    const cleanEmail = emailCheck.normalized;

    const pwCheck = validateStrongPassword(password);
    if (!pwCheck.valid) {
      return res.status(400).json({
        ok: false,
        error: pwCheck.error || 'Password does not meet security requirements.',
      });
    }

    let cleanPhone = '';
    if (cleanPhoneRaw) {
      const phoneCheck = validateKenyanPhone(cleanPhoneRaw);
      if (!phoneCheck.valid) {
        return res.status(400).json({
          ok: false,
          error: phoneCheck.error || 'Please enter a valid Kenyan phone number.',
        });
      }
      cleanPhone = phoneCheck.e164 || cleanPhoneRaw;
    }

    const { data, error } = await supabase.auth.admin.generateLink({
      type: 'signup',
      email: cleanEmail,
      password: String(password),
      options: {
        data: {
          full_name: cleanName || cleanEmail.split('@')[0],
          phone: cleanPhone,
        },
        redirectTo: `${FRONTEND_URL}/?verified=true`,
      },
    });

    if (error) {
      return res.status(400).json({
        ok: false,
        error: error.message || 'Could not create account.',
      });
    }

    const confirmUrl = data?.properties?.action_link;
    if (confirmUrl) {
      const mailRes = await sendConfirmEmailViaBrevo({
        email: cleanEmail,
        name: cleanName,
        confirmUrl,
      });
      if (!mailRes.sent) {
        console.warn('[auth/signup] Brevo confirm email warning:', mailRes.error);
      }
    }

    return res.status(201).json({
      ok: true,
      userId: data?.user?.id || null,
      emailSent: Boolean(confirmUrl),
    });
  } catch (err) {
    console.error('POST /api/auth/signup failed:', err);
    return res.status(500).json({
      ok: false,
      error: err.message || 'Failed to create account.',
    });
  }
});

// 2. POST /api/auth/forgot-password — generate Supabase recovery link & email via Brevo
app.post('/api/auth/forgot-password', async (req, res) => {
  try {
    const { email } = req.body || {};
    if (!email || !isSupabaseConfigured || !supabase) {
      return res.json({ ok: true });
    }

    const { data, error } = await supabase.auth.admin.generateLink({
      type: 'recovery',
      email: String(email).trim(),
      options: {
        redirectTo: `${FRONTEND_URL}/?reset=true`,
      },
    });

    if (!error && data?.properties?.action_link) {
      await sendPasswordResetEmail({
        email: String(email).trim(),
        name: data.user?.user_metadata?.full_name || '',
        resetLink: data.properties.action_link,
      });
    } else if (error) {
      console.warn('[forgot-password] generateLink note:', error.message);
    }

    // Always return { ok: true } for security
    res.json({ ok: true });
  } catch (err) {
    console.error('POST /api/auth/forgot-password failed:', err);
    res.json({ ok: true });
  }
});

// 3. DELETE /api/auth/delete-account (and /api/account alias) — delete own account + send Brevo confirmation
async function handleDeleteAccount(req, res) {
  if (!requireSupabase(res)) return;
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';

    if (!token) {
      return res
        .status(401)
        .json({ error: 'Missing Authorization bearer token' });
    }

    const { data: userData, error: userErr } = await supabase.auth.getUser(
      token
    );
    if (userErr || !userData?.user) {
      return res.status(401).json({ error: 'Invalid or expired session token' });
    }

    const user = userData.user;
    const userId = user.id;
    const userEmail = user.email;
    const userName = user.user_metadata?.full_name || user.user_metadata?.name || '';

    // Best-effort cleanup of profile row if table exists
    try {
      await supabase.from('profiles').delete().eq('id', userId);
    } catch {
      // Ignore if profiles table is not present
    }

    const { error: deleteErr } = await supabase.auth.admin.deleteUser(userId);
    if (deleteErr) throw deleteErr;

    // Send confirmation email via Brevo (non-fatal if Brevo fails)
    if (userEmail) {
      await sendAccountDeletedEmail({
        email: userEmail,
        name: userName,
        frontendUrl: FRONTEND_URL,
      });
    }

    res.json({ ok: true, deletedUserId: userId });
  } catch (err) {
    console.error('DELETE /api/auth/delete-account failed:', err);
    res.status(500).json({ error: err.message || 'Failed to delete account' });
  }
}

app.delete('/api/auth/delete-account', handleDeleteAccount);
app.delete('/api/account', requireAuth, handleDeleteAccount);

// ============================================================================
// ProwlPay M-PESA STK Push (B2C Wallet Top-Up) & Status Polling
// ============================================================================

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const prowlpayPaymentsMemory = new Map();
const directUnlockMemory = new Map();
const DIRECT_PAYOUT_TYPES = ['till_direct', 'paybill_direct', 'bank_direct'];
const FAILED_STK_STATUSES = [
  'FAILED',
  'CANCELLED',
  'CANCELED',
  'USER_CANCELLED',
  'REJECTED',
  'DECLINED',
  'EXPIRED',
  'TIMEOUT',
  'TIMED_OUT',
  'ABORTED',
  'REVERSED',
];

// 0a. POST /api/events/direct-unlock/initiate — KES 40 one-time host unlock STK Push for Direct Till/Paybill/Bank
app.post('/api/events/direct-unlock/initiate', requireAuth, stkLimiter, async (req, res) => {
  if (!requireSupabase(res)) return;
  if (!isProwlpayConfigured()) {
    return res.status(503).json({
      success: false,
      error: 'ProwlPay is not configured on the server yet (missing PROWLPAY_API_KEY).',
    });
  }

  try {
    const authUser = req.user;
    if (await isUserBanned(authUser.id)) {
      return res.status(403).json({ success: false, error: 'Account suspended.' });
    }
    const platformSettings = await getPlatformSettings();
    const UNLOCK_FEE_KES = Number(platformSettings.direct_unlock_fee || 40); // Always read server-side — never trust client amount

    const { phone, method, account, reference: accountReference, label } = req.body || {};
    const phoneCheck = validateKenyanPhone(phone, { requireSafaricom: true });
    if (!phoneCheck.valid) {
      return res.status(400).json({
        success: false,
        error:
          phoneCheck.error ||
          'Enter a valid Safaricom M-PESA phone number (e.g. 0712 345 678) to pay the KES 40 unlock fee.',
      });
    }
    const normalizedPhone = phoneCheck.mpesa254 || normalizeKenyanPhone(phone);

    const normalizedMethod = String(method || '').trim().toUpperCase();
    if (!['TILL', 'PAYBILL', 'BANK'].includes(normalizedMethod)) {
      return res.status(400).json({
        success: false,
        error: 'method must be TILL, PAYBILL, or BANK.',
      });
    }

    const cleanAccount = String(account || '').trim();
    if (!cleanAccount) {
      return res.status(400).json({
        success: false,
        error: 'Please enter a valid Till, Paybill, or Bank account number.',
      });
    }

    const cleanRef =
      normalizedMethod === 'PAYBILL' ? String(accountReference || '').trim() : '';
    const cleanLabel =
      String(label || '').trim() ||
      authUser.user_metadata?.full_name ||
      authUser.user_metadata?.name ||
      'Monte Host Channel';

    const shortId = Math.random().toString(36).substring(2, 8).toUpperCase();
    const reference = `MONTE-UNLOCK-${Date.now()}-${shortId}`;

    // Trigger Direct Unlock M-PESA STK Push into ProwlPay B2C Wallet
    const topup = await initiateProwlpayB2cTopup({
      phone: normalizedPhone,
      amount: UNLOCK_FEE_KES,
    });

    const providerReference = topup.providerReference;

    const memRecord = {
      user_id: authUser.id,
      phone: normalizedPhone,
      amount: UNLOCK_FEE_KES,
      service_fee: 0,
      total_charged: UNLOCK_FEE_KES,
      reference,
      provider: 'prowlpay_b2c_topup',
      provider_reference: providerReference,
      payment_purpose: 'host_direct_unlock',
      status: 'pending',
      mpesa_receipt: null,
      method: normalizedMethod,
      account: cleanAccount,
      account_reference: cleanRef,
      label: cleanLabel,
      prowlpay_channel_id: null,
      channel_error: null,
    };
    directUnlockMemory.set(reference, memRecord);

    try {
      const fullInsert = {
        user_id: authUser.id,
        amount: UNLOCK_FEE_KES,
        service_fee: 0,
        total_charged: UNLOCK_FEE_KES,
        phone: normalizedPhone,
        reference,
        provider: 'prowlpay_b2c_topup',
        provider_reference: providerReference,
        payment_purpose: 'host_direct_unlock',
        status: 'pending',
      };
      let { error: insertErr } = await supabase.from('payments').insert(fullInsert);
      if (insertErr && /column .* does not exist/i.test(insertErr.message || '')) {
        const retry = await supabase.from('payments').insert({
          user_id: authUser.id,
          amount: 40,
          phone: normalizedPhone,
          reference,
          provider: 'prowlpay_b2c_topup',
          status: 'pending',
        });
        insertErr = retry.error;
      }
      if (insertErr) {
        console.warn('[prowlpay] direct-unlock payments insert warning:', insertErr.message);
      }
    } catch (dbErr) {
      console.warn('[prowlpay] direct-unlock payments insert skipped:', dbErr?.message);
    }

    return res.json({
      success: true,
      reference,
      providerReference,
    });
  } catch (err) {
    console.error('POST /api/events/direct-unlock/initiate failed:', err);
    return res.status(err.statusCode || 500).json({
      success: false,
      error: err.message || 'Failed to initiate KES 40 Direct Unlock STK Push.',
    });
  }
});

// 0b. GET /api/events/direct-unlock/status/:reference — Poll KES 40 unlock & register ProwlPay Payment Channel
app.get('/api/events/direct-unlock/status/:reference', async (req, res) => {
  try {
    const reference = String(req.params.reference || '').trim();
    if (!reference) {
      return res.status(400).json({ success: false, error: 'Reference is required.' });
    }

    const memRec = directUnlockMemory.get(reference) || null;
    let dbRec = null;
    if (supabase) {
      try {
        const { data } = await supabase
          .from('payments')
          .select('*')
          .eq('reference', reference)
          .maybeSingle();
        if (data) dbRec = data;
      } catch {
        // Fallback to memory
      }
    }

    const record = dbRec || memRec;
    if (!record) {
      return res.status(404).json({ success: false, error: 'Unlock payment not found.' });
    }

    // If already paid & channel created, return immediately (idempotent)
    if (memRec?.status === 'paid' && memRec?.prowlpay_channel_id) {
      return res.json({
        success: true,
        status: 'paid',
        prowlpayChannelId: memRec.prowlpay_channel_id,
        mpesaReceipt: memRec.mpesa_receipt || null,
      });
    }

    let currentStatus = String(record.status || 'pending').toLowerCase();
    let mpesaReceipt = record.mpesa_receipt || memRec?.mpesa_receipt || null;
    const providerRef = record.provider_reference || memRec?.provider_reference || null;

    if (currentStatus === 'pending' && providerRef && isProwlpayConfigured()) {
      try {
        const remote = await getProwlpayB2cTopupStatus(providerRef);
        const remoteStatus = remote.status;

        if (['COMPLETED', 'SUCCESS', 'PAID'].includes(remoteStatus)) {
          const finalReceipt = remote.mpesaReceipt || providerRef || reference;
          mpesaReceipt = finalReceipt;
          currentStatus = 'paid';

          if (supabase && dbRec) {
            await supabase
              .from('payments')
              .update({ status: 'paid', mpesa_receipt: finalReceipt })
              .eq('reference', reference)
              .eq('status', 'pending');
          }
          if (memRec) {
            memRec.status = 'paid';
            memRec.mpesa_receipt = finalReceipt;
            directUnlockMemory.set(reference, memRec);
          }
        } else if (FAILED_STK_STATUSES.includes(remoteStatus)) {
          currentStatus = 'failed';
          if (memRec) {
            memRec.status = 'failed';
            directUnlockMemory.set(reference, memRec);
          }
          if (supabase && dbRec) {
            await supabase
              .from('payments')
              .update({ status: 'failed' })
              .eq('reference', reference)
              .eq('status', 'pending');
          }
        }
      } catch (pollErr) {
        console.warn('[prowlpay] direct-unlock status poll warning:', pollErr?.message);
      }
    }

    if (currentStatus === 'paid') {
      // Register the ProwlPay channel once if not already registered
      if (!memRec?.prowlpay_channel_id) {
        const method =
          memRec?.method || String(req.query.method || '').trim().toUpperCase();
        const account =
          memRec?.account || String(req.query.account || '').trim();
        const accountReference =
          memRec?.account_reference || String(req.query.accountReference || '').trim();
        const label =
          memRec?.label || String(req.query.label || 'Monte Host Channel').trim();

        if (!method || !account) {
          return res.status(400).json({
            success: false,
            status: 'paid',
            error: 'Unlock payment succeeded, but channel details are missing.',
          });
        }

        try {
          const channel = await createProwlpayPaymentChannel({
            label,
            method,
            account,
            reference: method === 'PAYBILL' ? accountReference : undefined,
          });
          if (memRec) {
            memRec.prowlpay_channel_id = channel.id;
            directUnlockMemory.set(reference, memRec);
          }
          return res.json({
            success: true,
            status: 'paid',
            prowlpayChannelId: channel.id,
            mpesaReceipt,
          });
        } catch (chErr) {
          return res.status(chErr.statusCode || 502).json({
            success: false,
            status: 'failed',
            error:
              chErr.message ||
              'Unlock payment succeeded, but registering your ProwlPay channel failed.',
          });
        }
      }

      return res.json({
        success: true,
        status: 'paid',
        prowlpayChannelId: memRec.prowlpay_channel_id,
        mpesaReceipt,
      });
    }

    return res.json({
      success: true,
      status: currentStatus,
      mpesaReceipt,
    });
  } catch (err) {
    console.error('GET /api/events/direct-unlock/status/:reference failed:', err);
    return res.status(500).json({
      success: false,
      error: err.message || 'Failed to check Direct Unlock status.',
    });
  }
});

async function confirmAttendeePayment({
  eventId,
  userEmail,
  customerName,
  phone,
  amount,
  receipt,
}) {
  if (!supabase || !eventId || !UUID_RE.test(String(eventId))) return;
  try {
    const nowIso = new Date().toISOString();
    const { data: room } = await supabase
      .from('rooms')
      .select('*')
      .eq('id', eventId)
      .maybeSingle();

    let confirmedGuest = null;
    if (userEmail) {
      const { data: existing } = await supabase
        .from('guests')
        .select('*')
        .eq('room_id', eventId)
        .ilike('email', userEmail)
        .maybeSingle();

      if (existing) {
        const { data: g } = await supabase
          .from('guests')
          .update({
            paid: true,
            payment_status: 'confirmed',
            mpesa_code: receipt || null,
            paid_at: nowIso,
          })
          .eq('id', existing.id)
          .select()
          .maybeSingle();
        confirmedGuest = g;
      } else {
        const displayName = customerName || userEmail.split('@')[0] || 'Guest';
        const parts = displayName.trim().split(/\s+/);
        const initials = (
          (parts[0]?.[0] || 'G') + (parts[1]?.[0] || parts[0]?.[1] || '')
        ).toUpperCase();
        const { data: g } = await supabase
          .from('guests')
          .insert({
            room_id: eventId,
            name: displayName,
            email: userEmail,
            phone: phone || '',
            initials,
            avatar_color: '#1A6BFF',
            amount: Number(amount) || Number(room?.cost_per_person || 0),
            paid: true,
            payment_status: 'confirmed',
            mpesa_code: receipt || null,
            online: true,
            paid_at: nowIso,
          })
          .select()
          .maybeSingle();
        confirmedGuest = g;
      }
    }

    const recipientEmail = confirmedGuest?.email || userEmail;
    if (recipientEmail && room) {
      void sendPaymentConfirmedToGuestEmail({
        email: recipientEmail,
        name: confirmedGuest?.name || customerName || recipientEmail.split('@')[0],
        amount: Number(amount) || Number(room.cost_per_person || 0),
        mpesaCode: receipt || '',
        room,
        frontendUrl: FRONTEND_URL,
      }).catch((mailErr) => {
        console.error('[prowlpay] Guest confirmation email error:', mailErr?.message);
      });
    }
  } catch (err) {
    console.error('[prowlpay] Failed to confirm attendee guest row:', err?.message);
  }
}

// 1. POST /api/payments/stk-push — Unified 100% ProwlPay STK Push (Room Wallet B2C Top-Up OR Direct Till/Paybill/Bank)
app.post('/api/payments/stk-push', requireAuth, stkLimiter, async (req, res) => {
  if (!requireSupabase(res)) return;
  if (!isProwlpayConfigured()) {
    return res.status(503).json({
      success: false,
      error: 'ProwlPay is not configured on the server yet (missing PROWLPAY_API_KEY).',
    });
  }

  try {
    // Verified Supabase JWT user attached by requireAuth
    const authUser = req.user;
    if (await isUserBanned(authUser.id)) {
      return res.status(403).json({
        success: false,
        error: 'Account suspended.',
      });
    }

    // Ignore any client-supplied amount — always fetch the real ticket price from Supabase on the server
    const { eventId, phone, customerName } = req.body || {};
    if (!eventId || !phone) {
      return res.status(400).json({
        success: false,
        error: 'eventId and phone are required.',
      });
    }

    const phoneCheck = validateKenyanPhone(phone, { requireSafaricom: true });
    if (!phoneCheck.valid) {
      return res.status(400).json({
        success: false,
        error: phoneCheck.error || 'Please enter a valid Safaricom M-PESA number.',
      });
    }
    const normalizedPhone = phoneCheck.mpesa254 || normalizeKenyanPhone(phone);

    if (!UUID_RE.test(String(eventId))) {
      return res.status(400).json({
        success: false,
        error: 'Valid event ID is required.',
      });
    }

    // Look up event in Supabase to get authoritative ticket price, payout_type & channel
    const loaded = await loadEventForWallet(String(eventId));
    const loadedEvent = loaded?.event || null;
    if (!loadedEvent) {
      return res.status(404).json({
        success: false,
        error: 'Event room not found.',
      });
    }

    const ticketAmount = Math.round(
      Number(loadedEvent.cost_per_person ?? loadedEvent.ticket_price ?? 0)
    );
    if (!ticketAmount || ticketAmount < 1) {
      return res.status(400).json({
        success: false,
        error: 'This event does not have a valid ticket price configured.',
      });
    }

    const payoutType = String(loadedEvent?.payout_type || 'room_wallet').toLowerCase();
    const isDirectPayout = DIRECT_PAYOUT_TYPES.includes(payoutType);

    const resolvedName =
      String(customerName || '').trim() ||
      authUser.user_metadata?.full_name ||
      authUser.user_metadata?.name ||
      authUser.email ||
      'Monte Guest';

    const shortId = Math.random().toString(36).substring(2, 8).toUpperCase();
    const reference = `MONTE-${Date.now()}-${shortId}`;

    let provider = 'prowlpay_b2c_topup';
    let providerReference = '';
    let serviceFee = 0;
    let totalCharged = ticketAmount;

    if (isDirectPayout) {
      const channelId = String(loadedEvent?.prowlpay_channel_id || '').trim();
      const unlockPaid = Boolean(loadedEvent?.direct_unlock_paid);
      if (!channelId || !unlockPaid) {
        return res.status(400).json({
          success: false,
          error:
            'This room’s Direct M-PESA payout channel has not been unlocked yet. Ask the host to complete the KES 40 Direct Unlock or switch to Room Wallet.',
        });
      }

      const shortRef = `MNT${Date.now().toString(36).slice(-5).toUpperCase()}${shortId.slice(0, 4)}`.slice(0, 12);
      const eventTitle = String(loadedEvent?.title || loadedEvent?.name || 'Monte Event').slice(0, 30);

      try {
        const directStk = await initiateProwlpayDirectStk({
          phone: normalizedPhone,
          amount: ticketAmount,
          reference: shortRef,
          description: eventTitle,
          paymentChannelId: channelId,
        });
        provider = 'prowlpay_direct_stk';
        providerReference = directStk.id;
        serviceFee = 0;
        totalCharged = ticketAmount;
      } catch (directErr) {
        const rawMsg = String(directErr?.message || '');
        if (directErr?.httpStatus === 400 || /DARAJA_BANK_STK_ENABLED|BANK/i.test(rawMsg)) {
          return res.status(400).json({
            success: false,
            error:
              payoutType === 'bank_direct'
                ? 'Direct Bank STK Push is not currently enabled on ProwlPay for this account. Please switch the room to M-PESA Till, Paybill, or M-PESA Phone (Room Wallet).'
                : `Direct STK Push could not be started (${rawMsg}). Try M-PESA Till, Paybill, or M-PESA Phone (Room Wallet).`,
          });
        }
        throw directErr;
      }
    } else {
      // Room Wallet (FREE for host, transparent tiered service fee for guest)
      serviceFee = calculateServiceFee(ticketAmount);
      totalCharged = ticketAmount + serviceFee;

      const topup = await initiateProwlpayB2cTopup({
        phone: normalizedPhone,
        amount: totalCharged,
      });
      provider = 'prowlpay_b2c_topup';
      providerReference = topup.providerReference;
    }

    // Store pending payment record in memory + Supabase payments table
    const memoryRecord = {
      event_id: String(eventId),
      user_id: authUser.id,
      user_email: authUser.email || '',
      customer_name: resolvedName,
      amount: ticketAmount,
      service_fee: serviceFee,
      total_charged: totalCharged,
      phone: normalizedPhone,
      reference,
      provider,
      provider_reference: providerReference,
      payment_purpose: 'guest_ticket',
      status: 'pending',
      mpesa_receipt: null,
    };
    prowlpayPaymentsMemory.set(reference, memoryRecord);

    try {
      const fullInsert = {
        event_id: String(eventId),
        user_id: authUser.id,
        amount: ticketAmount,
        service_fee: serviceFee,
        total_charged: totalCharged,
        phone: normalizedPhone,
        reference,
        provider,
        provider_reference: providerReference,
        payment_purpose: 'guest_ticket',
        status: 'pending',
      };
      let { error: insertErr } = await supabase.from('payments').insert(fullInsert);
      if (insertErr && /column .* does not exist/i.test(insertErr.message || '')) {
        const retry = await supabase.from('payments').insert({
          event_id: String(eventId),
          user_id: authUser.id,
          amount: ticketAmount,
          phone: normalizedPhone,
          reference,
          provider,
          status: 'pending',
        });
        insertErr = retry.error;
      }
      if (insertErr) {
        console.warn('[prowlpay] payments table insert warning:', insertErr.message);
      }
    } catch (dbErr) {
      console.warn('[prowlpay] payments table insert skipped:', dbErr?.message);
    }

    return res.json({
      success: true,
      reference,
      providerReference,
      provider,
      ticketAmount,
      serviceFee,
      totalCharged,
    });
  } catch (err) {
    console.error('POST /api/payments/stk-push failed:', err);
    return res.status(err.statusCode || 500).json({
      success: false,
      error: err.message || 'Failed to initiate M-PESA STK Push.',
    });
  }
});

// 2. GET /api/payments/status/:reference — Poll ProwlPay status (B2C Top-Up OR Direct STK) & credit Room Wallet if applicable
app.get('/api/payments/status/:reference', async (req, res) => {
  try {
    const reference = String(req.params.reference || '').trim();
    if (!reference) {
      return res.status(400).json({ success: false, error: 'Reference is required.' });
    }

    const memRec = prowlpayPaymentsMemory.get(reference) || null;
    let dbRec = null;

    if (supabase) {
      try {
        const { data } = await supabase
          .from('payments')
          .select('*')
          .eq('reference', reference)
          .maybeSingle();
        if (data) dbRec = data;
      } catch {
        // Fall back to memory map
      }
    }

    const record = dbRec || memRec;
    if (!record) {
      return res.status(404).json({ success: false, error: 'Payment not found.' });
    }

    let currentStatus = String(record.status || 'pending').toLowerCase();
    let mpesaReceipt = record.mpesa_receipt || null;
    const provider = String(
      record.provider || memRec?.provider || 'prowlpay_b2c_topup'
    ).toLowerCase();
    const ticketAmount = Math.round(Number(record.amount || 0));
    const serviceFee =
      provider === 'prowlpay_direct_stk'
        ? 0
        : Number.isFinite(Number(record.service_fee))
        ? Math.round(Number(record.service_fee))
        : calculateServiceFee(ticketAmount);
    const totalCharged =
      Number(record.total_charged || 0) > 0
        ? Math.round(Number(record.total_charged))
        : ticketAmount + serviceFee;
    const providerRef =
      record.provider_reference || memRec?.provider_reference || null;

    // Poll ProwlPay status when still pending
    if (currentStatus === 'pending' && providerRef && isProwlpayConfigured()) {
      try {
        const remote =
          provider === 'prowlpay_direct_stk'
            ? await getProwlpayDirectStkStatus(providerRef)
            : await getProwlpayB2cTopupStatus(providerRef);
        const remoteStatus = remote.status;

        if (['COMPLETED', 'SUCCESS', 'PAID'].includes(remoteStatus)) {
          const finalReceipt = remote.mpesaReceipt || providerRef || reference;
          let shouldCredit = false;

          if (supabase && dbRec) {
            // Conditional atomic update: only credit once when transitioning pending -> paid
            const { data: claimed } = await supabase
              .from('payments')
              .update({
                status: 'paid',
                mpesa_receipt: finalReceipt,
              })
              .eq('reference', reference)
              .eq('status', 'pending')
              .select()
              .maybeSingle();
            if (claimed) {
              shouldCredit = true;
            }
          } else if (memRec && memRec.status === 'pending') {
            shouldCredit = true;
          }

          if (memRec) {
            memRec.status = 'paid';
            memRec.mpesa_receipt = finalReceipt;
            prowlpayPaymentsMemory.set(reference, memRec);
          }

          currentStatus = 'paid';
          mpesaReceipt = finalReceipt;

          if (shouldCredit) {
            let userEmail = memRec?.user_email || '';
            let customerName = memRec?.customer_name || '';
            const userId = record.user_id || memRec?.user_id || null;
            const eventId = record.event_id || memRec?.event_id || null;

            if (!userEmail && userId && supabase) {
              try {
                const { data: uData } = await supabase.auth.admin.getUserById(userId);
                if (uData?.user) {
                  userEmail = uData.user.email || '';
                  customerName =
                    customerName ||
                    uData.user.user_metadata?.full_name ||
                    uData.user.user_metadata?.name ||
                    '';
                }
              } catch {
                // Best-effort lookup
              }
            }

            await confirmAttendeePayment({
              eventId,
              userEmail,
              customerName,
              phone: record.phone || memRec?.phone || '',
              amount: ticketAmount,
              receipt: finalReceipt,
            });

            // Credit ONLY ticketAmount to Room Wallet when provider is prowlpay_b2c_topup
            if (
              provider === 'prowlpay_b2c_topup' &&
              ticketAmount > 0 &&
              eventId &&
              supabase &&
              UUID_RE.test(String(eventId))
            ) {
              await incrementEventWalletField(
                String(eventId),
                'wallet_balance',
                ticketAmount
              );
            }
          }
        } else if (FAILED_STK_STATUSES.includes(remoteStatus)) {
          currentStatus = 'failed';
          if (memRec) {
            memRec.status = 'failed';
            prowlpayPaymentsMemory.set(reference, memRec);
          }
          if (supabase && dbRec) {
            await supabase
              .from('payments')
              .update({ status: 'failed' })
              .eq('reference', reference)
              .eq('status', 'pending');
          }
        }
      } catch (pollErr) {
        console.warn('[prowlpay] status poll warning:', pollErr?.message);
      }
    }

    return res.json({
      success: true,
      reference,
      provider,
      status: currentStatus,
      ticketAmount,
      serviceFee,
      totalCharged,
      mpesaReceipt,
    });
  } catch (err) {
    console.error('GET /api/payments/status/:reference failed:', err);
    return res
      .status(500)
      .json({ success: false, error: err.message || 'Failed to check payment status.' });
  }
});

// ============================================================================
// Room Wallet + Automatic Host M-PESA Withdrawals (ProwlPay B2C API)
// ============================================================================

async function incrementEventWalletField(eventId, fieldName, deltaAmount) {
  if (!supabase || !eventId || !deltaAmount || deltaAmount <= 0) return;
  const delta = Math.round(Number(deltaAmount));
  for (const table of ['rooms', 'events']) {
    try {
      const { data: row } = await supabase
        .from(table)
        .select(`id, ${fieldName}`)
        .eq('id', eventId)
        .maybeSingle();
      if (!row) continue;
      const currentVal = Number(row[fieldName] || 0);
      await supabase
        .from(table)
        .update({ [fieldName]: currentVal + delta })
        .eq('id', eventId);
    } catch {
      // Table or column may not exist in legacy schema
    }
  }
}

async function decrementEventWalletField(eventId, fieldName, deltaAmount) {
  if (!supabase || !eventId || !deltaAmount || deltaAmount <= 0) return;
  const delta = Math.round(Number(deltaAmount));
  for (const table of ['rooms', 'events']) {
    try {
      const { data: row } = await supabase
        .from(table)
        .select(`id, ${fieldName}`)
        .eq('id', eventId)
        .maybeSingle();
      if (!row) continue;
      const currentVal = Number(row[fieldName] || 0);
      await supabase
        .from(table)
        .update({ [fieldName]: Math.max(0, currentVal - delta) })
        .eq('id', eventId);
    } catch {
      // Non-fatal
    }
  }
}

/**
 * Automatically refund a paid guest via ProwlPay B2C M-PESA transfer when:
 * - Host deletes a room
 * - Host removes a paid guest
 * - Guest exits / withdraws from the room
 */
async function refundPaidGuestViaProwlpay({
  eventId,
  eventName,
  guest,
  overridePhone = '',
  userId = null,
  reason = 'Refund',
}) {
  const amount = Math.round(Number(guest?.amount || 0));
  if (amount <= 0) {
    return { refunded: false, guestName: guest?.name || 'Guest', amount: 0, error: 'No paid amount to refund.' };
  }

  let candidatePhone = overridePhone || guest?.phone || '';
  if (!normalizeKenyanPhone(candidatePhone) && supabase && eventId) {
    try {
      let query = supabase
        .from('payments')
        .select('phone')
        .eq('event_id', String(eventId))
        .eq('status', 'paid')
        .order('created_at', { ascending: false })
        .limit(1);
      if (userId) {
        query = query.eq('user_id', userId);
      }
      const { data: payRows } = await query;
      if (payRows && payRows[0]?.phone) {
        candidatePhone = payRows[0].phone;
      }
    } catch {
      // Best-effort phone lookup
    }
  }

  const normalizedPhone = normalizeKenyanPhone(candidatePhone);
  if (!normalizedPhone) {
    return {
      refunded: false,
      guestName: guest?.name || 'Guest',
      amount,
      error: `No valid Kenyan M-PESA phone found for ${guest?.name || 'guest'}.`,
    };
  }

  if (!isProwlpayConfigured()) {
    return {
      refunded: false,
      guestName: guest?.name || 'Guest',
      phone: normalizedPhone,
      amount,
      error: 'PROWLPAY_API_KEY is not configured on the server.',
    };
  }

  const idempotencyKey = `monte-refund-${eventId}-${guest?.id || 'guest'}-${Date.now()}`;
  try {
    const transfer = await initiateProwlpayTransfer({
      phone: normalizedPhone,
      amount,
      remarks: `Monte Events refund - ${eventName || 'Room'} (${reason})`,
      idempotencyKey,
    });

    await decrementEventWalletField(String(eventId), 'wallet_balance', amount);

    // Best-effort log in payouts table
    if (supabase && userId && UUID_RE.test(String(eventId))) {
      await supabase
        .from('payouts')
        .insert({
          event_id: String(eventId),
          host_user_id: userId,
          amount,
          fee: transfer.fee || 0,
          phone_number: normalizedPhone,
          idempotency_key: idempotencyKey,
          provider_transfer_id: transfer.id,
          provider_reference: transfer.providerReference,
          status: transfer.status || 'SUBMITTED',
        })
        .catch(() => {});
    }

    return {
      refunded: true,
      guestName: guest?.name || 'Guest',
      phone: normalizedPhone,
      amount,
      status: transfer.status || 'SUBMITTED',
      transferId: transfer.id,
      providerReference: transfer.providerReference,
      error: null,
    };
  } catch (err) {
    return {
      refunded: false,
      guestName: guest?.name || 'Guest',
      phone: normalizedPhone,
      amount,
      error: err?.message || 'ProwlPay refund failed.',
    };
  }
}

const IN_FLIGHT_PAYOUT_STATUSES = ['PENDING', 'PROCESSING', 'SUBMITTED'];
const COMPLETED_PAYOUT_STATUSES = ['COMPLETED', 'SUCCESS', 'SUCCEEDED', 'PAID'];
const FAILED_PAYOUT_STATUSES = ['FAILED', 'CANCELLED', 'CANCELED'];

async function syncInFlightPayoutRow(payout) {
  if (
    !payout ||
    !IN_FLIGHT_PAYOUT_STATUSES.includes(String(payout.status || '').toUpperCase()) ||
    !payout.provider_transfer_id ||
    !isProwlpayConfigured()
  ) {
    return payout;
  }

  try {
    const remote = await getProwlpayTransferStatus(payout.provider_transfer_id);
    const remoteStatus = String(remote.status || '').toUpperCase();

    if (COMPLETED_PAYOUT_STATUSES.includes(remoteStatus)) {
      const { data: claimed } = await supabase
        .from('payouts')
        .update({
          status: 'COMPLETED',
          provider_reference: remote.providerReference || payout.provider_reference,
          ...(remote.fee !== undefined ? { fee: remote.fee } : {}),
        })
        .eq('id', payout.id)
        .neq('status', 'COMPLETED')
        .select()
        .maybeSingle();

      if (claimed) {
        await incrementEventWalletField(
          String(claimed.event_id),
          'wallet_withdrawn',
          Number(claimed.amount || 0)
        );
        return claimed;
      }
      return { ...payout, status: 'COMPLETED' };
    }

    if (FAILED_PAYOUT_STATUSES.includes(remoteStatus)) {
      const { data: failedRow } = await supabase
        .from('payouts')
        .update({
          status: 'FAILED',
          error_message: remote.notes || 'ProwlPay transfer failed.',
        })
        .eq('id', payout.id)
        .select()
        .single();
      return failedRow || { ...payout, status: 'FAILED' };
    }

    return payout;
  } catch {
    return payout;
  }
}

async function getAuthenticatedUser(req, res) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({
      success: false,
      error: 'Authentication required. Please sign in first.',
    });
    return null;
  }
  const { data: userData, error: userErr } = await supabase.auth.getUser(token);
  if (userErr || !userData?.user) {
    res.status(401).json({
      success: false,
      error: 'Invalid or expired session. Please sign in again.',
    });
    return null;
  }
  return userData.user;
}

async function loadEventForWallet(eventId) {
  const { data: room } = await supabase
    .from('rooms')
    .select('*')
    .eq('id', eventId)
    .maybeSingle();
  if (room) {
    const { data: guests } = await supabase
      .from('guests')
      .select('id, name, email, paid, payment_status, amount')
      .eq('room_id', eventId);
    return { table: 'rooms', event: room, guests: guests || [] };
  }
  const { data: ev } = await supabase
    .from('events')
    .select('*')
    .eq('id', eventId)
    .maybeSingle();
  if (ev) {
    const { data: guests } = await supabase
      .from('event_guests')
      .select('id, name, email, paid, amount')
      .eq('event_id', eventId);
    return { table: 'events', event: ev, guests: guests || [] };
  }
  return null;
}

function isUserHostOfEvent(event, authUser) {
  if (!event || !authUser) return false;
  const uid = String(authUser.id || '');
  const uEmail = String(authUser.email || '').trim().toLowerCase();
  const uName = String(
    authUser.user_metadata?.full_name || authUser.user_metadata?.name || ''
  )
    .trim()
    .toLowerCase();

  if (event.host_id && String(event.host_id) === uid) return true;
  if (event.created_by && String(event.created_by) === uid) return true;
  if (event.host_email && uEmail && String(event.host_email).trim().toLowerCase() === uEmail) {
    return true;
  }
  if (event.created_by && uName && String(event.created_by).trim().toLowerCase() === uName) {
    return true;
  }
  return false;
}

// GET /api/events/:eventId/payouts — Fetch Room Wallet totals + Payout History for an event
app.get('/api/events/:eventId/payouts', async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const { eventId } = req.params;
    const loaded = await loadEventForWallet(eventId);
    if (!loaded) {
      return res.status(404).json({ success: false, error: 'Event not found.' });
    }
    const { data: rawPayouts } = await supabase
      .from('payouts')
      .select('*')
      .eq('event_id', eventId)
      .order('created_at', { ascending: false });

    // Auto-sync any in-flight (PENDING / PROCESSING / SUBMITTED) payouts with ProwlPay
    const syncedPayouts = [];
    for (const p of rawPayouts || []) {
      syncedPayouts.push(await syncInFlightPayoutRow(p));
    }

    // Re-read wallet_withdrawn if any payout just transitioned to COMPLETED
    const refreshedLoaded = (rawPayouts || []).some((p) =>
      IN_FLIGHT_PAYOUT_STATUSES.includes(String(p.status || '').toUpperCase())
    )
      ? (await loadEventForWallet(eventId)) || loaded
      : loaded;

    const confirmedGuestsTotal = refreshedLoaded.guests
      .filter((g) => Boolean(g.paid) || g.payment_status === 'confirmed')
      .reduce(
        (sum, g) =>
          sum + Math.round(Number(g.amount || refreshedLoaded.event.cost_per_person || 0)),
        0
      );
    const effectiveWalletBalance = Math.max(
      Number(refreshedLoaded.event.wallet_balance || 0),
      confirmedGuestsTotal
    );

    return res.json({
      success: true,
      walletBalance: effectiveWalletBalance,
      walletWithdrawn: Number(refreshedLoaded.event.wallet_withdrawn || 0),
      hostMpesaPhone:
        refreshedLoaded.event.host_mpesa_phone || refreshedLoaded.event.mpesa_number || '',
      payouts: syncedPayouts,
    });
  } catch (err) {
    console.error('GET /api/events/:eventId/payouts failed:', err);
    return res.status(500).json({
      success: false,
      error: err.message || 'Failed to load room wallet & payouts.',
    });
  }
});

const MAX_WITHDRAWAL_KES = 50000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_TTL_MS = 10 * 60 * 1000;
const withdrawalLocks = new Set();

function hashOtpCode(code) {
  return crypto.createHash('sha256').update(String(code || '').trim()).digest('hex');
}

function safeHashEqual(hexA, hexB) {
  if (!hexA || !hexB || hexA.length !== hexB.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(hexA, 'hex'), Buffer.from(hexB, 'hex'));
  } catch {
    return false;
  }
}

async function calculateVerifiedAvailableBalance(eventId) {
  const [{ data: paidRows, error: payErr }, { data: payoutRows, error: outErr }] =
    await Promise.all([
      supabase
        .from('payments')
        .select('amount, status, payment_purpose')
        .eq('event_id', eventId)
        .eq('status', 'paid'),
      supabase
        .from('payouts')
        .select('amount, status')
        .eq('event_id', eventId)
        .in('status', ['PENDING', 'PROCESSING', 'SUBMITTED', 'COMPLETED']),
    ]);

  if (payErr) throw payErr;
  if (outErr) throw outErr;

  const verifiedCollected = (paidRows || [])
    .filter((p) => {
      const purpose = String(p.payment_purpose || 'guest_ticket').toLowerCase();
      return purpose === 'guest_ticket';
    })
    .reduce((sum, p) => sum + Math.round(Number(p.amount || 0)), 0);

  const alreadyDisbursedOrPending = (payoutRows || []).reduce(
    (sum, p) => sum + Math.round(Number(p.amount || 0)),
    0
  );

  return {
    verifiedCollected,
    alreadyDisbursedOrPending,
    available: Math.max(0, Math.round(verifiedCollected - alreadyDisbursedOrPending)),
  };
}

// POST /api/events/:eventId/withdraw/request-otp — Send 6-digit Brevo Email OTP to verified event host
app.post(
  '/api/events/:eventId/withdraw/request-otp',
  requireAuth,
  payoutLimiter,
  async (req, res) => {
    if (!requireSupabase(res)) return;
    try {
      const authUser = req.user;
      if (await isUserBanned(authUser.id)) {
        return res.status(403).json({
          success: false,
          error: 'Account suspended.',
        });
      }
      const { eventId } = req.params;
      if (!eventId || !UUID_RE.test(String(eventId))) {
        return res.status(400).json({
          success: false,
          error: 'Valid event ID is required.',
        });
      }

      const [loaded, platformSettings] = await Promise.all([
        loadEventForWallet(eventId),
        getPlatformSettings(),
      ]);
      if (!loaded) {
        return res.status(404).json({ success: false, error: 'Event not found.' });
      }
      const { event } = loaded;
      if (platformSettings.payouts_frozen || Boolean(event.payouts_frozen)) {
        return res.status(403).json({
          success: false,
          error: 'Withdrawals are temporarily paused by platform admin.',
        });
      }
      if (!isUserHostOfEvent(event, authUser)) {
        return res.status(403).json({
          success: false,
          error: 'Only the event host can request a withdrawal verification code.',
        });
      }
      if (!authUser.email) {
        return res.status(400).json({
          success: false,
          error: 'Your account has no email address to receive the verification code.',
        });
      }

      const maxPayoutKes = Number(platformSettings.max_payout_kes || MAX_WITHDRAWAL_KES);
      const { available } = await calculateVerifiedAvailableBalance(eventId);
      if (available <= 0) {
        return res.status(400).json({
          success: false,
          error: 'No verified Room Wallet balance is available to withdraw.',
        });
      }
      if (available > maxPayoutKes) {
        return res.status(400).json({
          success: false,
          error: `Withdrawals above KES ${maxPayoutKes.toLocaleString('en-KE')} require manual support review for safety.`,
        });
      }

      const otpCode = String(crypto.randomInt(100000, 999999));
      const otpHash = hashOtpCode(otpCode);
      const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();

      // Invalidate any previous unused OTP for this event & host
      await supabase
        .from('payout_otps')
        .update({ used: true })
        .eq('event_id', eventId)
        .eq('host_user_id', authUser.id)
        .eq('used', false);

      const { error: otpInsertErr } = await supabase.from('payout_otps').insert({
        event_id: eventId,
        host_user_id: authUser.id,
        otp_hash: otpHash,
        expires_at: expiresAt,
        attempts: 0,
        used: false,
      });

      if (otpInsertErr) {
        throw new Error(
          otpInsertErr.message ||
            'Could not store withdrawal OTP. Ensure the latest supabase_schema.sql has been run in Supabase.'
        );
      }

      const eventTitle = event.title || event.name || 'Monte Event';
      const hostDisplayName =
        authUser.user_metadata?.full_name ||
        authUser.user_metadata?.name ||
        event.created_by ||
        authUser.email;

      const mailRes = await sendWithdrawalOtpEmail({
        email: authUser.email,
        hostName: hostDisplayName,
        eventName: eventTitle,
        amount: available,
        phone: String(req.body?.phoneNumber || event.host_mpesa_phone || '').trim(),
        otpCode,
      });

      if (!mailRes?.sent) {
        return res.status(502).json({
          success: false,
          error: mailRes?.error || 'Could not send 6-digit verification email. Please try again.',
        });
      }

      return res.json({
        success: true,
        message: `A 6-digit verification code has been sent to ${authUser.email}. It expires in 10 minutes.`,
        expiresInMinutes: 10,
        available,
      });
    } catch (err) {
      console.error('POST /api/events/:eventId/withdraw/request-otp failed:', err);
      return res.status(500).json({
        success: false,
        error: err.message || 'Failed to send withdrawal verification code.',
      });
    }
  }
);

// POST /api/events/:eventId/withdraw — Hardened Host M-PESA B2C Withdrawal via ProwlPay (OTP + Atomic Lock)
app.post('/api/events/:eventId/withdraw', requireAuth, payoutLimiter, async (req, res) => {
  if (!requireSupabase(res)) return;
  if (!isProwlpayConfigured()) {
    return res.status(503).json({
      success: false,
      error:
        'ProwlPay B2C withdrawals are not configured on the server yet (missing PROWLPAY_API_KEY).',
    });
  }

  const { eventId } = req.params;
  if (!eventId || !UUID_RE.test(String(eventId))) {
    return res.status(400).json({
      success: false,
      error: 'Valid event ID is required.',
    });
  }

  // Atomic per-event withdrawal lock prevents concurrent double-payout races
  if (withdrawalLocks.has(eventId)) {
    return res.status(409).json({
      success: false,
      error: 'A withdrawal is already being processed for this room. Please wait.',
    });
  }
  withdrawalLocks.add(eventId);

  try {
    const authUser = req.user;
    if (await isUserBanned(authUser.id)) {
      return res.status(403).json({
        success: false,
        error: 'Account suspended.',
      });
    }

    const [loaded, platformSettings] = await Promise.all([
      loadEventForWallet(eventId),
      getPlatformSettings(),
    ]);
    if (!loaded) {
      return res.status(404).json({ success: false, error: 'Event not found.' });
    }

    const { event, guests } = loaded;
    if (platformSettings.payouts_frozen || Boolean(event.payouts_frozen)) {
      return res.status(403).json({
        success: false,
        error: 'Withdrawals are temporarily paused by platform admin.',
      });
    }
    if (!isUserHostOfEvent(event, authUser)) {
      return res.status(403).json({
        success: false,
        error: 'Only the event host can withdraw funds from this Room Wallet.',
      });
    }

    const rawPhone =
      String(req.body?.phoneNumber || '').trim() ||
      String(event.host_mpesa_phone || event.mpesa_number || '').trim();
    const phoneCheck = validateKenyanPhone(rawPhone, { requireSafaricom: true });
    if (!phoneCheck.valid) {
      return res.status(400).json({
        success: false,
        error: phoneCheck.error || 'Please enter a valid Safaricom M-PESA number.',
      });
    }
    const normalizedPhone = phoneCheck.mpesa254 || normalizeKenyanPhone(rawPhone);

    // Require and verify 6-digit Email OTP
    const rawOtp = String(req.body?.otp || '').trim();
    if (!/^\d{6}$/.test(rawOtp)) {
      return res.status(400).json({
        success: false,
        error: 'Enter the 6-digit verification code sent to your email.',
      });
    }

    const { data: otpRow, error: otpFetchErr } = await supabase
      .from('payout_otps')
      .select('*')
      .eq('event_id', eventId)
      .eq('host_user_id', authUser.id)
      .eq('used', false)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (otpFetchErr || !otpRow) {
      return res.status(400).json({
        success: false,
        error: 'No active verification code found. Please request a new 6-digit code.',
      });
    }

    if (Number(otpRow.attempts || 0) >= OTP_MAX_ATTEMPTS) {
      await supabase.from('payout_otps').update({ used: true }).eq('id', otpRow.id);
      return res.status(429).json({
        success: false,
        error: 'Verification code locked after 5 failed attempts. Please request a new code.',
      });
    }

    if (new Date(otpRow.expires_at).getTime() < Date.now()) {
      await supabase.from('payout_otps').update({ used: true }).eq('id', otpRow.id);
      return res.status(400).json({
        success: false,
        error: 'This verification code has expired. Please request a new 6-digit code.',
      });
    }

    const candidateHash = hashOtpCode(rawOtp);
    if (!safeHashEqual(candidateHash, String(otpRow.otp_hash || ''))) {
      const nextAttempts = Number(otpRow.attempts || 0) + 1;
      await supabase
        .from('payout_otps')
        .update({
          attempts: nextAttempts,
          ...(nextAttempts >= OTP_MAX_ATTEMPTS ? { used: true } : {}),
        })
        .eq('id', otpRow.id);
      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);
      return res.status(400).json({
        success: false,
        error:
          remaining > 0
            ? `Incorrect 6-digit verification code (${remaining} attempt${remaining === 1 ? '' : 's'} remaining).`
            : 'Verification code locked after 5 failed attempts. Please request a new code.',
      });
    }

    // Atomically consume the OTP so it can never be replayed
    const { data: consumedOtp } = await supabase
      .from('payout_otps')
      .update({ used: true })
      .eq('id', otpRow.id)
      .eq('used', false)
      .select('id')
      .maybeSingle();

    if (!consumedOtp) {
      return res.status(409).json({
        success: false,
        error: 'Verification code was already used. Please request a new code.',
      });
    }

    // Save host_mpesa_phone onto the event for convenience
    await Promise.allSettled([
      supabase.from('rooms').update({ host_mpesa_phone: normalizedPhone }).eq('id', eventId),
      supabase.from('events').update({ host_mpesa_phone: normalizedPhone }).eq('id', eventId),
    ]);

    // Authoritative server-side balance calculation directly from verified payments minus payouts
    const { verifiedCollected, available } = await calculateVerifiedAvailableBalance(eventId);

    const paidCount = guests.filter(
      (g) => Boolean(g.paid) || g.payment_status === 'confirmed'
    ).length;
    const totalGuests = guests.length;
    const targetBudget = Number(event.total_budget || 0);
    const allGuestsPaid =
      (totalGuests > 0 && paidCount >= totalGuests) ||
      (targetBudget > 0 && verifiedCollected >= targetBudget);

    if (!allGuestsPaid) {
      return res.status(400).json({
        success: false,
        error: `Withdrawal unlocks once all guests have paid (${paidCount}/${totalGuests} paid).`,
      });
    }

    if (available <= 0) {
      return res.status(400).json({
        success: false,
        error: 'No available verified Room Wallet balance to withdraw.',
      });
    }

    const maxPayoutKes = Number(platformSettings.max_payout_kes || MAX_WITHDRAWAL_KES);
    if (available > maxPayoutKes) {
      return res.status(400).json({
        success: false,
        error: `Safety cap: single automated withdrawals cannot exceed KES ${maxPayoutKes.toLocaleString('en-KE')}.`,
      });
    }

    // Prevent double withdrawals while another payout is PENDING, PROCESSING, or SUBMITTED
    const { data: activePayouts } = await supabase
      .from('payouts')
      .select('id, status')
      .eq('event_id', eventId)
      .in('status', IN_FLIGHT_PAYOUT_STATUSES);

    if (activePayouts && activePayouts.length > 0) {
      return res.status(409).json({
        success: false,
        error: 'A withdrawal is already in progress for this room. Please wait for it to finish.',
      });
    }

    const idempotencyKey = `monte-payout-${eventId}-${Date.now()}`;
    const { data: payoutRow, error: insertErr } = await supabase
      .from('payouts')
      .insert({
        event_id: eventId,
        host_user_id: authUser.id,
        amount: available,
        fee: 0,
        phone_number: normalizedPhone,
        idempotency_key: idempotencyKey,
        status: 'PROCESSING',
      })
      .select()
      .single();

    if (insertErr || !payoutRow) {
      throw new Error(
        insertErr?.message ||
          'Could not create payout record. Ensure supabase_schema.sql has been run in Supabase.'
      );
    }

    const eventTitle = event.title || event.name || 'Monte Event';
    const hostDisplayName =
      authUser.user_metadata?.full_name ||
      authUser.user_metadata?.name ||
      event.created_by ||
      authUser.email ||
      'Host';

    try {
      const transfer = await initiateProwlpayTransfer({
        phone: normalizedPhone,
        amount: available,
        remarks: `Monte Events payout - ${eventTitle}`,
        idempotencyKey,
      });

      const nextStatus = transfer.status || 'PROCESSING';
      const { data: updatedPayout } = await supabase
        .from('payouts')
        .update({
          provider_transfer_id: transfer.id,
          provider_reference: transfer.providerReference,
          fee: transfer.fee || 0,
          status: nextStatus,
        })
        .eq('id', payoutRow.id)
        .select()
        .single();

      // If ProwlPay completed synchronously, immediately increment wallet_withdrawn
      if (nextStatus === 'COMPLETED') {
        await incrementEventWalletField(eventId, 'wallet_withdrawn', available);
      }

      // Alert platform owner via Brevo so they know to top up ProwlPay B2C wallet from KCB
      void sendHostWithdrawalAlertEmail({
        eventName: eventTitle,
        hostName: hostDisplayName,
        amount: available,
        phone: normalizedPhone,
        transferId: transfer.id,
        frontendUrl: FRONTEND_URL,
      });

      return res.json({
        success: true,
        payout: updatedPayout || {
          ...payoutRow,
          provider_transfer_id: transfer.id,
          provider_reference: transfer.providerReference,
          fee: transfer.fee || 0,
          status: nextStatus,
        },
      });
    } catch (prowlErr) {
      const errMsg = prowlErr?.message || 'ProwlPay transfer failed.';
      await supabase
        .from('payouts')
        .update({
          status: 'FAILED',
          error_message: errMsg,
        })
        .eq('id', payoutRow.id);

      return res.status(prowlErr?.statusCode || 502).json({
        success: false,
        error: errMsg,
      });
    }
  } catch (err) {
    console.error('POST /api/events/:eventId/withdraw failed:', err);
    return res.status(err.statusCode || 500).json({
      success: false,
      error: err.message || 'Failed to initiate host M-PESA withdrawal.',
    });
  } finally {
    withdrawalLocks.delete(eventId);
  }
});

// GET /api/payouts/:payoutId/status — Poll ProwlPay B2C transfer status & credit wallet_withdrawn
app.get('/api/payouts/:payoutId/status', requireAuth, async (req, res) => {
  if (!requireSupabase(res)) return;
  try {
    const authUser = req.user;

    const { payoutId } = req.params;
    const { data: payout, error: fetchErr } = await supabase
      .from('payouts')
      .select('*')
      .eq('id', payoutId)
      .maybeSingle();

    if (fetchErr || !payout) {
      return res.status(404).json({ success: false, error: 'Payout not found.' });
    }

    if (String(payout.host_user_id) !== String(authUser.id)) {
      return res.status(403).json({
        success: false,
        error: 'You are not authorized to view this payout.',
      });
    }

    const syncedPayout = await syncInFlightPayoutRow(payout);
    return res.json({ success: true, payout: syncedPayout });
  } catch (err) {
    console.error('GET /api/payouts/:payoutId/status failed:', err);
    return res.status(err.statusCode || 500).json({
      success: false,
      error: err.message || 'Failed to check payout status.',
    });
  }
});

// Mount protected /api/admin/* platform control routes
registerAdminRoutes(app, {
  supabase,
  requireSupabase,
  requireAuth,
  getPlatformSettings,
  syncInFlightPayoutRow,
  confirmAttendeePayment,
  incrementEventWalletField,
  listAllAuthUsers,
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(
    `[monte-events-api] listening on http://0.0.0.0:${PORT} (CORS: ${Array.from(
      allowedOrigins
    ).join(', ')})`
  );
});
