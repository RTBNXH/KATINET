#!/usr/bin/env python3
"""KATINET installer build driver — Windows EXE, Raspberry Pi .deb/tar.gz, Android APK.

Usage: python3 installers/build.py [--only windows|pi|android] [--out DIR]
Env:   ANDROID_SDK (dir with build-tools/34.0.0 + platforms/android-34),
       KATINET_KEYSTORE / KATINET_KEYSTORE_PASS_FILE for APK signing.
Artifacts are UNSIGNED for Windows (no Authenticode cert yet — SmartScreen
will warn; see docs/INSTALLERS.md). The APK is signed with Ivan's release
keystore (self-signed sideload signature, not Play Store).
"""
import argparse, hashlib, os, shutil, subprocess, sys, tarfile, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent          # repo root
INST = ROOT / "installers"
VERSION = "0.1.0"

def run(cmd, **kw):
    print("+", " ".join(str(c) for c in cmd))
    subprocess.run([str(c) for c in cmd], check=True, **kw)

def packaged_app(build: Path) -> Path:
    """Copy the web app and apply the packaged-build transforms (asserted)."""
    app = build / "app"
    if app.exists(): shutil.rmtree(app)
    app.mkdir(parents=True)
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    # 1. CSP: allow same-origin proxy calls in packaged builds only.
    old = "connect-src https://gateway.8ie8ieengine.xyz"
    assert html.count(old) == 1, "CSP connect-src anchor not found exactly once"
    html = html.replace(old, "connect-src 'self' https://gateway.8ie8ieengine.xyz")
    # 2. Inject the fetch-rewrite shim right after the CSP meta tag.
    shim = (INST / "packaged-shim.js").read_text(encoding="utf-8")
    anchor = 'form-action \'none\'">'
    assert html.count(anchor) == 1, "CSP meta anchor not found exactly once"
    html = html.replace(anchor, anchor + "\n<script>\n" + shim + "</script>")
    (app / "index.html").write_text(html, encoding="utf-8")
    for name in ("wallet.js", "extensions.js"):
        shutil.copy2(ROOT / name, app / name)
    return app

