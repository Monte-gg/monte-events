import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Globe,
  Smartphone,
} from 'lucide-react';
import { MonteLogo } from './MonteLogo';
import { supabase } from '../lib/supabase';

interface OpenInAppModalProps {
  open: boolean;
  userName: string;
  userEmail?: string;
  onContinueWeb: () => void;
}

const APK_DOWNLOAD_URL =
  'https://github.com/Monte-gg/monte-events/releases/latest/download/MonteEvents.apk';

export const OpenInAppModal: React.FC<OpenInAppModalProps> = ({
  open,
  userName,
  userEmail,
  onContinueWeb,
}) => {
  const [launched, setLaunched] = useState(false);
  const [sessionTokens, setSessionTokens] = useState<{
    accessToken: string;
    refreshToken: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      const s = data?.session;
      if (s?.access_token && s?.refresh_token) {
        setSessionTokens({
          accessToken: s.access_token,
          refreshToken: s.refresh_token,
        });
      }
    });
    return () => {
      active = false;
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isAndroid = /android/i.test(ua);

  const tokenQuery = sessionTokens
    ? `?access_token=${encodeURIComponent(sessionTokens.accessToken)}&refresh_token=${encodeURIComponent(sessionTokens.refreshToken)}`
    : '';

  // Direct Android Intent URL with session tokens so the installed APK signs in automatically
  // and lands directly on the Dashboard instead of the Login page.
  const openAppHref = isAndroid
    ? `intent://open${tokenQuery}#Intent;scheme=monteevents;package=com.monteevents.app;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end`
    : `monteevents://open${tokenQuery}`;

  const handleOpenAppClick = () => {
    setLaunched(true);
  };

  return createPortal(
    <div className="fixed inset-0 z-[105] flex items-center justify-center bg-[#060E24]/85 backdrop-blur-md p-4">
      <div className="w-full max-w-md rounded-3xl border border-[#2B7FFF]/35 bg-white dark:bg-[#0E1B3D] shadow-2xl p-6 sm:p-7 space-y-5 animate-slide-up">
        {/* Header */}
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="relative">
            <MonteLogo size="lg" />
            <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white ring-2 ring-white dark:ring-[#0E1B3D] shadow">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>

          <div className="space-y-1">
            <h2 className="text-xl font-extrabold text-[#0A1E5C] dark:text-white tracking-tight">
              You’re Signed In!
            </h2>
            <p className="text-xs sm:text-sm text-[#0A1E5C]/70 dark:text-white/70">
              Welcome, <span className="font-bold text-[#0A1E5C] dark:text-white">{userName}</span>
              {userEmail ? ` (${userEmail})` : ''}.
            </p>
            <p className="text-xs text-[#0A1E5C]/60 dark:text-white/60">
              If you have the Monte Events app downloaded on your phone, tap below to open it right away.
            </p>
          </div>
        </div>

        {/* Actions */}
        <div className="space-y-2.5">
          <a
            href={openAppHref}
            onClick={handleOpenAppClick}
            className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1A6BFF] hover:bg-[#2B7FFF] py-3.5 px-4 text-sm font-extrabold text-white shadow-monte transition active:scale-95"
          >
            <Smartphone className="h-4 w-4 shrink-0" />
            Done — Take Me to the App
            <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-85" />
          </a>

          <button
            type="button"
            onClick={onContinueWeb}
            className="w-full inline-flex items-center justify-center gap-2 rounded-2xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-[#F0F6FF]/70 dark:bg-[#13224A] hover:bg-[#E4EEFF] dark:hover:bg-[#1A2D5E] py-3 px-4 text-sm font-bold text-[#0A1E5C] dark:text-white transition active:scale-95"
          >
            <Globe className="h-4 w-4 shrink-0 text-[#1A6BFF] dark:text-[#38BDF8]" />
            Continue on Web
          </button>
        </div>

        {launched && (
          <p className="text-center text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
            Opening Monte Events app… If it didn’t open automatically, tap “Continue on Web” or download the APK below.
          </p>
        )}

        <div className="pt-2 border-t border-[#D6E6FF]/70 dark:border-[#2B7FFF]/20 text-center">
          <a
            href={APK_DOWNLOAD_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1A6BFF] dark:text-[#38BDF8] hover:underline"
          >
            <Download className="h-3.5 w-3.5" />
            Haven’t downloaded the app yet? Download Android APK
          </a>
        </div>
      </div>
    </div>,
    document.body
  );
};
