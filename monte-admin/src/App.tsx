import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  Calendar,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileText,
  Flag,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Megaphone,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Snowflake,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import { supabase } from './lib/supabase';
import {
  adminApi,
  AdminAuditLog,
  AdminOverview,
  AdminPayment,
  AdminPayout,
  AdminReport,
  AdminRoom,
  AdminUser,
  PlatformSettings,
} from './lib/adminApi';

type AdminTab =
  | 'overview'
  | 'transactions'
  | 'rooms'
  | 'users'
  | 'reports'
  | 'settings'
  | 'audit';

function formatKES(n: number) {
  return `KES ${Math.round(Number(n || 0)).toLocaleString('en-KE')}`;
}

function formatDate(iso?: string) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [adminEmail, setAdminEmail] = useState<string>('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ msg: string; kind: 'ok' | 'err' } | null>(null);

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [payments, setPayments] = useState<AdminPayment[]>([]);
  const [payouts, setPayouts] = useState<AdminPayout[]>([]);
  const [txCsv, setTxCsv] = useState('');
  const [txSubTab, setTxSubTab] = useState<'payments' | 'payouts'>('payments');
  const [txSearch, setTxSearch] = useState('');
  const [txStatus, setTxStatus] = useState('all');
  const [recheckingId, setRecheckingId] = useState<string | null>(null);

  const [rooms, setRooms] = useState<AdminRoom[]>([]);
  const [roomSearch, setRoomSearch] = useState('');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [reportFilter, setReportFilter] = useState<'all' | 'open' | 'resolved' | 'dismissed'>('open');
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);

  // Settings form state
  const [draftSettings, setDraftSettings] = useState<PlatformSettings>({
    id: 1,
    payouts_frozen: false,
    announcement_text: '',
    announcement_active: false,
    direct_unlock_fee: 40,
    max_payout_kes: 50000,
  });
  const [settingsOtp, setSettingsOtp] = useState('');
  const [otpSending, setOtpSending] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Ban user OTP modal
  const [banModalUser, setBanModalUser] = useState<AdminUser | null>(null);
  const [banOtp, setBanOtp] = useState('');
  const [banWorking, setBanWorking] = useState(false);

  const showToast = useCallback((msg: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ msg, kind });
    window.setTimeout(() => setToast((cur) => (cur?.msg === msg ? null : cur)), 4200);
  }, []);

  const verifyAdminSession = useCallback(async (accessToken: string, email: string) => {
    try {
      const ov = await adminApi.getOverview(accessToken);
      setToken(accessToken);
      setAdminEmail(email);
      setOverview(ov);
      setDraftSettings(ov.platformSettings);
      setLoginError(null);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Admin access denied';
      setLoginError(msg);
      setToken(null);
      setAdminEmail('');
      await supabase.auth.signOut().catch(() => {});
      return false;
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    void supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      const sess = data?.session;
      if (sess?.access_token && sess.user?.email) {
        await verifyAdminSession(sess.access_token, sess.user.email);
      }
      if (mounted) setAuthChecking(false);
    });
    return () => {
      mounted = false;
    };
  }, [verifyAdminSession]);

  const loadTabData = useCallback(
    async (activeTab: AdminTab, activeToken: string) => {
      setLoading(true);
      try {
        if (activeTab === 'overview') {
          const ov = await adminApi.getOverview(activeToken);
          setOverview(ov);
          setDraftSettings(ov.platformSettings);
        } else if (activeTab === 'transactions') {
          const res = await adminApi.getTransactions(activeToken, {
            search: txSearch,
            status: txStatus,
          });
          setPayments(res.payments || []);
          setPayouts(res.payouts || []);
          setTxCsv(res.csv || '');
        } else if (activeTab === 'rooms') {
          const res = await adminApi.getRooms(activeToken);
          setRooms(res.rooms || []);
        } else if (activeTab === 'users') {
          const res = await adminApi.getUsers(activeToken);
          setUsers(res.users || []);
        } else if (activeTab === 'reports') {
          const res = await adminApi.getReports(activeToken, reportFilter);
          setReports(res.reports || []);
        } else if (activeTab === 'settings') {
          const ov = await adminApi.getOverview(activeToken);
          setOverview(ov);
          setDraftSettings(ov.platformSettings);
        } else if (activeTab === 'audit') {
          const res = await adminApi.getAuditLogs(activeToken);
          setAuditLogs(res.logs || []);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to load data', 'err');
      } finally {
        setLoading(false);
      }
    },
    [txSearch, txStatus, reportFilter, showToast]
  );

  useEffect(() => {
    if (!token) return;
    void loadTabData(tab, token);
  }, [tab, token, loadTabData]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: loginEmail.trim(),
        password: loginPassword,
      });
      if (error || !data.session?.access_token) {
        setLoginError(error?.message || 'Invalid email or password.');
        return;
      }
      await verifyAdminSession(data.session.access_token, data.user?.email || loginEmail.trim());
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut().catch(() => {});
    setToken(null);
    setAdminEmail('');
    setOverview(null);
  };

  const handleDownloadCsv = () => {
    if (!txCsv) return;
    const blob = new Blob([txCsv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `monte-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRecheck = async (type: 'payment' | 'payout', id: string) => {
    if (!token) return;
    setRecheckingId(id);
    try {
      await adminApi.recheckTransaction(token, type, id);
      showToast('Synced live status from ProwlPay');
      await loadTabData('transactions', token);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Recheck failed', 'err');
    } finally {
      setRecheckingId(null);
    }
  };

  const handleToggleFreezeRoom = async (room: AdminRoom) => {
    if (!token) return;
    try {
      const res = await adminApi.toggleFreezeRoom(token, room.id, !room.payoutsFrozen);
      setRooms((prev) =>
        prev.map((r) => (r.id === room.id ? { ...r, payoutsFrozen: res.payoutsFrozen } : r))
      );
      showToast(
        res.payoutsFrozen
          ? `Payouts frozen for "${room.name}"`
          : `Payouts unfrozen for "${room.name}"`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to toggle freeze', 'err');
    }
  };

  const handleDeleteRoom = async (room: AdminRoom) => {
    if (!token) return;
    if (!window.confirm(`Permanently delete room "${room.name}"? This cannot be undone.`)) return;
    try {
      await adminApi.deleteRoom(token, room.id);
      setRooms((prev) => prev.filter((r) => r.id !== room.id));
      showToast(`Deleted "${room.name}"`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed', 'err');
    }
  };

  const handleRequestAdminOtp = async (actionLabel: string) => {
    if (!token) return;
    setOtpSending(true);
    try {
      const res = await adminApi.requestOtp(token, actionLabel);
      showToast(res.message || '6-digit admin OTP sent to your email');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to send OTP', 'err');
    } finally {
      setOtpSending(false);
    }
  };

  const handleConfirmBan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !banModalUser) return;
    setBanWorking(true);
    try {
      const res = await adminApi.toggleBanUser(
        token,
        banModalUser.id,
        banOtp.trim(),
        !banModalUser.isBanned
      );
      setUsers((prev) =>
        prev.map((u) => (u.id === banModalUser.id ? { ...u, isBanned: res.isBanned } : u))
      );
      showToast(
        res.isBanned ? `Suspended ${banModalUser.email}` : `Restored ${banModalUser.email}`
      );
      setBanModalUser(null);
      setBanOtp('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed', 'err');
    } finally {
      setBanWorking(false);
    }
  };

  const handleUpdateReport = async (
    reportId: string,
    status: 'resolved' | 'dismissed'
  ) => {
    if (!token) return;
    try {
      await adminApi.updateReportStatus(token, reportId, status);
      showToast(`Report marked ${status}`);
      await loadTabData('reports', token);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update report', 'err');
    }
  };

  const needsSettingsOtp = useMemo(() => {
    const cur = overview?.platformSettings;
    if (!cur) return false;
    return (
      Boolean(draftSettings.payouts_frozen) !== Boolean(cur.payouts_frozen) ||
      Number(draftSettings.direct_unlock_fee) !== Number(cur.direct_unlock_fee) ||
      Number(draftSettings.max_payout_kes) !== Number(cur.max_payout_kes)
    );
  }, [draftSettings, overview]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSavingSettings(true);
    try {
      const res = await adminApi.updateSettings(token, {
        ...draftSettings,
        ...(needsSettingsOtp ? { otp: settingsOtp.trim() } : {}),
      });
      setDraftSettings(res.settings);
      setOverview((prev) => (prev ? { ...prev, platformSettings: res.settings } : prev));
      setSettingsOtp('');
      showToast('Platform settings saved!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save settings', 'err');
    } finally {
      setSavingSettings(false);
    }
  };

  const filteredRooms = useMemo(() => {
    const q = roomSearch.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter((r) =>
      [r.name, r.hostName, r.hostEmail, r.location, r.inviteCode]
        .filter(Boolean)
        .some((v) => v.toLowerCase().includes(q))
    );
  }, [rooms, roomSearch]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) =>
      [u.name, u.email, u.phone, u.username]
        .filter(Boolean)
        .some((v) => v.toLowerCase().includes(q))
    );
  }, [users, userSearch]);

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#070E24] flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-[#2B7FFF]" />
      </div>
    );
  }

  // LOGIN GATE
  if (!token) {
    return (
      <div className="min-h-screen bg-[#070E24] flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl border border-[#2B7FFF]/30 bg-[#0D1838] p-7 shadow-2xl space-y-6">
          <div className="text-center space-y-2">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#1A6BFF] to-[#0B2E8F] shadow-lg">
              <ShieldCheck className="h-7 w-7 text-white" />
            </div>
            <h1 className="text-2xl font-black tracking-tight text-white">Monte Admin</h1>
            <p className="text-xs text-white/65">
              Authorized platform operators only (`ADMIN_EMAILS`).
            </p>
          </div>

          <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-white/70 mb-1.5">
                Admin Email
              </label>
              <input
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="admin@gmail.com"
                className="w-full rounded-xl border border-[#2B7FFF]/30 bg-[#070E24] px-4 py-3 text-sm text-white focus:border-[#2B7FFF] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-white/70 mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPw ? 'text' : 'password'}
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter your Monte password"
                  className="w-full rounded-xl border border-[#2B7FFF]/30 bg-[#070E24] px-4 pr-11 py-3 text-sm text-white focus:border-[#2B7FFF] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-white/50 hover:text-white"
                >
                  {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {loginError && (
              <div className="rounded-xl border border-red-400/40 bg-red-500/15 px-3.5 py-2.5 text-xs font-semibold text-red-200 flex items-start gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
                <span>{loginError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loginLoading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1A6BFF] hover:bg-[#2B7FFF] disabled:opacity-60 py-3.5 text-sm font-extrabold text-white shadow-lg transition active:scale-95"
            >
              {loginLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Verifying Admin Access…
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4" />
                  Sign In to Monte Admin
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const navItems: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'transactions', label: 'Transactions', icon: Wallet },
    { id: 'rooms', label: 'Rooms', icon: Calendar },
    { id: 'users', label: 'Users', icon: Users },
    { id: 'reports', label: 'Reports', icon: Flag, badge: overview?.kpis.openReportsCount },
    { id: 'settings', label: 'Settings', icon: Settings },
    { id: 'audit', label: 'Audit Logs', icon: FileText },
  ];

  return (
    <div className="min-h-screen bg-[#070E24] text-white flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-64 md:fixed md:inset-y-0 bg-[#0B1636] border-r border-[#2B7FFF]/20 p-4">
        <div className="flex items-center gap-3 pb-4 border-b border-[#2B7FFF]/15">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#1A6BFF] to-[#0B2E8F]">
            <ShieldCheck className="h-5 w-5 text-white" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-black tracking-tight">MONTE ADMIN</p>
            <p className="truncate text-[11px] text-white/55">{adminEmail}</p>
          </div>
        </div>

        <nav className="mt-4 flex-1 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-bold transition-colors duration-150 ${
                  active
                    ? 'bg-[#1A6BFF] text-white shadow'
                    : 'text-white/75 hover:bg-[#13224A] hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {item.badge && item.badge > 0 ? (
                  <span className="rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-black text-white">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={() => void handleLogout()}
          className="mt-4 w-full inline-flex items-center justify-center gap-2 rounded-xl border border-red-400/35 bg-red-500/10 hover:bg-red-500/20 py-2.5 text-xs font-extrabold text-red-300 transition"
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </button>
      </aside>

      {/* Mobile Header */}
      <header className="md:hidden sticky top-0 z-30 flex items-center justify-between bg-[#0B1636] border-b border-[#2B7FFF]/20 px-4 py-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-[#38BDF8]" />
          <span className="font-black text-sm">MONTE ADMIN</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadTabData(tab, token)}
            className="rounded-lg bg-[#13224A] p-2 text-white/80"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="rounded-lg bg-red-500/15 p-2 text-red-300"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Mobile Tab Strip */}
      <div className="md:hidden flex items-center gap-1.5 overflow-x-auto bg-[#0B1636]/95 border-b border-[#2B7FFF]/15 px-3 py-2">
        {navItems.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-extrabold transition-colors duration-150 ${
                active ? 'bg-[#1A6BFF] text-white' : 'bg-[#13224A] text-white/70'
              }`}
            >
              {item.label}
              {item.badge && item.badge > 0 ? ` (${item.badge})` : ''}
            </button>
          );
        })}
      </div>

      {/* Main Content */}
      <main className="flex-1 md:ml-64 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto space-y-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xl sm:text-2xl font-black capitalize">
              {tab === 'audit' ? 'Admin Audit Logs' : tab}
            </h2>
            <p className="text-xs text-white/55">
              Live data from Monte Events Render API
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadTabData(tab, token)}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl border border-[#2B7FFF]/35 bg-[#13224A] hover:bg-[#1A2D5E] px-3.5 py-2 text-xs font-extrabold text-white transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {toast && (
          <div
            className={`rounded-2xl border px-4 py-3 text-xs font-bold flex items-center gap-2 ${
              toast.kind === 'ok'
                ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                : 'border-red-400/40 bg-red-500/15 text-red-200'
            }`}
          >
            {toast.kind === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
            )}
            <span>{toast.msg}</span>
          </div>
        )}

        {/* TAB 1: OVERVIEW */}
        {tab === 'overview' && overview && (
          <div className="space-y-5">
            {overview.platformSettings.payouts_frozen && (
              <div className="rounded-2xl border border-amber-400/45 bg-amber-500/15 px-4 py-3 flex items-center gap-2.5 text-xs font-extrabold text-amber-200">
                <Snowflake className="h-4 w-4 text-amber-300 shrink-0" />
                GLOBAL PAYOUTS FREEZE IS ACTIVE — All host M-PESA withdrawals are currently paused.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[
                { label: 'Total Collected', value: formatKES(overview.kpis.totalCollected), sub: 'Verified paid M-PESA inflows', accent: 'text-[#38BDF8]' },
                { label: 'Open Room Wallets Owed', value: formatKES(overview.kpis.openRoomWalletsOwed), sub: 'Unwithdrawn host balances', accent: 'text-amber-300' },
                { label: 'Estimated Net Profit', value: formatKES(overview.kpis.estimatedNetProfit), sub: `Fees ${formatKES(overview.kpis.serviceFeeRevenue)} + Unlock ${formatKES(overview.kpis.directUnlockRevenue)} − B2C ${formatKES(overview.kpis.completedPayoutFees)}`, accent: 'text-emerald-400' },
                { label: 'Active Rooms', value: String(overview.kpis.activeRoomsCount), sub: 'Total event rooms created', accent: 'text-white' },
                { label: 'Registered Users', value: String(overview.kpis.totalUsersCount), sub: 'Supabase Auth accounts', accent: 'text-white' },
                { label: 'Open Event Reports', value: String(overview.kpis.openReportsCount), sub: 'Awaiting moderation review', accent: overview.kpis.openReportsCount > 0 ? 'text-red-400' : 'text-emerald-400' },
              ].map((card) => (
                <div
                  key={card.label}
                  className="rounded-2xl border border-[#2B7FFF]/25 bg-[#0D1838] p-5 space-y-1.5"
                >
                  <p className="text-xs font-bold uppercase tracking-wider text-white/55">
                    {card.label}
                  </p>
                  <p className={`text-2xl font-black ${card.accent}`}>{card.value}</p>
                  <p className="text-[11px] text-white/55">{card.sub}</p>
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-[#2B7FFF]/25 bg-[#0D1838] p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Activity className="h-5 w-5 text-[#38BDF8]" />
                <div>
                  <p className="text-sm font-extrabold">System Health</p>
                  <p className="text-xs text-white/55">
                    Checked {formatDate(overview.health.timestamp)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="rounded-full bg-emerald-500/15 border border-emerald-400/35 px-3 py-1 text-xs font-extrabold text-emerald-300">
                  Supabase: {overview.health.supabase ? 'Healthy' : 'Error'}
                </span>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-extrabold border ${
                    overview.health.prowlpay
                      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                      : 'bg-red-500/15 border-red-400/35 text-red-300'
                  }`}
                >
                  ProwlPay: {overview.health.prowlpay ? 'Configured' : 'Missing Key'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: TRANSACTIONS */}
        {tab === 'transactions' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-xl bg-[#0D1838] p-1 border border-[#2B7FFF]/25">
                {(['payments', 'payouts'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setTxSubTab(st)}
                    className={`rounded-lg px-4 py-1.5 text-xs font-extrabold capitalize transition-colors duration-150 ${
                      txSubTab === st ? 'bg-[#1A6BFF] text-white' : 'text-white/65'
                    }`}
                  >
                    {st} ({st === 'payments' ? payments.length : payouts.length})
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-white/45" />
                  <input
                    type="text"
                    value={txSearch}
                    onChange={(e) => setTxSearch(e.target.value)}
                    placeholder="Search phone, ref, receipt..."
                    className="rounded-xl border border-[#2B7FFF]/30 bg-[#0D1838] pl-9 pr-3 py-2 text-xs text-white focus:border-[#2B7FFF] focus:outline-none"
                  />
                </div>
                <select
                  value={txStatus}
                  onChange={(e) => setTxStatus(e.target.value)}
                  className="rounded-xl border border-[#2B7FFF]/30 bg-[#0D1838] px-3 py-2 text-xs font-bold text-white"
                >
                  <option value="all">All Statuses</option>
                  <option value="paid">Paid</option>
                  <option value="pending">Pending</option>
                  <option value="completed">Completed</option>
                  <option value="processing">Processing</option>
                  <option value="failed">Failed</option>
                </select>
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-extrabold text-white"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-[#2B7FFF]/25 bg-[#0D1838] overflow-x-auto">
              {txSubTab === 'payments' ? (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#2B7FFF]/20 text-white/55 uppercase">
                    <tr>
                      <th className="p-3">Ref / Receipt</th>
                      <th className="p-3">Phone</th>
                      <th className="p-3">Amount</th>
                      <th className="p-3">Purpose</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Date</th>
                      <th className="p-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2B7FFF]/10">
                    {payments.map((p) => (
                      <tr key={p.id} className="hover:bg-white/5">
                        <td className="p-3 font-mono font-bold">
                          {p.mpesa_receipt || p.reference || p.id.slice(0, 8)}
                        </td>
                        <td className="p-3">{p.phone || '—'}</td>
                        <td className="p-3 font-extrabold text-[#38BDF8]">
                          {formatKES(p.total_charged || p.amount)}
                        </td>
                        <td className="p-3 text-white/70">{p.payment_purpose || 'guest_ticket'}</td>
                        <td className="p-3">
                          <span className="rounded-full bg-white/10 px-2.5 py-0.5 font-bold uppercase text-[10px]">
                            {p.status}
                          </span>
                        </td>
                        <td className="p-3 text-white/60">{formatDate(p.created_at)}</td>
                        <td className="p-3 text-right">
                          <button
                            type="button"
                            disabled={recheckingId === p.id}
                            onClick={() => void handleRecheck('payment', p.id)}
                            className="rounded-lg bg-[#1A6BFF]/20 hover:bg-[#1A6BFF]/35 px-2.5 py-1 text-[11px] font-bold text-[#38BDF8]"
                          >
                            {recheckingId === p.id ? 'Checking…' : 'Recheck'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#2B7FFF]/20 text-white/55 uppercase">
                    <tr>
                      <th className="p-3">Transfer ID</th>
                      <th className="p-3">Host Phone</th>
                      <th className="p-3">Amount</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Date</th>
                      <th className="p-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2B7FFF]/10">
                    {payouts.map((p) => (
                      <tr key={p.id} className="hover:bg-white/5">
                        <td className="p-3 font-mono font-bold">
                          {p.provider_reference || p.provider_transfer_id || p.id.slice(0, 8)}
                        </td>
                        <td className="p-3">{p.phone_number}</td>
                        <td className="p-3 font-extrabold text-emerald-400">
                          {formatKES(p.amount)}
                        </td>
                        <td className="p-3">
                          <span className="rounded-full bg-white/10 px-2.5 py-0.5 font-bold uppercase text-[10px]">
                            {p.status}
                          </span>
                        </td>
                        <td className="p-3 text-white/60">{formatDate(p.created_at)}</td>
                        <td className="p-3 text-right">
                          <button
                            type="button"
                            disabled={recheckingId === p.id}
                            onClick={() => void handleRecheck('payout', p.id)}
                            className="rounded-lg bg-[#1A6BFF]/20 hover:bg-[#1A6BFF]/35 px-2.5 py-1 text-[11px] font-bold text-[#38BDF8]"
                          >
                            {recheckingId === p.id ? 'Checking…' : 'Recheck'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: ROOMS */}
        {tab === 'rooms' && (
          <div className="space-y-4">
            <div className="relative max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/45" />
              <input
                type="text"
                value={roomSearch}
                onChange={(e) => setRoomSearch(e.target.value)}
                placeholder="Search rooms, host, location..."
                className="w-full rounded-xl border border-[#2B7FFF]/30 bg-[#0D1838] pl-9 pr-3 py-2 text-xs text-white focus:border-[#2B7FFF] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredRooms.map((r) => (
                <div
                  key={r.id}
                  className="rounded-2xl border border-[#2B7FFF]/25 bg-[#0D1838] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-extrabold">{r.name}</p>
                      <p className="text-xs text-white/60 truncate">
                        Host: {r.hostName} {r.hostEmail ? `(${r.hostEmail})` : ''}
                      </p>
                    </div>
                    {r.payoutsFrozen && (
                      <span className="shrink-0 rounded-full bg-amber-500/20 border border-amber-400/40 px-2.5 py-0.5 text-[10px] font-black text-amber-300">
                        FROZEN
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#070E24] p-2.5 text-[11px]">
                    <div>
                      <span className="text-white/50 block">Wallet</span>
                      <span className="font-extrabold text-[#38BDF8]">
                        {formatKES(r.walletBalance)}
                      </span>
                    </div>
                    <div>
                      <span className="text-white/50 block">Withdrawn</span>
                      <span className="font-extrabold text-emerald-400">
                        {formatKES(r.walletWithdrawn)}
                      </span>
                    </div>
                    <div>
                      <span className="text-white/50 block">Guests</span>
                      <span className="font-extrabold">
                        {r.paidCount}/{r.guestCount} paid
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-white/55">
                      {r.payoutType} · {r.inviteCode}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleToggleFreezeRoom(r)}
                        className="inline-flex items-center gap-1 rounded-xl border border-amber-400/40 bg-amber-500/15 hover:bg-amber-500/25 px-3 py-1.5 text-xs font-extrabold text-amber-200"
                      >
                        <Snowflake className="h-3.5 w-3.5" />
                        {r.payoutsFrozen ? 'Unfreeze' : 'Freeze'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteRoom(r)}
                        className="inline-flex items-center gap-1 rounded-xl border border-red-400/40 bg-red-500/15 hover:bg-red-500/25 px-3 py-1.5 text-xs font-extrabold text-red-200"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: USERS */}
        {tab === 'users' && (
          <div className="space-y-4">
            <div className="relative max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/45" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search users by name, email, phone..."
                className="w-full rounded-xl border border-[#2B7FFF]/30 bg-[#0D1838] pl-9 pr-3 py-2 text-xs text-white focus:border-[#2B7FFF] focus:outline-none"
              />
            </div>

            <div className="rounded-2xl border border-[#2B7FFF]/25 bg-[#0D1838] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#2B7FFF]/20 text-white/55 uppercase">
                  <tr>
                    <th className="p-3">User</th>
                    <th className="p-3">Phone</th>
                    <th className="p-3">Rooms / Payments</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2B7FFF]/10">
                  {filteredUsers.map((u) => (
                    <tr key={u.id} className="hover:bg-white/5">
                      <td className="p-3">
                        <p className="font-extrabold">{u.name}</p>
                        <p className="text-[11px] text-white/55">{u.email}</p>
                      </td>
                      <td className="p-3">{u.phone || '—'}</td>
                      <td className="p-3">
                        {u.eventsCount} rooms · {u.paymentsCount} payments
                      </td>
                      <td className="p-3">
                        {u.isBanned ? (
                          <span className="rounded-full bg-red-500/20 px-2.5 py-0.5 text-[10px] font-black text-red-300">
                            SUSPENDED
                          </span>
                        ) : (
                          <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-black text-emerald-300">
                            ACTIVE
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setBanModalUser(u);
                            setBanOtp('');
                          }}
                          className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-extrabold ${
                            u.isBanned
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-red-500/20 text-red-300'
                          }`}
                        >
                          <Ban className="h-3.5 w-3.5" />
                          {u.isBanned ? 'Unban' : 'Ban'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 5: REPORTS */}
        {tab === 'reports' && (
          <div className="space-y-4">
            <div className="inline-flex rounded-xl bg-[#0D1838] p-1 border border-[#2B7FFF]/25">
              {(['open', 'resolved', 'dismissed', 'all'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setReportFilter(f)}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-extrabold capitalize transition-colors duration-150 ${
                    reportFilter === f ? 'bg-[#1A6BFF] text-white' : 'text-white/65'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            {reports.length === 0 ? (
              <div className="rounded-2xl border border-[#2B7FFF]/20 bg-[#0D1838] p-8 text-center text-xs text-white/60">
                No {reportFilter === 'all' ? '' : reportFilter} event reports found.
              </div>
            ) : (
              <div className="space-y-3">
                {reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="rounded-2xl border border-[#2B7FFF]/25 bg-[#0D1838] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-red-500/20 px-2.5 py-0.5 text-[10px] font-black text-red-300">
                          {rep.reason}
                        </span>
                        <span className="text-[11px] text-white/50">
                          {formatDate(rep.created_at)}
                        </span>
                      </div>
                      <p className="text-xs text-white/80">
                        {rep.details || 'No additional details provided.'}
                      </p>
                      <p className="text-[11px] font-mono text-white/45">
                        Event: {rep.event_id}
                      </p>
                    </div>
                    {rep.status === 'open' && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleUpdateReport(rep.id, 'resolved')}
                          className="rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-extrabold text-white"
                        >
                          Resolve
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleUpdateReport(rep.id, 'dismissed')}
                          className="rounded-xl border border-white/20 px-3.5 py-2 text-xs font-bold text-white/80 hover:bg-white/10"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 6: SETTINGS */}
        {tab === 'settings' && (
          <form
            onSubmit={(e) => void handleSaveSettings(e)}
            className="rounded-2xl border border-[#2B7FFF]/25 bg-[#0D1838] p-5 sm:p-6 space-y-5 max-w-2xl"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-sm font-extrabold">
                  <Megaphone className="h-4 w-4 text-[#38BDF8]" />
                  Live Home Announcement Banner
                </span>
                <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftSettings.announcement_active}
                    onChange={(e) =>
                      setDraftSettings((s) => ({ ...s, announcement_active: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[#1A6BFF]"
                  />
                  Active
                </label>
              </div>
              <textarea
                rows={2}
                value={draftSettings.announcement_text}
                onChange={(e) =>
                  setDraftSettings((s) => ({ ...s, announcement_text: e.target.value }))
                }
                placeholder="e.g. Scheduled M-PESA maintenance tonight at 11 PM EAT."
                className="w-full rounded-xl border border-[#2B7FFF]/30 bg-[#070E24] px-3.5 py-2.5 text-sm text-white focus:border-[#2B7FFF] focus:outline-none"
              />
            </div>

            <div className="pt-4 border-t border-[#2B7FFF]/15 space-y-4">
              <div className="flex items-center justify-between rounded-xl border border-amber-400/35 bg-amber-500/10 p-3.5">
                <div>
                  <p className="text-sm font-extrabold text-amber-200">
                    Global Payouts Freeze (Emergency Kill Switch)
                  </p>
                  <p className="text-xs text-amber-100/70">
                    Pauses all host M-PESA B2C withdrawals across the entire platform.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={draftSettings.payouts_frozen}
                  onChange={(e) =>
                    setDraftSettings((s) => ({ ...s, payouts_frozen: e.target.checked }))
                  }
                  className="h-5 w-5 accent-amber-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-white/65 mb-1.5">
                    Direct Unlock Fee (KES)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={draftSettings.direct_unlock_fee}
                    onChange={(e) =>
                      setDraftSettings((s) => ({
                        ...s,
                        direct_unlock_fee: Number(e.target.value) || 40,
                      }))
                    }
                    className="w-full rounded-xl border border-[#2B7FFF]/30 bg-[#070E24] px-3.5 py-2.5 text-sm font-bold text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-white/65 mb-1.5">
                    Max Single Payout Cap (KES)
                  </label>
                  <input
                    type="number"
                    min={100}
                    value={draftSettings.max_payout_kes}
                    onChange={(e) =>
                      setDraftSettings((s) => ({
                        ...s,
                        max_payout_kes: Number(e.target.value) || 50000,
                      }))
                    }
                    className="w-full rounded-xl border border-[#2B7FFF]/30 bg-[#070E24] px-3.5 py-2.5 text-sm font-bold text-white"
                  />
                </div>
              </div>
            </div>

            {needsSettingsOtp && (
              <div className="rounded-xl border border-[#2B7FFF]/40 bg-[#070E24] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-[#38BDF8]">
                    6-Digit Admin Email OTP Required for Freeze / Fee Changes
                  </p>
                  <button
                    type="button"
                    disabled={otpSending}
                    onClick={() => void handleRequestAdminOtp('Update Platform Settings')}
                    className="rounded-lg bg-[#1A6BFF] hover:bg-[#2B7FFF] px-3 py-1.5 text-[11px] font-extrabold text-white"
                  >
                    {otpSending ? 'Sending…' : 'Send OTP'}
                  </button>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={settingsOtp}
                  onChange={(e) => setSettingsOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit OTP sent to your admin email"
                  className="w-full rounded-xl border border-[#2B7FFF]/35 bg-[#0D1838] px-3.5 py-2.5 text-sm font-mono font-black tracking-widest text-white"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={savingSettings || (needsSettingsOtp && settingsOtp.length !== 6)}
              className="w-full rounded-2xl bg-[#1A6BFF] hover:bg-[#2B7FFF] disabled:opacity-55 py-3 text-sm font-extrabold text-white shadow-lg transition"
            >
              {savingSettings ? 'Saving Settings…' : 'Save Platform Settings'}
            </button>
          </form>
        )}

        {/* TAB 7: AUDIT LOGS */}
        {tab === 'audit' && (
          <div className="rounded-2xl border border-[#2B7FFF]/25 bg-[#0D1838] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#2B7FFF]/20 text-white/55 uppercase">
                <tr>
                  <th className="p-3">Time</th>
                  <th className="p-3">Admin</th>
                  <th className="p-3">Action</th>
                  <th className="p-3">Target</th>
                  <th className="p-3">Metadata</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B7FFF]/10">
                {auditLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-white/5">
                    <td className="p-3 text-white/60 whitespace-nowrap">{formatDate(l.created_at)}</td>
                    <td className="p-3 font-bold">{l.admin_email}</td>
                    <td className="p-3 font-mono text-[#38BDF8]">{l.action}</td>
                    <td className="p-3 font-mono text-white/70">{l.target_id || '—'}</td>
                    <td className="p-3 font-mono text-[11px] text-white/55 max-w-xs truncate">
                      {l.metadata ? JSON.stringify(l.metadata) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>

      {/* Ban / Unban OTP Modal */}
      {banModalUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 backdrop-blur-md p-4"
          onClick={() => !banWorking && setBanModalUser(null)}
        >
          <form
            onSubmit={(e) => void handleConfirmBan(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border border-[#2B7FFF]/35 bg-[#0D1838] p-6 shadow-2xl space-y-4"
          >
            <h3 className="text-lg font-black">
              {banModalUser.isBanned ? 'Restore User Account' : 'Suspend User Account'}
            </h3>
            <p className="text-xs text-white/70">
              Target: <span className="font-bold text-white">{banModalUser.name}</span> ({banModalUser.email})
            </p>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#38BDF8]">
                Requires 6-digit Admin Email OTP
              </span>
              <button
                type="button"
                disabled={otpSending}
                onClick={() =>
                  void handleRequestAdminOtp(
                    `${banModalUser.isBanned ? 'Unban' : 'Ban'} ${banModalUser.email}`
                  )
                }
                className="rounded-lg bg-[#1A6BFF] px-3 py-1.5 text-[11px] font-extrabold text-white"
              >
                {otpSending ? 'Sending…' : 'Send OTP'}
              </button>
            </div>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              value={banOtp}
              onChange={(e) => setBanOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Enter 6-digit Admin OTP"
              className="w-full rounded-xl border border-[#2B7FFF]/35 bg-[#070E24] px-3.5 py-2.5 text-sm font-mono font-black tracking-widest text-white"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setBanModalUser(null)}
                className="rounded-xl border border-white/20 px-4 py-2 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={banWorking || banOtp.length !== 6}
                className="rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-55 px-4 py-2 text-xs font-extrabold text-white"
              >
                {banWorking ? 'Updating…' : banModalUser.isBanned ? 'Confirm Unban' : 'Confirm Ban'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
