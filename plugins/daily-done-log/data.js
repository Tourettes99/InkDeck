import QRCode from '../../server/node_modules/qrcode/lib/index.js';
import { getDoneSummary } from '../../server/src/doneStore.js';
import { PORT, getLanAddresses } from '../../server/src/config.js';

export default async function fetchData({ config }) {
  const summary = getDoneSummary();
  const lan = getLanAddresses();
  const autoBase = lan[0]?.url || `http://127.0.0.1:${PORT}`;
  const qrUrl = String(config.customDoneUrl || '').trim() || `${autoBase}/done`;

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
