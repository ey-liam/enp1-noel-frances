import { escapeHtml } from "./ui-practice.js?v=14";

const RING_CIRCUMFERENCE = 2 * Math.PI * 22;

export class VoteUI {
  constructor(app) {
    this.app = app;
    this.el = {
      modal: document.getElementById("vote-modal"),
      ringFg: document.getElementById("vote-ring-fg"),
      secondsTxt: document.getElementById("vote-seconds-txt"),
      grid: document.getElementById("vote-grid"),
      btnChooseNow: document.getElementById("btn-vote-now"),
    };

    this.el.btnChooseNow.addEventListener("click", () => {
      this.app.dj.resolveVote(true);
    });
  }

  render() {
    const dj = this.app.dj;
    this.el.modal.classList.toggle("hidden", !dj.voteOpen);
    if (!dj.voteOpen) return;

    const total = Math.max(1, dj.voteSeconds);
    const rem = Math.max(0, dj.voteRemaining);
    this.el.secondsTxt.textContent = String(rem);
    if (this.el.ringFg) {
      this.el.ringFg.style.strokeDasharray = `${RING_CIRCUMFERENCE.toFixed(2)}`;
      const offset = RING_CIRCUMFERENCE * (1 - rem / total);
      this.el.ringFg.style.strokeDashoffset = `${offset.toFixed(2)}`;
    }

    const existing = this.el.grid.querySelectorAll(".vote-card");
    const sameSet =
      existing.length === dj.voteCandidates.length &&
      dj.voteCandidates.every((c, i) => existing[i]?.dataset.tid === c.track.id);

    if (sameSet) {
      dj.voteCandidates.forEach((c, i) => {
        const badge = existing[i].querySelector(".vote-count");
        if (badge && badge.textContent !== String(c.votes)) {
          badge.textContent = String(c.votes);
          existing[i].classList.remove("vote-pop");
          void existing[i].offsetWidth;
          existing[i].classList.add("vote-pop");
        }
      });
      return;
    }

    const frag = document.createDocumentFragment();
    dj.voteCandidates.forEach((c) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "vote-card";
      btn.dataset.tid = c.track.id;
      btn.innerHTML = `
        <img src="./${escapeHtml(c.track.cover)}" alt="" />
        <div class="vote-card-info">
          <span class="vote-compat">${escapeHtml(c.label)}</span>
          <strong>${escapeHtml(c.track.title)}</strong>
          <span class="vote-artist">${escapeHtml(c.track.artist)}</span>
        </div>
        <span class="vote-count">${c.votes}</span>
      `;
      btn.addEventListener("click", () => {
        dj.castVote(c.track.id);
      });
      frag.appendChild(btn);
    });
    this.el.grid.innerHTML = "";
    this.el.grid.appendChild(frag);
  }
}
