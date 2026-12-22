# Design an InkDeck screen

Build a single-screen web app for the 800 × 480 TRMNL OG. The PC runs the page in headless Chromium and sends a still image to the panel. Make the most important information readable at a glance. The person looking at the panel cannot scroll, hover or click.

## Start with a working example

Create `plugins/hello-ink/` and save the following two files. Keep the directory name and manifest ID identical. Use 2–64 lowercase letters, digits, underscores or hyphens, beginning with a letter or digit.

### plugin.json

```json
{
  "id": "hello-ink",
  "name": "Hello Ink",
  "description": "A customizable message for the day.",
  "entry": "index.html",
  "mode": "1bit",
  "dither": "threshold",
  "threshold": 148,
  "contrast": 1.08,
  "crispText": true,
  "waitForReady": true,
  "timeoutMs": 15000,
  "refreshSeconds": 300,
  "configSchema": {
    "message": { "type": "text", "label": "Message" }
  },
  "defaultConfig": { "message": "One thing at a time." }
}
```

### index.html

```html
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Hello Ink</title>
<style>
  * { box-sizing: border-box }
  body { margin: 0; width: 800px; height: 480px; overflow: hidden;
         background: white; color: black; font: bold 24px Arial, sans-serif;
         display: grid; grid-template-rows: auto 1fr; padding: 36px }
  header { border-bottom: 4px solid; padding-bottom: 16px; letter-spacing: 3px }
  main { align-self: center; font-size: 64px; line-height: 1.08; overflow-wrap: anywhere }
</style>
<header>DAILY NOTE</header>
<main id="message"></main>
<script>
  const ink = window.INKDECK;
  document.getElementById('message').textContent =
    String(ink.config.message || 'Hello Ink').slice(0, 40);
  document.fonts.ready.then(() => ink.ready());
</script>
</html>
```

## Load data before drawing

The optional `data.js` file runs on the PC. Export an async function that accepts `{ config, device, pluginId }` and returns JSON-compatible data. The server caps the fetcher timeout at 12 seconds. Set a shorter network timeout and supply a useful fallback. Keep secrets in the server environment and out of files served by the plugin.

```js
export default async function fetchData({ config }) {
  if (!config.feedUrl) return { offline: true };
  try {
    const response = await fetch(config.feedUrl, { signal: AbortSignal.timeout(6000) });
    if (!response.ok) return { offline: true };
    const { headline } = await response.json();
    return { headline: String(headline || '') };
  } catch {
    return { offline: true };
  }
}
```

The example fetcher needs a trusted `feedUrl` in the configuration. To show its result, read `ink.data.headline` before falling back to `ink.config.message`.

| Browser property | Contents |
| --- | --- |
| `window.INKDECK.config` | Manifest defaults merged with saved settings |
| `.data` | Fetcher result or an empty object |
| `.device` | Available telemetry such as battery percentage, voltage and signal strength |
| `.meta` | Dimensions, mode, dither and render timestamp |
| `.pluginId` | Plugin identifier |
| `.ready()` | Signal completion after fonts, images, canvas or WebGL are ready |

## Tune for e-paper

- Design at 1× scale. Use integer pixel positions, bold strokes, explicit sizes and generous margins. Avoid tiny gray text.
- Use black and white for type and QR codes. For four-level graphics start with `#000`, `#555`, `#aaa` and `#fff`.
- For manual conversion, try `threshold` for text or `atkinson`, `floyd-steinberg` and `bayer` for monochrome artwork. Try `quantize`, `atkinson-4gray` or `floyd-4gray` with `2bit`. The native adaptive encoder can select a different output profile. Inspect the returned `bpp` and `stats`.
- Use `text`, `textarea`, `number`, `select`, `boolean` or `city` for Studio settings. Check the [voxel plugin manifest](plugins/voxel-forest-weather/plugin.json) for examples.
- Choose an update interval that matches the data. A clock showing seconds will be stale between syncs.

## Review the result

Run `node server/cli.js render hello-ink`. Check for an empty `consoleErrors` array. Inspect `data/frames/hello-ink/preview.png` at 100% zoom for clipped text, blank areas and lost contrast. Try a long message and missing data. Compare with the raw browser image if the output looks muddy. Use the [CLI or API guide](AGENT_INSTRUCTIONS.md) to activate the finished screen.
