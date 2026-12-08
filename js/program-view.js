import { escapeHtml, fmtTime } from "./ui-practice.js?v=44";

export function buildInterludePlanMap(catalog) {
  const byAfter = new Map();
  const byId = new Map();
  for (const p of catalog?.interludePlan || []) {
    const ab = Number(p.afterBlock);
    byAfter.set(ab, p.interludeId);
    if (!byId.has(p.interludeId)) byId.set(p.interludeId, []);
    byId.get(p.interludeId).push(ab);
  }
  return { byAfter, byId };
}

export function getInterludeKicker(afterBlock) {
  if (Array.isArray(afterBlock)) {
    if (!afterBlock.length) return "Intermedio opcional";
    if (afterBlock.length === 1) return getInterludeKicker(afterBlock[0]);
    return `Intermedio tras Bloques ${afterBlock.join(" y ")}`;
  }
  if (!afterBlock) return "Intermedio opcional";
  const nextLbl =
    afterBlock === 5
      ? "Bloque 6"
      : afterBlock === 6
        ? "Cierre Final"
        : `Bloque ${afterBlock + 1}`;
  return `Intermedio ${afterBlock} · Bloque ${afterBlock} → ${nextLbl}`;
}

function createChevronSvg() {
  return `<svg class="prog-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;
}

function attachSafeImgFallback(rootEl) {
  rootEl.querySelectorAll("img").forEach((img) => {
    img.addEventListener(
      "error",
      () => {
        img.style.opacity = "0.22";
      },
      { once: true }
    );
  });
}

function createItemButton(t, opts, { isInterludeCard = false, kicker = "" } = {}) {
  const { variant, selectedTrackId, playingTrackId, isPlaying, onSelectTrack } = opts;
  const isSelected = t.id === selectedTrackId;
  const isNowPlaying = t.id === playingTrackId && Boolean(isPlaying);
  const btn = document.createElement("button");
  btn.type = "button";
  btn.dataset.tid = t.id;
  btn.style.setProperty("--row-accent", t.accent || "#286ba6");

  if (variant === "songbook") {
    btn.className = `sb-item${isInterludeCard ? " prog-int-item" : ""}${isSelected ? " active" : ""}`;
    const metaRight = t.lrc ? fmtTime(t.duration) : `Instrumental · ${fmtTime(t.duration)}`;
    const badgeTag =
      t.kind === "interlude"
        ? kicker || "Intermedio"
        : `B${t.block} · #${t.order}`;
    btn.innerHTML = `
      <img src="./${escapeHtml(t.cover)}" alt="" width="40" height="40" loading="lazy" decoding="async" />
      <div class="sb-item-text">
        ${isInterludeCard ? `<span class="prog-int-kicker">${escapeHtml(badgeTag)}</span>` : ""}
        <div class="sb-item-title-row">
          <strong>${escapeHtml(t.title)}</strong>
          ${isNowPlaying ? '<span class="eq-bars" aria-hidden="true"><span></span><span></span><span></span></span>' : ""}
        </div>
        <span>${escapeHtml(isInterludeCard ? `${t.artist || "Intermedio"} · ${metaRight}` : `${badgeTag} · ${t.artist || "—"} · ${metaRight}`)}</span>
      </div>
    `;
  } else {
    btn.className = `track-row${isInterludeCard ? " prog-int-item" : ""}${isSelected ? " active" : ""}`;
    const badgeTxt = t.kind === "interlude" ? "INT" : `#${t.order}`;
    btn.innerHTML = `
      <img class="track-thumb" src="./${escapeHtml(t.cover)}" alt="" width="42" height="42" loading="lazy" decoding="async" />
      <div class="track-info">
        ${isInterludeCard ? `<span class="prog-int-kicker">${escapeHtml(kicker || "Intermedio")}</span>` : ""}
        <div class="track-title-line">
          <span class="track-num">${badgeTxt}</span>
          <span class="track-name">${escapeHtml(t.title)}</span>
          ${isNowPlaying ? '<span class="eq-bars" aria-hidden="true"><span></span><span></span><span></span></span>' : ""}
        </div>
        <div class="track-sub">${escapeHtml(t.artist || "—")} · ${escapeHtml(t.role || "")}</div>
      </div>
      <span class="track-dur">${fmtTime(t.duration)}</span>
    `;
  }

  attachSafeImgFallback(btn);
  btn.addEventListener("click", () => onSelectTrack?.(t));
  return btn;
}

