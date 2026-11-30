import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  Phone,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { MonteEvent, PayoutRecord, UserProfile } from '../types';
import { formatKES } from '../data/sampleData';
import { validateKenyanPhone } from '../lib/validation';
import { supabase } from '../lib/supabase';
import {
  fetchEventPayoutsOnApi,
  fetchPayoutStatusOnApi,
  initiateHostWithdrawalOnApi,
  requestWithdrawalOtpOnApi,
} from '../lib/api';
import { ScrollProgressBar } from './MotionPrimitives';

interface RoomWalletCardProps {
  event: MonteEvent;
  user: UserProfile;
  isHost: boolean;
  refreshKey?: number;
  onShowToast: (msg: string, type?: 'success' | 'info') => void;
}

export const RoomWalletCard: React.FC<RoomWalletCardProps> = ({
  event,
  user,
  isHost,
  refreshKey = 0,
  onShowToast,
}) => {
  const paidGuestsCount = event.guests.filter((g) => g.paid).length;
  const totalGuestsCount = event.guests.length;
  const confirmedGuestsTotal = event.guests
    .filter((g) => g.paid)
    .reduce((sum, g) => sum + Math.round(Number(g.amount || event.costPerPerson || 0)), 0);
  const targetAmount = Math.max(
    0,
    event.totalBudget || event.costPerPerson * Math.max(event.maxGuests, totalGuestsCount)
  );

  const [walletBalance, setWalletBalance] = useState<number>(
    Math.max(Number(event.walletBalance || 0), confirmedGuestsTotal)
  );
  const [walletWithdrawn, setWalletWithdrawn] = useState<number>(
    Number(event.walletWithdrawn || 0)
  );
  const [payoutPhone, setPayoutPhone] = useState<string>(
    event.hostMpesaPhone ||
      event.mpesaNumber ||
      (user.mpesaNumber && user.mpesaNumber !== 'Not linked' ? user.mpesaNumber : '') ||
      user.phone ||
      ''
  );
  const [payouts, setPayouts] = useState<PayoutRecord[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpNotice, setOtpNotice] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [pollingPayoutId, setPollingPayoutId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);

  const clearPoll = () => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const loadWallet = useCallback(async () => {
    if (!event.id || event.id.startsWith('evt-')) return;
    const res = await fetchEventPayoutsOnApi(event.id);
    if (!res.success) return;
    setWalletBalance(res.walletBalance);
    setWalletWithdrawn(res.walletWithdrawn);
    if (res.hostMpesaPhone && !payoutPhone) {
      setPayoutPhone(res.hostMpesaPhone);
    }
    setPayouts(res.payouts);
  }, [event.id]);

  useEffect(() => {
    setWalletBalance(Number(event.walletBalance || 0));
    setWalletWithdrawn(Number(event.walletWithdrawn || 0));
    void loadWallet();
    return () => clearPoll();
  }, [event.id, event.walletBalance, event.walletWithdrawn, refreshKey, loadWallet]);

  const displayWalletBalance = Math.max(walletBalance, confirmedGuestsTotal);
  const available = Math.max(0, Math.round(displayWalletBalance - walletWithdrawn));
  const progressPct =
    targetAmount > 0
      ? Math.min(100, Math.round((displayWalletBalance / targetAmount) * 100))
      : paidGuestsCount > 0 && totalGuestsCount > 0
      ? Math.round((paidGuestsCount / totalGuestsCount) * 100)
      : 0;

  const allGuestsPaid =
    (totalGuestsCount > 0 && paidGuestsCount >= totalGuestsCount) ||
    (targetAmount > 0 && displayWalletBalance >= targetAmount);

  const hasActivePayout = payouts.some(
    (p) =>
      p.status === 'PENDING' ||
      p.status === 'PROCESSING' ||
      p.status === 'SUBMITTED'
  );
  const canWithdraw =
    isHost && allGuestsPaid && available > 0 && !withdrawing && !hasActivePayout;

  const startPollingPayout = (payoutId: string, accessToken: string) => {
    clearPoll();
    setPollingPayoutId(payoutId);
    let ticks = 0;

    pollRef.current = window.setInterval(async () => {
      ticks += 1;
      const statusRes = await fetchPayoutStatusOnApi({ payoutId, accessToken });
      if (statusRes.success && statusRes.payout) {
        const p = statusRes.payout;
        setPayouts((prev) =>
          prev.some((item) => item.id === p.id)
            ? prev.map((item) => (item.id === p.id ? p : item))
            : [p, ...prev]
        );

        if (p.status === 'COMPLETED') {
          clearPoll();
          setPollingPayoutId(null);
          setWithdrawing(false);
          setWalletWithdrawn((prev) => prev + Number(p.amount || 0));
          onShowToast(
            `Withdrawal completed! ${formatKES(p.amount)} sent to ${p.phone_number}.`,
            'success'
          );
          void loadWallet();
          return;
        }

        if (p.status === 'FAILED') {
          clearPoll();
          setPollingPayoutId(null);
          setWithdrawing(false);
          setErrorMsg(p.error_message || 'ProwlPay transfer failed. Please try again.');
          return;
        }
      }

      if (ticks >= 25) {
        clearPoll();
        setPollingPayoutId(null);
        setWithdrawing(false);
        onShowToast(
          'Transfer is still processing on M-PESA. Check Payout History shortly.',
          'info'
        );
      }
    }, 3000);
  };

  const handleRequestOtp = async () => {
    const phoneCheck = validateKenyanPhone(payoutPhone, { requireSafaricom: true });
    if (!phoneCheck.valid) {
      setErrorMsg(phoneCheck.error || 'Please enter a valid Safaricom M-PESA number.');
      return;
    }
    setErrorMsg(null);
    setOtpNotice(null);
    setOtpSending(true);
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) {
      setOtpSending(false);
      setErrorMsg('Please sign in again to request a withdrawal verification code.');
      return;
    }
    const res = await requestWithdrawalOtpOnApi({
      eventId: event.id,
      phoneNumber: phoneCheck.mpesa254 || payoutPhone.trim(),
      accessToken,
    });
    setOtpSending(false);
    if (!res.success) {
      setErrorMsg(res.error || 'Could not send 6-digit verification code.');
      return;
    }
    setOtpSent(true);
    setOtpCode('');
    setOtpNotice(
      res.message || 'A 6-digit security code was sent to your email. Expires in 10 minutes.'
    );
    onShowToast('6-digit withdrawal code sent to your email!', 'success');
  };

  const handleConfirmWithdraw = async () => {
    const phoneCheck = validateKenyanPhone(payoutPhone, { requireSafaricom: true });
    if (!phoneCheck.valid) {
      setErrorMsg(phoneCheck.error || 'Please enter a valid Safaricom M-PESA number.');
      return;
    }
    const cleanOtp = otpCode.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setErrorMsg('Please enter the 6-digit security code sent to your email.');
      return;
    }
    const cleanPhone = phoneCheck.mpesa254 || payoutPhone.trim();
    setErrorMsg(null);
    setWithdrawing(true);

    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) {
      setWithdrawing(false);
      setErrorMsg('Please sign in again to withdraw funds.');
      return;
    }

    const res = await initiateHostWithdrawalOnApi({
      eventId: event.id,
      phoneNumber: cleanPhone,
      otp: cleanOtp,
      accessToken,
    });

    if (!res.success || !res.payout) {
      setWithdrawing(false);
      setErrorMsg(res.error || 'Could not initiate withdrawal.');
      return;
    }

    setConfirmOpen(false);
    setOtpSent(false);
    setOtpCode('');
    setOtpNotice(null);

    const created = res.payout;
    setPayouts((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);

    if (created.status === 'COMPLETED') {
      setWithdrawing(false);
      setWalletWithdrawn((prev) => prev + Number(created.amount || 0));
      onShowToast(
        `Withdrawal completed! ${formatKES(created.amount)} sent to ${created.phone_number}.`,
        'success'
      );
      void loadWallet();
      return;
    }

    onShowToast(
      `Sending ${formatKES(created.amount)} to ${created.phone_number} via M-PESA…`,
      'info'
    );
    startPollingPayout(created.id, accessToken);
  };

  return (
    <div className="rounded-3xl border border-[#2B7FFF]/35 bg-gradient-to-br from-[#0B1A3A] via-[#0F234D] to-[#0A1430] p-5 text-white shadow-monte space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/20 border border-emerald-400/35 text-emerald-400">
            <Wallet className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-extrabold tracking-tight text-white">
                Room Wallet
              </h3>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 px-2 py-0.5 text-[10px] font-extrabold text-emerald-300">
                <ShieldCheck className="h-3 w-3" />
                Auto M-PESA Payout
              </span>
            </div>
            <p className="text-[11px] text-blue-200/80">
              Confirmed STK Push payments credit this room’s wallet automatically
            </p>
          </div>
        </div>

        <span className="rounded-full bg-white/10 border border-white/15 px-3 py-1 text-xs font-extrabold text-emerald-300">
          Paid Guests: {paidGuestsCount} / {totalGuestsCount}
        </span>
      </div>

      {/* Balance & Target Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-blue-200/70">
            Wallet Balance
          </p>
          <p className="mt-1 text-xl sm:text-2xl font-extrabold text-emerald-400">
            {formatKES(displayWalletBalance)}
          </p>
          {walletWithdrawn > 0 && (
            <p className="text-[10px] text-blue-200/75 mt-0.5">
              Available: {formatKES(available)}
            </p>
          )}
        </div>

        <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-blue-200/70">
            Room Target
          </p>
          <p className="mt-1 text-xl sm:text-2xl font-extrabold text-white">
            {formatKES(targetAmount)}
          </p>
          <p className="text-[10px] text-blue-200/75 mt-0.5">{progressPct}% funded</p>
        </div>

        <div className="col-span-2 sm:col-span-1 rounded-2xl bg-white/5 border border-white/10 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-blue-200/70">
            Withdrawn
          </p>
          <p className="mt-1 text-xl sm:text-2xl font-extrabold text-blue-200">
            {formatKES(walletWithdrawn)}
          </p>
          <p className="text-[10px] text-blue-200/75 mt-0.5">
            Sent straight to Host M-PESA
          </p>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="space-y-1.5">
        <ScrollProgressBar percent={progressPct} heightClass="h-2.5" />
      </div>

      {/* Host-Only Automatic Withdrawal Controls */}
      {isHost && (
        <div className="rounded-2xl bg-white/5 border border-white/15 p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="flex-1 min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-blue-200/80 mb-1.5">
                Host M-PESA Payout Phone
              </label>
              <div className="relative">
                <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-400" />
                <input
                  type="tel"
                  value={payoutPhone}
                  onChange={(e) => {
                    setPayoutPhone(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder="07XX XXX XXX or 01XX XXX XXX"
                  className="w-full rounded-xl border border-white/20 bg-[#0A1430]/80 pl-9 pr-3 py-2.5 text-sm font-bold text-white placeholder:text-white/40 focus:border-emerald-400 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={!canWithdraw}
              onClick={() => {
                setErrorMsg(null);
                const phoneCheck = validateKenyanPhone(payoutPhone, {
                  requireSafaricom: true,
                });
                if (!phoneCheck.valid) {
                  setErrorMsg(
                    phoneCheck.error || 'Please enter a valid Safaricom M-PESA number.'
                  );
                  return;
                }
                setConfirmOpen(true);
              }}
              className={`shrink-0 inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3 text-xs sm:text-sm font-extrabold transition active:scale-95 ${
                canWithdraw
                  ? 'bg-emerald-500 hover:bg-emerald-600 text-white shadow-lg'
                  : 'bg-white/10 text-white/60 cursor-not-allowed border border-white/15'
              }`}
            >
              {withdrawing || pollingPayoutId ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Sending to M-PESA…
                </>
              ) : !allGuestsPaid ? (
                <>
                  <Lock className="h-4 w-4" />
                  Unlocks when all guests have paid ({paidGuestsCount}/{totalGuestsCount} paid)
                </>
              ) : available <= 0 ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  Fully Withdrawn
                </>
              ) : (
                <>
                  <ArrowDownToLine className="h-4 w-4" />
                  Withdraw {formatKES(available)} to M-PESA
                </>
              )}
            </button>
          </div>

          {/* 2-Step Email OTP Confirmation Box */}
          {confirmOpen && (
            <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/15 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <p className="text-xs sm:text-sm font-bold text-emerald-100">
                  Withdraw <span className="font-extrabold text-white">{formatKES(available)}</span>{' '}
                  to <span className="font-mono font-extrabold text-white">{payoutPhone.trim()}</span> via M-PESA
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmOpen(false);
                    setOtpSent(false);
                    setOtpCode('');
                    setOtpNotice(null);
                  }}
                  className="self-start sm:self-auto rounded-xl border border-white/25 px-3 py-1 text-xs font-bold text-white/85 hover:bg-white/10"
                >
                  Cancel
                </button>
              </div>

              {!otpSent ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <p className="text-xs text-emerald-100/85">
                    For your security, we will email a 6-digit verification code to confirm this payout.
                  </p>
                  <button
                    type="button"
                    disabled={otpSending}
                    onClick={() => void handleRequestOtp()}
                    className="shrink-0 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-60 px-4 py-2 text-xs font-extrabold text-white shadow-sm"
                  >
                    {otpSending ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Sending Code…
                      </>
                    ) : (
                      'Send 6-Digit Email Code'
                    )}
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5 pt-1">
                  {otpNotice && (
                    <p className="text-xs font-semibold text-emerald-200">{otpNotice}</p>
                  )}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => {
                        setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                        if (errorMsg) setErrorMsg(null);
                      }}
                      placeholder="Enter 6-digit email code"
                      className="flex-1 rounded-xl border border-emerald-400/40 bg-[#0A1430]/80 px-3.5 py-2 text-sm font-mono font-extrabold tracking-widest text-white placeholder:text-white/45 placeholder:tracking-normal focus:border-emerald-300 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={withdrawing || otpCode.trim().length !== 6}
                      onClick={() => void handleConfirmWithdraw()}
                      className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-55 px-4 py-2 text-xs font-extrabold text-white shadow-sm"
                    >
                      {withdrawing ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Verifying…
                        </>
                      ) : (
                        'Verify & Send to M-PESA'
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={otpSending}
                    onClick={() => void handleRequestOtp()}
                    className="text-[11px] font-bold text-emerald-200 hover:text-white underline disabled:opacity-50"
                  >
                    {otpSending ? 'Resending…' : 'Resend 6-digit code'}
                  </button>
                </div>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2.5 text-xs font-semibold text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-300" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      )}

      {/* Compact Payout History */}
      {payouts.length > 0 && (
        <div className="space-y-2 pt-1">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-blue-200/75">
            Payout History ({payouts.length})
          </p>
          <div className="space-y-1.5">
            {payouts.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/5 border border-white/10 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-extrabold text-white">
                    {formatKES(p.amount)}{' '}
                    <span className="font-mono text-blue-200 font-semibold">
                      → {p.phone_number}
                    </span>
                  </p>
                  <p className="text-[11px] text-blue-200/70 truncate">
                    {p.provider_reference
                      ? `Ref: ${p.provider_reference}`
                      : p.error_message || new Date(p.created_at).toLocaleString()}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                    p.status === 'COMPLETED'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                      : p.status === 'FAILED'
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-400/35'
                      : 'bg-amber-500/20 text-amber-200 border border-amber-400/35'
                  }`}
                >
                  {p.status === 'COMPLETED' ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : p.status === 'FAILED' ? (
                    <AlertCircle className="h-3 w-3" />
                  ) : (
                    <Clock className="h-3 w-3 animate-pulse" />
                  )}
                  {p.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
