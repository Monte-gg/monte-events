import {
  BudgetBreakdown,
  ChatMessage,
  ChatReaction,
  EventType,
  ExpenseCategory,
  ExpenseItem,
  Guest,
  MainGuest,
  MediaItem,
  MonteEvent,
  MpesaType,
  PaymentStatus,
  PayoutRecord,
  PayoutType,
  PlatformMember,
  PublicInvitePreview,
  SubEvent,
} from '../types';

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'https://monte-events.onrender.com'
).replace(/\/+$/, '');

export type ApiStatus = 'waking' | 'online' | 'demo';

async function fetchJson<T>(
  path: string,
  options: RequestInit = {},
  timeoutMs = 7000
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
    if (!res.ok) {
      throw new Error(`API ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

interface RawGuest {
  id: string;
  room_id: string;
  name: string;
  phone?: string;
  email?: string;
  initials?: string;
  avatar_color?: string;
  amount?: number;
  paid?: boolean;
  payment_status?: PaymentStatus;
  mpesa_code?: string | null;
  online?: boolean;
  paid_at?: string | null;
}

interface RawExpense {
  id: string;
  room_id: string;
  title: string;
  category?: ExpenseCategory;
  amount?: number;
  paid_by?: string;
  created_at?: string;
}

interface RawRoom {
  id: string;
  name: string;
  type?: EventType;
  custom_type?: string | null;
  date: string;
  location?: string;
  description?: string;
  cover_image?: string;
  cover_gradient?: string;
  total_budget?: number;
  max_guests?: number;
  cost_per_person?: number;
  invite_code: string;
  budget_breakdown?: BudgetBreakdown;
  created_by?: string;
  host_email?: string | null;
  mpesa_type?: MpesaType | null;
  mpesa_number?: string | null;
  mpesa_account?: string | null;
  mpesa_name?: string | null;
  payout_type?: PayoutType | null;
  prowlpay_channel_id?: string | null;
  payout_account?: string | null;
  payout_reference?: string | null;
  direct_unlock_paid?: boolean | null;
  direct_unlock_reference?: string | null;
  wallet_balance?: number | null;
  wallet_withdrawn?: number | null;
  host_mpesa_phone?: string | null;
  activities?: string[];
  main_guests?: MainGuest[];
  sub_events?: SubEvent[];
  location_pin_url?: string | null;
  is_private?: boolean | null;
  guests?: RawGuest[];
  expenses?: RawExpense[];
}

interface RawMessage {
  id: string;
  room_id: string;
  sender_id?: string;
  sender_name: string;
  sender_initials?: string;
  sender_color?: string;
  text: string;
  timestamp_label?: string;
  media?: ChatMessage['media'];
  reactions?: ChatReaction[];
  reply_to?: ChatMessage['replyTo'];
  pinned?: boolean;
}

interface RawMedia {
  id: string;
  room_id?: string | null;
  event_name?: string;
  type?: 'photo' | 'video';
  url: string;
  thumbnail?: string;
  title?: string;
  uploaded_by?: string;
  uploaded_at?: string;
  duration?: string | null;
}

function mapGuest(g: RawGuest): Guest {
  const paid = Boolean(g.paid) || g.payment_status === 'confirmed';
  const paymentStatus: PaymentStatus = paid
    ? 'confirmed'
    : g.payment_status === 'submitted'
    ? 'submitted'
    : 'pending';
  return {
    id: g.id,
    name: g.name,
    phone: g.phone || '',
    email: g.email || undefined,
    initials: g.initials || g.name.slice(0, 2).toUpperCase(),
    avatarColor: g.avatar_color || '#1A6BFF',
    amount: Number(g.amount || 0),
    paid,
    paymentStatus,
    mpesaCode: g.mpesa_code || undefined,
    online: Boolean(g.online),
    paidAt: g.paid_at ? 'Paid' : undefined,
  };
}

function mapExpense(e: RawExpense): ExpenseItem {
  return {
    id: e.id,
    roomId: e.room_id,
    title: e.title,
    category: e.category || 'Other',
    amount: Number(e.amount || 0),
    paidBy: e.paid_by || 'Host',
    createdAt: e.created_at,
  };
}

function mapRoom(r: RawRoom): MonteEvent {
  return {
    id: r.id,
    name: r.name,
    type: r.type || 'Roadtrip',
    customType: r.custom_type || undefined,
    date: r.date,
    location: r.location || 'Nairobi, KE',
    description: r.description || '',
    coverImage: r.cover_image || '',
    coverGradient:
      r.cover_gradient || 'from-[#0B2E8F] via-[#1A6BFF] to-[#2B7FFF]',
    totalBudget: Number(r.total_budget || 0),
    maxGuests: Number(r.max_guests || 10),
    costPerPerson: Number(r.cost_per_person || 0),
    inviteCode: r.invite_code,
    guests: (r.guests || []).map(mapGuest),
    expenses: (r.expenses || []).map(mapExpense),
    budgetBreakdown: r.budget_breakdown || {
      Transport: 0,
      Food: 0,
      Venue: 0,
      DJ: 0,
      Misc: 0,
    },
    unreadCount: 0,
    createdBy: r.created_by || 'Monte Host',
    hostEmail: r.host_email || undefined,
    mpesaType: r.mpesa_type || undefined,
    mpesaNumber: r.mpesa_number || undefined,
    mpesaAccount: r.mpesa_account || undefined,
    mpesaName: r.mpesa_name || undefined,
    payoutType: r.payout_type || 'room_wallet',
    prowlpayChannelId: r.prowlpay_channel_id || null,
    payoutAccount: r.payout_account || undefined,
    payoutReference: r.payout_reference || undefined,
    directUnlockPaid: Boolean(r.direct_unlock_paid),
    directUnlockReference: r.direct_unlock_reference || undefined,
    walletBalance: Number(r.wallet_balance || 0),
    walletWithdrawn: Number(r.wallet_withdrawn || 0),
    hostMpesaPhone: r.host_mpesa_phone || undefined,
    activities: Array.isArray(r.activities) ? r.activities : [],
    mainGuests: Array.isArray(r.main_guests) ? r.main_guests : [],
    subEvents: Array.isArray(r.sub_events) ? r.sub_events : [],
    locationPinUrl: r.location_pin_url || undefined,
    isPrivate: Boolean(r.is_private),
  };
}

function mapMessage(m: RawMessage, currentUserId?: string): ChatMessage {
  const sid = m.sender_id || 'friend';
  return {
    id: m.id,
    eventId: m.room_id,
    senderId: sid,
    senderName: m.sender_name,
    senderInitials: m.sender_initials || m.sender_name.slice(0, 2).toUpperCase(),
    senderColor: m.sender_color || '#1A6BFF',
    isMe: sid === 'me' || (Boolean(currentUserId) && sid === currentUserId),
    text: m.text,
    timestamp: m.timestamp_label || 'Now',
    media: m.media || undefined,
    reactions: m.reactions || [],
    replyTo: m.reply_to || undefined,
    pinned: Boolean(m.pinned),
  };
}

function mapMedia(m: RawMedia): MediaItem {
  return {
    id: m.id,
    eventId: m.room_id || 'general',
    eventName: m.event_name || 'Monte Event',
    type: m.type === 'video' ? 'video' : 'photo',
    url: m.url,
    thumbnail: m.thumbnail || m.url,
    title: m.title || 'Event Memory',
    uploadedBy: m.uploaded_by || 'Monte Member',
    uploadedAt: m.uploaded_at || 'Just now',
    duration: m.duration || undefined,
  };
}

export async function checkApiHealth(timeoutMs = 8000): Promise<boolean> {
  try {
    const res = await fetchJson<{ ok: boolean }>('/health', {}, timeoutMs);
    return Boolean(res.ok);
  } catch {
    return false;
  }
}

export async function fetchMembersFromApi(): Promise<PlatformMember[] | null> {
  try {
    const data = await fetchJson<{ members: PlatformMember[] }>('/api/members', {}, 15000);
    return data.members || [];
  } catch {
    return null;
  }
}

export async function syncProfileOnApi(
  accessToken: string,
  profile?: { name?: string; username?: string; avatarUrl?: string }
): Promise<boolean> {
  try {
    await fetchJson<{ ok: boolean }>(
      '/api/profile/sync',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify(profile || {}),
      },
      20000
    );
    return true;
  } catch {
    return false;
  }
}

export async function fetchRoomsFromApi(): Promise<MonteEvent[] | null> {
  try {
    const data = await fetchJson<{ rooms: RawRoom[] }>('/api/rooms');
    return (data.rooms || []).map(mapRoom);
  } catch {
    return null;
  }
}

export async function createRoomOnApi(
  event: MonteEvent
): Promise<MonteEvent | null> {
  try {
    const data = await fetchJson<{ room: RawRoom }>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify({
        name: event.name,
        type: event.type,
        custom_type: event.customType || null,
        date: event.date,
        location: event.location,
        description: event.description,
        cover_image: event.coverImage,
        cover_gradient: event.coverGradient,
        total_budget: event.totalBudget,
        max_guests: event.maxGuests,
        cost_per_person: event.costPerPerson,
        invite_code: event.inviteCode,
        budget_breakdown: event.budgetBreakdown,
        created_by: event.createdBy,
        host_email: event.hostEmail || null,
        mpesa_type: event.mpesaType || null,
        mpesa_number: event.mpesaNumber || null,
        mpesa_account: event.mpesaAccount || null,
        mpesa_name: event.mpesaName || null,
        payout_type: event.payoutType || 'room_wallet',
        host_mpesa_phone: event.hostMpesaPhone || event.mpesaNumber || null,
        prowlpay_channel_id: event.prowlpayChannelId || null,
        payout_account: event.payoutAccount || null,
        payout_reference: event.payoutReference || null,
        direct_unlock_paid: Boolean(event.directUnlockPaid),
        direct_unlock_reference: event.directUnlockReference || null,
        activities: event.activities || [],
        main_guests: event.mainGuests || [],
        sub_events: event.subEvents || [],
        location_pin_url: event.locationPinUrl || null,
        is_private: Boolean(event.isPrivate),
        expenses: (event.expenses || []).map((ex) => ({
          title: ex.title,
          category: ex.category,
          amount: ex.amount,
          paid_by: ex.paidBy,
        })),
        guests: event.guests.map((g) => ({
          name: g.name,
          phone: g.phone,
          email: g.email || '',
          initials: g.initials,
          avatar_color: g.avatarColor,
          amount: g.amount,
          paid: g.paid,
          online: g.online,
        })),
      }),
    });
    return data.room ? mapRoom(data.room) : null;
  } catch {
    return null;
  }
}

export interface RefundResult {
  refunded: boolean;
  guestName?: string;
  phone?: string;
  amount?: number;
  status?: string;
  transferId?: string;
  error?: string | null;
}

export async function deleteRoomOnApi(
  roomId: string,
  inviteCode?: string
): Promise<{ ok: boolean; refunds?: RefundResult[] }> {
  const qs = inviteCode ? `?inviteCode=${encodeURIComponent(inviteCode)}` : '';
  const path = `/api/rooms/${encodeURIComponent(roomId)}${qs}`;
  try {
    const data = await fetchJson<{ ok?: boolean; refunds?: RefundResult[] }>(
      path,
      { method: 'DELETE' },
      25000
    );
    return { ok: true, refunds: data.refunds || [] };
  } catch {
    // One automatic retry in case Render dyno was waking from cold start
    try {
      const data = await fetchJson<{ ok?: boolean; refunds?: RefundResult[] }>(
        path,
        { method: 'DELETE' },
        25000
      );
      return { ok: true, refunds: data.refunds || [] };
    } catch {
      return { ok: false, refunds: [] };
    }
  }
}

export async function updateRoomOnApi(
  roomId: string,
  updates: {
    totalBudget?: number;
    maxGuests?: number;
    costPerPerson?: number;
    location?: string;
    locationPinUrl?: string;
    activities?: string[];
    mainGuests?: MainGuest[];
    subEvents?: SubEvent[];
    mpesaType?: MpesaType;
    mpesaNumber?: string;
    mpesaAccount?: string;
    mpesaName?: string;
    payoutType?: PayoutType;
    hostMpesaPhone?: string;
    prowlpayChannelId?: string | null;
    payoutAccount?: string;
    payoutReference?: string;
    directUnlockPaid?: boolean;
    directUnlockReference?: string;
    isPrivate?: boolean;
  }
): Promise<boolean> {
  try {
    await fetchJson(`/api/rooms/${encodeURIComponent(roomId)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        ...(updates.totalBudget !== undefined ? { total_budget: updates.totalBudget } : {}),
        ...(updates.maxGuests !== undefined ? { max_guests: updates.maxGuests } : {}),
        ...(updates.costPerPerson !== undefined
          ? { cost_per_person: updates.costPerPerson }
          : {}),
        ...(updates.location !== undefined ? { location: updates.location } : {}),
        ...(updates.locationPinUrl !== undefined
          ? { location_pin_url: updates.locationPinUrl }
          : {}),
        ...(updates.activities !== undefined ? { activities: updates.activities } : {}),
        ...(updates.mainGuests !== undefined ? { main_guests: updates.mainGuests } : {}),
        ...(updates.subEvents !== undefined ? { sub_events: updates.subEvents } : {}),
        ...(updates.mpesaType !== undefined ? { mpesa_type: updates.mpesaType } : {}),
        ...(updates.mpesaNumber !== undefined ? { mpesa_number: updates.mpesaNumber } : {}),
        ...(updates.mpesaAccount !== undefined
          ? { mpesa_account: updates.mpesaAccount }
          : {}),
        ...(updates.mpesaName !== undefined ? { mpesa_name: updates.mpesaName } : {}),
        ...(updates.payoutType !== undefined ? { payout_type: updates.payoutType } : {}),
        ...(updates.hostMpesaPhone !== undefined
          ? { host_mpesa_phone: updates.hostMpesaPhone }
          : {}),
        ...(updates.prowlpayChannelId !== undefined
          ? { prowlpay_channel_id: updates.prowlpayChannelId }
          : {}),
        ...(updates.payoutAccount !== undefined
          ? { payout_account: updates.payoutAccount }
          : {}),
        ...(updates.payoutReference !== undefined
          ? { payout_reference: updates.payoutReference }
          : {}),
        ...(updates.isPrivate !== undefined ? { is_private: updates.isPrivate } : {}),
        ...(updates.directUnlockPaid !== undefined
          ? { direct_unlock_paid: updates.directUnlockPaid }
          : {}),
        ...(updates.directUnlockReference !== undefined
          ? { direct_unlock_reference: updates.directUnlockReference }
          : {}),
      }),
    });
    return true;
  } catch {
    return false;
  }
}

