import { DurableObject } from "cloudflare:workers";

const SUITS = ["s", "h", "d", "c"];
const RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
const RANK_LABELS = { 2: "2", 3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8", 9: "9", 10: "10", 11: "J", 12: "Q", 13: "K", 14: "A" };
const HAND_NAMES_FA = [
  "های کاردِ کاکو وِلِش کُ (High Card)",
  "یه پِرِ دمِ دستی (One Pair)",
  "دو پِرِ مشتی (Two Pair)",
  "سِتِ سه‌تُ عامو (Three of a Kind)",
  "استریتِ ردیفِ شیرازی (Straight)",
  "رنگِ بچه زِرنگ (Flush)",
  "فول هاوسِ پُر و پِیمون (Full House)",
  "کارِه‌یِ چار تُ کاکویی (Four of a Kind)",
  "استریت فلاش ریدیف (Straight Flush)",
  "رویال فلاش بچه قصردشت (Royal Flush)"
];

const BOT_NAMES = ["غلومی", "شیخ احمد", "کهزادبات", "فاطمه نثا", "عزت خان", "کلثوم", "حمزه گویی"];
const BOT_PERSONALITIES = ["tight", "balanced", "aggressive", "tricky"];
const PRESET_AVATARS = [
  "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="#1e3a8a"/><text x="50" y="64" font-size="46" text-anchor="middle">😎</text></svg>'),
  "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="#7c2d12"/><text x="50" y="64" font-size="46" text-anchor="middle">🦊</text></svg>'),
  "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="#065f46"/><text x="50" y="64" font-size="46" text-anchor="middle">🎩</text></svg>'),
  "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="#581c87"/><text x="50" y="64" font-size="46" text-anchor="middle">✨</text></svg>'),
  "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="#831843"/><text x="50" y="64" font-size="46" text-anchor="middle">💎</text></svg>'),
  "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="#374151"/><text x="50" y="64" font-size="46" text-anchor="middle">🐺</text></svg>'),
  "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="#92400e"/><text x="50" y="64" font-size="46" text-anchor="middle">🦁</text></svg>')
];

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

const END_OF_HAND_DELAY_MS = 15000;
const SHOW_CARDS_WINDOW_MS = 5500;
const REBUY_DECISION_WINDOW_MS = 45000;

function createShuffledDeck() {
  const deck = [];
  for (const s of SUITS) {
    for (const r of RANKS) {
      deck.push({ r, s, id: `${r}${s}` });
    }
  }
  const rand = new Uint32Array(deck.length);
  crypto.getRandomValues(rand);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = rand[i] % (i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function compareScoreArrays(a, b) {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const va = a[i] || 0;
    const vb = b[i] || 0;
    if (va !== vb) return va - vb;
  }
  return 0;
}

function evaluate5Cards(cards) {
  const sorted = [...cards].sort((a, b) => b.r - a.r);
  const ranks = sorted.map(c => c.r);
  const suits = sorted.map(c => c.s);
  const isFlush = suits.every(s => s === suits[0]);

  const counts = {};
  for (const r of ranks) counts[r] = (counts[r] || 0) + 1;
  const groups = Object.entries(counts)
    .map(([r, c]) => ({ r: Number(r), c }))
    .sort((a, b) => b.c - a.c || b.r - a.r);

  let isStraight = false;
  let straightHigh = 0;
  if (groups.length === 5) {
    if (ranks[0] - ranks[4] === 4) {
      isStraight = true;
      straightHigh = ranks[0];
    } else if (ranks[0] === 14 && ranks[1] === 5 && ranks[2] === 4 && ranks[3] === 3 && ranks[4] === 2) {
      isStraight = true;
      straightHigh = 5;
    }
  }

  let cat = 0;
  let tie = [];
  if (isStraight && isFlush) {
    cat = straightHigh === 14 ? 9 : 8;
    tie = [straightHigh];
  } else if (groups[0].c === 4) {
    cat = 7;
    tie = [groups[0].r, groups[1].r];
  } else if (groups[0].c === 3 && groups[1].c === 2) {
    cat = 6;
    tie = [groups[0].r, groups[1].r];
  } else if (isFlush) {
    cat = 5;
    tie = ranks;
  } else if (isStraight) {
    cat = 4;
    tie = [straightHigh];
  } else if (groups[0].c === 3) {
    cat = 3;
    tie = [groups[0].r, ...groups.slice(1).map(g => g.r)];
  } else if (groups[0].c === 2 && groups[1].c === 2) {
    cat = 2;
    tie = [groups[0].r, groups[1].r, groups[2].r];
  } else if (groups[0].c === 2) {
    cat = 1;
    tie = [groups[0].r, ...groups.slice(1).map(g => g.r)];
  } else {
    cat = 0;
    tie = ranks;
  }

  const rl = (r) => RANK_LABELS[r] || String(r);
  let nameEn = "High Card";
  if (cat === 9) nameEn = "Royal Flush";
  else if (cat === 8) nameEn = `Straight Flush (${rl(tie[0])}-high)`;
  else if (cat === 7) nameEn = `Four of a Kind (${rl(tie[0])}s)`;
  else if (cat === 6) nameEn = `Full House (${rl(tie[0])} over ${rl(tie[1])})`;
  else if (cat === 5) nameEn = `Flush (${rl(tie[0])}-high)`;
  else if (cat === 4) nameEn = `Straight (${rl(tie[0])}-high)`;
  else if (cat === 3) nameEn = `Three of a Kind (${rl(tie[0])}s)`;
  else if (cat === 2) nameEn = `Two Pair (${rl(tie[0])} & ${rl(tie[1])})`;
  else if (cat === 1) nameEn = `One Pair (${rl(tie[0])}s)`;
  else nameEn = `High Card (${rl(tie[0])})`;

  return {
    category: cat,
    score: [cat, ...tie],
    nameFa: HAND_NAMES_FA[cat],
    nameEn,
    cards: sorted
  };
}

function evaluateBestHand(cards) {
  if (!cards || cards.length === 0) return { category: -1, score: [-1], nameFa: "در انتظار کارت...", cards: [] };
  if (cards.length < 5) {
    const sorted = [...cards].sort((a, b) => b.r - a.r);
    const counts = {};
    for (const c of sorted) counts[c.r] = (counts[c.r] || 0) + 1;
    const maxC = Math.max(...Object.values(counts));
    if (maxC === 2) return { category: 1, score: [1, sorted[0].r], nameFa: HAND_NAMES_FA[1], cards: sorted };
    return { category: 0, score: [0, sorted[0].r], nameFa: `${HAND_NAMES_FA[0]} · ${RANK_LABELS[sorted[0].r]}`, cards: sorted };
  }
  let best = null;
  const n = cards.length;
  for (let a = 0; a < n - 4; a++) {
    for (let b = a + 1; b < n - 3; b++) {
      for (let c = b + 1; c < n - 2; c++) {
        for (let d = c + 1; d < n - 1; d++) {
          for (let e = d + 1; e < n; e++) {
            const ev = evaluate5Cards([cards[a], cards[b], cards[c], cards[d], cards[e]]);
            if (!best || compareScoreArrays(ev.score, best.score) > 0) best = ev;
          }
        }
      }
    }
  }
  return best;
}

function ensurePlayerStats(p) {
  if (!p.stats) {
    p.stats = { wins: 0, handsPlayed: 0, folds: 0, allIns: 0, huWins: 0, huLosses: 0, bestHandCat: -1, bestHandName: "" };
  }
  return p.stats;
}

function getTurnDurationMsForPlayer(p) {
  // Progressive AFK timer with 10s minimum floor (30s -> 15s -> 10s)
  const misses = p ? (p.consecutiveTimeouts || 0) : 0;
  if (misses <= 0) return 30000;
  if (misses === 1) return 15000;
  return 10000;
}

function normalizeConfig(cfg = {}, fallback = {}) {
  const doubleModeRaw = cfg.doubleMode ?? fallback.doubleMode ?? "hands";
  const doubleMode = (doubleModeRaw === "off" || doubleModeRaw === "never")
    ? "never"
    : (doubleModeRaw === "minutes" || doubleModeRaw === "time" ? "time" : "hands");
  const intervalVal = Number(cfg.doubleInterval ?? cfg.doubleHands ?? fallback.doubleHands ?? 5) || 5;
  const minutesVal = Number(cfg.doubleInterval ?? cfg.doubleMinutes ?? fallback.doubleMinutes ?? 5) || 5;
  return {
    startingChips: Math.max(100, Number(cfg.startingChips ?? fallback.startingChips) || 5000),
    initialBigBlind: Math.max(2, Number(cfg.initialBigBlind ?? fallback.initialBigBlind) || 100),
    doubleMode,
    doubleHands: Math.max(2, Number(cfg.doubleHands ?? (doubleMode === "hands" ? intervalVal : fallback.doubleHands)) || 5),
    doubleMinutes: Math.max(2, Number(cfg.doubleMinutes ?? (doubleMode === "time" ? minutesVal : fallback.doubleMinutes)) || 5),
    doubleInterval: doubleMode === "time" ? Math.max(2, minutesVal) : Math.max(2, intervalVal),
    maxSeats: Math.max(2, Math.min(8, Number(cfg.maxSeats ?? fallback.maxSeats) || 8)),
    maxRebuys: cfg.maxRebuys !== undefined ? Number(cfg.maxRebuys) : (fallback.maxRebuys !== undefined ? Number(fallback.maxRebuys) : 1),
    showWinOdds: cfg.showWinOdds !== undefined ? !!cfg.showWinOdds : (fallback.showWinOdds !== false),
    allowReactions: cfg.allowReactions !== undefined ? !!cfg.allowReactions : (fallback.allowReactions !== false)
  };
}

function createInitialGameState(cfg = {}) {
  const safeCfg = normalizeConfig(cfg);
  return {
    config: safeCfg,
    hostId: "",
    hostEpoch: 1,
    version: 1,
    phase: "WAITING",
    handNumber: 0,
    blindLevel: 1,
    bigBlind: safeCfg.initialBigBlind,
    smallBlind: Math.max(1, Math.floor(safeCfg.initialBigBlind / 2)),
    handsUntilDouble: safeCfg.doubleHands,
    nextBlindTime: Date.now() + safeCfg.doubleMinutes * 60000,
    dealerSeat: -1,
    turnSeat: -1,
    turnDeadline: 0,
    turnDurationMs: 30000,
    pot: 0,
    currentBet: 0,
    minRaise: safeCfg.initialBigBlind,
    communityCards: [],
    deck: [],
    players: [],
    spectators: [],
    sessionStats: {},
    statusText: "میز ردیفه کاکو! لینک دعوت رو بفرست تا رفقا بیان.",
    winningCardIds: [],
    winnerIds: [],
    potResults: [],
    lastHandSummary: null,
    winByFold: false,
    showWinnerCards: false,
    showCardsDeadline: 0,
    nextHandDeadline: 0,
    rebuyDeadline: 0,
    tournamentFinished: false,
    readyNextIds: [],
    botActAt: 0,
    botActSeat: -1
  };
}

export class RoomHub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.env = env;
    this.state = null;

    // Zero-cost WebSocket keepalive auto-response during hibernation
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));

    // SQLite persistence table (Free Plan compatible)
    this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)");
    const rows = this.ctx.storage.sql.exec("SELECT v FROM kv WHERE k = 'state'").toArray();
    if (rows.length > 0 && rows[0].v) {
      try {
        this.state = JSON.parse(rows[0].v);
        if (this.state && !Array.isArray(this.state.spectators)) this.state.spectators = [];
        if (this.state && (!this.state.sessionStats || typeof this.state.sessionStats !== "object")) this.state.sessionStats = {};
        if (this.state && !Array.isArray(this.state.potResults)) this.state.potResults = [];
      } catch (e) {
        this.state = null;
      }
    }
  }

  saveState() {
    if (!this.state) return;
    this.state.version = (this.state.version || 0) + 1;
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO kv (k, v) VALUES ('state', ?)",
      JSON.stringify(this.state)
    );
  }

  getConnectedPlayerIds() {
    const ids = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      try {
        const att = ws.deserializeAttachment();
        if (att && att.pid) ids.add(att.pid);
      } catch (e) {}
    }
    return ids;
  }

  refreshOnlineFlags() {
    if (!this.state || !Array.isArray(this.state.players)) return;
    if (!Array.isArray(this.state.spectators)) this.state.spectators = [];
    const onlineIds = this.getConnectedPlayerIds();
    for (const p of this.state.players) {
      if (p.isBot) {
        p.isOnline = true;
        p.disconnected = false;
      } else {
        const live = onlineIds.has(p.id);
        p.isOnline = live;
        if (live) p.disconnected = false;
      }
    }
    for (const s of this.state.spectators) {
      s.isOnline = onlineIds.has(s.id);
    }
    // Keep a human room manager (hostId) across seated players and online spectators
    const curHostSeated = this.state.players.find(p => p.id === this.state.hostId && !p.isBot && p.isOnline);
    const curHostSpec = this.state.spectators.find(s => s.id === this.state.hostId && s.isOnline);
    if (!curHostSeated && !curHostSpec) {
      const nextMgr = this.state.players
        .filter(p => !p.isBot && p.isOnline)
        .sort((a, b) => a.seatIndex - b.seatIndex)[0]
        || this.state.spectators.find(s => s.isOnline);
      if (nextMgr) this.state.hostId = nextMgr.id;
    }
  }

  syncSessionStats() {
    if (!this.state) return;
    if (!this.state.sessionStats || typeof this.state.sessionStats !== "object") this.state.sessionStats = {};
    for (const p of this.state.players) {
      const ps = ensurePlayerStats(p);
      if (ps.handsPlayed > 0 || ps.wins > 0 || this.state.sessionStats[p.id]) {
        this.state.sessionStats[p.id] = {
          id: p.id,
          name: p.name,
          avatar: p.avatar,
          chips: p.chips,
          seatIndex: p.seatIndex,
          isBot: !!p.isBot,
          isSeated: true,
          stats: { ...ps }
        };
      }
    }
    for (const id of Object.keys(this.state.sessionStats)) {
      if (!this.state.players.some(p => p.id === id)) {
        this.state.sessionStats[id].isSeated = false;
      }
    }
  }

  sanitizeStateFor(targetPid) {
    const st = this.state;
    // In fold-win hands, keep winner's cards hidden unless winner explicitly clicked "Show"
    const revealAll = st.phase === "SHOWDOWN" && (!st.winByFold || !!st.showWinnerCards);
    return {
      config: st.config,
      hostId: st.hostId,
      hostEpoch: st.hostEpoch || 1,
      version: st.version || 1,
      phase: st.phase,
      handNumber: st.handNumber,
      blindLevel: st.blindLevel,
      bigBlind: st.bigBlind,
      smallBlind: st.smallBlind,
      handsUntilDouble: st.handsUntilDouble,
      nextBlindTime: st.nextBlindTime,
      dealerSeat: st.dealerSeat,
      turnSeat: st.turnSeat,
      turnDeadline: st.turnDeadline,
      turnDurationMs: st.turnDurationMs || 30000,
      pot: st.pot,
      currentBet: st.currentBet,
      minRaise: st.minRaise,
      communityCards: st.communityCards,
      statusText: st.statusText,
      nextHandDeadline: st.nextHandDeadline || 0,
      rebuyDeadline: st.rebuyDeadline || 0,
      tournamentFinished: !!st.tournamentFinished,
      winByFold: !!st.winByFold,
      showWinnerCards: !!st.showWinnerCards,
      showCardsDeadline: st.showCardsDeadline || 0,
      readyNextIds: Array.isArray(st.readyNextIds) ? st.readyNextIds : [],
      winningCardIds: st.winningCardIds || [],
      winnerIds: st.winnerIds || [],
      potResults: Array.isArray(st.potResults) ? st.potResults : [],
      lastHandSummary: st.lastHandSummary || null,
      sessionStats: Object.values(st.sessionStats || {}),
      spectators: (st.spectators || []).filter(s => s.isOnline !== false).map(s => ({
        id: s.id,
        name: s.name,
        avatar: s.avatar
      })),
      players: st.players.map(p => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        chips: p.chips,
        seatIndex: p.seatIndex,
        isBot: !!p.isBot,
        bet: p.bet || 0,
        totalBet: p.totalBet || 0,
        folded: !!p.folded,
        allIn: !!p.allIn,
        rebuysUsed: p.rebuysUsed || 0,
        rebuyDeclined: !!p.rebuyDeclined,
        pendingKick: !!p.pendingKick,
        pendingStandUp: !!p.pendingStandUp,
        stats: ensurePlayerStats(p),
        disconnected: !!p.disconnected,
        isOnline: p.isBot ? true : (p.isOnline !== false),
        hasActed: !!p.hasActed,
        lastAction: p.lastAction || "",
        actionType: p.actionType || "",
        hasCards: Array.isArray(p.holeCards) && p.holeCards.length === 2,
        holeCards: (p.id === targetPid || (revealAll && !p.folded)) ? (p.holeCards || []) : []
      }))
    };
  }

  broadcastState() {
    if (!this.state) return;
    this.refreshOnlineFlags();
    this.syncSessionStats();
    this.saveState();
    for (const ws of this.ctx.getWebSockets()) {
      try {
        const att = ws.deserializeAttachment() || {};
        const pid = att.pid || "";
        ws.send(JSON.stringify({
          type: "state",
          state: this.sanitizeStateFor(pid)
        }));
      } catch (e) {}
    }
  }

  broadcastEvent(eventType, payload) {
    const raw = JSON.stringify({ type: eventType, payload });
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(raw); } catch (e) {}
    }
  }

  async scheduleNextAlarm() {
    if (!this.state) return;
    const candidates = [];
    const now = Date.now();
    if (this.state.phase !== "WAITING" && this.state.phase !== "SHOWDOWN") {
      if (this.state.botActAt && this.state.botActAt > 0) candidates.push(this.state.botActAt);
      if (this.state.turnDeadline && this.state.turnDeadline > 0) candidates.push(this.state.turnDeadline);
    } else if (this.state.phase === "SHOWDOWN") {
      if (this.state.nextHandDeadline && this.state.nextHandDeadline > 0) candidates.push(this.state.nextHandDeadline);
      if (this.state.rebuyDeadline && this.state.rebuyDeadline > 0) candidates.push(this.state.rebuyDeadline);
    }
    if (candidates.length > 0) {
      const nextAt = Math.max(now + 120, Math.min(...candidates));
      await this.ctx.storage.setAlarm(nextAt);
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }

  isActiveInHand(p) {
    return !!p && !p.folded && (p.chips > 0 || p.allIn);
  }

  getEligibleForHand() {
    return this.state.players.filter(p => p.chips > 0 && !p.pendingKick && !p.pendingStandUp);
  }

  canAnyHumanRebuy() {
    const st = this.state;
    const maxR = st.config.maxRebuys ?? 1;
    return st.players.some(p =>
      !p.isBot &&
      !p.rebuyDeclined &&
      !p.pendingStandUp &&
      p.chips <= 0 &&
      (maxR === -1 || (p.rebuysUsed || 0) < maxR)
    );
  }

  getNextSeatIndex(fromSeat, predicate) {
    const seats = this.state.players.map(p => p.seatIndex).sort((a, b) => a - b);
    if (seats.length === 0) return -1;
    const maxS = this.state.config.maxSeats;
    for (let offset = 1; offset <= maxS; offset++) {
      const candidate = (fromSeat + offset + maxS) % maxS;
      const pl = this.state.players.find(p => p.seatIndex === candidate);
      if (pl && predicate(pl)) return candidate;
    }
    return -1;
  }

  setTurnTo(seatIdx) {
    const st = this.state;
    st.turnSeat = seatIdx;
    st.botActAt = 0;
    st.botActSeat = -1;
    if (seatIdx !== -1 && st.phase !== "WAITING" && st.phase !== "SHOWDOWN") {
      const tp = st.players.find(p => p.seatIndex === seatIdx);
      const dur = getTurnDurationMsForPlayer(tp);
      st.turnDurationMs = dur;
      st.turnDeadline = Date.now() + dur;
      if (tp && tp.isBot) {
        st.botActSeat = seatIdx;
        st.botActAt = Date.now() + 900 + Math.floor(Math.random() * 750);
      }
    } else {
      st.turnDeadline = 0;
      st.turnDurationMs = 30000;
    }
  }

  postBet(player, amount, label = "", actType = "") {
    const actual = Math.min(player.chips, Math.max(0, Math.floor(amount)));
    player.chips -= actual;
    player.bet += actual;
    player.totalBet += actual;
    this.state.pot += actual;
    if (player.chips === 0 && actual > 0) {
      player.allIn = true;
      ensurePlayerStats(player).allIns++;
      this.broadcastEvent("fx_allin", { name: player.name, seatIndex: player.seatIndex, amount: actual });
    }
    if (label) player.lastAction = label;
    if (actType) player.actionType = player.allIn ? "allin" : actType;
    if (actual > 0) {
      this.broadcastEvent("fx_chip", { seatIndex: player.seatIndex, amount: actual });
      this.broadcastEvent("sound", { name: "chip" });
    }
    return actual;
  }

  checkBlindIncrease() {
    const st = this.state;
    if (st.config.doubleMode === "never" || st.handNumber <= 1) return;
    let shouldDouble = false;
    if (st.config.doubleMode === "hands") {
      st.handsUntilDouble--;
      if (st.handsUntilDouble <= 0) {
        shouldDouble = true;
        st.handsUntilDouble = st.config.doubleHands;
      }
    } else if (st.config.doubleMode === "time") {
      if (Date.now() >= st.nextBlindTime) {
        shouldDouble = true;
        st.nextBlindTime = Date.now() + st.config.doubleMinutes * 60000;
      }
    }
    if (shouldDouble) {
      st.blindLevel++;
      st.bigBlind *= 2;
      st.smallBlind = Math.max(1, Math.floor(st.bigBlind / 2));
      this.broadcastEvent("sound", { name: "blindup" });
      this.broadcastEvent("toast", { msg: `بلایند ۲ برابر شد! (${st.smallBlind} / ${st.bigBlind})`, type: "warn" });
    }
  }

  movePlayerToSpectator(playerId, toastMsg = "") {
    const st = this.state;
    const idx = st.players.findIndex(p => p.id === playerId);
    if (idx === -1) return false;
    const [pl] = st.players.splice(idx, 1);
    if (!pl.isBot) {
      if (!Array.isArray(st.spectators)) st.spectators = [];
      const existingSpec = st.spectators.find(s => s.id === pl.id);
      if (!existingSpec) {
        st.spectators.push({ id: pl.id, name: pl.name, avatar: pl.avatar, isOnline: true });
      }
    }
    if (toastMsg) {
      this.broadcastEvent("toast", { msg: toastMsg, type: "info" });
    }
    return true;
  }

  processPendingDepartures() {
    const st = this.state;
    if (!Array.isArray(st.spectators)) st.spectators = [];
    const remaining = [];
    for (const p of st.players) {
      if (p.pendingKick && p.isBot) {
        continue;
      }
      if (p.pendingStandUp && !p.isBot) {
        if (!st.spectators.some(s => s.id === p.id)) {
          st.spectators.push({ id: p.id, name: p.name, avatar: p.avatar, isOnline: p.isOnline !== false });
        }
        continue;
      }
      remaining.push(p);
    }
    st.players = remaining;
  }

  startNewHand() {
    const st = this.state;
    this.processPendingDepartures();

    const eligible = st.players.filter(p => p.chips > 0);
    if (eligible.length < 2) {
      st.phase = "WAITING";
      this.setTurnTo(-1);
      st.nextHandDeadline = 0;
      st.readyNextIds = [];
      st.statusText = "حداقل ۲ بازیکن با چیپ لازم است تا دست بعدی شروع شود.";
      this.broadcastState();
      return;
    }

    st.handNumber++;
    this.checkBlindIncrease();

    st.deck = createShuffledDeck();
    st.communityCards = [];
    st.pot = 0;
    st.currentBet = 0;
    st.minRaise = st.bigBlind;
    st.winningCardIds = [];
    st.winnerIds = [];
    st.potResults = [];
    st.winByFold = false;
    st.showWinnerCards = false;
    st.showCardsDeadline = 0;
    st.nextHandDeadline = 0;
    st.rebuyDeadline = 0;
    st.tournamentFinished = false;
    st.readyNextIds = [];
    st.phase = "PREFLOP";

    for (const p of st.players) {
      p.bet = 0;
      p.totalBet = 0;
      p.allIn = false;
      p.hasActed = false;
      p.holeCards = [];
      p.actionType = "";
      if (p.chips <= 0) {
        p.folded = true;
        p.lastAction = p.rebuyDeclined ? "تماشاگر" : "حذف شده";
        p.actionType = "fold";
      } else {
        p.folded = false;
        p.lastAction = "";
        ensurePlayerStats(p).handsPlayed++;
        p.holeCards = [st.deck.pop(), st.deck.pop()];
      }
    }

    st.dealerSeat = this.getNextSeatIndex(st.dealerSeat, p => !p.folded);
    const activeCount = st.players.filter(p => !p.folded).length;
    let sbSeat, bbSeat;
    if (activeCount === 2) {
      sbSeat = st.dealerSeat;
      bbSeat = this.getNextSeatIndex(sbSeat, p => !p.folded);
    } else {
      sbSeat = this.getNextSeatIndex(st.dealerSeat, p => !p.folded);
      bbSeat = this.getNextSeatIndex(sbSeat, p => !p.folded);
    }

    const sbPl = st.players.find(p => p.seatIndex === sbSeat);
    const bbPl = st.players.find(p => p.seatIndex === bbSeat);
    this.postBet(sbPl, st.smallBlind, `اسمال بلایند`, "sb");
    this.postBet(bbPl, st.bigBlind, `بیگ بلایند`, "bb");
    st.currentBet = Math.max(sbPl.bet, bbPl.bet);

    const firstTurn = this.getNextSeatIndex(bbSeat, p => this.isActiveInHand(p) && !p.allIn);
    this.setTurnTo(firstTurn);
    st.statusText = `دست #${st.handNumber} — پری‌فلاپ (Pre-Flop) · بریم تو کارش کاکو!`;
    this.broadcastEvent("sound", { name: "deal" });

    if (firstTurn === -1) {
      this.broadcastState();
      this.advancePhaseOrShowdown();
      return;
    }
    this.broadcastState();
  }

  handlePlayerAction(playerId, action, amount = 0, isAutoTimeout = false) {
    const st = this.state;
    if (!st || st.phase === "WAITING" || st.phase === "SHOWDOWN") return;
    const pl = st.players.find(p => p.id === playerId);
    if (!pl || pl.seatIndex !== st.turnSeat || pl.folded || pl.allIn) return;

    if (!isAutoTimeout && !pl.isBot) {
      pl.consecutiveTimeouts = 0;
    }

    const toCall = Math.max(0, st.currentBet - pl.bet);
    if (action === "fold") {
      pl.folded = true;
      pl.hasActed = true;
      pl.lastAction = isAutoTimeout ? "فولد خودکار" : "فولد";
      pl.actionType = "fold";
      ensurePlayerStats(pl).folds++;
      this.broadcastEvent("sound", { name: "fold" });
    } else if (action === "check_call") {
      if (toCall === 0) {
        pl.hasActed = true;
        pl.lastAction = isAutoTimeout ? "چک خودکار" : "چک";
        pl.actionType = "check";
        this.broadcastEvent("sound", { name: "check" });
      } else {
        const paid = this.postBet(pl, toCall);
        pl.hasActed = true;
        pl.lastAction = pl.allIn ? "🔥 آل-این" : "کال";
        pl.actionType = pl.allIn ? "allin" : "call";
      }
    } else if (action === "raise") {
      const targetTotal = Math.max(st.currentBet + st.minRaise, Math.floor(amount));
      const maxTotal = pl.bet + pl.chips;
      const finalTotal = Math.min(maxTotal, targetTotal);
      const added = Math.max(0, finalTotal - pl.bet);
      const prevBet = st.currentBet;
      this.postBet(pl, added);
      pl.hasActed = true;
      if (pl.bet > prevBet) {
        const diff = pl.bet - prevBet;
        if (diff >= st.minRaise) st.minRaise = diff;
        st.currentBet = pl.bet;
        for (const other of st.players) {
          if (other.id !== pl.id && this.isActiveInHand(other) && !other.allIn) {
            other.hasActed = false;
          }
        }
        pl.lastAction = pl.allIn ? "🔥 آل-این" : (prevBet === 0 ? "بت" : "ریز");
        pl.actionType = pl.allIn ? "allin" : (prevBet === 0 ? "bet" : "raise");
      } else {
        pl.lastAction = pl.allIn ? "🔥 آل-این" : "کال";
        pl.actionType = pl.allIn ? "allin" : "call";
      }
    }

    this.advanceTurnOrPhase();
  }

  advanceTurnOrPhase() {
    const st = this.state;
    const remaining = st.players.filter(p => !p.folded);
    if (remaining.length <= 1) {
      this.finishHandByFold(remaining[0]);
      return;
    }

    const canStillBet = remaining.filter(p => !p.allIn && p.chips > 0);
    const someoneNeedsToAct = canStillBet.some(p => !p.hasActed || p.bet < st.currentBet);

    if (!someoneNeedsToAct) {
      this.advancePhaseOrShowdown();
      return;
    }

    const nextSeat = this.getNextSeatIndex(
      st.turnSeat,
      p => !p.folded && !p.allIn && p.chips > 0 && (!p.hasActed || p.bet < st.currentBet)
    );
    if (nextSeat === -1) {
      this.advancePhaseOrShowdown();
    } else {
      this.setTurnTo(nextSeat);
      this.broadcastState();
    }
  }

  advancePhaseOrShowdown() {
    const st = this.state;
    for (const p of st.players) {
      p.bet = 0;
      p.hasActed = false;
      if (!p.folded && !p.allIn) {
        p.lastAction = "";
        p.actionType = "";
      }
    }
    st.currentBet = 0;
    st.minRaise = st.bigBlind;

    if (st.phase === "PREFLOP") {
      st.phase = "FLOP";
      st.communityCards.push(st.deck.pop(), st.deck.pop(), st.deck.pop());
      st.statusText = "فلاپ (Flop) ریخت رو میز، حواستو جمع کُ کاکو!";
      this.broadcastEvent("sound", { name: "deal" });
    } else if (st.phase === "FLOP") {
      st.phase = "TURN";
      st.communityCards.push(st.deck.pop());
      st.statusText = "تِرن (Turn) اومد کاکو، بازی حساس شد!";
      this.broadcastEvent("sound", { name: "deal" });
    } else if (st.phase === "TURN") {
      st.phase = "RIVER";
      st.communityCards.push(st.deck.pop());
      st.statusText = "ریور (River) اومد! آخرِ خطه کاکو!";
      this.broadcastEvent("sound", { name: "deal" });
    } else {
      this.resolveShowdown();
      return;
    }

    const canActPlayers = st.players.filter(p => !p.folded && !p.allIn && p.chips > 0);
    if (canActPlayers.length <= 1) {
      this.setTurnTo(-1);
      while (st.communityCards.length < 5 && st.deck.length > 0) {
        st.communityCards.push(st.deck.pop());
      }
      this.resolveShowdown();
      return;
    }

    const firstPost = this.getNextSeatIndex(st.dealerSeat, p => !p.folded && !p.allIn && p.chips > 0);
    this.setTurnTo(firstPost);
    this.broadcastState();
  }

  finishHandByFold(winner) {
    const st = this.state;
    st.phase = "SHOWDOWN";
    st.winByFold = true;
    st.showWinnerCards = false;
    st.showCardsDeadline = Date.now() + SHOW_CARDS_WINDOW_MS;
    st.winningCardIds = [];
    this.setTurnTo(-1);
    st.potResults = [];
    if (winner) {
      winner.chips += st.pot;
      st.winnerIds = [winner.id];
      ensurePlayerStats(winner).wins++;
      st.potResults = [{
        label: "Main Pot",
        amount: st.pot,
        isSplit: false,
        winners: [{ id: winner.id, name: winner.name, seatIndex: winner.seatIndex, amount: st.pot, handEn: "Win by Fold" }]
      }];
      st.statusText = `🏆 دس خوش کاکو! ${winner.name} پات ${st.pot.toLocaleString()} رو بدون شو کردن زد به جیب!`;
      st.lastHandSummary = {
        handNumber: st.handNumber,
        communityCards: [...st.communityCards],
        potResults: st.potResults,
        statusText: st.statusText,
        winByFold: true
      };
      this.broadcastEvent("fx_win_chips", { seatIndex: winner.seatIndex, amount: st.pot });
      this.broadcastEvent("sound", { name: "win" });
    }
    this.finalizePostHand();
  }

  resolveShowdown() {
    const st = this.state;
    st.phase = "SHOWDOWN";
    st.winByFold = false;
    st.showWinnerCards = true;
    st.showCardsDeadline = 0;
    this.setTurnTo(-1);

    const contenders = st.players.filter(p => !p.folded);
    const evalMap = new Map();
    for (const p of contenders) {
      const ev = evaluateBestHand([...p.holeCards, ...st.communityCards]);
      evalMap.set(p.id, ev);
      const ps = ensurePlayerStats(p);
      if (ev.category > ps.bestHandCat) {
        ps.bestHandCat = ev.category;
        ps.bestHandName = ev.nameEn || ev.nameFa;
      }
    }

    // Exact multi-way side-pot & split-pot distribution with official odd-chip rule (left of dealer)
    const contributors = st.players.filter(p => p.totalBet > 0);
    const levels = [...new Set(contributors.map(p => p.totalBet))].sort((a, b) => a - b);
    const maxS = st.config.maxSeats || 8;
    const distFromDealer = (seatIdx) => ((seatIdx - st.dealerSeat - 1) % maxS + maxS) % maxS;

    let prev = 0;
    const wonByPlayer = {};
    let bestOverallEv = null;
    const winCardSet = new Set();
    let hadSplitPot = false;
    let contestedPotsCount = 0;
    const rawPotResults = [];

    for (const lvl of levels) {
      const slice = lvl - prev;
      prev = lvl;
      if (slice <= 0) continue;

      const sliceContributors = contributors.filter(p => p.totalBet >= lvl);
      const potSlice = slice * sliceContributors.length;
      const eligible = contenders.filter(p => p.totalBet >= lvl);

      if (eligible.length === 0) {
        for (const p of sliceContributors) p.chips += slice;
        continue;
      }

      if (eligible.length === 1) {
        // Uncalled over-bet returned cleanly to the sole eligible bettor (not a contested side pot)
        const sole = eligible[0];
        sole.chips += potSlice;
        wonByPlayer[sole.id] = (wonByPlayer[sole.id] || 0) + potSlice;
        continue;
      }

      contestedPotsCount++;
      let bestEv = null;
      let winners = [];
      for (const p of eligible) {
        const ev = evalMap.get(p.id);
        if (!bestEv) {
          bestEv = ev;
          winners = [p];
        } else {
          const cmp = compareScoreArrays(ev.score, bestEv.score);
          if (cmp > 0) {
            bestEv = ev;
            winners = [p];
          } else if (cmp === 0) {
            winners.push(p);
          }
        }
      }

      if (winners.length > 1) hadSplitPot = true;
      winners.sort((a, b) => distFromDealer(a.seatIndex) - distFromDealer(b.seatIndex));

      if (!bestOverallEv || compareScoreArrays(bestEv.score, bestOverallEv.score) > 0) {
        bestOverallEv = bestEv;
      }

      const share = Math.floor(potSlice / winners.length);
      let rem = potSlice - share * winners.length;
      const potWinners = [];
      for (const w of winners) {
        const amt = share + (rem > 0 ? 1 : 0);
        if (rem > 0) rem--;
        w.chips += amt;
        wonByPlayer[w.id] = (wonByPlayer[w.id] || 0) + amt;
        const wEv = evalMap.get(w.id);
        for (const c of wEv.cards) winCardSet.add(c.id);
        potWinners.push({
          id: w.id,
          name: w.name,
          seatIndex: w.seatIndex,
          amount: amt,
          handEn: wEv.nameEn || wEv.nameFa
        });
      }

      rawPotResults.push({
        label: contestedPotsCount === 1 ? "Main Pot" : (contestedPotsCount === 2 ? "Side Pot" : `Side Pot #${contestedPotsCount - 1}`),
        amount: potSlice,
        isSplit: winners.length > 1,
        winners: potWinners
      });
    }

    // Merge consecutive pots won by the exact same single winner so banner stays ultra-clean
    const potResults = [];
    for (const pr of rawPotResults) {
      const last = potResults[potResults.length - 1];
      if (last && !last.isSplit && !pr.isSplit && last.winners.length === 1 && pr.winners.length === 1 && last.winners[0].id === pr.winners[0].id) {
        last.amount += pr.amount;
        last.winners[0].amount += pr.winners[0].amount;
      } else {
        potResults.push(pr);
      }
    }

    const winnerIds = Object.keys(wonByPlayer);
    st.winnerIds = winnerIds;
    st.winningCardIds = Array.from(winCardSet);
    st.potResults = potResults;

    if (contenders.length === 2 && winnerIds.length === 1) {
      const wId = winnerIds[0];
      const loser = contenders.find(p => p.id !== wId);
      ensurePlayerStats(st.players.find(p => p.id === wId)).huWins++;
      if (loser) ensurePlayerStats(loser).huLosses++;
    }

    const parts = [];
    for (const id of winnerIds) {
      const pl = st.players.find(p => p.id === id);
      if (pl) {
        ensurePlayerStats(pl).wins++;
        parts.push(`${pl.name} (+${wonByPlayer[id].toLocaleString()})`);
        this.broadcastEvent("fx_win_chips", { seatIndex: pl.seatIndex, amount: wonByPlayer[id] });
      }
    }

    const handLabel = bestOverallEv ? (bestOverallEv.nameEn || bestOverallEv.nameFa) : "";
    const prefix = hadSplitPot ? "🤝 Split Pot · " : "🏆 ";
    st.statusText = `${prefix}${parts.join(" و ")} — ${handLabel}`;

    st.lastHandSummary = {
      handNumber: st.handNumber,
      communityCards: [...st.communityCards],
      potResults,
      statusText: st.statusText,
      winByFold: false
    };

    this.broadcastEvent("sound", { name: "win" });
    this.finalizePostHand();
  }

  finalizePostHand() {
    const st = this.state;
    const eligible = this.getEligibleForHand();
    const canAnyoneRebuy = this.canAnyHumanRebuy();
    if (eligible.length >= 2) {
      st.tournamentFinished = false;
      st.rebuyDeadline = 0;
      st.readyNextIds = st.players.filter(p => p.isBot && p.chips > 0 && !p.pendingKick).map(p => p.id);
      st.nextHandDeadline = Date.now() + END_OF_HAND_DELAY_MS;
    } else if (eligible.length === 1 && canAnyoneRebuy) {
      st.tournamentFinished = false;
      st.nextHandDeadline = 0;
      if (!st.rebuyDeadline || st.rebuyDeadline <= Date.now()) {
        st.rebuyDeadline = Date.now() + REBUY_DECISION_WINDOW_MS;
      }
    } else if (eligible.length === 1 && !canAnyoneRebuy) {
      st.nextHandDeadline = 0;
      st.rebuyDeadline = 0;
      if (!st.tournamentFinished) {
        st.tournamentFinished = true;
        this.broadcastEvent("fx_champion", {});
      }
    } else {
      st.nextHandDeadline = 0;
      st.rebuyDeadline = 0;
      // When all players stand up (0 seated), reset table cleanly to WAITING so "+ نشستن" & Start Game work immediately!
      if (st.players.length === 0) {
        st.phase = "WAITING";
        st.pot = 0;
        st.currentBet = 0;
        st.communityCards = [];
        st.winnerIds = [];
        st.winningCardIds = [];
        st.potResults = [];
        st.winByFold = false;
        st.showWinnerCards = false;
        st.tournamentFinished = false;
        st.statusText = "میز آماده دور جدیده کاکو! روی هر صندلی بزن و بشین.";
      }
    }
    this.broadcastState();
  }

  handleReadyNextHand(playerId) {
    const st = this.state;
    if (!st || st.phase !== "SHOWDOWN" || this.getEligibleForHand().length < 2) return;
    if (!Array.isArray(st.readyNextIds)) st.readyNextIds = [];
    if (!st.readyNextIds.includes(playerId)) st.readyNextIds.push(playerId);
    const activeHumans = st.players.filter(p => !p.isBot && p.chips > 0 && p.isOnline !== false && !p.pendingStandUp);
    const allReady = activeHumans.length > 0 && activeHumans.every(p => st.readyNextIds.includes(p.id));
    if (allReady) {
      this.startNewHand();
    } else {
      this.broadcastState();
    }
  }

  makeBotDecision(bot) {
    const st = this.state;
    const toCall = Math.max(0, st.currentBet - bot.bet);
    const ev = evaluateBestHand([...bot.holeCards, ...st.communityCards]);
    const c1 = bot.holeCards[0], c2 = bot.holeCards[1];
    let strength = 0.35;
    if (st.phase === "PREFLOP") {
      const high = Math.max(c1.r, c2.r), low = Math.min(c1.r, c2.r);
      const isPair = c1.r === c2.r;
      const suited = c1.s === c2.s;
      if (isPair) strength = 0.55 + (high / 14) * 0.42;
      else strength = ((high + low) / 28) * 0.62 + (suited ? 0.08 : 0) + (high >= 13 && low >= 10 ? 0.14 : 0);
    } else {
      strength = Math.min(0.99, 0.22 + ev.category * 0.16);
    }

    const pers = bot.personality || "balanced";
    const bias = pers === "aggressive" ? 0.08 : (pers === "tight" ? -0.07 : 0);
    const eff = Math.max(0, Math.min(1, strength + bias));
    const callRatio = toCall / Math.max(1, bot.chips);
    const rand = Math.random();

    if (toCall === 0) {
      if (eff > 0.72 && rand < 0.55 && bot.chips > st.bigBlind) {
        const betAmt = Math.min(bot.chips, Math.max(st.bigBlind, Math.floor(st.pot * 0.5)));
        this.handlePlayerAction(bot.id, "raise", bot.bet + betAmt);
      } else {
        this.handlePlayerAction(bot.id, "check_call");
      }
      return;
    }

    // Smart All-In defense (never blindly calls All-In with weak hands!)
    if (callRatio >= 0.45) {
      if (eff >= 0.78 || (eff >= 0.68 && rand < 0.35)) {
        this.handlePlayerAction(bot.id, "check_call");
      } else {
        this.handlePlayerAction(bot.id, "fold");
      }
      return;
    }

    const potOdds = toCall / Math.max(1, st.pot + toCall);
    if (eff < potOdds + 0.1 && callRatio > 0.12 && rand < 0.82) {
      this.handlePlayerAction(bot.id, "fold");
    } else if (eff > 0.78 && rand < 0.4 && bot.chips > toCall + st.minRaise) {
      const raiseTo = st.currentBet + Math.max(st.minRaise, Math.floor(st.pot * 0.5));
      this.handlePlayerAction(bot.id, "raise", raiseTo);
    } else {
      this.handlePlayerAction(bot.id, "check_call");
    }
  }

  async alarm() {
    if (!this.state) return;
    const st = this.state;
    const now = Date.now();

    if (st.phase === "SHOWDOWN" && st.rebuyDeadline > 0 && now >= st.rebuyDeadline - 100) {
      st.rebuyDeadline = 0;
      for (const p of st.players) {
        if (!p.isBot && p.chips <= 0) {
          p.rebuyDeclined = true;
          p.lastAction = "تماشاگر";
        }
      }
      this.finalizePostHand();
      await this.scheduleNextAlarm();
      return;
    }

    if (st.phase === "SHOWDOWN" && st.nextHandDeadline > 0 && now >= st.nextHandDeadline - 100) {
      this.startNewHand();
      await this.scheduleNextAlarm();
      return;
    }

    if (st.phase !== "WAITING" && st.phase !== "SHOWDOWN" && st.turnSeat !== -1) {
      const tp = st.players.find(p => p.seatIndex === st.turnSeat);
      if (tp && tp.isBot && st.botActAt > 0 && now >= st.botActAt - 100) {
        this.makeBotDecision(tp);
        await this.scheduleNextAlarm();
        return;
      }
      if (tp && st.turnDeadline > 0 && now >= st.turnDeadline - 100) {
        if (!tp.isBot) tp.consecutiveTimeouts = (tp.consecutiveTimeouts || 0) + 1;
        const toCall = Math.max(0, st.currentBet - tp.bet);
        this.handlePlayerAction(tp.id, toCall === 0 ? "check_call" : "fold", 0, true);
        await this.scheduleNextAlarm();
        return;
      }
    }

    await this.scheduleNextAlarm();
  }

  async fetch(request) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response(JSON.stringify({ ok: true, hasRoom: !!this.state }), {
        headers: { "Content-Type": "application/json", ...CORS_HEADERS }
      });
    }

    const pid = url.searchParams.get("pid") || "";
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    // Close any stale duplicate socket for the same playerId
    if (pid) {
      for (const oldWs of this.ctx.getWebSockets()) {
        try {
          const att = oldWs.deserializeAttachment();
          if (att && att.pid === pid) oldWs.close(1000, "reconnected");
        } catch (e) {}
      }
    }

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ pid });

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, rawMsg) {
    if (rawMsg === "ping") return;
    let msg;
    try { msg = JSON.parse(typeof rawMsg === "string" ? rawMsg : new TextDecoder().decode(rawMsg)); } catch (e) { return; }
    if (!msg || typeof msg !== "object") return;

    const att = ws.deserializeAttachment() || {};
    const senderId = msg.playerId || (msg.profile && msg.profile.id) || att.pid || "";
    if (senderId && att.pid !== senderId) {
      ws.serializeAttachment({ pid: senderId });
    }

    // 1. Create or Join Room
    if (msg.type === "create_room") {
      if (!this.state || msg.forceReset) {
        this.state = createInitialGameState(msg.config || {});
        this.state.hostId = senderId;
      }
      this.joinOrUpdatePlayer(msg.profile, true);
      this.broadcastState();
      await this.scheduleNextAlarm();
      return;
    }

    if (msg.type === "join") {
      if (!this.state) {
        if (msg.createIfMissing) {
          this.state = createInitialGameState(msg.config || {});
          this.state.hostId = senderId;
        } else {
          ws.send(JSON.stringify({ type: "room_empty", message: "این میز هنوز ساخته نشده یا بسته شده است." }));
          return;
        }
      }
      const err = this.joinOrUpdatePlayer(msg.profile, false);
      if (err) {
        ws.send(JSON.stringify({ type: "error", message: err }));
        return;
      }
      this.broadcastState();
      await this.scheduleNextAlarm();
      return;
    }

    if (!this.state) return;

    if (msg.type === "start_game") {
      if (this.state.phase === "WAITING") {
        this.startNewHand();
      }
    } else if (msg.type === "add_bot") {
      if (this.state.players.length < this.state.config.maxSeats) {
        let seatIdx = -1;
        for (let i = 0; i < this.state.config.maxSeats; i++) {
          if (!this.state.players.some(p => p.seatIndex === i)) { seatIdx = i; break; }
        }
        if (seatIdx !== -1) {
          const usedNames = new Set(this.state.players.map(p => p.name));
          const bName = BOT_NAMES.find(n => !usedNames.has(n)) || `ربات ${seatIdx + 1}`;
          this.state.players.push({
            id: `bot_${Date.now()}_${seatIdx}`,
            name: bName,
            avatar: PRESET_AVATARS[seatIdx % PRESET_AVATARS.length],
            chips: this.state.config.startingChips,
            seatIndex: seatIdx,
            isBot: true,
            isOnline: true,
            personality: BOT_PERSONALITIES[seatIdx % BOT_PERSONALITIES.length],
            bet: 0, totalBet: 0,
            folded: this.state.phase !== "WAITING",
            allIn: false, hasActed: false,
            rebuysUsed: 0,
            rebuyDeclined: false,
            pendingKick: false,
            pendingStandUp: false,
            holeCards: [],
            lastAction: "ربات آماده",
            actionType: ""
          });
          this.broadcastEvent("toast", { msg: `ربات ${bName} پشت میز نشست!`, type: "info" });
          this.broadcastState();
        }
      }
    } else if (msg.type === "kick_bot") {
      if (senderId === this.state.hostId && msg.botId) {
        const idx = this.state.players.findIndex(p => p.id === msg.botId && p.isBot);
        if (idx !== -1) {
          const bot = this.state.players[idx];
          const canRemoveNow = this.state.phase === "WAITING" || this.state.phase === "SHOWDOWN" || bot.folded || bot.chips <= 0;
          if (canRemoveNow) {
            this.state.players.splice(idx, 1);
            this.broadcastEvent("toast", { msg: `ربات ${bot.name} از میز خارج شد.`, type: "info" });
            if (this.state.phase === "SHOWDOWN") this.finalizePostHand();
            else this.broadcastState();
          } else {
            bot.pendingKick = true;
            bot.lastAction = "حذف دست بعد";
            this.broadcastEvent("toast", { msg: `ربات ${bot.name} بعد از این دست از میز حذف میشه.`, type: "info" });
            this.broadcastState();
          }
        }
      }
    } else if (msg.type === "sit_down") {
      const seatIdx = Number(msg.seatIndex);
      const st = this.state;
      if (Number.isInteger(seatIdx) && seatIdx >= 0 && seatIdx < st.config.maxSeats) {
        const alreadySeated = st.players.some(p => p.id === senderId);
        const seatTaken = st.players.some(p => p.seatIndex === seatIdx);
        if (!alreadySeated && !seatTaken) {
          if (!Array.isArray(st.spectators)) st.spectators = [];
          const specIdx = st.spectators.findIndex(s => s.id === senderId);
          const spec = specIdx !== -1 ? st.spectators.splice(specIdx, 1)[0] : null;
          const prof = msg.profile || spec || { id: senderId, name: "بازیکن" };
          st.players.push({
            id: senderId,
            name: prof.name || "بازیکن",
            avatar: prof.avatar || PRESET_AVATARS[seatIdx % PRESET_AVATARS.length],
            chips: st.config.startingChips,
            seatIndex: seatIdx,
            isBot: false,
            isOnline: true,
            disconnected: false,
            consecutiveTimeouts: 0,
            bet: 0, totalBet: 0,
            folded: st.phase !== "WAITING",
            allIn: false, hasActed: false,
            rebuysUsed: 0,
            rebuyDeclined: false,
            pendingKick: false,
            pendingStandUp: false,
            holeCards: [],
            lastAction: st.phase === "WAITING" ? "نشست" : "منتظر دست بعد",
            actionType: ""
          });
          this.broadcastEvent("toast", { msg: `🪑 ${prof.name || "بازیکن"} روی صندلی نشست!`, type: "success" });
          if (st.phase === "SHOWDOWN") {
            if (st.tournamentFinished || st.players.length <= 1) {
              // Transition cleanly to WAITING so host can start a fresh round or wait for others
              st.phase = "WAITING";
              st.pot = 0;
              st.communityCards = [];
              st.winnerIds = [];
              st.winningCardIds = [];
              st.potResults = [];
              st.tournamentFinished = false;
              st.nextHandDeadline = 0;
              st.rebuyDeadline = 0;
              st.statusText = "آماده شروع دور جدید! منتظر نشستن بقیه یا زدن شروع بازی.";
            } else if (this.getEligibleForHand().length >= 2 && !st.nextHandDeadline) {
              st.rebuyDeadline = 0;
              st.tournamentFinished = false;
              st.nextHandDeadline = Date.now() + 3000;
            }
          }
          this.broadcastState();
        } else if (seatTaken) {
          ws.send(JSON.stringify({ type: "toast", payload: { msg: "این صندلی همین الان پر شد! صندلی دیگه‌ای انتخاب کن.", type: "warn" } }));
        }
      }
    } else if (msg.type === "stand_up") {
      const st = this.state;
      const pl = st.players.find(p => p.id === senderId && !p.isBot);
      if (pl) {
        const canStandNow = st.phase === "WAITING" || st.phase === "SHOWDOWN" || pl.folded || pl.chips <= 0;
        if (canStandNow) {
          this.movePlayerToSpectator(pl.id, `👀 ${pl.name} از میز بلند شد و تماشاگر شد.`);
          if (st.phase === "SHOWDOWN") this.finalizePostHand();
          else this.broadcastState();
        } else {
          pl.pendingStandUp = true;
          pl.lastAction = "بلند شدن دست بعد";
          this.broadcastEvent("toast", { msg: `${pl.name} بعد از پایان این دست تماشاگر میشه.`, type: "info" });
          this.broadcastState();
        }
      }
    } else if (msg.type === "show_cards") {
      const st = this.state;
      if (st.phase === "SHOWDOWN" && st.winByFold && !st.showWinnerCards && st.winnerIds.includes(senderId)) {
        st.showWinnerCards = true;
        st.showCardsDeadline = 0;
        const pl = st.players.find(p => p.id === senderId);
        if (pl) {
          this.broadcastEvent("toast", { msg: `👁 ${pl.name} کارت‌هاش رو نشون داد!`, type: "info" });
        }
        this.broadcastState();
      }
    } else if (msg.type === "action") {
      this.handlePlayerAction(senderId, msg.action, msg.amount, false);
    } else if (msg.type === "reaction") {
      if (this.state.config.allowReactions) {
        const pl = this.state.players.find(p => p.id === senderId);
        if (pl) pl.consecutiveTimeouts = 0;
        this.broadcastEvent("fx_reaction", { playerId: senderId, text: msg.text, emoji: msg.emoji });
      }
    } else if (msg.type === "rebuy") {
      const pl = this.state.players.find(p => p.id === senderId);
      const maxR = this.state.config.maxRebuys ?? 1;
      const used = pl ? (pl.rebuysUsed || 0) : 0;
      const inActiveHand = this.state.phase !== "WAITING" && this.state.phase !== "SHOWDOWN";
      const isLiveAllIn = inActiveHand && pl && this.isActiveInHand(pl) && pl.allIn;
      if (pl && pl.chips <= 0 && !isLiveAllIn && (maxR === -1 || used < maxR)) {
        pl.rebuysUsed = used + 1;
        pl.rebuyDeclined = false;
        pl.chips = this.state.config.startingChips;
        pl.folded = inActiveHand || !(Array.isArray(pl.holeCards) && pl.holeCards.length === 2);
        pl.allIn = false;
        pl.consecutiveTimeouts = 0;
        pl.lastAction = inActiveHand ? "ریبای شد · منتظر دست بعد" : `ریبای (${pl.rebuysUsed})`;
        pl.actionType = "";
        this.state.rebuyDeadline = 0;
        this.state.tournamentFinished = false;
        this.broadcastEvent("toast", { msg: `${pl.name} ریبای زد!`, type: "success" });
        if (!inActiveHand && this.getEligibleForHand().length >= 2) {
          this.state.nextHandDeadline = Date.now() + 2000;
        }
        this.broadcastState();
      }
    } else if (msg.type === "decline_rebuy") {
      const st = this.state;
      const pl = st.players.find(p => p.id === senderId && !p.isBot);
      if (pl && pl.chips <= 0) {
        pl.rebuyDeclined = true;
        this.movePlayerToSpectator(pl.id, `👀 ${pl.name} از ریبای انصراف داد و تماشاگر شد.`);
        if (st.phase === "SHOWDOWN") {
          this.finalizePostHand();
        } else {
          this.broadcastState();
        }
      }
    } else if (msg.type === "request_next_hand") {
      this.handleReadyNextHand(senderId);
    } else if (msg.type === "request_rematch") {
      if (this.state.phase === "SHOWDOWN" || this.state.phase === "WAITING") {
        const st = this.state;
        if (msg.config && typeof msg.config === "object") {
          st.config = normalizeConfig(msg.config, st.config);
        }
        // Re-seat spectators if seats are available and rematch is requested? Keep seated players intact, adjust seat indices if maxSeats shrunk
        if (st.players.length > st.config.maxSeats) {
          const overflow = st.players.splice(st.config.maxSeats);
          for (const op of overflow) {
            if (!op.isBot && !st.spectators.some(s => s.id === op.id)) {
              st.spectators.push({ id: op.id, name: op.name, avatar: op.avatar, isOnline: op.isOnline !== false });
            }
          }
        }
        // Ensure valid seat indices within new maxSeats
        const usedSeats = new Set();
        for (const p of st.players) {
          if (p.seatIndex >= st.config.maxSeats || usedSeats.has(p.seatIndex)) {
            for (let i = 0; i < st.config.maxSeats; i++) {
              if (!usedSeats.has(i)) { p.seatIndex = i; break; }
            }
          }
          usedSeats.add(p.seatIndex);
        }

        st.handNumber = 0;
        st.blindLevel = 1;
        st.bigBlind = st.config.initialBigBlind;
        st.smallBlind = Math.max(1, Math.floor(st.bigBlind / 2));
        st.handsUntilDouble = st.config.doubleHands;
        st.nextBlindTime = Date.now() + st.config.doubleMinutes * 60000;
        st.dealerSeat = -1;
        st.winByFold = false;
        st.showWinnerCards = false;
        st.showCardsDeadline = 0;
        st.rebuyDeadline = 0;
        st.tournamentFinished = false;
        st.potResults = [];
        st.lastHandSummary = null;
        st.sessionStats = {};

        for (const p of st.players) {
          p.chips = st.config.startingChips;
          p.rebuysUsed = 0;
          p.rebuyDeclined = false;
          p.pendingKick = false;
          p.pendingStandUp = false;
          p.folded = false;
          p.allIn = false;
          p.bet = 0;
          p.totalBet = 0;
          p.holeCards = [];
          p.lastAction = "";
          p.actionType = "";
          p.consecutiveTimeouts = 0;
          p.stats = { wins: 0, handsPlayed: 0, folds: 0, allIns: 0, huWins: 0, huLosses: 0, bestHandCat: -1, bestHandName: "" };
        }
        this.broadcastEvent("fx_rematch", {});
        this.startNewHand();
      }
    } else if (msg.type === "leave") {
      const pl = this.state.players.find(p => p.id === senderId);
      if (pl) {
        pl.disconnected = true;
        pl.isOnline = false;
        pl.lastAction = "خارج شد";
        if (this.state.turnSeat === pl.seatIndex && this.state.phase !== "WAITING" && this.state.phase !== "SHOWDOWN") {
          const toCall = Math.max(0, this.state.currentBet - pl.bet);
          this.handlePlayerAction(pl.id, toCall === 0 ? "check_call" : "fold", 0, true);
        } else {
          this.broadcastState();
        }
      } else if (Array.isArray(this.state.spectators)) {
        this.state.spectators = this.state.spectators.filter(s => s.id !== senderId);
        this.broadcastState();
      }
    }

    await this.scheduleNextAlarm();
  }

  joinOrUpdatePlayer(profile, isCreator) {
    if (!profile || !profile.id) return "پروفایل نامعتبر است.";
    const st = this.state;
    if (!Array.isArray(st.spectators)) st.spectators = [];

    const existing = st.players.find(p => p.id === profile.id);
    if (existing) {
      existing.disconnected = false;
      existing.isOnline = true;
      existing.consecutiveTimeouts = 0;
      if (profile.name) existing.name = profile.name;
      if (profile.avatar) existing.avatar = profile.avatar;
      return null;
    }

    const existingSpec = st.spectators.find(s => s.id === profile.id);
    if (existingSpec) {
      existingSpec.isOnline = true;
      if (profile.name) existingSpec.name = profile.name;
      if (profile.avatar) existingSpec.avatar = profile.avatar;
      return null;
    }

    // If table is full, join seamlessly as a Spectator (9th+ player can watch & click any open seat!)
    if (st.players.length >= st.config.maxSeats) {
      st.spectators.push({
        id: profile.id,
        name: profile.name || "تماشاگر",
        avatar: profile.avatar || PRESET_AVATARS[0],
        isOnline: true
      });
      this.broadcastEvent("toast", { msg: `👀 ${profile.name || "بازیکن"} به عنوان تماشاگر وارد میز شد!`, type: "info" });
      return null;
    }

    let seatIdx = -1;
    for (let i = 0; i < st.config.maxSeats; i++) {
      if (!st.players.some(p => p.seatIndex === i)) { seatIdx = i; break; }
    }
    st.players.push({
      id: profile.id,
      name: profile.name || "بازیکن",
      avatar: profile.avatar || PRESET_AVATARS[seatIdx % PRESET_AVATARS.length],
      chips: st.config.startingChips,
      seatIndex: seatIdx,
      isBot: false,
      isOnline: true,
      disconnected: false,
      consecutiveTimeouts: 0,
      bet: 0, totalBet: 0,
      folded: st.phase !== "WAITING",
      allIn: false, hasActed: false,
      rebuysUsed: 0,
      rebuyDeclined: false,
      pendingKick: false,
      pendingStandUp: false,
      holeCards: [],
      lastAction: isCreator ? "میزبان" : (st.phase === "WAITING" ? "وارد شد" : "منتظر دست بعد"),
      actionType: ""
    });
    if (!isCreator) {
      this.broadcastEvent("toast", { msg: `${profile.name || "بازیکن"} پشت میز نشست!`, type: "success" });
    }
    return null;
  }

  async webSocketClose(ws) {
    try { ws.close(); } catch (e) {}
    if (this.state) this.broadcastState();
  }

  async webSocketError(ws) {
    try { ws.close(); } catch (e) {}
    if (this.state) this.broadcastState();
  }
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health") {
      return new Response(JSON.stringify({ ok: true, service: "room-sync", status: "ready" }), {
        headers: { "Content-Type": "application/json", ...CORS_HEADERS }
      });
    }
    const room = (url.searchParams.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!room || room.length < 4) {
      return new Response(JSON.stringify({ error: "missing room code" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...CORS_HEADERS }
      });
    }
    const id = env.ROOMS.idFromName(room);
    const stub = env.ROOMS.get(id);
    return stub.fetch(request);
  }
};