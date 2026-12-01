export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'https://monte-events.onrender.com'
).replace(/\/+$/, '');

export interface PlatformSettings {
  id: number;
  payouts_frozen: boolean;
  announcement_text: string;
  announcement_active: boolean;
  direct_unlock_fee: number;
  max_payout_kes: number;
  updated_at?: string;
}

export interface AdminOverview {
  kpis: {
    totalCollected: number;
    openRoomWalletsOwed: number;
    estimatedNetProfit: number;
    serviceFeeRevenue: number;
    directUnlockRevenue: number;
    completedPayoutFees: number;
    activeRoomsCount: number;
    totalUsersCount: number;
    openReportsCount: number;
  };
  platformSettings: PlatformSettings;
  health: {
    supabase: boolean;
    prowlpay: boolean;
    timestamp: string;
  };
}

export interface AdminPayment {
  id: string;
  event_id?: string;
  user_id?: string;
  phone?: string;
  customer_name?: string;
  amount: number;
  service_fee?: number;
  total_charged?: number;
  status: string;
  reference?: string;
  provider?: string;
  provider_reference?: string;
  mpesa_receipt?: string;
  payment_purpose?: string;
  created_at?: string;
}

export interface AdminPayout {
  id: string;
  event_id: string;
  host_user_id: string;
  amount: number;
  fee?: number;
  phone_number: string;
  status: string;
  provider_transfer_id?: string;
  provider_reference?: string;
  error_message?: string;
  created_at?: string;
}

export interface AdminRoom {
  id: string;
  name: string;
  type: string;
  date: string;
  location: string;
  inviteCode: string;
  hostName: string;
  hostEmail: string;
  payoutType: string;
  costPerPerson: number;
  totalBudget: number;
  walletBalance: number;
  walletWithdrawn: number;
  guestCount: number;
  paidCount: number;
  payoutsFrozen: boolean;
  createdAt?: string;
}

export interface AdminUser {
  id: string;
  name: string;
  username: string;
  email: string;
  phone: string;
  avatarUrl: string;
  isBanned: boolean;
  eventsCount: number;
  paymentsCount: number;
  createdAt?: string;
}

export interface AdminReport {
  id: string;
  event_id: string;
  reporter_id: string;
  reason: string;
  details?: string | null;
  status: 'open' | 'dismissed' | 'resolved';
  created_at: string;
}

export interface AdminAuditLog {
  id: string;
  admin_email: string;
  action: string;
  target_id?: string | null;
  metadata?: Record<string, unknown> | null;
  created_at: string;
}

async function adminFetch<T>(
  path: string,
  token: string,
  options: RequestInit = {}
): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
  const json = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    success?: boolean;
  };
  if (!res.ok) {
    const err = new Error(json?.error || `Request failed (HTTP ${res.status})`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return json;
}

export const adminApi = {
  getOverview: (token: string) => adminFetch<AdminOverview>('/api/admin/overview', token),

  getTransactions: (token: string, params?: { search?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.status) qs.set('status', params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return adminFetch<{
      success: boolean;
      payments: AdminPayment[];
      payouts: AdminPayout[];
      csv: string;
    }>(`/api/admin/transactions${suffix}`, token);
  },

  recheckTransaction: (token: string, type: 'payment' | 'payout', id: string) =>
    adminFetch<{ success: boolean; record: AdminPayment | AdminPayout }>(
      `/api/admin/transactions/${type}/${encodeURIComponent(id)}/recheck`,
      token,
      { method: 'POST' }
    ),

  getRooms: (token: string) =>
    adminFetch<{ success: boolean; rooms: AdminRoom[] }>('/api/admin/rooms', token),

  toggleFreezeRoom: (token: string, eventId: string, frozen?: boolean) =>
    adminFetch<{ success: boolean; payoutsFrozen: boolean }>(
      `/api/admin/rooms/${encodeURIComponent(eventId)}/freeze`,
      token,
      { method: 'POST', body: JSON.stringify(frozen === undefined ? {} : { frozen }) }
    ),

  deleteRoom: (token: string, eventId: string, reason = 'Removed by Monte Admin') =>
    adminFetch<{ success: boolean }>(
      `/api/admin/rooms/${encodeURIComponent(eventId)}`,
      token,
      { method: 'DELETE', body: JSON.stringify({ reason }) }
    ),

  getUsers: (token: string) =>
    adminFetch<{ success: boolean; users: AdminUser[] }>('/api/admin/users', token),

  toggleBanUser: (token: string, userId: string, otp: string, banned?: boolean) =>
    adminFetch<{ success: boolean; isBanned: boolean }>(
      `/api/admin/users/${encodeURIComponent(userId)}/ban`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({ otp, ...(banned === undefined ? {} : { banned }) }),
      }
    ),

  getReports: (token: string, status = 'all') =>
    adminFetch<{ success: boolean; reports: AdminReport[] }>(
      `/api/admin/reports?status=${encodeURIComponent(status)}`,
      token
    ),

  updateReportStatus: (
    token: string,
    reportId: string,
    status: 'open' | 'dismissed' | 'resolved'
  ) =>
    adminFetch<{ success: boolean; report: AdminReport }>(
      `/api/admin/reports/${encodeURIComponent(reportId)}`,
      token,
      { method: 'PATCH', body: JSON.stringify({ status }) }
    ),

  requestOtp: (token: string, action: string) =>
    adminFetch<{ success: boolean; message: string }>('/api/admin/otp/request', token, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),

  updateSettings: (
    token: string,
    payload: Partial<PlatformSettings> & { otp?: string }
  ) =>
    adminFetch<{ success: boolean; settings: PlatformSettings }>(
      '/api/admin/settings',
      token,
      { method: 'PATCH', body: JSON.stringify(payload) }
    ),

  getAuditLogs: (token: string) =>
    adminFetch<{ success: boolean; logs: AdminAuditLog[] }>('/api/admin/audit-logs', token),
};
