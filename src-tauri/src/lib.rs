//! KATINET desktop shell (Tauri v2).
//!
//! The web frontend is the existing KATINET single-file app (built
//! into `../dist` by the parent build); this crate adds only the
//! native local-node add-on IPC. No shell/fs/http/updater plugins:
//! the frontend's entire native surface is the commands below.
//! `withGlobalTauri` is on because index.html feature-detects
//! `window.__TAURI__.core.invoke` (desktop vs web-portal boundary).
//!
//! Portable mode (`portable.flag` beside the exe or `--portable`):
//! layout under `<launch>/KATINET-Portable/{profile,bookmarks,
//! wallet,extensions,node,config}`, zero host footprint from this
//! code. The main window is built programmatically so the WebView
//! profile can be pointed at `profile/`:
//! - Windows (WebView2): `data_directory(profile)` plus
//!   `additional_browser_args(--user-data-dir=<profile>)`.
//! - Linux (WebKitGTK): `data_directory(profile)`.
//! - macOS (WKWebView): Tauri v2 exposes no data-directory override;
//!   WebKit keeps its website data store under ~/Library/WebKit.
//!   Node/config/wallet/extensions still stay portable on macOS —
//!   only the webview cache/profile is host-side. Honest limit,
//!   documented in PORTABLE.md; do not claim zero-footprint there.
//!
//! Exit behaviour: `RunEvent::ExitRequested` clean-stops katd and
//! flushes persisted state (safe-removal path) before the process
//! goes away, so quitting — including from a USB/portable launch —
//! never leaves a daemon holding the chain database.

mod addons;

use addons::kati_node::NodeState;
use std::sync::Arc;
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

pub fn run() {
    let state = Arc::new(NodeState::new());
    let setup_state = state.clone();
    tauri::Builder::default()
        .manage(state)
        .setup(move |app| {
            let paths = setup_state.paths();
            paths
                .ensure_layout()
                .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
            let mut builder = WebviewWindowBuilder::new(
                app,
                "main",
                WebviewUrl::App("index.html".into()),
            )
            .title("KATINET — Katinternet (KATI) browser for KAT testnet domains")
            .inner_size(1280.0, 800.0)
            .min_inner_size(800.0, 560.0);
            // WebView profile inside the layout root (portable:
            // KATINET-Portable/profile; installed: app-data/profile).
            #[cfg(any(windows, target_os = "linux"))]
            {
                builder = builder.data_directory(paths.profile_dir.clone());
            }
            #[cfg(windows)]
            {
                builder = builder.additional_browser_args(&format!(
                    "--user-data-dir={}",
                    paths.profile_dir.display()
                ));
            }
            builder.build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            addons::kati_node::node_status,
            addons::kati_node::node_get_status,
            addons::kati_node::node_set_opt_in,
            addons::kati_node::node_start,
            addons::kati_node::node_stop,
            addons::kati_node::node_eject,
            addons::kati_node::node_pick_folder,
            addons::kati_node::extensions_get_registry,
            addons::kati_node::extensions_set_enabled,
        ])
        .build(tauri::generate_context!())
        .expect("error while building KATINET")
        .run(|app, event| match event {
            RunEvent::ExitRequested { .. } | RunEvent::Exit => {
                if let Some(state) = app.try_state::<Arc<NodeState>>() {
                    // Clean stop + flush before exit; best-effort
                    // here because the process is going away either
                    // way — the ladder already escalated to kill.
                    let _ = state.eject_blocking();
                }
            }
            _ => {}
        });
}
