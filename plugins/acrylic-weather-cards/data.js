import QRCode from '../../server/node_modules/qrcode/lib/index.js';
import { getGalleryPageForDisplay } from '../../server/src/weatherCardStore.js';
import { PORT, getLanAddresses } from '../../server/src/config.js';

export default async function fetchData({ config }) {
  const gallery = getGalleryPageForDisplay();
  const lan = getLanAddresses();
  const autoBase = lan[0]?.url || `http://127.0.0.1:${PORT}`;
  const qrUrl = String(config?.customCardsUrl || '').trim() || `${autoBase}/cards`;

  const qrSvg = await QRCode.toString(qrUrl, {
    type: 'svg',
    margin: 1,
    errorCorrectionLevel: 'M',
    color: { dark: '#000000', light: '#ffffff' },
  });

  return {
    ...gallery,
    qrUrl,
    shortUrl: qrUrl.replace(/^https?:\/\//i, ''),
    qrSvg,
  };
}
