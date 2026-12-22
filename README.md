# InkDeck

Turn an **800 × 480 TRMNL OG** into a self-hosted e-paper display. Build screens with HTML, CSS and JavaScript, preview the converted pixels in your browser and schedule what appears on the device. A PC renders each frame. The ESP32-C3 wakes over Wi-Fi, downloads the image and returns to deep sleep.

You can try the Studio and all 14 plugins before flashing any hardware. InkDeck is an independent project. It runs without a TRMNL cloud account.

![Voxel Forest Weather showing a Copenhagen forecast as a four-tone winter landscape](docs/voxel-forest-weather.png)

| Fox Manga Chronicles | Op-Stripe Vector Gallery | Christmas Hearth |
| --- | --- | --- |
| [![Fox comic](docs/fox-manga-chronicles.png)](docs/fox-manga-chronicles.png) | [![Geometric stripes](docs/op-stripe-gallery.png)](docs/op-stripe-gallery.png) | [![Fireplace and stockings](docs/christmas-hearth-shaders.png)](docs/christmas-hearth-shaders.png) |

These are renderer previews. Open any image to inspect the output at its original resolution.

## Run the Studio on Windows

The full build uses **Node.js 24**, **Google Chrome or Microsoft Edge** and **Visual Studio 2022 Build Tools** with the Desktop development with C++ workload. The batch files expect the default Build Tools installation path. Use PowerShell from the repository root.

```powershell
git clone https://github.com/Tourettes99/InkDeck.git
cd InkDeck
npm ci --prefix server
.\scripts\build-native.ps1
.\scripts\start-server.ps1
```

Open [InkDeck Studio](http://127.0.0.1:8787). Choose **Show now** on a plugin, then **Save & refresh** after changing its settings. Check the plugins you want in a playlist and use **Schedule** to set active hours, weekdays or date ranges. Battery life figures are estimates.

The install step copies Three.js from the locked npm dependency into the voxel plugin. The build step compiles the adaptive encoder and six art generators. Without those executables, the server can still use its JavaScript encoder and run plugins such as the Christmas countdown.

If the renderer cannot find Chromium, set `$env:INKDECK_CHROME_PATH` to the browser executable before starting the server. Set `$env:INKDECK_PORT` to change the default port of 8787.

## Connect a TRMNL OG

**Keep InkDeck on a trusted network.** The server starts on loopback. LAN mode also exposes Studio controls, plugin uploads, previews and phone pages. Uploaded plugins can run JavaScript on the PC. Only install code you trust. Do not forward the port to the internet. The optional `INKDECK_TOKEN` guards selected API routes. It does not cover every page or preview, and Studio does not automatically supply a token.

1. Stop the local server with Ctrl+C. To allow the display and your phone to connect, restart it in the same PowerShell session with LAN access enabled.

   ```powershell
   $env:INKDECK_HOST = "0.0.0.0"
   .\scripts\start-server.ps1
   ```

2. Note the **LAN Device** URL printed by the server. Check that the phone can reach it over your private Wi-Fi. Leave the server running.
3. Install PlatformIO Core and connect the **ESP32-C3 TRMNL OG** with a USB-C data cable. Check the board and [pin assignments](firmware/include/inkdeck_config.h) before flashing. Uploading replaces the installed firmware. In a second terminal at the repository root, substitute the actual serial port for `COM5`.

   ```powershell
   pio run -d firmware
   .\scripts\flash.ps1 -Port COM5 -Monitor
   ```

4. Connect to the device’s temporary `InkDeck-Setup-XXXX` network. Open the address shown on the panel and enter your 2.4 GHz Wi-Fi details and the PC’s LAN URL. You can also configure the device over USB from Studio.

| Rear button | Action |
| --- | --- |
| Tap | Wake and sync or advance the playlist |
| Hold for 2 to 6 seconds | Run a black-and-white clearing cycle and refresh |
| Hold for about 7 seconds | Reopen Wi-Fi setup |

The firmware compares frame hashes to skip unchanged images and verifies the downloaded payload with CRC32. Each `.inkd` file has a 24-byte header and either 48,000 bytes of monochrome pixels or 96,000 bytes of four-level grayscale pixels.

## Explore the plugins

| Collection | Plugins |
| --- | --- |
| Live information | Voxel Forest Weather, Din Avis Favrskov |
| Art and comics | Ferro-Cymatic Gallery, Op-Stripe Vector Gallery, Fox Manga Chronicles |
| Daily routines | Good Morning 3000, Completed Tasks, Daily Counters |
| Seasonal displays | Rubber Hose Countdown, Generative Ornaments, Christmas Hearth |
| Photos | Christmas Photo, Family Polaroid Collage |
| Collectibles | Acrylic Weather Cards |

**Phone controls.** Open `/done`, `/intake` or `/cards` on the same server, or scan the code on the display in LAN mode. Logs, collections, device state and rendered frames stay under the ignored `data/` directory. Several daily features use Copenhagen time.

**Photos.** The examples use numbered placeholders. Add a JPEG at `data/photos/christmas.jpg` or up to nine JPEGs named `data/photos/photo1.jpg` through `photo9.jpg`. Set their captions in Studio and render again. Anyone with access to the server can see rendered previews.

**External data.** Weather plugins use [Open-Meteo](https://open-meteo.com/). The news plugin displays headlines in the original Danish from [Din Avis Favrskov](https://dinavis.dk/favrskov/). These features need internet access for fresh data.

**Weather cards.** A starter list of 12 cities lets you try two five-card packs. To expand the collection, download `countryInfo.txt` and `cities1000.zip` from [GeoNames](https://download.geonames.org/export/dump/). Place `countryInfo.txt` and the extracted `cities1000.txt` in `data/geonames/`, run `node scripts/build-world-cities.mjs` and restart the server.

## Develop and test

- [Build a screen](MASTER_PROMPT.md) with a minimal plugin, runtime reference and e-paper design checklist.
- [Control InkDeck](AGENT_INSTRUCTIONS.md) from the CLI or HTTP API.

```powershell
npm run test:render --prefix server
pio run -d firmware
```

The test starts a temporary server on port 8799, renders the bundled plugins, checks the web pages and simulates device sync, frame validation, unchanged-frame skipping and a cleaning request. The PlatformIO command compiles firmware without uploading it. Neither test measures the behavior of a physical panel.
