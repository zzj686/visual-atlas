/* 动效卡演示（Canvas，3–5 秒循环） + 风格卡示例（内联 SVG，占位示意） */
(function () {
  "use strict";

  /* ============ 通用 ============ */
  const W = 511, H = 170;

  /* ---- 主题色板：从 CSS 变量取，切主题时由 themes.js 调 ATLAS_REFRESH_PALETTE 失效 ---- */
  const FALLBACK = {
    c1: "#7C8EA6", c2: "#C4B3A4", c3: "#D3C49B", c4: "#8FA396",
    plate: "#EBE7DC", plateInk: "#3B3E44", plateLine: "rgba(180,174,160,.55)",
    plateSeam: "rgba(150,144,130,.4)", plateShade: "60,60,60",
    dot: "#FBFAF7", dotStroke: "rgba(124,142,166,.55)",
    halfBg: "#F1F5FF", halfSun: "#2F6BEB", halfMid: "#9DB8F6",
    sun: "#C0483C", green: "#2E7358", blue2: "#35597F", figure: "#3F4348",
    mediaTop: "#F7F5F0", mediaBottom: "#EFECE4"
  };
  let PAL = null;
  function palette() {
    if (PAL) return PAL;
    const cs = getComputedStyle(document.documentElement);
    const g = (n, k) => (cs.getPropertyValue(n) || "").trim() || FALLBACK[k];
    PAL = {
      c1: g("--chart-1", "c1"), c2: g("--chart-2", "c2"), c3: g("--chart-3", "c3"), c4: g("--chart-4", "c4"),
      plate: g("--plate", "plate"), plateInk: g("--plate-ink", "plateInk"),
      plateLine: g("--plate-line", "plateLine"), plateSeam: g("--plate-seam", "plateSeam"),
      plateShade: (cs.getPropertyValue("--plate-shade") || "").trim() || FALLBACK.plateShade,
      dot: g("--dot", "dot"), dotStroke: g("--dot-stroke", "dotStroke"),
      halfBg: g("--half-bg", "halfBg"), halfSun: g("--half-sun", "halfSun"), halfMid: g("--half-mid", "halfMid"),
      sun: g("--s1", "sun"), green: g("--s2", "green"), blue2: g("--s3", "blue2"),
      figure: g("--figure", "figure"),
      mediaTop: g("--media-from", "mediaTop"), mediaBottom: g("--media-to", "mediaBottom")
    };
    return PAL;
  }
  window.ATLAS_REFRESH_PALETTE = () => { PAL = null; };

  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const easeOutCubic = p => 1 - Math.pow(1 - p, 3);
  const easeInCubic = p => p * p * p;
  const backOut = (p, s = 2.6) => 1 + (s + 1) * Math.pow(p - 1, 3) + s * Math.pow(p - 1, 2);

  function fit(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * dpr));
    const h = Math.max(1, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(w / W, 0, 0, h / H, 0, 0);
    return ctx;
  }

  const registry = [];   // 所有演示实例 {canvas, draw, t0, paused}
  let globalPaused = false;

  function mount(canvas, draw, cycle) {
    const inst = {
      canvas,
      draw,
      cycle,
      t0: performance.now() / 1000,
      visible: true,
      get paused() { return globalPaused || !this.visible; }
    };
    registry.push(inst);
    const t = () => performance.now() / 1000 - inst.t0;
    const loop = () => {
      if (!inst.canvas.isConnected) {
        // 卡片刻在 innerHTML 里先于插入 DOM 挂载：等一帧再画；
        // 只有「曾经挂上又被移除」才回收循环（重渲染 / 搜索过滤后）
        if (inst.wasConnected) {
          cancelAnimationFrame(inst.raf);
          const k = registry.indexOf(inst);
          if (k >= 0) registry.splice(k, 1);
          return;
        }
        inst.raf = requestAnimationFrame(loop);
        return;
      }
      inst.wasConnected = true;
      considerFit(inst);
      if (!inst.paused) draw(inst.ctx, t() % cycle, t());
      inst.raf = requestAnimationFrame(loop);
    };
    inst.loop = loop;
    loop();
    return inst;
  }

  // 尺寸变化时才重新取 ctx
  const sizeCache = new WeakMap();
  function considerFit(inst) {
    const r = inst.canvas.getBoundingClientRect();
    const key = Math.round(r.width) + "x" + Math.round(r.height);
    if (sizeCache.get(inst.canvas) !== key) {
      sizeCache.set(inst.canvas, key);
      inst.ctx = fit(inst.canvas);
    }
  }

  /* ============ 1. 交错动画 #002 ============ */
  const STAGGER = { heights: [52, 84, 68, 112, 92, 136, 158], bw: 44, gap: 20, baseY: 140 };

  function drawStagger(ctx, T) {
    const P = palette();
    const hues = [P.c1, P.c2, P.c3, P.c4];
    ctx.clearRect(0, 0, W, H);
    // 基线
    ctx.fillStyle = P.dotStroke;
    ctx.globalAlpha = 0.5;
    ctx.fillRect(38, STAGGER.baseY, W - 76, 1);
    ctx.globalAlpha = 1;

    const total = STAGGER.heights.length * STAGGER.bw + (STAGGER.heights.length - 1) * STAGGER.gap;
    const x0 = (W - total) / 2;

    STAGGER.heights.forEach((h, i) => {
      const t0 = 0.02 + 0.12 * i;
      // 生长
      let grow = 0;
      if (T >= t0) grow = backOut(clamp((T - t0) / 0.45));
      const shrink = 1;   // 样卡里不做退场，保证任何时刻都有画面

      const bh = Math.max(0, h * grow * shrink);
      const x = x0 + i * (STAGGER.bw + STAGGER.gap);
      if (bh > 0.5) {
        ctx.fillStyle = hues[i % hues.length];
        roundRect(ctx, x, STAGGER.baseY - bh, STAGGER.bw, bh, 5);
        ctx.fill();
      }

      // 白点弹簧
      const ts = t0 + 0.34;
      if (T >= ts) {
        const tt = T - ts;
        const spring = 1 - Math.exp(-7 * tt) * Math.cos(16 * tt);
        const dotFade = 1;
        const dy = STAGGER.baseY - h * grow - 16 - (1 - spring) * 26;
        ctx.globalAlpha = clamp(dotFade);
        ctx.beginPath();
        ctx.arc(x + STAGGER.bw / 2, Math.min(dy, STAGGER.baseY - 8), 6.5, 0, Math.PI * 2);
        ctx.fillStyle = P.dot;
        ctx.fill();
        ctx.strokeStyle = P.dotStroke;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    });
  }

  function roundRect(ctx, x, y, w, h, r) {
    if (h < r * 2) r = Math.max(0, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* ============ 2. 翻牌显示 #255 ============ */
  const SF = {
    words: ["TOKYO 09:30", "PARIS 11:05", "SEOUL 13:40", "TOKYO 09:30"],
    times: [0.5, 2.0, 3.5, 5.0],
    tw: 34, th: 54, gap: 4, flip: 0.09, stagger: 0.045,
    charset: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:"
  };

  function drawSplitFlap(ctx, T) {
    ctx.clearRect(0, 0, W, H);
    const n = SF.words[0].length;
    const total = n * SF.tw + (n - 1) * SF.gap;
    const x0 = (W - total) / 2;
    const y0 = (H - SF.th) / 2;

    let curIdx = 0;
    for (let k = 0; k < SF.times.length; k++) if (T >= SF.times[k]) curIdx = k;
    const prev = SF.words[Math.max(0, curIdx - 1)];
    const next = SF.words[curIdx];
    const changeAt = SF.times[curIdx];

    for (let i = 0; i < n; i++) {
      const x = x0 + i * (SF.tw + SF.gap);
      const a = prev[i], b = next[i];
      const start = changeAt + i * SF.stagger;
      const changed = a !== b && T >= start;
      const seed = (i * 37 + curIdx * 53) % 5;
      const flips = changed ? 3 + seed : 0;                 // 3–5 次
      const totalDur = flips * SF.flip;
      const el = changed ? T - start : 0;

      let shown = changed ? a : b;
      let f = -1;
      if (changed) {
        if (el >= totalDur) {
          shown = b;
        } else {
          const k = Math.floor(el / SF.flip);
          f = (el % SF.flip) / SF.flip;
          shown = k >= flips - 1 ? b : SF.charset[(i * 7 + k * 13 + curIdx * 5) % SF.charset.length];
        }
      }

      drawTile(ctx, x, y0, shown, a, b, f, changed && el < totalDur);
    }
  }

  function drawTile(ctx, x, y, shown, prevChar, nextChar, f, flipping) {
    const P = palette();
    const w = SF.tw, h = SF.th, mid = h / 2;

    // 牌面
    ctx.fillStyle = P.plate;
    roundRect(ctx, x, y, w, h, 5);
    ctx.fill();
    ctx.strokeStyle = P.plateLine;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = P.plateInk;
    ctx.font = "600 26px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (!flipping) {
      ctx.fillText(shown, x + w / 2, y + mid);
    } else if (f < 0.5) {
      // 上半页向下折
      const s = 1 - f * 2;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, mid);
      ctx.clip();
      ctx.translate(0, y + mid);
      ctx.scale(1, Math.max(0.02, s));
      ctx.translate(0, -(y + mid));
      ctx.fillText(prevChar, x + w / 2, y + mid);
      ctx.restore();
      // 下半页仍是旧字
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y + mid, w, mid);
      ctx.clip();
      ctx.fillText(prevChar, x + w / 2, y + mid);
      ctx.restore();
      ctx.fillStyle = `rgba(${P.plateShade},${0.28 * (1 - s)})`;
      ctx.fillRect(x, y, w, mid);
    } else {
      // 上半页已翻到新字
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, mid);
      ctx.clip();
      ctx.fillText(nextChar, x + w / 2, y + mid);
      ctx.restore();
      // 下半页向下展开
      const s = (f - 0.5) * 2;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y + mid, w, mid);
      ctx.clip();
      ctx.translate(0, y + mid);
      ctx.scale(1, Math.max(0.02, s));
      ctx.translate(0, -(y + mid));
      ctx.fillText(nextChar, x + w / 2, y + mid);
      ctx.restore();
      ctx.fillStyle = `rgba(${P.plateShade},${0.22 * (1 - s)})`;
      ctx.fillRect(x, y + mid, w, mid);
    }

    // 中缝
    ctx.fillStyle = P.plateSeam;
    ctx.fillRect(x, y + mid - 0.5, w, 1);
  }

  /* ============ 3. 半色调 #263 ============ */
  const HALF = { step: 8 };

  function drawHalftone(ctx, T, absT) {
    return drawHalftone2(ctx, absT);
  }
  function drawHalftone2(ctx, absT) {
    const P = palette();
    const a = (2 * Math.PI * absT) / 4.7;
    ctx.fillStyle = P.halfBg;
    ctx.fillRect(0, 0, W, H);

    const cx = 360 + 20 * Math.sin(a);
    const cy = 70 - 10 * Math.cos(a);

    for (let y = 4; y < H; y += HALF.step) {
      for (let x = 4; x < W; x += HALF.step) {
        const dx = x - cx, dy = y - cy;
        const bSun = clamp(1.15 - Math.sqrt(dx * dx + dy * dy) / 78, 0, 0.62);

        const lineY = 118 + 12 * Math.sin(0.028 * x - a) + 6 * Math.sin(0.06 * x + 2 * a);
        const bWave = y > lineY ? clamp((y - lineY) / 40) : 0;

        // 左边缘淡出
        const edge = x < 250 ? clamp((x - 170) / 80) : 1;
        const b = Math.max(bSun, bWave) * edge;
        if (b <= 0.02) continue;

        const r = 8 * 0.42 * Math.sqrt(b);
        const overlap = bSun > 0.05 && bWave > 0.05;
        ctx.fillStyle = overlap ? P.halfSun : bSun > 0.05 ? P.halfSun : P.halfMid;
        ctx.globalAlpha = overlap ? 0.45 : 0.85;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  /* ============ 风格卡示例图（SVG 占位示意，非原片；颜色走 CSS 变量以跟随主题） ============ */
  const sv = (n, fallback) => `var(${n}, ${fallback})`;

  const SVG = {
    technicolor: () => `
<svg viewBox="0 0 511 170" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="tcSky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${sv("--still-bg-1", "#F3D9BE")}"/><stop offset="1" stop-color="${sv("--still-bg-2", "#E7C6A4")}"/>
    </linearGradient>
    <filter id="tcGrain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" result="n"/>
      <feColorMatrix in="n" type="saturate" values="0"/><feComponentTransfer><feFuncA type="linear" slope="0.16"/></feComponentTransfer></filter>
  </defs>
  <rect width="511" height="170" fill="url(#tcSky)"/>
  <g style="mix-blend-mode:var(--still-blend, multiply)">
    <circle cx="205" cy="118" r="74" fill="${sv("--s1", "#C0483C")}" opacity=".72"/>
    <circle cx="300" cy="104" r="64" fill="${sv("--s2", "#2E7358")}" opacity=".62"/>
    <circle cx="258" cy="46" r="52" fill="${sv("--s3", "#35597F")}" opacity=".58"/>
  </g>
  <g fill="none" stroke="${sv("--figure", "#3A2E28")}" stroke-opacity=".45" stroke-width="1.2">
    <path d="M0 158 H511"/>
  </g>
  <g fill="${sv("--figure", "#2C2E33")}" opacity=".55">
    <rect x="20" y="18" width="96" height="12" rx="6"/>
    <rect x="20" y="38" width="60" height="8" rx="4"/>
  </g>
  <rect width="511" height="170" filter="url(#tcGrain)" opacity=".55"/>
  <rect width="511" height="170" fill="none" stroke="${sv("--figure", "#2C2E33")}" stroke-opacity=".08"/>
</svg>`,

    dollyzoom: () => {
      let rects = "";
      for (let i = 0; i < 9; i++) {
        const k = 1 - i * 0.098;
        const w = 460 * k, h = 152 * k;
        rects += `<rect x="${(511 - w) / 2}" y="${(170 - h) / 2}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="none" stroke="${sv("--line-strong", "#7C8EA6")}" stroke-opacity="${(0.14 + i * 0.055).toFixed(2)}" stroke-width="1.1"/>`;
      }
      return `<svg viewBox="0 0 511 170" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
  <defs><linearGradient id="dz" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${sv("--still-bg-1", "#F6F3EC")}"/><stop offset="1" stop-color="${sv("--still-bg-2", "#E4E1D6")}"/></linearGradient></defs>
  <rect width="511" height="170" fill="url(#dz)"/>
  ${rects}
  <g stroke="${sv("--s2", "#B9AE9C")}" stroke-opacity=".5" stroke-width="1">
    <path d="M0 170 L255 84 M511 170 L255 84 M0 0 L255 84 M511 0 L255 84"/>
  </g>
  <rect x="243" y="62" width="24" height="44" rx="11" fill="${sv("--figure", "#3F4348")}" opacity=".82"/>
  <circle cx="255" cy="56" r="9" fill="${sv("--figure", "#3F4348")}" opacity=".82"/>
  <g stroke="${sv("--s2", "#8FA396")}" stroke-opacity=".55" stroke-width="1.2" stroke-dasharray="3 4">
    <circle cx="255" cy="84" r="86" fill="none"/><circle cx="255" cy="84" r="112" fill="none"/>
  </g>
</svg>`;
    },

    bullettime: () => {      let cams = "";
      for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * Math.PI * 2;
        const rx = 150, ry = 58;
        const x = 255 + rx * Math.cos(ang), y = 96 + ry * Math.sin(ang);
        cams += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(2.4 + 1.6 * (Math.sin(ang) + 1) / 2).toFixed(1)}" fill="${sv("--chart-1", "#7C8EA6")}" opacity="${(0.35 + 0.5 * (Math.sin(ang) + 1) / 2).toFixed(2)}"/>`;
      }
      let drops = "";
      for (let i = 0; i < 26; i++) {
        const ang = (i * 137.5 * Math.PI) / 180;
        const rr = 24 + (i % 7) * 13;
        const x = 255 + rr * Math.cos(ang) * 1.5, y = 96 + rr * Math.sin(ang) * 0.72;
        drops += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(1 + (i % 3) * 0.8).toFixed(1)}" fill="${sv("--chart-2", "#C4B3A4")}" opacity=".7"/>`;
      }
      return `<svg viewBox="0 0 511 170" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
  <defs><radialGradient id="bt" cx="50%" cy="55%" r="70%">
    <stop offset="0" stop-color="${sv("--still-bg-1", "#FBFAF6")}"/><stop offset="1" stop-color="${sv("--still-bg-2", "#E6E3D9")}"/></radialGradient></defs>
  <rect width="511" height="170" fill="url(#bt)"/>
  <ellipse cx="255" cy="96" rx="152" ry="60" fill="none" stroke="${sv("--line-strong", "#B7B2A4")}" stroke-opacity=".45" stroke-dasharray="2 5"/>
  ${cams}
  <g stroke="${sv("--s2", "#8FA396")}" stroke-opacity=".35" stroke-width="1" fill="none">
    <path d="M120 120 Q255 60 390 120"/>
  </g>
  <rect x="243" y="60" width="24" height="46" rx="11" fill="${sv("--figure", "#3F4348")}" opacity=".85"/>
  <circle cx="255" cy="54" r="9" fill="${sv("--figure", "#3F4348")}" opacity=".85"/>
  ${drops}
  <rect width="511" height="170" fill="none" stroke="${sv("--figure", "#2C2E33")}" stroke-opacity=".06"/>
</svg>`;
    },

    /* 荷兰角：地平线歪 15°，人物居中但仍直立 —— 占位示意 */
    dutch: () => `
<svg viewBox="0 0 511 170" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
  <defs><linearGradient id="dh" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="${sv("--still-bg-1", "#EFEDE4")}"/><stop offset="1" stop-color="${sv("--still-bg-2", "#D9D4C6")}"/></linearGradient></defs>
  <rect width="511" height="170" fill="url(#dh)"/>
  <g transform="rotate(-15 255 85)">
    <line x1="-40" y1="112" x2="560" y2="112" stroke="${sv("--line-strong", "#A9A495")}" stroke-width="1.4"/>
    <g stroke="${sv("--line-strong", "#A9A495")}" stroke-width="1" opacity=".55">
      <line x1="60" y1="112" x2="60" y2="52"/><line x1="60" y1="52" x2="106" y2="52"/>
      <line x1="420" y1="112" x2="420" y2="70"/><line x1="420" y1="70" x2="470" y2="70"/>
      <line x1="150" y1="112" x2="150" y2="86"/><line x1="340" y1="112" x2="340" y2="94"/>
    </g>
    <rect x="-40" y="112" width="600" height="80" fill="${sv("--still-bg-2", "#CFC9B9")}" opacity=".55"/>
  </g>
  <g transform="rotate(2 255 96)">
    <rect x="243" y="58" width="24" height="48" rx="11" fill="${sv("--figure", "#3F4348")}" opacity=".88"/>
    <circle cx="255" cy="50" r="9.5" fill="${sv("--figure", "#3F4348")}" opacity=".88"/>
  </g>
  <g fill="none" stroke="${sv("--figure", "#3F4348")}" stroke-opacity=".18" stroke-dasharray="4 6">
    <line x1="255" y1="8" x2="255" y2="162"/>
  </g>
  <rect width="511" height="170" fill="none" stroke="${sv("--figure", "#2C2E33")}" stroke-opacity=".07"/>
</svg>`
  };

  /* ============ 对外接口 ============ */
  /* 给混搭台用：暴露原始绘制函数（不含挂载），抽取器会喂它一个记录用 ctx */
  window.ATLAS_DRAW = {
    stagger: (ctx, T) => drawStagger(ctx, T),
    splitflap: (ctx, T) => drawSplitFlap(ctx, T),
    halftone: (ctx, T, abs) => drawHalftone2(ctx, abs),
    cycles: { stagger: 2.35, splitflap: 9.4, halftone: 4.7 }
  };

  window.ATLAS_DEMOS = {
    stagger: (canvas) => mount(canvas, drawStagger, 2.35),
    splitflap: (canvas) => mount(canvas, drawSplitFlap, 9.4),
    halftone: (canvas) => mount(canvas, (ctx, T, abs) => drawHalftone2(ctx, abs), 4.7),
    still: (kind) => (SVG[kind] ? SVG[kind]() : "")
  };

  window.ATLAS_PLAYBACK = {
    setPaused(v) { globalPaused = v; },
    isPaused: () => globalPaused,
    setVisible(canvas, v) {
      registry.forEach(i => { if (i.canvas === canvas) i.visible = v; });
    }
  };

  // 只播视口内的卡
  window.ATLAS_OBSERVE = function (canvas) {
    if (!("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => window.ATLAS_PLAYBACK.setVisible(e.target, e.isIntersecting));
    }, { rootMargin: "80px" });
    io.observe(canvas);
  };
})();