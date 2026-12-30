#!/usr/bin/env python3
"""KATINET for Raspberry Pi / Linux — local app server + KAT App Node add-on.

Serves the packaged KATINET web app on http://127.0.0.1:19888/ and proxies
/gw/gateway1|2|3/* byte-for-byte to the three fixed KAT gateway hosts.

KAT App Node add-on (Ivan spec 2026-12-29): the local katd node + wallet
datastore are OFF by default and never auto-start. Only an explicit toggle
in KATINET Settings (POST /local/node/config, loopback + custom-header
CSRF guard) starts the daemon. Storage target: desktop (~/ .katinet-node),
USB flash drive (portable — everything inside the drive folder), or
external drive (full/archive). Preference + path persist in
kati-node-config.json beside the launch location. Toggle-off, Safe eject,
Ctrl-C and server shutdown flush + stop katd cleanly (RPC stop via cookie,
then SIGTERM, then SIGKILL only as last resort).

Trusted katd only (Ivan / KAT Portable): this server never downloads a
node binary and bundles none — runnable node source stays closed until
Block 1. It looks for katd beside the launch location, in the storage
folder, or on PATH. RPC localhost-only, listen=0, mining off, chain=test.
Testnet only; KAT namespaces are a testnet registry, not ICANN/DNS.
"""
import atexit, base64, json, os, shutil, signal, ssl, subprocess, sys
import threading, time, urllib.request, urllib.error, webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

VERSION = "0.2.0"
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
SEED = "testnet-seed.8ie8ieengine.xyz:19333"
RPC_PORT = 19332
TARGETS = ("desktop", "usb", "external")
DEFAULT_CONFIG = {"enabled": False, "storageTarget": "desktop",
                  "storagePath": "", "diskLimitGB": 0}


def launch_dir():
    """Config lives beside the launch location (portable-friendly)."""
    d = Path(os.environ.get("KATINET_LAUNCH_DIR") or Path.cwd())
    try:
        d.mkdir(parents=True, exist_ok=True)
        probe = d / ".katinet-write-probe"
        probe.write_text("ok"); probe.unlink()
        return d
    except OSError:
        d = Path.home() / ".katinet"
        d.mkdir(parents=True, exist_ok=True)
        return d


LAUNCH_DIR = launch_dir()
CONFIG_PATH = LAUNCH_DIR / "kati-node-config.json"


def normalize_config(c):
    c = c if isinstance(c, dict) else {}
    t = c.get("storageTarget")
    try:
        lim = int(c.get("diskLimitGB") or 0)
    except (TypeError, ValueError):
        lim = 0
    return {"enabled": c.get("enabled") is True,
            "storageTarget": t if t in TARGETS else "desktop",
            "storagePath": str(c.get("storagePath") or "")[:1024],
            "diskLimitGB": max(0, min(lim, 10000))}


def load_config():
    try:
        return normalize_config(json.loads(CONFIG_PATH.read_text()))
    except Exception:
        return dict(DEFAULT_CONFIG)  # fresh install: OFF by default


def save_config(cfg):
    tmp = CONFIG_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(cfg, indent=2) + "\n")
    tmp.replace(CONFIG_PATH)


def dir_size(path):
    total = 0
    try:
        for root, _dirs, files in os.walk(path):
            for f in files:
                try:
                    total += os.path.getsize(os.path.join(root, f))
                except OSError:
                    pass
    except OSError:
        pass
    return total


def detect_drives():
    drives, seen = [], set()
    roots = [Path("/media") / os.environ.get("USER", ""), Path("/media"),
             Path("/run/media") / os.environ.get("USER", ""), Path("/mnt")]
    for root in roots:
        try:
            children = sorted(root.iterdir()) if root.is_dir() else []
        except OSError:
            children = []
        for child in children:
            if not child.is_dir() or str(child) in seen:
                continue
            seen.add(str(child))
            try:
                free = shutil.disk_usage(child).free
            except OSError:
                free = None
            drives.append({"path": str(child), "label": child.name,
                           "kind": "usb", "freeBytes": free,
                           "suggestedPath": str(child / "KATINET-Portable")})
    return drives


