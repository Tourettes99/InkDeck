import QRCode from '../../server/node_modules/qrcode/lib/index.js';
import { getIntakeSummary } from '../../server/src/intakeStore.js';
import { PORT, getLanAddresses } from '../../server/src/config.js';

export default async function fetchData({ config }) {
  const summary = getIntakeSummary();
  const lan = getLanAddresses();
  const autoBase = lan[0]?.url || `http://127.0.0.1:${PORT}`;
  const qrUrl = String(config?.customIntakeUrl || '').trim() || `${autoBase}/intake`;

  const qrSvg = await QRCode.toString(qrUrl, {
    type: 'svg',
    margin: 1,
    errorCorrectionLevel: 'M',
    color: { dark: '#000000', light: '#ffffff' },
  });

  return {
    ...summary,
    qrUrl,
    shortUrl: qrUrl.replace(/^https?:\/\//i, ''),
    qrSvg,
    nowIso: new Date().toISOString(),
  };
}
