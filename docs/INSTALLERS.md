# KATINET installers — Windows EXE, Raspberry Pi, Android APK

Official packaged builds of the KATINET browser (testnet), like the old
browser CDs: download, install, open. Every build wraps the same web app
in this repo (`index.html` + `wallet.js` + `extensions.js`) and serves it
on `http://127.0.0.1:<port>/` from an embedded loopback-only server.
Gateway calls are proxied byte-for-byte to the three fixed KAT gateway
hosts (`gateway` / `gateway2` / `gateway3`.8ie8ieengine.xyz) because the
gateways' CORS allowlist does not cover local origins; the in-page
3-gateway cross-check and pinned witness verification run unchanged on
the responses. Nothing else is contacted. No telemetry, no auto-update.

**Testnet only.** KAT namespaces are a testnet registry, not ICANN/DNS.
Mainnet, Block 1 and the premine stay closed Ivan gates.

## Downloads (v0.2.0, 2026-12-29)

| Platform | File | Size |
|---|---|---|
| Windows 10/11 (x64) | `KATINET-Setup-0.2.0.exe` | 1,508,441 B |
| Raspberry Pi OS 64-bit | `katinet_0.2.0_arm64.deb` | 234,454 B |
| Raspberry Pi / any Linux + python3 | `katinet-pi-0.2.0.tar.gz` | 306,786 B |
| Android 8.0+ (API 26+) | `KATINET-0.2.0.apk` | 357,443 B |

SHA-256 (`SHA256SUMS.txt` ships with every release — verify before running):

```
358dadb6c75dcc8c3edd0fa3a35ba43e1b3ddd733ec6a1b35c1c2601ed5edb16  KATINET-0.2.0.apk
8a1e5c1a051b2586a9ce9ad829a49a5e944ddfcefea7e6093479ea29ab667c95  KATINET-Setup-0.2.0.exe
cba2f84423591e0e48319eef3661fc3f92ac19a5c3bc361158ef5fc67da1005d  katinet-pi-0.2.0.tar.gz
b06d0ee99e5279a521d2393b47350c664247aef5fe05190017618c17621c24e0  katinet_0.2.0_arm64.deb
```

Release binaries live on the repo's GitHub Releases page (tag
`v0.2.0-testnet`). If a release asset is missing there, it has not been
uploaded yet — do not download KATINET installers from anywhere else.

## Windows

1. Verify the SHA-256 above (`Get-FileHash KATINET-Setup-0.2.0.exe`).
2. Run `KATINET-Setup-0.2.0.exe`. **Unsigned build** (no Authenticode
   certificate yet), so SmartScreen may warn: *More info → Run anyway*
   only if the hash matches.
3. It installs per-user to `%LOCALAPPDATA%\KATINET\`, creates Desktop +
   Start Menu shortcuts and an uninstall entry, then opens KATINET in
   your default browser. Keep the console window open while browsing;
   closing it stops the local server.
4. Uninstall: Settings → Apps → KATINET, or `KATINET.exe --uninstall`.
   Browser wallet data (localStorage vault) is left untouched.

## Raspberry Pi

```sh
# 64-bit Pi OS (recommended):
sudo apt install ./katinet_0.2.0_arm64.deb
katinet            # or the KATINET desktop icon

# Any Pi / Linux with python3, per-user, no sudo:
tar xzf katinet-pi-0.2.0.tar.gz && cd katinet-pi-0.2.0 && ./install.sh
katinet
```

Keep the terminal open while browsing; Ctrl-C stops it.

## Android

1. Verify the SHA-256, copy `KATINET-0.2.0.apk` to the phone, open it,
   allow install from your file manager/browser when Android asks
   (sideload — not on Play Store yet).
2. Signed with the RTBNXH release key
   (`CN=KATINET, O=RTBNXH`, cert SHA-256
   `e6b456ece8e5f500bc515a161b5ca7cc116f7e4f770759d3108f605384d2d16f`).
   Future APK updates must carry the same signature or Android refuses
   the upgrade — the keystore is Ivan-custodied; losing it means users
   must uninstall/reinstall (wallet vault lives in app storage, so back
   up seed words first, always).
3. Only permission: INTERNET (the three gateways). Cleartext is allowed
   to 127.0.0.1 only, for the embedded server.

## KAT App Node add-on (v0.2.0)

Settings (⚙) gains **Enable KAT Local Node & Wallet** — OFF by default,
strict opt-in, never auto-start. Desktop/USB-portable/external storage,
drive picker + auto-detect, live status/path/disk limit, safe
disconnect/eject, `kati-node-config.json` beside the launch location.
Trusted `katd` from Ivan / KAT Portable only, never downloaded or
bundled. Full guide: [NODE-ADDON.md](NODE-ADDON.md).

## Wallet note (all platforms)

The built-in web wallet vault is encrypted localStorage **per origin**.
The packaged app origin is `http://127.0.0.1:19888` (Windows/Pi/Android),
which is a *different* vault from the GitHub Pages origin — a wallet
created on the web will not appear in the installed app. Import the same
12/24 words to recover the same testnet wallet (all-paths scan included).
Never share seed words with anyone, including us.

## Building / releasing (periodic)

```sh
# Needs: mingw-w64 (Windows), dpkg-deb + python3-PIL (Pi),
# JDK 17 + Android SDK build-tools 34.0.0 / platform 34 (APK).
ANDROID_SDK=/path/to/sdk python3 installers/build.py
# -> dist artifacts + SHA256SUMS.txt next to the repo checkout
```

`installers/ci/release.yml` is the GitHub Actions workflow that builds
all three on a version tag and attaches them to a GitHub Release. It
lives outside `.github/workflows/` until the repo grants workflows
permission; move it there (and add the Android keystore as CI secrets
`KATINET_KEYSTORE_B64` / `KATINET_KEYSTORE_PASS`) to automate releases.
Until then releases are built locally, checksummed, and uploaded to the
Releases page manually. Bump `VERSION` in `installers/build.py` (and
`versionCode`) per release; never reuse a version number.
