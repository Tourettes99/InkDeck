import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, getActiveDataDir } from './config.js';

const CACHE_FILE = path.join(DATA_DIR, 'inspiration-cache.json');
const getPinsFile = () => path.join(getActiveDataDir(), 'inspiration-pins.json');
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const UA = 'Mozilla/5.0 InkDeck-Local-Inspiration/1.0';

function decodeHtml(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html) {
  return decodeHtml(String(html || '').replace(/<[^>]+>/g, ' '));
}

function absUrl(raw) {
  if (!raw) return null;
  const s = decodeHtml(raw).trim();
  if (!s) return null;
  if (s.startsWith('http://') || s.startsWith('https://')) return s;
  if (s.startsWith('//')) return `https:${s}`;
  if (s.startsWith('/')) return `https://trmnl.com${s}`;
  return `https://trmnl.com/${s}`;
}

function parseRecipesHtml(html, pageNum = 1) {
  const items = [];
  const cardRe = /<a\s+class="rc-card"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = cardRe.exec(html)) !== null) {
    const href = m[1];
    const inner = m[2];
    const scrMatch = inner.match(/<img[^>]*class="dv-dev-scr"[^>]*src="([^"]+)"/);
    const anyImgMatch = inner.match(/<img[^>]*src="([^"]+)"/);
    const imageUrl = absUrl((scrMatch && scrMatch[1]) || (anyImgMatch && anyImgMatch[1]) || null);
    const titleMatch = inner.match(/<span[^>]*class="rc-t"[^>]*>([\s\S]*?)<\/span>/);
    const descMatch = inner.match(/<span[^>]*class="rc-d"[^>]*>([\s\S]*?)<\/span>/);
    const authorMatch = inner.match(/<span[^>]*class="cr"[^>]*>([\s\S]*?)<\/span>/);

    const title = titleMatch ? stripTags(titleMatch[1]) : '';
    if (!title) continue;
    const slug = href.split('/').filter(Boolean).pop() || title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    items.push({
      id: `recipe:${slug}`,
      type: 'recipe',
      typeLabel: 'Recipe',
      title,
      description: descMatch ? stripTags(descMatch[1]) : '',
      author: authorMatch ? stripTags(authorMatch[1]).replace(/^by\s+/i, '') : 'Community',
      imageUrl,
      isScreenPreview: Boolean(scrMatch),
      sourceUrl: absUrl(href),
      sourcePage: 'https://trmnl.com/recipes',
      pageNum,
    });
  }
  return items;
}

function parseIntegrationsHtml(html, pageNum = 1) {
  const items = [];
  const cardRe = /<a\s+class="dt"[^>]*href="(\/integrations\/[^"?#]+)"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = cardRe.exec(html)) !== null) {
    const href = m[1];
    const inner = m[2];
    const titleMatch = inner.match(/<span[^>]*class="dt-n"[^>]*>([\s\S]*?)<\/span>/);
    const descMatch = inner.match(/<span[^>]*class="dt-d"[^>]*>([\s\S]*?)<\/span>/);
    const authorMatch = inner.match(/<span[^>]*class="cr-n"[^>]*>([\s\S]*?)<\/span>/);
    const popImgMatch = inner.match(/class="dt-pop"[^>]*>[\s\S]*?<img[^>]*src="([^"]+)"/);
    const iconImgMatch = inner.match(/class="dt-ic"[^>]*>[\s\S]*?<img[^>]*src="([^"]+)"/);

    const title = titleMatch ? stripTags(titleMatch[1]) : '';
    if (!title) continue;
    const slug = href.split('/').filter(Boolean).pop() || title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const preview = popImgMatch ? absUrl(popImgMatch[1]) : null;
    const icon = iconImgMatch ? absUrl(iconImgMatch[1]) : null;
    items.push({
      id: `plugin:${slug}`,
      type: 'plugin',
      typeLabel: 'Plugin',
      title,
      description: descMatch ? stripTags(descMatch[1]) : '',
      author: authorMatch ? stripTags(authorMatch[1]) : 'TRMNL',
      imageUrl: preview || icon,
      iconUrl: icon,
      isScreenPreview: Boolean(preview),
      sourceUrl: absUrl(href),
      sourcePage: 'https://trmnl.com/integrations',
      pageNum,
    });
  }
  return items;
}

