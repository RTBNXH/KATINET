/**
 * LocalNodeSettings — KAT local-node add-on settings + consent modal.
 *
 * Talks to the Tauri v2 shell (src-tauri/src/addons/kati_node/mod.rs)
 * over IPC only: node_status / node_set_opt_in / node_start /
 * node_stop / node_eject. The Rust side enforces every rule (fail-closed config,
 * double gate, caps, loopback RPC, portable launch-dir storage);
 * this component's job is honest presentation:
 *
 * - OFF by default; flipping the toggle ON only opens the consent
 *   modal — no IPC enable happens until the user checks the box and
 *   confirms. Cancelling (button, backdrop, Escape) changes nothing.
 * - Confirm = node_set_opt_in(enabled + consent) then node_start().
 *   Both gates are re-checked in Rust; a saved "enabled" never
 *   auto-starts on launch, so after a restart this panel shows
 *   "opt-in required for this session" until the modal is confirmed
 *   again.
 * - Turning OFF stops katd cleanly and resets consent in Rust, so
 *   the next enable shows this modal again.
 *
 * Requires @tauri-apps/api (v2) in the frontend build. Outside the
 * desktop shell (plain web/PWA) invoke() rejects and the panel shows
 * an honest "desktop app only" state instead of a fake toggle.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";

export interface NodeStatus {
  enabled: boolean;
  consent_accepted: boolean;
  consent_version: number;
  session_opt_in: boolean;
  portable: boolean;
  running: boolean;
  status: "disabled" | "connecting" | "syncing" | "active" | "stopping" | "error";
  message: string;
  chain: string;
  testnet_only: boolean;
  rpc_bind: string;
  max_peers: number;
  max_bandwidth_kbps: number;
  max_storage_mb: number;
  storageTarget: string;
  storagePath: string;
  customStoragePath: string;
  diskLimitGB: number;
  diskUsedBytes: number;
  diskFreeBytes: number | null;
  launchDir: string;
  rootDir: string;
  configPath: string;
  katdFound: boolean;
  katdPath: string | null;
  height: number | null;
  peers: number | null;
  uptime_secs: number | null;
  last_error: string | null;
  config_error: string | null;
  registry_error: string | null;
}

export const NODE_CAPS = {
  maxPeers: 8,
  bandwidthKbps: 2048,
  storageMb: 2048,
  storageMbMin: 550,
} as const;

const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : lo;

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const styles: Record<string, CSSProperties> = {
  panel: {
    background: "#0a0a10",
    color: "#f2f2f5",
    border: "1px solid #2a2a35",
    borderRadius: 12,
    padding: 16,
    fontFamily: "system-ui, sans-serif",
    maxWidth: 640,
  },
  muted: { color: "#9a9aad", fontSize: 13, lineHeight: 1.5 },
  error: {
    background: "#2a0a10",
    border: "1px solid #e60028",
    borderRadius: 8,
    padding: "10px 12px",
    fontSize: 13,
    lineHeight: 1.5,
    margin: "10px 0",
  },
  warn: {
    background: "#241a05",
    border: "1px solid #b8860b",
    borderRadius: 8,
    padding: "10px 12px",
    fontSize: 13,
    lineHeight: 1.5,
    margin: "10px 0",
  },
  row: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    margin: "12px 0",
  },
  caps: { display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 },
  label: { display: "block", fontSize: 12, color: "#9a9aad", marginBottom: 4 },
  input: {
    width: "100%",
    boxSizing: "border-box",
    background: "#12121a",
    color: "#f2f2f5",
    border: "1px solid #2a2a35",
    borderRadius: 8,
    padding: "8px 10px",
  },
  primary: {
    background: "#e60028",
    color: "#fff",
    border: "none",
    borderRadius: 8,
    padding: "10px 16px",
    fontWeight: 700,
    cursor: "pointer",
  },
  ghost: {
    background: "transparent",
    color: "#00e5ff",
    border: "1px solid #00e5ff",
    borderRadius: 8,
    padding: "10px 16px",
    cursor: "pointer",
  },
  backdrop: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.72)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1000,
    padding: 16,
  },
  modal: {
    background: "#0d0d14",
    color: "#f2f2f5",
    border: "1px solid #e60028",
    borderRadius: 14,
    padding: 22,
    maxWidth: 560,
    maxHeight: "90vh",
    overflowY: "auto",
    fontFamily: "system-ui, sans-serif",
  },
};

export default function LocalNodeSettings() {
  const [status, setStatus] = useState<NodeStatus | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [maxPeers, setMaxPeers] = useState<number>(NODE_CAPS.maxPeers);
  const [bandwidthKbps, setBandwidthKbps] = useState<number>(NODE_CAPS.bandwidthKbps);
  const [storageMb, setStorageMb] = useState<number>(NODE_CAPS.storageMb);
  const checkboxRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      const s = await invoke<NodeStatus>("node_status");
      setStatus(s);
      setUnavailable(null);
      return s;
    } catch (e) {
      setUnavailable(errText(e));
      return null;
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Keep the cap inputs in sync with the persisted config while the
  // modal is closed; while it is open the user is editing them.
  useEffect(() => {
    if (status && !modalOpen) {
      setMaxPeers(status.max_peers);
      setBandwidthKbps(status.max_bandwidth_kbps);
      setStorageMb(status.max_storage_mb);
    }
  }, [status, modalOpen]);

  // Light polling so height/uptime/exit show up without a reload.
  useEffect(() => {
    if (!status?.running && status?.status !== "connecting") return;
    const t = setInterval(() => void refresh(), 5000);
    return () => clearInterval(t);
  }, [status?.running, status?.status, refresh]);

  useEffect(() => {
    if (!modalOpen) return;
    checkboxRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModalOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalOpen]);

  const run = async (fn: () => Promise<NodeStatus>) => {
    setBusy(true);
    setError(null);
    try {
      setStatus(await fn());
    } catch (e) {
      setError(errText(e));
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  /** Toggle ON only opens the modal; toggle OFF is the opt-out. */
  const onToggle = (next: boolean) => {
    if (next) {
      setConsentChecked(false);
      setModalOpen(true);
    } else {
      void run(() =>
        invoke<NodeStatus>("node_set_opt_in", {
          config: { enabled: false, consent_accepted: false },
        }),
      );
    }
  };

  /** Modal confirm: gate 1 (opt-in + consent), then gate 2 (start). */
  const confirmConsent = async () => {
    if (!consentChecked) return;
    setModalOpen(false);
    await run(async () => {
      await invoke<NodeStatus>("node_set_opt_in", {
        config: {
          enabled: true,
          consent_accepted: true,
          max_peers: clamp(maxPeers, 1, NODE_CAPS.maxPeers),
          max_bandwidth_kbps: clamp(bandwidthKbps, 1, NODE_CAPS.bandwidthKbps),
          max_storage_mb: clamp(storageMb, NODE_CAPS.storageMbMin, NODE_CAPS.storageMb),
        },
      });
      return invoke<NodeStatus>("node_start");
    });
  };

  if (!status) {
    return (
      <section style={styles.panel} aria-label="KAT local node">
        <h3 style={{ marginTop: 0 }}>KAT Local Node &amp; Wallet</h3>
        <p style={styles.muted}>
          {unavailable
            ? "Local node controls are available in the KATINET desktop app only. " +
              "In the browser/PWA the node add-on is unavailable — nothing is running."
            : "Loading local node status…"}
        </p>
      </section>
    );
  }

  const on = status.enabled && status.session_opt_in;
  const usedMb = (status.diskUsedBytes / (1024 * 1024)).toFixed(1);

  return (
    <section style={styles.panel} aria-label="KAT local node">
      <h3 style={{ marginTop: 0 }}>KAT Local Node &amp; Wallet</h3>
      <p style={styles.muted}>
        Optional KAT <strong>testnet</strong> node (<code>katd</code>) running on this
        machine. Testnet coins have <strong>no value</strong>; mainnet is NO-GO. OFF by
        default and never auto-starts — enabling takes the consent dialog, every session.
      </p>

      <div style={styles.row}>
        <span>
          <strong>{status.running ? "Active" : on ? "Enabled (not running)" : "Disabled (default)"}</strong>
          <span style={styles.muted}>
            {" "}· status: {status.status}
            {status.portable && <> · portable</>}{status.height !== null && <> · height {status.height}</>}{status.peers !== null && <> · peers {status.peers}</>}
            {status.uptime_secs !== null && <> · up {status.uptime_secs}s</>}
          </span>
        </span>
        <label>
          <span style={styles.muted}>Enable&nbsp;</span>
          <input
            type="checkbox"
            role="switch"
            aria-label="Enable KAT local node"
            checked={on || status.running}
            disabled={busy}
            onChange={(e) => onToggle(e.target.checked)}
          />
        </label>
      </div>

      {status.message && <p style={styles.muted}>{status.message}</p>}
      {status.enabled && !status.session_opt_in && !status.running && (
        <div style={styles.warn}>
          Saved preference is ON, but the node never auto-starts. Confirm opt-in for
          this session to run it.
        </div>
      )}
      {!status.katdFound && (
        <div style={styles.warn}>
          Trusted <code>katd</code> not found beside KATINET. Place the binary from
          Ivan / KAT Portable in <code>{status.launchDir}</code> — KATINET bundles no
          node binary and never downloads one.
        </div>
      )}
      {(error || status.last_error || status.config_error) && (
        <div style={styles.error} role="alert">
          {error ?? status.last_error ?? status.config_error}
        </div>
      )}

      <div style={styles.caps}>
        <div>
          <label style={styles.label} htmlFor="ln-peers">Max peers (≤ {NODE_CAPS.maxPeers})</label>
          <input id="ln-peers" style={styles.input} type="number" min={1} max={NODE_CAPS.maxPeers}
            value={maxPeers} disabled={busy || status.running}
            onChange={(e) => setMaxPeers(clamp(Number(e.target.value), 1, NODE_CAPS.maxPeers))} />
        </div>
        <div>
          <label style={styles.label} htmlFor="ln-bw">Bandwidth kbps (≤ {NODE_CAPS.bandwidthKbps})</label>
          <input id="ln-bw" style={styles.input} type="number" min={1} max={NODE_CAPS.bandwidthKbps}
            value={bandwidthKbps} disabled={busy || status.running}
            onChange={(e) => setBandwidthKbps(clamp(Number(e.target.value), 1, NODE_CAPS.bandwidthKbps))} />
        </div>
        <div>
          <label style={styles.label} htmlFor="ln-storage">Storage MB (≤ {NODE_CAPS.storageMb})</label>
          <input id="ln-storage" style={styles.input} type="number"
            min={NODE_CAPS.storageMbMin} max={NODE_CAPS.storageMb}
            value={storageMb} disabled={busy || status.running}
            onChange={(e) => setStorageMb(clamp(Number(e.target.value), NODE_CAPS.storageMbMin, NODE_CAPS.storageMb))} />
        </div>
      </div>

      <p style={styles.muted}>
        RPC {status.rpc_bind} (loopback only) · chain {status.chain} ·
        data {usedMb} / {status.max_storage_mb} MB in <code>{status.storagePath}</code> ·
        config <code>{status.configPath}</code>
        {status.katdPath && <> · katd <code>{status.katdPath}</code></>}
      </p>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        {on && !status.running && (
          <button style={styles.primary} disabled={busy}
            onClick={() => void run(() => invoke<NodeStatus>("node_start"))}>
            Start node
          </button>
        )}
        {status.running && (
          <button style={styles.ghost} disabled={busy}
            onClick={() => void run(() => invoke<NodeStatus>("node_eject"))}>
            Safe disconnect / eject
          </button>
        )}
        <button style={styles.ghost} disabled={busy} onClick={() => void refresh()}>
          Refresh status
        </button>
      </div>
      <p style={styles.muted}>
        Wait for “Disabled” after stopping before ejecting a USB/portable drive.
        Closing KATINET also stops the node cleanly.
      </p>

      {modalOpen && (
        <div style={styles.backdrop} onClick={() => setModalOpen(false)}>
          <div
            style={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="ln-consent-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="ln-consent-title" style={{ marginTop: 0 }}>
              Enable KAT Local Node &amp; Wallet?
            </h3>
            <ul style={{ ...styles.muted, paddingLeft: 18, color: "#d8d8e2" }}>
              <li><strong>Testnet only.</strong> Testnet coins have no value. Mainnet is
                NO-GO (Phase 2 has not passed). This opens no Block 1, premine, or
                public node-source gate.</li>
              <li><strong>Never auto-starts.</strong> The node runs only after you
                confirm here, each session. Turning it off resets consent, so this
                dialog shows again next time.</li>
              <li><strong>Trusted local katd only.</strong> KATINET bundles no node
                binary and downloads none. It runs only a <code>katd</code> you placed
                beside the app, from Ivan / KAT Portable.</li>
              <li><strong>Caps:</strong> max {clamp(maxPeers, 1, NODE_CAPS.maxPeers)} peers,{" "}
                {clamp(bandwidthKbps, 1, NODE_CAPS.bandwidthKbps)} kbps bandwidth
                (enforced as a daily upload budget — katd has no hard kbps throttle),{" "}
                {clamp(storageMb, NODE_CAPS.storageMbMin, NODE_CAPS.storageMb)} MB
                storage (pruned).</li>
              <li><strong>Network isolation:</strong> no inbound listening, no DNS
                seeds/discovery, one seed peer, RPC on {status.rpc_bind}{" "}
                loopback only. Note: 8332 is also Bitcoin Core mainnet's RPC port —
                KATINET refuses to start if something already listens there.</li>
              <li><strong>Portable:</strong> config, node data and wallet datastore
                live in <code>{status.rootDir}</code> (KATINET-Portable beside the app in portable mode), e.g. your
                USB drive — in portable mode (portable.flag beside the app or
                --portable) KATINET writes nothing to the host PC on Windows/Linux;
                on macOS the OS webview keeps its own cache host-side.</li>
              <li><strong>Mining stays off.</strong> This add-on never mines.</li>
            </ul>
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", margin: "14px 0" }}>
              <input
                ref={checkboxRef}
                type="checkbox"
                checked={consentChecked}
                onChange={(e) => setConsentChecked(e.target.checked)}
              />
              <span style={{ fontSize: 14, lineHeight: 1.5 }}>
                I understand this runs a KAT testnet node on my machine with the caps
                above, using my trusted local katd, and I consent to enabling it for
                this session.
              </span>
            </label>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button style={styles.ghost} onClick={() => setModalOpen(false)}>
                Cancel — keep OFF
              </button>
              <button
                style={{ ...styles.primary, opacity: consentChecked && !busy ? 1 : 0.45 }}
                disabled={!consentChecked || busy}
                onClick={() => void confirmConsent()}
              >
                I consent — enable &amp; start
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
