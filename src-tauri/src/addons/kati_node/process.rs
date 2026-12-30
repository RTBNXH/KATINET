//! katd process lifecycle: trusted-local binary only, network-isolated
//! arguments, loopback RPC, clean-stop ladder.
//!
//! - No katd is bundled with KATINET and none is ever downloaded.
//!   Runnable node source stays closed until Ivan mines Block 1, so
//!   the only acceptable binary is a trusted local `katd` (Ivan /
//!   KAT Portable) placed inside the launch directory tree. PATH is
//!   deliberately NOT searched and symlinks escaping the launch
//!   directory are rejected, so IPC or a tampered config cannot point
//!   the shell at an arbitrary executable.
//! - Network isolation: chain=test locked, listen=0 (no inbound),
//!   discover=0, dnsseed=0, a single addnode seed peer, capped
//!   maxconnections, RPC bound to 127.0.0.1:8332 with
//!   rpcallowip=127.0.0.1 only. Mining is never enabled here.
//! - Port 8332 is preflighted: if anything already listens there
//!   (e.g. Bitcoin Core mainnet RPC, which defaults to 8332, or the
//!   existing KAT testnet tooling if reconfigured), start is refused
//!   instead of RPC-ing a daemon we did not spawn. After spawn, the
//!   cookie-authenticated `getblockchaininfo` chain must report
//!   "test" before the node is called Active; anything else stops
//!   our child again.

use super::config::{AppPaths, NodeConfig, CHAIN, RPC_BIND, RPC_PORT, SEED_PEER};
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

pub fn katd_file_name() -> &'static str {
    if cfg!(windows) {
        "katd.exe"
    } else {
        "katd"
    }
}

/// Locate a trusted local katd inside the launch directory tree:
/// `<launch>/katd[.exe]`, `<root>/katd[.exe]`, or
/// `<root>/node/katd[.exe]` (root = KATINET-Portable in portable
/// mode). Canonical-path containment rejects symlinks that escape
/// the launch directory — in installed mode the app-data root is
/// also allowed, since the user may place katd there.
pub fn find_katd(paths: &AppPaths) -> Option<PathBuf> {
    let launch_canon = paths.launch_dir.canonicalize().ok()?;
    let root_canon = paths.root.canonicalize().ok();
    let candidates = [
        paths.launch_dir.join(katd_file_name()),
        paths.root.join(katd_file_name()),
        paths.node_dir.join(katd_file_name()),
    ];
    for cand in candidates {
        if !cand.is_file() {
            continue;
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            match fs::metadata(&cand) {
                Ok(m) if m.permissions().mode() & 0o111 != 0 => {}
                _ => continue,
            }
        }
        if let Ok(canon) = cand.canonicalize() {
            if (canon.starts_with(&launch_canon)
                || root_canon.as_ref().map(|r| canon.starts_with(r)).unwrap_or(false))
                && canon
                    .file_name()
                    .map(|n| n.to_string_lossy() == katd_file_name())
                    .unwrap_or(false)
            {
                return Some(canon);
            }
        }
    }
    None
}

/// katd datadir: `<root>/node` (wallet datastore is `<root>/wallet`).
pub fn data_dir(paths: &AppPaths) -> PathBuf {
    paths.node_dir.clone()
}

/// Refuse to start when 127.0.0.1:8332 is already taken. Binding and
/// immediately dropping the listener is a check, not a reservation —
/// the post-spawn cookie + chain verification is the real guard.
pub fn rpc_port_free() -> Result<(), String> {
    match TcpListener::bind((RPC_BIND, RPC_PORT)) {
        Ok(listener) => {
            drop(listener);
            Ok(())
        }
        Err(e) => Err(format!(
            "{RPC_BIND}:{RPC_PORT} is already in use ({e}). Another daemon may be \
             listening there — Bitcoin Core mainnet RPC also defaults to 8332, and \
             existing KAT testnet tooling uses 19332. KATINET will not talk to a \
             daemon it did not start; stop the other process or free the port, \
             then try again."
        )),
    }
}