export async function fetchEventPayoutsOnApi(eventId: string): Promise<{
  success: boolean;
  walletBalance: number;
  walletWithdrawn: number;
  hostMpesaPhone: string;
  payouts: PayoutRecord[];
}> {
  try {
    const data = await fetchJson<{
      success: boolean;
      walletBalance?: number;
      walletWithdrawn?: number;
      hostMpesaPhone?: string;
      payouts?: PayoutRecord[];
    }>(`/api/events/${encodeURIComponent(eventId)}/payouts`, {}, 12000);
    return {
      success: Boolean(data.success),
      walletBalance: Number(data.walletBalance || 0),
      walletWithdrawn: Number(data.walletWithdrawn || 0),
      hostMpesaPhone: data.hostMpesaPhone || '',
      payouts: Array.isArray(data.payouts) ? data.payouts : [],
    };
  } catch {
    return {
      success: false,
      walletBalance: 0,
      walletWithdrawn: 0,
      hostMpesaPhone: '',
      payouts: [],
    };
  }
}

export async function requestWithdrawalOtpOnApi(payload: {
  eventId: string;
  phoneNumber?: string;
  accessToken: string;
}): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
    const res = await fetch(
      `${API_BASE_URL}/api/events/${encodeURIComponent(payload.eventId)}/withdraw/request-otp`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${payload.accessToken}`,
        },
        body: JSON.stringify({ phoneNumber: payload.phoneNumber || '' }),
      }
    );
    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      message?: string;
      error?: string;
    };
    if (!res.ok || !json.success) {
      return {
        success: false,
        error: json.error || `Could not send verification code (HTTP ${res.status})`,
      };
    }
    return { success: true, message: json.message };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Network error sending verification code.',
    };
  }
}

export async function initiateHostWithdrawalOnApi(payload: {
  eventId: string;
  phoneNumber: string;
  otp: string;
  accessToken: string;
}): Promise<{ success: boolean; payout?: PayoutRecord; error?: string }> {
  try {
    const res = await fetch(
      `${API_BASE_URL}/api/events/${encodeURIComponent(payload.eventId)}/withdraw`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${payload.accessToken}`,
        },
        body: JSON.stringify({ phoneNumber: payload.phoneNumber, otp: payload.otp }),
      }
    );
    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      payout?: PayoutRecord;
      error?: string;
    };
    if (!res.ok || !json.success || !json.payout) {
      return {
        success: false,
        error: json.error || `Withdrawal failed (HTTP ${res.status})`,
      };
    }
    return { success: true, payout: json.payout };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Network error initiating withdrawal.',
    };
  }
}

