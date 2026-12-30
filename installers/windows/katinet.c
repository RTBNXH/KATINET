/* KATINET for Windows — official installer + local app server (testnet).
 *
 * One EXE, two jobs:
 *   1. Run from anywhere (Downloads etc.): installs itself to
 *      %LOCALAPPDATA%\KATINET\KATINET.exe, creates Desktop + Start Menu
 *      shortcuts and an HKCU uninstall entry, then launches the installed copy.
 *   2. Run from the install dir (or with --serve): serves the embedded
 *      KATINET web app on http://127.0.0.1:<port>/ and opens the default
 *      browser. /gw/gatewayN/ paths are proxied byte-for-byte to the three
 *      fixed KAT gateway hosts (gateways don't CORS 127.0.0.1); the in-page
 *      3-gateway cross-check + pinned witness verification run unchanged.
 *   --uninstall removes shortcuts, the uninstall entry and the install dir.
 *
 * Unsigned build (no Authenticode certificate yet): Windows SmartScreen may
 * warn on first run. Verify the SHA-256 in SHA256SUMS.txt before running.
 * Testnet only. KAT namespaces are a testnet registry, not ICANN/DNS.
 */
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <winsock2.h>
#include <ws2tcpip.h>
#include <winhttp.h>
#include <shlobj.h>
#include <shellapi.h>
#include <objbase.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "embedded.h"

#define KATINET_VERSION "0.2.0"
#define PREFERRED_PORT 19888

static const char *GATEWAY_HOSTS[3] = {
    "gateway.8ie8ieengine.xyz", "gateway2.8ie8ieengine.xyz",
    "gateway3.8ie8ieengine.xyz"
};

/* ------------------------------------------------------------ install */
static void install_dir(char *buf, size_t n) {
    char local[MAX_PATH];
    if (FAILED(SHGetFolderPathA(NULL, CSIDL_LOCAL_APPDATA, NULL, 0, local)))
        strcpy(local, ".");
    snprintf(buf, n, "%s\\KATINET", local);
}

static int file_exists(const char *p) {
    DWORD a = GetFileAttributesA(p);
    return a != INVALID_FILE_ATTRIBUTES && !(a & FILE_ATTRIBUTE_DIRECTORY);
}

static void make_shortcut(const char *lnk, const char *target, const char *workdir) {
    IShellLinkA *sl = NULL;
    if (FAILED(CoCreateInstance(&CLSID_ShellLink, NULL, CLSCTX_INPROC_SERVER,
                                &IID_IShellLinkA, (void **)&sl))) return;
    sl->lpVtbl->SetPath(sl, target);
    sl->lpVtbl->SetWorkingDirectory(sl, workdir);
    sl->lpVtbl->SetDescription(sl, "KATINET - Katinternet (KATI) browser for KAT domains (testnet)");
    IPersistFile *pf = NULL;
    if (SUCCEEDED(sl->lpVtbl->QueryInterface(sl, &IID_IPersistFile, (void **)&pf))) {
        WCHAR wide[MAX_PATH];
        MultiByteToWideChar(CP_ACP, 0, lnk, -1, wide, MAX_PATH);
        pf->lpVtbl->Save(pf, wide, TRUE);
        pf->lpVtbl->Release(pf);
    }
    sl->lpVtbl->Release(sl);
}

static void shortcut_paths(char desktop[MAX_PATH], char startmenu[MAX_PATH]) {
    char dir[MAX_PATH];
    SHGetFolderPathA(NULL, CSIDL_DESKTOPDIRECTORY, NULL, 0, dir);
    snprintf(desktop, MAX_PATH, "%s\\KATINET.lnk", dir);
    SHGetFolderPathA(NULL, CSIDL_PROGRAMS, NULL, 0, dir);
    snprintf(startmenu, MAX_PATH, "%s\\KATINET.lnk", dir);
}

static int do_install(void) {
    char dir[MAX_PATH], exe[MAX_PATH], self[MAX_PATH];
    install_dir(dir, sizeof dir);
    snprintf(exe, sizeof exe, "%s\\KATINET.exe", dir);
    GetModuleFileNameA(NULL, self, MAX_PATH);
    CreateDirectoryA(dir, NULL);
    if (_stricmp(self, exe) != 0 && !CopyFileA(self, exe, FALSE)) {
        printf("Install failed: could not copy to %s (error %lu)\n", exe, GetLastError());
        return 1;
    }
    CoInitialize(NULL);
    char desktop[MAX_PATH], startmenu[MAX_PATH];
    shortcut_paths(desktop, startmenu);
    make_shortcut(desktop, exe, dir);
    make_shortcut(startmenu, exe, dir);
    CoUninitialize();
    HKEY key;
    if (RegCreateKeyExA(HKEY_CURRENT_USER,
            "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\KATINET",
            0, NULL, 0, KEY_WRITE, NULL, &key, NULL) == ERROR_SUCCESS) {
        char cmd[MAX_PATH + 16];
        snprintf(cmd, sizeof cmd, "\"%s\" --uninstall", exe);
        RegSetValueExA(key, "DisplayName", 0, REG_SZ,
                       (BYTE *)"KATINET (Katinternet browser, testnet)", 40);
        RegSetValueExA(key, "DisplayVersion", 0, REG_SZ,
                       (BYTE *)KATINET_VERSION, sizeof KATINET_VERSION);
        RegSetValueExA(key, "Publisher", 0, REG_SZ, (BYTE *)"RTBNXH", 7);
        RegSetValueExA(key, "UninstallString", 0, REG_SZ, (BYTE *)cmd, strlen(cmd) + 1);
        RegSetValueExA(key, "InstallLocation", 0, REG_SZ, (BYTE *)dir, strlen(dir) + 1);
        RegCloseKey(key);
    }
    printf("KATINET %s installed to %s\n", KATINET_VERSION, dir);
    printf("Desktop + Start Menu shortcuts created. Launching...\n");
    ShellExecuteA(NULL, "open", exe, "--serve", dir, SW_SHOWNORMAL);
    return 0;
}

