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
        s.setUserAgentString(s.getUserAgentString() + " KATINET/0.1.0 (Android)");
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
            if (cleanPath.equals("/") || cleanPath.equals("/index.html")) {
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

    /** Forward one request to a fixed gateway host over HTTPS. */
    private void proxy(OutputStream out, String gw, String rest, String method,
                       byte[] body, String contentType) throws IOException {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(GATEWAYS.get(gw) + rest).openConnection();
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(15000);
            conn.setRequestMethod(method);
            conn.setRequestProperty("User-Agent", "KATINET/0.1.0 (Android)");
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
