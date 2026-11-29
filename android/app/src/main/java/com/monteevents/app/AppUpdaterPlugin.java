package com.monteevents.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String apkUrl = call.getString("url");
        if (apkUrl == null || apkUrl.trim().isEmpty()) {
            call.reject("APK download URL is required.");
            return;
        }

        Context context = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (!context.getPackageManager().canRequestPackageInstalls()) {
                try {
                    Intent permIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + context.getPackageName())
                    );
                    permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(permIntent);
                } catch (Exception ignored) {
                    // Best-effort settings open
                }
                JSObject result = new JSObject();
                result.put("started", false);
                result.put("needsPermission", true);
                result.put("message", "Enable 'Allow from this source' for Monte Events, then tap Update Now again.");
                call.resolve(result);
                return;
            }
        }

        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                // Follow cross-host redirects (GitHub Releases -> objects.githubusercontent.com)
                String currentUrl = apkUrl.trim();
                int redirects = 0;
                while (redirects < 6) {
                    URL url = new URL(currentUrl);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", "MonteEvents-Android");
                    int code = conn.getResponseCode();
                    if (code == HttpURLConnection.HTTP_MOVED_PERM
                        || code == HttpURLConnection.HTTP_MOVED_TEMP
                        || code == HttpURLConnection.HTTP_SEE_OTHER
                        || code == 307
                        || code == 308) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        if (loc == null || loc.isEmpty()) {
                            throw new Exception("Redirect missing Location header.");
                        }
                        currentUrl = loc;
                        redirects++;
                        continue;
                    }
                    if (code < 200 || code >= 300) {
                        throw new Exception("Download failed (HTTP " + code + ").");
                    }
                    break;
                }

                if (conn == null) {
                    throw new Exception("Could not open download connection.");
                }

                long totalBytes = conn.getContentLengthLong();
                File dir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (dir == null) {
                    dir = context.getCacheDir();
                }
                if (!dir.exists()) {
                    dir.mkdirs();
                }
                File outFile = new File(dir, "MonteEvents-update.apk");
                if (outFile.exists()) {
                    outFile.delete();
                }

                try (
                    InputStream input = new BufferedInputStream(conn.getInputStream());
                    FileOutputStream output = new FileOutputStream(outFile)
                ) {
                    byte[] buffer = new byte[16384];
                    long downloaded = 0;
                    int lastPercent = -1;
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        output.write(buffer, 0, count);
                        downloaded += count;
                        int pct = totalBytes > 0
                            ? (int) Math.min(99, (downloaded * 100L) / totalBytes)
                            : 50;
                        if (pct != lastPercent) {
                            lastPercent = pct;
                            JSObject prog = new JSObject();
                            prog.put("progress", pct);
                            prog.put("downloadedMb", Math.round((downloaded / 1048576.0) * 10.0) / 10.0);
                            prog.put("totalMb", totalBytes > 0 ? Math.round((totalBytes / 1048576.0) * 10.0) / 10.0 : 0);
                            notifyListeners("downloadProgress", prog);
                        }
                    }
                    output.flush();
                }

                JSObject doneProg = new JSObject();
                doneProg.put("progress", 100);
                notifyListeners("downloadProgress", doneProg);

                Uri apkUri = FileProvider.getUriForFile(
                    context,
                    context.getPackageName() + ".fileprovider",
                    outFile
                );

                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                context.startActivity(installIntent);

                JSObject res = new JSObject();
                res.put("started", true);
                res.put("installedPrompted", true);
                call.resolve(res);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "APK download failed.");
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }
}
