export const APP_VERSION = '2.3.0';
export const ANDROID_APK_URL =
  'https://github.com/Monte-gg/monte-events/releases/latest/download/MonteEvents.apk';

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  downloadUrl: string;
  releaseNotes: string;
  fileSizeLabel?: string;
  checkedAt?: string;
  error?: string;
}

function parseSemver(v: string): [number, number, number] {
  const clean = String(v || '0.0.0').replace(/^v/i, '').trim();
  const parts = clean.split('.').map((p) => Number.parseInt(p, 10) || 0);
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

export function isNewerVersion(latest: string, current: string): boolean {
  const [lMaj, lMin, lPat] = parseSemver(latest);
  const [cMaj, cMin, cPat] = parseSemver(current);
  if (lMaj !== cMaj) return lMaj > cMaj;
  if (lMin !== cMin) return lMin > cMin;
  return lPat > cPat;
}

export async function checkForAppUpdate(): Promise<AppUpdateInfo> {
  const nowLabel = new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  const fallback: AppUpdateInfo = {
    currentVersion: APP_VERSION,
    latestVersion: APP_VERSION,
    hasUpdate: false,
    releaseUrl: 'https://github.com/Monte-gg/monte-events/releases/latest',
    downloadUrl: ANDROID_APK_URL,
    releaseNotes: '',
    checkedAt: nowLabel,
  };

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    const res = await fetch(
      `https://api.github.com/repos/Monte-gg/monte-events/releases/latest?t=${Date.now()}`,
      {
        signal: controller.signal,
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json' },
      }
    );
    window.clearTimeout(timer);
    if (!res.ok) {
      return {
        ...fallback,
        error: `Could not reach update server (HTTP ${res.status}).`,
      };
    }

    const data = (await res.json()) as {
      tag_name?: string;
      html_url?: string;
      body?: string;
      assets?: { name?: string; browser_download_url?: string; size?: number }[];
    };

    const latestTag = (data.tag_name || APP_VERSION).replace(/^v/i, '');
    const apkAsset = (data.assets || []).find((a) =>
      String(a.name || '').toLowerCase().endsWith('.apk')
    );
    const fileSizeLabel =
      apkAsset?.size && apkAsset.size > 0
        ? `${(apkAsset.size / (1024 * 1024)).toFixed(1)} MB`
        : undefined;

    return {
      currentVersion: APP_VERSION,
      latestVersion: latestTag,
      hasUpdate: isNewerVersion(latestTag, APP_VERSION),
      releaseUrl: data.html_url || fallback.releaseUrl,
      downloadUrl: apkAsset?.browser_download_url || ANDROID_APK_URL,
      releaseNotes: (data.body || '').slice(0, 320),
      fileSizeLabel,
      checkedAt: nowLabel,
    };
  } catch {
    return {
      ...fallback,
      error: 'Unable to check for updates right now. Check your internet connection.',
    };
  }
}
