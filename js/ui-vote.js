import { escapeHtml } from "./ui-practice.js?v=46";

const RING_CIRCUMFERENCE = 2 * Math.PI * 22;

export class VoteUI {
  constructor(app) {
    this.app = app;
    this.el = {
      modal: document.getElementById("vote-modal"),
      ringFg: document.getElementById("vote-ring-fg"),
      secondsTxt: document.getElementById("vote-seconds-txt"),
      grid: document.getElementById("vote-grid"),
      status: document.getElementById("vote-audience-status"),
      btnChooseNow: document.getElementById("btn-vote-now"),
      btnClose: document.getElementById("btn-vote-close"),
      btnSongbook: document.getElementById("sb-btn-vote"),
      btnFullscreen: document.getElementById("fs-btn-vote"),
    };

    this._dismissedRound = "";
    this._launcherSig = "";

    this.el.btnChooseNow?.addEventListener("click", () => {
      if (this.app.sync?.role === "audience") return;
      this.app.dj.resolveVote(true);
    });

    this.el.btnClose?.addEventListener("click", () => {
      const roundId =
        this.app.sync?.role === "audience"
          ? this.app.sync?.remoteState?.voteRoundId
          : this.app.dj?.voteRoundId;
      this._dismissedRound = roundId || "current";
      this.el.modal?.classList.add("hidden");
      this.syncLaunchers();
    });

    [this.el.btnSongbook, this.el.btnFullscreen].forEach((btn) => {
      btn?.addEventListener("click", () => this.show());
    });
  }

  show() {
    const isAudience = this.app.sync?.role === "audience";
    const on = isAudience
      ? Boolean(this.app.sync?.remoteState?.voteOpen)
      : Boolean(this.app.dj?.voteOpen);
    if (!on) return;
    this._dismissedRound = "";
    this.render();
    this.el.modal?.classList.remove("hidden");
  }

  syncLaunchers() {
    const on = Boolean(
      this.app.dj?.voteOpen ||
        (this.app.sync?.role === "audience" && this.app.sync?.remoteState?.voteOpen)
    );
    const sig = on ? "1" : "0";
    if (sig === this._launcherSig) return;
    this._launcherSig = sig;
    this.el.btnSongbook?.classList.toggle("hidden", !on);
    this.el.btnFullscreen?.classList.toggle("hidden", !on);
  }

  setTimer(remaining, total) {
    const rem = Math.max(0, Number(remaining) || 0);
    const duration = Math.max(1, Number(total) || 1);
    if (this.el.secondsTxt) this.el.secondsTxt.textContent = String(Math.ceil(rem));
    if (this.el.ringFg) {
      this.el.ringFg.style.strokeDasharray = `${RING_CIRCUMFERENCE.toFixed(2)}`;
      this.el.ringFg.style.strokeDashoffset = `${(RING_CIRCUMFERENCE * (1 - rem / duration)).toFixed(2)}`;
    }
  }

  render() {
    if (this.app.sync?.role === "audience") {
      this.renderAudience();
      return;
    }

    const dj = this.app.dj;
    const isOpen = Boolean(dj.voteOpen && dj.voteCandidates.length);
    if (!dj.voteOpen) this._dismissedRound = "";
    const dismissed = Boolean(isOpen && this._dismissedRound && this._dismissedRound === dj.voteRoundId);
    this.syncLaunchers();
    this.el.modal?.classList.toggle("hidden", !isOpen || dismissed);
    this.el.modal?.classList.remove("is-audience");
    this.el.btnChooseNow?.classList.toggle("hidden", !isOpen);
    this.el.status?.classList.toggle("hidden", !isOpen);
    if (!isOpen) return;

    this.setTimer(dj.voteRemaining, dj.voteSeconds);
    if (this.el.status) {
      this.el.status.textContent = this.app.sync?.role === "host"
        ? "Los votos del público conectado aparecen aquí."
        : "Elige la siguiente canción.";
    }
    const hostControlled = this.app.sync?.role === "host";
    this.renderCards(
      dj.voteCandidates.map((candidate) => ({
        track: candidate.track,
        label: candidate.label,
        votes: candidate.votes,
        recommended: Boolean(candidate.recommended),
      })),
      {
        lockedTrackId: "",
        disabled: hostControlled,
        onChoose: (trackId) => dj.castVote(trackId),
      }
    );
  }

