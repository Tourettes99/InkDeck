# Control InkDeck from the CLI or HTTP

Use this guide to build, inspect and deliver a plugin from an automation or coding assistant. Work from the repository root. Start the server using the [setup guide](README.md) and follow the [screen design guide](MASTER_PROMPT.md) when creating a plugin.

## Check the connection

```powershell
node server/cli.js status
node server/cli.js list
```

The CLI connects to `http://127.0.0.1:8787` by default. Set `INKDECK_SERVER` to change the URL. If the server requires a token, set `INKDECK_TOKEN` in the CLI environment or send an `Authorization: Bearer <token>` header in API requests. Never put a real token in a plugin bundle.

## Render and review

When editing an installed plugin, save its files under `plugins/<id>/`. InkDeck watches this folder. Request a fresh render to get explicit diagnostics.

```powershell
node server/cli.js render hello-ink
```

Inspect the returned `consoleErrors`, `stats.blackPct`, `bpp` and `previewUrl`. Check the 800 × 480 converted preview at full size. The binary frame is stored alongside it in `data/frames/hello-ink/latest.inkd`. An all-white or nearly solid image usually warrants a second look.

## Send a plugin from another directory

```powershell
node server/cli.js push ./hello-ink --no-activate
node server/cli.js activate hello-ink --refresh=full
```

A push uploads the directory and renders it. It adds the plugin to the active playlist unless you specify `--playlist=<id>`. The `--no-activate` flag prevents an immediate switch. Review the directory before uploading, including static assets. A matching ID can overwrite existing files.

For HTTP clients, send a JSON bundle to `POST /api/plugins`. This example contains a complete static screen.

```json
{
  "id": "studio-note",
  "activate": false,
  "render": true,
  "manifest": {
    "id": "studio-note",
    "name": "Studio Note",
    "mode": "1bit",
    "dither": "threshold",
    "entry": "index.html"
  },
  "files": {
    "index.html": "<!doctype html><html lang='en'><title>Studio Note</title><body style='margin:48px;font:bold 64px Arial;color:black;background:white'>Back at noon.</body></html>"
  }
}
```

Check `render.consoleErrors` and `render.previewUrl` in the response. Include `playlistId` or `playlistIds` to choose a destination. To update a setting without replacing the plugin, send a request like this one for the screen design example.

```powershell
Invoke-RestMethod -Method Put -Uri 'http://127.0.0.1:8787/api/plugins/hello-ink/config' -ContentType 'application/json' -Body '{"render":true,"config":{"message":"Back at noon."}}'
```

## API reference

| Request | Purpose |
| --- | --- |
| `GET /api/status` | Check server, playback and device telemetry |
| `GET /api/plugins` | List manifests, effective settings and render statistics |
| `POST /api/plugins` | Create or update a trusted bundle |
| `PUT /api/plugins/:id/config` | Merge configuration and renderer settings |
| `POST /api/plugins/:id/render` | Fetch data and render |
| `GET /api/plugins/:id/preview.png` | Inspect the converted frame |
| `GET /api/plugins/:id/raw.png` | Inspect the original browser screenshot |
| `POST /api/plugins/:id/activate` | Select a plugin with `refreshMode` set to `auto`, `fast`, `full` or `clean` |
| `DELETE /api/plugins/:id` | Remove the installed plugin and its files |
| `GET /api/playlists` | List playlists and the active selection |
| `POST /api/playlists` | Create a playlist with `name`, `items` and optional `activate` |
| `POST /api/playlists/:id/select` | Select a playlist |
| `POST /api/playlists/:id/toggle/:pluginId` | Toggle playlist membership |
| `POST /api/playlist` | Change playback mode or sleep interval |
| `GET /api/schedules` | Review scheduled playlists |
| `POST /api/device/clean` | Request a clearing cycle at the next sync |
| `GET /api/usb/ports` | List serial ports |
| `POST /api/usb/provision` | Send Wi-Fi and server settings over USB |

Activation queues the frame. The display fetches it at the next wake, or when the rear button is tapped. Check the device’s last sync and displayed plugin before reporting that a physical screen changed.