static int do_uninstall(void) {
    char dir[MAX_PATH], exe[MAX_PATH], desktop[MAX_PATH], startmenu[MAX_PATH];
    install_dir(dir, sizeof dir);
    snprintf(exe, sizeof exe, "%s\\KATINET.exe", dir);
    shortcut_paths(desktop, startmenu);
    DeleteFileA(desktop);
    DeleteFileA(startmenu);
    RegDeleteKeyA(HKEY_CURRENT_USER,
        "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\KATINET");
    /* Wallet vaults live in the browser's localStorage for the 127.0.0.1
       origin, not in the install dir; uninstall does not touch them. */
    char cmd[MAX_PATH * 2];
    snprintf(cmd, sizeof cmd,
        "cmd /c ping 127.0.0.1 -n 3 >nul & del /q \"%s\" & rmdir \"%s\"", exe, dir);
    WinExec(cmd, SW_HIDE);
    printf("KATINET uninstalled. (Browser wallet data was left untouched.)\n");
    return 0;
}

/* ------------------------------------------------------------ server */
static void send_all(SOCKET s, const char *data, size_t len) {
    while (len > 0) {
        int n = send(s, data, (int)len, 0);
        if (n <= 0) return;
        data += n; len -= (size_t)n;
    }
}

static void respond(SOCKET s, int status, const char *ctype,
                    const unsigned char *body, size_t len) {
    char head[512];
    int hn = snprintf(head, sizeof head,
        "HTTP/1.1 %d %s\r\nContent-Type: %s\r\nContent-Length: %zu\r\n"
        "Cache-Control: no-store\r\nConnection: close\r\n\r\n",
        status, status == 200 ? "OK" : "Error", ctype, len);
    send_all(s, head, (size_t)hn);
    if (len) send_all(s, (const char *)body, len);
}

/* Proxy one request to a fixed gateway host over HTTPS (WinHTTP). */
static void proxy_gateway(SOCKET s, int gw, const char *method,
                          const char *path, const char *body, size_t body_len,
                          const char *content_type) {
    WCHAR host[128], wpath[4096];
    MultiByteToWideChar(CP_ACP, 0, GATEWAY_HOSTS[gw], -1, host, 128);
    MultiByteToWideChar(CP_ACP, 0, path, -1, wpath, 4096);
    HINTERNET ses = WinHttpOpen(L"KATINET/" KATINET_VERSION,
        WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, NULL, NULL, 0);
    if (!ses) { respond(s, 502, "text/plain", (BYTE *)"proxy error", 11); return; }
    WinHttpSetTimeouts(ses, 5000, 5000, 10000, 15000);
    HINTERNET conn = WinHttpConnect(ses, host, INTERNET_DEFAULT_HTTPS_PORT, 0);
    WCHAR wmethod[16];
    MultiByteToWideChar(CP_ACP, 0, method, -1, wmethod, 16);
    HINTERNET req = conn ? WinHttpOpenRequest(conn, wmethod, wpath, NULL,
        WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES, WINHTTP_FLAG_SECURE) : NULL;
    if (!req) {
        respond(s, 502, "text/plain", (BYTE *)"gateway unreachable", 19);
        if (conn) WinHttpCloseHandle(conn);
        WinHttpCloseHandle(ses);
        return;
    }
    WCHAR headers[256] = L"";
    if (content_type && *content_type) {
        char h[256];
        snprintf(h, sizeof h, "Content-Type: %s", content_type);
        MultiByteToWideChar(CP_ACP, 0, h, -1, headers, 256);
    }
    BOOL ok = WinHttpSendRequest(req, headers[0] ? headers : WINHTTP_NO_ADDITIONAL_HEADERS,
        headers[0] ? (DWORD)-1 : 0,
        body_len ? (LPVOID)body : WINHTTP_NO_REQUEST_DATA,
        (DWORD)body_len, (DWORD)body_len, 0) && WinHttpReceiveResponse(req, NULL);
    if (!ok) {
        respond(s, 502, "text/plain", (BYTE *)"gateway unreachable", 19);
        WinHttpCloseHandle(req); WinHttpCloseHandle(conn); WinHttpCloseHandle(ses);
        return;
    }
    DWORD status = 502, sz = sizeof status;
    WinHttpQueryHeaders(req, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                        NULL, &status, &sz, NULL);
    WCHAR wct[256]; DWORD ctsz = sizeof wct;
    char ct[256] = "application/json";
    if (WinHttpQueryHeaders(req, WINHTTP_QUERY_CONTENT_TYPE, NULL, wct, &ctsz, NULL))
        WideCharToMultiByte(CP_ACP, 0, wct, -1, ct, sizeof ct, NULL, NULL);
    /* Buffer the (small) gateway response, then send with Content-Length. */
    size_t cap = 1 << 20, len = 0;
    char *buf = malloc(cap);
    DWORD avail = 0;
    while (WinHttpQueryDataAvailable(req, &avail) && avail > 0) {
        if (len + avail > cap) { cap = (len + avail) * 2; buf = realloc(buf, cap); }
        DWORD read = 0;
        if (!WinHttpReadData(req, buf + len, avail, &read) || read == 0) break;
        len += read;
    }
    respond(s, (int)status, ct, (BYTE *)buf, len);
    free(buf);
    WinHttpCloseHandle(req); WinHttpCloseHandle(conn); WinHttpCloseHandle(ses);
}