function createFoldBlock({ foldKey, pillText, pillDance, title, tracks, isOpen, opts }) {
  const { selectedTrackId, playingTrackId, onToggleFold } = opts;
  const hasActiveInside = tracks.some((t) => t.id === selectedTrackId || t.id === playingTrackId);
  const fold = document.createElement("section");
  fold.className = `prog-fold${isOpen ? " is-open" : ""}`;
  fold.dataset.foldBlock = String(foldKey);

  const hdrBtn = document.createElement("button");
  hdrBtn.type = "button";
  hdrBtn.className = "prog-fold-btn";
  hdrBtn.dataset.fold = String(foldKey);
  hdrBtn.setAttribute("aria-expanded", isOpen ? "true" : "false");
  hdrBtn.innerHTML = `
    <div class="prog-fold-left">
      <span class="prog-blk-pill${pillDance ? " is-dance" : ""}">${escapeHtml(pillText)}</span>
      <div class="prog-fold-text">
        <div class="prog-fold-title-row">
          <strong>${escapeHtml(title)}</strong>
          ${hasActiveInside ? '<span class="prog-here-tag">Activo</span>' : ""}
        </div>
        <span class="prog-fold-sub">${tracks.length} ${tracks.length === 1 ? "tema" : "temas"} · ${isOpen ? "Toca para ocultar" : "Toca para desplegar"}</span>
      </div>
    </div>
    ${createChevronSvg()}
  `;
  hdrBtn.addEventListener("click", () => onToggleFold?.(String(foldKey)));
  fold.appendChild(hdrBtn);

  // Lazy DOM mount: only mount rows & lazy covers when expanded
  if (isOpen) {
    const body = document.createElement("div");
    body.className = "prog-fold-body";
    for (const t of tracks) {
      body.appendChild(createItemButton(t, opts));
    }
    fold.appendChild(body);
  }
  return fold;
}

