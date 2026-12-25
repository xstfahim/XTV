# XTV — Private LAN TV Desktop Client

A lightweight, dark-mode Windows desktop application built with **Rust**, **Tauri v2**, **Bun**, **React**, **TypeScript**, and **Tailwind CSS** for streaming live TV and media channels from a private local network server (`http://10.0.0.1`).

---

## Current Release — `v1.0.0` (Windows x64)

- **Build Date**: `2026-12-25`
- **Target**: Windows x86_64 (`x86_64-pc-windows-gnu`, WebView2 `embedBootstrapper`)
- **Release Artifacts**:
  - **Windows Installer (`.exe`)**: [`src-tauri/target/release/bundle/nsis/XTV_1.0.0_x64-setup.exe`](src-tauri/target/release/bundle/nsis/XTV_1.0.0_x64-setup.exe) (`4.25 MiB` / `4,459,034` bytes)
  - **Standalone Portable Executable**: [`src-tauri/target/release/xtv.exe`](src-tauri/target/release/xtv.exe) (`6.56 MiB` / `6,879,232` bytes)

> No dev server or runtime dependencies are required—run `XTV_1.0.0_x64-setup.exe` to install, or launch `xtv.exe` directly.

---

## Features

- **Dark Cinema UI**: Distraction-free `#08090C` video stage, collapsible channel/category guide, live connection status pill (`Online` / `Reconnecting` / `Offline`), and auto-hiding controls in fullscreen.
- **HLS & HTML5 Playback**: Native HTML5 `<video>` playback paired with `hls.js` for `.m3u8` live streams, automatic network/media error recovery, buffering indicator, and live resolution badge.
- **Automatic Channel Discovery**: Probes `http://10.0.0.1/tv_channels.json` first (filtering out `status: "hidden"` entries and resolving relative logos/URLs), with fallback support for standard JSON APIs and `.m3u` / `.m3u8` playlists.
- **Persistent Preferences**: Saves server host, port, custom playlist path, last watched channel, volume, and mute state locally via `tauri-plugin-store` (`settings.json`) with no hardcoded credentials.
- **Keyboard Shortcuts**:
  - `Space` — Play / Pause
  - `F` — Toggle Fullscreen (`Esc` to exit)
  - `M` — Mute / Unmute
  - `↑` / `↓` — Volume ±5%
  - `←` / `→` — Previous / Next channel
  - `R` — Retry server connection
- **Optimized Windows Release Build**:
  - Release binary hides the Windows console window (`#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]`).
  - Compiled with `opt-level = 3`, `lto = true`, `codegen-units = 1`, `panic = "abort"`, and `strip = true`.
  - Bundled into a standalone NSIS `.exe` installer (and `.msi` when built with WiX/MSVC) with `embedBootstrapper` for WebView2.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Desktop Shell & IPC | Tauri v2 (`tauri`, `tauri-plugin-store`) |
| Backend HTTP Client | `reqwest` (with `rustls-tls`, 5s timeout), `thiserror`, `tokio`, `url` |
| Frontend Framework | React 19, TypeScript 5, Vite 6 |
| Styling & Icons | Tailwind CSS v4 (`@tailwindcss/vite`), `lucide-react` |
| Media Engine | `hls.js` + HTML5 `<video>` |
| Package Manager | Bun |

---

## Project Structure

```text
XTV/
├── index.html                        # App entry HTML
├── package.json                      # Bun scripts & frontend dependencies
├── tsconfig.json                     # Strict TypeScript configuration
├── vite.config.ts                    # Vite dev/build config (port 1420)
├── src/
│   ├── main.tsx                      # React root mount
│   ├── index.css                     # Dark theme tokens, scrollbars, animations
│   ├── types.ts                      # Channel, health, and settings types
│   ├── App.tsx                       # Main shell, health polling, shortcuts
│   ├── lib/
│   │   ├── store.ts                  # tauri-plugin-store persistence wrapper
│   │   └── tauri.ts                  # Typed Tauri IPC & fullscreen helpers
│   └── components/
│       ├── Sidebar.tsx               # Searchable, categorized channel guide
│       ├── VideoPlayer.tsx           # HTML5 + hls.js player & OSD controls
│       └── SettingsModal.tsx         # Server address, port, path & test modal
└── src-tauri/
    ├── Cargo.toml                    # Rust dependencies & release profile
    ├── build.rs                      # Tauri build script
    ├── tauri.conf.json               # Window, CSP, and Windows bundle config
    ├── capabilities/
    │   └── default.json              # Tauri v2 window & store permissions
    ├── icons/                        # Generated .ico and .png app icons
    └── src/
        ├── main.rs                   # Windows GUI subsystem entrypoint
        └── lib.rs                    # AppState, startup probe & Tauri commands
```

