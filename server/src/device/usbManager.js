import { SerialPort } from 'serialport';
import { ReadlineParser } from '@serialport/parser-readline';

// ============================================================================
// InkDeck USB-C Serial Provisioning & Diagnostics (ESP32-C3 Native USB JTAG/CDC)
// ============================================================================

const KNOWN_ESP_VIDS = new Set(['303A', '1A86', '10C4', '0403']);

export async function listSerialPorts() {
  const ports = await SerialPort.list();
  return ports.map((p) => {
    const vid = (p.vendorId || '').toUpperCase();
    const pid = (p.productId || '').toUpperCase();
    return {
      path: p.path,
      manufacturer: p.manufacturer || '',
      friendlyName: p.friendlyName || p.path,
      vendorId: vid,
      productId: pid,
      serialNumber: p.serialNumber || '',
      likelyEsp32: KNOWN_ESP_VIDS.has(vid) || /esp|jtag|ch340|cp210|usb serial/i.test(p.friendlyName || ''),
    };
  });
}

export async function sendSerialCommand(portPath, payload, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const port = new SerialPort({ path: portPath, baudRate: 115200, autoOpen: false });
    const parser = port.pipe(new ReadlineParser({ delimiter: '\n' }));
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      if (port.isOpen) {
        port.close(() => {});
      }
    };

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(new Error(`Timed out waiting for JSON response on ${portPath}. Ensure device is awake.`));
      }
    }, timeoutMs);

    parser.on('data', (line) => {
      const trimmed = String(line).trim();
      if (!trimmed.startsWith('{')) return;
      try {
        const parsed = JSON.parse(trimmed);
        if (!settled) {
          settled = true;
          cleanup();
          resolve(parsed);
        }
      } catch {
        // Ignore partial non-JSON log lines
      }
    });

    port.on('error', (err) => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(err);
      }
    });

    port.open((err) => {
      if (err) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
        return;
      }
      // ESP32-C3 native USB-Serial/JTAG requires DTR=true for TX without triggering RTS reset
      port.set({ dtr: true, rts: false }, () => {
        setTimeout(() => {
          const msg = `${JSON.stringify(payload)}\n`;
          port.write(msg, (writeErr) => {
            if (writeErr && !settled) {
              settled = true;
              cleanup();
              reject(writeErr);
            }
          });
        }, 120);
      });
    });
  });
}