/* ------------------------------------------------ KAT App Node add-on
 * Ivan spec 2026-12-29: local katd node + wallet datastore OFF by default,
 * strict opt-in from KATINET Settings, never auto-start. Storage targets:
 * desktop (%LOCALAPPDATA%\KATINET\node), USB flash drive (portable —
 * everything inside the drive folder, zero host-PC leftovers), external
 * drive (full/archive). Preference + path persist in kati-node-config.json
 * beside the launch location (the EXE folder). Toggle-off, Safe eject and
 * closing this console flush + stop katd cleanly (RPC stop via cookie,
 * wait, TerminateProcess only as last resort).
 * Trusted katd.exe only (Ivan / KAT Portable): never downloaded, none
 * bundled — runnable node source stays closed until Block 1. Looked for
 * beside KATINET.exe, in the storage folder, then PATH. RPC localhost-only,
 * listen=0, mining off, chain=test. */
static char g_cfg_target[16] = "desktop";
static char g_cfg_path[MAX_PATH] = "";
static int g_cfg_enabled = 0;        /* saved preference */
static int g_cfg_limit_gb = 0;
static int g_session_enabled = 0;    /* this launch only: never auto-start */
static HANDLE g_node_proc = NULL;
static char g_node_error[512] = "";
static CRITICAL_SECTION g_node_lock;
static int g_node_lock_init = 0;

static void node_lock(void) {
    if (!g_node_lock_init) { InitializeCriticalSection(&g_node_lock); g_node_lock_init = 1; }
    EnterCriticalSection(&g_node_lock);
}
static void node_unlock(void) { LeaveCriticalSection(&g_node_lock); }