---

## Backend Commands & Server Integration

The Rust backend in `src-tauri/src/lib.rs` initializes a shared `reqwest::Client` (`rustls-tls`, 5-second connect/request timeout) and exposes two Tauri commands:

1. **`check_server_health(url: String)`**
   - Sends a `HEAD` request (falling back to `GET` on `405`/`501`/`400`) and returns `{ online, url, statusCode, latencyMs, message, checkedAtMs }`.
   - Also runs automatically in the background on app startup targeting `http://10.0.0.1` and emits `server-health-update`.

2. **`fetch_channels(url: String)`**
   - Probes endpoints in order: `/tv_channels.json`, `/api/channels`, `/channels.json`, `/api/streams`, `/playlist.m3u`, `/playlist.m3u8`, `/channels.m3u`, `/channels.m3u8`, `/` (or uses the exact path if specified in Preferences).
   - Supports JSON arrays/objects (`channels`, `streams`, `items`, `data`, `results`), ignores entries with `"status": "hidden"`, and parses `#EXTM3U` / `#EXTINF` playlists.
   - Resolves relative stream and logo URLs against the server base URL.

All backend errors are typed with `thiserror::Error` (`AppError`) and serialized cleanly as strings to the frontend—there are no `.unwrap()` or `panic!()` calls in production paths.

---

## Security & CSP

`src-tauri/tauri.conf.json` enforces a strict Content Security Policy scoped to `10.0.0.1`:

```text
default-src 'self' http://10.0.0.1:* https://10.0.0.1:*;
media-src 'self' http://10.0.0.1:* blob: data:;
connect-src 'self' http://10.0.0.1:* ws://10.0.0.1:*;
img-src 'self' http://10.0.0.1:* data:;
```

If you move your media server to a different IP address or hostname, update the `csp` field in `src-tauri/tauri.conf.json` and rebuild.

---

## Prerequisites

- **Bun** (`>= 1.1`)
- **Rust** (`>= 1.77.2`) via `rustup`
- **Windows Build Tools**:
  - For `x86_64-pc-windows-msvc` builds (`.msi` + `.exe`): Visual Studio 2022 **Desktop development with C++** workload **including a Windows 10 or Windows 11 SDK** (`kernel32.lib`).
  - For `x86_64-pc-windows-gnu` builds (`.exe` NSIS installer): MinGW-w64 toolchain on `PATH`.

---

## Getting Started & Building

### Install Dependencies

```powershell
bun install
```

### Run in Development Mode

```powershell
bunx tauri dev
```

### Build Frontend Only (Type-Check + Vite Bundle)

```powershell
bun run build
```

### Build Standalone Windows Installer (`.exe`)

Using the default toolchain (NSIS `.exe` installer):

```powershell
bunx tauri build --bundles nsis
```

Using the MSVC target (builds both `.msi` and NSIS `.exe` installers):

```powershell
bunx tauri build --target x86_64-pc-windows-msvc
```

### Installer Output Locations

- **NSIS Setup (`.exe`)**: `src-tauri\target\release\bundle\nsis\XTV_1.0.0_x64-setup.exe` (or under `target\x86_64-pc-windows-msvc\release\bundle\nsis\`)
- **MSI Installer (`.msi`)**: `src-tauri\target\x86_64-pc-windows-msvc\release\bundle\msi\XTV_1.0.0_x64_en-US.msi`
- **Portable Executable**: `src-tauri\target\release\xtv.exe`