/// katd arguments. Standard Bitcoin-family options only (katd is a
/// Bitcoin Core fork); caps map to maxconnections / prune /
/// maxuploadtarget. Note on bandwidth: katd has no hard kbps
/// throttle, so the cap is enforced as a daily upload budget
/// (maxuploadtarget, MiB/day) derived from the kbps ceiling — an
/// honest approximation, labelled as such in the UI.
pub fn katd_args(config: &NodeConfig, datadir: &Path, wallet_dir: &Path) -> Vec<String> {
    let upload_mb_per_day =
        (u64::from(config.max_bandwidth_kbps) * 86_400 / 8 / 1024).max(1);
    vec![
        format!("-chain={CHAIN}"),
        format!("-datadir={}", datadir.display()),
        format!("-walletdir={}", wallet_dir.display()),
        "-server=1".to_string(),
        format!("-rpcbind={RPC_BIND}"),
        format!("-rpcallowip={RPC_BIND}"),
        format!("-rpcport={RPC_PORT}"),
        "-listen=0".to_string(),
        "-discover=0".to_string(),
        "-dnsseed=0".to_string(),
        format!("-addnode={SEED_PEER}"),
        format!("-maxconnections={}", config.max_peers),
        format!("-prune={}", config.max_storage_mb),
        format!("-maxuploadtarget={upload_mb_per_day}"),
    ]
}

/// Spawn katd with a cleared environment and launch-dir cwd/HOME so
/// even a misbehaving binary has nowhere else to write. Output goes
/// to `node/katd.log` inside the launch directory.
pub fn spawn_katd(
    katd: &Path,
    config: &NodeConfig,
    paths: &AppPaths,
) -> Result<Child, String> {
    let datadir = data_dir(paths);
    paths.ensure_layout()?;
    fs::create_dir_all(&datadir)
        .map_err(|e| format!("Cannot create {}: {e}", datadir.display()))?;
    let log = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(datadir.join("katd.log"))
        .map_err(|e| format!("Cannot open katd.log: {e}"))?;
    let log_err = log
        .try_clone()
        .map_err(|e| format!("Cannot clone katd.log handle: {e}"))?;

    let mut cmd = Command::new(katd);
    cmd.args(katd_args(config, &datadir, &paths.wallet_dir))
        .current_dir(&paths.root)
        .env_clear()
        .env("HOME", &paths.root)
        .stdin(Stdio::null())
        .stdout(Stdio::from(log))
        .stderr(Stdio::from(log_err));
    #[cfg(windows)]
    {
        // Windows system DLLs / sockets need SystemRoot even with a
        // cleared environment.
        if let Ok(root) = std::env::var("SystemRoot") {
            cmd.env("SystemRoot", root);
        }
    }
    cmd.spawn()
        .map_err(|e| format!("Could not start {}: {e}", katd.display()))
}

fn cookie(datadir: &Path) -> Option<String> {
    // Bitcoin-family testnet cookie locations.
    for cand in [
        datadir.join("testnet3").join(".cookie"),
        datadir.join("test").join(".cookie"),
        datadir.join(".cookie"),
    ] {
        if let Ok(text) = fs::read_to_string(&cand) {
            let text = text.trim().to_string();
            if !text.is_empty() {
                return Some(text);
            }
        }
    }
    None
}

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn base64_encode(input: &[u8]) -> String {
    let mut out = String::with_capacity((input.len() + 2) / 3 * 4);
    for chunk in input.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        out.push(B64[(b[0] >> 2) as usize] as char);
        out.push(B64[(((b[0] & 0x03) << 4) | (b[1] >> 4)) as usize] as char);
        out.push(if chunk.len() > 1 {
            B64[(((b[1] & 0x0f) << 2) | (b[2] >> 6)) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            B64[(b[2] & 0x3f) as usize] as char
        } else {
            '='
        });
    }
    out
}

/// One JSON-RPC call to OUR katd at 127.0.0.1:8332, cookie-authenticated.
/// Raw HTTP/1.1 over TcpStream — no HTTP client dependency, and the
/// destination is a compile-time loopback constant, never user input.
pub fn rpc_call(datadir: &Path, method: &str, timeout: Duration) -> Option<serde_json::Value> {
    let cookie = cookie(datadir)?;
    let body = serde_json::json!({
        "jsonrpc": "1.0", "id": "katinet", "method": method, "params": []
    })
    .to_string();
    let request = format!(
        "POST / HTTP/1.1\r\nHost: {RPC_BIND}:{RPC_PORT}\r\n\
         Content-Type: application/json\r\n\
         Authorization: Basic {}\r\n\
         Content-Length: {}\r\nConnection: close\r\n\r\n{}",
        base64_encode(cookie.as_bytes()),
        body.len(),
        body
    );
    let addr = format!("{RPC_BIND}:{RPC_PORT}").parse().ok()?;
    let mut stream = TcpStream::connect_timeout(&addr, timeout).ok()?;
    stream.set_read_timeout(Some(timeout)).ok()?;
    stream.set_write_timeout(Some(timeout)).ok()?;
    stream.write_all(request.as_bytes()).ok()?;
    let mut response = String::new();
    stream.read_to_string(&mut response).ok()?;
    let json_start = response.find("\r\n\r\n")? + 4;
    let value: serde_json::Value = serde_json::from_str(&response[json_start..]).ok()?;
    value.get("result").cloned()
}

