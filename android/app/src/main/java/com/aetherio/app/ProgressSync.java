package com.aetherio.app;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The player saves the watch progress itself (1.0.11+). Before, only the page
 * behind it did, and a TV short on memory can drop that page mid-movie: the
 * player kept going but nothing was saved. The page sends what it needs in the
 * play request ("progressSave": url, token, profile, body, minDurationSec).
 * A save that fails (no network) waits in the preferences for the next one.
 */
final class ProgressSync {
    private static final long EVERY_MS = 30_000;
    private static final String PREFS = "progress_sync";
    private static final String PENDING = "pending";
    private static final ExecutorService io = Executors.newSingleThreadExecutor();

    private static volatile ProgressSync current;

    private final Context app;
    private final String url;
    private final String token;
    private final String profile;
    private final JSONObject body;
    private final double minDurationSec;
    private long lastSavedMs = -1;
    private boolean forceNext;

    private ProgressSync(Context context, JSONObject cfg) {
        app = context.getApplicationContext();
        url = cfg.optString("url");
        token = cfg.optString("token");
        profile = cfg.optString("profileId");
        JSONObject b = cfg.optJSONObject("body");
        body = b == null ? new JSONObject() : b;
        minDurationSec = cfg.optDouble("minDurationSec", 0);
    }

    /** For this play request; none if the page didn't send the details. */
    static Object start(Context context, JSONObject request) {
        JSONObject cfg = request.optJSONObject("progressSave");
        boolean ok = cfg != null && isWeb(cfg.optString("url")) && !cfg.optString("token").isEmpty();
        ProgressSync s = ok ? new ProgressSync(context, cfg) : null;
        current = s;
        flushPending(context);
        return s;
    }

    /** Only if it's still this player's (a new one may have started already). */
    static void stop(Object owner) {
        if (owner != null && current == owner) current = null;
    }

    /** The next report is saved even if the position barely moved (pause). */
    static void forceNext() {
        ProgressSync s = current;
        if (s != null) s.forceNext = true;
    }

    /** Every player event goes through here (PlayerEvents.send). */
    static void onEvent(String type, long positionMs, long durationMs) {
        ProgressSync s = current;
        if (s == null || "subsync".equals(type)) return;
        s.maybeSave(!"progress".equals(type), positionMs, durationMs);
    }

    private synchronized void maybeSave(boolean force, long positionMs, long durationMs) {
        force = force || forceNext;
        forceNext = false;
        // Unknown length: nothing to measure against (the page skips it too).
        if (durationMs <= 0 || durationMs / 1000.0 < minDurationSec || positionMs < 5_000) return;
        if (!force && lastSavedMs >= 0 && Math.abs(positionMs - lastSavedMs) < EVERY_MS) return;
        if (force && positionMs == lastSavedMs) return;
        lastSavedMs = positionMs;
        try {
            JSONObject b = new JSONObject(body.toString());
            b.put("position", positionMs / 1000.0);
            b.put("duration", durationMs / 1000.0);
            JSONObject job = new JSONObject();
            job.put("url", url);
            job.put("token", token);
            job.put("profileId", profile);
            job.put("body", b);
            String text = job.toString();
            io.execute(() -> {
                if (put(job)) flushPending(app);
                else app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(PENDING, text).apply();
            });
        } catch (Exception ignored) {
        }
    }

    /** Sends the save that failed before, if any (on a new play and when the app comes back). */
    static void flushPending(Context context) {
        Context app = context.getApplicationContext();
        io.execute(() -> {
            SharedPreferences prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String text = prefs.getString(PENDING, null);
            if (text == null) return;
            try {
                JSONObject job = new JSONObject(text);
                if (put(job)) prefs.edit().remove(PENDING).apply();
            } catch (Exception e) {
                prefs.edit().remove(PENDING).apply();
            }
        });
    }

    /** true = done (or refused for good: no point keeping it). */
    private static boolean put(JSONObject job) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(job.getString("url")).openConnection();
            c.setRequestMethod("PUT");
            c.setConnectTimeout(10_000);
            c.setReadTimeout(15_000);
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("Authorization", "Bearer " + job.getString("token"));
            String profile = job.optString("profileId");
            if (!profile.isEmpty()) c.setRequestProperty("X-Profile-Id", profile);
            byte[] data = job.getJSONObject("body").toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = c.getOutputStream()) {
                out.write(data);
            }
            int code = c.getResponseCode();
            // 5xx / 429: try again later. 4xx (expired session…): drop it.
            return code < 500 && code != 429;
        } catch (Exception e) {
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static boolean isWeb(String u) {
        return u.startsWith("https://") || u.startsWith("http://");
    }
}
