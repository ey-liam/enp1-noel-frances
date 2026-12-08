import { SPEED_STEPS } from "./engine.js?v=45";
import { lookupPhonetic } from "./lyrics.js?v=45";
import { drawQrToCanvas } from "./qr.js?v=45";
import { escapeHtml, fmtTime } from "./ui-practice.js?v=45";

export const CLOUD_SYNC_BASE = "https://noel-enp1-sync.liamchuchundra1.workers.dev";
const CANONICAL_PUBLIC_WEB = "https://ey-liam.github.io/enp1-noel-frances/";
const STORAGE_HOST_KEY = "enp1_sync_host_v1";
const STORAGE_VOTER_KEY = "enp1_b4_voter_v1";
const PUBLIC_ROOM_CODE = "NOEL1";
const LOCAL_ROOM_CODE = "NOELP1";

const STEM_LABELS = {
  lead: "Voz principal",
  back: "Voces de fondo",
  inst: "Instrumental",
  mix: "Pista completa",
};

function cleanRoomCode(raw) {
  return String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 12);
}

function cleanPin(raw) {
  return String(raw || "").trim().slice(0, 64);
}

export class SyncController {
  constructor(app) {
    this.app = app;
    this.role = "none"; // "none" | "host" | "audience" | "admin"
    this.transport = "cloud"; // "cloud" | "lan"
    this.baseUrl = CLOUD_SYNC_BASE;
    this.roomCode = "";
    this.adminPin = "";
    this.hostToken = "";
    this.lanInfo = null;

    this.remoteState = null;
    this.remoteVoteCounts = {};
    this._voterId = "";
    this._pendingVoteRound = "";
    this.lastSeq = 0;
    this.localRefMs = 0;
    this.refPosSec = 0;
    this.refRate = 1;
    this.refPlaying = false;
    this._lastAutoTrackId = null;

    this.modalTab = "audience"; // "host" | "audience" | "admin"
    this.remoteTab = "mix"; // "mix" | "lyrics" | "queue"
    this.remoteQueueSearch = "";
    this.selectedHostTransport = "cloud";
    this._hostPushTimer = null;
    this._hostCmdTimer = null;
    this._hostPushPending = false;
    this._lastPushMs = 0;
    this._pollTimer = null;
    this._cmdInFlight = false;
    this._pushInFlight = false;
    this._stemTimers = new Map();
    this._seekTimer = null;
    this._lastAdminSig = "";
    this._adminUiTimer = null;

    this.el = {
      btnTopSync: document.getElementById("btn-open-sync"),
      syncDot: document.getElementById("sync-top-dot"),
      liveBar: document.getElementById("sync-live-bar"),
      liveBarText: document.getElementById("sync-live-bar-text"),
      liveBarRoom: document.getElementById("sync-live-bar-room"),
      btnOpenRemotePanel: document.getElementById("btn-sync-open-remote"),
      btnConfigureSync: document.getElementById("btn-sync-configure"),
      btnLeaveSync: document.getElementById("btn-sync-leave"),

      modal: document.getElementById("sync-modal"),
      btnCloseModal: document.getElementById("btn-close-sync"),
      tabBtns: Array.from(document.querySelectorAll("[data-synctab]")),
      panels: Array.from(document.querySelectorAll("[data-syncpanel]")),

      // Host panel
      hostTransportBtns: Array.from(document.querySelectorAll("[data-synctransport]")),
      hostLanRow: document.getElementById("sync-lan-option"),
      hostLanHint: document.getElementById("sync-lan-hint"),
      btnStartHost: document.getElementById("btn-sync-start-host"),
      hostControlInput: document.getElementById("sync-host-control-input"),
      hostStatus: document.getElementById("sync-host-status"),
      hostIdleBox: document.getElementById("sync-host-idle"),
      hostActiveBox: document.getElementById("sync-host-active"),
      hostRoomDisplay: document.getElementById("sync-host-room-code"),
      hostTransportBadge: document.getElementById("sync-host-transport-badge"),
      qrAudienceCanvas: document.getElementById("sync-qr-audience"),
      qrAdminCanvas: document.getElementById("sync-qr-admin"),
      btnCopyAudienceLink: document.getElementById("btn-sync-copy-aud"),
      btnStopHost: document.getElementById("btn-sync-stop-host"),

      // Audience panel
      audForm: document.getElementById("sync-aud-form"),
      audRoomInput: document.getElementById("sync-aud-room-input"),
      audStatus: document.getElementById("sync-aud-status"),

      // Admin panel (login)
      admForm: document.getElementById("sync-adm-form"),
      admRoomInput: document.getElementById("sync-adm-room-input"),
      admPinInput: document.getElementById("sync-adm-pin-input"),
      admStatus: document.getElementById("sync-adm-status"),

      // Exclusive Admin Remote Drawer/Modal
      remoteModal: document.getElementById("remote-admin-panel"),
      btnCloseRemote: document.getElementById("btn-close-remote-panel"),
      remoteRoomPill: document.getElementById("remote-room-pill"),
      remoteModeRow: document.getElementById("remote-mode-row"),
      remoteModeBtns: Array.from(document.querySelectorAll("[data-rmode]")),
      remoteCover: document.getElementById("remote-cover"),
      remoteBlock: document.getElementById("remote-block"),
      remoteTitle: document.getElementById("remote-title"),
      remoteArtist: document.getElementById("remote-artist"),
      remoteStateBadge: document.getElementById("remote-state-badge"),
      remoteTimeCur: document.getElementById("remote-time-cur"),
      remoteTimeDur: document.getElementById("remote-time-dur"),
      remoteSeek: document.getElementById("remote-seek"),
      btnRemotePrev: document.getElementById("btn-remote-prev"),
      btnRemoteBack10: document.getElementById("btn-remote-back10"),
      btnRemoteRestart: document.getElementById("btn-remote-restart"),
      btnRemotePlay: document.getElementById("btn-remote-play"),
      remoteIconPlay: document.getElementById("remote-icon-play"),
      remoteIconPause: document.getElementById("remote-icon-pause"),
      btnRemoteFwd10: document.getElementById("btn-remote-fwd10"),
      btnRemoteMix: document.getElementById("btn-remote-mix"),
      btnRemoteNext: document.getElementById("btn-remote-next"),
      btnRemoteFollowLyrics: document.getElementById("btn-remote-lyrics"),
      btnRemoteFsPc: document.getElementById("btn-remote-fs-pc"),
      remoteLyricBanner: document.getElementById("remote-lyric-banner"),
      remoteLyricCurMini: document.getElementById("remote-lyric-cur-mini"),
      remoteLyricNextMini: document.getElementById("remote-lyric-next-mini"),
      remoteTabBtns: Array.from(document.querySelectorAll("[data-rtab]")),
      remotePanels: Array.from(document.querySelectorAll("[data-rpanel]")),
      remoteMasterMute: document.getElementById("btn-remote-mute"),
      remoteMasterVol: document.getElementById("remote-master-vol"),
      remoteMasterPct: document.getElementById("remote-master-pct"),
      remoteStemsWrap: document.getElementById("remote-stems-wrap"),
      btnRemoteSpeedDown: document.getElementById("btn-remote-speed-down"),
      btnRemoteSpeedReset: document.getElementById("btn-remote-speed-reset"),
      btnRemoteSpeedUp: document.getElementById("btn-remote-speed-up"),
      remoteQualityRow: document.getElementById("remote-quality-row"),
      remoteQualityBtns: Array.from(document.querySelectorAll("[data-rq]")),
      btnRemoteCont: document.getElementById("btn-remote-cont"),
      btnRemoteMixes: document.getElementById("btn-remote-mixes"),
      btnRemoteInterludes: document.getElementById("btn-remote-interludes"),
      btnRemoteLevel: document.getElementById("btn-remote-level"),
      remoteFxRow: document.getElementById("remote-fx-row"),
      remoteFxBtns: Array.from(document.querySelectorAll("[data-rfx]")),
      remoteB4Box: document.getElementById("remote-b4-box"),
      remoteVoteBadge: document.getElementById("remote-vote-badge"),
      remoteB4ModeBtns: Array.from(document.querySelectorAll("[data-rb4mode]")),
      remoteB4LenBtns: Array.from(document.querySelectorAll("[data-rb4len]")),
      btnRemoteOpenVote: document.getElementById("btn-remote-open-vote"),
      btnRemoteResolveVote: document.getElementById("btn-remote-resolve-vote"),
      btnRemotePhonetics: document.getElementById("btn-remote-phonetics"),
      btnRemoteFsToggle: document.getElementById("btn-remote-fs-toggle"),
      btnRemoteFontDown: document.getElementById("btn-remote-font-down"),
      remoteFontVal: document.getElementById("remote-font-val"),
      btnRemoteFontUp: document.getElementById("btn-remote-font-up"),
      btnRemoteOpenLocalLyrics: document.getElementById("btn-remote-open-local-lyrics"),
      btnRemoteLrcMinus: document.getElementById("btn-remote-lrc-minus"),
      remoteLrcVal: document.getElementById("remote-lrc-val"),
      btnRemoteLrcPlus: document.getElementById("btn-remote-lrc-plus"),
      remoteLyricStage: document.getElementById("remote-lyric-stage"),
      remoteLyricPrev: document.getElementById("remote-lyric-prev"),
      remoteLyricCur: document.getElementById("remote-lyric-cur"),
      remoteLyricPhon: document.getElementById("remote-lyric-phon"),
      remoteLyricNext: document.getElementById("remote-lyric-next"),
      remoteLyricEmpty: document.getElementById("remote-lyric-empty"),
      remoteInterludeBox: document.getElementById("remote-interlude-box"),
      remoteInterludeTitle: document.getElementById("remote-interlude-title"),
      btnRemotePlayInt: document.getElementById("btn-remote-play-int"),
      btnRemoteSkipInt: document.getElementById("btn-remote-skip-int"),
      remoteBlocksRow: document.getElementById("remote-blocks-row"),
      remoteInterludesWrap: document.getElementById("remote-interludes-wrap"),
      remoteInterludesRow: document.getElementById("remote-interludes-row"),
      remoteQueueSearch: document.getElementById("remote-queue-search"),
      remoteQueueList: document.getElementById("remote-queue-list"),
    };

    this.wire();
  }

