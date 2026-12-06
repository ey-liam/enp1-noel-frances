import { isAndroidDevice } from "./engine.js?v=34";

export function initSnowCanvas(canvas, getMotionState) {
  if (!canvas) return;
  const ctx2d = canvas.getContext("2d", { alpha: true });
  if (!ctx2d) return;

  const reducedMotion =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reducedMotion) return;

  // Pre-render the snow dot once onto an offscreen sprite (avoids arc/fill paths each frame)
  const dotSprite = document.createElement("canvas");
  dotSprite.width = 12;
  dotSprite.height = 12;
  const dctx = dotSprite.getContext("2d");
  if (dctx) {
    dctx.fillStyle = "rgba(248, 252, 255, 0.94)";
    dctx.beginPath();
    dctx.arc(6, 6, 4.4, 0, Math.PI * 2);
    dctx.fill();
  }

  // Pre-render the 6-branch crystal sprite once onto an offscreen canvas
  const SPRITE_SIZE = 44;
  const sprite = document.createElement("canvas");
  sprite.width = SPRITE_SIZE;
  sprite.height = SPRITE_SIZE;
  const sctx = sprite.getContext("2d");
  if (sctx) {
    sctx.translate(SPRITE_SIZE / 2, SPRITE_SIZE / 2);
    sctx.strokeStyle = "rgba(248, 252, 255, 0.96)";
    sctx.shadowColor = "rgba(26, 88, 148, 0.32)";
    sctx.shadowBlur = 3;
    sctx.lineWidth = 2.1;
    sctx.lineCap = "round";
    const rBase = 15;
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

  // Pre-render an ice-blue 4-point sparkle with soft bloom halo
  const sparkleSprite = document.createElement("canvas");
  sparkleSprite.width = 36;
  sparkleSprite.height = 36;
  const spCtx = sparkleSprite.getContext("2d");
  if (spCtx) {
    const mid = 18;
    const rad = spCtx.createRadialGradient(mid, mid, 0, mid, mid, 16);
    rad.addColorStop(0, "rgba(255, 255, 255, 0.95)");
    rad.addColorStop(0.28, "rgba(182, 228, 255, 0.55)");
    rad.addColorStop(1, "rgba(125, 211, 252, 0)");
    spCtx.fillStyle = rad;
    spCtx.beginPath();
    spCtx.arc(mid, mid, 16, 0, Math.PI * 2);
    spCtx.fill();

    spCtx.fillStyle = "rgba(255, 255, 255, 0.98)";
    spCtx.beginPath();
    spCtx.moveTo(mid, 3);
    spCtx.quadraticCurveTo(mid + 1.5, mid - 1.5, 33, mid);
    spCtx.quadraticCurveTo(mid + 1.5, mid + 1.5, mid, 33);
    spCtx.quadraticCurveTo(mid - 1.5, mid + 1.5, 3, mid);
    spCtx.quadraticCurveTo(mid - 1.5, mid - 1.5, mid, 3);
    spCtx.closePath();
    spCtx.fill();
  }

  let width = 0;
  let height = 0;
  let dots = [];
  let crystals = [];
  let sparkles = [];
  let rafId = null;

  function makeSparkle() {
    return {
      x: Math.random() * width,
      y: Math.random() * height,
      size: 10 + Math.random() * 14,
      phase: Math.random() * Math.PI * 2,
      speed: 1.2 + Math.random() * 1.4,
    };
  }

  function makeDot(randomY = false) {
    return {
      x: Math.random() * width,
      y: randomY ? Math.random() * height : -10,
      r: 2.0 + Math.random() * 2.2,
      vy: 17 + Math.random() * 21,
      drift: 8 + Math.random() * 14,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.72 + Math.random() * 0.22,
    };
  }

  function makeCrystal(randomY = false) {
    return {
      x: Math.random() * width,
      y: randomY ? Math.random() * height : -20,
      r: 7 + Math.random() * 6,
      vy: 13 + Math.random() * 15,
      drift: 10 + Math.random() * 15,
      phase: Math.random() * Math.PI * 2,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() < 0.5 ? -1 : 1) * (0.22 + Math.random() * 0.42),
      alpha: 0.68 + Math.random() * 0.24,
    };
  }

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    // 1x backing store cuts pixel fill by 75% on Retina screens while soft flakes stay crisp
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    ctx2d.setTransform(1, 0, 0, 1, 0, 0);

    const mobile = width <= 900;
    const dotTarget = isAndroidDevice ? 8 : mobile ? 14 : 28;
    const crystalTarget = isAndroidDevice ? 3 : mobile ? 5 : 10;
    const sparkleTarget = isAndroidDevice ? 4 : mobile ? 7 : 15;
    while (dots.length < dotTarget) dots.push(makeDot(true));
    if (dots.length > dotTarget) dots.length = dotTarget;
    while (crystals.length < crystalTarget) crystals.push(makeCrystal(true));
    if (crystals.length > crystalTarget) crystals.length = crystalTarget;
    while (sparkles.length < sparkleTarget) sparkles.push(makeSparkle());
    if (sparkles.length > sparkleTarget) sparkles.length = sparkleTarget;
  }

  let lastTs = performance.now();
  let lastDrawTs = 0;
  const guideModalEl = document.getElementById("guide-modal");
  const metaModalEl = document.getElementById("meta-modal");

  function isSnowPaused() {
    if (document.body.classList.contains("has-fullscreen")) return true;
    if (guideModalEl && !guideModalEl.classList.contains("hidden")) return true;
    if (metaModalEl && !metaModalEl.classList.contains("hidden")) return true;
    return false;
  }

  function scheduleNext() {
    if (rafId !== null || document.hidden) return;
    rafId = requestAnimationFrame(frame);
  }

  function frame(ts) {
    rafId = null;
    if (document.hidden) return;

    if (isSnowPaused()) {
      lastTs = ts;
      lastDrawTs = ts;
      setTimeout(scheduleNext, 220);
      return;
    }

    const minStepMs = isAndroidDevice ? 76 : width <= 900 ? 55 : 42;
    if (ts - lastDrawTs < minStepMs) {
      scheduleNext();
      return;
    }

    const ms = getMotionState ? getMotionState() : { bpm: 95, rate: 1, isPlaying: false };
    if (isAndroidDevice && ms.isPlaying) {
      ctx2d.clearRect(0, 0, width, height);
      lastTs = ts;
      lastDrawTs = ts;
      setTimeout(scheduleNext, 350);
      return;
    }
    lastDrawTs = ts;

    const dt = Math.min(0.08, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    const bpmNum = (parseFloat(ms.bpm) || 95) * (ms.rate || 1);
    const playBoost = ms.isPlaying ? 1.0 + Math.min(0.85, bpmNum / 180) : 0.78;

    ctx2d.clearRect(0, 0, width, height);

    for (let i = 0; i < dots.length; i++) {
      const f = dots[i];
      f.y += f.vy * playBoost * dt;
      f.phase += dt * 0.85;
      const xDraw = f.x + Math.sin(f.phase) * f.drift;
      if (f.y > height + 10) {
        dots[i] = makeDot(false);
        continue;
      }
      const dSize = f.r * 2.4;
      ctx2d.globalAlpha = f.alpha;
      ctx2d.drawImage(dotSprite, xDraw - dSize * 0.5, f.y - dSize * 0.5, dSize, dSize);
    }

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
      const drawSize = (c.r / 15) * SPRITE_SIZE;
      ctx2d.save();
      ctx2d.globalAlpha = c.alpha;
      ctx2d.translate(xDraw, c.y);
      ctx2d.rotate(c.rot);
      ctx2d.drawImage(sprite, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      ctx2d.restore();
    }

    for (let i = 0; i < sparkles.length; i++) {
      const sp = sparkles[i];
      sp.phase += dt * sp.speed;
      const pulse = Math.max(0, Math.sin(sp.phase));
      const twinkleAlpha = pulse * pulse * 0.78;
      if (twinkleAlpha < 0.04) continue;
      const sz = sp.size * (0.75 + 0.35 * pulse);
      ctx2d.globalAlpha = twinkleAlpha;
      ctx2d.drawImage(sparkleSprite, sp.x - sz * 0.5, sp.y - sz * 0.5, sz, sz);
    }
    ctx2d.globalAlpha = 1;

    scheduleNext();
  }

  resize();
  window.addEventListener("resize", resize, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      lastTs = performance.now();
      scheduleNext();
    }
  });
  scheduleNext();
}