export async function fetchPayoutStatusOnApi(payload: {
  payoutId: string;
  accessToken: string;
}): Promise<{ success: boolean; payout?: PayoutRecord; error?: string }> {
  try {
    const res = await fetch(
      `${API_BASE_URL}/api/payouts/${encodeURIComponent(payload.payoutId)}/status`,
      {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${payload.accessToken}`,
        },
      }
    );
    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      payout?: PayoutRecord;
      error?: string;
    };
    if (!res.ok || !json.success || !json.payout) {
      return {
        success: false,
        error: json.error || `Status check failed (HTTP ${res.status})`,
      };
    }
    return { success: true, payout: json.payout };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Network error checking payout status.',
    };
  }
}

export async function addGuestOnApi(
  roomId: string,
  guest: Guest
): Promise<Guest | null> {
  try {
    const data = await fetchJson<{ guest: RawGuest }>(
      `/api/rooms/${encodeURIComponent(roomId)}/guests`,
      {
        method: 'POST',
        body: JSON.stringify({
          name: guest.name,
          phone: guest.phone,
          email: guest.email || '',
          initials: guest.initials,
          avatar_color: guest.avatarColor,
          amount: guest.amount,
          paid: guest.paid,
          online: guest.online,
        }),
      }
    );
    return data.guest ? mapGuest(data.guest) : null;
  } catch {
    return null;
  }
}

export async function removeGuestOnApi(
  roomId: string,
  guestId: string
): Promise<{ ok: boolean; refund?: RefundResult | null }> {
  try {
    const data = await fetchJson<{ ok?: boolean; refund?: RefundResult | null }>(
      `/api/rooms/${encodeURIComponent(roomId)}/guests/${encodeURIComponent(
        guestId
      )}`,
      { method: 'DELETE' },
      20000
    );
    return { ok: true, refund: data.refund || null };
  } catch {
    return { ok: false, refund: null };
  }
}

export async function leaveRoomOnApi(payload: {
  roomId: string;
  accessToken: string;
  phoneNumber?: string;
}): Promise<{
  ok: boolean;
  removedGuestId?: string;
  refund?: RefundResult | null;
  error?: string;
}> {
  try {
    const res = await fetch(
      `${API_BASE_URL}/api/rooms/${encodeURIComponent(payload.roomId)}/leave`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${payload.accessToken}`,
        },
        body: JSON.stringify({
          phoneNumber: payload.phoneNumber || '',
        }),
      }
    );
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      removedGuestId?: string;
      refund?: RefundResult | null;
      error?: string;
    };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        error: json.error || `Could not exit room (HTTP ${res.status})`,
      };
    }
    return {
      ok: true,
      removedGuestId: json.removedGuestId,
      refund: json.refund || null,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error exiting room.',
    };
  }
}