def icon_png(size: int, dest: Path):
    from PIL import Image
    src = ROOT.parent / "brand-assets" / "kat-emblems" / "kat-emblem-transparent.png"
    if src.exists():
        im = Image.open(src).convert("RGBA")
    else:  # CI checkout: emblem committed base64 in installers/assets/
        import base64, io
        b64 = INST / "assets" / "kat-emblem-512.png.b64"
        im = Image.open(io.BytesIO(base64.b64decode(b64.read_text()))).convert("RGBA")
    im.thumbnail((size, size), Image.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(im, ((size - im.width) // 2, (size - im.height) // 2), im)
    dest.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(dest)

# ---------------------------------------------------------------- Windows
def build_windows(app: Path, build: Path, out: Path):
    # Embed app files as C arrays.
    hdr = build / "embedded.h"
    parts = []
    for name, var in (("index.html", "INDEX_HTML"), ("wallet.js", "WALLET_JS"),
                      ("extensions.js", "EXTENSIONS_JS")):
        data = (app / name).read_bytes()
        parts.append(f"static const unsigned char {var}[] = {{"
                     + ",".join(str(b) for b in data) + "};\n"
                     f"static const unsigned int {var}_LEN = {len(data)};\n")
    hdr.write_text("".join(parts))
    ico = build / "katinet.ico"
    from PIL import Image
    png = build / "icon-256.png"; icon_png(256, png)
    Image.open(png).save(ico, sizes=[(16,16),(32,32),(48,48),(64,64),(128,128),(256,256)])
    rc = build / "katinet.rc"
    rc.write_text(f'1 ICON "{ico}"\n'
                  '1 VERSIONINFO\nFILEVERSION 0,1,0,0\nPRODUCTVERSION 0,1,0,0\n'
                  'BEGIN\n BLOCK "StringFileInfo"\n BEGIN\n  BLOCK "040904B0"\n  BEGIN\n'
                  '   VALUE "CompanyName", "RTBNXH"\n'
                  '   VALUE "FileDescription", "KATINET - Katinternet (KATI) browser for KAT domains (testnet)"\n'
                  '   VALUE "FileVersion", "0.1.0"\n'
                  '   VALUE "ProductName", "KATINET"\n'
                  '   VALUE "ProductVersion", "0.1.0"\n'
                  '  END\n END\n BLOCK "VarFileInfo"\n BEGIN\n  VALUE "Translation", 0x409, 1200\n END\nEND\n')
    res = build / "katinet.res"
    run(["x86_64-w64-mingw32-windres", rc, "-O", "coff", "-o", res])
    exe = out / f"KATINET-Setup-{VERSION}.exe"
    run(["x86_64-w64-mingw32-gcc", "-O2", "-Wall", "-o", exe,
         INST / "windows" / "katinet.c", res,
         "-I", build, "-lws2_32", "-lwinhttp", "-lshell32", "-lole32", "-luuid",
         "-static-libgcc"])
    return exe

# ---------------------------------------------------------------- Pi
def build_pi(app: Path, build: Path, out: Path):
    stage = build / "deb"
    if stage.exists(): shutil.rmtree(stage)
    share = stage / "usr/share/katinet"
    (share / "app").mkdir(parents=True)
    for f in app.iterdir(): shutil.copy2(f, share / "app" / f.name)
    shutil.copy2(INST / "pi" / "katinet-server.py", share / "katinet-server.py")
    icon_png(256, stage / "usr/share/icons/hicolor/256x256/apps/katinet.png")
    (stage / "usr/bin").mkdir(parents=True)
    launcher = stage / "usr/bin/katinet"
    launcher.write_text("#!/bin/sh\nexec python3 /usr/share/katinet/katinet-server.py \"$@\"\n")
    launcher.chmod(0o755)
    apps = stage / "usr/share/applications"; apps.mkdir(parents=True)
    (apps / "katinet.desktop").write_text(
        "[Desktop Entry]\nType=Application\nName=KATINET\n"
        "Comment=Katinternet (KATI) browser for KAT domains (testnet)\n"
        "Exec=katinet\nIcon=katinet\nTerminal=true\n"
        "Categories=Network;WebBrowser;\n")
    ctrl = stage / "DEBIAN"; ctrl.mkdir()
    (ctrl / "control").write_text(
        f"Package: katinet\nVersion: {VERSION}\nSection: web\nPriority: optional\n"
        "Architecture: arm64\nDepends: python3\nMaintainer: RTBNXH <rtbnxh@gmail.com>\n"
        "Description: KATINET - Katinternet (KATI) browser for KAT domains (testnet)\n"
        " Serves the KATINET web app on 127.0.0.1 and opens it in your browser.\n"
        " Testnet only; KAT namespaces are a testnet registry, not ICANN/DNS.\n")
    deb = out / f"katinet_{VERSION}_arm64.deb"
    for d in [stage, *stage.rglob("*")]:
        if d.is_dir(): d.chmod(0o755)
    run(["dpkg-deb", "--build", "--root-owner-group", stage, deb])
    # Universal tarball (any Pi OS / Linux with python3).
    tar_path = out / f"katinet-pi-{VERSION}.tar.gz"
    tstage = build / "tarball" / f"katinet-pi-{VERSION}"
    if tstage.parent.exists(): shutil.rmtree(tstage.parent)
    (tstage / "app").mkdir(parents=True)
    for f in app.iterdir(): shutil.copy2(f, tstage / "app" / f.name)
    shutil.copy2(INST / "pi" / "katinet-server.py", tstage / "katinet-server.py")
    shutil.copy2(INST / "pi" / "install.sh", tstage / "install.sh")
    icon_png(256, tstage / "katinet.png")
    (tstage / "README.txt").write_text(
        "KATINET for Raspberry Pi (testnet)\n"
        "Install:  ./install.sh     (per-user, no sudo)\n"
        "Run:      katinet          (or the KATINET desktop icon)\n"
        "System .deb alternative: sudo apt install ./katinet_"
        f"{VERSION}_arm64.deb\n")
    with tarfile.open(tar_path, "w:gz") as tf:
        tf.add(tstage, arcname=tstage.name)
    return deb, tar_path

# ---------------------------------------------------------------- Android
def build_android(app: Path, build: Path, out: Path):
    sdk = Path(os.environ.get("ANDROID_SDK", ""))
    bt = sdk / "build-tools" / "34.0.0"
    android_jar = sdk / "platforms" / "android-34" / "android.jar"
    if not (bt / "aapt2").exists() or not android_jar.exists():
        raise SystemExit(f"Android SDK not found at {sdk} (set ANDROID_SDK)")
    abuild = build / "android"
    if abuild.exists(): shutil.rmtree(abuild)
    (abuild / "assets/app").mkdir(parents=True)
    for f in app.iterdir(): shutil.copy2(f, abuild / "assets/app" / f.name)
    for size, folder in ((48,"mdpi"),(72,"hdpi"),(96,"xhdpi"),(144,"xxhdpi"),(192,"xxxhdpi")):
        icon_png(size, abuild / f"res/mipmap-{folder}/ic_launcher.png")
    shutil.copytree(INST / "android" / "res", abuild / "res", dirs_exist_ok=True)
    manifest = INST / "android" / "AndroidManifest.xml"
    compiled = abuild / "compiled.zip"
    run([bt / "aapt2", "compile", "--dir", abuild / "res", "-o", compiled])
    unsigned = abuild / "unsigned.apk"
    run([bt / "aapt2", "link", "-o", unsigned, "-I", android_jar,
         "--manifest", manifest, "-A", abuild / "assets",
         "--min-sdk-version", "26", "--target-sdk-version", "34",
         "--version-code", "1", "--version-name", VERSION, compiled])
    classes = abuild / "classes"; classes.mkdir()
    src = INST / "android/app/src/main/java/com/rtbnxh/katinet/MainActivity.java"
    run(["javac", "-source", "8", "-target", "8", "-bootclasspath", android_jar,
         "-d", classes, src])
    dexdir = abuild / "dex"; dexdir.mkdir()
    run([bt / "d8", "--lib", android_jar, "--min-api", "26",
         "--output", dexdir, *classes.rglob("*.class")])
    with zipfile.ZipFile(unsigned, "a", zipfile.ZIP_DEFLATED) as z:
        z.write(dexdir / "classes.dex", "classes.dex")
    aligned = abuild / "aligned.apk"
    run([bt / "zipalign", "-f", "-p", "4", unsigned, aligned])
    ks = Path(os.environ.get("KATINET_KEYSTORE",
              Path.home() / ".config/rtbnxh/katinet-android-release.keystore"))
    pass_file = Path(os.environ.get("KATINET_KEYSTORE_PASS_FILE",
                     Path.home() / ".config/rtbnxh/katinet-android-release.pass"))
    if not ks.exists():
        raise SystemExit(f"release keystore missing: {ks} (see docs/INSTALLERS.md)")
    apk = out / f"KATINET-{VERSION}.apk"
    run([bt / "apksigner", "sign", "--ks", ks, "--ks-key-alias", "katinet",
         "--ks-pass", f"file:{pass_file}", "--key-pass", f"file:{pass_file}",
         "--out", apk, aligned])
    run([bt / "apksigner", "verify", "--verbose", apk])
    return apk

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", choices=["windows", "pi", "android"])
    ap.add_argument("--out", default=str(ROOT.parent / "katinet-installers" / "dist"))
    ap.add_argument("--build", default=str(ROOT.parent / "katinet-installers" / "build"))
    args = ap.parse_args()
    out, build = Path(args.out), Path(args.build)
    out.mkdir(parents=True, exist_ok=True); build.mkdir(parents=True, exist_ok=True)
    app = packaged_app(build)
    made = []
    if args.only in (None, "windows"): made.append(build_windows(app, build, out))
    if args.only in (None, "pi"): made.extend(build_pi(app, build, out))
    if args.only in (None, "android"): made.append(build_android(app, build, out))
    sums = out / "SHA256SUMS.txt"
    lines = []
    for f in sorted(made):
        digest = hashlib.sha256(Path(f).read_bytes()).hexdigest()
        lines.append(f"{digest}  {Path(f).name}")
        print(lines[-1], f"({Path(f).stat().st_size} bytes)")
    sums.write_text("\n".join(lines) + "\n")
    print("wrote", sums)

if __name__ == "__main__":
    main()
