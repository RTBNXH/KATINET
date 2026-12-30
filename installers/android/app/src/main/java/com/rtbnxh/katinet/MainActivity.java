package com.rtbnxh.katinet;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * KATINET for Android (testnet) — WebView shell + embedded loopback server.
 *
 * Same model as the Windows EXE and Raspberry Pi builds: the packaged web
 * app is served on http://127.0.0.1:<port>/ (loopback only) and
 * /gw/gateway1|2|3/* is proxied byte-for-byte — method, body and all — to
 * the three fixed KAT gateway hosts (gateways don't CORS a WebView/local
 * origin). The in-page 3-gateway cross-check + pinned witness verification
 * run unchanged on the responses. A real local server (instead of WebView
 * request interception) is what lets wallet POSTs — faucet claim,
 * broadcast, send — carry their bodies.
 *
 * DOM storage is ON because the built-in wallet vault (AES-GCM ciphertext)
 * lives in localStorage. File access is OFF. No JS bridge is exposed.
 * Cleartext is allowed only to 127.0.0.1 via network_security_config.
 */
public class MainActivity extends Activity {

    private static final Map<String, String> GATEWAYS = new HashMap<>();
    static {
        GATEWAYS.put("gateway1", "https://gateway.8ie8ieengine.xyz");
        GATEWAYS.put("gateway2", "https://gateway2.8ie8ieengine.xyz");
        GATEWAYS.put("gateway3", "https://gateway3.8ie8ieengine.xyz");
    }

