# Run the server on Windows

[Home](../README.md) · [Studio](studio.md) · [Firmware](firmware.md) · [Image engine](engine.md) · [HTTP and CLI](api.md)

You can run every Studio screen before connecting a display. For unattended use, choose a PC that stays awake and connected when the display polls. The screen keeps its last image during deep sleep. The firmware can replace it with an offline message after failed connections.

## Install from a clean checkout

1. Install [Git for Windows](https://git-scm.com/downloads/win), [Node.js 24 with npm](https://nodejs.org/en/download) and Chrome or Edge. The server uses Playwright Core with an installed browser.
2. For the full set of plugins install [Visual Studio 2022 Build Tools](https://visualstudio.microsoft.com/vs/older-downloads/) with [Desktop development with C++](https://learn.microsoft.com/en-us/cpp/build/vscpp-step-0-installation?view=msvc-170), including the x64 compiler and Windows SDK. The supplied batch files use the default 2022 Build Tools path.
3. Open a new PowerShell window in a writable folder. Run each step in order and resolve errors before continuing. The reference build used Node 24.16 and npm 11.13.

```powershell
git --version
node --version
npm --version
git clone https://github.com/Tourettes99/InkDeck.git
Set-Location InkDeck
npm ci --prefix server
.\scripts\build-native.ps1
Get-ChildItem server/native/*.exe,plugins/*/native/*.exe -Name
```

`npm ci` installs the lockfile dependencies and runs [setup-three.mjs](../scripts/setup-three.mjs) to copy Three.js and its license into the voxel plugin. If installation scripts were disabled, run `node scripts/setup-three.mjs` after installing dependencies. The [build script](../scripts/build-native.ps1) runs each native `build.bat` and stops on a failure. Expect seven executables.

| Output | Used for |
| --- | --- |
| `adaptive_epaper.exe` | Automatic image conversion for all plugins |
| `pour_gen.exe` | Acrylic Weather Cards |
| `bauble_gen.exe`, `hearth_gen.exe` | Generative Ornaments and Christmas Hearth |
| `ferro_gen.exe`, `manga_gen.exe`, `stripe_gen.exe` | Ferro-Cymatic, Fox Manga and Op-Stripe |

For a limited trial, skip the native build and use Rubber Hose Countdown with the JS encoder. The full render test assumes a complete install. The repository ships source. Rebuild after changing C++ files. The Windows scripts and executable paths are the supported path described here.

## Prove the installation locally

```powershell
npm run test:render --prefix server
.\scripts\start-server.ps1
```

The [test](../server/src/test-render.js) needs port 8799 free. It starts a temporary loopback server, renders the installed plugins, checks browser errors and ink coverage, opens Studio and the phone pages, then simulates a device download, CRC, skip and clean. It uses a temporary state directory. Weather and news can still update repository caches. Live data and browser fonts can change the pictures.

Keep the second command running. Equivalent launchers are `npm start --prefix server` and `node server/src/index.js`. Open [Studio](http://127.0.0.1:8787). In a second terminal at the repository root, try the following.

```powershell
node server/cli.js status
node server/cli.js list
node server/cli.js render christmas-rubberhose
```

Expect 14 bundled plugins, a rendered preview and an empty `consoleErrors` array. **Waiting for device** is normal until the first sync. Check [image conversion](engine.md) if the auto profile is missing. Use Ctrl+C in the server terminal to stop it.

## Make the PC reachable

**Only use LAN mode on a network where you trust the other clients.** The server uses HTTP. Without a token, a reachable client can change playback, access USB operations and upload plugins with server-side JavaScript. Plugin files including `data.js` are served as static assets. Keep credentials outside them. Even with a token, previews, phone logs, counters and card actions remain accessible. Keep the port off the public internet.

1. Stop the local instance. In the server terminal run the following.

   ```powershell
   $env:INKDECK_HOST = "0.0.0.0"
   .\scripts\start-server.ps1
   ```

2. Choose the printed **LAN Device** address for the Wi-Fi or Ethernet adapter that reaches your display. An example is `http://192.168.1.50:8787`. Use the actual PC address, including scheme and port. `0.0.0.0` is a listening address. On the display, `localhost` points back to the display.
3. Test that URL from a phone on the same private network. If blocked, check guest/client isolation, VPN routes and the PC firewall. Limit inbound TCP access to the chosen port, private network and trusted clients. Keep loopback available for the headless renderer.
4. Use this base URL in [device setup](firmware.md). Reserve the PC address in your router if it changes frequently. Check QR destinations after changing adapters or ports. [Phone plugins](plugins.md) can override the default link.

To return to loopback, stop the server, set `$env:INKDECK_HOST = "127.0.0.1"` and restart. Changes to a terminal's environment only affect new processes started from that terminal.

## Configuration reference

Set variables before launch. The [server configuration](../server/src/config.js) reads the process environment directly. A `.env` file alone has no effect.

| Variable | Default | When to change it |
| --- | --- | --- |
| `INKDECK_HOST` | `127.0.0.1` | Use `0.0.0.0` for trusted LAN use. Binding only to a LAN IP can break internal loopback requests. |
| `INKDECK_PORT` | `8787` | Pick a free port and change device, CLI and QR URLs together. |
| `INKDECK_CHROME_PATH` | Auto-detect | Absolute path to `chrome.exe` or `msedge.exe` if installed elsewhere. |
| `INKDECK_DATA_DIR` | Repository `data/` | Use an absolute, writable folder for a separate state and frame store. See exceptions below. |
| `INKDECK_TOKEN` | Empty | Optional bearer token for [guarded routes](api.md). Use the same value on the device and in the CLI terminal. Stock Studio requests omit it, so management requests can fail with 401. |
| `INKDECK_SERVER` | `http://127.0.0.1:8787` | CLI target only. Set in the terminal running `server/cli.js`. |

For example, to try a different port and state directory in a separate terminal, run the following from the root.

```powershell
$env:INKDECK_HOST = "127.0.0.1"
$env:INKDECK_PORT = "8890"
$env:INKDECK_DATA_DIR = Join-Path $PWD "data\trial"
node server/src/index.js
```

This shares plugin source files with the original instance. Avoid concurrent editing, installation or deletion of plugins across instances.

## Start at Windows sign-in

Test interactive startup first. Run `.\scripts\install-autostart.ps1` once for the current Windows user. It creates `InkDeck-Server.lnk` in Startup. At sign-in, [the hidden launcher](../scripts/start-hidden.vbs) runs [PowerShell](../scripts/run-server-autostart.ps1), waits six seconds and exits if anything already listens on **8787**. The duplicate check is fixed to that port even with a custom port.

The shortcut will not inherit a temporary PowerShell setting. If you have chosen LAN access on a dedicated trusted PC, you can persist it for this user with the command below. This affects future InkDeck launches for the entire account, including launches on other networks.

```powershell
[Environment]::SetEnvironmentVariable("INKDECK_HOST", "0.0.0.0", "User")
```

After the next sign-in, check `Get-Content .\data\server-autostart.log -Tail 30` and repeat the phone test. To undo the setting, restore the previous user value or pass `$null` as the value if it was previously unset. Run `.\scripts\uninstall-autostart.ps1` to remove the shortcut. That leaves any running process alive. Identify the listener with `Get-NetTCPConnection -LocalPort 8787 -State Listen` before stopping a background instance. Reinstall the shortcut after moving the repository.

## Back up, update and restore

- Stop the server before copying state. Save the configured data directory privately, including `state.json`, photos, logs, collections, generated card fields and progression data. The frame cache can be regenerated. Screenshots, logs and device history may contain personal information.
- Also back up custom plugin directories, local assets, environment settings and any `firmware/include/config.local.h` separately. The voxel weather and Favrskov caches, city import script and sign-in log use repository `data/` even when the main store is redirected.
- Review `git status` for local edits. On a clean checkout run `git pull --ff-only`, repeat `npm ci --prefix server` and the native build, then re-run the tests. Updating the PC does not flash the device. Check for staged [OTA files](firmware.md#wireless-updates) before restarting.
- To restore, stop the server, restore the saved folders and variables, rebuild dependencies and start locally first. Verify playlists, bookings, a photo preview and phone data before enabling LAN access.

## Troubleshooting by symptom

| Symptom | Check |
| --- | --- |
| PowerShell cannot run `npm.ps1` | Try `npm.cmd ci --prefix server`. Use `node server/src/index.js` for direct startup. |
| `vcvars64.bat` missing | Check `C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat`. For a different installation, adjust each affected batch file. |
| `EADDRINUSE` or two copies | Inspect the listener and sign-in shortcut. Stop the known server or choose a free port. |
| Empty voxel preview | Confirm Three.js was copied, the browser path works and the render response has no WebGL or module errors. |
| Studio works only on the PC | Verify the startup banner shows a LAN URL. Check network and firewall before reflashing. |
| Studio loads but status fails | Compare `INKDECK_TOKEN` in both terminals and check for HTTP 401. |
| Page changes but panel stays put | Look at last sync and sleep deadline. Try a short wake after queuing a plugin. Check [device diagnostics](firmware.md#diagnostics) if the timestamp never changes. |
