export function initSnowCanvas(canvas, getMotionState) {
  if (!canvas) return;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) return;

  const reducedMotion =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reducedMotion) return;

  let width = 0;
  let height = 0;
  let dpr = 1;
  let dots = [];
  let crystals = [];

  function makeDot(randomY = false) {
    return {
      x: Math.random() * width,
      y: randomY ? Math.random() * height : -10,
      r: 2.0 + Math.random() * 2.5,
      vy: 17 + Math.random() * 22,
      drift: 8 + Math.random() * 14,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.78 + Math.random() * 0.2,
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
      alpha: 0.74 + Math.random() * 0.24,
    };
  }

  function drawCrystal(c, xDraw) {
    ctx2d.save();
    ctx2d.translate(xDraw, c.y);
    ctx2d.rotate(c.rot);
    ctx2d.strokeStyle = `rgba(248, 252, 255, ${c.alpha.toFixed(2)})`;
    ctx2d.shadowColor = "rgba(26, 88, 148, 0.42)";
    ctx2d.shadowBlur = 5;
    ctx2d.lineWidth = 1.75;
    ctx2d.lineCap = "round";

    for (let i = 0; i < 6; i++) {
      ctx2d.rotate(Math.PI / 3);
      ctx2d.beginPath();
      ctx2d.moveTo(0, 0);
      ctx2d.lineTo(0, -c.r);
      const yB = -c.r * 0.58;
      const bSpan = c.r * 0.28;
      ctx2d.moveTo(0, yB);
      ctx2d.lineTo(-bSpan, yB - bSpan * 0.72);
      ctx2d.moveTo(0, yB);
      ctx2d.lineTo(bSpan, yB - bSpan * 0.72);
      ctx2d.stroke();
    }
    ctx2d.restore();
  }

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);

    const dotTarget = width <= 880 ? 36 : 56;
    const crystalTarget = width <= 880 ? 11 : 17;
    while (dots.length < dotTarget) dots.push(makeDot(true));
    if (dots.length > dotTarget) dots.length = dotTarget;
    while (crystals.length < crystalTarget) crystals.push(makeCrystal(true));
    if (crystals.length > crystalTarget) crystals.length = crystalTarget;
  }

  let lastTs = performance.now();
  function frame(ts) {
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;

    if (document.hidden) {
      ctx2d.clearRect(0, 0, width, height);
      requestAnimationFrame(frame);
      return;
    }

    const ms = getMotionState ? getMotionState() : { bpm: 95, rate: 1, isPlaying: false };
    const bpmNum = (parseFloat(ms.bpm) || 95) * (ms.rate || 1);
    const playBoost = ms.isPlaying ? 1.0 + Math.min(0.85, bpmNum / 180) : 0.78;

    ctx2d.clearRect(0, 0, width, height);
    ctx2d.save();
    ctx2d.shadowColor = "rgba(28, 92, 152, 0.4)";
    ctx2d.shadowBlur = 5;
    for (let i = 0; i < dots.length; i++) {
      const f = dots[i];
      f.y += f.vy * playBoost * dt;
      f.phase += dt * 0.85;
      const xDraw = f.x + Math.sin(f.phase) * f.drift;
      if (f.y > height + 10) {
        dots[i] = makeDot(false);
        continue;
      }
      ctx2d.fillStyle = `rgba(248, 252, 255, ${f.alpha.toFixed(2)})`;
      ctx2d.beginPath();
      ctx2d.arc(xDraw, f.y, f.r, 0, Math.PI * 2);
      ctx2d.fill();
    }
    ctx2d.restore();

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
