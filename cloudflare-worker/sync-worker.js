import { DurableObject } from "cloudflare:workers";

const ROOM_TTL_MS = 12 * 60 * 60 * 1000;
const PIN_FAIL_WINDOW_MS = 5 * 60 * 1000;
const PIN_MAX_FAILS = 10;
const MAX_CMDS = 40;
const MAX_VOTERS_PER_ROUND = 2000;
const PUBLIC_ROOM_CODE = "NOEL1";

const ALLOWED_CMDS = new Set([
  "playPause",
  "next",
  "prev",
  "mixNow",
  "seek",
  "seekDelta",
  "restartSong",
  "setMasterVolume",
  "toggleMasterMute",
  "setStemGain",
  "setSpeed",
  "setContinuous",
  "setMixes",
  "setInterludesEnabled",
  "setFxMode",
  "setAutoLevel",
  "setAudioQuality",
  "setAppMode",
  "togglePhonetics",
  "changeLrcOffset",
  "changeLyricSize",
  "toggleFullscreen",
  "openVote",
  "resolveVote",
  "triggerInterlude",
  "selectTrack",
  "selectBlock",
  "promoteNext",
  "setB4Mode",
  "setB4Length",
  "playInterlude",
  "skipInterlude",
]);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Host-Token",
  "Access-Control-Max-Age": "86400",
};

function jsonRes(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });
}