class NodeManager:
    def __init__(self):
        self.lock = threading.Lock()
        self.config = load_config()
        self.proc = None
        self.started_at = None
        self.last_error = ""
        # Strict opt-in: even if a saved config says enabled, a fresh
        # launch never auto-starts the daemon. The user toggles it on
        # in Settings for this session.
        self.session_enabled = False

    # -- paths ---------------------------------------------------------
    def storage_dir(self, cfg=None):
        cfg = cfg or self.config
        if cfg["storagePath"]:
            return Path(cfg["storagePath"]).expanduser()
        if cfg["storageTarget"] == "desktop":
            return Path.home() / ".katinet-node"
        if cfg["storageTarget"] == "usb":
            # Portable: inside the launch folder (the drive), no host leftovers.
            return LAUNCH_DIR / "KATINET-Portable"
        return LAUNCH_DIR / "KATINET-Node"

    def find_katd(self, cfg=None):
        storage = self.storage_dir(cfg)
        for cand in (LAUNCH_DIR / "katd", storage / "katd",
                     Path(__file__).resolve().parent / "katd"):
            if cand.is_file() and os.access(cand, os.X_OK):
                return cand
        found = shutil.which("katd")
        return Path(found) if found else None

    # -- RPC -----------------------------------------------------------
    def _cookie(self, datadir):
        for cand in (datadir / "testnet3" / ".cookie", datadir / "test" / ".cookie",
                     datadir / ".cookie"):
            try:
                if cand.is_file():
                    return cand.read_text().strip()
            except OSError:
                pass
        return None

    def rpc(self, datadir, method, params=None, timeout=3):
        cookie = self._cookie(datadir)
        if not cookie:
            return None
        body = json.dumps({"jsonrpc": "1.0", "id": "katinet",
                           "method": method, "params": params or []}).encode()
        req = urllib.request.Request(
            f"http://127.0.0.1:{RPC_PORT}/", data=body, method="POST",
            headers={"Content-Type": "application/json",
                     "Authorization": "Basic " + base64.b64encode(
                         cookie.encode()).decode()})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read()).get("result")
        except Exception:
            return None

    # -- lifecycle -----------------------------------------------------
    def start(self):
        cfg = self.config
        katd = self.find_katd(cfg)
        if not katd:
            self.last_error = ("Trusted katd not found. Place katd from Ivan / "
                               "KAT Portable beside KATINET or in the storage "
                               "folder, then toggle on again. KATINET never "
                               "downloads a node binary.")
            return False
        storage = self.storage_dir(cfg)
        datadir = storage / "kat-node-data"
        try:
            datadir.mkdir(parents=True, exist_ok=True)
            (storage / "wallet").mkdir(parents=True, exist_ok=True)
        except OSError as e:
            self.last_error = f"Cannot create storage folder {storage}: {e}"
            return False
        conf = datadir / "kat.conf"
        if not conf.exists():
            conf.write_text(
                "# KAT testnet node (KATINET add-on) — testnet coins have no value\n"
                f"addnode={SEED}\nlisten=0\nrpcbind=127.0.0.1\n"
                "rpcallowip=127.0.0.1\n# mining opt-in, off by default\n")
        args = [str(katd), "-chain=test", f"-datadir={datadir}",
                f"-addnode={SEED}", "-listen=0", "-rpcbind=127.0.0.1",
                "-rpcallowip=127.0.0.1", f"-rpcport={RPC_PORT}"]
        if cfg["diskLimitGB"]:
            args.append(f"-prune={max(550, cfg['diskLimitGB'] * 1024)}")
        try:
            log = open(storage / "katd.log", "ab")
            self.proc = subprocess.Popen(args, stdout=log, stderr=log,
                                         cwd=str(storage))
        except OSError as e:
            self.last_error = f"Could not start katd: {e}"
            return False
        self.started_at = time.time()
        self.last_error = ""
        return True

    def stop(self):
        """Flush + clean stop: RPC stop, wait, SIGTERM, SIGKILL last."""
        proc, self.proc = self.proc, None
        self.session_enabled = False
        self.last_error = ""
        if not proc or proc.poll() is not None:
            return True
        datadir = self.storage_dir() / "kat-node-data"
        self.rpc(datadir, "stop", timeout=5)
        for sig, wait in ((None, 20), (signal.SIGTERM, 10), (signal.SIGKILL, 5)):
            try:
                proc.wait(timeout=wait)
                return True
            except subprocess.TimeoutExpired:
                if sig:
                    try:
                        proc.send_signal(sig)
                    except OSError:
                        pass
        return proc.poll() is not None

    def apply(self, cfg):
        with self.lock:
            cfg = normalize_config(cfg)
            was_running = self.proc is not None and self.proc.poll() is None
            changed_storage = (cfg["storageTarget"] != self.config["storageTarget"]
                               or cfg["storagePath"] != self.config["storagePath"]
                               or cfg["diskLimitGB"] != self.config["diskLimitGB"])
            if was_running and (not cfg["enabled"] or changed_storage):
                self.stop()
                was_running = False
            self.config = cfg
            save_config(cfg)
            if cfg["enabled"] and not was_running:
                self.session_enabled = self.start()
            elif not cfg["enabled"]:
                self.session_enabled = False
                self.last_error = ""
            return self.status_locked()

    def eject(self):
        with self.lock:
            ok = self.stop()
            # Persist the opt-in preference, but the daemon is down and
            # the drive is safe to remove; next launch still won't
            # auto-start (strict opt-in per session).
            return self.status_locked(
                message=("Node flushed and stopped. Safe to eject the drive."
                         if ok else "Node stop timed out — wait before ejecting."))

    def status(self):
        with self.lock:
            return self.status_locked()

    def status_locked(self, message=None):
        cfg = self.config
        storage = self.storage_dir(cfg)
        running = self.proc is not None and self.proc.poll() is None
        if running and self.proc.poll() is not None:
            running = False
        height = peers = None
        if running:
            info = self.rpc(storage / "kat-node-data", "getblockchaininfo")
            net = self.rpc(storage / "kat-node-data", "getnetworkinfo")
            if info:
                height = info.get("blocks")
                peers = (net or {}).get("connections")
                state = "syncing" if info.get("initialblockdownload") else "active"
            else:
                state = "connecting"
        elif self.session_enabled or (cfg["enabled"] and self.last_error):
            state = "error"
        else:
            state = "disabled"
        try:
            free = shutil.disk_usage(storage if storage.exists()
                                     else storage.parent).free
        except OSError:
            free = None
        katd = self.find_katd(cfg)
        if message is None:
            message = {
                "disabled": "Disabled (Default) — node is off. Toggle on in Settings to start it.",
                "connecting": "Connecting — katd started, waiting for RPC…",
                "syncing": "Syncing the KAT testnet chain…",
                "active": "Active — local node synced. RPC localhost-only.",
                "error": self.last_error or "Node is not running.",
            }[state]
        return {"ok": True, "platform": "pi", "available": True,
                "enabled": bool(cfg["enabled"] and (running or state == "error")),
                "status": state, "message": message,
                "storageTarget": cfg["storageTarget"],
                "storagePath": str(storage),
                "customStoragePath": cfg["storagePath"],
                "diskLimitGB": cfg["diskLimitGB"],
                "diskUsedBytes": dir_size(storage) if storage.exists() else 0,
                "diskFreeBytes": free,
                "drives": detect_drives(),
                "katdFound": bool(katd),
                "katdPath": str(katd) if katd else None,
                "configPath": str(CONFIG_PATH),
                "portable": cfg["storageTarget"] in ("usb", "external"),
                "height": height, "peers": peers}


