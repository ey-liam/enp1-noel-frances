export function initSnowCanvas(canvas, getMotionState) {
  if (!canvas) return;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) return;

  const reducedMotion =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reducedMotion) return;

  // Pre-render the 6-branch crystal sprite once onto an offscreen canvas (avoids shadowBlur/stroke cost every frame)
  const SPRITE_SIZE = 48;
  const sprite = document.createElement("canvas");
  sprite.width = SPRITE_SIZE;
  sprite.height = SPRITE_SIZE;
  const sctx = sprite.getContext("2d");
  if (sctx) {
    sctx.translate(SPRITE_SIZE / 2, SPRITE_SIZE / 2);
    sctx.strokeStyle = "rgba(248, 252, 255, 0.96)";
    sctx.shadowColor = "rgba(26, 88, 148, 0.36)";
    sctx.shadowBlur = 4;
    sctx.lineWidth = 2.2;
    sctx.lineCap = "round";
    const rBase = 16;
    for (let i = 0; i < 6; i++) {
      sctx.rotate(Math.PI / 3);
      sctx.beginPath();
      sctx.moveTo(0, 0);
      sctx.lineTo(0, -rBase);
      const yB = -rBase * 0.58;
      const bSpan = rBase * 0.28;
      sctx.moveTo(0, yB);
      sctx.lineTo(-bSpan, yB - bSpan * 0.72);
      sctx.moveTo(0, yB);
      sctx.lineTo(bSpan, yB - bSpan * 0.72);
      sctx.stroke();
    }
  }

  let width = 0;
  let height = 0;
  let dpr = 1;
  let dots = [];
  let crystals = [];

  function makeDot(randomY = false) {
    return {
      x: Math.random() * width,
      y: randomY ? Math.random() * height : -10,
      r: 1.9 + Math.random() * 2.3,
      vy: 17 + Math.random() * 22,
      drift: 8 + Math.random() * 14,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.72 + Math.random() * 0.22,
    };
  }

  function makeCrystal(randomY = false) {
    return {
      x: Math.random() * width,
      y: randomY ? Math.random() * height : -20,
      r: 7 + Math.random() * 6.5,
      vy: 13 + Math.random() * 15,
      drift: 10 + Math.random() * 16,
      phase: Math.random() * Math.PI * 2,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() < 0.5 ? -1 : 1) * (0.22 + Math.random() * 0.45),
      alpha: 0.7 + Math.random() * 0.24,
    };
  }

  function drawCrystal(c, xDraw) {
    const drawSize = (c.r / 16) * SPRITE_SIZE;
    ctx2d.save();
    ctx2d.globalAlpha = c.alpha;
    ctx2d.translate(xDraw, c.y);
    ctx2d.rotate(c.rot);
    ctx2d.drawImage(sprite, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
    ctx2d.restore();
  }

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);

    const dotTarget = width <= 900 ? 30 : 48;
    const crystalTarget = width <= 900 ? 9 : 15;
    while (dots.length < dotTarget) dots.push(makeDot(true));
    if (dots.length > dotTarget) dots.length = dotTarget;
    while (crystals.length < crystalTarget) crystals.push(makeCrystal(true));
    if (crystals.length > crystalTarget) crystals.length = crystalTarget;
  }

  let lastTs = performance.now();
  let lastDrawTs = 0;

  function frame(ts) {
    if (document.hidden || document.body.classList.contains("has-fullscreen")) {
      lastTs = ts;
      requestAnimationFrame(frame);
      return;
    }

    // Throttle to ~30 fps on mobile/tablet to leave full headroom for audio & scrolling
    if (width <= 900 && ts - lastDrawTs < 32) {
      requestAnimationFrame(frame);
      return;
    }
    lastDrawTs = ts;

    const dt = Math.min(0.06, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;

    const ms = getMotionState ? getMotionState() : { bpm: 95, rate: 1, isPlaying: false };
    const bpmNum = (parseFloat(ms.bpm) || 95) * (ms.rate || 1);
    const playBoost = ms.isPlaying ? 1.0 + Math.min(0.85, bpmNum / 180) : 0.78;

    ctx2d.clearRect(0, 0, width, height);

    ctx2d.fillStyle = "rgba(248, 252, 255, 0.9)";
    for (let i = 0; i < dots.length; i++) {
      const f = dots[i];
      f.y += f.vy * playBoost * dt;
      f.phase += dt * 0.85;
      const xDraw = f.x + Math.sin(f.phase) * f.drift;
      if (f.y > height + 10) {
        dots[i] = makeDot(false);
        continue;
      }
      ctx2d.globalAlpha = f.alpha;
      ctx2d.beginPath();
      ctx2d.arc(xDraw, f.y, f.r, 0, Math.PI * 2);
      ctx2d.fill();
    }
    ctx2d.globalAlpha = 1;

    for (let i = 0; i < crystals.length; i++) {
      const c = crystals[i];
      c.y += c.vy * playBoost * dt;
      c.phase += dt * 0.72;
      c.rot += c.rotSpeed * dt;
      const xDraw = c.x + Math.sin(c.phase) * c.drift;
      if (c.y > height + 20) {
        crystals[i] = makeCrystal(false);
        continue;
      }
      drawCrystal(c, xDraw);
    }

    requestAnimationFrame(frame);
  }

  resize();
  window.addEventListener("resize", resize);
  requestAnimationFrame(frame);
}
