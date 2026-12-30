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

## Downloads (v0.1.0, 2026-12-29)

| Platform | File | Size |
|---|---|---|
| Windows 10/11 (x64) | `KATINET-Setup-0.1.0.exe` | 1,477,974 B |
| Raspberry Pi OS 64-bit | `katinet_0.1.0_arm64.deb` | 228,000 B |
| Raspberry Pi / any Linux + python3 | `katinet-pi-0.1.0.tar.gz` | 298,955 B |
| Android 8.0+ (API 26+) | `KATINET-0.1.0.apk` | 349,251 B |

SHA-256 (`SHA256SUMS.txt` ships with every release — verify before running):

```
855faee3f449ab35b93df4816bf049811943a53629c793595a6c6817820d803b  KATINET-0.1.0.apk
78b03ca155376a8c30b5ce04b85d9e78ada07177c59548c833b161a93bff2f69  KATINET-Setup-0.1.0.exe
1daec93a053e4764bbc5f38c518a79b2c7432b87772f148162f4508ffc0192c5  katinet-pi-0.1.0.tar.gz
bc534520ec9d629ce8d4d12318a751b480177605934d85cbb6d671e54618ad38  katinet_0.1.0_arm64.deb
```

Release binaries live on the repo's GitHub Releases page (tag
`v0.1.0-testnet`). If a release asset is missing there, it has not been
uploaded yet — do not download KATINET installers from anywhere else.

## Windows

1. Verify the SHA-256 above (`Get-FileHash KATINET-Setup-0.1.0.exe`).
2. Run `KATINET-Setup-0.1.0.exe`. **Unsigned build** (no Authenticode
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
sudo apt install ./katinet_0.1.0_arm64.deb
katinet            # or the KATINET desktop icon

# Any Pi / Linux with python3, per-user, no sudo:
tar xzf katinet-pi-0.1.0.tar.gz && cd katinet-pi-0.1.0 && ./install.sh
katinet
```

Keep the terminal open while browsing; Ctrl-C stops it.

## Android

1. Verify the SHA-256, copy `KATINET-0.1.0.apk` to the phone, open it,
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