function safeEqual(a, b) {
  const sa = String(a ?? "");
  const sb = String(b ?? "");
  const len = Math.max(sa.length, sb.length);
  let diff = sa.length ^ sb.length;
  for (let i = 0; i < len; i++) {
    const ca = sa.length ? sa.charCodeAt(i % sa.length) : 0;
    const cb = sb.length ? sb.charCodeAt(i % sb.length) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0 && sa.length > 0;
}

function randomToken() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function hashPin(pin, salt) {
  const bytes = new TextEncoder().encode(`${salt}:${pin}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function normalizeRoom(code) {
  const clean = String(code || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 12);
  return clean.length >= 4 ? clean : "";
}

export class SyncRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS kv (
          k TEXT PRIMARY KEY,
          v TEXT NOT NULL
        )
      `);
    });
  }

  _getJson(key, fallback = null) {
    const rows = this.ctx.storage.sql
      .exec("SELECT v FROM kv WHERE k = ?", key)
      .toArray();
    if (!rows.length) return fallback;
    try {
      return JSON.parse(rows[0].v);
    } catch {
      return fallback;
    }
  }

  _putJson(key, val) {
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)",
      key,
      JSON.stringify(val)
    );
  }

  async verifyHostCreatePin(pin, expectedPin) {
    const now = Date.now();
    let rl = this._getJson("createRl", { fails: 0, resetAt: now + PIN_FAIL_WINDOW_MS });
    if (now > rl.resetAt) rl = { fails: 0, resetAt: now + PIN_FAIL_WINDOW_MS };
    if (rl.fails >= PIN_MAX_FAILS) {
      this._putJson("createRl", rl);
      return { ok: false, status: 429, error: "Demasiados intentos; espera 5 minutos" };
    }
    if (!safeEqual(pin, expectedPin)) {
      rl.fails += 1;
      this._putJson("createRl", rl);
      return { ok: false, status: 403, error: "Clave de control incorrecta" };
    }
    this._putJson("createRl", { fails: 0, resetAt: now + PIN_FAIL_WINDOW_MS });
    return { ok: true, status: 200 };
  }

  async _touchTtl() {
    await this.ctx.storage.setAlarm(Date.now() + ROOM_TTL_MS);
  }

  async _checkPinWithRateLimit(pin) {
    const meta = this._getJson("meta", null);
    if (!meta) return { status: 404, error: "Sala no encontrada" };

    const now = Date.now();
    let rl = this._getJson("rl", { fails: 0, resetAt: now + PIN_FAIL_WINDOW_MS });
    if (now > rl.resetAt) {
      rl = { fails: 0, resetAt: now + PIN_FAIL_WINDOW_MS };
    }
    if (rl.fails >= PIN_MAX_FAILS) {
      return { status: 429, error: "Demasiados intentos de PIN; espera 5 minutos" };
    }

    const candidate = await hashPin(String(pin ?? ""), meta.adminPinSalt || "");
    const expected = meta.adminPinHash || (meta.adminPin ? await hashPin(meta.adminPin, meta.adminPinSalt || "") : "");
    if (!expected || !safeEqual(candidate, expected)) {
      rl.fails += 1;
      this._putJson("rl", rl);
      return { status: 403, error: "PIN incorrecto" };
    }

    if (rl.fails > 0) {
      this._putJson("rl", { fails: 0, resetAt: now + PIN_FAIL_WINDOW_MS });
    }
    return { status: 200, meta };
  }

  async initRoom(roomCode, adminPin, hostToken, initialState = {}, replace = false) {
    const now = Date.now();
    const existing = this._getJson("meta", null);
    if (existing && existing.expiresAt > now && !replace) {
      return { ok: false, collision: true };
    }
    const adminPinSalt = randomToken();
    this._putJson("meta", {
      roomCode,
      adminPinSalt,
      adminPinHash: await hashPin(adminPin, adminPinSalt),
      hostToken,
      createdAt: now,
      expiresAt: now + ROOM_TTL_MS,
    });
    this._putJson("state", {
      ...initialState,
      updatedAtMs: initialState?.updatedAtMs || now,
      serverReceivedAtMs: now,
    });
    this._putJson("cmds", { lastSeq: 0, items: [] });
    this._putJson("voteLedger", {
      roundId: String(initialState?.voteRoundId || ""),
      voters: {},
      counts: {},
    });
    this._putJson("rl", { fails: 0, resetAt: now + PIN_FAIL_WINDOW_MS });
    await this._touchTtl();
    return {
      ok: true,
      roomCode,
      hostToken,
      serverNowMs: now,
    };
  }

  async updateState(hostToken, state) {
    const meta = this._getJson("meta", null);
    if (!meta) return { status: 404, body: { ok: false, error: "Sala no encontrada" } };
    if (!safeEqual(hostToken, meta.hostToken)) {
      return { status: 403, body: { ok: false, error: "Token de cabina inválido" } };
    }
    const now = Date.now();
    meta.expiresAt = now + ROOM_TTL_MS;
    this._putJson("meta", meta);
    const nextState = {
      ...(state && typeof state === "object" ? state : {}),
      updatedAtMs: state?.updatedAtMs || now,
      serverReceivedAtMs: now,
    };
    const previousState = this._getJson("state", {});
    if (nextState.voteRoundId && nextState.voteRoundId !== previousState.voteRoundId) {
      this._putJson("voteLedger", { roundId: nextState.voteRoundId, voters: {}, counts: {} });
    }
    this._putJson("state", nextState);
    await this._touchTtl();
    return { status: 200, body: { ok: true, serverNowMs: now } };
  }

  async getState() {
    const meta = this._getJson("meta", null);
    if (!meta) return { status: 404, body: { ok: false, error: "Sala no encontrada" } };
    const now = Date.now();
    if (meta.expiresAt && now > meta.expiresAt) {
      return { status: 404, body: { ok: false, error: "Sala expirada" } };
    }
    const state = this._getJson("state", {});
    const cmds = this._getJson("cmds", { lastSeq: 0, items: [] });
    const voteLedger = this._getJson("voteLedger", { roundId: "", counts: {} });
    const voteCounts = voteLedger.roundId === state.voteRoundId ? voteLedger.counts || {} : {};
    return {
      status: 200,
      body: {
        ok: true,
        roomCode: meta.roomCode,
        state,
        voteRoundId: state.voteRoundId || "",
        voteCounts,
        lastSeq: cmds.lastSeq || 0,
        serverNowMs: now,
      },
    };
  }

  async verifyPin(pin) {
    const check = await this._checkPinWithRateLimit(pin);
    if (check.status !== 200) {
      return { status: check.status, body: { ok: false, error: check.error } };
    }
    return {
      status: 200,
      body: { ok: true, roomCode: check.meta.roomCode, serverNowMs: Date.now() },
    };
  }

  async pushCmd(pin, cmd, payload) {
    const check = await this._checkPinWithRateLimit(pin);
    if (check.status !== 200) {
      return { status: check.status, body: { ok: false, error: check.error } };
    }
    if (!ALLOWED_CMDS.has(cmd)) {
      return { status: 400, body: { ok: false, error: "Comando no permitido" } };
    }
    const now = Date.now();
    const cmds = this._getJson("cmds", { lastSeq: 0, items: [] });
    const nextSeq = (cmds.lastSeq || 0) + 1;
    const item = {
      seq: nextSeq,
      cmd,
      payload: payload && typeof payload === "object" ? payload : {},
      ts: now,
    };
    const items = [...(cmds.items || []), item].slice(-MAX_CMDS);
    this._putJson("cmds", { lastSeq: nextSeq, items });
    await this._touchTtl();
    return { status: 200, body: { ok: true, seq: nextSeq, serverNowMs: now } };
  }

  async castPublicVote(roundId, voterId, trackId) {
    const state = this._getJson("state", {});
    if (!state.voteOpen || !roundId || roundId !== state.voteRoundId) {
      return { status: 409, body: { ok: false, error: "La votación ya terminó" } };
    }
    const candidates = Array.isArray(state.voteCandidates) ? state.voteCandidates : [];
    if (!candidates.some((candidate) => candidate?.trackId === trackId)) {
      return { status: 400, body: { ok: false, error: "Esa canción no está entre las opciones" } };
    }
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(String(voterId || ""))) {
      return { status: 400, body: { ok: false, error: "Identificador de votante inválido" } };
    }

    let ledger = this._getJson("voteLedger", { roundId, voters: {}, counts: {} });
    if (ledger.roundId !== roundId) ledger = { roundId, voters: {}, counts: {} };
    const previous = ledger.voters?.[voterId];
    if (previous) {
      if (previous !== trackId) {
        return { status: 409, body: { ok: false, error: "Ya registraste un voto en esta ronda", votedTrackId: previous } };
      }
      return { status: 200, body: { ok: true, alreadyVoted: true, votedTrackId: previous, voteCounts: ledger.counts || {} } };
    }
    if (Object.keys(ledger.voters || {}).length >= MAX_VOTERS_PER_ROUND) {
      return { status: 429, body: { ok: false, error: "La votación alcanzó su límite de participantes" } };
    }
    ledger.voters = ledger.voters || {};
    ledger.counts = ledger.counts || {};
    ledger.voters[voterId] = trackId;
    ledger.counts[trackId] = (Number(ledger.counts[trackId]) || 0) + 1;
    this._putJson("voteLedger", ledger);
    return { status: 200, body: { ok: true, votedTrackId: trackId, voteCounts: ledger.counts } };
  }

  async pullCmds(hostToken, sinceSeq = 0) {
    const meta = this._getJson("meta", null);
    if (!meta) return { status: 404, body: { ok: false, error: "Sala no encontrada" } };
    if (!safeEqual(hostToken, meta.hostToken)) {
      return { status: 403, body: { ok: false, error: "Token de cabina inválido" } };
    }
    const cmds = this._getJson("cmds", { lastSeq: 0, items: [] });
    const since = Number(sinceSeq) || 0;
    const list = (cmds.items || []).filter((c) => c.seq > since);
    const state = this._getJson("state", {});
    const voteLedger = this._getJson("voteLedger", { roundId: "", counts: {} });
    return {
      status: 200,
      body: {
        ok: true,
        commands: list,
        lastSeq: cmds.lastSeq || 0,
        voteRoundId: state.voteRoundId || "",
        voteCounts: voteLedger.roundId === state.voteRoundId ? voteLedger.counts || {} : {},
        serverNowMs: Date.now(),
      },
    };
  }

  async closeRoom(hostToken) {
    const meta = this._getJson("meta", null);
    if (!meta) return { status: 200, body: { ok: true } };
    if (!safeEqual(hostToken, meta.hostToken)) {
      return { status: 403, body: { ok: false, error: "Token de cabina inválido" } };
    }
    this.ctx.storage.sql.exec("DELETE FROM kv");
    await this.ctx.storage.deleteAlarm();
    return { status: 200, body: { ok: true } };
  }

  async alarm() {
    this.ctx.storage.sql.exec("DELETE FROM kv");
  }
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "GET" && (path === "/" || path === "/api/sync/health")) {
      return jsonRes({
        ok: true,
        service: "noel-enp1-sync",
        controlConfigured: Boolean(env.SYNC_ADMIN_CODE),
        serverNowMs: Date.now(),
      });
    }

    if (request.method === "POST" && path === "/api/sync/room") {
      let data = {};
      try {
        data = await request.json();
      } catch {}
      const pin = String(data?.pin || "");
      if (!env.SYNC_ADMIN_CODE) {
        return jsonRes({ ok: false, error: "Falta configurar la clave privada del Worker" }, 503);
      }
      const roomCode = normalizeRoom(data?.roomCode);
      if (roomCode !== PUBLIC_ROOM_CODE) {
        return jsonRes({ ok: false, error: "La sala en línea debe usar el código público del evento" }, 400);
      }
      const stub = env.SYNC_ROOM.get(env.SYNC_ROOM.idFromName(roomCode));
      const auth = await stub.verifyHostCreatePin(pin, env.SYNC_ADMIN_CODE);
      if (!auth.ok) return jsonRes({ ok: false, error: auth.error }, auth.status);
      const hostToken = randomToken();
      const res = await stub.initRoom(roomCode, pin, hostToken, data?.state || {}, true);
      if (res?.ok) return jsonRes(res, 200);
      return jsonRes({ ok: false, error: "No se pudo iniciar la sala" }, 500);
    }

    if (request.method === "POST" && path === "/api/sync/state") {
      let data = {};
      try {
        data = await request.json();
      } catch {
        return jsonRes({ ok: false, error: "JSON inválido" }, 400);
      }
      const room = normalizeRoom(data.room || url.searchParams.get("room"));
      const hostToken = request.headers.get("X-Host-Token") || data.hostToken || "";
      if (!room || !hostToken) {
        return jsonRes({ ok: false, error: "Faltan room o hostToken" }, 400);
      }
      const stub = env.SYNC_ROOM.get(env.SYNC_ROOM.idFromName(room));
      const res = await stub.updateState(hostToken, data.state || {});
      return jsonRes(res.body, res.status);
    }

    if (request.method === "GET" && path === "/api/sync/state") {
      const room = normalizeRoom(url.searchParams.get("room"));
      if (!room) {
        return jsonRes({ ok: false, error: "Código de sala inválido" }, 400);
      }
      const stub = env.SYNC_ROOM.get(env.SYNC_ROOM.idFromName(room));
      const res = await stub.getState();
      return jsonRes(res.body, res.status);
    }

    if (request.method === "POST" && path === "/api/sync/vote") {
      let data = {};
      try {
        data = await request.json();
      } catch {
        return jsonRes({ ok: false, error: "JSON inválido" }, 400);
      }
      const room = normalizeRoom(data.room);
      const roundId = String(data.roundId || "").slice(0, 64);
      const voterId = String(data.voterId || "").slice(0, 80);
      const trackId = String(data.trackId || "").slice(0, 80);
      if (!room || !roundId || !voterId || !trackId) {
        return jsonRes({ ok: false, error: "Faltan los datos del voto" }, 400);
      }
      const stub = env.SYNC_ROOM.get(env.SYNC_ROOM.idFromName(room));
      const res = await stub.castPublicVote(roundId, voterId, trackId);
      return jsonRes(res.body, res.status);
    }

    if (request.method === "POST" && path === "/api/sync/verify-pin") {
      let data = {};
      try {
        data = await request.json();
      } catch {
        return jsonRes({ ok: false, error: "JSON inválido" }, 400);
      }
      const room = normalizeRoom(data.room);
      if (!room || !data.pin) {
        return jsonRes({ ok: false, error: "Ingresa sala y PIN" }, 400);
      }
      const stub = env.SYNC_ROOM.get(env.SYNC_ROOM.idFromName(room));
      const res = await stub.verifyPin(String(data.pin));
      return jsonRes(res.body, res.status);
    }

    if (request.method === "POST" && path === "/api/sync/cmd") {
      let data = {};
      try {
        data = await request.json();
      } catch {
        return jsonRes({ ok: false, error: "JSON inválido" }, 400);
      }
      const room = normalizeRoom(data.room);
      if (!room || !data.pin || !data.cmd) {
        return jsonRes({ ok: false, error: "Faltan parámetros del comando" }, 400);
      }
      const stub = env.SYNC_ROOM.get(env.SYNC_ROOM.idFromName(room));
      const res = await stub.pushCmd(String(data.pin), String(data.cmd), data.payload || {});
      return jsonRes(res.body, res.status);
    }

    if (request.method === "GET" && path === "/api/sync/cmds") {
      const room = normalizeRoom(url.searchParams.get("room"));
      const hostToken = request.headers.get("X-Host-Token") || url.searchParams.get("hostToken") || "";
      const since = Number(url.searchParams.get("since") || "0");
      if (!room || !hostToken) {
        return jsonRes({ ok: false, error: "Faltan room o hostToken" }, 400);
      }
      const stub = env.SYNC_ROOM.get(env.SYNC_ROOM.idFromName(room));
      const res = await stub.pullCmds(hostToken, since);
      return jsonRes(res.body, res.status);
    }

    if (
      (request.method === "DELETE" && path === "/api/sync/room") ||
      (request.method === "POST" && path === "/api/sync/close")
    ) {
      let data = {};
      if (request.method === "POST") {
        try { data = await request.json(); } catch {}
      }
      const room = normalizeRoom(data.room || url.searchParams.get("room"));
      const hostToken =
        request.headers.get("X-Host-Token") ||
        data.hostToken ||
        url.searchParams.get("hostToken") ||
        "";
      if (!room || !hostToken) {
        return jsonRes({ ok: false, error: "Faltan room o hostToken" }, 400);
      }
      const stub = env.SYNC_ROOM.get(env.SYNC_ROOM.idFromName(room));
      const res = await stub.closeRoom(hostToken);
      return jsonRes(res.body, res.status);
    }

    return jsonRes({ ok: false, error: "Ruta no encontrada" }, 404);
  },
};
