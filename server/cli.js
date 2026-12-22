#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

// ============================================================================
// InkDeck 1.0 CLI - For Users and AI Agents
// Usage:
//   node server/cli.js status
//   node server/cli.js list
//   node server/cli.js push <plugin-dir> [--no-activate] [--refresh=full|fast|clean|auto]
//   node server/cli.js render <plugin-id>
//   node server/cli.js activate <plugin-id> [--refresh=full|fast|clean|auto]
//   node server/cli.js config <plugin-id> '<json>'
//   node server/cli.js clean
//   node server/cli.js ports
//   node server/cli.js provision <COMx> <ssid> <password> [serverUrl]
// ============================================================================

const SERVER_URL = (process.env.INKDECK_SERVER || 'http://127.0.0.1:8787').replace(/\/+$/, '');
const TOKEN = process.env.INKDECK_TOKEN || '';

async function api(method, endpoint, body = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;
  const res = await fetch(`${SERVER_URL}${endpoint}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`HTTP ${res.status}: ${text}`);
  }
  if (!res.ok || json.ok === false) {
    throw new Error(json.error || `HTTP ${res.status}`);
  }
  return json;
}

function collectFiles(dir, base = dir, out = {}) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name.startsWith('.')) continue;
    const full = path.join(dir, ent.name);
    const rel = path.relative(base, full).replace(/\\/g, '/');
    if (ent.isDirectory()) {
      collectFiles(full, base, out);
    } else if (rel !== 'plugin.json') {
      const ext = path.extname(ent.name).toLowerCase();
      const textExts = new Set(['.html', '.htm', '.css', '.js', '.mjs', '.json', '.svg', '.txt', '.md']);
      if (textExts.has(ext)) {
        out[rel] = fs.readFileSync(full, 'utf8');
      } else {
        out[rel] = { base64: fs.readFileSync(full).toString('base64') };
      }
    }
  }
  return out;
}

function parseFlag(args, prefix, fallback = null) {
  const found = args.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

async function main() {
  const [, , cmd, ...args] = process.argv;

  if (!cmd || cmd === 'help' || cmd === '--help') {
    console.log(`InkDeck 1.0 CLI (Server: ${SERVER_URL})

Commands:
  status                                  Show server, active frame, and connected device telemetry
  list                                    List all installed plugins
  push <plugin-dir> [--playlist=<id>]     Validate, upload, render, and place plugin in a playlist
  playlists                               List all named playlists and their plugins
  new-playlist <name>                     Create a new empty playlist
  render <plugin-id>                      Force fresh render and show ink/pixel stats
  activate <plugin-id> [--refresh=full]   Switch active plugin on the device
  config <plugin-id> '<json>'             Update plugin config JSON and re-render
  clean                                   Schedule anti-burn-in full black/white flush on next sync
  ports                                   List connected USB-C serial ports
  provision <COMx> <ssid> <pass> [url]    Push Wi-Fi & Server URL directly to TRMNL OG over USB-C
`);
    process.exit(0);
  }

  switch (cmd) {
    case 'status': {
      const data = await api('GET', '/api/status');
      console.log(JSON.stringify(data, null, 2));
      break;
    }
    case 'list': {
      const data = await api('GET', '/api/plugins');
      for (const p of data.plugins) {
        const mark = p.isActive ? '*' : ' ';
        console.log(
          `${mark} ${p.id.padEnd(22)} ${p.effective.mode.padEnd(5)} ${p.effective.dither.padEnd(15)} ${String(p.effective.refreshSeconds).padStart(4)}s  ${p.manifest.name}`
        );
      }
      break;
    }
    case 'push': {
      const dirArg = args.find((a) => !a.startsWith('--'));
      if (!dirArg) throw new Error('Usage: push <plugin-dir>');
      const absDir = path.resolve(dirArg);
      const manifestPath = path.join(absDir, 'plugin.json');
      if (!fs.existsSync(manifestPath)) {
        throw new Error(`Missing plugin.json in ${absDir}`);
      }
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const files = collectFiles(absDir);
      const activate = !args.includes('--no-activate');
      const refreshMode = parseFlag(args, '--refresh=', 'full');
      const playlistId = parseFlag(args, '--playlist=', null);

      const res = await api('POST', '/api/plugins', {
        id: manifest.id || path.basename(absDir),
        manifest,
        files,
        activate,
        render: true,
        refreshMode,
        ...(playlistId ? { playlistId } : {}),
      });
      console.log(JSON.stringify(res, null, 2));
      break;
    }
    case 'playlists': {
      const res = await api('GET', '/api/playlists');
      console.log(JSON.stringify(res, null, 2));
      break;
    }
    case 'new-playlist': {
      const name = args.join(' ').trim();
      if (!name) throw new Error('Usage: new-playlist <name>');
      const res = await api('POST', '/api/playlists', { name, items: [], activate: false });
      console.log(JSON.stringify(res, null, 2));
      break;
    }
    case 'render': {
      const id = args[0];
      if (!id) throw new Error('Usage: render <plugin-id>');
      const res = await api('POST', `/api/plugins/${encodeURIComponent(id)}/render`);
      console.log(JSON.stringify(res, null, 2));
      break;
    }
    case 'activate': {
      const id = args.find((a) => !a.startsWith('--'));
      if (!id) throw new Error('Usage: activate <plugin-id>');
      const refreshMode = parseFlag(args, '--refresh=', 'full');
      const res = await api('POST', `/api/plugins/${encodeURIComponent(id)}/activate`, {
        refreshMode,
        render: true,
      });
      console.log(JSON.stringify(res, null, 2));
      break;
    }
    case 'config': {
      const [id, jsonStr] = args;
      if (!id || !jsonStr) throw new Error("Usage: config <plugin-id> '<json>'");
      const config = JSON.parse(jsonStr);
      const res = await api('PUT', `/api/plugins/${encodeURIComponent(id)}/config`, {
        config,
        render: true,
      });
      console.log(JSON.stringify(res, null, 2));
      break;
    }
    case 'clean': {
      const res = await api('POST', '/api/device/clean');
      console.log(JSON.stringify(res, null, 2));
      break;
    }
    case 'ports': {
      const res = await api('GET', '/api/usb/ports');
      console.log(JSON.stringify(res, null, 2));
      break;
    }
    case 'provision': {
      const [port, ssid, pass, serverUrl] = args;
      if (!port || !ssid) throw new Error('Usage: provision <COMx> <ssid> <pass> [serverUrl]');
      const status = await api('GET', '/api/status');
      const url = serverUrl || status.server.lanUrls[0]?.url || SERVER_URL;
      const res = await api('POST', '/api/usb/provision', { port, ssid, pass: pass || '', server: url });
      console.log(JSON.stringify(res, null, 2));
      break;
    }
    default:
      throw new Error(`Unknown command: ${cmd}`);
  }
}

main().catch((err) => {
  console.error(`[INKDECK CLI ERROR] ${err.message}`);
  process.exit(1);
});