  wire() {
    this.el.btnTopSync?.addEventListener("click", () => this.openModal());
    this.el.btnCloseModal?.addEventListener("click", () => this.closeModal());
    this.el.modal?.addEventListener("click", (e) => {
      if (e.target === this.el.modal) this.closeModal();
    });

    this.el.tabBtns.forEach((btn) => {
      btn.addEventListener("click", () => this.setModalTab(btn.dataset.synctab));
    });

    this.el.hostTransportBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.disabled) return;
        this.selectedHostTransport = btn.dataset.synctransport === "lan" ? "lan" : "cloud";
        this.syncHostTransportButtons();
      });
    });

    this.el.hostControlInput?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.el.btnStartHost?.click();
      }
    });
    this.el.btnStartHost?.addEventListener("click", () => {
      const pin = cleanPin(this.el.hostControlInput?.value);
      if (pin.length < 8) {
        this.setStatus(this.el.hostStatus, "Escribe tu clave privada para iniciar la sala.", true);
        return;
      }
      this.startHostSession({ transport: this.selectedHostTransport, pin }).then((res) => {
        if (res.ok && this.el.hostControlInput) this.el.hostControlInput.value = "";
      });
    });
    this.el.btnStopHost?.addEventListener("click", () => this.stopSession());
    this.el.btnCopyAudienceLink?.addEventListener("click", () => this.copyAudienceLink());

    this.el.audForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const code = cleanRoomCode(this.el.audRoomInput?.value);
      if (code.length < 4) {
        this.setStatus(this.el.audStatus, "Escribe el código de la sala.", true);
        return;
      }
      const res = await this.joinAudience(code, { baseUrl: this.resolveClientBaseUrl(code) });
      if (res.ok) {
        this.closeModal();
      } else {
        this.setStatus(this.el.audStatus, res.error || "No se encontró esa sala.", true);
      }
    });

    this.el.admForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const code = cleanRoomCode(this.el.admRoomInput?.value);
      const pin = cleanPin(this.el.admPinInput?.value);
      if (code.length < 4 || pin.length < 8) {
        this.setStatus(this.el.admStatus, "Ingresa el código de sala y tu clave privada.", true);
        return;
      }
      const res = await this.joinAdmin(code, pin, { baseUrl: this.resolveClientBaseUrl(code) });
      if (this.el.admPinInput) this.el.admPinInput.value = "";
      if (res.ok) {
        this.closeModal();
      } else {
        this.setStatus(this.el.admStatus, res.error || "Código o PIN inválido.", true);
      }
    });

    this.el.btnOpenRemotePanel?.addEventListener("click", () => this.openRemotePanel());
    this.el.btnConfigureSync?.addEventListener("click", () => {
      const tab = this.role === "host" ? "host" : this.role === "admin" ? "admin" : "audience";
      this.openModal(tab);
    });
    this.el.btnLeaveSync?.addEventListener("click", () => this.stopSession());

    // Remote Admin Controls
    this.el.btnCloseRemote?.addEventListener("click", () => this.closeRemotePanel());
    this.el.remoteModal?.addEventListener("click", (e) => {
      if (e.target === this.el.remoteModal) this.closeRemotePanel();
    });
    this.el.btnRemotePrev?.addEventListener("click", () => this.sendCommand("prev"));
    this.el.btnRemoteBack10?.addEventListener("click", () => this.sendCommand("seekDelta", { delta: -10 }));
    this.el.btnRemoteRestart?.addEventListener("click", () => this.sendCommand("restartSong"));
    this.el.btnRemotePlay?.addEventListener("click", () => this.sendCommand("playPause"));
    this.el.btnRemoteFwd10?.addEventListener("click", () => this.sendCommand("seekDelta", { delta: 10 }));
    this.el.btnRemoteMix?.addEventListener("click", () => this.sendCommand("mixNow"));
    this.el.btnRemoteNext?.addEventListener("click", () => this.sendCommand("next"));
    this.el.btnRemotePlayInt?.addEventListener("click", () => this.sendCommand("playInterlude"));
    this.el.btnRemoteSkipInt?.addEventListener("click", () => this.sendCommand("skipInterlude"));
    const openLocalSyncedLyrics = () => {
      this.closeRemotePanel();
      const tid = this.remoteState?.trackId;
      const track = tid ? this.app.dj?.trackById?.get(tid) : this.app.songbookUI?.selectedTrack;
      if (track) {
        this.app.setAppMode("songbook");
        this.app.songbookUI.openTrack(track, { fromUserClick: true });
        this.app.fullscreenUI?.open(track);
      } else {
        this.app.setAppMode("songbook");
      }
    };
    this.el.btnRemoteFollowLyrics?.addEventListener("click", openLocalSyncedLyrics);
    this.el.btnRemoteOpenLocalLyrics?.addEventListener("click", openLocalSyncedLyrics);
    this.el.btnRemoteFsPc?.addEventListener("click", () => this.sendCommand("toggleFullscreen"));
    this.el.btnRemoteFsToggle?.addEventListener("click", () => this.sendCommand("toggleFullscreen"));

    this.el.remoteTabBtns.forEach((btn) => {
      btn.addEventListener("click", () => this.setRemoteTab(btn.dataset.rtab));
    });
    this.el.remoteModeBtns.forEach((btn) => {
      btn.addEventListener("click", () => this.sendCommand("setAppMode", { mode: btn.dataset.rmode }));
    });
    this.el.btnRemoteSpeedDown?.addEventListener("click", () => this.sendCommand("setSpeed", { delta: -1 }));
    this.el.btnRemoteSpeedReset?.addEventListener("click", () => this.sendCommand("setSpeed", { rate: 1.0 }));
    this.el.btnRemoteSpeedUp?.addEventListener("click", () => this.sendCommand("setSpeed", { delta: 1 }));
    this.el.remoteQualityBtns.forEach((btn) => {
      btn.addEventListener("click", () => this.sendCommand("setAudioQuality", { quality: btn.dataset.rq }));
    });
    this.el.btnRemoteCont?.addEventListener("click", () => {
      this.sendCommand("setContinuous", { val: !this.remoteState?.continuous });
    });
    this.el.btnRemoteMixes?.addEventListener("click", () => {
      this.sendCommand("setMixes", { val: !this.remoteState?.mixes });
    });
    this.el.btnRemoteInterludes?.addEventListener("click", () => {
      this.sendCommand("setInterludesEnabled", { val: !this.remoteState?.interludesEnabled });
    });
    this.el.btnRemoteLevel?.addEventListener("click", () => {
      this.sendCommand("setAutoLevel", { val: !this.remoteState?.autoLevel });
    });
    this.el.remoteFxBtns.forEach((btn) => {
      btn.addEventListener("click", () => this.sendCommand("setFxMode", { mode: btn.dataset.rfx }));
    });
    this.el.remoteB4ModeBtns.forEach((btn) => {
      btn.addEventListener("click", () => this.sendCommand("setB4Mode", { mode: btn.dataset.rb4mode }));
    });
    this.el.remoteB4LenBtns.forEach((btn) => {
      btn.addEventListener("click", () => this.sendCommand("setB4Length", { length: btn.dataset.rb4len }));
    });
    this.el.btnRemoteOpenVote?.addEventListener("click", () => this.sendCommand("openVote"));
    this.el.btnRemoteResolveVote?.addEventListener("click", () => this.sendCommand("resolveVote"));
    this.el.btnRemotePhonetics?.addEventListener("click", () => this.sendCommand("togglePhonetics"));
    this.el.btnRemoteFontDown?.addEventListener("click", () => this.sendCommand("changeLyricSize", { delta: -1 }));
    this.el.btnRemoteFontUp?.addEventListener("click", () => this.sendCommand("changeLyricSize", { delta: 1 }));
    this.el.btnRemoteLrcMinus?.addEventListener("click", () => this.sendCommand("changeLrcOffset", { delta: -0.5 }));
    this.el.btnRemoteLrcPlus?.addEventListener("click", () => this.sendCommand("changeLrcOffset", { delta: 0.5 }));
    this.el.remoteQueueSearch?.addEventListener("input", (e) => {
      this.remoteQueueSearch = e.target.value.trim().toLowerCase();
      this.renderRemotePanel(true);
    });

    this.el.remoteMasterMute?.addEventListener("click", () => this.sendCommand("toggleMasterMute"));
    this.el.remoteMasterVol?.addEventListener("input", () => {
      const pct = parseInt(this.el.remoteMasterVol.value, 10);
      if (this.el.remoteMasterPct) this.el.remoteMasterPct.textContent = `${pct}%`;
      this.el.remoteMasterVol.style.setProperty("--vol-pct", `${pct}%`);
      this.sendDebounced("masterVol", "setMasterVolume", { pct }, 90);
    });
    this.el.remoteMasterVol?.addEventListener("change", () => {
      const pct = parseInt(this.el.remoteMasterVol.value, 10);
      this.sendDebounced("masterVol", "setMasterVolume", { pct }, 0);
    });
    this.el.remoteSeek?.addEventListener("input", () => {
      const dur = Math.max(1, Number(this.remoteState?.duration) || 1);
      const frac = parseFloat(this.el.remoteSeek.value) / 1000;
      const sec = Math.max(0, Math.min(dur, frac * dur));
      if (this.el.remoteTimeCur) this.el.remoteTimeCur.textContent = fmtTime(sec);
      clearTimeout(this._seekTimer);
      this._seekTimer = setTimeout(() => {
        this.sendCommand("seek", { sec: Number(sec.toFixed(2)) });
      }, 110);
    });
  }

  async init() {
    await this.probeLanInfo();

    const params = new URLSearchParams(window.location.search);
    const syncParam = cleanRoomCode(params.get("sync"));
    const isLan = params.get("lan") === "1";
    const roleParam = params.get("role");

    if (this.el.audRoomInput && !syncParam) {
      this.el.audRoomInput.value = this.lanInfo ? LOCAL_ROOM_CODE : PUBLIC_ROOM_CODE;
    }

    if (syncParam) {
      const clientBase = isLan ? window.location.origin : CLOUD_SYNC_BASE;
      this.transport = isLan ? "lan" : "cloud";
      this.baseUrl = clientBase;
      if (this.el.audRoomInput) this.el.audRoomInput.value = syncParam;
      if (this.el.admRoomInput) this.el.admRoomInput.value = syncParam;

      if (roleParam === "admin") {
        this.openModal("admin");
      } else {
        await this.joinAudience(syncParam, { baseUrl: clientBase, silent: true });
      }
      return;
    }

    // Restore host session on reload if still alive
    try {
      const savedRaw = sessionStorage.getItem(STORAGE_HOST_KEY);
      if (savedRaw) {
        const saved = JSON.parse(savedRaw);
        const expectedRoom = saved?.transport === "lan" ? LOCAL_ROOM_CODE : PUBLIC_ROOM_CODE;
        if (Object.prototype.hasOwnProperty.call(saved, "adminPin")) {
          delete saved.adminPin;
          sessionStorage.setItem(STORAGE_HOST_KEY, JSON.stringify(saved));
        }
        if (saved?.roomCode && saved.roomCode !== expectedRoom) {
          sessionStorage.removeItem(STORAGE_HOST_KEY);
        }
        if (saved?.roomCode === expectedRoom && saved?.hostToken && saved?.baseUrl) {
          const check = await this.fetchJson(
            `${saved.baseUrl}/api/sync/cmds?room=${encodeURIComponent(saved.roomCode)}&since=0&hostToken=${encodeURIComponent(saved.hostToken)}`,
            { method: "GET" }
          );
          if (check.ok) {
            this.role = "host";
            this.roomCode = saved.roomCode;
            this.adminPin = "";
            this.hostToken = saved.hostToken;
            this.baseUrl = saved.baseUrl;
            this.transport = saved.transport || "cloud";
            this.lastSeq = Number(check.data?.lastSeq) || 0;
            this.startHostLoops();
            this.updateAllUI();
          } else {
            sessionStorage.removeItem(STORAGE_HOST_KEY);
          }
        }
      }
    } catch {}

    // Cada apertura del sitio lleva directo al flujo de conexión con la cabina.
    const autoConnect =
      params.get("connect") !== "0" && this.role !== "host" && params.get("sync") === null;
    this.autoConnectShown = autoConnect;
    if (autoConnect) {
      this.openModal(this.role === "admin" ? "admin" : "audience");
    }
  }

  async probeLanInfo() {
    if (!window.location.origin.startsWith("http")) return null;
    try {
      const ac = new AbortController();
      const tid = setTimeout(() => ac.abort(), 1100);
      const resp = await fetch("./api/sync/info", { signal: ac.signal, cache: "no-store" });
      clearTimeout(tid);
      if (!resp.ok) return null;
      const data = await resp.json();
      if (data?.ok) {
        this.lanInfo = data;
        if (this.el.hostLanRow) this.el.hostLanRow.classList.remove("hidden");
        const lanBtn = this.el.hostTransportBtns.find((b) => b.dataset.synctransport === "lan");
        if (lanBtn) lanBtn.disabled = data.syncAvailable === false;
        if (this.el.hostLanHint && data.lanIp && data.lanIp !== "127.0.0.1") {
          this.el.hostLanHint.textContent = data.syncAvailable === false
            ? "La cabina abrió sin clave privada; vuelve a iniciarla para activar la sincronización local."
            : `Red local detectada: ${data.lanIp}:${data.port}`;
        }
        return data;
      }
    } catch {}
    const lanBtn = this.el.hostTransportBtns.find((b) => b.dataset.synctransport === "lan");
    if (lanBtn) lanBtn.disabled = true;
    return null;
  }

  resolveClientBaseUrl(roomCode = "") {
    const params = new URLSearchParams(window.location.search);
    const code = cleanRoomCode(roomCode);
    if (code === LOCAL_ROOM_CODE && this.lanInfo) return window.location.origin;
    if (code === PUBLIC_ROOM_CODE) return CLOUD_SYNC_BASE;
    if (params.get("lan") === "1" || (this.lanInfo && !navigator.onLine)) {
      return window.location.origin;
    }
    if (this.transport === "lan" && this.lanInfo) {
      return window.location.origin;
    }
    return CLOUD_SYNC_BASE;
  }

  setStatus(el, msg, isErr = false) {
    if (!el) return;
    el.textContent = msg || "";
    el.classList.toggle("hidden", !msg);
    el.classList.toggle("is-error", Boolean(msg && isErr));
  }

  async fetchJson(url, opts = {}) {
    try {
      const headers = { ...(opts.headers || {}) };
      if (opts.body && typeof opts.body !== "string") {
        opts = {
          ...opts,
          headers: { "Content-Type": "application/json", ...headers },
          body: JSON.stringify(opts.body),
        };
      }
      const resp = await fetch(url, { cache: "no-store", ...opts });
      let data = null;
      try {
        data = await resp.json();
      } catch {}
      return { ok: resp.ok && data?.ok !== false, status: resp.status, data };
    } catch (err) {
      return { ok: false, status: 0, data: { error: err?.message || "Sin conexión" } };
    }
  }

  setRemoteTab(tab) {
    this.remoteTab = ["mix", "lyrics", "queue"].includes(tab) ? tab : "mix";
    this.el.remoteTabBtns.forEach((b) => {
      const act = b.dataset.rtab === this.remoteTab;
      b.classList.toggle("active", act);
      b.setAttribute("aria-pressed", act ? "true" : "false");
    });
    this.el.remotePanels.forEach((p) => {
      p.classList.toggle("hidden", p.dataset.rpanel !== this.remoteTab);
    });
  }

  setModalTab(tab) {
    this.modalTab = ["host", "audience", "admin"].includes(tab) ? tab : "audience";
    this.el.tabBtns.forEach((b) => {
      const act = b.dataset.synctab === this.modalTab;
      b.classList.toggle("active", act);
      b.setAttribute("aria-pressed", act ? "true" : "false");
    });
    this.el.panels.forEach((p) => {
      p.classList.toggle("hidden", p.dataset.syncpanel !== this.modalTab);
    });
  }

  openModal(preferredTab = null) {
    if (!this.el.modal) return;
    if (preferredTab) {
      this.setModalTab(preferredTab);
    } else if (this.role === "host") {
      this.setModalTab("host");
    } else if (this.role === "admin") {
      this.setModalTab("admin");
    } else if (this.app.dj?.mode === "live" || this.app.dj?.mode === "practice") {
      this.setModalTab("host");
    } else {
      this.setModalTab("audience");
    }
    this.syncHostTransportButtons();
    this.updateAllUI();
    this.el.modal.classList.remove("hidden");
  }

  closeModal() {
    this.el.modal?.classList.add("hidden");
  }

  syncHostTransportButtons() {
    this.el.hostTransportBtns.forEach((b) => {
      const act = b.dataset.synctransport === this.selectedHostTransport;
      b.classList.toggle("active", act);
      b.setAttribute("aria-pressed", act ? "true" : "false");
    });
  }

  getShareBaseUrl(isLan) {
    if (isLan) {
      if (this.lanInfo?.lanOrigin && !this.lanInfo.lanOrigin.includes("127.0.0.1")) {
        return `${this.lanInfo.lanOrigin}/index.html`;
      }
      return `${window.location.origin}${window.location.pathname}`;
    }
    const host = window.location.hostname;
    if (host === "127.0.0.1" || host === "localhost" || window.location.protocol === "file:") {
      return CANONICAL_PUBLIC_WEB;
    }
    return `${window.location.origin}${window.location.pathname}`;
  }

  getAudienceShareUrl() {
    if (!this.roomCode) return CANONICAL_PUBLIC_WEB;
    const isLan = this.transport === "lan";
    const base = this.getShareBaseUrl(isLan);
    const sep = base.includes("?") ? "&" : "?";
    return `${base}${sep}mode=songbook&noguide=1&sync=${encodeURIComponent(this.roomCode)}${isLan ? "&lan=1" : ""}`;
  }

  getAdminShareUrl() {
    if (!this.roomCode) return CANONICAL_PUBLIC_WEB;
    const isLan = this.transport === "lan";
    const base = this.getShareBaseUrl(isLan);
    const sep = base.includes("?") ? "&" : "?";
    return `${base}${sep}mode=songbook&noguide=1&sync=${encodeURIComponent(this.roomCode)}&role=admin${isLan ? "&lan=1" : ""}`;
  }

  async copyAudienceLink() {
    const url = this.getAudienceShareUrl();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const tmp = document.createElement("textarea");
        tmp.value = url;
        tmp.setAttribute("readonly", "");
        tmp.style.position = "fixed";
        tmp.style.opacity = "0";
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand("copy");
        tmp.remove();
      }
      this.app.showToast("Enlace de sala en vivo copiado");
    } catch {
      this.app.showToast(`Sala ${this.roomCode}: ${url}`);
    }
  }

  buildHostLyricPreview(track, posSec) {
    if (!track?.lrc) return { hasLrc: false, prev: "", cur: "", phon: "", next: "" };
    const fs = this.app.fullscreenUI;
    const live = this.app.liveUI;
    const prac = this.app.practiceUI;
    const rawList =
      fs?.trackId === track.id && fs.lyrics?.length
        ? fs.lyrics
        : live?.liveLyricsTrackId === track.id && live.liveLyrics?.length
          ? live.liveLyrics
          : prac?.lyricsTrackId === track.id && prac.lyrics?.length
            ? prac.lyrics
            : [];
    const lines = rawList.filter((it) => !it.isSection && Boolean(it.text));
    if (!lines.length) return { hasLrc: true, prev: "", cur: "", phon: "", next: "" };

    const offset = this.app.offsetBySong?.[track.id] || 0;
    const adj = (posSec || 0) + offset;
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].time <= adj + 0.2) idx = i;
      else break;
    }
    const prev = idx > 0 ? lines[idx - 1].text : "";
    const cur = idx < 0 ? (lines[0]?.text || "") : (lines[idx]?.text || "");
    const next = idx < 0 ? (lines[1]?.text || "") : (lines[idx + 1]?.text || "");
    const phon =
      cur && this.app.showPhonetics
        ? lookupPhonetic(this.app.phonetics?.[track.id], cur) || ""
        : "";
    return { hasLrc: true, prev, cur, phon, next };
  }

  buildHostState() {
    const dj = this.app.dj;
    const eng = this.app.engine;
    const track = dj?.currentTrack;
    const deck = eng?.activeDeck;
    const vol = eng ? eng.getMasterVolumeState() : { volume: 100, muted: false };
    const stemMix = track ? eng.getSongMix(track) : eng?.globalStemMix || {};
    const nextTrack = dj?.getUpNextTrack?.() || null;
    const posSec = Number((this.app.currentPosition?.() || 0).toFixed(3));

    return {
      trackId: track?.id || null,
      trackTitle: track?.title || "",
      trackArtist: track?.artist || "",
      trackCover: track?.cover || "",
      trackHasHifi: Boolean(track?.hasHifi),
      blockId: dj?.currentBlockId || track?.block || 1,
      positionSec: posSec,
      duration: Number((deck?.effectiveDuration?.() || track?.duration || 0).toFixed(3)),
      rate: Number((deck?.currentRate?.() || eng?.playbackRate || 1).toFixed(3)),
      playbackRate: Number((eng?.playbackRate || 1).toFixed(2)),
      isPlaying: Boolean(deck?.isPlaying),
      updatedAtMs: Date.now(),
      mode: dj?.mode || "songbook",
      masterVol: vol.volume,
      masterMuted: vol.muted,
      stemMix,
      queue: (dj?.queue || []).slice(0, 30),
      nextTrackId: nextTrack?.id || null,
      b4Mode: dj?.b4Mode || "order",
      b4Length: dj?.b4Length || "extended",
      voteOpen: Boolean(dj?.voteOpen),
      voteRoundId: dj?.voteRoundId || "",
      voteRemaining: Math.max(0, Number(dj?.voteRemaining) || 0),
      voteSeconds: Math.max(1, Number(dj?.voteSeconds) || 20),
      voteCandidates: (dj?.voteCandidates || []).map((candidate) => ({
        trackId: candidate.track?.id,
        label: candidate.label || "",
        votes: Math.max(0, Number(candidate.votes) || 0),
        recommended: Boolean(candidate.recommended),
      })).filter((candidate) => candidate.trackId),
      fxMode: dj?.fxMode || "auto",
      continuous: Boolean(dj?.continuous),
      mixes: Boolean(dj?.mixes),
      interludesEnabled: Boolean(dj?.interludesEnabled),
      autoLevel: Boolean(eng?.levelVolume),
      audioQuality: eng?.audioQuality || "mp3",
      showPhonetics: Boolean(this.app.showPhonetics),
      lrcOffset: track ? Number((this.app.offsetBySong?.[track.id] || 0).toFixed(1)) : 0,
      lyricFontPx: Number(this.app.lyricFontPx || 18),
      fullscreenOpen: Boolean(this.app.fullscreenUI?.isOpen),
      lyricPreview: this.buildHostLyricPreview(track, posSec),
      interludeReady: dj?.interludeReady
        ? {
            id: dj.interludeReady.interlude?.id || "",
            title: dj.interludeReady.interlude?.title || "",
            artist: dj.interludeReady.interlude?.artist || "",
            nextBlockId: dj.interludeReady.nextBlockId,
          }
        : null,
      activeInterludeTargetBlockId: dj?.activeInterludeTargetBlockId ?? null,
    };
  }

  async startHostSession({ transport = "cloud", pin = null } = {}) {
    const useLan = transport === "lan" && Boolean(this.lanInfo);
    const baseUrl = useLan ? window.location.origin : CLOUD_SYNC_BASE;

    const res = await this.fetchJson(`${baseUrl}/api/sync/room`, {
      method: "POST",
      body: {
        roomCode: useLan ? LOCAL_ROOM_CODE : PUBLIC_ROOM_CODE,
        state: this.buildHostState(),
        pin: cleanPin(pin),
      },
    });
    if (!res.ok || !res.data?.roomCode) {
      const error = res.data?.error || "No se pudo crear la sala en vivo";
      this.setStatus(this.el.hostStatus, error, true);
      this.app.showToast(error);
      return { ok: false, error: res.data?.error || "Error de conexión" };
    }

    // Keep the current session alive if the new room request fails.
    await this.stopSession(true);
    this.role = "host";
    this.transport = useLan ? "lan" : "cloud";
    this.baseUrl = baseUrl;
    this.roomCode = res.data.roomCode;
    this.adminPin = "";
    this.hostToken = res.data.hostToken;
    this.lastSeq = 0;

    try {
      sessionStorage.setItem(
        STORAGE_HOST_KEY,
        JSON.stringify({
          roomCode: this.roomCode,
          hostToken: this.hostToken,
          baseUrl: this.baseUrl,
          transport: this.transport,
        })
      );
    } catch {}

    this.startHostLoops();
    this.updateAllUI();
    this.app.showToast(`Sala en vivo activa: ${this.roomCode}`);
    return { ok: true, roomCode: this.roomCode };
  }

  startHostLoops() {
    this.clearTimers();
    const scheduleNextPush = () => {
      if (this.role !== "host") return;
      const ms = this.app.engine?.activeDeck?.isPlaying ? 600 : 2000;
      this._hostPushTimer = setTimeout(async () => {
        await this.pushStateNow();
        scheduleNextPush();
      }, ms);
    };
    scheduleNextPush();
    this._hostCmdTimer = setInterval(() => this.pollCommands(), 350);
  }

  notifyHostChange() {
    if (this.role !== "host") return;
    const now = performance.now();
    if (now - this._lastPushMs >= 120) {
      this.pushStateNow();
      return;
    }
    if (!this._hostPushPending) {
      this._hostPushPending = true;
      setTimeout(() => {
        this._hostPushPending = false;
        this.pushStateNow();
      }, 130);
    }
  }

  async pushStateNow() {
    if (this.role !== "host" || !this.roomCode || !this.hostToken || this._pushInFlight) return;
    this._pushInFlight = true;
    this._lastPushMs = performance.now();
    try {
      const res = await this.fetchJson(`${this.baseUrl}/api/sync/state`, {
        method: "POST",
        headers: { "X-Host-Token": this.hostToken },
        body: {
          room: this.roomCode,
          hostToken: this.hostToken,
          state: this.buildHostState(),
        },
      });
      if (res.status === 404) {
        this.app.showToast("La sala en vivo expiró");
        await this.stopSession(true);
      }
    } finally {
      this._pushInFlight = false;
    }
  }

  async pollCommands() {
    if (this.role !== "host" || !this.roomCode || !this.hostToken || this._cmdInFlight) return;
    this._cmdInFlight = true;
    try {
      const url = `${this.baseUrl}/api/sync/cmds?room=${encodeURIComponent(this.roomCode)}&since=${this.lastSeq}&hostToken=${encodeURIComponent(this.hostToken)}`;
      const res = await this.fetchJson(url, { method: "GET" });
      if (!res.ok || !res.data) return;
      if (res.data.voteRoundId && res.data.voteCounts && this.app.dj?.voteOpen) {
        this.app.dj.syncVoteCounts(res.data.voteRoundId, res.data.voteCounts);
      }
      if (!Array.isArray(res.data.commands) || !res.data.commands.length) return;
      for (const item of res.data.commands) {
        if (item.seq > this.lastSeq) this.lastSeq = item.seq;
        await this.executeHostCommand(item.cmd, item.payload || {});
      }
      await this.pushStateNow();
    } finally {
      this._cmdInFlight = false;
    }
  }

  async executeHostCommand(cmd, payload = {}) {
    const app = this.app;
    const dj = app.dj;
    const eng = app.engine;
    if (!dj || !eng) return;

    switch (cmd) {
      case "playPause": {
        eng.ensureContext(true);
        app.markAudioSession(dj.mode === "live" ? "live" : "practice");
        await dj.playOrResume();
        break;
      }
      case "next": {
        await app.skipNext();
        break;
      }
      case "prev": {
        await app.skipPrev();
        break;
      }
      case "mixNow": {
        eng.ensureContext(true);
        await dj.mixNow({ phraseAligned: true });
        break;
      }
      case "seek": {
        dj.seekActive(Math.max(0, Number(payload.sec) || 0));
        break;
      }
      case "seekDelta": {
        const delta = Number(payload.delta) || 0;
        dj.seekActive(Math.max(0, (app.currentPosition?.() || 0) + delta));
        break;
      }
      case "restartSong": {
        dj.seekActive(0);
        break;
      }
      case "setMasterVolume": {
        eng.setMasterVolume(Number(payload.pct));
        app.refreshVolumeUI();
        break;
      }
      case "toggleMasterMute": {
        eng.ensureContext(true);
        eng.toggleMasterMute();
        app.refreshVolumeUI();
        break;
      }
      case "setStemGain": {
        const stemKey = String(payload.stemKey || "");
        const gainPct = Math.max(0, Math.min(100, Math.round(Number(payload.gainPct))));
        if (!stemKey || !Number.isFinite(gainPct)) break;
        const curSong = dj.currentTrack;
        if (payload.trackId && payload.trackId !== curSong?.id) break;
        if (curSong?.stems?.length && !curSong.stems.some((stem) => stem.key === stemKey)) break;
        const enabled = typeof payload.enabled === "boolean" ? payload.enabled : gainPct > 0;
        eng.saveSongMix(curSong, { [stemKey]: { gainPct, enabled } });
        if (curSong) {
          app.practiceUI?.renderMixer?.(curSong);
          if (app.fullscreenUI?.isOpen) {
            app.fullscreenUI.renderSliders(curSong);
          }
        }
        break;
      }
      case "selectTrack": {
        const t = dj.trackById.get(payload.trackId);
        if (t) {
          eng.ensureContext(true);
          app.markAudioSession(dj.mode === "live" ? "live" : "practice");
          await dj.selectTrack(t, {
            autoPlay: payload.autoPlay !== false,
            fromGesture: true,
            resetQueue: true,
          });
        }
        break;
      }
      case "selectBlock": {
        const blkId = parseInt(payload.blockId, 10);
        if (blkId >= 1) {
          eng.ensureContext(true);
          app.markAudioSession(dj.mode === "live" ? "live" : "practice");
          await dj.selectBlockStart(blkId, payload.autoPlay !== false);
        }
        break;
      }
      case "promoteNext": {
        if (payload.trackId) {
          dj.promoteToNext(payload.trackId);
        }
        break;
      }
      case "setB4Mode": {
        if (payload.mode) dj.setB4Mode(payload.mode);
        break;
      }
      case "setB4Length": {
        if (payload.length) await dj.setB4Length(payload.length);
        break;
      }
      case "playInterlude": {
        eng.ensureContext(true);
        await dj.playInterludeNow();
        break;
      }
      case "skipInterlude": {
        await dj.skipReadyInterlude();
        break;
      }
      case "triggerInterlude": {
        const afterBlk = parseInt(payload.afterBlock, 10);
        if (afterBlk >= 1) {
          eng.ensureContext(true);
          app.markAudioSession("live");
          await dj.prepareInterludeOrNextBlock(afterBlk, { forcePrompt: true });
        }
        break;
      }
      case "setSpeed": {
        if (Number.isFinite(Number(payload.delta))) {
          app.practiceUI?.stepSpeed?.(Number(payload.delta) >= 0 ? 1 : -1);
        } else if (Number.isFinite(Number(payload.rate))) {
          app.practiceUI?.setSpeed?.(Number(payload.rate));
        }
        break;
      }
      case "setContinuous": {
        dj.setContinuous(typeof payload.val === "boolean" ? payload.val : !dj.continuous);
        break;
      }
      case "setMixes": {
        dj.setMixes(typeof payload.val === "boolean" ? payload.val : !dj.mixes);
        break;
      }
      case "setInterludesEnabled": {
        await dj.setInterludesEnabled(typeof payload.val === "boolean" ? payload.val : !dj.interludesEnabled);
        break;
      }
      case "setFxMode": {
        if (payload.mode) dj.setFxMode(payload.mode);
        break;
      }
      case "setAutoLevel": {
        eng.setLevelVolume(typeof payload.val === "boolean" ? payload.val : !eng.levelVolume);
        app.liveUI?.render?.();
        app.practiceUI?.renderTransport?.();
        break;
      }
      case "setAudioQuality": {
        if (payload.quality === "hifi" || payload.quality === "mp3") {
          await app.setAudioQuality(payload.quality);
        }
        break;
      }
      case "setAppMode": {
        if (["songbook", "practice", "live"].includes(payload.mode)) {
          app.setAppMode(payload.mode);
        }
        break;
      }
      case "togglePhonetics": {
        app.togglePhonetics();
        app.practiceUI?.renderLyricsList?.(true);
        app.songbookUI?.renderReaderContent?.();
        if (app.fullscreenUI?.isOpen) {
          app.fullscreenUI.renderLyrics?.(true);
        }
        break;
      }
      case "changeLrcOffset": {
        const delta = Number(payload.delta) || 0;
        if (delta) app.changeLrcOffset(delta);
        break;
      }
      case "changeLyricSize": {
        const delta = Number(payload.delta) || 0;
        if (delta) app.changeLyricSize(delta);
        break;
      }
      case "toggleFullscreen": {
        if (app.fullscreenUI?.isOpen) {
          app.fullscreenUI.close();
        } else {
          app.fullscreenUI?.open(null);
        }
        break;
      }
      case "openVote": {
        if (dj.currentBlockId !== 4) {
          eng.ensureContext(true);
          app.markAudioSession("live");
          await dj.selectBlockStart(4, false);
        }
        if (dj.b4Mode !== "vote") {
          dj.setB4Mode("vote");
        }
        dj.openVote();
        break;
      }
      case "resolveVote": {
        dj.resolveVote(true);
        break;
      }
    }
  }

  async joinAudience(roomCode, { baseUrl = CLOUD_SYNC_BASE, silent = false } = {}) {
    await this.stopSession(true);
    const code = cleanRoomCode(roomCode) || (baseUrl === CLOUD_SYNC_BASE ? PUBLIC_ROOM_CODE : LOCAL_ROOM_CODE);
    const res = await this.fetchJson(`${baseUrl}/api/sync/state?room=${encodeURIComponent(code)}`, {
      method: "GET",
    });
    if (!res.ok) {
      return { ok: false, error: res.data?.error || "Sala no encontrada" };
    }
    this.role = "audience";
    this.transport = baseUrl === CLOUD_SYNC_BASE ? "cloud" : "lan";
    this.baseUrl = baseUrl;
    this.roomCode = res.data.roomCode || code;
    this.adminPin = "";
    this.hostToken = "";
    if (this.app.engine?.activeDeck?.isPlaying) this.app.dj?.playOrResume?.();
    this.app.showPhonetics = true;
    this.app.setAppMode("songbook");
    this.applyRemoteSnapshot(res.data);
    this.startClientPoll(1200);
    this.app.songbookUI?.setMobileTab("reader");
    this.updateAllUI();
    if (!silent) {
      this.app.showToast(`Siguiendo letra en vivo · Sala ${this.roomCode}`);
    }
    return { ok: true, roomCode: this.roomCode };
  }

  async joinAdmin(roomCode, pin, { baseUrl = CLOUD_SYNC_BASE } = {}) {
    const code = cleanRoomCode(roomCode);
    const p = cleanPin(pin);
    const verify = await this.fetchJson(`${baseUrl}/api/sync/verify-pin`, {
      method: "POST",
      body: { room: code, pin: p },
    });
    if (!verify.ok) {
      return { ok: false, status: verify.status, error: verify.data?.error || "PIN incorrecto" };
    }

    await this.stopSession(true);
    this.role = "admin";
    this.transport = baseUrl === CLOUD_SYNC_BASE ? "cloud" : "lan";
    this.baseUrl = baseUrl;
    this.roomCode = verify.data.roomCode || code;
    this.adminPin = p;
    this.hostToken = "";

    const stRes = await this.fetchJson(`${baseUrl}/api/sync/state?room=${encodeURIComponent(this.roomCode)}`);
    if (stRes.ok) {
      this.applyRemoteSnapshot(stRes.data);
    }
    this.startClientPoll(650);
    this.updateAllUI();
    this.openRemotePanel();
    this.app.showToast(`Control remoto activo · Sala ${this.roomCode}`);
    return { ok: true, roomCode: this.roomCode };
  }

  startClientPoll(ms) {
    this.clearTimers();
    this._pollTimer = setInterval(() => this.pollRemoteState(), ms);
    if (this.role === "admin") {
      this._adminUiTimer = setInterval(() => this.tickRemoteClock(), 350);
    }
  }

  async pollRemoteState() {
    if ((this.role !== "audience" && this.role !== "admin") || !this.roomCode) return;
    const res = await this.fetchJson(`${this.baseUrl}/api/sync/state?room=${encodeURIComponent(this.roomCode)}`, {
      method: "GET",
    });
    if (!res.ok) {
      if (res.status === 404) {
        this.app.showToast("La transmisión en vivo finalizó");
        await this.stopSession(true);
      }
      return;
    }
    this.applyRemoteSnapshot(res.data);
  }

  applyRemoteSnapshot(resData) {
    const st = resData?.state;
    if (!st || typeof st !== "object") return;
    const prevTrackId = this.remoteState?.trackId;
    const prevPlaying = this.refPlaying;

    this.remoteState = st;
    this.remoteVoteCounts = resData?.voteCounts && typeof resData.voteCounts === "object" ? resData.voteCounts : {};
    const serverNow = Number(resData.serverNowMs) || Date.now();
    const updatedAt = Number(st.updatedAtMs) || serverNow;
    const ageSec = Math.max(0, Math.min(3.5, (serverNow - updatedAt) / 1000));
    const rate = Number(st.rate) || 1.0;
    const isPlaying = Boolean(st.isPlaying);
    const adjPos = Math.max(
      0,
      (Number(st.positionSec) || 0) + (isPlaying ? ageSec * rate : 0)
    );

    const curInterp = this.getInterpolatedPosition();
    const drift = Math.abs(curInterp - adjPos);
    const needSnap =
      prevTrackId !== st.trackId ||
      prevPlaying !== isPlaying ||
      !this.localRefMs ||
      drift >= 0.32;

    if (needSnap) {
      this.refPosSec = adjPos;
      this.localRefMs = performance.now();
    }
    this.refRate = rate;
    this.refPlaying = isPlaying;

    // Auto-follow song changes cleanly (read-only lyric display on phone)
    if (st.trackId && st.trackId !== this._lastAutoTrackId) {
      this._lastAutoTrackId = st.trackId;
      const track = this.app.dj?.trackById?.get(st.trackId);
      if (track && this.role === "audience") {
        this.app.setAppMode("songbook");
        this.app.songbookUI?.openTrack(track, { fromUserClick: false });
        this.app.songbookUI?.setMobileTab("reader");
        if (this.app.fullscreenUI?.isOpen && this.app.fullscreenUI.displayedSong()?.id !== track.id) {
          this.app.fullscreenUI.customSong = track;
          this.app.fullscreenUI.syncWithTrack();
        }
      } else if (track && !this.app.engine?.activeDeck?.isPlaying) {
        if (this.app.dj?.mode === "songbook" && this.app.songbookUI?.selectedTrack?.id !== track.id) {
          this.app.songbookUI.openTrack(track, { fromUserClick: false });
        }
        if (this.app.fullscreenUI?.isOpen && this.app.fullscreenUI.displayedSong()?.id !== track.id) {
          this.app.fullscreenUI.customSong = track;
          this.app.fullscreenUI.syncWithTrack();
        }
      }
    }

    if (this.role === "admin") {
      this.renderRemotePanel();
    } else if (this.role === "audience") {
      this.app.voteUI?.renderAudience(st, this.remoteVoteCounts);
    }
    this.updateLiveBar();
    this.app.wakeTickLoop?.();
  }

  isFollowingActive() {
    return this.role === "audience" || this.role === "admin";
  }

  isFollowingTrack(trackId) {
    return (
      this.isFollowingActive() &&
      Boolean(trackId) &&
      Boolean(this.remoteState?.trackId) &&
      this.remoteState.trackId === trackId
    );
  }

  getInterpolatedPosition() {
    if (!this.remoteState) return 0;
    const dur = Number(this.remoteState.duration) || 9999;
    const elapsed = this.refPlaying ? Math.max(0, (performance.now() - this.localRefMs) / 1000) : 0;
    return Math.max(0, Math.min(dur, this.refPosSec + elapsed * this.refRate));
  }

  async sendCommand(cmd, payload = {}) {
    if (this.role !== "admin" || !this.roomCode || !this.adminPin) return { ok: false };
    const res = await this.fetchJson(`${this.baseUrl}/api/sync/cmd`, {
      method: "POST",
      body: {
        room: this.roomCode,
        pin: this.adminPin,
        cmd,
        payload,
      },
    });
    if (res.ok) {
      setTimeout(() => this.pollRemoteState(), 140);
      if (cmd === "mixNow") {
        this.app.showToast("Solicitud enviada; la cabina esperará el siguiente cambio musical adecuado.");
      }
    } else {
      const message = res.data?.error || (res.status === 0 ? "Sin conexión con la cabina" : "No se pudo enviar la orden");
      this.app.showToast(message);
    }
    return res;
  }

  sendDebounced(key, cmd, payload, delayMs = 100) {
    if (this._stemTimers.has(key)) clearTimeout(this._stemTimers.get(key));
    if (delayMs <= 0) {
      this._stemTimers.delete(key);
      this.sendCommand(cmd, payload);
      return;
    }
    this._stemTimers.set(
      key,
      setTimeout(() => {
        this._stemTimers.delete(key);
        this.sendCommand(cmd, payload);
      }, delayMs)
    );
  }

  getAudienceVoterId() {
    if (this._voterId) return this._voterId;
    try {
      let voterId = localStorage.getItem(STORAGE_VOTER_KEY) || "";
      if (!/^[a-zA-Z0-9_-]{20,80}$/.test(voterId)) {
        voterId = globalThis.crypto?.randomUUID?.() || `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
        localStorage.setItem(STORAGE_VOTER_KEY, voterId);
      }
      this._voterId = voterId;
    } catch {
      this._voterId = `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
    }
    return this._voterId;
  }

  getSavedAudienceVote(roundId) {
    if (!roundId) return "";
    try {
      return localStorage.getItem(`enp1_b4_vote_${this.roomCode}_${roundId}`) || "";
    } catch {
      return "";
    }
  }

  async castAudienceVote(trackId, roundId) {
    if (this.role !== "audience" || !this.roomCode || !trackId || !roundId) return { ok: false };
    if (this.getSavedAudienceVote(roundId)) {
      this.app.voteUI?.renderAudience(this.remoteState, this.remoteVoteCounts);
      return { ok: false, error: "Ya registraste un voto en esta ronda." };
    }
    if (this._pendingVoteRound === roundId) return { ok: false };
    this._pendingVoteRound = roundId;
    this.app.voteUI?.renderAudience(this.remoteState, this.remoteVoteCounts);
    const res = await this.fetchJson(`${this.baseUrl}/api/sync/vote`, {
      method: "POST",
      body: { room: this.roomCode, roundId, voterId: this.getAudienceVoterId(), trackId },
    });
    if (!res.ok) {
      this._pendingVoteRound = "";
      if (res.data?.votedTrackId) {
        try { localStorage.setItem(`enp1_b4_vote_${this.roomCode}_${roundId}`, res.data.votedTrackId); } catch {}
      }
      this.app.showToast(res.data?.error || "No se pudo registrar el voto");
      this.app.voteUI?.renderAudience(this.remoteState, this.remoteVoteCounts);
      return res;
    }
    this._pendingVoteRound = "";
    const chosen = res.data?.votedTrackId || trackId;
    try {
      localStorage.setItem(`enp1_b4_vote_${this.roomCode}_${roundId}`, chosen);
    } catch {}
    this.remoteVoteCounts = res.data?.voteCounts || this.remoteVoteCounts;
    this.app.voteUI?.renderAudience(this.remoteState, this.remoteVoteCounts);
    return res;
  }

  openRemotePanel() {
    if (this.role !== "admin") return;
    this.renderRemotePanel(true);
    this.el.remoteModal?.classList.remove("hidden");
  }

  closeRemotePanel() {
    this.el.remoteModal?.classList.add("hidden");
  }

  tickRemoteClock() {
    if (this.role !== "admin" || !this.remoteState || this.el.remoteModal?.classList.contains("hidden")) return;
    const dur = Math.max(1, Number(this.remoteState.duration) || 1);
    const pos = Math.min(dur, this.getInterpolatedPosition());
    if (this.el.remoteTimeCur) this.el.remoteTimeCur.textContent = fmtTime(pos);
    if (this.el.remoteTimeDur) this.el.remoteTimeDur.textContent = fmtTime(dur);
    if (this.el.remoteSeek && document.activeElement !== this.el.remoteSeek) {
      const val = Math.max(0, Math.min(1000, Math.round((pos / dur) * 1000)));
      this.el.remoteSeek.value = String(val);
    }
  }

  renderRemotePanel(force = false) {
    if (this.role !== "admin" || !this.el.remoteModal) return;
    const st = this.remoteState;
    if (!st) return;

    const dj = this.app.dj;
    const track = st.trackId ? dj?.trackById?.get(st.trackId) : null;
    if (this.el.remoteRoomPill) this.el.remoteRoomPill.textContent = `Sala ${this.roomCode}`;
    if (this.el.remoteCover) {
      const cov = track?.cover || st.trackCover || "assets/icons/icon-512.png";
      if (this.el.remoteCover.dataset.cov !== cov) {
        this.el.remoteCover.dataset.cov = cov;
        this.el.remoteCover.src = `./${cov}`;
      }
    }
    if (this.el.remoteBlock) this.el.remoteBlock.textContent = `Bloque ${st.blockId || 1}`;
    if (this.el.remoteTitle) this.el.remoteTitle.textContent = st.trackTitle || track?.title || "—";
    if (this.el.remoteArtist) this.el.remoteArtist.textContent = st.trackArtist || track?.artist || "—";
    if (this.el.remoteStateBadge) {
      this.el.remoteStateBadge.textContent = st.isPlaying ? "Reproduciendo en PC" : "Pausado en PC";
      this.el.remoteStateBadge.classList.toggle("is-live", Boolean(st.isPlaying));
    }
    this.el.remoteIconPlay?.classList.toggle("hidden", Boolean(st.isPlaying));
    this.el.remoteIconPause?.classList.toggle("hidden", !st.isPlaying);
    this.tickRemoteClock();

    // Sync PC Mode selector, Fullscreen PC toggle, Speed, Switches, FX, Quality, B4 & Lyrics controls
    this.el.remoteModeBtns.forEach((b) => {
      const act = b.dataset.rmode === (st.mode || "songbook");
      b.classList.toggle("active", act);
      b.setAttribute("aria-pressed", act ? "true" : "false");
    });
    const fsOpen = Boolean(st.fullscreenOpen);
    [this.el.btnRemoteFsPc, this.el.btnRemoteFsToggle].forEach((b) => {
      if (!b) return;
      b.classList.toggle("active", fsOpen);
      b.setAttribute("aria-pressed", fsOpen ? "true" : "false");
      b.textContent = fsOpen ? "Cerrar pantalla PC" : "Pantalla PC";
    });
    if (this.el.btnRemoteFsToggle) {
      this.el.btnRemoteFsToggle.textContent = fsOpen ? "Cerrar pantalla completa PC" : "Abrir pantalla completa PC";
    }

    const rate = Number(st.playbackRate || st.rate || 1);
    if (this.el.btnRemoteSpeedReset) {
      this.el.btnRemoteSpeedReset.textContent = `${rate.toFixed(2).replace(/\.?0+$/, "")}x`;
      this.el.btnRemoteSpeedReset.classList.toggle("is-modified", Math.abs(rate - 1.0) > 0.01);
    }

    const toggleChip = (btn, active) => {
      if (!btn) return;
      btn.classList.toggle("active", Boolean(active));
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    };
    toggleChip(this.el.btnRemoteCont, st.continuous);
    toggleChip(this.el.btnRemoteMixes, st.mixes);
    toggleChip(this.el.btnRemoteInterludes, st.interludesEnabled);
    toggleChip(this.el.btnRemoteLevel, st.autoLevel);
    toggleChip(this.el.btnRemotePhonetics, st.showPhonetics);

    const q = st.audioQuality === "hifi" ? "hifi" : "mp3";
    const canHifi = Boolean(track?.hasHifi ?? st.trackHasHifi);
    this.el.remoteQualityBtns.forEach((b) => {
      const act = b.dataset.rq === q;
      b.classList.toggle("active", act);
      b.setAttribute("aria-pressed", act ? "true" : "false");
      if (b.dataset.rq === "hifi") b.disabled = !canHifi;
    });

    const fx = st.fxMode || "auto";
    this.el.remoteFxBtns.forEach((b) => {
      const act = b.dataset.rfx === fx;
      b.classList.toggle("active", act);
      b.setAttribute("aria-pressed", act ? "true" : "false");
    });

    if (this.el.remoteB4Box) {
      const isB4 = Number(st.blockId) === 4;
      this.el.remoteB4Box.classList.toggle("hidden", !isB4 && !st.voteOpen);
      this.el.remoteB4ModeBtns.forEach((b) => {
        const act = b.dataset.rb4mode === (st.b4Mode || "order");
        b.classList.toggle("active", act);
        b.setAttribute("aria-pressed", act ? "true" : "false");
      });
      this.el.remoteB4LenBtns.forEach((b) => {
        const act = b.dataset.rb4len === (st.b4Length || "extended");
        b.classList.toggle("active", act);
        b.setAttribute("aria-pressed", act ? "true" : "false");
      });
      const vOpen = Boolean(st.voteOpen);
      this.el.btnRemoteOpenVote?.classList.toggle("hidden", vOpen);
      this.el.btnRemoteResolveVote?.classList.toggle("hidden", !vOpen);
      if (this.el.remoteVoteBadge) {
        this.el.remoteVoteBadge.classList.toggle("hidden", !vOpen);
        this.el.remoteVoteBadge.textContent = vOpen ? `Votación · ${Math.ceil(st.voteRemaining || 0)}s` : "";
      }
    }

    const off = Number(st.lrcOffset) || 0;
    if (this.el.remoteLrcVal) {
      this.el.remoteLrcVal.textContent = `${off >= 0 ? "+" : ""}${off.toFixed(1)}s`;
    }
    if (this.el.remoteFontVal) {
      this.el.remoteFontVal.textContent = `${Math.round(Number(st.lyricFontPx) || 18)}px`;
    }
    const lp = st.lyricPreview || {};
    const hasLrc = Boolean(lp.hasLrc && (lp.cur || lp.next));
    this.el.remoteLyricBanner?.classList.toggle("hidden", !hasLrc);
    if (this.el.remoteLyricCurMini) this.el.remoteLyricCurMini.textContent = lp.cur || "—";
    if (this.el.remoteLyricNextMini) this.el.remoteLyricNextMini.textContent = lp.next || "";
    this.el.remoteLyricEmpty?.classList.toggle("hidden", Boolean(lp.hasLrc));
    if (this.el.remoteLyricPrev) this.el.remoteLyricPrev.textContent = lp.prev || "";
    if (this.el.remoteLyricCur) this.el.remoteLyricCur.textContent = lp.cur || (lp.hasLrc ? "…" : "—");
    if (this.el.remoteLyricNext) this.el.remoteLyricNext.textContent = lp.next || "";
    if (this.el.remoteLyricPhon) {
      this.el.remoteLyricPhon.textContent = lp.phon || "";
      this.el.remoteLyricPhon.classList.toggle("hidden", !lp.phon);
    }

    // Master Volume
    const mv = Number.isFinite(st.masterVol) ? st.masterVol : 100;
    const mm = Boolean(st.masterMuted);
    if (this.el.remoteMasterVol && document.activeElement !== this.el.remoteMasterVol) {
      this.el.remoteMasterVol.value = String(mv);
      this.el.remoteMasterVol.style.setProperty("--vol-pct", `${mv}%`);
    }
    if (this.el.remoteMasterPct) this.el.remoteMasterPct.textContent = mm ? "Mute" : `${mv}%`;
    this.el.remoteMasterMute?.classList.toggle("is-muted", mm);

    // Interlude banner
    if (this.el.remoteInterludeBox) {
      const hasInt = Boolean(st.interludeReady);
      this.el.remoteInterludeBox.classList.toggle("hidden", !hasInt);
      if (hasInt && this.el.remoteInterludeTitle) {
        this.el.remoteInterludeTitle.textContent = `Intermedio listo: ${st.interludeReady.title} → Bloque ${st.interludeReady.nextBlockId}`;
      }
    }

    const stems = Array.isArray(track?.stems) && track.stems.length > 1 ? track.stems : [];
    const sig = `${st.trackId || ""}|${stems.map((s) => s.key).join(",")}|${st.blockId}|${st.activeInterludeTargetBlockId ?? ""}|${st.interludeReady?.nextBlockId ?? ""}|${this.remoteQueueSearch}|${(st.queue || []).slice(0, 15).join(",")}`;
    if (!force && sig === this._lastAdminSig) {
      // Only refresh non-focused stem values smoothly
      stems.forEach((s) => {
        const val = st.stemMix?.[s.key]?.gainPct ?? 100;
        const rng = this.el.remoteStemsWrap?.querySelector(`[data-r-stem="${s.key}"]`);
        const lbl = this.el.remoteStemsWrap?.querySelector(`[data-r-stem-pct="${s.key}"]`);
        if (rng && document.activeElement !== rng) {
          rng.value = String(val);
          rng.style.setProperty("--val", `${val}%`);
        }
        if (lbl) lbl.textContent = `${val}%`;
      });
      return;
    }
    this._lastAdminSig = sig;

    if (this.el.remoteStemsWrap) {
      this.el.remoteStemsWrap.innerHTML = stems.length
        ? stems
        .map((s) => {
          const val = st.stemMix?.[s.key]?.gainPct ?? 100;
          const label = STEM_LABELS[s.key] || s.label || s.key;
          return `
            <div class="remote-stem-row">
              <span class="remote-stem-lbl">${escapeHtml(label)}</span>
              <input class="remote-stem-range" type="range" min="0" max="100" step="1" value="${val}" data-r-stem="${escapeHtml(s.key)}" style="--val:${val}%" aria-label="${escapeHtml(label)}" />
              <span class="remote-stem-pct" data-r-stem-pct="${escapeHtml(s.key)}">${val}%</span>
            </div>`;
        })
        .join("")
        : `<p class="remote-stems-empty">Esta canción usa una sola pista. Ajusta el volumen general.</p>`;

      this.el.remoteStemsWrap.querySelectorAll("[data-r-stem]").forEach((inp) => {
        inp.addEventListener("input", () => {
          const k = inp.dataset.rStem;
          const v = parseInt(inp.value, 10);
          inp.style.setProperty("--val", `${v}%`);
          const pctEl = this.el.remoteStemsWrap.querySelector(`[data-r-stem-pct="${k}"]`);
          if (pctEl) pctEl.textContent = `${v}%`;
          this.sendDebounced(`stem:${k}`, "setStemGain", { trackId: st.trackId, stemKey: k, gainPct: v }, 95);
        });
        inp.addEventListener("change", () => {
          const k = inp.dataset.rStem;
          const v = parseInt(inp.value, 10);
          this.sendDebounced(`stem:${k}`, "setStemGain", { trackId: st.trackId, stemKey: k, gainPct: v }, 0);
        });
      });
    }

    if (this.el.remoteBlocksRow) {
      const blocks = this.app.catalog?.blocks || [];
      this.el.remoteBlocksRow.innerHTML = blocks
        .map(
          (b) => `<button type="button" class="remote-blk-btn${Number(st.blockId) === b.id ? " active" : ""}" data-r-blk="${b.id}">B${b.id}</button>`
        )
        .join("");
      this.el.remoteBlocksRow.querySelectorAll("[data-r-blk]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.sendCommand("selectBlock", { blockId: parseInt(btn.dataset.rBlk, 10), autoPlay: true });
        });
      });
    }

    if (this.el.remoteInterludesRow) {
      const plans = this.app.catalog?.interludePlan || [];
      if (this.el.remoteInterludesWrap) {
        this.el.remoteInterludesWrap.classList.toggle("hidden", !plans.length);
      }
      this.el.remoteInterludesRow.innerHTML = plans
        .map((p) => {
          const activeInt =
            st.interludeReady?.nextBlockId === p.afterBlock + 1 ||
            st.activeInterludeTargetBlockId === p.afterBlock + 1;
          return `<button type="button" class="remote-blk-btn${activeInt ? " active" : ""}" data-r-intafter="${p.afterBlock}">Int. B${p.afterBlock}→${p.afterBlock + 1}</button>`;
        })
        .join("");
      this.el.remoteInterludesRow.querySelectorAll("[data-r-intafter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.sendCommand("triggerInterlude", { afterBlock: parseInt(btn.dataset.rIntafter, 10) });
        });
      });
    }

    if (this.el.remoteQueueList) {
      const qTerm = this.remoteQueueSearch;
      let qIds = Array.isArray(st.queue) ? [...st.queue] : [];
      if (qTerm) {
        const curBlk = this.app.catalog?.blocks?.find((b) => b.id === Number(st.blockId));
        const extraIds = (curBlk?.trackIds || []).filter((id) => id !== st.trackId && !qIds.includes(id));
        qIds = [...qIds, ...extraIds].filter((id) => {
          const t = dj?.trackById?.get(id);
          return t && `${t.title} ${t.artist} ${t.role || ""}`.toLowerCase().includes(qTerm);
        });
      }
      qIds = qIds.slice(0, 15);
      if (!qIds.length) {
        this.el.remoteQueueList.innerHTML = `<p class="remote-q-empty">${qTerm ? "Sin coincidencias en este bloque." : "Último tema del bloque en curso."}</p>`;
      } else {
        const origQueue = Array.isArray(st.queue) ? st.queue : [];
        this.el.remoteQueueList.innerHTML = qIds
          .map((id) => {
            const qt = dj?.trackById?.get(id);
            if (!qt) return "";
            const isNext = origQueue[0] === id;
            return `
              <div class="remote-q-row">
                <div class="remote-q-meta">
                  <strong>${isNext ? "Sigue · " : ""}${escapeHtml(qt.title)}</strong>
                  <span>${escapeHtml(qt.artist || "—")}</span>
                </div>
                <div class="remote-q-acts">
                  ${!isNext ? `<button type="button" class="tool-chip" data-r-promote="${escapeHtml(qt.id)}">Siguiente</button>` : ""}
                  <button type="button" class="tool-chip is-play" data-r-play="${escapeHtml(qt.id)}">Sonar</button>
                </div>
              </div>`;
          })
          .join("");

        this.el.remoteQueueList.querySelectorAll("[data-r-promote]").forEach((b) => {
          b.addEventListener("click", () => this.sendCommand("promoteNext", { trackId: b.dataset.rPromote }));
        });
        this.el.remoteQueueList.querySelectorAll("[data-r-play]").forEach((b) => {
          b.addEventListener("click", () => this.sendCommand("selectTrack", { trackId: b.dataset.rPlay, autoPlay: true }));
        });
      }
    }
  }

  updateLiveBar() {
    if (!this.el.liveBar) return;
    const active = this.role !== "none" && Boolean(this.roomCode);
    this.el.liveBar.classList.toggle("hidden", !active);
    this.el.btnTopSync?.classList.toggle("is-sync-on", active);
    this.el.syncDot?.classList.toggle("hidden", !active);

    if (!active) return;
    if (this.el.liveBarRoom) this.el.liveBarRoom.textContent = `Sala ${this.roomCode}`;
    if (this.el.liveBarText) {
      if (this.role === "host") {
        this.el.liveBarText.textContent = "Transmitiendo desde la cabina";
      } else if (this.role === "admin") {
        const t = this.remoteState?.trackTitle ? ` · ${this.remoteState.trackTitle}` : "";
        this.el.liveBarText.textContent = `Control remoto exclusivo${t}`;
      } else {
        const t = this.remoteState?.trackTitle ? ` · ${this.remoteState.trackTitle}` : "";
        this.el.liveBarText.textContent = `Siguiendo letra en vivo${t}`;
      }
    }
    this.el.btnOpenRemotePanel?.classList.toggle("hidden", this.role !== "admin");
  }

  updateAllUI() {
    const isHost = this.role === "host";
    document.body.classList.toggle("audience-follow-mode", this.role === "audience");
    this.el.hostIdleBox?.classList.toggle("hidden", isHost);
    this.el.hostActiveBox?.classList.toggle("hidden", !isHost);

    if (isHost) {
      if (this.el.hostRoomDisplay) this.el.hostRoomDisplay.textContent = this.roomCode;
      if (this.el.hostControlInput) this.el.hostControlInput.value = "";
      if (this.el.hostTransportBadge) {
        this.el.hostTransportBadge.textContent =
          this.transport === "lan" ? "Red Wi-Fi Local (sin internet)" : "Nube global (Internet / 4G-5G)";
      }
      if (this.el.qrAudienceCanvas) {
        drawQrToCanvas(this.el.qrAudienceCanvas, this.getAudienceShareUrl(), { size: 172, quiet: 4 });
      }
      if (this.el.qrAdminCanvas) {
        drawQrToCanvas(this.el.qrAdminCanvas, this.getAdminShareUrl(), { size: 172, quiet: 4 });
      }
    }

    this.setStatus(this.el.audStatus, "", false);
    this.setStatus(this.el.admStatus, "", false);
    this.updateLiveBar();
  }

  clearTimers() {
    clearTimeout(this._hostPushTimer);
    clearInterval(this._hostCmdTimer);
    clearInterval(this._pollTimer);
    clearInterval(this._adminUiTimer);
    clearTimeout(this._seekTimer);
    for (const tid of this._stemTimers.values()) clearTimeout(tid);
    this._stemTimers.clear();
    this._hostPushTimer = null;
    this._hostCmdTimer = null;
    this._pollTimer = null;
    this._adminUiTimer = null;
  }

  async stopSession(silent = false) {
    const wasHost = this.role === "host";
    const oldRoom = this.roomCode;
    const oldTok = this.hostToken;
    const oldBase = this.baseUrl;

    this.clearTimers();
    this.role = "none";
    this.roomCode = "";
    this.adminPin = "";
    this.hostToken = "";
    this.remoteState = null;
    this.remoteVoteCounts = {};
    this._lastAutoTrackId = null;
    this._lastAdminSig = "";
    try {
      sessionStorage.removeItem(STORAGE_HOST_KEY);
    } catch {}

    this.closeRemotePanel();
    this.app.voteUI?.renderAudience(null, {});
    this.updateAllUI();

    if (wasHost && oldRoom && oldTok && oldBase) {
      this.fetchJson(
        `${oldBase}/api/sync/room?room=${encodeURIComponent(oldRoom)}&hostToken=${encodeURIComponent(oldTok)}`,
        { method: "DELETE" }
      ).catch(() => {});
    }
    if (!silent) {
      this.app.showToast("Sincronización desconectada");
    }
  }
}