export async function toggleGuestPaymentOnApi(
  roomId: string,
  guestId: string,
  paid: boolean
): Promise<boolean> {
  try {
    await fetchJson(
      `/api/rooms/${encodeURIComponent(roomId)}/guests/${encodeURIComponent(
        guestId
      )}/payment`,
      {
        method: 'PATCH',
        body: JSON.stringify({ paid }),
      }
    );
    return true;
  } catch {
    return false;
  }
}

export async function fetchRoomMessagesFromApi(
  roomId: string,
  currentUserId?: string
): Promise<ChatMessage[] | null> {
  try {
    const data = await fetchJson<{ messages: RawMessage[] }>(
      `/api/rooms/${encodeURIComponent(roomId)}/messages`
    );
    return (data.messages || []).map((m) => mapMessage(m, currentUserId));
  } catch {
    return null;
  }
}

export async function sendRoomMessageOnApi(
  roomId: string,
  msg: ChatMessage
): Promise<ChatMessage | null> {
  try {
    const data = await fetchJson<{ message: RawMessage }>(
      `/api/rooms/${encodeURIComponent(roomId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({
          sender_id: msg.senderId,
          sender_name: msg.senderName,
          sender_initials: msg.senderInitials,
          sender_color: msg.senderColor,
          text: msg.text,
          timestamp_label: msg.timestamp,
          media: msg.media || null,
          reactions: msg.reactions,
          reply_to: msg.replyTo || null,
          pinned: Boolean(msg.pinned),
        }),
      }
    );
    return data.message ? mapMessage(data.message, msg.senderId) : null;
  } catch {
    return null;
  }
}

export async function fetchMediaFromApi(): Promise<MediaItem[] | null> {
  try {
    const data = await fetchJson<{ media: RawMedia[] }>('/api/media');
    return (data.media || []).map(mapMedia);
  } catch {
    return null;
  }
}

export async function createMediaOnApi(
  item: MediaItem
): Promise<MediaItem | null> {
  try {
    const data = await fetchJson<{ media: RawMedia }>('/api/media', {
      method: 'POST',
      body: JSON.stringify({
        room_id: item.eventId,
        event_name: item.eventName,
        type: item.type,
        url: item.url,
        thumbnail: item.thumbnail,
        title: item.title,
        uploaded_by: item.uploadedBy,
        uploaded_at: item.uploadedAt,
        duration: item.duration || null,
      }),
    });
    return data.media ? mapMedia(data.media) : null;
  } catch {
    return null;
  }
}

export function calculateServiceFee(ticketAmount: number): number {
  const amt = Math.round(Number(ticketAmount) || 0);
  if (amt <= 0) return 0;
  if (amt <= 100) return 5;
  if (amt <= 500) return 10;
  if (amt <= 1000) return 15;
  if (amt <= 5000) return 20;
  return 35;
}

export async function initiatePayheroStkPushOnApi(payload: {
  accessToken: string;
  eventId: string;
  amount: number;
  phone: string;
  customerName?: string;
}): Promise<{
  success: boolean;
  reference?: string;
  providerReference?: string;
  ticketAmount?: number;
  serviceFee?: number;
  totalCharged?: number;
  error?: string;
}> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/payments/stk-push`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${payload.accessToken}`,
      },
      body: JSON.stringify({
        eventId: payload.eventId,
        amount: payload.amount,
        phone: payload.phone,
        customerName: payload.customerName,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      reference?: string;
      providerReference?: string;
      ticketAmount?: number;
      serviceFee?: number;
      totalCharged?: number;
      error?: string;
    };
    if (!res.ok || !data.success) {
      return {
        success: false,
        error: data.error || `Could not send M-PESA prompt (${res.status}).`,
      };
    }
    return {
      success: true,
      reference: data.reference,
      providerReference: data.providerReference,
      ticketAmount: data.ticketAmount,
      serviceFee: data.serviceFee,
      totalCharged: data.totalCharged,
    };
  } catch {
    return {
      success: false,
      error: 'Network error contacting payment server. Please try again.',
    };
  }
}

export async function fetchPayheroPaymentStatusOnApi(reference: string): Promise<{
  success: boolean;
  status?: 'pending' | 'paid' | 'failed';
  ticketAmount?: number;
  serviceFee?: number;
  totalCharged?: number;
  mpesaReceipt?: string | null;
  error?: string;
}> {
  try {
    const res = await fetch(
      `${API_BASE_URL}/api/payments/status/${encodeURIComponent(reference)}`
    );
    const data = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      status?: 'pending' | 'paid' | 'failed';
      ticketAmount?: number;
      serviceFee?: number;
      totalCharged?: number;
      mpesaReceipt?: string | null;
      error?: string;
    };
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'Status check failed' };
    }
    return {
      success: true,
      status: data.status,
      ticketAmount: data.ticketAmount,
      serviceFee: data.serviceFee,
      totalCharged: data.totalCharged,
      mpesaReceipt: data.mpesaReceipt || null,
    };
  } catch {
    return { success: false, error: 'Network error while checking status' };
  }
}

export async function initiateDirectUnlockOnApi(payload: {
  accessToken: string;
  phone: string;
  method: 'TILL' | 'PAYBILL' | 'BANK';
  account: string;
  reference?: string;
  label: string;
}): Promise<{
  success: boolean;
  reference?: string;
  providerReference?: string;
  error?: string;
}> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/events/direct-unlock/initiate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${payload.accessToken}`,
      },
      body: JSON.stringify({
        phone: payload.phone,
        method: payload.method,
        account: payload.account,
        reference: payload.reference || '',
        label: payload.label,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      reference?: string;
      providerReference?: string;
      error?: string;
    };
    if (!res.ok || !data.success) {
      return {
        success: false,
        error: data.error || `Could not initiate KES 40 unlock prompt (${res.status}).`,
      };
    }
    return {
      success: true,
      reference: data.reference,
      providerReference: data.providerReference,
    };
  } catch {
    return {
      success: false,
      error: 'Network error contacting payment server. Please try again.',
    };
  }
}

export async function fetchDirectUnlockStatusOnApi(
  reference: string,
  channelFallback?: {
    method: 'TILL' | 'PAYBILL' | 'BANK';
    account: string;
    accountReference?: string;
    label: string;
  }
): Promise<{
  success: boolean;
  status?: 'pending' | 'paid' | 'failed';
  prowlpayChannelId?: string | null;
  mpesaReceipt?: string | null;
  error?: string;
}> {
  try {
    const params = new URLSearchParams();
    if (channelFallback) {
      params.set('method', channelFallback.method);
      params.set('account', channelFallback.account);
      if (channelFallback.accountReference) {
        params.set('accountReference', channelFallback.accountReference);
      }
      params.set('label', channelFallback.label);
    }
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await fetch(
      `${API_BASE_URL}/api/events/direct-unlock/status/${encodeURIComponent(reference)}${qs}`
    );
    const data = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      status?: 'pending' | 'paid' | 'failed';
      prowlpayChannelId?: string | null;
      mpesaReceipt?: string | null;
      error?: string;
    };
    if (!res.ok && !data.status) {
      return { success: false, error: data.error || 'Unlock status check failed' };
    }
    return {
      success: Boolean(data.success),
      status: data.status,
      prowlpayChannelId: data.prowlpayChannelId || null,
      mpesaReceipt: data.mpesaReceipt || null,
      error: data.error,
    };
  } catch {
    return { success: false, error: 'Network error while checking unlock status' };
  }
}