/// Wait (bounded) for RPC to answer and confirm this is the KAT
/// testnet chain. Returns the reported height on success.
pub fn wait_for_testnet_rpc(datadir: &Path, child: &mut Child) -> Result<u64, String> {
    let deadline = Instant::now() + Duration::from_secs(30);
    loop {
        if let Ok(Some(status)) = child.try_wait() {
            return Err(format!(
                "katd exited during startup ({status}); see node/katd.log."
            ));
        }
        if let Some(info) = rpc_call(datadir, "getblockchaininfo", Duration::from_secs(2)) {
            let chain = info.get("chain").and_then(|v| v.as_str()).unwrap_or("");
            if chain != CHAIN {
                return Err(format!(
                    "Daemon on {RPC_BIND}:{RPC_PORT} reports chain \"{chain}\", not \
                     \"{CHAIN}\" — refusing to use it and stopping our child."
                ));
            }
            return Ok(info.get("blocks").and_then(|v| v.as_u64()).unwrap_or(0));
        }
        if Instant::now() >= deadline {
            return Err(
                "katd started but RPC did not answer within 30s; see node/katd.log."
                    .to_string(),
            );
        }
        std::thread::sleep(Duration::from_millis(500));
    }
}

fn wait_exit(child: &mut Child, timeout: Duration) -> bool {
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => return true,
            Ok(None) => {
                if Instant::now() >= deadline {
                    return false;
                }
                std::thread::sleep(Duration::from_millis(200));
            }
            Err(_) => return true,
        }
    }
}

/// Clean-stop ladder: RPC `stop` (flushes wallet + chain DB), wait,
/// SIGTERM (unix), wait, kill only as a last resort. Returns true
/// when the child is confirmed gone — the "safe to eject" signal
/// for portable/USB use.
pub fn stop_katd(child: &mut Child, datadir: &Path) -> bool {
    if matches!(child.try_wait(), Ok(Some(_))) {
        return true;
    }
    let _ = rpc_call(datadir, "stop", Duration::from_secs(5));
    if wait_exit(child, Duration::from_secs(20)) {
        return true;
    }
    #[cfg(unix)]
    {
        // SAFETY: child.id() is our own spawned process; SIGTERM is
        // the standard graceful-termination request.
        unsafe {
            libc::kill(child.id() as libc::pid_t, libc::SIGTERM);
        }
        if wait_exit(child, Duration::from_secs(10)) {
            return true;
        }
    }
    let _ = child.kill();
    wait_exit(child, Duration::from_secs(5))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn args_are_network_isolated_and_capped() {
        let cfg = NodeConfig::default();
        let args = katd_args(&cfg, Path::new("/launch/KATINET-Portable/node"), Path::new("/launch/KATINET-Portable/wallet"));
        for expected in [
            "-chain=test",
            "-rpcbind=127.0.0.1",
            "-rpcallowip=127.0.0.1",
            "-rpcport=8332",
            "-listen=0",
            "-discover=0",
            "-dnsseed=0",
            "-addnode=testnet-seed.8ie8ieengine.xyz:19333",
            "-maxconnections=8",
            "-prune=2048",
        ] {
            assert!(args.iter().any(|a| a == expected), "missing {expected}");
        }
        assert!(!args.iter().any(|a| a.contains("0.0.0.0")));
        assert!(!args.iter().any(|a| a.contains("mine") || a.contains("gen=")));
    }

    #[test]
    fn base64_matches_rfc4648_vectors() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"__cookie__:abc"), "X19jb29raWVfXzphYmM=");
    }

    #[test]
    fn missing_katd_is_not_found_and_never_downloaded() {
        let dir = std::env::temp_dir().join(format!("katinet-nokatd-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let paths = AppPaths::from_root(true, dir.clone(), dir.join("KATINET-Portable"));
        assert!(find_katd(&paths).is_none());
        let _ = fs::remove_dir_all(&dir);
    }
}
