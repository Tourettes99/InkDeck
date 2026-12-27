# InkDeck

**A 100% self-hosted, cloud-free e-paper webapp platform, multi-user Web Studio (v2.0.0), native Kotlin Android Universal Wi-Fi Remote, content-adaptive C++17 image engine, and custom ESP32-C3 firmware (v1.1.1) for the TRMNL OG (7.5" 800 × 480).**

Build any screen with HTML, CSS, JavaScript, SVG, Three.js, WebGL shaders, or native C++17 generators. Your PC renders each plugin in headless Chromium, automatically selects the optimal 1-bit or 2-bit perceptual e-paper pipeline in native C++17, packs a lossless CRC32-verified `.inkd` framebuffer atomically (with hash-addressed snapshots), and serves it over Wi-Fi. The TRMNL OG wakes on schedule (or on button press), fetches only changed frames, streams pixels directly to the UC8179 display controller, shuts down the high-voltage charge pump, and returns to deep sleep.

Zero TRMNL cloud accounts. Zero TRMNL software dependencies. You can run InkDeck Studio and all 17 bundled plugins on Windows **without flashing any hardware first**.

![Voxel Forest Weather rendered as a four-tone e-paper woodland landscape](docs/voxel-forest-weather.png)

| Fox Manga Chronicles | Op-Stripe Vector Gallery | Christmas Hearth |
| :---: | :---: | :---: |
| [![Fox Manga Chronicles](docs/fox-manga-chronicles.png)](docs/fox-manga-chronicles.png) | [![Op-Stripe Vector Gallery](docs/op-stripe-gallery.png)](docs/op-stripe-gallery.png) | [![Christmas Hearth](docs/christmas-hearth-shaders.png)](docs/christmas-hearth-shaders.png) |

> *All gallery images are direct 1:1 renderer previews. Click any image to view it at native 800 × 480 resolution.*

---

## Table of Contents

- [Architecture Overview](#architecture-overview)
- [Core Features](#core-features)
  - [InkDeck 2.0 Studio & Navigation Pages](#inkdeck-20-studio--navigation-pages)
  - [Multi-Profile System & Isolated Plugin Storage](#multi-profile-system--isolated-plugin-storage)
  - [Android Universal Wi-Fi Remote (`android-remote/`)](#android-universal-wi-fi-remote-android-remote)
  - [Fair-Deck Rotation Engine (Guaranteed Coverage)](#fair-deck-rotation-engine-guaranteed-coverage)
  - [Plugin Sketchpad & AI Prompt Builder (`/sketch`)](#plugin-sketchpad--ai-prompt-builder-sketch)
  - [6-Tile Live Inspiration Board & Full-Catalog Indexer (`/inspiration`)](#6-tile-live-inspiration-board--full-catalog-indexer-inspiration)
  - [Theme Studio (`/themes`) & Full DA/EN i18n](#theme-studio-themes--full-daen-i18n)
  - [1-Minute Quick Peek Mode](#1-minute-quick-peek-mode)
  - [Multi-Playlist System & Conflict-Free Booking Engine](#multi-playlist-system--conflict-free-booking-engine)
  - [Power Profiles & 7-Day Battery Estimator](#power-profiles--7-day-battery-estimator)
  - [Native C++17 Content-Adaptive E-Paper Vision Engine](#native-c17-content-adaptive-e-paper-vision-engine)
  - [Custom TRMNL OG Firmware (v1.1.1)](#custom-trmnl-og-firmware-v111)
  - [Phone QR Companion Apps](#phone-qr-companion-apps)
- [All 17 Bundled Plugins](#all-17-bundled-plugins)
- [Quick Start (Windows)](#quick-start-windows)
- [Optional Plugin Setup (Photos & World Cities)](#optional-plugin-setup-photos--world-cities)
- [Environment Configuration Reference](#environment-configuration-reference)
- [Binary Frame Protocol (`.inkd` v1)](#binary-frame-protocol-inkd-v1)
- [CLI Reference (`server/cli.js`)](#cli-reference-serverclijs)
- [HTTP REST API Reference](#http-rest-api-reference)
- [Wireless Firmware Updates (OTA)](#wireless-firmware-updates-ota)
- [Repository Structure](#repository-structure)
- [Security & Network Model](#security--network-model)
- [Verification, Diagnostics & Troubleshooting](#verification-diagnostics--troubleshooting)
- [Developing Plugins & AI Agent Integration](#developing-plugins--ai-agent-integration)
- [Backup, Update & Restore](#backup-update--restore)
- [Additional Documentation](#additional-documentation)

---

## Architecture Overview

```mermaid
flowchart LR
    subgraph PC["Windows PC (InkDeck Server v2.0.0)"]
        P["Per-Profile Plugins\n(HTML/CSS/JS + data.js + C++17)"] --> C["Persistent Headless Chromium\n800 × 480 @ 1x"]
        C --> E["C++17 adaptive_epaper.exe\n(6 perceptual profiles)\n+ JS fallback"]
        E --> F[".inkd v1 Atomic Snapshots\nCRC32 + SHA-256 + Gallery PNG"]
        S["InkDeck 2.0 Web Studio\n13 Pages + Profiles + Sketchpad"] --- API["Express REST API\nFair-Deck + Scheduler + Power"]
        M["Phone QR Companion Pages\n/done · /intake · /cards"] --- API
        API --- F
    end

    subgraph PHONE["Android Phone (APK v2.0.0)"]
        APP["Universal Wi-Fi TV Remote\nKotlin + Jetpack Compose"]
    end

    subgraph HW["TRMNL OG (ESP32-C3 + Firmware v1.1.1)"]
        W["Wi-Fi Wake\n(Timer or GPIO 2 Button)"] --> D["HTTP Sync\n/api/device/next"]
        D --> V["Verify Header + CRC32\nSkip if SHA-256 unchanged"]
        V --> R["Radio OFF → Stream 2 Bitplanes\n(100-byte stack row buffer)"]
        R --> EPD["7.5-inch UC8179 E-Paper\n1-bit / 2-bit 4-Gray"]
        EPD --> SLP["EPD Deep Sleep (HV OFF)\n→ ESP32-C3 Deep Sleep"]
    end

    F <-->|"LAN Wi-Fi (HTTP)"| D
    APP <-->|"/api/remote/manifest"| API
```

**Version numbers to keep straight:**
- **PC Sync Server & Web Studio:** `2.0.0` (`server/package.json`)
- **Android Universal Wi-Fi Remote:** `2.0.0` (`releases/InkDeck-Remote-v2.0.0.apk`, `android-remote/app/build.gradle.kts`)
- **TRMNL OG Firmware:** `1.1.1` (`firmware/platformio.ini`, `INKDECK_VERSION`)

---

## Core Features

### InkDeck 2.0 Studio & Navigation Pages

Served at `http://127.0.0.1:8787` (or your PC's LAN IP when `INKDECK_HOST=0.0.0.0`), Studio includes a shared **hamburger navigation drawer** (`server/public/nav.js`), top-bar profile switcher pill, automatic Dark/Light/Custom Theme loading, and instant DA/EN UI translation (`server/public/i18n.js`).

| Route | Page | Purpose |
| --- | --- | --- |
| `/` | **Studio** | Live 1:1 e-paper preview, raw toggle, Fair-Deck rotation panel, playlists (create/duplicate/delete), bookings, power estimator, dynamic plugin config, USB-C setup |
| `/profiles` | **Profiles** | Netflix-style `"Who's using InkDeck?"` switcher with avatars, colors, optional 4-digit PIN lock, manage mode & live per-profile counts |
| `/gallery` | **Plugin Gallery** | Auto-replacing saved PNG renders (`data/gallery/<id>.png`), search/filter, raw vs e-paper lightbox & one-click re-sync |
| `/timeline` | **Year Timeline** | Permanent yearly display log (`year-timeline.json`), activity heatmap, monthly bars & top plugins |
| `/calendar` | **Year Calendar** | Full 12-month visual booking planner with playlist filter pills, `Any day` / `Dominates` mode & single-month zoom |
| `/inspiration` | **Live Inspiration** | 6 large vertical auto-flipping **Live Tiles** backed by a polite full-catalog background indexer (`trmnl.com/recipes` & `/integrations`) |
| `/saved` | **Saved Pins** | Expandable accordion list of pinned inspiration items with persistent notes, side-by-side compare tray & combined AI prompt copy |
| `/sketch` | **Plugin Sketchpad** | True 800×480 e-paper drawing board with starter wireframes, AI annotation colors, copy-image button & live native InkDeck AI prompt builder |
| `/themes` | **Theme Studio** | 8 presets, strict Light/Dark mode toggle, 11 color pickers, typography/density/radius/shadow controls, WCAG contrast fixer & seeded procedural generator |
| `/recharge` | **Recharge Planner** | Lightweight battery recharge reminder reusing the 7-day power model + one-click `.ics` calendar download |
| `/health` | **Device Health & Log** | Live telemetry, uptime, unchanged-sync counter & searchable/type-filtered log with CSV export |
| `/backup` | **Backup & Restore** | Pure JSON `inkdeck-backup-v1` export/import with automatic pre-restore safety snapshots in `backups/` |
| `/settings` | **Settings** | Theme (`light`/`dark`), language (`da`/`en`), default peek duration/step, recharge alert thresholds & display calibration metadata |

![InkDeck Studio interface](docs/studio.png)

- **Live 1:1 e-paper preview** simulating real UC8179 reflectance tones, plus a **Raw browser image** toggle to compare the original Chromium capture against converted e-paper pixels.
- **Render telemetry bar** showing resolution (`800×480`), selected depth (`1-bit` / `2-bit`), native algorithm name, ink coverage percentage, and render duration in milliseconds.
- **Atomic & race-free frame delivery**: frames (`latest.inkd`, `preview.png`, `raw.png`) are written via `tmp + rename`, alongside hash-addressed `<hash>.inkd` snapshots so a render landing mid-download never corrupts a transfer.
- **Instant plugin controls**: `← Previous`, `Next →`, `Render again`, `Clean display`, `Show now`, and `1 min` quick peek.
- **Dynamic plugin configuration**: schema-driven forms declared in each plugin's `plugin.json` (`configSchema`), including a built-in city geocoder (`GET /api/geocode`).
- **Hot-reload**: `chokidar` watches the **active profile's** `plugins/` directory and automatically re-renders edited plugins (with a `clearTimeout` guard and `preRenderInFlight` overlap protection).

---

### Multi-Profile System & Isolated Plugin Storage

Each user gets a **completely isolated InkDeck space** (`server/src/profileStore.js`, `server/src/config.js`):

- **Primary profile (`default`)** stays mapped directly to `data/` and root `plugins/` (zero migration risk, cannot be deleted).
- **Every new profile (`data/profiles/<id>/`)** gets its own isolated:
  - **`plugins/` directory** — new profiles start with a **100% blank view (0 plugins)** and never leak into other profiles.
  - **`plugin-storage/<pluginId>/`** + per-profile runtime cache/state files for all stateful plugins (`getActiveDataDir()` / `storageDir` passed to every `data.js`).
  - Playlists, schedules, Fair-Deck memory, power plans, settings, theme, language, timeline, saved pins, done/intake logs, weather card collections, rendered frames, and gallery PNGs.
- **Optional 4-digit PIN lock** (SHA-256 hashed) per profile, 16 emoji avatars, 8 accent colors, and one-click switching from `/profiles`, the top-bar avatar pill, or the Android Remote.
- Shared read-only catalogs (`world-cities.tsv`, `inspiration-cache.json`) remain shared to save disk space and bandwidth.

---

### Android Universal Wi-Fi Remote (`android-remote/`)

Install [`releases/InkDeck-Remote-v2.0.0.apk`](releases/InkDeck-Remote-v2.0.0.apk) (or build from `android-remote/` with Android SDK 36 & JDK 21) on any Android 8.0+ phone to control your InkDeck server and TRMNL OG like a universal TV remote:

- **Server-driven controllability (`GET /api/remote/manifest`)**: Fetches plugins, playlists, profiles, colored action keys (`Clean`, `Refresh`, `New Cycle`, `Sched ON/OFF`), dynamic extra server controls (`Mode`, `Auto-Pace`, `Sync Gallery`, `Reload Plugins`, `Cancel 1m Peek`), and companion page links automatically every **8 seconds** — new server features appear on the remote **without rebuilding the APK**.
- **Ergonomic TV remote layout** (native Kotlin + Jetpack Compose, Material 3 dark hardware chassis with haptic feedback):
  - **Remote tab**: Live 800×480 e-paper mini screen, tactile circular D-Pad (`▲/▼` playlist, `◀/▶` plugin, center **`OK` 1-min peek**), 4 classic colored action keys, live playlist strip, and dynamic server control grid.
  - **Channels tab**: Every plugin in the active profile listed as numbered TV channels (`CH 01`, `CH 02`, ...) with `ON SCREEN` / `QUEUED` / `UNSEEN` / `SEEN N×` pills and 1-tap **Show** / **1m**.
  - **Server Hub tab**: Grid of all InkDeck 2.0 companion pages opening live inside an embedded Android `WebView`.
  - **Profile / PIN switcher** & editable **Wi-Fi Server URL** dialog (`http://192.168.1.100:8787` default placeholder in this repo; tap the top-left server bezel to set your PC's LAN IP).

```powershell
# Optional: build the APK from source (requires JDK 21 + Android SDK Platform 36)
.\android-remote\gradlew.bat -p android-remote assembleDebug --no-daemon
# Install over USB debugging
adb install -r android-remote\app\build\outputs\apk\debug\app-debug.apk
```

---

### Fair-Deck Rotation Engine (Guaranteed Coverage)

Built in `server/src/rotationEngine.js` so adding more plugins never buries them behind short booking windows:

- **Zero daily reset**: Switching into a scheduled playlist **no longer resets to `#1`** — every playlist stores its own persistent rotation deck (`rotationState` in `state.json`) and picks up where it left off yesterday.
- **Unseen-first / least-recently-shown priority**: Newly added plugins jump straight to the front of the deck, and every plugin is guaranteed **once per cycle** before any plugin repeats (no back-to-back repeats across cycle rollovers).
- **Seeded from real display history**: On first boot, seeds `lastShown` counts/timestamps from `year-timeline.json` so over-displayed plugins yield immediately.
- **Two selectable modes**: **`Smart Fair Deck`** *(default)* or **`Sequential (resumes cursor)`** via `POST /api/rotation` / `POST /api/rotation/reset`.
- **Optional `Auto-Pace` in booking windows** *(default OFF to preserve 1-hour battery savings)*: when checked, automatically calculates ideal sleep intervals (floored at 15 min) so every plugin in a playlist fits inside a single booking window.
- Keeps **`/timeline`**, **`/calendar`**, and all existing bookings 100% intact.

---

### Plugin Sketchpad & AI Prompt Builder (`/sketch`)

- True **800×480 e-paper drawing canvas** with `Pen`, `Box`, `Circle`, `Line`, `Arrow`, `Text`, `QR` stamp, `Chart` wireframe stamp, `Erase`, `Undo`/`Redo` (`Ctrl+Z`/`Ctrl+Y`), and keyboard shortcuts (`P`, `R`, `C`, `L`, `A`, `T`, `E`).
- Exact **4-gray UC8179 ink swatches** plus **Red / Blue AI annotation colors** (the prompt explicitly tells your AI agent not to render annotation arrows).
- Toggleable overlay **guides** (`Thirds & Halves`, `Grid 20px`, `Grid 40px`) kept off exported PNGs, **6 starter wireframes**, per-profile `localStorage` autosave, **`Copy Image`** / **`Download PNG`**, and a live **Native InkDeck AI Prompt Builder** populated with your active profile, playlists, render style, cadence, feature chips, and custom instructions.

---

### 6-Tile Live Inspiration Board & Full-Catalog Indexer (`/inspiration`)

- Replaces long scrolling grids with **6 large vertical Live Tiles** (3×2 desktop, 2×3 tablet, 1×6 mobile) that auto-rotate cards every **10 minutes** (matching the 10-minute background freshness poll) with hover-to-pause and manual `‹` / `›` pagers.
- **Polite full-catalog background crawler** (`syncFullCatalog()` in `server/src/inspirationStore.js`) incrementally indexes public `trmnl.com/recipes` and `trmnl.com/integrations` pages (350 ms spacing, saved every 3 pages, resumes cleanly across restarts) while the 10-minute timer refreshes only pages 1–2 for new submissions.
- Filters by **`All` / `Recipes` / `Plugins` / `Pinned ★`**, **`Newest` / `Oldest`**, search query, and `Only screen previews`. Saved pins sync directly with **`/saved`** (expandable notes + side-by-side compare + combined AI prompt copy).

---

### Theme Studio (`/themes`) & Full DA/EN i18n

- **8 curated presets** tagged `LIGHT` / `DARK`, strict top **`Light Mode` / `Dark Mode`** switcher (`adaptThemeToMode()`), 11 live color pickers, typography/density/radius/border/shadow/scale sliders, sticky live mini preview, **WCAG contrast checker + auto-fix**, custom named preset saving, JSON export/import, and a **seeded procedural theme generator** (6 color harmonies × 5 archetypes).
- Full-app flicker-free **DA → EN translator** (`server/public/i18n.js`) with `WeakMap` idempotency and synchronous `window.INKDECK_T()` updates.

---

### 1-Minute Quick Peek Mode

Need to inspect a plugin on the physical screen without disturbing your running playlist or schedule?

- Click **`1 min`** on any plugin card (or call `POST /api/plugins/:id/peek`).
- Studio preserves the currently active playlist, plugin, and playlist index before queuing the peek.
- When the TRMNL OG wakes (or on a short rear-button tap), it displays the requested plugin with a non-invasive floating countdown pill (**`00:00 → 00:20 → 00:40 → auto-restore at 01:00`**).
- Defaults are `durationSeconds: 60` (clamped `20–300`) and `stepSeconds: 20` (clamped `15–60`).
- **Button-paged plugins** (e.g., `acrylic-weather-cards`) let you flip pages on a short button tap while peeking; canceling via `DELETE /api/peek` immediately restores the previous plugin and playlist state.

---

### Multi-Playlist System & Conflict-Free Booking Engine

Organize plugins into named playlists (e.g., `Standard`, `Work`, `Art`, `Games`, `Seasonal`) and control exactly when each playlist runs.

![Playlist schedule modal showing conflict detection](docs/schedule.png)

- **Create, rename, duplicate, edit, delete, and reorder** playlists and their items directly from the dropdown in Studio (`POST /api/playlists/:id/duplicate` preserves per-playlist power profiles).
- **Flexible booking types**: `daily`, `weekly`, `monthly`, `yearly`, exact date/time `period`, and `custom`.
- **Active / Ignore filter toggles** (`custom` mode): selectively enable only the rules you care about — **Time (`HH:MM–HH:MM`)**, **Weekdays**, **Day of month**, **Annual date range**, and/or **Specific date range** — and ignore the rest.
- **24-hour visual reservation bar**: pick any date to inspect reserved blocks at a glance.
- **Automatic overlap prevention**: the backend conflict engine (`server/src/scheduler.js`) rejects overlapping bookings with the exact colliding booking name, date, and time window (`POST /api/schedules/check`, `POST /api/schedules`, `PUT /api/schedules/:id`).
- **Edit and delete bookings** in place, with a direct link to edit each booked playlist's dedicated power profile.
- **Fallback (default) playlist**: automatically runs whenever no booking matches the current timestamp.

---

### Power Profiles & 7-Day Battery Estimator

InkDeck includes a physics-based rolling **7-day battery simulation** (`server/src/powerEstimator.js`) evaluated in **2,016 five-minute slots** (aligned 1:1 with the Studio UI).

- **Global or per-playlist power profiles**: set a default sleep interval and active time window for all playlists, or override them individually for each playlist (for example, faster updates during work hours, deep sleep overnight).
- **Sleep range**: clamped from **15 seconds** up to **7 days (`604,800` seconds)** — with an optional active window (`windowStart` → `windowEnd`) that puts the display to sleep until the next active window opens.
- **Model constants** (TRMNL OG, ESP32-C3 + 2,000 mAh Li-ion + 7.5" UC8179):
  - `BATTERY_CAPACITY_MAH`: **2,000 mAh**
  - `SLEEP_BASE_MAH_PER_DAY`: **1.6 mAh/day** (~0.6 mAh deep sleep at ~25 µA + ~1.0 mAh/day Li-ion self-discharge)
  - `WAKE_COST_MAH`: **0.132 mAh/wake** (~5 s Wi-Fi sync + e-paper refresh @ ~95 mA avg)
  - `MAX_ESTIMATED_DAYS`: capped at **540 days**
- **Breakdown reported**: wakes/day, mAh/day, %/day, full-charge runtime, remaining runtime from live battery %, projected empty date, savings vs. unoptimized baseline, and **per-playlist power share** across the weekly schedule.

> *Battery life numbers are model estimates. Ambient temperature, Wi-Fi signal strength, retries, full vs. fast refresh frequency, and cell aging affect real-world runtime.*

---

### Native C++17 Content-Adaptive E-Paper Vision Engine

The physical **UC8179 7.5" 800 × 480** panel has **two bitplanes**: native **1-bit (2 shades)** and **2-bit (4 physical shades)**. InkDeck never uses undocumented overdrive waveforms that risk panel damage or burn-in. Instead, **`server/native/adaptive_epaper.exe`** analyzes all 384,000 pixels of every rendered screenshot and selects one of **six perceptual profiles** automatically — typically in **6–30 ms**.

| Browser Source | 1-bit Threshold (148) |
| :---: | :---: |
| [![Raw browser capture](docs/hearth-source.png)](docs/hearth-source.png) | [![Hard 1-bit threshold](docs/hearth-threshold.png)](docs/hearth-threshold.png) |
| **4 Levels (No Diffusion)** | **Native Adaptive C++17 (4-Gray JJN)** |
| [![Flat 4-level quantization](docs/hearth-quantize.png)](docs/hearth-quantize.png) | [![Adaptive perceptual JJN](docs/christmas-hearth-shaders.png)](docs/christmas-hearth-shaders.png) |

#### Extracted Vision Features
A deterministic feature tree (`server/native/adaptive_epaper.cpp`) computes:
- `entropy` (256-bin Shannon entropy, 0–8 bits) and `uniqueTones` (bins with ≥ 0.1% / 384 pixels)
- `bimodal` (`0–24` or `231–255`) and `midtones` (`36–219`)
- `hardEdges` (Sobel/4 > 42) and `softGrads` (2.2 < Sobel/4 ≤ 26)
- `flatPatches`, `busyMicro` (8 × 8 blocks with ≥ 10 neighbor jumps > 140 — catches halftone screentones), and `richTonePatches` (8 × 8 continuous-tone blocks inside mostly white/black UI cards)

> *Note: This is a fast, deterministic computer-vision decision tree — not a neural network, OCR, or face detector. `confidence` is a bounded heuristic score derived from the winning branch.*

#### The 6 Automatic Profiles

| Priority | Profile | Output | Matching Rule | Pipeline |
| :---: | :--- | :---: | :--- | :--- |
| 1 | **`MANGA_INK`** | **1-bit** | `bimodal > 72%`, `midtones < 24%`, `busyMicro > 22%`, `richTonePatches < 8%` | Crisp threshold `142` (preserves pre-rendered comic halftone dots) |
| 2 | **`TEXT_QR_UI`** | **1-bit** | `bimodal > 76%`, `midtones < 24%`, `richTonePatches < 6%` | Crisp threshold `148` (zero speckle on text & QR codes) |
| 3 | **`HYBRID_UI_MEDIA`** | **2-bit** | `bimodal ≥ 62%`, `richTonePatches ≥ 6%` | UI-locked (`margin 14`), error retained `0.96`, R2 jitter `0.016`, JJN 12-tap |
| 4 | **`PHOTO_PORTRAIT`** | **2-bit** | `midtones ≥ 62%`, `hardEdges < 17%`, `entropy ≥ 6.8`, `uniqueTones ≥ 180` | CLAHE `0.28`, unsharp `0.28`, contrast `1.04` / gamma `1.02`, lock `8`, R2 `0.018`, JJN 12-tap |
| 5 | **`GENERATIVE_SHADER`** | **2-bit** | `uniqueTones ≥ 190`, `entropy ≥ 6.6`, `softGrads ≥ 34%` | CLAHE `0.10`, unsharp `0.14`, contrast `1.03`, unlocked, R2 `0.028`, JJN 12-tap |
| 6 | **`GRAPHIC_VECTOR`** | **2-bit** | Fallback for remaining frames | Contrast `1.05`, lock `10`, error retained `0.94`, R2 `0.012`, JJN 12-tap |

#### Perceptual & Hardware Calibration Highlights
- **Nominal UC8179 reflectance palette**: `[18, 96, 174, 244]` mapped in balanced **perceptual gamma `1.85`** space.
- **Deterministic R2 low-discrepancy jitter**: breaks flat contour plateaus around the two middle grays without adding harsh grain; quantization error uses the unjittered sample.
- **Serpentine 12-tap Jarvis–Judice–Ninke (JJN) error diffusion**: mirrored on odd rows to avoid diagonal worms.
- **10 × 6 CLAHE-style local contrast** (80 × 80 tiles, clipped at 50/bin, bilinearly interpolated) + **3-tap separable unsharp mask** (coring threshold > 2 gray units).
- **TRMNL OG wire-order calibration**: the 2-bit packer maps logical shades `[Black, Dark Gray, Light Gray, White]` → wire codes **`[0, 2, 1, 3]`** to match `bb_epaper`'s `u8Colors_4gray` LUT on the TRMNL OG UC8179 panel.
- **JavaScript fallback**: if `adaptive_epaper.exe` is missing, times out (10 s limit), or is bypassed (`adaptive: false`), Node falls back to `epaperEncoder.js` supporting `threshold`, `bayer` (4 × 4), `floyd-steinberg`, `atkinson`, `quantize`, `floyd-4gray`, and `atkinson-4gray`.

Repeat comparisons locally at any time with:
```powershell
node scripts/compare-frames.mjs docs/hearth-source.png
```
See [docs/engine.md](docs/engine.md) for the complete mathematical breakdown.

---

### Custom TRMNL OG Firmware (v1.1.1)

Built with **PlatformIO Core**, **Espressif32 6.10.0**, **Arduino**, **ArduinoJson 7.3.1**, and a pinned **`bb_epaper`** revision targeting `esp32-c3-devkitc-02` at 80 MHz CPU / 40 MHz QIO flash / `min_spiffs.csv`.

#### Verified TRMNL OG Pinout (`firmware/include/inkdeck_config.h`)

| Function | GPIO / Setting |
| --- | --- |
| SPI `SCK` / `MOSI` / `CS` | `7` / `8` / `6` @ 8 MHz |
| Display `RST` / `DC` / `BUSY` | `10` / `5` / `4` |
| Rear Button (active low, deep-sleep wake) | `2` |
| Battery ADC (1:2 voltage divider) | `3` (16-sample average, 3,300–4,200 mV linear map) |
| I²C `SDA` / `SCL` | `21` / `20` |

#### Key Engineering Safeguards
- **Zero-copy bitplane streaming**: downloads `48,000` bytes (1-bit) or `96,000` bytes (2-bit), verifies magic/version/dimensions/size/**IEEE CRC32**, then streams directly into UC8179 SRAM using a **100-byte stack row buffer** (no second 96 KB heap allocation).
- **Wi-Fi radio shut down before panel refresh**: eliminates ESP32-C3 current-spike brownouts during the high-voltage e-paper drive phase.
- **Anti-burn-in engine**:
  - Guarantees UC8179 `DEEP_SLEEP` (HV charge pumps completely off) after every update.
  - Skips identical frames via **SHA-256 hash** (over `bpp + payload`) on normal timer wakes.
  - Enforces a **full grayscale LUT waveform** for every 2-bit frame.
  - Enforces a full 1-bit refresh after `maxFastRefreshes` (1–10, default 4), on bit-depth change, or every **4 hours** of accumulated timer sleep.
  - Runs a **24-hour deep clearing cycle** (solid black pass → solid white pass → new frame) that can interrupt unchanged skips.
  - Checkpoints refresh counts to NVS every 5 refreshes.
- **90-second hardware watchdog** (`esp_task_wdt`) + **v1.1.1 hardening**: `storageNormalizeServerUrl()` URL normalization, named refresh constants, pre-apply serial JSON validation + `identify` command (`serial_config.cpp`), single-pass captive portal template substitution (`captive_portal.cpp`), `PLANE_DUPLICATE` status-screen ghosting fix (`display_engine.cpp`), and Wi-Fi radio shutdown before HV refresh on offline screen (`main.cpp`).
- **Custom splash & offline screens**: PackBits-RLE compressed 800 × 480 bitmaps (`firmware/include/splash_screens.h`) for cold boot welcome, PC offline (retries: 2, 10, 20, then 30 min), and Wi-Fi offline (after 3 failures, grows by 5 min to 30 min). Regenerate anytime with `node scripts/generate-splash-screens.mjs`.
- **Three `panelVariant` profiles**: `0` standard 4-gray (default for OG), `1` Gen 2, `2` darker V2 4-gray LUT. `darkGrayLut` flag forces V2 4-gray. Rotation combines device flip and frame flag via XOR.

#### Rear Button Gestures (GPIO 2)

| Gesture | Action |
| --- | --- |
| **Tap (< 2 s)** | Wake, sync immediately, and send `next` (queued activation/peek takes priority over advancing playlist) |
| **Hold (2 to < 6.5 s)** | Send `clean` — run black→white anti-burn-in clearing flush + fresh image |
| **Hold (≥ 6.5 s / ~7 s)** | Reopen the local Wi-Fi & server setup portal (`InkDeck-Setup-XXXX`) |

> **Firmware compatibility note:** Use the supplied **1.1.1** firmware. Legacy `1.0.0` firmware clients are capped at 1-day sleep and hit an older compatibility branch where `mode` is set without `forceMode` (so the native C++ classifier can still emit 2-bit frames).

---

### Phone QR Companion Apps

Open these mobile-friendly web pages directly on the same server (in LAN mode), or scan the QR code rendered right on the TRMNL OG display. Each action updates persistent JSON state under `data/` and triggers a fresh display render.

| Completed Tasks (`/done`) | Daily Counters (`/intake`) | Acrylic Weather Cards (`/cards`) |
| :---: | :---: | :---: |
| [![Completed Tasks mobile page](docs/done.png)](docs/done.png) | [![Daily Counters mobile page](docs/intake.png)](docs/intake.png) | [![Acrylic Weather Cards mobile page](docs/cards.png)](docs/cards.png) |

- **`/done` — Completed Tasks**: Log unlimited finished tasks per day with optional *"Anything left to do?"* follow-up notes, categories (`TASK`, `WORK`, `HOME`, `HEALTH`, `PROJECT`), edit/delete entries, and track daily streaks.
- **`/intake` — Daily Counters**: Low-friction `+1` / `-1` daily dashboard (defaults: Meals, Water/Glass, Coffee/Tea, Soda/Can) — add, rename, customize, remove, or reset counters right from your phone.
- **`/cards` — Acrylic Weather Cards**: Open **one 5-card pack per day** in full color on your phone (while displayed in monochrome/4-gray gallery layout on the TRMNL OG). Each card combines live **Open-Meteo** weather, a 30-year climate anomaly/rarity detector (`Normal`, `Unusual`, `Phenomenon`, `Record`), zero-duplicate global cities, and bubble-free C++17 + WebGL GLSL acrylic paint pouring art. Filter your collection by rarity or continent (`EU`, `AS`, `NA`, `SA`, `AF`, `OC`, `AN`). Also includes `cards-live.html` for live previewing.

---

## All 17 Bundled Plugins

| Plugin ID | Name | Nominal Mode | Refresh | `data.js` | Native C++17 | Description |
| --- | --- | :---: | :---: | :---: | :---: | :--- |
| `acrylic-weather-cards` | Acrylic Weather Cards | 2-bit | 3600 s | Yes | `pour_gen.exe` | Daily 5-card collectible weather gallery with QR pack opener, rarity tiers, and bubble-free C++/GLSL acrylic pours. |
| `christmas-bauble-shaders` | Generative Ornaments | 2-bit | 3600 s | Yes | `bauble_gen.exe` | Pair of procedural Christmas ornaments combining C++ textures with ten WebGL shaders. |
| `christmas-family-photo` | Christmas Photo | 2-bit | 3600 s | Yes | — | Single photo framed in a translucent smoked glass border (uses `data/photos/christmas.jpg` or numbered placeholder). |
| `christmas-hearth-shaders` | Christmas Hearth | 2-bit | 3600 s | Yes | `hearth_gen.exe` | Detailed stone fireplace with flickering flame reflections and five customizable stockings. |
| `christmas-rubberhose` | Rubber Hose Countdown | 1-bit | 300 s | — | — | Cartoon-style countdown to Christmas Eve with Santa hats on digits and a string-light garland. |
| `daily-done-log` | Completed Tasks | 1-bit | 300 s | Yes | — | QR-linked completed-task log with optional remaining-work notes and daily streak counter. |
| `daily-intake-log` | Daily Counters | 1-bit | 300 s | Yes | — | QR-linked customizable grid of daily counters for meals, drinks, walks, or habits. |
| `family-polaroid-collage` | Family Polaroid Collage | 2-bit | 3600 s | Yes | — | Rotating collage of 9 Polaroid snapshots highlighting a different featured photo each day (editable captions). |
| `favrskov-news` | Din Avis Favrskov | 1-bit | 3600 s | Yes | — | Three latest headlines from [Din Avis Favrskov](https://dinavis.dk/favrskov/) in a 45° diagonal 3-strip layout (headlines remain in Danish). |
| `ferro-cymatic-gallery` | Ferro-Cymatic Gallery | 2-bit | 3600 s | Yes | `ferro_gen.exe` | Five families of experimental procedural art (waves, magnetic fields, fractures) in a slim glass bezel. |
| `fox-manga-chronicles` | Fox Manga Chronicles | 1-bit | 3600 s | Yes | `manga_gen.exe` | 100% offline 10-chapter daily medieval manga strip with GLSL screentones; auto-generates new campaigns forever. |
| `mondrian-year-left` | Mondrian Year — Days Left | 2-bit | 3600 s | Yes | — | Piet Mondrian De Stijl generative grid art fused with days-left countdown, 365-day matrix, quarter milestones & focus mantra (100% local). |
| `morning-phrases` | Good Morning 3000 | 1-bit | 600 s | Yes | — | Plays through 3,000 English morning greetings (1 greeting/day) with a countdown until the next morning (Copenhagen time). |
| `op-stripe-gallery` | Op-Stripe Vector Gallery | 2-bit | 3600 s | Yes | `stripe_gen.exe` | Five series of bold optical vector stripes with 12 randomized 2D SVG fill textures. |
| `signal-compliment` | SIGNAL // NOISE — Daily Compliment | 1-bit | 3600 s | Yes | — | Daily black-and-white procedural line art (4 motifs) that resolves from noisy edges into a serene signal framing a daily EN/DA compliment. |
| `sudoku-light-countdown` | Hard-Edge Light Sudoku | 2-bit | 300 s | Yes | — | Full-bleed Post-Painterly angled-triangle canvas with a valid 9×9 Sudoku solving cell-by-cell until daily light milestones (`15:50` / `17:20` / `22:15`). |
| `voxel-forest-weather` | Voxel Forest Weather | 1-bit* | 300 s | Yes | — | Live Three.js 3D voxel woodland reacting to real-time Open-Meteo weather and day/night lighting. |

*\*The native C++17 classifier dynamically upgrades `voxel-forest-weather`, `favrskov-news`, and other rich scenes to 2-bit when their rendered pixels contain gradients or continuous tones.*

---

## Quick Start (Windows)

### Prerequisites
- **Windows 10/11** with PowerShell
- **[Node.js 24](https://nodejs.org/en/download)** with npm (reference: Node 24.16 / npm 11.13)
- **Google Chrome or Microsoft Edge** (auto-detected by Playwright Core)
- **[Visual Studio 2022 Build Tools](https://visualstudio.microsoft.com/vs/older-downloads/)** with **Desktop development with C++** (x64 compiler + Windows SDK, default install path) — required to compile the 7 native C++17 executables
- **[PlatformIO Core](https://docs.platformio.org/en/latest/core/installation/methods/installer-script.html)** (only needed when building/flashing the TRMNL OG firmware)

### 1. Install & Build Native Engines

```powershell
git clone https://github.com/Tourettes99/InkDeck.git
cd InkDeck
npm ci --prefix server
.\scripts\build-native.ps1
Get-ChildItem server/native/*.exe,plugins/*/native/*.exe -Name
```

- `npm ci` installs locked dependencies and automatically runs `scripts/setup-three.mjs` to copy Three.js (and its license) into `voxel-forest-weather`.
- `build-native.ps1` compiles all **7 native executables**:
  1. `server/native/adaptive_epaper.exe`
  2. `plugins/acrylic-weather-cards/native/pour_gen.exe`
  3. `plugins/christmas-bauble-shaders/native/bauble_gen.exe`
  4. `plugins/christmas-hearth-shaders/native/hearth_gen.exe`
  5. `plugins/ferro-cymatic-gallery/native/ferro_gen.exe`
  6. `plugins/fox-manga-chronicles/native/manga_gen.exe`
  7. `plugins/op-stripe-gallery/native/stripe_gen.exe`

*(You can skip `build-native.ps1` for a quick trial of JS-only plugins such as `christmas-rubberhose` using the built-in JS encoder fallback.)*

### 2. Run Locally (Loopback)

```powershell
.\scripts\start-server.ps1
```

Open **[http://127.0.0.1:8787](http://127.0.0.1:8787)** to explore Studio, click **Show now** on any plugin, toggle **Raw browser image**, edit playlists, and test **Schedule**.

### 3. Enable LAN Mode for Your Display & Phone

Stop the loopback server (`Ctrl+C`) and restart bound to `0.0.0.0` **only on a trusted private Wi-Fi network**:

```powershell
$env:INKDECK_HOST = "0.0.0.0"
.\scripts\start-server.ps1
```

Note the **`LAN Device`** URL printed in the startup banner (e.g., `http://192.168.1.50:8787`). Confirm your phone can open that URL before configuring the TRMNL OG. Allow inbound TCP on port `8787` for your private network in Windows Firewall if blocked.

### 4. Build & Flash the TRMNL OG Firmware

Connect the TRMNL OG with a **USB-C data cable**, find its serial port with `pio device list`, and replace `COM5` below with your port:

```powershell
pio run -d firmware -e trmnl_og
.\scripts\flash.ps1 -Port COM5 -Monitor
```

Wait for the `InkDeck OS v1.1.1` banner in the serial monitor (`115200` baud). If the device doesn't enumerate, follow [TRMNL's flashing-mode guide](https://help.trmnl.com/en/articles/11936721-put-your-trmnl-in-flashing-mode). Close the serial monitor before sending USB commands from Studio.

> **Equivalent PlatformIO commands:**
> `pio run -d firmware -e trmnl_og -t upload --upload-port COM5`
> `pio device monitor -d firmware -p COM5 -b 115200`

### 5. First-Time Device Provisioning (3 Methods)

Use your **2.4 GHz Wi-Fi** and the **PC's base LAN URL** (e.g., `http://192.168.1.50:8787` — do **not** append `/api/device/next`).

- **A. Wi-Fi Captive Portal (recommended, wireless):** When unconfigured (or after holding the rear button ~7 s), the OG creates an open AP named **`InkDeck-Setup-XXXX`**. Join it on your phone, open the IP shown on the e-paper screen, enter SSID, password, base server URL, optional token, device name, `panelVariant`, and rotation, then tap **Save & Connect**. *(Portal times out after 10 min and sleeps 5 min.)*
- **B. USB-C from Studio:** Open **First-time USB-C setup → Scan ports** while the setup portal is active (or during the 1.8 s cold-boot serial window), select the COM port, enter credentials + URL, and click **Send to device**.
- **C. Compile-time defaults (`firmware/include/config.local.h`):** Copy `firmware/include/config.local.example.h` to `config.local.h`, or pass `-Ssid` / `-Password` / `-ServerUrl` to `scripts/flash.ps1`. Keep `config.local.h` private — NVS settings override compiled defaults.

### 6. Optional: Start Automatically at Windows Sign-In

```powershell
# Optional: persist LAN binding for your Windows user account (trusted networks only)
[Environment]::SetEnvironmentVariable("INKDECK_HOST", "0.0.0.0", "User")

# Install Startup shortcut (creates InkDeck-Server.lnk)
.\scripts\install-autostart.ps1
```

Logs write to `data/server-autostart.log`. Note that `scripts/run-server-autostart.ps1` waits 6 seconds and skips launch if port `8787` is already listening. To remove autostart: `.\scripts\uninstall-autostart.ps1` (stop any running Node process separately).

---

## Optional Plugin Setup (Photos & World Cities)

- **Photos (`christmas-family-photo` & `family-polaroid-collage`):** The public repo ships numbered placeholders. Drop your own JPEGs into ignored `data/photos/`:
  - `data/photos/christmas.jpg` for Christmas Photo
  - `data/photos/photo1.jpg` through `photo9.jpg` for Family Polaroid Collage (set custom captions in Studio and re-render)
- **Full World Cities Database (`acrylic-weather-cards`):** The repo ships a 12-city starter list (all continents, 2 sample packs). To expand to **170,000+ registered global cities**:
  1. Download `countryInfo.txt` and `cities1000.zip` from [GeoNames](https://download.geonames.org/export/dump/).
  2. Place `countryInfo.txt` and the extracted `cities1000.txt` in `data/geonames/`.
  3. Run `node scripts/build-world-cities.mjs` and restart the server.
- **External Data Notes:** Weather plugins query [Open-Meteo](https://open-meteo.com/); `favrskov-news` scrapes [Din Avis Favrskov](https://dinavis.dk/favrskov/) in Danish. Several daily schedules (greetings, daily logs, card packs) roll over on **Europe/Copenhagen** time.

---

## Environment Configuration Reference

Variables are read directly from the process environment (`server/src/config.js`) — `.env` files are not automatically loaded.

| Variable | Default | Purpose |
| --- | --- | --- |
| `INKDECK_HOST` | `127.0.0.1` | Listen interface. Set `0.0.0.0` on trusted LANs (binding only to a LAN IP can break internal loopback rendering). |
| `INKDECK_PORT` | `8787` | HTTP server port. Update device URL, CLI URL, and firewall rules to match. |
| `INKDECK_CHROME_PATH` | Auto-detect | Explicit path to `chrome.exe`, `msedge.exe`, or `chromium`. |
| `INKDECK_DATA_DIR` | `<repo>/data` | Override location for `state.json`, frames, logs, photos, and card collections (note: voxel/news caches, city script, and autostart log use `<repo>/data`). |
| `INKDECK_TOKEN` | *(empty)* | Optional bearer token guarding management/device routes (see [Security & Network Model](#security--network-model)). |
| `INKDECK_SERVER` | `http://127.0.0.1:8787` | Target server URL used only by `server/cli.js`. |

---

## Binary Frame Protocol (`.inkd` v1)

Defined in `firmware/include/inkd_protocol.h` (all multi-byte fields **little-endian**):

| Offset | Size | Field | Value / Notes |
| :---: | :---: | --- | --- |
| `0` | 4 B | `magic` | ASCII `"INKD"` |
| `4` | 1 B | `version` | `1` |
| `5` | 1 B | `bpp` | `1` (monochrome) or `2` (4-level grayscale) |
| `6` | 1 B | `refreshHint` | `0`=auto, `1`=fast, `2`=full, `3`=clean |
| `7` | 1 B | `flags` | Bit `0`: `FLIP180`, Bit `1`: `DARK_GRAY_LUT` |
| `8` | 2 B | `width` | `800` |
| `10` | 2 B | `height` | `480` |
| `12` | 4 B | `payloadSize` | `48,000` (1-bit) or `96,000` (2-bit) |
| `16` | 4 B | `crc32` | IEEE 802.3 CRC32 (`0xEDB88320`) over payload |
| `20` | 4 B | `frameId` | First 32 bits of SHA-256 hash |
| `24` | `N` B | `payload` | Packed row-major pixels (1-bit: 8 px/byte; 2-bit: 4 px/byte using OG wire map `[0, 2, 1, 3]`) |

Total wire size: **48,024 bytes** (1-bit) or **96,024 bytes** (2-bit).

---

## CLI Reference (`server/cli.js`)

```powershell
node server/cli.js status                                       # Server, active frame & device telemetry
node server/cli.js list                                         # List all installed plugins
node server/cli.js playlists                                    # List all playlists and items
node server/cli.js new-playlist "Office"                        # Create an empty playlist
node server/cli.js push ./my-plugin --playlist=standard         # Validate, upload, render & assign plugin
node server/cli.js render voxel-forest-weather                  # Force fresh render & print pixel stats
node server/cli.js activate fox-manga-chronicles --refresh=full # Switch active plugin on device
node server/cli.js config voxel-forest-weather '{"city":"Aarhus","latitude":56.1629,"longitude":10.2039}'
node server/cli.js clean                                        # Queue black→white anti-burn-in flush
node server/cli.js ports                                        # List USB-C serial ports
node server/cli.js provision COM5 "WiFi" "Pass" http://192.168.1.50:8787
```

---

## HTTP REST API Reference

Routes marked **[T]** run `checkAuth` when `INKDECK_TOKEN` is set (accepts `Authorization: Bearer <token>` or `?token=<token>`).

### Device, Remote & OTA
- `GET /api/device/next` **[T]** — Primary firmware sync endpoint (returns refresh plan, `.inkd` frame URL, SHA-256 hash, sleep duration, peek ticks, or OTA offer)
- `GET /api/device/frame/:pluginId/:hash.inkd` **[T]** — Download verified `.inkd` binary frame (hash-addressed snapshot with strict `pluginId`/`hash` validation)
- `GET /api/device/ota` **[T]** — Download staged OTA firmware binary
- `POST /api/device/clean` **[T]** — Queue anti-burn-in black→white clearing cycle
- `GET /api/remote/manifest` **[T]** — Server-driven live control manifest consumed by the Android Universal Wi-Fi Remote APK

### Profiles (Multi-User Isolated Workspaces)
- `GET /api/profiles` **[T]** / `POST /api/profiles` **[T]** / `PUT /api/profiles/:id` **[T]** / `DELETE /api/profiles/:id` **[T]**
- `POST /api/profiles/switch` **[T]** — Switch active profile (validates optional 4-digit PIN, reloads all stores, plugin dir, watcher & gallery, queues TRMNL refresh)

### Plugins, Rendering, Gallery & Quick Peek
- `GET /api/status` **[T]** — Full server (`2.0.0`), playback, Fair-Deck rotation, power report, device telemetry & history
- `GET /api/plugins` **[T]** / `GET /api/plugins/:id` **[T]** — List or inspect plugins in the active profile
- `POST /api/plugins` **[T]** — Upload/install plugin into the active profile's `plugins/` folder
- `PUT /api/plugins/:id/config` **[T]** / `POST /api/plugins/:id/render` **[T]** / `POST /api/plugins/:id/activate` **[T]** / `DELETE /api/plugins/:id` **[T]** / `POST /api/plugins/reload` **[T]**
- `POST /api/plugins/:id/peek` **[T]** / `DELETE /api/peek` **[T]** — Queue or cancel 1-minute quick peek
- `GET /api/plugins/:id/preview.png`, `GET /api/plugins/:id/raw.png`, `GET /api/preview/current.png` — Public preview PNGs
- `GET /api/gallery` **[T]**, `GET /api/gallery/:id.png`, `POST /api/gallery/sync` **[T]** — Auto-updating PNG gallery

### Playlists, Fair-Deck Rotation, Power & Schedules
- `GET /api/playlists` **[T]** / `POST /api/playlists` **[T]** / `PUT /api/playlists/:id` **[T]** / `POST /api/playlists/:id/duplicate` **[T]** / `DELETE /api/playlists/:id` **[T]**
- `POST /api/playlists/:id/select` **[T]** / `POST /api/playlists/:id/toggle/:pluginId` **[T]**
- `POST /api/playlist` **[T]** / `POST /api/playlist/step` **[T]** / `POST /api/playlist/toggle/:id` **[T]**
- `POST /api/rotation` **[T]** / `POST /api/rotation/reset` **[T]** — Switch `fair-deck` / `round-robin`, toggle `autoPaceInWindow`, or reset cycle
- `POST /api/power` **[T]** — Update global or per-playlist sleep duration & active window
- `GET /api/schedules` **[T]** / `POST /api/schedules/check` **[T]** / `POST /api/schedules` **[T]** / `PUT /api/schedules/:id` **[T]** / `DELETE /api/schedules/:id` **[T]** / `POST /api/schedules/settings` **[T]**

### Studio 2.0 Pages & Data APIs
- `GET /api/timeline` **[T]** — Yearly display history, heatmap & top plugins
- `GET /api/calendar` **[T]** — 12-month visual booking planner (`?year=YYYY`)
- `GET /api/inspiration` **[T]**, `POST /api/inspiration/refresh` **[T]**, `GET /api/inspiration/pinned` **[T]**, `POST /api/inspiration/pin` **[T]**, `PATCH /api/inspiration/pin` **[T]**
- `GET /api/recharge` **[T]**, `GET /api/recharge/reminder.ics` — Recharge planner & `.ics` download
- `GET /api/health` **[T]** — Device health & searchable/CSV-exportable sync log
- `GET /api/backup/manifest` **[T]**, `GET /api/backup/export` **[T]**, `POST /api/backup/import` **[T]**
- `GET /api/settings` **[T]**, `PUT /api/settings` **[T]** — Theme, customTheme, savedThemes, language, peek & calibration prefs

### Phone Companion Pages & APIs
- `GET /done`, `GET /api/done`, `POST /api/done`, `PATCH /api/done/:id`, `DELETE /api/done/:id`
- `GET /intake`, `POST /api/intake/bump`, `GET /api/intake`, `POST /api/intake/boxes`, `PATCH /api/intake/boxes/:id`, `DELETE /api/intake/boxes/:id`, `POST /api/intake/reset`
- `GET /cards`, `GET /api/cards`, `GET /api/cards/:id/field`, `POST /api/cards/open-pack`, `POST /api/cards/page`

### Utilities & USB Provisioning
- `GET /api/geocode` **[T]** — Open-Meteo city search helper for Studio config forms
- `GET /api/usb/ports` **[T]**, `POST /api/usb/command` **[T]**, `POST /api/usb/provision` **[T]**

---

## Wireless Firmware Updates (OTA)

1. Bump `INKDECK_VERSION` in `firmware/platformio.ini`, rebuild, and test on one device over USB first.
2. Stop the server, stage the binary and exact version marker, and restart:
   ```powershell
   pio run -d firmware -e trmnl_og
   Copy-Item firmware/.pio/build/trmnl_og/firmware.bin firmware/ota-release.bin
   Set-Content firmware/ota-version.txt -Value "1.1.1" -Encoding ascii
   ```
3. On normal sync, any device reporting a different non-empty firmware version receives `/api/device/ota`, flashes over HTTP, and reboots. Remove both files to withdraw the release. *(Use only on trusted isolated networks — OTA is plain HTTP without release signing.)*

---

## Repository Structure

```text
InkDeck/
├── firmware/                  # ESP32-C3 PlatformIO firmware (v1.1.1)
│   ├── include/               # Pinout, .inkd protocol, splash RLEs, config.local.example.h
│   └── src/                   # main.cpp, display_engine.cpp, captive_portal.cpp, serial_config.cpp, storage.cpp
├── server/                    # Node.js 24 PC Sync Server & Web Studio (v2.0.0)
│   ├── cli.js                 # Automation & AI agent CLI
│   ├── native/                # adaptive_epaper.cpp + build.bat → adaptive_epaper.exe
│   ├── public/                # 13 Studio pages + nav.js + i18n.js + mobile QR pages (done, intake, cards)
│   └── src/                   # Express API, rotationEngine, profileStore, settingsStore, timelineStore, inspirationStore, scheduler, powerEstimator, pluginManager, renderer
├── plugins/                   # 17 standalone webapps (HTML/CSS/JS + optional data.js & native/*.cpp)
├── android-remote/            # Native Kotlin + Jetpack Compose Universal Wi-Fi TV Remote app (v2.0.0)
├── releases/                  # Compiled installable Android APK (InkDeck-Remote-v2.0.0.apk)
├── scripts/                   # Start, build-native, flash, autostart, Three.js setup, city builder, compare-frames
├── docs/                      # Detailed guides (setup.md, engine.md, firmware.md) + reference screenshots
├── data/                      # Ignored local runtime state, frames, caches, photos, logs & card fields
├── MASTER_PROMPT.md           # Prompt & runtime spec for designing new e-paper plugins
└── AGENT_INSTRUCTIONS.md      # Complete guide for external AI agents pushing plugins
```

---

## Security & Network Model

- **Default is loopback-only (`127.0.0.1`)**. Only switch `INKDECK_HOST=0.0.0.0` on a trusted private home/lab network — **never port-forward InkDeck to the public internet**.
- **HTTP & trust boundary**: uploaded plugins execute server-side `data.js` and are served statically at `/plugin-assets/...` (do not store API keys or secrets inside plugin folders).
- **`INKDECK_TOKEN` scope**: when set, it protects routes marked **[T]** above. It does **not** protect preview PNGs or phone companion pages/APIs (`/done`, `/intake`, `/cards`), and stock Studio frontend requests do not automatically attach a bearer token.
- **Setup AP**: `InkDeck-Setup-XXXX` is an open local AP while active — use it privately and close it immediately after provisioning.

---

## Verification, Diagnostics & Troubleshooting

```powershell
# Automated end-to-end test (spins up temporary server on port 8799)
npm run test:render --prefix server

# Compile firmware without uploading
pio run -d firmware -e trmnl_og

# Compare encoder modes on any PNG
node scripts/compare-frames.mjs docs/hearth-source.png
```

| Symptom | First Check |
| --- | --- |
| `vcvars64.bat` not found | Verify VS 2022 Build Tools (C++ workload) default install path, or update the relevant `build.bat`. |
| `EADDRINUSE` on `8787` | Check `Get-NetTCPConnection -LocalPort 8787 -State Listen` and stop any existing server or autostart instance. |
| Missing `stats.adaptive` in render response | Ensure `server/native/adaptive_epaper.exe` exists and check server stdout for `[ADAPTIVE]` errors. |
| Empty Voxel Forest preview | Confirm `npm ci --prefix server` ran `scripts/setup-three.mjs` and check `consoleErrors` on render. |
| Phone/display cannot reach PC | Confirm startup banner prints a **LAN Device** URL (`INKDECK_HOST=0.0.0.0`), check 2.4 GHz Wi-Fi isolation & Windows Firewall. |
| `wifi_connect_failed` on serial | Recheck 2.4 GHz SSID/password (15 s timeout; offline screen appears after 3 failures). |
| Preview looks right, physical grays look inverted | Confirm `panelVariant` (`0` for standard OG) and verify the `[0, 2, 1, 3]` wire map in `epaperEncoder.js` matches flashed firmware `v1.1.1`. |
| Ghosting or trails on screen | Press **Clean display** in Studio (or hold rear button 2–6 s) and wake the device. |

---

## Developing Plugins & AI Agent Integration

- **[MASTER_PROMPT.md](MASTER_PROMPT.md)** — Minimal plugin template, `window.INKDECK` runtime API, `plugin.json` schema, and e-paper design checklist.
- **[AGENT_INSTRUCTIONS.md](AGENT_INSTRUCTIONS.md)** — Step-by-step guide for external AI agents to inspect state, build plugins, and push them over CLI or HTTP.

---

## Backup, Update & Restore

1. **Back up** (stop server first): copy `data/` privately (`state.json`, `photos/`, `done-log.json`, `intake-log.json`, `weather-cards.json`, `card-fields/`, `fox-manga-state.json`, `family-polaroid-state.json`), plus any custom plugins and `firmware/include/config.local.h`.
2. **Update**: check `git status`, run `git pull --ff-only`, re-run `npm ci --prefix server`, re-run `.\scripts\build-native.ps1`, and re-run `npm run test:render --prefix server`.
3. **Restore**: copy saved folders back, rebuild dependencies, start on loopback (`127.0.0.1`) to verify playlists/bookings/previews, then re-enable LAN mode if desired.

---

## Additional Documentation

- **[docs/setup.md](docs/setup.md)** — Detailed Windows installation, LAN firewalling, env vars, autostart, backup & troubleshooting
- **[docs/engine.md](docs/engine.md)** — Deep dive into the C++17 content-adaptive classifier, CLAHE, unsharp mask, gamma `1.85`, R2 jitter, JJN 12-tap diffusion & JS fallback
- **[docs/firmware.md](docs/firmware.md)** — TRMNL OG hardware pinout, flashing, provisioning, refresh/anti-burn-in policy, OTA & serial diagnostics
- **[MASTER_PROMPT.md](MASTER_PROMPT.md)** — Authoring new e-paper plugins
- **[AGENT_INSTRUCTIONS.md](AGENT_INSTRUCTIONS.md)** — Controlling InkDeck via AI agents & automation

---

*Built as an independent local-first project. Weather data provided by [Open-Meteo](https://open-meteo.com/); news plugin fetches headlines from [Din Avis Favrskov](https://dinavis.dk/favrskov/).*