export async function deleteAccountOnApi(
  accessToken: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/delete-account`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: body.error || `Request failed (${res.status})` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach server',
    };
  }
}

export async function sendWelcomeEmailOnApi(
  email: string,
  name?: string
): Promise<void> {
  if (!email) return;
  try {
    await fetchJson(
      '/api/emails/welcome',
      {
        method: 'POST',
        body: JSON.stringify({ email, name: name || '' }),
      },
      8000
    );
  } catch {
    // Non-blocking background email
  }
}

export async function signUpViaBrevoOnApi(payload: {
  name: string;
  email: string;
  password: string;
  phone?: string;
}): Promise<{ ok: boolean; userId?: string | null; error?: string }> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      userId?: string | null;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error: data.error || `Could not create account (${res.status}).`,
      };
    }
    return { ok: true, userId: data.userId || null };
  } catch {
    return {
      ok: false,
      error: 'Unable to reach server. Please try again in a moment.',
    };
  }
}

export async function requestPasswordResetOnApi(
  email: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    await fetchJson(
      '/api/auth/forgot-password',
      {
        method: 'POST',
        body: JSON.stringify({ email }),
      },
      10000
    );
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach server',
    };
  }
}

export async function joinRoomOnApi(
  roomId: string,
  payload: { name: string; email?: string; phone?: string }
): Promise<{ ok: boolean; guest?: Guest; emailSent?: boolean }> {
  try {
    const data = await fetchJson<{
      ok: boolean;
      guest?: RawGuest;
      emailSent?: boolean;
    }>(
      `/api/rooms/${encodeURIComponent(roomId)}/join`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      10000
    );
    return {
      ok: Boolean(data.ok),
      guest: data.guest ? mapGuest(data.guest) : undefined,
      emailSent: Boolean(data.emailSent),
    };
  } catch {
    return { ok: false };
  }
}

export async function fetchInvitePreviewFromApi(
  code: string
): Promise<PublicInvitePreview | null> {
  try {
    const data = await fetchJson<{
      preview: {
        id: string;
        name: string;
        type?: EventType;
        custom_type?: string | null;
        date: string;
        location?: string;
        description?: string;
        cover_image?: string;
        cover_gradient?: string;
        cost_per_person?: number;
        max_guests?: number;
        guest_count?: number;
        paid_count?: number;
        invite_code: string;
        created_by?: string;
      };
    }>(`/api/rooms/invite/${encodeURIComponent(code)}`);
    if (!data.preview) return null;
    const p = data.preview;
    return {
      id: p.id,
      name: p.name,
      type: p.type || 'Roadtrip',
      customType: p.custom_type || undefined,
      date: p.date,
      location: p.location || 'Nairobi, KE',
      description: p.description || '',
      coverImage: p.cover_image || '',
      coverGradient:
        p.cover_gradient || 'from-[#0B2E8F] via-[#1A6BFF] to-[#2B7FFF]',
      costPerPerson: Number(p.cost_per_person || 0),
      maxGuests: Number(p.max_guests || 10),
      guestCount: Number(p.guest_count || 0),
      paidCount: Number(p.paid_count || 0),
      inviteCode: p.invite_code,
      createdBy: p.created_by || 'Monte Host',
    };
  } catch {
    return null;
  }
}

export async function submitGuestMpesaCodeOnApi(
  roomId: string,
  guestId: string,
  mpesaCode: string
): Promise<{ ok: boolean; guest?: Guest }> {
  try {
    const data = await fetchJson<{ ok: boolean; guest?: RawGuest }>(
      `/api/rooms/${encodeURIComponent(roomId)}/guests/${encodeURIComponent(
        guestId
      )}/submit-payment`,
      {
        method: 'POST',
        body: JSON.stringify({ mpesa_code: mpesaCode }),
      }
    );
    return {
      ok: Boolean(data.ok),
      guest: data.guest ? mapGuest(data.guest) : undefined,
    };
  } catch {
    return { ok: false };
  }
}

export async function createExpenseOnApi(
  roomId: string,
  payload: {
    title: string;
    category: ExpenseCategory;
    amount: number;
    paidBy: string;
  }
): Promise<ExpenseItem | null> {
  try {
    const data = await fetchJson<{ expense: RawExpense }>(
      `/api/rooms/${encodeURIComponent(roomId)}/expenses`,
      {
        method: 'POST',
        body: JSON.stringify({
          title: payload.title,
          category: payload.category,
          amount: payload.amount,
          paid_by: payload.paidBy,
        }),
      }
    );
    return data.expense ? mapExpense(data.expense) : null;
  } catch {
    return null;
  }
}

export async function deleteMediaOnApi(mediaId: string): Promise<boolean> {
  try {
    await fetchJson(`/api/media/${encodeURIComponent(mediaId)}`, {
      method: 'DELETE',
    });
    return true;
  } catch {
    return false;
  }
}

export async function deleteExpenseOnApi(
  roomId: string,
  expenseId: string
): Promise<boolean> {
  try {
    await fetchJson(
      `/api/rooms/${encodeURIComponent(roomId)}/expenses/${encodeURIComponent(
        expenseId
      )}`,
      { method: 'DELETE' }
    );
    return true;
  } catch {
    return false;
  }
}
