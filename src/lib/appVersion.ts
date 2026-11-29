export const APP_VERSION = '2.6.1';
export const ANDROID_APK_URL =
  'https://github.com/Monte-gg/monte-events/releases/latest/download/MonteEvents.apk';
const VERSION_MANIFEST_URL =
  'https://monte-gg.github.io/monte-events/version.json';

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

  // 1. Primary: Rate-limit-free static version.json on GitHub Pages CDN (never returns HTTP 403)
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7000);
    const res = await fetch(`${VERSION_MANIFEST_URL}?t=${Date.now()}`, {
      signal: controller.signal,
      cache: 'no-store',
    });
    window.clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        version?: string;
        downloadUrl?: string;
        releaseUrl?: string;
        releaseNotes?: string;
        fileSizeLabel?: string;
      };
      const latestTag = String(data.version || APP_VERSION).replace(/^v/i, '').trim();
      return {
        currentVersion: APP_VERSION,
        latestVersion: latestTag,
        hasUpdate: isNewerVersion(latestTag, APP_VERSION),
        releaseUrl: data.releaseUrl || fallback.releaseUrl,
        downloadUrl: data.downloadUrl || ANDROID_APK_URL,
        releaseNotes: String(data.releaseNotes || '').slice(0, 320),
        fileSizeLabel: data.fileSizeLabel,
        checkedAt: nowLabel,
      };
    }
  } catch {
    // Fall through to GitHub Releases API backup
  }

  // 2. Fallback: GitHub Releases API
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7000);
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
