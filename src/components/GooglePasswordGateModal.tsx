import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { requestPasswordResetOnApi } from '../lib/api';
import { validateStrongPassword } from '../lib/validation';
import { PasswordStrengthChecklist } from './PasswordStrengthChecklist';

interface GooglePasswordGateModalProps {
  mode: 'setup' | 'verify';
  email: string;
  name: string;
  avatarUrl?: string;
  onUnlocked: () => void;
  onSignOut: () => void;
  onShowToast?: (msg: string, type?: 'success' | 'info') => void;
}

export const GooglePasswordGateModal: React.FC<GooglePasswordGateModalProps> = ({
  mode,
  email,
  name,
  avatarUrl,
  onUnlocked,
  onSignOut,
  onShowToast,
}) => {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resetSending, setResetSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (typeof document === 'undefined') return null;

  const initials = (name || email || 'ME')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (mode === 'setup') {
      const pwCheck = validateStrongPassword(password);
      if (!pwCheck.valid) {
        setError(pwCheck.error || 'Password does not meet all 5 strength requirements.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match. Please re-enter.');
        return;
      }
    } else if (!password.trim()) {
      setError('Please enter your password.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'setup') {
        const { error: updErr } = await supabase.auth.updateUser({
          password,
          data: { google_password_set: true },
        });
        if (updErr) {
          setError(updErr.message || 'Could not save password. Please try again.');
          return;
        }
        onShowToast?.('Login password saved! Welcome to Monte Events.', 'success');
        onUnlocked();
      } else {
        const { error: signErr } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (signErr) {
          setError('Incorrect password. Please try again or tap Forgot Password.');
          return;
        }
        onShowToast?.('Password verified! Welcome back.', 'success');
        onUnlocked();
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Something went wrong. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email || resetSending) return;
    setResetSending(true);
    setError(null);
    const res = await requestPasswordResetOnApi(email);
    setResetSending(false);
    if (!res.ok) {
      setError(res.error || 'Could not send reset email right now.');
      return;
    }
    setNotice(`Password reset link sent to ${email} via Brevo! Check your inbox.`);
  };

  return createPortal(
    <div className="fixed inset-0 z-[140] flex items-center justify-center bg-[#060E24]/95 backdrop-blur-md p-4">
      <div className="w-full max-w-md rounded-3xl border border-[#2B7FFF]/35 bg-white dark:bg-[#0A1430] p-6 sm:p-7 shadow-2xl space-y-5 animate-slide-up">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0B2E8F] to-[#1A6BFF] text-white shadow-monte">
            <ShieldCheck className="h-7 w-7" />
          </div>
          <h2 className="text-xl font-black text-[#0A1E5C] dark:text-white">
            {mode === 'setup' ? 'Set Your Login Password' : 'Enter Your Password'}
          </h2>
          <p className="text-xs text-[#0A1E5C]/70 dark:text-white/70 leading-relaxed">
            {mode === 'setup'
              ? 'Create a password for your Google account so you can securely log in anytime on Web & Android.'
              : 'Confirm the password you set for this account to finish signing in.'}
          </p>
        </div>

        {/* Account Pill */}
        <div className="flex items-center gap-3 rounded-2xl border border-[#D6E6FF] dark:border-[#2B7FFF]/25 bg-[#F0F6FF]/80 dark:bg-[#13224A] p-3">
          <div className="h-10 w-10 shrink-0 rounded-full overflow-hidden bg-[#1A6BFF] text-white flex items-center justify-center text-xs font-extrabold">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={name}
                className="h-full w-full object-cover"
              />
            ) : (
              <span>{initials}</span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-extrabold text-[#0A1E5C] dark:text-white">
              {name || 'Monte Member'}
            </p>
            <p className="truncate text-xs font-semibold text-[#1A6BFF] dark:text-[#38BDF8]">
              {email}
            </p>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-400/40 bg-red-500/10 px-3.5 py-2.5 text-xs font-semibold text-red-600 dark:text-red-300 flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#0A1E5C]/70 dark:text-white/70 mb-1">
              {mode === 'setup' ? 'Create Password' : 'Password'}
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#1A6BFF]" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  mode === 'setup'
                    ? 'At least 6 characters'
                    : 'Enter your login password'
                }
                className="w-full rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-[#F0F6FF]/60 dark:bg-[#13224A] pl-10 pr-10 py-3 text-sm text-[#0A1E5C] dark:text-white focus:border-[#1A6BFF] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#0A1E5C]/50 dark:text-white/50 hover:text-[#1A6BFF]"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {mode === 'setup' && (
            <>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#0A1E5C]/70 dark:text-white/70 mb-1">
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#1A6BFF]" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your password"
                    className="w-full rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-[#F0F6FF]/60 dark:bg-[#13224A] pl-10 pr-4 py-3 text-sm text-[#0A1E5C] dark:text-white focus:border-[#1A6BFF] focus:outline-none"
                  />
                </div>
              </div>
              <PasswordStrengthChecklist
                password={password}
                confirmPassword={confirmPassword}
                showConfirmCheck
              />
            </>
          )}

          <button
            type="submit"
            disabled={
              loading ||
              (mode === 'setup' &&
                (!validateStrongPassword(password).valid || password !== confirmPassword))
            }
            className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1A6BFF] hover:bg-[#2B7FFF] disabled:opacity-60 py-3.5 text-sm font-extrabold text-white shadow-monte transition active:scale-95"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {mode === 'setup' ? 'Saving Password…' : 'Verifying…'}
              </>
            ) : mode === 'setup' ? (
              'Save Password & Continue'
            ) : (
              'Verify & Sign In'
            )}
          </button>
        </form>

        <div className="flex items-center justify-between gap-2 pt-1 text-xs">
          {mode === 'verify' ? (
            <button
              type="button"
              disabled={resetSending}
              onClick={() => void handleForgotPassword()}
              className="font-bold text-[#1A6BFF] dark:text-[#38BDF8] hover:underline disabled:opacity-60"
            >
              {resetSending ? 'Sending reset link…' : 'Forgot Password?'}
            </button>
          ) : (
            <span className="text-[#0A1E5C]/50 dark:text-white/50">
              Used for future logins
            </span>
          )}

          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1 font-bold text-[#0A1E5C]/65 dark:text-white/65 hover:text-red-500 transition"
          >
            <LogOut className="h-3.5 w-3.5" />
            Switch Account
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