async function fetchText(url, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (res.url && res.url.includes('/login')) {
      throw new Error('auth_required');
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

const MAX_RECIPES_PAGES = 160;
const MAX_PLUGINS_PAGES = 60;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class InspirationStore {
  constructor() {
    this.cache = {
      fetchedAt: null,
      recipesPagesFetched: 0,
      pluginsPagesFetched: 0,
      recipesDone: false,
      pluginsDone: false,
      items: [],
      notes: {
        recipesSource: 'https://trmnl.com/recipes',
        pluginsSource: 'https://trmnl.com/integrations',
        pluginsNotice: 'https://trmnl.com/plugins kræver login (/login), så officielle plugins hentes automatisk fra TRMNL\'s offentlige katalog (trmnl.com/integrations).',
      },
      errors: [],
    };
    this.isRefreshing = false;
    this.lastAutoExpandAt = 0;
    this.pins = {}; // id -> saved item snapshot + pinnedAt
    this.load();
  }

  load() {
    try {
      if (fs.existsSync(CACHE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
        this.cache = { ...this.cache, ...parsed, items: Array.isArray(parsed.items) ? parsed.items : [] };
      }
    } catch (err) {
      console.error('[INSPIRATION] Cache load error:', err.message);
    }
    this.pins = {};
    try {
      const pFile = getPinsFile();
      if (fs.existsSync(pFile)) {
        const parsed = JSON.parse(fs.readFileSync(pFile, 'utf8'));
        this.pins = parsed && typeof parsed === 'object' ? parsed : {};
      }
    } catch (err) {
      console.error('[INSPIRATION] Pins load error:', err.message);
    }
  }

  saveCache() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${CACHE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.cache, null, 2));
    fs.renameSync(tmp, CACHE_FILE);
  }

  savePins() {
    const pFile = getPinsFile();
    fs.mkdirSync(path.dirname(pFile), { recursive: true });
    const tmp = `${pFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.pins, null, 2));
    fs.renameSync(tmp, pFile);
  }

  isCacheFresh() {
    if (!this.cache.fetchedAt || !this.cache.items.length) return false;
    return Date.now() - Date.parse(this.cache.fetchedAt) < CACHE_TTL_MS;
  }

  async refresh({ recipePages = 3, pluginPages = 3, appendMore = false } = {}) {
    if (this.isRefreshing) {
      return {
        ok: true,
        busy: true,
        count: this.cache.items.length,
        pluginsCount: this.cache.items.filter((i) => i.type === 'plugin').length,
        recipesCount: this.cache.items.filter((i) => i.type === 'recipe').length,
        fetchedAt: this.cache.fetchedAt,
        errors: [],
      };
    }
    this.isRefreshing = true;
    try {
      const startRec = appendMore ? Math.max(1, this.cache.recipesPagesFetched + 1) : 1;
      const endRec = appendMore ? startRec + recipePages - 1 : recipePages;
      const startPlu = appendMore ? Math.max(1, this.cache.pluginsPagesFetched + 1) : 1;
      const endPlu = appendMore ? startPlu + pluginPages - 1 : pluginPages;

      const map = new Map();
      // Always preserve previously discovered pages so 10-min background refreshes keep older pages intact!
      for (const it of this.cache.items) map.set(it.id, it);
      const errors = [];
      let recCountPages = appendMore ? this.cache.recipesPagesFetched : 0;
      let pluCountPages = appendMore ? this.cache.pluginsPagesFetched : 0;
      let seqRec = appendMore
        ? Math.max(0, ...this.cache.items.filter((i) => i.type === 'recipe').map((i) => Number(i.orderIdx || 0))) + 1
        : 0;
      let seqPlu = appendMore
        ? Math.max(0, ...this.cache.items.filter((i) => i.type === 'plugin').map((i) => Number(i.orderIdx || 0))) + 1
        : 0;

      // Helper: rebuild sorted interleaved list from map & persist cleanly
      const flushMap = (recDoneFlag = null, pluDoneFlag = null) => {
        const pluginsList = [...map.values()].filter((i) => i.type === 'plugin');
        const recipesList = [...map.values()].filter((i) => i.type === 'recipe');
        const sortAsc = (a, b) =>
          (Number(a.pageNum || 1) - Number(b.pageNum || 1)) ||
          (Number(a.orderIdx || 0) - Number(b.orderIdx || 0));
        pluginsList.sort(sortAsc);
        recipesList.sort(sortAsc);

        const interleaved = [];
        const maxLen = Math.max(pluginsList.length, recipesList.length);
        for (let i = 0; i < maxLen; i++) {
          if (i < recipesList.length) interleaved.push(recipesList[i]);
          if (i < pluginsList.length) interleaved.push(pluginsList[i]);
        }
        if (interleaved.length > 0) {
          this.cache.items = interleaved;
          this.cache.fetchedAt = new Date().toISOString();
          this.cache.recipesPagesFetched = Math.max(Number(this.cache.recipesPagesFetched || 0), recCountPages);
          this.cache.pluginsPagesFetched = Math.max(Number(this.cache.pluginsPagesFetched || 0), pluCountPages);
        }
        if (recDoneFlag !== null) this.cache.recipesDone = recDoneFlag;
        if (pluDoneFlag !== null) this.cache.pluginsDone = pluDoneFlag;
        this.cache.errors = errors;
        this.saveCache();
        return { pluginsList, recipesList };
      };

      // Fetch public TRMNL Recipes
      for (let p = startRec; p <= Math.min(endRec, MAX_RECIPES_PAGES); p++) {
        if (appendMore && this.cache.recipesDone) break;
        try {
          const url = p === 1 ? 'https://trmnl.com/recipes' : `https://trmnl.com/recipes?page=${p}`;
          const html = await fetchText(url);
          const parsed = parseRecipesHtml(html, p);
          if (parsed.length === 0) {
            if (appendMore) this.cache.recipesDone = true;
            break;
          }
          let added = 0;
          for (const it of parsed) {
            if (!map.has(it.id)) {
              map.set(it.id, { ...it, orderIdx: seqRec++ });
              added++;
            }
          }
          recCountPages = Math.max(recCountPages, p);
          const hasNextLink = new RegExp(`[?&]page=${p + 1}(?:\\D|$)`).test(html);
          if (appendMore && (added === 0 || !hasNextLink || p >= MAX_RECIPES_PAGES)) {
            this.cache.recipesDone = true;
            break;
          }
          if (appendMore && p % 3 === 0) flushMap();
          if (p < endRec) await sleep(350);
        } catch (err) {
          errors.push(`recipes page ${p}: ${err.message}`);
          break;
        }
      }

      // Fetch public TRMNL Plugins catalog (/integrations — since /plugins redirects to /login)
      for (let p = startPlu; p <= Math.min(endPlu, MAX_PLUGINS_PAGES); p++) {
        if (appendMore && this.cache.pluginsDone) break;
        try {
          const url = p === 1 ? 'https://trmnl.com/integrations' : `https://trmnl.com/integrations?page=${p}`;
          const html = await fetchText(url);
          const parsed = parseIntegrationsHtml(html, p);
          if (parsed.length === 0) {
            if (appendMore) this.cache.pluginsDone = true;
            break;
          }
          let added = 0;
          for (const it of parsed) {
            if (!map.has(it.id)) {
              map.set(it.id, { ...it, orderIdx: seqPlu++ });
              added++;
            }
          }
          pluCountPages = Math.max(pluCountPages, p);
          const hasNextLink = new RegExp(`[?&]page=${p + 1}(?:\\D|$)`).test(html);
          if (appendMore && (added === 0 || !hasNextLink || p >= MAX_PLUGINS_PAGES)) {
            this.cache.pluginsDone = true;
            break;
          }
          if (appendMore && p % 3 === 0) flushMap();
          if (p < endPlu) await sleep(350);
        } catch (err) {
          errors.push(`plugins page ${p}: ${err.message}`);
          break;
        }
      }

      const { pluginsList, recipesList } = flushMap();

      return {
        ok: true,
        count: this.cache.items.length,
        pluginsCount: pluginsList.length,
        recipesCount: recipesList.length,
        recipesDone: Boolean(this.cache.recipesDone),
        pluginsDone: Boolean(this.cache.pluginsDone),
        fetchedAt: this.cache.fetchedAt,
        errors,
      };
    } finally {
      this.isRefreshing = false;
    }
  }

  async syncFullCatalog() {
    while (!this.cache.recipesDone || !this.cache.pluginsDone) {
      if (this.isRefreshing) {
        await sleep(2000);
        continue;
      }
      const beforeRec = Number(this.cache.recipesPagesFetched || 0);
      const beforePlu = Number(this.cache.pluginsPagesFetched || 0);
      const beforeTotal = this.cache.items.length;
      const res = await this.refresh({ recipePages: 6, pluginPages: 6, appendMore: true });
      const progressed =
        this.cache.items.length > beforeTotal ||
        Number(this.cache.recipesPagesFetched || 0) > beforeRec ||
        Number(this.cache.pluginsPagesFetched || 0) > beforePlu;
      if (res.errors && res.errors.length > 0) {
        console.warn('[INSPIRATION] Full catalog pause after error:', res.errors.join('; '));
        break;
      }
      if (!progressed) break;
      console.log(
        `[INSPIRATION] Catalog progress: ${this.cache.items.length} items (recipes S${this.cache.recipesPagesFetched}${this.cache.recipesDone ? ' DONE' : ''}, plugins S${this.cache.pluginsPagesFetched}${this.cache.pluginsDone ? ' DONE' : ''})`
      );
      await sleep(1200);
    }
  }

  togglePin(itemOrId) {
    const id = typeof itemOrId === 'string' ? itemOrId : itemOrId?.id;
    if (!id) throw new Error('Missing item id');

    if (this.pins[id]) {
      delete this.pins[id];
      this.savePins();
      return { pinned: false, id, totalPinned: Object.keys(this.pins).length };
    }

    const found =
      this.cache.items.find((i) => i.id === id) ||
      (typeof itemOrId === 'object' ? itemOrId : null);
    if (!found) throw new Error('Item not found in inspiration cache');

    this.pins[id] = {
      ...found,
      pinnedAt: new Date().toISOString(),
    };
    this.savePins();
    return { pinned: true, id, item: this.pins[id], totalPinned: Object.keys(this.pins).length };
  }

  updatePinNote(id, note) {
    if (!id || !this.pins[id]) throw new Error('Pinned item not found');
    this.pins[id].note = String(note || '').trim().slice(0, 1000);
    this.pins[id].noteUpdatedAt = new Date().toISOString();
    this.savePins();
    return this.pins[id];
  }

  getPinned() {
    return Object.values(this.pins).sort((a, b) => Date.parse(b.pinnedAt || 0) - Date.parse(a.pinnedAt || 0));
  }

  query({ type = 'all', q = '', onlyScreen = false, sort = 'newest' } = {}) {
    const pinIds = new Set(Object.keys(this.pins));
    const sortMode = sort === 'oldest' ? 'oldest' : 'newest';
    let list;
    if (type === 'pinned') {
      list = this.getPinned().map((it) => ({ ...it, pinned: true }));
      if (sortMode === 'oldest') list.reverse();
    } else {
      list = this.cache.items.map((it, idx) => ({ ...it, _idx: idx, pinned: pinIds.has(it.id) }));
      if (type === 'plugin' || type === 'recipe') {
        list = list.filter((it) => it.type === type);
      }
      // Sort by true TRMNL catalog page order: page 1 = newest, higher pageNum = older
      if (sortMode === 'oldest') {
        list.sort((a, b) =>
          (Number(b.pageNum || 1) - Number(a.pageNum || 1)) ||
          (Number(b.orderIdx ?? b._idx) - Number(a.orderIdx ?? a._idx))
        );
      } else {
        list.sort((a, b) =>
          (Number(a.pageNum || 1) - Number(b.pageNum || 1)) ||
          (Number(a.orderIdx ?? a._idx) - Number(b.orderIdx ?? b._idx))
        );
      }
    }
    if (onlyScreen) {
      list = list.filter((it) => Boolean(it.isScreenPreview));
    }
    const queryStr = String(q || '').trim().toLowerCase();
    if (queryStr) {
      list = list.filter((it) =>
        `${it.title} ${it.description} ${it.author} ${it.typeLabel}`.toLowerCase().includes(queryStr)
      );
    }

    const allPlugins = this.cache.items.filter((i) => i.type === 'plugin').length;
    const allRecipes = this.cache.items.filter((i) => i.type === 'recipe').length;
    const maxRecPage = Math.max(0, ...this.cache.items.filter((i) => i.type === 'recipe').map((i) => Number(i.pageNum || 1)));
    const maxPluPage = Math.max(0, ...this.cache.items.filter((i) => i.type === 'plugin').map((i) => Number(i.pageNum || 1)));
    return {
      ok: true,
      sort: sortMode,
      isRefreshing: Boolean(this.isRefreshing),
      recipesDone: Boolean(this.cache.recipesDone),
      pluginsDone: Boolean(this.cache.pluginsDone),
      catalogComplete: Boolean(this.cache.recipesDone && this.cache.pluginsDone),
      fetchedAt: this.cache.fetchedAt,
      recipesPagesFetched: this.cache.recipesPagesFetched || maxRecPage,
      pluginsPagesFetched: this.cache.pluginsPagesFetched || maxPluPage,
      notes: this.cache.notes,
      errors: this.cache.errors || [],
      counts: {
        all: this.cache.items.length,
        plugins: allPlugins,
        recipes: allRecipes,
        pinned: pinIds.size,
      },
      items: list,
    };
  }
}