static void exe_dir(char *buf, size_t n) {
    GetModuleFileNameA(NULL, buf, (DWORD)n);
    char *slash = strrchr(buf, '\\');
    if (slash) *slash = 0;
}
static void config_path(char *buf, size_t n) {
    char dir[MAX_PATH]; exe_dir(dir, sizeof dir);
    snprintf(buf, n, "%s\\kati-node-config.json", dir);
}
static void json_escape(const char *in, char *out, size_t n) {
    size_t o = 0;
    for (size_t i = 0; in[i] && o + 3 < n; i++) {
        if (in[i] == '\\' || in[i] == '"') { out[o++] = '\\'; out[o++] = in[i]; }
        else if ((unsigned char)in[i] < 0x20) { out[o++] = ' '; }
        else out[o++] = in[i];
    }
    out[o] = 0;
}
/* tiny field extractors for our own config / request JSON */
static int json_bool(const char *js, const char *key, int dflt) {
    char pat[64]; snprintf(pat, sizeof pat, "\"%s\"", key);
    const char *p = strstr(js, pat); if (!p) return dflt;
    p = strchr(p + strlen(pat), ':'); if (!p) return dflt;
    while (*++p == ' ' || *p == '\t') {}
    if (strncmp(p, "true", 4) == 0) return 1;
    if (strncmp(p, "false", 5) == 0) return 0;
    return dflt;
}
static int json_int(const char *js, const char *key, int dflt) {
    char pat[64]; snprintf(pat, sizeof pat, "\"%s\"", key);
    const char *p = strstr(js, pat); if (!p) return dflt;
    p = strchr(p + strlen(pat), ':'); if (!p) return dflt;
    return atoi(p + 1);
}
static void json_str(const char *js, const char *key, char *out, size_t n) {
    out[0] = 0;
    char pat[64]; snprintf(pat, sizeof pat, "\"%s\"", key);
    const char *p = strstr(js, pat); if (!p) return;
    p = strchr(p + strlen(pat), ':'); if (!p) return;
    p = strchr(p, '"'); if (!p) return;
    size_t o = 0;
    for (p++; *p && *p != '"' && o + 1 < n; p++) {
        if (*p == '\\' && p[1]) p++;
        out[o++] = *p;
    }
    out[o] = 0;
}
static void node_load_config(void) {
    char path[MAX_PATH]; config_path(path, sizeof path);
    FILE *f = fopen(path, "rb");
    if (!f) return;                  /* fresh install: OFF by default */
    char buf[4096] = {0};
    fread(buf, 1, sizeof buf - 1, f); fclose(f);
    g_cfg_enabled = json_bool(buf, "enabled", 0);
    json_str(buf, "storageTarget", g_cfg_target, sizeof g_cfg_target);
    if (strcmp(g_cfg_target, "usb") && strcmp(g_cfg_target, "external"))
        strcpy(g_cfg_target, "desktop");
    json_str(buf, "storagePath", g_cfg_path, sizeof g_cfg_path);
    g_cfg_limit_gb = json_int(buf, "diskLimitGB", 0);
    if (g_cfg_limit_gb < 0) g_cfg_limit_gb = 0;
    /* Strict opt-in: saved enabled=true never auto-starts this launch. */
    g_session_enabled = 0;
}
static void node_save_config(void) {
    char path[MAX_PATH], tmp[MAX_PATH], esc[MAX_PATH * 2];
    config_path(path, sizeof path);
    snprintf(tmp, sizeof tmp, "%s.tmp", path);
    json_escape(g_cfg_path, esc, sizeof esc);
    FILE *f = fopen(tmp, "wb"); if (!f) return;
    fprintf(f, "{\n  \"enabled\": %s,\n  \"storageTarget\": \"%s\",\n"
               "  \"storagePath\": \"%s\",\n  \"diskLimitGB\": %d\n}\n",
            g_cfg_enabled ? "true" : "false", g_cfg_target, esc, g_cfg_limit_gb);
    fclose(f);
    MoveFileExA(tmp, path, MOVEFILE_REPLACE_EXISTING);
}
static void storage_dir(char *buf, size_t n) {
    if (g_cfg_path[0]) { snprintf(buf, n, "%s", g_cfg_path); return; }
    if (strcmp(g_cfg_target, "desktop") == 0) {
        char dir[MAX_PATH]; install_dir(dir, sizeof dir);
        snprintf(buf, n, "%s\\node", dir);
    } else {
        char dir[MAX_PATH]; exe_dir(dir, sizeof dir);
        snprintf(buf, n, "%s\\%s", dir,
                 strcmp(g_cfg_target, "usb") == 0 ? "KATINET-Portable" : "KATINET-Node");
    }
}
static int find_katd(char *buf, size_t n) {
    char dir[MAX_PATH], storage[MAX_PATH];
    exe_dir(dir, sizeof dir); storage_dir(storage, sizeof storage);
    snprintf(buf, n, "%s\\katd.exe", dir);
    if (file_exists(buf)) return 1;
    snprintf(buf, n, "%s\\katd.exe", storage);
    if (file_exists(buf)) return 1;
    return SearchPathA(NULL, "katd.exe", NULL, (DWORD)n, buf, NULL) > 0;
}
static unsigned long long dir_size(const char *path) {
    char pat[MAX_PATH]; snprintf(pat, sizeof pat, "%s\\*", path);
    WIN32_FIND_DATAA fd; HANDLE h = FindFirstFileA(pat, &fd);
    if (h == INVALID_HANDLE_VALUE) return 0;
    unsigned long long total = 0;
    do {
        if (!strcmp(fd.cFileName, ".") || !strcmp(fd.cFileName, "..")) continue;
        char child[MAX_PATH];
        snprintf(child, sizeof child, "%s\\%s", path, fd.cFileName);
        if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) total += dir_size(child);
        else total += ((unsigned long long)fd.nFileSizeHigh << 32) | fd.nFileSizeLow;
    } while (FindNextFileA(h, &fd));
    FindClose(h);
    return total;
}
static void mkdirs(const char *path) {
    char buf[MAX_PATH]; snprintf(buf, sizeof buf, "%s", path);
    for (char *p = buf + 3; *p; p++)
        if (*p == '\\') { *p = 0; CreateDirectoryA(buf, NULL); *p = '\\'; }
    CreateDirectoryA(buf, NULL);
}
/* base64 for RPC cookie auth */
static void b64(const char *in, char *out, size_t n) {
    static const char *T = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    size_t len = strlen(in), o = 0;
    for (size_t i = 0; i < len && o + 5 < n; i += 3) {
        int rem = (int)(len - i); if (rem > 3) rem = 3;
        unsigned v = (unsigned char)in[i] << 16;
        if (rem > 1) v |= (unsigned char)in[i + 1] << 8;
        if (rem > 2) v |= (unsigned char)in[i + 2];
        out[o++] = T[(v >> 18) & 63]; out[o++] = T[(v >> 12) & 63];
        out[o++] = rem > 1 ? T[(v >> 6) & 63] : '=';
        out[o++] = rem > 2 ? T[v & 63] : '=';
    }
    out[o] = 0;
}
/* POST one JSON-RPC call to the local katd; returns malloc'd body or NULL. */
static char *node_rpc(const char *method) {
    char storage[MAX_PATH], cookie_path[MAX_PATH], cookie[256] = "";
    storage_dir(storage, sizeof storage);
    const char *subs[3] = {"testnet3", "test", ""};
    for (int i = 0; i < 3 && !cookie[0]; i++) {
        if (subs[i][0]) snprintf(cookie_path, sizeof cookie_path,
                                 "%s\\kat-node-data\\%s\\.cookie", storage, subs[i]);
        else snprintf(cookie_path, sizeof cookie_path,
                      "%s\\kat-node-data\\.cookie", storage);
        FILE *f = fopen(cookie_path, "rb");
        if (f) { if (!fgets(cookie, sizeof cookie, f)) cookie[0] = 0; fclose(f); }
    }
    cookie[strcspn(cookie, "\r\n")] = 0;
    if (!cookie[0]) return NULL;
    char auth[512]; b64(cookie, auth, sizeof auth);
    SOCKET s = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (s == INVALID_SOCKET) return NULL;
    struct sockaddr_in a = {0};
    a.sin_family = AF_INET; a.sin_port = htons(19332);
    a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    DWORD tv = 3000;
    setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, (char *)&tv, sizeof tv);
    setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, (char *)&tv, sizeof tv);
    if (connect(s, (struct sockaddr *)&a, sizeof a) != 0) { closesocket(s); return NULL; }
    char body[256], req[1024];
    int bl = snprintf(body, sizeof body,
        "{\"jsonrpc\":\"1.0\",\"id\":\"katinet\",\"method\":\"%s\",\"params\":[]}", method);
    int rl = snprintf(req, sizeof req,
        "POST / HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n"
        "Authorization: Basic %s\r\nContent-Length: %d\r\nConnection: close\r\n\r\n%s",
        auth, bl, body);
    send(s, req, rl, 0);
    char *resp = malloc(65536); int total = 0, got;
    while (total < 65535 && (got = recv(s, resp + total, 65535 - total, 0)) > 0)
        total += got;
    resp[total] = 0;
    closesocket(s);
    if (total == 0) { free(resp); return NULL; }
    return resp;
}
static int node_running(void) {
    if (!g_node_proc) return 0;
    DWORD code = 0;
    if (GetExitCodeProcess(g_node_proc, &code) && code != STILL_ACTIVE) {
        CloseHandle(g_node_proc); g_node_proc = NULL; return 0;
    }
    return 1;
}
static int node_start(void) {
    char katd[MAX_PATH], storage[MAX_PATH], datadir[MAX_PATH];
    if (!find_katd(katd, sizeof katd)) {
        snprintf(g_node_error, sizeof g_node_error,
            "Trusted katd.exe not found. Place katd.exe from Ivan / KAT Portable "
            "beside KATINET.exe or in the storage folder, then toggle on again. "
            "KATINET never downloads a node binary.");
        return 0;
    }
    storage_dir(storage, sizeof storage);
    snprintf(datadir, sizeof datadir, "%s\\kat-node-data", storage);
    mkdirs(datadir);
    char wallet[MAX_PATH]; snprintf(wallet, sizeof wallet, "%s\\wallet", storage);
    mkdirs(wallet);
    char conf[MAX_PATH]; snprintf(conf, sizeof conf, "%s\\kat.conf", datadir);
    if (!file_exists(conf)) {
        FILE *f = fopen(conf, "wb");
        if (f) {
            fputs("# KAT testnet node (KATINET add-on) - testnet coins have no value\n"
                  "addnode=testnet-seed.8ie8ieengine.xyz:19333\nlisten=0\n"
                  "rpcbind=127.0.0.1\nrpcallowip=127.0.0.1\n"
                  "# mining opt-in, off by default\n", f);
            fclose(f);
        }
    }
    char cmd[4096];
    snprintf(cmd, sizeof cmd,
        "\"%s\" -chain=test -datadir=\"%s\" "
        "-addnode=testnet-seed.8ie8ieengine.xyz:19333 -listen=0 "
        "-rpcbind=127.0.0.1 -rpcallowip=127.0.0.1 -rpcport=19332%s",
        katd, datadir, "");
    if (g_cfg_limit_gb > 0) {
        char prune[64];
        int mb = g_cfg_limit_gb * 1024; if (mb < 550) mb = 550;
        snprintf(prune, sizeof prune, " -prune=%d", mb);
        strncat(cmd, prune, sizeof cmd - strlen(cmd) - 1);
    }
    char logpath[MAX_PATH]; snprintf(logpath, sizeof logpath, "%s\\katd.log", storage);
    SECURITY_ATTRIBUTES sa = {sizeof sa, NULL, TRUE};
    HANDLE log = CreateFileA(logpath, FILE_APPEND_DATA, FILE_SHARE_READ, &sa,
                             OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    STARTUPINFOA si = {0}; si.cb = sizeof si;
    si.dwFlags = STARTF_USESTDHANDLES;
    si.hStdOutput = log; si.hStdError = log; si.hStdInput = GetStdHandle(STD_INPUT_HANDLE);
    PROCESS_INFORMATION pi = {0};
    BOOL ok = CreateProcessA(NULL, cmd, NULL, NULL, TRUE, CREATE_NO_WINDOW,
                             NULL, storage, &si, &pi);
    if (log != INVALID_HANDLE_VALUE) CloseHandle(log);
    if (!ok) {
        snprintf(g_node_error, sizeof g_node_error,
                 "Could not start katd.exe (error %lu).", GetLastError());
        return 0;
    }
    CloseHandle(pi.hThread);
    g_node_proc = pi.hProcess;
    g_node_error[0] = 0;
    return 1;
}
static int node_stop(void) {
    g_session_enabled = 0;
    g_node_error[0] = 0;
    if (!node_running()) return 1;
    char *r = node_rpc("stop"); if (r) free(r);   /* flush + clean shutdown */
    if (WaitForSingleObject(g_node_proc, 20000) == WAIT_OBJECT_0) {
        CloseHandle(g_node_proc); g_node_proc = NULL; return 1;
    }
    TerminateProcess(g_node_proc, 0);              /* last resort only */
    int ok = WaitForSingleObject(g_node_proc, 5000) == WAIT_OBJECT_0;
    CloseHandle(g_node_proc); g_node_proc = NULL;
    return ok;
}
static BOOL WINAPI node_console_handler(DWORD type) {
    if (type == CTRL_CLOSE_EVENT || type == CTRL_C_EVENT || type == CTRL_BREAK_EVENT) {
        node_lock(); node_stop(); node_unlock();
    }
    return FALSE;
}
static void node_status_json(char *out, size_t n, const char *message_override) {
    char storage[MAX_PATH], cfgpath[MAX_PATH], katd[MAX_PATH];
    storage_dir(storage, sizeof storage);
    config_path(cfgpath, sizeof cfgpath);
    int katd_found = find_katd(katd, sizeof katd);
    int running = node_running();
    long height = -1, peers = -1;
    const char *state;
    if (running) {
        char *info = node_rpc("getblockchaininfo");
        if (info) {
            const char *b = strstr(info, "\"blocks\"");
            if (b) height = atol(strchr(b, ':') + 1);
            state = strstr(info, "\"initialblockdownload\":true") ||
                    strstr(info, "\"initialblockdownload\": true")
                    ? "syncing" : "active";
            free(info);
            char *net = node_rpc("getnetworkinfo");
            if (net) {
                const char *c = strstr(net, "\"connections\"");
                if (c) peers = atol(strchr(c, ':') + 1);
                free(net);
            }
        } else state = "connecting";
    } else if (g_session_enabled || (g_cfg_enabled && g_node_error[0])) state = "error";
    else state = "disabled";
    const char *message = message_override;
    if (!message) {
        if (!strcmp(state, "disabled"))
            message = "Disabled (Default) - node is off. Toggle on in Settings to start it.";
        else if (!strcmp(state, "connecting"))
            message = "Connecting - katd started, waiting for RPC...";
        else if (!strcmp(state, "syncing")) message = "Syncing the KAT testnet chain...";
        else if (!strcmp(state, "active"))
            message = "Active - local node synced. RPC localhost-only.";
        else message = g_node_error[0] ? g_node_error : "Node is not running.";
    }
    ULARGE_INTEGER free_bytes = {0};
    char root[4] = {storage[0], ':', '\\', 0};
    GetDiskFreeSpaceExA(root, &free_bytes, NULL, NULL);
    /* drives: removable = USB, fixed = external candidate */
    char drives[4096] = ""; size_t doff = 0;
    char drive_list[512] = {0};
    GetLogicalDriveStringsA(sizeof drive_list - 1, drive_list);
    for (char *d = drive_list; *d; d += strlen(d) + 1) {
        UINT type = GetDriveTypeA(d);
        if (type != DRIVE_REMOVABLE && type != DRIVE_FIXED) continue;
        ULARGE_INTEGER df = {0};
        GetDiskFreeSpaceExA(d, &df, NULL, NULL);
        char esc_root[16]; json_escape(d, esc_root, sizeof esc_root);
        doff += snprintf(drives + doff, sizeof drives - doff,
            "%s{\"path\":\"%s\",\"label\":\"%s\",\"kind\":\"%s\","
            "\"freeBytes\":%llu,\"suggestedPath\":\"%sKATINET-Portable\"}",
            doff ? "," : "", esc_root, type == DRIVE_REMOVABLE ? "USB drive" : "Fixed drive",
            type == DRIVE_REMOVABLE ? "usb" : "external",
            (unsigned long long)df.QuadPart, esc_root);
        if (doff > sizeof drives - 512) break;
    }
    char esc_storage[MAX_PATH * 2], esc_custom[MAX_PATH * 2],
         esc_cfg[MAX_PATH * 2], esc_katd[MAX_PATH * 2], esc_msg[1024];
    json_escape(storage, esc_storage, sizeof esc_storage);
    json_escape(g_cfg_path, esc_custom, sizeof esc_custom);
    json_escape(cfgpath, esc_cfg, sizeof esc_cfg);
    json_escape(katd_found ? katd : "", esc_katd, sizeof esc_katd);
    json_escape(message, esc_msg, sizeof esc_msg);
    snprintf(out, n,
        "{\"ok\":true,\"platform\":\"windows\",\"available\":true,"
        "\"enabled\":%s,\"status\":\"%s\",\"message\":\"%s\","
        "\"storageTarget\":\"%s\",\"storagePath\":\"%s\","
        "\"customStoragePath\":\"%s\",\"diskLimitGB\":%d,"
        "\"diskUsedBytes\":%llu,\"diskFreeBytes\":%llu,"
        "\"drives\":[%s],\"katdFound\":%s,\"katdPath\":%s%s%s,"
        "\"configPath\":\"%s\",\"portable\":%s,"
        "\"height\":%s,\"peers\":%s}",
        (g_cfg_enabled && (running || !strcmp(state, "error"))) ? "true" : "false",
        state, esc_msg, g_cfg_target, esc_storage, esc_custom, g_cfg_limit_gb,
        dir_size(storage), (unsigned long long)free_bytes.QuadPart, drives,
        katd_found ? "true" : "false",
        katd_found ? "\"" : "", katd_found ? esc_katd : "null", katd_found ? "\"" : "",
        esc_cfg,
        strcmp(g_cfg_target, "desktop") ? "true" : "false",
        height >= 0 ? (char[32]){0} : "null", peers >= 0 ? (char[32]){0} : "null");
    /* height/peers numbers patched in (snprintf %s trick above leaves gaps) */
    if (height >= 0 || peers >= 0) {
        char hbuf[32], pbuf[32];
        if (height >= 0) snprintf(hbuf, sizeof hbuf, "%ld", height); else strcpy(hbuf, "null");
        if (peers >= 0) snprintf(pbuf, sizeof pbuf, "%ld", peers); else strcpy(pbuf, "null");
        char *hp = strstr(out, "\"height\":,\"peers\":");
        if (hp) {
            char tail[128];
            snprintf(tail, sizeof tail, "\"height\":%s,\"peers\":%s}", hbuf, pbuf);
            strcpy(hp, tail);
        }
    }
}
static void respond_json(SOCKET s, int status, const char *body) {
    respond(s, status, "application/json", (const unsigned char *)body, strlen(body));
}
static int header_has(const char *buf, const char *name, const char *value) {
    /* case-insensitive "Name: value" search in the header block */
    size_t nl = strlen(name), vl = strlen(value);
    for (const char *p = buf; *p; p++) {
        if (_strnicmp(p, name, nl) == 0 && p[nl] == ':') {
            const char *v = p + nl + 1;
            while (*v == ' ') v++;
            if (_strnicmp(v, value, vl) == 0) return 1;
        }
    }
    return 0;
}
static int local_request_ok(const char *buf, int require_header) {
    if (!header_has(buf, "Host", "127.0.0.1") && !header_has(buf, "Host", "localhost"))
        return 0;
    if (header_has(buf, "Origin", "http") &&
        !header_has(buf, "Origin", "http://127.0.0.1") &&
        !header_has(buf, "Origin", "http://localhost"))
        return 0;
    if (require_header && !header_has(buf, "X-KATINET-Local", "1")) return 0;
    return 1;
}
static void handle_node_route(SOCKET s, const char *method, const char *path,
                              const char *headers, const char *body) {
    char out[16384];
    if (strcmp(path, "/local/node/status") == 0 && strcmp(method, "GET") == 0) {
        if (!local_request_ok(headers, 1))
            return respond_json(s, 403, "{\"ok\":false,\"error\":\"local only\"}");
        node_lock(); node_status_json(out, sizeof out, NULL); node_unlock();
        return respond_json(s, 200, out);
    }
    if (strcmp(method, "POST") != 0)
        return respond_json(s, 405, "{\"ok\":false,\"error\":\"POST required\"}");
    int is_eject = strcmp(path, "/local/node/eject") == 0;
    if (!local_request_ok(headers, !is_eject))
        return respond_json(s, 403, "{\"ok\":false,\"error\":\"local only\"}");
    if (strcmp(path, "/local/node/config") == 0) {
        node_lock();
        int was_running = node_running();
        char old_target[16], old_path[MAX_PATH];
        strcpy(old_target, g_cfg_target); strcpy(old_path, g_cfg_path);
        int old_limit = g_cfg_limit_gb;
        g_cfg_enabled = json_bool(body, "enabled", 0);
        json_str(body, "storageTarget", g_cfg_target, sizeof g_cfg_target);
        if (strcmp(g_cfg_target, "usb") && strcmp(g_cfg_target, "external"))
            strcpy(g_cfg_target, "desktop");
        json_str(body, "storagePath", g_cfg_path, sizeof g_cfg_path);
        g_cfg_limit_gb = json_int(body, "diskLimitGB", 0);
        if (g_cfg_limit_gb < 0) g_cfg_limit_gb = 0;
        int changed = strcmp(old_target, g_cfg_target) || strcmp(old_path, g_cfg_path)
                      || old_limit != g_cfg_limit_gb;
        if (was_running && (!g_cfg_enabled || changed)) { node_stop(); was_running = 0; }
        node_save_config();
        if (g_cfg_enabled && !was_running) g_session_enabled = node_start();
        if (!g_cfg_enabled) { g_session_enabled = 0; g_node_error[0] = 0; }
        node_status_json(out, sizeof out, NULL);
        node_unlock();
        return respond_json(s, 200, out);
    }
    if (is_eject) {
        node_lock();
        int ok = node_stop();
        node_status_json(out, sizeof out, ok
            ? "Node flushed and stopped. Safe to eject the drive."
            : "Node stop timed out - wait before ejecting.");
        node_unlock();
        return respond_json(s, 200, out);
    }
    if (strcmp(path, "/local/node/pick-folder") == 0) {
        CoInitialize(NULL);
        BROWSEINFOA bi = {0};
        char picked[MAX_PATH] = "";
        bi.lpszTitle = "Select KAT node storage folder (USB / external drive)";
        bi.ulFlags = BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE;
        LPITEMIDLIST idl = SHBrowseForFolderA(&bi);
        int got = idl && SHGetPathFromIDListA(idl, picked);
        if (idl) CoTaskMemFree(idl);
        CoUninitialize();
        if (!got)
            return respond_json(s, 400, "{\"ok\":false,\"error\":\"picker cancelled\"}");
        char root[4] = {picked[0], ':', '\\', 0};
        const char *kind = GetDriveTypeA(root) == DRIVE_REMOVABLE ? "usb" : "external";
        char esc[MAX_PATH * 2]; json_escape(picked, esc, sizeof esc);
        snprintf(out, sizeof out, "{\"ok\":true,\"path\":\"%s\",\"kind\":\"%s\"}", esc, kind);
        return respond_json(s, 200, out);
    }
    respond_json(s, 404, "{\"ok\":false,\"error\":\"unknown local node route\"}");
}


static DWORD WINAPI handle_client(LPVOID arg) {
    SOCKET s = (SOCKET)(UINT_PTR)arg;
    static char req[65536];
    /* Per-thread buffer (the static above is only a size reference). */
    char *buf = malloc(sizeof req);
    int total = 0;
    while (total < (int)sizeof req - 1) {
        int n = recv(s, buf + total, (int)sizeof req - 1 - total, 0);
        if (n <= 0) break;
        total += n;
        buf[total] = 0;
        char *hdr_end = strstr(buf, "\r\n\r\n");
        if (hdr_end) {
            const char *cl = strstr(buf, "Content-Length:");
            long want = cl ? atol(cl + 15) : 0;
            if (total - (int)(hdr_end + 4 - buf) >= want) break;
        }
    }
    if (total <= 0) { free(buf); closesocket(s); return 0; }
    buf[total] = 0;
    char method[16] = "", path[4096] = "";
    sscanf(buf, "%15s %4095s", method, path);
    char *hdr_end = strstr(buf, "\r\n\r\n");
    const char *body = hdr_end ? hdr_end + 4 : "";
    size_t body_len = hdr_end ? (size_t)(total - (hdr_end + 4 - buf)) : 0;
    char ctype[128] = "";
    const char *ct = strstr(buf, "Content-Type:");
    if (ct) sscanf(ct + 13, " %127[^\r\n]", ctype);

    if (strncmp(path, "/local/node/", 12) == 0)
        handle_node_route(s, method, path, buf, body);
    else if (strcmp(path, "/") == 0 || strcmp(path, "/index.html") == 0)
        respond(s, 200, "text/html; charset=utf-8", INDEX_HTML, INDEX_HTML_LEN);
    else if (strcmp(path, "/wallet.js") == 0)
        respond(s, 200, "text/javascript; charset=utf-8", WALLET_JS, WALLET_JS_LEN);
    else if (strcmp(path, "/extensions.js") == 0)
        respond(s, 200, "text/javascript; charset=utf-8", EXTENSIONS_JS, EXTENSIONS_JS_LEN);
    else if (strncmp(path, "/gw/gateway", 11) == 0 && path[11] >= '1' && path[11] <= '3'
             && path[12] == '/')
        proxy_gateway(s, path[11] - '1', method, path + 12, body, body_len, ctype);
    else
        respond(s, 404, "text/plain", (BYTE *)"not found", 9);
    free(buf);
    closesocket(s);
    return 0;
}

static int do_serve(void) {
    WSADATA wsa;
    WSAStartup(MAKEWORD(2, 2), &wsa);
    SOCKET srv = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    struct sockaddr_in addr = {0};
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);   /* 127.0.0.1 only */
    int port = PREFERRED_PORT;
    for (;;) {
        addr.sin_port = htons((u_short)port);
        if (bind(srv, (struct sockaddr *)&addr, sizeof addr) == 0) break;
        if (port == 0) { printf("Could not bind a local port.\n"); return 1; }
        port = 0;  /* fall back to an ephemeral port */
    }
    listen(srv, 16);
    int alen = sizeof addr;
    getsockname(srv, (struct sockaddr *)&addr, &alen);
    port = ntohs(addr.sin_port);
    char url[128];
    snprintf(url, sizeof url, "http://127.0.0.1:%d/", port);
    node_load_config();
    SetConsoleCtrlHandler(node_console_handler, TRUE);
    printf("KATINET %s (testnet) running at %s\n", KATINET_VERSION, url);
    printf("KAT Local Node: OFF by default - enable it in Settings if you want it.\n");
    printf("Keep this window open while you browse. Close it to stop KATINET.\n");
    ShellExecuteA(NULL, "open", url, NULL, NULL, SW_SHOWNORMAL);
    for (;;) {
        SOCKET c = accept(srv, NULL, NULL);
        if (c == INVALID_SOCKET) continue;
        HANDLE t = CreateThread(NULL, 0, handle_client, (LPVOID)(UINT_PTR)c, 0, NULL);
        if (t) CloseHandle(t); else closesocket(c);
    }
}