    private WebView webView;
    private ServerSocket server;
    private final ExecutorService pool = Executors.newCachedThreadPool();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);          // wallet vault ciphertext
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setUserAgentString(s.getUserAgentString() + " KATINET/0.2.0 (Android)");
        setContentView(webView);
        new Thread(new Runnable() { public void run() {
            try {
                server = new ServerSocket(19888, 16, InetAddress.getByName("127.0.0.1"));
            } catch (IOException e) {
                try {
                    server = new ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"));
                } catch (IOException e2) {
                    return;
                }
            }
            final int port = server.getLocalPort();
            runOnUiThread(new Runnable() { public void run() { webView.loadUrl("http://127.0.0.1:" + port + "/"); } });
            while (!server.isClosed()) {
                try {
                    Socket client = server.accept();
                    final Socket c = client; pool.execute(new Runnable() { public void run() { handle(c); } });
                } catch (IOException e) {
                    break;
                }
            }
        } }).start();
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        try { if (server != null) server.close(); } catch (IOException ignored) {}
        pool.shutdownNow();
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    private void handle(Socket client) {
        try {
            BufferedReader in = new BufferedReader(
                    new InputStreamReader(client.getInputStream(), StandardCharsets.UTF_8));
            String requestLine = in.readLine();
            if (requestLine == null) { client.close(); return; }
            String[] parts = requestLine.split(" ");
            String method = parts[0];
            String path = parts.length > 1 ? parts[1] : "/";
            int contentLength = 0;
            String contentType = null;
            String localHeader = null;
            String hostHeader = null;
            String originHeader = null;
            String line;
            while ((line = in.readLine()) != null && !line.isEmpty()) {
                int colon = line.indexOf(':');
                if (colon < 0) continue;
                String name = line.substring(0, colon).trim();
                String value = line.substring(colon + 1).trim();
                if (name.equalsIgnoreCase("Content-Length")) {
                    contentLength = Integer.parseInt(value);
                } else if (name.equalsIgnoreCase("Content-Type")) {
                    contentType = value;
                } else if (name.equalsIgnoreCase("X-KATINET-Local")) {
                    localHeader = value;
                } else if (name.equalsIgnoreCase("Host")) {
                    hostHeader = value;
                } else if (name.equalsIgnoreCase("Origin")) {
                    originHeader = value;
                }
            }
            byte[] body = new byte[0];
            if (contentLength > 0) {
                char[] chars = new char[contentLength];
                int read = 0;
                while (read < contentLength) {
                    int n = in.read(chars, read, contentLength - read);
                    if (n < 0) break;
                    read += n;
                }
                body = new String(chars, 0, read).getBytes(StandardCharsets.UTF_8);
            }
            OutputStream out = client.getOutputStream();
            String cleanPath = path.split("\\?", 2)[0];
            if (cleanPath.startsWith("/local/node/")) {
                handleNode(out, method, cleanPath, body, localHeader, hostHeader, originHeader);
            } else if (cleanPath.equals("/") || cleanPath.equals("/index.html")) {
                respond(out, 200, "text/html; charset=utf-8", asset("index.html"));
            } else if (cleanPath.equals("/wallet.js")) {
                respond(out, 200, "text/javascript; charset=utf-8", asset("wallet.js"));
            } else if (cleanPath.equals("/extensions.js")) {
                respond(out, 200, "text/javascript; charset=utf-8", asset("extensions.js"));
            } else {
                String[] seg = cleanPath.split("/", 4); // ['', 'gw', 'gatewayN', 'rest']
                if (seg.length == 4 && seg[1].equals("gw") && GATEWAYS.containsKey(seg[2])) {
                    String rest = "/" + seg[3];
                    int q = path.indexOf('?');
                    if (q >= 0) rest += path.substring(q);
                    proxy(out, seg[2], rest, method, body, contentType);
                } else {
                    respond(out, 404, "text/plain",
                            "not found".getBytes(StandardCharsets.UTF_8));
                }
            }
            out.flush();
            client.close();
        } catch (Exception ignored) {
            try { client.close(); } catch (IOException ignored2) {}
        }
    }

    private byte[] asset(String name) throws IOException {
        try (InputStream in = getAssets().open("app/" + name);
             ByteArrayOutputStream buf = new ByteArrayOutputStream()) {
            byte[] chunk = new byte[8192];
            int n;
            while ((n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
            return buf.toByteArray();
        }
    }

    private void respond(OutputStream out, int status, String ctype, byte[] body)
            throws IOException {
        String head = "HTTP/1.1 " + status + " " + (status == 200 ? "OK" : "Error")
                + "\r\nContent-Type: " + ctype
                + "\r\nContent-Length: " + body.length
                + "\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.UTF_8));
        out.write(body);
    }


    // ---- KAT App Node add-on (Ivan spec 2026-12-29), Android parity ----
    // OFF by default, strict opt-in, never auto-start. Config persists in
    // kati-node-config.json in the app launch (files) directory. There is
    // no Android katd build yet, so enabling honestly reports unavailable
    // instead of faking a node; storage target/path/limit still persist
    // for when an Android katd ships. Trusted katd only, never downloaded.
    private java.io.File nodeConfigFile() {
        return new java.io.File(getFilesDir(), "kati-node-config.json");
    }
    private String readNodeConfig() {
        try {
            java.io.File f = nodeConfigFile();
            if (!f.exists()) return "{}";
            byte[] buf = new byte[(int) f.length()];
            try (java.io.FileInputStream in = new java.io.FileInputStream(f)) {
                int n = in.read(buf);
                return new String(buf, 0, Math.max(n, 0), StandardCharsets.UTF_8);
            }
        } catch (Exception e) { return "{}"; }
    }
    private static String jsonStr(String js, String key) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile(
            "\"" + key + "\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"").matcher(js);
        return m.find() ? m.group(1).replace("\\\\", "\\").replace("\\\"", "\"") : "";
    }
    private static boolean jsonBool(String js, String key) {
        return java.util.regex.Pattern.compile(
            "\"" + key + "\"\\s*:\\s*true").matcher(js).find();
    }
    private static int jsonInt(String js, String key) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile(
            "\"" + key + "\"\\s*:\\s*(-?\\d+)").matcher(js);
        return m.find() ? Integer.parseInt(m.group(1)) : 0;
    }
    private static String jsonEsc(String v) {
        return v.replace("\\", "\\\\").replace("\"", "\\\"");
    }
    private long dirSize(java.io.File f) {
        if (f == null || !f.exists()) return 0;
        if (f.isFile()) return f.length();
        long total = 0;
        java.io.File[] kids = f.listFiles();
        if (kids != null) for (java.io.File k : kids) total += dirSize(k);
        return total;
    }
    private String nodeStatusJson(String cfg, String messageOverride) {
        boolean enabled = jsonBool(cfg, "enabled");
        String target = jsonStr(cfg, "storageTarget");
        if (!target.equals("usb") && !target.equals("external")) target = "desktop";
        String custom = jsonStr(cfg, "storagePath");
        int limit = Math.max(0, jsonInt(cfg, "diskLimitGB"));
        java.io.File storage;
        if (!custom.isEmpty()) storage = new java.io.File(custom);
        else if (target.equals("desktop")) storage = new java.io.File(getFilesDir(), "katinet-node");
        else {
            java.io.File ext = getExternalFilesDir(null);
            storage = new java.io.File(ext != null ? ext : getFilesDir(),
                    target.equals("usb") ? "KATINET-Portable" : "KATINET-Node");
        }
        StringBuilder drives = new StringBuilder();
        java.io.File[] extDirs = getExternalFilesDirs(null);
        if (extDirs != null) {
            for (int i = 0; i < extDirs.length; i++) {
                if (extDirs[i] == null) continue;
                if (drives.length() > 0) drives.append(",");
                drives.append("{\"path\":\"").append(jsonEsc(extDirs[i].getAbsolutePath()))
                      .append("\",\"label\":\"").append(i == 0 ? "Internal storage" : "SD / USB storage")
                      .append("\",\"kind\":\"").append(i == 0 ? "external" : "usb")
                      .append("\",\"freeBytes\":").append(extDirs[i].getFreeSpace())
                      .append(",\"suggestedPath\":\"")
                      .append(jsonEsc(new java.io.File(extDirs[i], "KATINET-Portable").getAbsolutePath()))
                      .append("\"}");
            }
        }
        String state = enabled ? "error" : "disabled";
        String message = messageOverride != null ? messageOverride
            : enabled ? "No Android katd build yet - the local node cannot start on Android. "
                      + "Settings are saved; use the Windows EXE or Raspberry Pi build for a local node. "
                      + "Nothing was downloaded and no node is running."
                      : "Disabled (Default) - node is off. Toggle on in Settings to start it.";
        return "{\"ok\":true,\"platform\":\"android\",\"available\":false,"
            + "\"enabled\":" + enabled + ",\"status\":\"" + state + "\","
            + "\"message\":\"" + jsonEsc(message) + "\","
            + "\"storageTarget\":\"" + target + "\","
            + "\"storagePath\":\"" + jsonEsc(storage.getAbsolutePath()) + "\","
            + "\"customStoragePath\":\"" + jsonEsc(custom) + "\","
            + "\"diskLimitGB\":" + limit + ","
            + "\"diskUsedBytes\":" + dirSize(storage) + ","
            + "\"diskFreeBytes\":" + storage.getFreeSpace() + ","
            + "\"drives\":[" + drives + "],"
            + "\"katdFound\":false,\"katdPath\":null,"
            + "\"configPath\":\"" + jsonEsc(nodeConfigFile().getAbsolutePath()) + "\","
            + "\"portable\":" + (!target.equals("desktop")) + ","
            + "\"height\":null,\"peers\":null}";
    }
    private void handleNode(OutputStream out, String method, String path, byte[] body,
                            String localHeader, String host, String origin) throws IOException {
        boolean eject = path.equals("/local/node/eject");
        boolean hostOk = host != null && (host.startsWith("127.0.0.1") || host.startsWith("localhost"));
        boolean originOk = origin == null || origin.startsWith("http://127.0.0.1")
                || origin.startsWith("http://localhost");
        boolean headerOk = eject || "1".equals(localHeader);
        if (!hostOk || !originOk || !headerOk) {
            respond(out, 403, "application/json",
                    "{\"ok\":false,\"error\":\"local only\"}".getBytes(StandardCharsets.UTF_8));
            return;
        }
        if (path.equals("/local/node/status") && method.equals("GET")) {
            respond(out, 200, "application/json",
                    nodeStatusJson(readNodeConfig(), null).getBytes(StandardCharsets.UTF_8));
            return;
        }
        if (!method.equals("POST")) {
            respond(out, 405, "application/json",
                    "{\"ok\":false,\"error\":\"POST required\"}".getBytes(StandardCharsets.UTF_8));
            return;
        }
        if (path.equals("/local/node/config")) {
            String cfg = new String(body, StandardCharsets.UTF_8);
            boolean enabled = jsonBool(cfg, "enabled");
            String target = jsonStr(cfg, "storageTarget");
            if (!target.equals("usb") && !target.equals("external")) target = "desktop";
            String saved = "{\n  \"enabled\": " + enabled
                + ",\n  \"storageTarget\": \"" + target + "\""
                + ",\n  \"storagePath\": \"" + jsonEsc(jsonStr(cfg, "storagePath")) + "\""
                + ",\n  \"diskLimitGB\": " + Math.max(0, jsonInt(cfg, "diskLimitGB")) + "\n}\n";
            try (java.io.FileOutputStream fos = new java.io.FileOutputStream(nodeConfigFile())) {
                fos.write(saved.getBytes(StandardCharsets.UTF_8));
            }
            respond(out, 200, "application/json",
                    nodeStatusJson(saved, null).getBytes(StandardCharsets.UTF_8));
            return;
        }
        if (eject) {
            respond(out, 200, "application/json",
                    nodeStatusJson(readNodeConfig(),
                        "Node is not running on Android - nothing to flush. Safe to eject.")
                        .getBytes(StandardCharsets.UTF_8));
            return;
        }
        if (path.equals("/local/node/pick-folder")) {
            respond(out, 501, "application/json",
                    ("{\"ok\":false,\"error\":\"folder picker unavailable on Android - "
                     + "use Detect drives and tap a storage location\"}")
                        .getBytes(StandardCharsets.UTF_8));
            return;
        }
        respond(out, 404, "application/json",
                "{\"ok\":false,\"error\":\"unknown local node route\"}".getBytes(StandardCharsets.UTF_8));
    }

    /** Forward one request to a fixed gateway host over HTTPS. */
    private void proxy(OutputStream out, String gw, String rest, String method,
                       byte[] body, String contentType) throws IOException {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(GATEWAYS.get(gw) + rest).openConnection();
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(15000);
            conn.setRequestMethod(method);
            conn.setRequestProperty("User-Agent", "KATINET/0.2.0 (Android)");
            if (contentType != null) conn.setRequestProperty("Content-Type", contentType);
            if (body.length > 0) {
                conn.setDoOutput(true);
                conn.setFixedLengthStreamingMode(body.length);
                try (OutputStream os = conn.getOutputStream()) { os.write(body); }
            }
            int status = conn.getResponseCode();
            InputStream in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            if (in != null) {
                byte[] chunk = new byte[8192];
                int n;
                while ((n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
            }
            String mime = conn.getContentType();
            respond(out, status, mime == null ? "application/json" : mime,
                    buf.toByteArray());
        } catch (Exception e) {
            respond(out, 502, "text/plain",
                    "gateway unreachable".getBytes(StandardCharsets.UTF_8));
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