export function renderStructuredProgram(container, opts) {
  const {
    catalog,
    filterBlock = "all",
    searchQuery = "",
    expandedBlocks = new Set(),
  } = opts;
  if (!container || !catalog) return { visibleCount: 0, totalCount: 0 };

  const trackById = new Map();
  for (const t of catalog.tracks || []) trackById.set(t.id, t);
  for (const it of catalog.interludes || []) trackById.set(it.id, it);

  const { byAfter, byId: afterByIntId } = buildInterludePlanMap(catalog);
  const totalCount = (catalog.tracks?.length || 0) + (catalog.interludes?.length || 0);
  const q = String(searchQuery || "").trim().toLowerCase();
  const frag = document.createDocumentFragment();
  let visibleCount = 0;

  if (filterBlock === "all" && !q) {
    for (const blk of catalog.blocks || []) {
      const blkTracks = blk.trackIds.map((id) => trackById.get(id)).filter(Boolean);
      visibleCount += blkTracks.length;
      const isDanceFold = blk.id === 4 || blk.id === 6;

      if (isDanceFold) {
        const foldKey = String(blk.id);
        const isOpen = expandedBlocks.has(foldKey);
        const pillText = blk.id === 6 ? "Bloque 6 · Baile" : "Bloque 4 · Baile";
        frag.appendChild(
          createFoldBlock({
            foldKey,
            pillText,
            pillDance: true,
            title: blk.title,
            tracks: blkTracks,
            isOpen,
            opts,
          })
        );
      } else {
        const group = document.createElement("section");
        group.className = "prog-group";
        group.dataset.progBlock = String(blk.id);
        const roleTag = blk.id === 7 ? "Final" : blk.id === 5 ? "Villancicos" : "Programa";
        const hdr = document.createElement("div");
        hdr.className = "prog-group-hdr";
        hdr.innerHTML = `
          <span class="prog-blk-pill">Bloque ${blk.id}</span>
          <strong class="prog-blk-title">${escapeHtml(blk.title)}</strong>
          <span class="prog-blk-meta">${roleTag} · ${blkTracks.length}</span>
        `;
        group.appendChild(hdr);

        const body = document.createElement("div");
        body.className = "prog-group-body";
        for (const t of blkTracks) {
          body.appendChild(createItemButton(t, opts));
        }
        group.appendChild(body);
        frag.appendChild(group);
      }

      // Explicit Intermedio card separating this block from the next
      const intId = byAfter.get(blk.id);
      const intTrack = intId ? trackById.get(intId) : null;
      if (intTrack) {
        visibleCount += 1;
        const wrap = document.createElement("div");
        wrap.className = "prog-interlude-wrap";
        wrap.dataset.intAfter = String(blk.id);
        wrap.appendChild(
          createItemButton(intTrack, opts, {
            isInterludeCard: true,
            kicker: getInterludeKicker(blk.id),
          })
        );
        frag.appendChild(wrap);
      }
    }

    const extraInts = (catalog.interludes || []).filter((it) => !afterByIntId.has(it.id));
    if (extraInts.length) {
      visibleCount += extraInts.length;
      frag.appendChild(
        createFoldBlock({
          foldKey: "int-extra",
          pillText: "Cabina",
          pillDance: false,
          title: "Otros intermedios disponibles",
          tracks: extraInts,
          isOpen: expandedBlocks.has("int-extra"),
          opts,
        })
      );
    }
  } else if (filterBlock === "int") {
    const ints = (catalog.interludes || []).filter((t) => {
      if (!q) return true;
      const hay = `${t.title} ${t.artist} ${t.role} ${t.blockTitle}`.toLowerCase();
      return hay.includes(q);
    });
    visibleCount = ints.length;
    if (!ints.length) {
      container.innerHTML = `<div class="queue-empty">Sin coincidencias en intermedios</div>`;
      return { visibleCount: 0, totalCount };
    }
    const group = document.createElement("section");
    group.className = "prog-group";
    group.innerHTML = `
      <div class="prog-group-hdr">
        <span class="prog-blk-pill">Intermedios</span>
        <strong class="prog-blk-title">Transiciones entre bloques</strong>
        <span class="prog-blk-meta">${ints.length}</span>
      </div>
    `;
    const body = document.createElement("div");
    body.className = "prog-group-body";
    for (const it of ints) {
      const afterBlk = afterByIntId.get(it.id);
      body.appendChild(
        createItemButton(it, opts, {
          isInterludeCard: true,
          kicker: getInterludeKicker(afterBlk),
        })
      );
    }
    group.appendChild(body);
    frag.appendChild(group);
  } else {
    const allItems = [...(catalog.tracks || []), ...(filterBlock === "all" ? catalog.interludes || [] : [])];
    const items = allItems.filter((t) => {
      if (filterBlock !== "all" && String(t.block) !== String(filterBlock)) return false;
      if (q) {
        const hay = `${t.title} ${t.artist} ${t.role} ${t.blockTitle}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    visibleCount = items.length;
    if (!items.length) {
      container.innerHTML = `<div class="queue-empty">Sin coincidencias</div>`;
      return { visibleCount: 0, totalCount };
    }

    const grouped = new Map();
    for (const t of items) {
      const key = t.kind === "interlude" ? "int" : String(t.block);
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(t);
    }

    for (const [key, list] of grouped.entries()) {
      const group = document.createElement("section");
      group.className = "prog-group";
      const isInt = key === "int";
      const blkObj = !isInt ? (catalog.blocks || []).find((b) => String(b.id) === key) : null;
      const pill = isInt ? "Intermedios" : `Bloque ${key}`;
      const title = isInt ? "Intermedios musicales" : blkObj?.title || list[0].blockTitle;
      const hdr = document.createElement("div");
      hdr.className = "prog-group-hdr";
      hdr.innerHTML = `
        <span class="prog-blk-pill${key === "4" || key === "6" ? " is-dance" : ""}">${escapeHtml(pill)}</span>
        <strong class="prog-blk-title">${escapeHtml(title)}</strong>
        <span class="prog-blk-meta">${list.length}</span>
      `;
      group.appendChild(hdr);

      const body = document.createElement("div");
      body.className = "prog-group-body";
      for (const t of list) {
        const afterBlk = t.kind === "interlude" ? afterByIntId.get(t.id) : null;
        body.appendChild(
          createItemButton(t, opts, {
            isInterludeCard: t.kind === "interlude",
            kicker: t.kind === "interlude" ? getInterludeKicker(afterBlk) : "",
          })
        );
      }
      group.appendChild(body);
      frag.appendChild(group);
    }
  }

  container.innerHTML = "";
  container.appendChild(frag);
  return { visibleCount, totalCount };
}