  renderAudience(state = this.app.sync?.remoteState, voteCounts = this.app.sync?.remoteVoteCounts || {}) {
    const roundId = state?.voteRoundId || "";
    const candidates = Array.isArray(state?.voteCandidates) ? state.voteCandidates : [];
    const isOpen = this.app.sync?.role === "audience" && Boolean(state?.voteOpen && roundId && candidates.length);
    if (!state?.voteOpen) this._dismissedRound = "";
    const dismissed = Boolean(isOpen && this._dismissedRound && this._dismissedRound === roundId);
    this.syncLaunchers();
    this.el.modal?.classList.toggle("hidden", !isOpen || dismissed);
    this.el.modal?.classList.toggle("is-audience", isOpen);
    this.el.btnChooseNow?.classList.add("hidden");
    this.el.status?.classList.toggle("hidden", !isOpen);
    if (!isOpen) return;

    this.setTimer(state.voteRemaining, state.voteSeconds);
    const lockedTrackId = this.app.sync.getSavedAudienceVote(roundId);
    if (this.el.status) {
      this.el.status.textContent = lockedTrackId
        ? "Tu voto quedó registrado. Espera a que termine la cuenta."
        : this.app.sync._pendingVoteRound === roundId
          ? "Registrando tu voto…"
          : "Elige una canción. Solo puedes votar una vez.";
    }

    const entries = candidates
      .map((candidate) => {
        const track = this.app.dj?.trackById?.get(candidate.trackId);
        if (!track) return null;
        return {
          track,
          label: candidate.label || "Opción del público",
          votes: Math.max(0, Number(voteCounts?.[candidate.trackId]) || 0),
          recommended: Boolean(candidate.recommended),
        };
      })
      .filter(Boolean);

    this.renderCards(entries, {
      lockedTrackId,
      disabled: Boolean(lockedTrackId) || this.app.sync._pendingVoteRound === roundId,
      onChoose: (trackId) => this.app.sync.castAudienceVote(trackId, roundId),
    });
  }

  renderCards(entries, { lockedTrackId = "", disabled = false, onChoose } = {}) {
    if (!this.el.grid) return;
    this._onChoose = onChoose;
    const existing = Array.from(this.el.grid.querySelectorAll(".vote-card"));
    const sameSet = existing.length === entries.length && entries.every((entry, i) => existing[i]?.dataset.tid === entry.track.id);

    if (sameSet) {
      entries.forEach((entry, i) => {
        const button = existing[i];
        const badge = button.querySelector(".vote-count");
        const count = String(entry.votes || 0);
        if (badge && badge.textContent !== count) {
          badge.textContent = count;
          button.classList.remove("vote-pop");
          void button.offsetWidth;
          button.classList.add("vote-pop");
        }
        button.disabled = disabled;
        button.classList.toggle("is-selected", button.dataset.tid === lockedTrackId);
        button.classList.toggle("is-recommended", Boolean(entry.recommended));
        button.setAttribute("aria-pressed", button.dataset.tid === lockedTrackId ? "true" : "false");
      });
      return;
    }

    const frag = document.createDocumentFragment();
    entries.forEach((entry) => {
      const track = entry.track;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `vote-card${entry.recommended ? " is-recommended" : ""}${track.id === lockedTrackId ? " is-selected" : ""}`;
      btn.dataset.tid = track.id;
      btn.disabled = disabled;
      btn.setAttribute("aria-pressed", track.id === lockedTrackId ? "true" : "false");
      btn.innerHTML = `
        ${entry.recommended ? '<span class="vote-rec-badge">★ Recomendada</span>' : ""}
        <img src="./${escapeHtml(track.cover || "assets/icons/icon-512.png?v=46")}" alt="" loading="lazy" />
        <div class="vote-card-info">
          <span class="vote-compat">${escapeHtml(entry.label || "")}</span>
          <strong>${escapeHtml(track.title || "Canción")}</strong>
          <span class="vote-artist">${escapeHtml(track.artist || "—")}</span>
        </div>
        <span class="vote-count">${Math.max(0, Number(entry.votes) || 0)}</span>
      `;
      btn.addEventListener("click", () => {
        if (!btn.disabled) this._onChoose?.(btn.dataset.tid);
      });
      frag.appendChild(btn);
    });
    this.el.grid.replaceChildren(frag);
  }
}
