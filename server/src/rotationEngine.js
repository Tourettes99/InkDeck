// ============================================================================
// InkDeck 2.0 Fair-Deck Rotation Engine
// Ensures EVERY plugin in EVERY playlist gets guaranteed equal screen time
// across days/windows without resetting to #1 and without breaking bookings,
// Årstidslinje (/timeline), Årskalender (/calendar), or 1-hour battery sleep.
// ============================================================================

export const VALID_ROTATION_MODES = new Set(['fair-deck', 'round-robin']);

export function ensureRotationState(pl) {
  if (!pl.rotationState || typeof pl.rotationState !== 'object') {
    pl.rotationState = {
      cycle: 1,
      queue: [],
      seenInCycle: [],
      lastShown: {}, // pluginId -> { ts: ISOString, count: number }
      lastPluginId: null,
      seededFromTimeline: false,
    };
  }
  const rs = pl.rotationState;
  if (!Number.isInteger(rs.cycle) || rs.cycle < 1) rs.cycle = 1;
  if (!Array.isArray(rs.queue)) rs.queue = [];
  if (!Array.isArray(rs.seenInCycle)) rs.seenInCycle = [];
  if (!rs.lastShown || typeof rs.lastShown !== 'object') rs.lastShown = {};
  return rs;
}

/**
 * Seed a playlist's rotation memory once from real historical display events
 * (year-timeline.json) so already-overexposed plugins yield to unseen ones immediately!
 */
export function seedRotationFromTimeline(playlistsMap, timelineEntries = []) {
  if (!Array.isArray(timelineEntries) || timelineEntries.length === 0) return 0;
  let seeded = 0;
  for (const pl of Object.values(playlistsMap || {})) {
    const rs = ensureRotationState(pl);
    if (rs.seededFromTimeline) continue;
    rs.seededFromTimeline = true;
    const validSet = new Set(pl.items || []);
    for (const ev of timelineEntries) {
      if (!ev || !ev.pluginId || !validSet.has(ev.pluginId)) continue;
      if (ev.action === 'peek') continue;
      const cur = rs.lastShown[ev.pluginId] || { ts: null, count: 0 };
      cur.count += 1;
      if (ev.ts && (!cur.ts || Date.parse(ev.ts) > Date.parse(cur.ts))) {
        cur.ts = ev.ts;
      }
      rs.lastShown[ev.pluginId] = cur;
      seeded++;
    }
    rs.queue = [];
    rs.seenInCycle = [];
  }
  return seeded;
}

function getEffectiveMode(pl, globalMode = 'fair-deck') {
  const m = pl?.rotationMode || globalMode || 'fair-deck';
  return VALID_ROTATION_MODES.has(m) ? m : 'fair-deck';
}

/**
 * Build/sync the playlist's persistent queue of remaining plugins for this cycle.
 * - New / never-shown plugins immediately jump to the front of the deck!
 * - In 'fair-deck' mode, remaining plugins are ordered least-recently-shown first
 *   (and never repeat lastPluginId immediately on a cycle rollover).
 * - In 'round-robin' mode, plugins follow playlist order but STILL resume where
 *   they left off instead of resetting to #1 every time a booking switches.
 */
export function syncDeck(pl, validIds, globalMode = 'fair-deck') {
  const rs = ensureRotationState(pl);
  const mode = getEffectiveMode(pl, globalMode);
  const validSet = new Set(validIds);

  // Drop deleted/invalid plugins from queue & cycle tracker
  rs.queue = rs.queue.filter((id) => validSet.has(id));
  rs.seenInCycle = rs.seenInCycle.filter((id) => validSet.has(id));

  if (validIds.length === 0) {
    rs.queue = [];
    return [];
  }

  // Promote brand-new plugins (not yet in seenInCycle AND not yet in queue) to the front!
  const inDeck = new Set([...rs.queue, ...rs.seenInCycle]);
  const newlyAdded = validIds.filter((id) => !inDeck.has(id));
  if (newlyAdded.length > 0) {
    // Sort unseen-ever plugins first, then oldest shown
    newlyAdded.sort((a, b) => {
      const ca = rs.lastShown[a]?.count || 0;
      const cb = rs.lastShown[b]?.count || 0;
      if ((ca === 0) !== (cb === 0)) return ca === 0 ? -1 : 1;
      const ta = rs.lastShown[a]?.ts ? Date.parse(rs.lastShown[a].ts) : 0;
      const tb = rs.lastShown[b]?.ts ? Date.parse(rs.lastShown[b].ts) : 0;
      return ta - tb;
    });
    rs.queue = [...newlyAdded, ...rs.queue];
  }

  // If every plugin in the playlist has been seen once -> start a fresh fair cycle!
  if (rs.queue.length === 0) {
    rs.cycle += rs.seenInCycle.length > 0 ? 1 : 0;
    rs.seenInCycle = [];

    if (mode === 'round-robin') {
      rs.queue = [...validIds];
      // Rotate past lastPluginId so sequential resumes cleanly at the next item
      if (rs.lastPluginId && validIds.length > 1) {
        const lastIdx = validIds.indexOf(rs.lastPluginId);
        if (lastIdx >= 0) {
          rs.queue = [...validIds.slice(lastIdx + 1), ...validIds.slice(0, lastIdx + 1)];
        }
      }
    } else {
      // 'fair-deck': least-shown / oldest-shown first!
      rs.queue = [...validIds].sort((a, b) => {
        const ta = rs.lastShown[a]?.ts ? Date.parse(rs.lastShown[a].ts) : 0;
        const tb = rs.lastShown[b]?.ts ? Date.parse(rs.lastShown[b].ts) : 0;
        if (ta !== tb) return ta - tb;
        const ca = rs.lastShown[a]?.count || 0;
        const cb = rs.lastShown[b]?.count || 0;
        if (ca !== cb) return ca - cb;
        return validIds.indexOf(a) - validIds.indexOf(b);
      });
    }

    // Never repeat the exact same plugin back-to-back across a cycle boundary
    if (rs.queue.length > 1 && rs.lastPluginId && rs.queue[0] === rs.lastPluginId) {
      rs.queue.push(rs.queue.shift());
    }
  }

  return rs.queue;
}

