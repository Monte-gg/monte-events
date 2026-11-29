import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { APP_VERSION, AppUpdateInfo } from '../lib/appVersion';
import { isNativeApp } from '../lib/nativeApp';
import { AppUpdater } from '../lib/nativeUpdater';

interface AppUpdateCardProps {
  updateInfo: AppUpdateInfo | null;
  onCheckUpdate: () => Promise<void>;
  showWhenUpToDate?: boolean;
}

export const AppUpdateCard: React.FC<AppUpdateCardProps> = ({
  updateInfo,
  onCheckUpdate,
  showWhenUpToDate = false,
}) => {
  const [checking, setChecking] = useState(false);
  const [checkedFeedback, setCheckedFeedback] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressDetail, setProgressDetail] = useState('');
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [dismissedVersion, setDismissedVersion] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      return window.localStorage.getItem('monte-dismissed-update-version') || '';
    } catch {
      return '';
    }
  });

  const rawHasUpdate = Boolean(updateInfo?.hasUpdate);
  const isDismissedForVersion = Boolean(
    updateInfo?.latestVersion && dismissedVersion === updateInfo.latestVersion
  );
  const hasUpdate = rawHasUpdate && !isDismissedForVersion;

  if (!hasUpdate && !showWhenUpToDate) {
    return null;
  }

  const handleDismissCurrentVersion = (reloadWebIfNeeded = false) => {
    const latest = updateInfo?.latestVersion || '';
    if (latest && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('monte-dismissed-update-version', latest);
      } catch {
        // ignore storage errors
      }
      setDismissedVersion(latest);
    }
    setModalOpen(false);
    // On Web (including Google Sign-In sessions), force a clean cache-busted reload once
    // so the browser drops any stale JS bundle instead of re-prompting for updates.
    if (reloadWebIfNeeded && !isNativeApp() && latest && typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.get('v') !== latest) {
        url.searchParams.set('v', latest);
        window.location.replace(url.toString());
      }
    }
  };

  const handleCheck = async () => {
    setChecking(true);
    setCheckedFeedback(null);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem('monte-dismissed-update-version');
      } catch {
        // ignore storage errors
      }
    }
    setDismissedVersion('');
    await onCheckUpdate();
    setChecking(false);
    setCheckedFeedback(
      `Checked at ${new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })}`
    );
  };

  const handleInAppUpdate = async () => {
    if (!updateInfo || updating) return;
    setUpdating(true);
    setUpdateError(null);
    setProgress(5);
    setProgressDetail('Connecting to update server…');

    if (isNativeApp()) {
      let listenerHandle: { remove: () => Promise<void> } | null = null;
      try {
        listenerHandle = await AppUpdater.addListener('downloadProgress', (data) => {
          setProgress(data.progress || 0);
          if (data.totalMb && data.totalMb > 0) {
            setProgressDetail(`${data.downloadedMb || 0} MB / ${data.totalMb} MB`);
          } else {
            setProgressDetail(`Downloading update (${data.progress || 0}%)…`);
          }
        });

        const res = await AppUpdater.downloadAndInstall({
          url: updateInfo.downloadUrl,
        });

        if (res.needsPermission) {
          setUpdateError(
            res.message ||
              "Enable 'Allow from this source' for Monte Events in Android Settings, then tap Update Now again."
          );
          setProgress(0);
          setProgressDetail('');
          setUpdating(false);
          return;
        }

        setProgress(100);
        setProgressDetail('Installer opened — tap Update to finish!');
        window.setTimeout(() => {
          setUpdating(false);
        }, 1800);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'In-app download failed. Use Download via Web Browser instead.';
        setUpdateError(msg);
        setUpdating(false);
      } finally {
        if (listenerHandle) {
          void listenerHandle.remove().catch(() => {});
        }
      }
      return;
    }

    // On Web: smooth refresh with cache-bust
    setProgress(60);
    setProgressDetail('Refreshing latest web app…');
    window.setTimeout(() => {
      setProgress(100);
      const url = new URL(window.location.href);
      url.searchParams.set('v', updateInfo.latestVersion);
      window.location.replace(url.toString());
    }, 600);
  };

  const handleCopyDownloadUrl = () => {
    if (!updateInfo) return;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(updateInfo.downloadUrl).catch(() => {});
    }
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2000);
  };

  const renderUpdateModal = () => {
    if (!modalOpen || !updateInfo || typeof document === 'undefined') return null;
    return createPortal(
      <div
        className="fixed inset-0 z-[130] flex items-center justify-center bg-[#060E24]/95 backdrop-blur-md p-4"
        onClick={() => !updating && setModalOpen(false)}
      >
        <div
          className="w-full max-w-md rounded-3xl border border-[#2B7FFF]/35 bg-[#0A1430] text-white p-6 sm:p-7 shadow-2xl space-y-5 text-center animate-slide-up"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Glowing Monte Events App Icon */}
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-[#1A6BFF] to-[#0B2E8F] shadow-[0_0_32px_rgba(26,107,255,0.55)] p-2">
            <img
              src="./favicon.svg"
              alt="Monte Events"
              className="h-full w-full object-contain"
            />
          </div>

          <div>
            <h2 className="text-2xl font-black tracking-tight">Update Available</h2>
            <p className="mt-1 text-sm font-extrabold text-[#38BDF8]">
              Monte Events v{updateInfo.latestVersion}
            </p>
          </div>

          {/* Release Notes Box */}
          <div className="rounded-2xl border border-[#2B7FFF]/25 bg-[#13224A]/80 p-4 text-left">
            <p className="text-xs leading-relaxed text-white/85 whitespace-pre-line line-clamp-5">
              {updateInfo.releaseNotes ||
                `Monte Events v${updateInfo.latestVersion} brings faster navigation, improved chat & notifications, and the latest ProwlPay upgrades.`}
            </p>
          </div>

          {/* Error / Permission Banner */}
          {updateError && (
            <div className="rounded-2xl border border-red-400/40 bg-red-500/15 px-4 py-3 text-left text-xs font-semibold text-red-200 flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
              <span>{updateError}</span>
            </div>
          )}

          {/* Live Real In-App Download Progress Bar */}
          {updating && (
            <div className="space-y-2 text-left">
              <div className="flex items-center justify-between text-xs font-bold text-[#38BDF8]">
                <span className="inline-flex items-center gap-1.5 truncate">
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  <span className="truncate">
                    {progressDetail || (progress < 100 ? 'Downloading update…' : 'Opening installer…')}
                  </span>
                </span>
                <span className="shrink-0">{progress}%</span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-[#13224A] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#1A6BFF] to-[#38BDF8] transition-all duration-200"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {/* Primary Native In-App Download & Install Button */}
          <button
            type="button"
            disabled={updating}
            onClick={() => void handleInAppUpdate()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1A6BFF] hover:bg-[#2B7FFF] disabled:opacity-70 py-3.5 px-5 text-sm font-black text-white shadow-monte transition active:scale-95"
          >
            {updating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Downloading ({progress}%)…
              </>
            ) : (
              <>
                <Download className="h-4 w-4" />
                DOWNLOAD &amp; INSTALL UPDATE
                {updateInfo.fileSizeLabel ? ` (${updateInfo.fileSizeLabel})` : ''}
              </>
            )}
          </button>

          {/* Secondary Links */}
          <div className="space-y-2.5 pt-1">
            <a
              href={updateInfo.downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 text-xs font-bold text-[#38BDF8] hover:underline"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Download via Web Browser instead
            </a>

            <div>
              <button
                type="button"
                onClick={handleCopyDownloadUrl}
                className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-white/65 hover:text-white transition"
              >
                {copiedLink ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Copied link!
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy link to clipboard
                  </>
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={() => handleDismissCurrentVersion(true)}
              className="w-full inline-flex items-center justify-center gap-2 rounded-2xl border border-[#2B7FFF]/45 bg-transparent hover:bg-[#13224A] py-3 text-xs font-extrabold text-[#38BDF8] transition"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Already Updated? Tap to Enter Monte
            </button>

            <button
              type="button"
              onClick={() => handleDismissCurrentVersion(false)}
              className="text-xs font-semibold text-white/55 hover:text-white transition"
            >
              Skip &amp; Continue
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  };

  if (hasUpdate && updateInfo) {
    return (
      <>
        <div className="relative overflow-hidden rounded-3xl border border-[#2563EB]/50 bg-gradient-to-r from-[#0B2E8F] via-[#1A6BFF] to-[#2563EB] p-4 sm:p-5 text-white shadow-monte">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
            <div className="flex items-start gap-3 min-w-0">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 backdrop-blur-sm">
                <Sparkles className="h-5 w-5 text-white" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm sm:text-base font-extrabold">
                    Monte Events v{updateInfo.latestVersion} Ready!
                  </h3>
                  <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[10px] font-extrabold">
                    v{updateInfo.currentVersion} → v{updateInfo.latestVersion}
                  </span>
                </div>
                <p className="text-xs text-white/90 mt-0.5">
                  Tap Update to download &amp; install in-place without uninstalling.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setUpdateError(null);
                setModalOpen(true);
              }}
              className="w-full sm:w-auto shrink-0 inline-flex items-center justify-center gap-2 rounded-2xl bg-white text-[#0B2E8F] hover:bg-[#F0F6FF] px-4 py-2.5 text-xs sm:text-sm font-extrabold shadow-md transition active:scale-95"
            >
              <Download className="h-4 w-4" />
              Update App
            </button>
          </div>
        </div>
        {renderUpdateModal()}
      </>
    );
  }

  // Up-to-date status card (shown in Profile -> Settings)
  return (
    <>
      <div className="rounded-3xl border border-[#D6E6FF] dark:border-[#2B7FFF]/25 bg-white dark:bg-[#13224A] p-4 sm:p-5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-[#0A1E5C] dark:text-white">
              App Version v{APP_VERSION}
            </h3>
            <p className="text-xs text-[#0A1E5C]/65 dark:text-white/65">
              {updateInfo?.error
                ? updateInfo.error
                : checkedFeedback
                ? `You’re on the latest build (${checkedFeedback}) ✓`
                : 'You’re running the latest Monte Events build.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleCheck}
          disabled={checking}
          className="shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/35 bg-[#F0F6FF] dark:bg-[#0B1A3A] hover:border-[#1A6BFF] px-3.5 py-2 text-xs font-extrabold text-[#0A1E5C] dark:text-white transition active:scale-95"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-[#1A6BFF] ${checking ? 'animate-spin' : ''}`} />
          {checking ? 'Checking…' : 'Check for Updates'}
        </button>
      </div>
      {renderUpdateModal()}
    </>
  );
};