int main(int argc, char **argv) {
    const char *arg = argc > 1 ? argv[1] : "";
    if (strcmp(arg, "--uninstall") == 0) return do_uninstall();
    if (strcmp(arg, "--serve") == 0 || strcmp(arg, "--portable") == 0) return do_serve();
    if (strcmp(arg, "--install") == 0) return do_install();
    /* No args: installed copy serves; a fresh download installs first. */
    char dir[MAX_PATH], exe[MAX_PATH], self[MAX_PATH];
    install_dir(dir, sizeof dir);
    snprintf(exe, sizeof exe, "%s\\KATINET.exe", dir);
    GetModuleFileNameA(NULL, self, MAX_PATH);
    if (_stricmp(self, exe) == 0) return do_serve();
    /* Portable mode: kati-node-config.json or katd.exe beside the EXE
       (e.g. on a USB drive) -> serve in place, zero host-PC leftovers,
       no install. Otherwise a fresh download installs first. */
    {
        char dir2[MAX_PATH], probe[MAX_PATH];
        exe_dir(dir2, sizeof dir2);
        snprintf(probe, sizeof probe, "%s\\kati-node-config.json", dir2);
        if (file_exists(probe)) return do_serve();
        snprintf(probe, sizeof probe, "%s\\katd.exe", dir2);
        if (file_exists(probe)) return do_serve();
    }
    return do_install();
}