/**
 * Pick the next plugin ID from a playlist using its persistent fair-deck queue.
 * Advances the cursor ONLY if `consume` is true.
 */
export function pickNextPlugin(pl, validIds, globalMode = 'fair-deck', consume = true) {
  if (!validIds || validIds.length === 0) return null;
  const rs = ensureRotationState(pl);
  const queue = syncDeck(pl, validIds, globalMode);
  if (queue.length === 0) return validIds[0];

  const pickedId = queue[0];
  if (consume) {
    rs.queue.shift();
    if (!rs.seenInCycle.includes(pickedId)) {
      rs.seenInCycle.push(pickedId);
    }
  }
  return pickedId;
}

/**
 * Record that a plugin was ACTUALLY delivered to the physical TRMNL OG.
 * (Called on real syncs — never on unchanged skips or temporary Quick Peeks.)
 */
export function recordPluginShown(pl, pluginId, tsIso = new Date().toISOString()) {
  if (!pl || !pluginId) return;
  const rs = ensureRotationState(pl);
  const prev = rs.lastShown[pluginId] || { ts: null, count: 0 };
  rs.lastShown[pluginId] = {
    ts: tsIso,
    count: prev.count + 1,
  };
  rs.lastPluginId = pluginId;
  // Ensure queue stays consistent if a plugin was shown manually (e.g., Studio click)
  rs.queue = rs.queue.filter((id) => id !== pluginId);
  if ((pl.items || []).includes(pluginId) && !rs.seenInCycle.includes(pluginId)) {
    rs.seenInCycle.push(pluginId);
  }
}

export function resetPlaylistCycle(pl, validIds, globalMode = 'fair-deck') {
  const rs = ensureRotationState(pl);
  rs.seenInCycle = [];
  rs.queue = [];
  rs.cycle = Math.max(1, rs.cycle) + 1;
  syncDeck(pl, validIds, globalMode);
  return rs;
}

/**
 * Optional Auto-Pace calculator: compute ideal sleepSeconds to show ALL plugins
 * inside the currently active booking window without dropping below minSleepSec.
 */
export function computeAutoPaceSeconds(activeBooking, itemCount, baseSleepSeconds, minSleepSeconds = 900) {
  if (!activeBooking || !activeBooking.useTime || !activeBooking.startTime || !activeBooking.endTime) {
    return null;
  }
  if (!Number.isFinite(itemCount) || itemCount <= 1) return null;

  const parseMin = (hhmm) => {
    const m = String(hhmm).match(/^(\d{1,2}):(\d{2})$/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const s = parseMin(activeBooking.startTime);
  const e = parseMin(activeBooking.endTime);
  if (s === null || e === null || s === e) return null;

  const durationMin = e > s ? e - s : 1440 - s + e;
  const idealSec = Math.floor((durationMin * 60) / itemCount);
  // Only speed up (never slow down beyond the user's configured sleep time)
  if (idealSec >= baseSleepSeconds) return null;
  return Math.max(minSleepSeconds, idealSec);
}

/**
 * Compute live fairness & coverage summary for Studio UI.
 */
export function getRotationSummary(pl, validIds, globalMode = 'fair-deck') {
  const rs = ensureRotationState(pl);
  const mode = getEffectiveMode(pl, globalMode);
  const queue = syncDeck(pl, validIds, globalMode);
  const seenSet = new Set(rs.seenInCycle);
  const total = validIds.length;
  const seenCount = validIds.filter((id) => seenSet.has(id)).length;
  const unseenEverIds = validIds.filter((id) => !(rs.lastShown[id]?.count > 0));

  const items = validIds.map((id) => {
    const info = rs.lastShown[id] || { ts: null, count: 0 };
    return {
      id,
      count: info.count,
      lastShownAt: info.ts,
      seenInCycle: seenSet.has(id),
      isNext: queue[0] === id,
      queuePos: queue.indexOf(id),
    };
  });

  // Fairness score: 100% if spread between min & max seen counts is <= 1
  let fairnessPct = 100;
  if (total > 1) {
    const counts = items.map((i) => i.count);
    const maxC = Math.max(...counts);
    const minC = Math.min(...counts);
    if (maxC > 0) {
      fairnessPct = Math.round(Math.max(0, Math.min(100, (1 - (maxC - minC) / (maxC + 1)) * 100)));
    }
  }

  return {
    playlistId: pl.id,
    playlistName: pl.name,
    mode,
    cycle: rs.cycle,
    total,
    seenCount,
    remainingInCycle: queue.length,
    coveragePct: total > 0 ? Math.round((seenCount / total) * 100) : 0,
    fairnessPct,
    unseenEverIds,
    nextPluginId: queue[0] || null,
    nextQueue: queue.slice(0, 5),
    lastPluginId: rs.lastPluginId || null,
    items,
  };
}
