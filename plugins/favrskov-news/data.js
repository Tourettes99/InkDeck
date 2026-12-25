import fs from 'node:fs';
import path from 'node:path';
import { getActiveDataDir } from '../../server/src/config.js';

const getCacheFile = () => path.join(getActiveDataDir(), 'favrskov-news-cache.json');

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) InkDeck/1.0';

function decodeEntities(str) {
  if (!str) return '';
  return str
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&laquo;/gi, '«')
    .replace(/&raquo;/gi, '»')
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]+>/g, ' '));
}

function sectionFromHref(href) {
  const m = String(href || '').match(/^\/([a-z0-9-]+)\//i);
  if (!m) return 'FAVRSKOV';
  const map = {
    kultur: 'KULTUR',
    samfund: 'SAMFUND',
    erhverv: 'ERHVERV',
    politik: 'POLITIK',
    sport: 'SPORT',
    debat: 'DEBAT',
    alarm112: '112',
    navne: 'NAVNE',
    bolig: 'BOLIG',
    favrskov: 'FAVRSKOV',
  };
  const key = m[1].toLowerCase();
  return map[key] || key.toUpperCase();
}

async function enrichArticle(article, baseOrigin) {
  if (article.summary && article.summary.length >= 25 && article.publishedLabel) {
    return article;
  }
  if (!article.url) return article;

  try {
    const fullUrl = article.url.startsWith('http') ? article.url : `${baseOrigin}${article.url}`;
    const res = await fetch(fullUrl, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return article;
    const html = await res.text();

    if (!article.summary || article.summary.length < 25) {
      const ogDesc =
        html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:description["']/i)?.[1] ||
        html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        '';
      const cleaned = decodeEntities(ogDesc);
      if (cleaned && cleaned.toLowerCase() !== article.title.toLowerCase()) {
        article.summary = cleaned;
      }
    }

    const pubIso =
      html.match(/<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
      html.match(/"datePublished"\s*:\s*"([^"]+)"/i)?.[1] ||
      '';
    if (pubIso) {
      const d = new Date(pubIso);
      if (!Number.isNaN(d.getTime())) {
        const now = new Date();
        const sameDay =
          d.getDate() === now.getDate() &&
          d.getMonth() === now.getMonth() &&
          d.getFullYear() === now.getFullYear();
        article.publishedLabel = sameDay
          ? `KL. ${d.toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' })}`
          : d.toLocaleDateString('da-DK', { day: 'numeric', month: 'short' }).toUpperCase();
      }
    }
  } catch {
    // Non-fatal; keep headline from frontpage
  }
  return article;
}

export default async function fetchData({ config }) {
  const sourceUrl = String(config.sourceUrl || 'https://dinavis.dk/favrskov/').trim();
  const cacheMinutes = Math.max(10, Number(config.cacheMinutes || 60));
  const ttlMs = cacheMinutes * 60 * 1000;

  // Serve hourly cached articles when fresh so dinavis.dk is updated cleanly once per hour
  const cacheFile = getCacheFile();
  try {
    if (fs.existsSync(cacheFile)) {
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      const ageMs = Date.now() - Date.parse(cached.fetchedAt || 0);
      if (
        cached.sourceUrl === sourceUrl &&
        Array.isArray(cached.items) &&
        cached.items.length === 3 &&
        ageMs >= 0 &&
        ageMs < ttlMs
      ) {
        return {
          ...cached,
          fromCache: true,
          nextUpdateIso: new Date(Date.parse(cached.fetchedAt) + ttlMs).toISOString(),
        };
      }
    }
  } catch {
    // Ignore corrupt cache and refetch
  }

  try {
    const res = await fetch(sourceUrl, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) throw new Error(`dinavis.dk HTTP ${res.status}`);
    const html = await res.text();
    const origin = new URL(sourceUrl).origin;

    const articleMatches = [...html.matchAll(/<article[\s\S]*?<\/article>/gi)];
    const seenTitles = new Set();
    const picked = [];

    for (const m of articleMatches) {
      const block = m[0];
      const headingRaw = block.match(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i)?.[1];
      if (!headingRaw) continue;
      const title = stripTags(headingRaw);
      if (!title || title.length < 10 || seenTitles.has(title)) continue;

      const rawHref = block.match(/href=["']([^"']+)["']/i)?.[1] || '';
      const cleanHref = decodeEntities(rawHref).split('?')[0];
      // Skip sponsored / external ads if any
      if (cleanHref.includes('annonce') || cleanHref.includes('sponsor')) continue;

      const paraRaw = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] || '';
      let summary = stripTags(paraRaw);
      // Ignore generic live-blog boilerplate as summary
      if (/^her kan du følge de lokale nyheder/i.test(summary)) {
        summary = '';
      }

      seenTitles.add(title);
      picked.push({
        rank: picked.length + 1,
        title,
        summary,
        section: sectionFromHref(cleanHref),
        url: cleanHref,
        publishedLabel: '',
      });
      if (picked.length >= 3) break;
    }

    if (picked.length === 0) {
      throw new Error('Ingen artikler fundet på siden');
    }

    // Fetch clean summaries + publish timestamps in parallel for the top 3
    const items = await Promise.all(picked.map((art) => enrichArticle(art, origin)));

    const payload = {
      sourceUrl,
      fetchedAt: new Date().toISOString(),
      nextUpdateIso: new Date(Date.now() + ttlMs).toISOString(),
      cacheMinutes,
      offline: false,
      fromCache: false,
      items,
    };

    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify(payload, null, 2), 'utf8');
    return payload;
  } catch (err) {
    if (fs.existsSync(cacheFile)) {
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      return { ...cached, offline: true, error: err.message };
    }
    return {
      sourceUrl,
      fetchedAt: new Date().toISOString(),
      cacheMinutes,
      offline: true,
      error: err.message,
      items: [
        { rank: 1, section: 'FAVRSKOV', title: 'Kunne ikke hente nyheder fra Din Avis Favrskov', summary: err.message, publishedLabel: 'OFFLINE' },
        { rank: 2, section: 'STATUS', title: 'Forsøger automatisk igen ved næste opdatering', summary: 'Tjek internetforbindelsen på PC-serveren.', publishedLabel: '' },
        { rank: 3, section: 'INKDECK', title: 'Kilde: dinavis.dk/favrskov/', summary: 'Nyhederne opdateres automatisk én gang i timen.', publishedLabel: '' },
      ],
    };
  }
}