NODE = NodeManager()
atexit.register(NODE.stop)


def pick_folder():
    for cmd in (["zenity", "--file-selection", "--directory",
                 "--title=Select KAT node storage folder"],
                ["kdialog", "--getexistingdirectory", str(Path.home())]):
        if shutil.which(cmd[0]):
            try:
                out = subprocess.run(cmd, capture_output=True, text=True,
                                     timeout=300)
                path = out.stdout.strip()
                if out.returncode == 0 and path:
                    kind = "usb" if path.startswith(("/media/", "/run/media/", "/mnt/")) else "external"
                    return {"ok": True, "path": path, "kind": kind}
                return {"ok": False, "error": "picker cancelled"}
            except Exception as e:
                return {"ok": False, "error": str(e)}
    return None


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def _send(self, status, ctype, body):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _json(self, status, obj):
        self._send(status, "application/json", json.dumps(obj).encode())

    def _local_ok(self, require_header=True):
        host = (self.headers.get("Host") or "").split(":")[0]
        if host not in ("127.0.0.1", "localhost"):
            return False
        origin = self.headers.get("Origin")
        if origin and not origin.startswith(("http://127.0.0.1", "http://localhost")):
            return False
        # Custom header: cross-origin pages cannot set it without a
        # preflight we never approve. Eject (safe direction only) also
        # accepts sendBeacon on page close, which cannot set headers.
        if require_header and self.headers.get("X-KATINET-Local") != "1":
            return False
        return True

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
        if path.startswith("/local/node/"):
            return self._node(path)
        if path in FILES:
            name, ctype = FILES[path]
            f = APP_DIR / name
            if f.exists():
                return self._send(200, ctype, f.read_bytes())
            return self._send(500, "text/plain", b"app files missing")
        parts = path.split("/", 3)
        if len(parts) == 4 and parts[1] == "gw" and parts[2] in GATEWAYS:
            return self._proxy(parts[2], "/" + parts[3] + query)
        self._send(404, "text/plain", b"not found")

    def _node(self, path):
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b""
        if path == "/local/node/status" and self.command == "GET":
            if not self._local_ok():
                return self._json(403, {"ok": False, "error": "local only"})
            return self._json(200, NODE.status())
        if self.command != "POST":
            return self._json(405, {"ok": False, "error": "POST required"})
        if not self._local_ok(require_header=(path != "/local/node/eject")):
            return self._json(403, {"ok": False, "error": "local only"})
        try:
            body = json.loads(raw or b"{}")
        except Exception:
            body = {}
        if path == "/local/node/config":
            return self._json(200, NODE.apply(body))
        if path == "/local/node/eject":
            return self._json(200, NODE.eject())
        if path == "/local/node/pick-folder":
            picked = pick_folder()
            if picked is None:
                return self._json(501, {"ok": False,
                                        "error": "no folder picker (zenity/kdialog) installed"})
            return self._json(200 if picked.get("ok") else 400, picked)
        return self._json(404, {"ok": False, "error": "unknown local node route"})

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
    print("KAT Local Node: OFF by default — enable it in Settings if you want it.")
    print("Keep this terminal open while you browse. Ctrl-C stops KATINET + node cleanly.")
    if "--no-browser" not in sys.argv:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        NODE.stop()
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
