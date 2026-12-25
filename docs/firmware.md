# TRMNL OG firmware · 800 × 480 · 2-bit grayscale

[Home](../README.md) · [Set up the PC](setup.md) · [Image engine](engine.md) · [Device protocol](api.md#device-sync) · [Playback](studio.md)

**Target hardware is the TRMNL OG with ESP32-C3 and a 7.5-inch 800 × 480 display.** The included InkDeck **1.1.0** firmware drives the UC8179 in **2-bit mode with four physical shades**. It also accepts 1-bit frames. The server chooses a depth for each picture. A 1-bit text screen on this device is expected. Try Christmas Hearth for a typical 2-bit frame and inspect the actual depth in Studio.

The PC server reports its own version, 2.0.0. Check the device's serial banner or firmware telemetry for the firmware version. This guide covers the supplied custom firmware. Uploading it replaces the currently installed firmware. Check the hardware first and keep a USB recovery path available.

## Hardware and build

The [pin definitions](../firmware/include/inkdeck_config.h) describe the integrated OG board. The PlatformIO board ID supplies the build target. A bare development board would also need compatible display hardware and wiring.

| Function | GPIO or setting |
| --- | --- |
| SPI clock, MOSI, CS | 7, 8, 6 at 8 MHz |
| Reset, data/command, busy | 10, 5, 4 |
| Rear button | 2, active low, wake source |
| Battery sense | 3, 1:2 divider |
| I²C SDA, SCL definitions | 21, 20 |

1. [Start the server in LAN mode](setup.md#make-the-pc-reachable) and confirm a phone can reach its base URL.
2. Install [PlatformIO Core](https://docs.platformio.org/en/latest/core/installation/methods/installer-script.html) and enable its [shell commands](https://docs.platformio.org/en/latest/core/installation/shell-commands.html). The reference build used Core 6.2.0. For the default installer location in a fresh PowerShell session, try `$env:Path = "$env:USERPROFILE\.platformio\penv\Scripts;$env:Path"` if `pio` is missing.
3. From the repository root, compile before connecting a device. The first run downloads toolchains and libraries. Check that no old `firmware/include/config.local.h` is embedding settings you no longer want.

```powershell
pio --version
pio run -d firmware -e trmnl_og
pio device list
```

[platformio.ini](../firmware/platformio.ini) selects Espressif32 6.10.0, Arduino, `esp32-c3-devkitc-02`, 80 MHz CPU, 40 MHz QIO flash, `min_spiffs.csv`, ArduinoJson 7.3.1 and a pinned bb_epaper revision. The build flag sets `INKDECK_VERSION` to 1.1.0. The fallback define in the header applies only when the build omits that flag.

### Flash over USB-C

Power on the OG and use a data cable. Run `pio device list` again. Identify the port that appeared. Close serial monitors before uploading. If the device is asleep or fails to enumerate, follow [TRMNL's flashing-mode guide](https://help.trmnl.com/en/articles/11936721-put-your-trmnl-in-flashing-mode). Replace `COM5` with your port.

```powershell
.\scripts\flash.ps1 -Port COM5 -Monitor
```

The [script](../scripts/flash.ps1) builds, uploads at 460800 and opens the 115200 baud monitor. Always supply the port when other serial devices are attached. Its automatic choice is the first enumerated port. The equivalent commands are below. Use one upload method.

```powershell
pio run -d firmware -e trmnl_og -t upload --upload-port COM5
pio device monitor -d firmware -p COM5 -b 115200
```

Check the startup line for `InkDeck OS v1.1.0`. Close the monitor before sending USB commands. A saved configuration may survive uploading. To return to the manufacturer's firmware, consult the [manual recovery guide](https://help.trmnl.com/en/articles/10271569-manually-flash-firmware) and [stock flasher](https://trmnl.com/flash).

## Choose one setup method

Use your 2.4 GHz Wi-Fi and the **PC's LAN URL** including port, for example `http://192.168.1.50:8787`. Do not append `/api/device/next`. The device adds the paths itself.

### A. USB from Studio

1. Leave the USB cable attached and release the serial port. For a practical setup window, keep the setup portal open. It starts automatically when either the SSID or server URL is missing. Otherwise hold the rear button until setup appears.
2. On the PC open **First-time USB-C setup → Scan ports**. Select the OG port. Enter the SSID, password and server URL, then choose **Send to device**.
3. Watch for a successful response and the first sync. If the serial command times out, reopen setup and retry. A normal timer or button wake has no general serial configuration window. A cold boot listens for only 1,800 ms, extended to 2,500 ms from incoming serial activity.
4. The simple provisioning endpoint defaults to an empty token, name `InkDeck-OG`, rotation off and panel 0. For a custom token, panel or name, use the portal or send the full [USB request](api.md#usb) instead. A partial `config` command preserves omitted fields.

### B. Temporary Wi-Fi portal

The [portal](../firmware/src/captive_portal.cpp) uses an **open access point**. It can prefill the saved password and token in its HTML. Use it in a private location and close it promptly. Avoid sharing its page or network details.

1. Join `InkDeck-Setup-XXXX` on a phone. The suffix identifies the device. Stay connected even when the phone reports no internet. If the captive page does not open, enter the HTTP address shown on the display.
2. Enter the credentials, base URL, optional matching API token and device name. Choose the appropriate panel profile and rotation.
3. Select **Save & Connect**. The OG saves settings and restarts. Rejoin your normal network to open Studio. The portal times out after ten minutes and the device then sleeps for five minutes.

| `panelVariant` | 1-bit driver | 2-bit driver |
| --- | --- | --- |
| 0 | Standard | Standard four-gray |
| 1 | Gen 2 | Gen 2 four-gray |
| 2 | Standard | Darker V2 four-gray lookup table |

Start with 0 for the standard OG. The frame's dark-gray flag also selects the V2 four-gray table, even when variant 1 is selected. Device rotation and the frame's flip flag combine by XOR. Enabling both cancels the 180° rotation.

### C. Local build defaults

For a private build, copy [config.local.example.h](../firmware/include/config.local.example.h) to `firmware/include/config.local.h` and fill the defaults locally. Alternatively the flash script accepts `-Ssid`, `-Password` and `-ServerUrl`. Passing `-Ssid` rewrites the header with an empty token and default name. An omitted URL is guessed from a local adapter on port 8787. Passing only `-ServerUrl` prints a URL without writing the header.

Avoid putting passwords in shell history. Keep the header and any binaries built from it private. Omitting `-Ssid` on a subsequent build leaves the old header in place. [Storage](../firmware/src/storage.cpp) reads the `inkdeck` NVS namespace first and falls back to compiled defaults. The serial `reset` command removes only SSID, password and server URL. Compiled defaults can take effect again after reset.

## Verify the first sync

1. In Studio choose **Show now** on Christmas Hearth. Confirm the preview has detail and shows **2-bit**. The native generator must be built.
2. Wake the OG. Expect Wi-Fi, a sync plan, frame verification, an `[EPD]` render line and `[SLEEP]`. Studio should show a recent sync. Compare the panel to the preview at original size, including the two middle grays.
3. Queue a black-and-white screen such as Completed Tasks. Check that changing depth causes a full refresh. Let a static screen repeat on a timer to test the unchanged-frame skip. A button tap can advance the playlist.
4. Request **Clean display** once. On the next sync expect a black pass, a white pass and the requested image. The current sleep timer must expire or the device must wake manually.

These are checks to perform on your own OG. The repository test simulates the network exchange. It cannot verify waveforms, battery life, a physical button or a real flash.

| Rear button while waking | Result |
| --- | --- |
| Release before 2 seconds | Send `next`. A queued activation or preview can take priority over advancing. |
| Hold for 2 to under 6.5 seconds | Send `clean` and request a clearing cycle. |
| Hold until setup appears, about 7 seconds | Reopen the setup portal. The firmware threshold is 6,500 ms from gesture detection. |

## Refresh policy

[main.cpp](../firmware/src/main.cpp) handles one wake at a time. Cold startup shows a welcome screen and clears the cached frame hash. Wi-Fi connects, telemetry goes to the PC, then the device checks for an update before deciding whether to download pixels.

- An unchanged plan **or** a matching local hash normally skips drawing. Cold boot, a short press, recovery from the PC-offline screen and a required clean bypass this check. A full hint alone may still be skipped for an identical image.
- A download must pass header, length and payload CRC checks. The radio is turned off before rendering. The complete payload occupies 48,000 or 96,000 bytes. The [display driver](../firmware/src/display_engine.cpp) streams two bitplanes through a 100-byte row buffer, avoiding a second full display buffer. It sleeps the panel after refresh.
- A required clean takes priority. **Every 2-bit update uses a full grayscale waveform.** For 1-bit, a depth change, explicit full request, full interval or fast streak limit requires a full update. Otherwise `auto` or `fast` can use fast refresh if the panel supports it. The streak limit is 1–10, default 4.
- The full interval is four hours of accumulated timer sleep and applies on a refresh. The clean interval is 24 hours and can interrupt an unchanged skip. These counters advance on timer wakes. They are not calendar alarms. The device checkpoints total refreshes to NVS every five refreshes.
- Timer sleep is clamped to 15 seconds through seven days, default five minutes. GPIO 2 can wake the device earlier. The battery figure averages 16 ADC readings, doubles the measured voltage and maps 3,300–4,200 mV linearly to a percentage. Treat it as an estimate.

**Older InkDeck 1.0.0 firmware.** The server caps each sleep at one day and requests monochrome settings for nominal 2-bit plugins. That compatibility branch sets `mode` without passing the encoder's `forceMode`. With the native classifier enabled, a simulated 1.0.0 client received a 96,024-byte 2-bit frame. Use the supplied 1.1.0 firmware for this OG setup. This limitation belongs to the old client path.

## Wireless updates

There is no need to publish an OTA file for a normal USB install. The following is for operators intentionally updating **all compatible devices on the server**. Use trusted firmware and an isolated network. The application downloads over HTTP and has no separate release-signature check. Keep stable power and USB recovery available.

1. Choose a new firmware version in `firmware/platformio.ini`. Rebuild and test it over USB on one OG first. Check that no personal credentials are embedded.
2. Stop the server before replacing an older staged pair. Copy the application image, then write the **exact compiled version** to the marker. Below, `1.1.0` is an example for the current unmodified build.

   ```powershell
   pio run -d firmware -e trmnl_og
   if ($LASTEXITCODE -ne 0) { throw "Firmware build failed" }
   Copy-Item firmware/.pio/build/trmnl_og/firmware.bin firmware/ota-release.bin
   Set-Content firmware/ota-version.txt -Value "1.1.0" -Encoding ascii
   ```

3. Restart the server. A normal sync offers `/api/device/ota` when both files exist and the device reports a nonempty version **different** from the marker. This can also downgrade devices. A quick preview uses its own response. The firmware streams the update and reboots on success.
4. Verify the new version on the next sync. A mismatched marker can cause repeated offers. To withdraw the update move the binary and marker out of `firmware/`. The binary endpoint remains available as long as the binary is present, even without the marker. Keep both files out of commits.

## Diagnostics

| Serial output or symptom | Interpretation and next step |
| --- | --- |
| No port or busy port | Check power, data cable, flashing mode, changed COM number and other monitors. Use 115200 baud. |
| `wifi_connect_failed` | Recheck 2.4 GHz SSID and password. Connection timeout is 15 seconds. Retries grow by five minutes to 30. A Wi-Fi offline screen appears after three consecutive failures. |
| `sync_http_*` or `sync_json_invalid` | Test the PC URL, port, firewall and token. The PC-offline screen appears after two failures or immediately on cold boot or a short press. Retries are 2, 10, 20 and then 30 minutes. Successful recovery shows a welcome screen and refreshes the frame. |
| Frame header, allocation, truncation or CRC error | Check frame length and the [binary layout](api.md#inkd-version-1), server logs, free heap and Wi-Fi stability. Retry uses the shorter of the requested sleep and 120 seconds. |
| Unexpected reboot | Check the serial log, power and update marker. The firmware configures a 90-second watchdog. |
| Preview correct but gray order wrong | Verify OG variant and the [wire-level gray mapping](engine.md#from-preview-to-glass). Test one known image after a clean cycle. |

To customize startup graphics, inspect [generate-splash-screens.mjs](../scripts/generate-splash-screens.mjs). Running `node scripts/generate-splash-screens.mjs` from the repository root regenerates the 800 × 480 assets and [embedded header](../firmware/include/splash_screens.h). Rebuild and upload to change those screens.
