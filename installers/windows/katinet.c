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

#define KATINET_VERSION "0.1.0"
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

    if (strcmp(path, "/") == 0 || strcmp(path, "/index.html") == 0)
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
    printf("KATINET %s (testnet) running at %s\n", KATINET_VERSION, url);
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
    if (strcmp(arg, "--serve") == 0) return do_serve();
    if (strcmp(arg, "--install") == 0) return do_install();
    /* No args: installed copy serves; a fresh download installs first. */
    char dir[MAX_PATH], exe[MAX_PATH], self[MAX_PATH];
    install_dir(dir, sizeof dir);
    snprintf(exe, sizeof exe, "%s\\KATINET.exe", dir);
    GetModuleFileNameA(NULL, self, MAX_PATH);
    if (_stricmp(self, exe) == 0) return do_serve();
    return do_install();
}
