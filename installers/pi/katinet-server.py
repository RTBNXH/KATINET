#!/usr/bin/env python3
"""KATINET for Raspberry Pi / Linux — local app server (testnet).

Serves the packaged KATINET web app on http://127.0.0.1:19888/ and opens
the default browser. /gw/gateway1|2|3/* is proxied byte-for-byte to the
three fixed KAT gateway hosts (gateways don't CORS 127.0.0.1); the in-page
3-gateway cross-check + pinned witness verification run unchanged.
Binds loopback only. Testnet only; KAT namespaces are a testnet registry,
not ICANN/DNS.
"""
import os, ssl, sys, urllib.request, urllib.error, webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

VERSION = "0.1.0"
PORT = int(os.environ.get("KATINET_PORT", "19888"))
GATEWAYS = {
    "gateway1": "https://gateway.8ie8ieengine.xyz",
    "gateway2": "https://gateway2.8ie8ieengine.xyz",
    "gateway3": "https://gateway3.8ie8ieengine.xyz",
}
APP_DIR = Path(os.environ.get(
    "KATINET_APP_DIR",
    Path(__file__).resolve().parent / "app"
    if (Path(__file__).resolve().parent / "app").exists()
    else "/usr/share/katinet/app"))
FILES = {"/": ("index.html", "text/html; charset=utf-8"),
         "/index.html": ("index.html", "text/html; charset=utf-8"),
         "/wallet.js": ("wallet.js", "text/javascript; charset=utf-8"),
         "/extensions.js": ("extensions.js", "text/javascript; charset=utf-8")}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):  # quiet
        pass

    def _send(self, status, ctype, body):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _proxy(self, gw, rest):
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else None
        req = urllib.request.Request(
            GATEWAYS[gw] + rest, data=body, method=self.command,
            headers={"User-Agent": f"KATINET/{VERSION} (Raspberry Pi)",
                     **({"Content-Type": self.headers["Content-Type"]}
                        if self.headers.get("Content-Type") else {})})
        try:
            with urllib.request.urlopen(req, timeout=15,
                                        context=ssl.create_default_context()) as r:
                self._send(r.status, r.headers.get("Content-Type", "application/json"),
                           r.read())
        except urllib.error.HTTPError as e:
            self._send(e.code, e.headers.get("Content-Type", "application/json"),
                       e.read())
        except Exception:
            self._send(502, "text/plain", b"gateway unreachable")

    def _handle(self):
        path = self.path.split("?", 1)[0]
        query = ("?" + self.path.split("?", 1)[1]) if "?" in self.path else ""
        if path in FILES:
            name, ctype = FILES[path]
            f = APP_DIR / name
            if f.exists():
                return self._send(200, ctype, f.read_bytes())
            return self._send(500, "text/plain", b"app files missing")
        parts = path.split("/", 3)  # ['', 'gw', 'gatewayN', 'rest...']
        if len(parts) == 4 and parts[1] == "gw" and parts[2] in GATEWAYS:
            return self._proxy(parts[2], "/" + parts[3] + query)
        self._send(404, "text/plain", b"not found")

    do_GET = _handle
    do_POST = _handle


def main():
    server = None
    for port in (PORT, 0):
        try:
            server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
            break
        except OSError:
            continue
    if server is None:
        print("Could not bind a local port.", file=sys.stderr)
        return 1
    url = f"http://127.0.0.1:{server.server_address[1]}/"
    print(f"KATINET {VERSION} (testnet) running at {url}")
    print("Keep this terminal open while you browse. Ctrl-C stops KATINET.")
    if "--no-browser" not in sys.argv:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
