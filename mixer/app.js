/* 混搭台 · 逻辑
   流程：抽取（骨架）→ token（风格）→ 合并（A×B）→ 渲染 → 打分排序 → 存库 */
(function () {
  "use strict";

  const X = window.ATLAS_EXTRACT;
  const RD = window.ATLAS_RENDER;

  const MOTIONS = [
    { id: "m002", zh: "交错动画", en: "Stagger", demo: "stagger", cycle: 2.35, steps: 56 },
    { id: "m255", zh: "翻牌显示", en: "Split-flap", demo: "splitflap", cycle: 9.4, steps: 72 },
    { id: "m263", zh: "半色调", en: "Halftone", demo: "halftone", cycle: 4.7, steps: 30 }
  ];
  const STYLES = window.ATLAS_TOKENS.styles;
  const W = 511, H = 170;

  /* 真骨架（阶段 1 产物）：索引在 sk/index.js，轨道按包懒加载（sk/pack-*.js）。
     没有索引文件时退回上面 3 条手写示例，页面不至于打不开。 */
  const REAL = (window.ATLAS_SKELETONS_INDEX && window.ATLAS_SKELETONS_INDEX.list) || null;
  const SK_PACKS = window.ATLAS_SK_PACKS = window.ATLAS_SK_PACKS || {};
  const loaded = new Set();
  if (REAL && REAL.length) {
    MOTIONS.length = 0;
    REAL.forEach(r => MOTIONS.push({ ...r, demo: r.id, steps: 48 }));
  }
  let onPackLoaded = null;
  function ensurePack(pack) {
    if (!pack || loaded.has(pack)) return Promise.resolve(false);
    loaded.add(pack);
    return new Promise(res => {
      const s = document.createElement("script");
      s.src = "sk/pack-" + pack + ".js";
      s.onload = () => {
        const map = SK_PACKS[pack] || {};
        Object.keys(map).forEach(id => { SK[id] = map[id]; });
        if (onPackLoaded) onPackLoaded(pack);
        res(true);
      };
      s.onerror = () => { res(false); };
      document.head.appendChild(s);
    });
  }

  const state = {
    motion: MOTIONS[0],
    A: STYLES[0],
    B: STYLES[6],
    locks: { motion: false, A: false, B: false },
    candidates: [],
    sel: 0,
    paused: false,
    weights: { contrast: 30, harmony: 35, affinity: 25, fresh: 10 },
    history: [],
    saved: [],
    banned: [],        // 被禁止的配方："motion|A|B"
    real: true         // true=原版渲染（跑原站 canvas 代码）；false=换色示意（按骨架重画）
  };

  const SK = {};          // demo -> skeleton
  const parsed = { n: 0, total: MOTIONS.length };

  /* ================= 颜色/评分小工具 ================= */
  const hex2rgb = h => {
    let s = String(h).replace("#", "");
    if (s.length === 3) s = s.split("").map(c => c + c).join("");
    const n = parseInt(s, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  };
  const lum = h => {
    const { r, g, b } = hex2rgb(h);
    const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const contrast = (a, b) => {
    const la = lum(a), lb = lum(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  };
  const hue = h => {
    const { r, g, b } = hex2rgb(h);
    const R = r / 255, G = g / 255, B = b / 255;
    const mx = Math.max(R, G, B), mn = Math.min(R, G, B), d = mx - mn;
    if (d < 1e-6) return 0;
    let x;
    if (mx === R) x = ((G - B) / d) % 6;
    else if (mx === G) x = (B - R) / d + 2;
    else x = (R - G) / d + 4;
    return (x * 60 + 360) % 360;
  };
  const hueDist = (a, b) => { const d = Math.abs(hue(a) - hue(b)); return Math.min(d, 360 - d); };
  const sat = h => {
    const { r, g, b } = hex2rgb(h);
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    return mx === 0 ? 0 : (mx - mn) / mx;
  };
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

  /* ================= 风格合并（A × B） ================= */
  function mixTokens(A, B, r) {
    if (!B) return { ...A, mergedFrom: [A.id] };
    const t = r == null ? 0.4 : r;
    const acc = [];
    [A.palette.accent[0], B.palette.accent[0], A.palette.accent[1], B.palette.accent[1],
      A.palette.accent[2], B.palette.accent[2]].forEach(c => { if (c && acc.indexOf(c) < 0) acc.push(c); });
    return {
      id: A.id + "+" + B.id,
      zh: A.zh + " × " + B.zh,
      en: (A.en || "") + " × " + (B.en || ""),
      mergedFrom: [A.id, B.id],
      mix: t,
      palette: {
        bg: A.palette.bg,
        surface: RD.mixHex(A.palette.surface, B.palette.surface, t),
        ink: contrast(A.palette.ink, A.palette.bg) >= contrast(B.palette.ink, B.palette.bg) ? A.palette.ink : B.palette.ink,
        line: RD.mixHex(A.palette.line, B.palette.line, t),
        accent: acc.slice(0, 4)
      },
      light: {
        glow: Math.max(A.light.glow, B.light.glow),
        vignette: (A.light.vignette + B.light.vignette) / 2,
        key: (A.light.key + B.light.key) / 2
      },
      texture: {
        grain: Math.max(A.texture.grain, B.texture.grain),
        grid: A.texture.grid || B.texture.grid,
        scanline: Math.max(A.texture.scanline, B.texture.scanline)
      },
      type: A.type,
      affinity: { tempo: A.affinity.tempo, prefers: [...new Set([...A.affinity.prefers, ...B.affinity.prefers])] }
    };
  }

  /* ================= 打分 ================= */
  function scoreMotion(motion, tk) {
    const c = contrast(tk.palette.ink, tk.palette.bg);
    // 对比度 7–14 最好，过低糊、过高刺
    const con = 1 - clamp(Math.abs(c - 10) / 10);
    // 亲和：风格声明的偏好里有没有这个动效
    const hit = tk.affinity.prefers.indexOf(motion.demo) >= 0 ? 1 : 0.35;
    const tempo = (tk.affinity.tempo === "fast" && motion.cycle < 3.2) ||
      (tk.affinity.tempo === "slow" && motion.cycle >= 3.2) ? 1 : 0.6;
    return { con, aff: hit * 0.7 + tempo * 0.3 };
  }

  function scorePair(A, B) {
    if (!B) return { har: 0.5, note: "单风格" };
    const hd = hueDist(A.palette.accent[0], B.palette.accent[0]);
    // 色相 25°–140° 之间最舒服：太近糊成一片，太远打架
    let har = 1 - clamp(Math.abs(hd - 75) / 75);
    const dl = Math.abs(lum(A.palette.bg) - lum(B.palette.bg));
    har = har * 0.75 + clamp(dl * 2.2) * 0.25;
    // 材质互斥：玻璃 + 焦片 这类不搭
    const bad = (A.cat === "material" && B.cat === "material");
    if (bad) har *= 0.6;
    return { har, note: `色相差 ${Math.round(hd)}°` };
  }

  function scoreCombo(motion, A, B, recent) {
    const tk = mixTokens(A, B);
    const s1 = scoreMotion(motion, tk);
    const s2 = scorePair(A, B);
    // 新鲜度：跟最近存过的色相拉开
    let fresh = 1;
    if (recent && recent.length) {
      const d = Math.min(...recent.map(h => hueDist(h, tk.palette.accent[0])));
      fresh = clamp(d / 90);
    }
    const w = state.weights;
    const total = (s1.con * w.contrast + s2.har * w.harmony + s1.aff * w.affinity + fresh * w.fresh) / 100;
    let reason;
    if (s2.har > 0.62 && s1.aff > 0.7) reason = `节奏与配色的配合刚好：${s2.note}，色阶压得住`;
    else if (s2.har > 0.6) reason = `${s2.note}，两种主光不打架`;
    else if (s1.aff > 0.7) reason = `${motion.zh} 的节奏正配这套${A.zh}`;
    else reason = "随机落到这一组，先看看";
    return { score: total, reason, tk };
  }

  /* ================= 抽取 ================= */
  function runExtraction(done) {
    if (REAL) {
      parsed.n = parsed.total = MOTIONS.length;
      const sp = document.getElementById("st-parsed"); if (sp) sp.textContent = MOTIONS.length;
      const st = document.getElementById("st-total"); if (st) st.textContent = MOTIONS.length;
      ensurePack(state.motion && state.motion.pack).then(() => done());
      return;
    }
    let i = 0;
    const step = () => {
      if (i >= MOTIONS.length) { done(); return; }
      const m = MOTIONS[i];
      const fn = window.ATLAS_DRAW[m.demo];
      SK[m.demo] = X.extract((ctx, T, abs) => fn(ctx, T, abs), {
        W, H, cycle: m.cycle, steps: m.steps
      });
      i++;
      parsed.n = i;
      document.getElementById("st-parsed").textContent = i;
      setTimeout(step, 16);
    };
    step();
  }

  /* ================= 渲染 ================= */
  window.__dbg = () => ({ MOTIONS, state, SK, refresh, rollBatch, ensurePack, loaded: [...loaded] });
  /* 没加载轨道时的缩略图：用这条动效自己的原配色画一枚色卡，比空白强 */
  function drawSwatch(canvas, motion, tk) {
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 74, h = canvas.clientHeight || 42;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    const ctx = canvas.getContext("2d");
    const cols = (motion.colors || []).slice(0, 5).map(c => c.hex).filter(Boolean);
    const bgc = (motion.colors || []).find(c => c.role === "bg");
    ctx.fillStyle = bgc ? bgc.hex : "#111";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const n = Math.max(1, cols.length);
    const bw = canvas.width / n;
    cols.forEach((c, i) => {
      ctx.fillStyle = c;
      const bh = canvas.height * (0.35 + 0.5 * ((i * 37) % 7) / 7);
      ctx.fillRect(i * bw + bw * 0.12, canvas.height - bh, bw * 0.76, bh);
    });
  }

  function drawStill(canvas, motion, tk, tRatio, noLoad, forceToken, pair) {
    const sk = SK[motion.demo];
    if (!canvas) return;
    /* 原版包优先：骨架重画会把 path 画成半透明矩形、字换字体，看起来就是“重影+错位”。 */
    const PV = window.AtlasPackView;
    if (PV && state.real !== false && !forceToken) {
      const key = PV.keyOf(motion);
      if (key) {
        const pk = PV.get(key.pack);
        if (pk) {
          const cyc = pk.cycle || motion.cycle || 4;
          const u = tRatio == null ? PV.poster(pk, key.no) : cyc * tRatio;
          const layers = pair ? mixLayers(pk, key, pair.A, pair.B) : mixLayers(pk, key);
          if (PV.paint(canvas, pk, key.no, u, layers ? { layers } : null)) return;
        } else {
          // 包还没到：发起一次加载（按包去重），到了再把这张卡补画一帧
          PV.load(key.pack).then(p => { if (p && canvas.isConnected) drawStill(canvas, motion, tk, tRatio, true, null, pair); });
        }
      }
    }
    if (!sk) {
      drawSwatch(canvas, motion, tk);
      if (!noLoad) ensurePack(motion.pack).then(ok => { if (ok && canvas.isConnected) drawStill(canvas, motion, tk, tRatio, true, forceToken); });
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 74, h = canvas.clientHeight || 42;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    const ctx = canvas.getContext("2d");
    const SW = sk.W || W, SH = sk.H || H;
    ctx.save();
    ctx.setTransform((w * dpr) / SW, 0, 0, (h * dpr) / SH, 0, 0);
    RD.render(ctx, sk, tk, (sk.cycle || motion.cycle) * (tRatio == null ? 0.62 : tRatio), { dpr: 1 });
    ctx.restore();
  }

  let raf = null, t0 = performance.now(), tOff = 0;
  /* ================= 调色叠层 ================= */
  /* A 槽 = 主色映射（保留明度与结构，只换色相/饱和）；B 槽 = 同画面第二遍叠画，
     用 overlay / screen 之类混合模式压在 A 上 —— 这才是「混搭」看得见的东西。 */
  const layerCache = new Map();
  function mixLayers(pk, key, A, B) {
    const PV = window.AtlasPackView;
    if (!PV || !PV.mapFor || !pk || !key) return null;
    A = A || state.A; B = B || state.B;
    if (!A && !B) return null;
    const ck = [pk.id, key.no, A && A.id, B && B.id].join("|");
    if (layerCache.has(ck)) return layerCache.get(ck);
    const layers = [];
    if (A) layers.push({ map: PV.mapFor(pk, key.no, A.palette || {}), style: PV.styleOf ? PV.styleOf(A) : null });
    if (B && B !== A) {
      // A 是浅底就用正片叠底压一层质感，A 是深底就用 overlay 提亮，别把画面糊成一团
      const bgc = String((A.palette && A.palette.bg) || "#111111").replace("#", "");
      const full = bgc.length === 3 ? bgc[0] + bgc[0] + bgc[1] + bgc[1] + bgc[2] + bgc[2] : bgc;
      const r = parseInt(full.slice(0, 2), 16) / 255, g2 = parseInt(full.slice(2, 4), 16) / 255, b2 = parseInt(full.slice(4, 6), 16) / 255;
      const lightBg = 0.299 * r + 0.587 * g2 + 0.114 * b2 > 0.62;
      layers.push({
        map: PV.mapFor(pk, key.no, B.palette || {}, { hueShift: 24, satMix: 0.72 }),
        style: PV.styleOf ? PV.styleOf(B) : null,
        alpha: lightBg ? 0.38 : 0.46,
        comp: lightBg ? "multiply" : "overlay"
      });
    }
    layerCache.set(ck, layers);
    return layers;
  }

  function loop() {
    if (!state.paused) {
      const canvas = document.getElementById("stage"); if (!canvas) return;
      const sk = SK[state.motion.demo];
      const PV = window.AtlasPackView;
      const pk = (PV && state.real !== false) ? PV.get(state.motion.pack) : null;
      if (!pk && PV && state.real !== false) PV.load(state.motion.pack);
      if (!sk && !pk) ensurePack(state.motion.pack);
      const cyc0 = (pk && pk.cycle) || (sk && sk.cycle) || state.motion.cycle || 4;
      if (pk) {
        const key = PV.keyOf(state.motion);
        const t = ((performance.now() - t0) / 1000 + tOff) % cyc0;
        const layers = mixLayers(pk, key);
        if (PV.paint(canvas, pk, key.no, t, layers ? { layers } : null)) { raf = requestAnimationFrame(loop); return; }
      }
      if (sk) {
        const SW = sk.W || W, SH = sk.H || H;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
        }
        const ctx = canvas.getContext("2d");
        // 等比缩放 + 居中留边：骨架不会被拉变形
        const k = Math.min(canvas.width / SW, canvas.height / SH);
        const offX = (canvas.width - SW * k) / 2;
        const offY = (canvas.height - SH * k) / 2;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.setTransform(k, 0, 0, k, offX, offY);
        const tk = mixTokens(state.A, state.B);
        const cyc = sk.cycle || state.motion.cycle || 4;
        const t = ((performance.now() - t0) / 1000 + tOff) % cyc;
        RD.render(ctx, sk, tk, t, { dpr: 1 });
      }
    }
    raf = requestAnimationFrame(loop);
  }

  /* 暂停时改配色也得立刻看到效果：单帧重绘（不走 rAF） */
  function paintOnce() {
    const canvas = document.getElementById("stage"); if (!canvas) return;
    const PV = window.AtlasPackView;
    const sk = SK[state.motion.demo];
    const pk = (PV && state.real !== false) ? PV.get(state.motion.pack) : null;
    const cyc = (pk && pk.cycle) || (sk && sk.cycle) || state.motion.cycle || 4;
    // 暂停时就停在「最有代表性」的那一帧（poster），别停在出场/收场的小图标上
    const t = state.paused
      ? ((pk && PV.poster(pk, PV.keyOf(state.motion).no)) || cyc * 0.45)
      : ((performance.now() - t0) / 1000 + tOff) % cyc;
    if (pk) {
      const key = PV.keyOf(state.motion);
      const layers = mixLayers(pk, key);
      if (PV.paint(canvas, pk, key.no, t, layers ? { layers } : null)) return;
    }
    if (!sk) return;
    const SW = sk.W || W, SH = sk.H || H;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");
    const k = Math.min(canvas.width / SW, canvas.height / SH);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(k, 0, 0, k, (canvas.width - SW * k) / 2, (canvas.height - SH * k) / 2);
    RD.render(ctx, sk, mixTokens(state.A, state.B), t, { dpr: 1 });
  }

  /* ================= 界面 ================= */
  function el(tag, cls, txt) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }

  function renderMotionList() {
    const box = document.getElementById("list-motion"); if (!box) return;
    box.innerHTML = "";
    MOTIONS.forEach(m => {
      const it = el("div", "mitem" + (m === state.motion ? " on" : ""));
      const cv = el("canvas");
      const meta = el("div");
      meta.appendChild(el("b", null, m.zh));
      meta.appendChild(el("small", null, `${m.en} · ${m.cycle}s`));
      it.appendChild(cv);
      it.appendChild(meta);
      it.onclick = () => { pickMotion(m); };
      it.draggable = true;
      it.ondragstart = e => {
        e.dataTransfer.effectAllowed = "copy";
        e.dataTransfer.setData("text/atlas", JSON.stringify({ kind: "motion", id: m.id }));
        it.classList.add("dragging");
      };
      it.ondragend = () => it.classList.remove("dragging");
      box.appendChild(it);
      requestAnimationFrame(() => drawStill(cv, m, mixTokens(state.A, state.B), null, true));
    });
    onPackLoaded = pack => {
      if (MOTIONS.some(m => m.pack === pack && (m === state.motion || (state.candidates || []).some(c => c.motion === m)))) refresh();
    };
  }

  function renderStyleList() {
    const box = document.getElementById("list-style"); if (!box) return;
    box.innerHTML = "";
    STYLES.forEach(s => {
      const it = el("div", "mitem" + ((s === state.A || s === state.B) ? " on" : ""));
      const sw = el("div", "sw");
      [s.palette.bg, s.palette.surface, ...s.palette.accent.slice(0, 3)].forEach(c => {
        const i = el("i"); i.style.background = c; sw.appendChild(i);
      });
      const meta = el("div");
      meta.appendChild(el("b", null, s.zh || s.en || s.id));
      meta.appendChild(el("small", null, `${s.catLabel} · ${s.affinity.tempo}`));
      it.appendChild(sw);
      it.appendChild(meta);
      it.onclick = () => {
        // 点一下进 A 槽，再点同一张进 B 槽
        if (state.A !== s) { state.A = s; }
        else if (state.B !== s) { state.B = s; }
        else { state.A = s; state.B = null; }
        refresh();
      };
      it.draggable = true;
      it.ondragstart = e => {
        e.dataTransfer.effectAllowed = "copy";
        e.dataTransfer.setData("text/atlas", JSON.stringify({ kind: "style", id: s.id }));
        it.classList.add("dragging");
      };
      it.ondragend = () => it.classList.remove("dragging");
      box.appendChild(it);
    });
  }

  function renderSlots() {
    const box = document.getElementById("slots"); if (!box) return;
    box.innerHTML = "";
    const defs = [
      { key: "motion", label: "动效槽 · 骨架", name: state.motion.zh, sub: `${state.motion.en} · ${state.motion.cycle}s` },
      { key: "A", label: "风格 A · 底色", name: state.A.zh, sub: `${state.A.catLabel}` },
      { key: "B", label: "风格 B · 叠加", name: state.B ? state.B.zh : "（留空）", sub: state.B ? state.B.catLabel : "只用一个风格" }
    ];
    defs.forEach(d => {
      const s = el("div", "slot");
      s.dataset.key = d.key;
      s.appendChild(el("h5", null, d.label));
      s.appendChild(el("div", "nm", d.name));
      s.appendChild(el("div", "sub", d.sub));
      const row = el("div", "row");
      const lock = el("button", "icon-btn" + (state.locks[d.key] ? " on" : ""), "🔒");
      lock.title = "锁定，不参与随机";
      lock.onclick = () => { state.locks[d.key] = !state.locks[d.key]; renderSlots(); };
      const dice = el("button", "icon-btn", "🎲");
      dice.title = "只换这一个";
      dice.onclick = () => rollOne(d.key);
      row.appendChild(lock);
      row.appendChild(dice);
      if (d.key !== "motion") {
        const clr = el("button", "icon-btn", "✕");
        clr.title = "清空这一格";
        clr.onclick = () => {
          pushHistory();
          if (d.key === "A") { state.A = state.B || STYLES[0]; state.B = null; }
          else state.B = null;
          refresh();
        };
        row.appendChild(clr);
      }
      s.appendChild(row);

      /* 拖拽落点 */
      s.ondragover = e => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        s.classList.add("drop");
      };
      s.ondragleave = () => s.classList.remove("drop");
      s.ondrop = e => {
        e.preventDefault();
        s.classList.remove("drop");
        let payload = null;
        try { payload = JSON.parse(e.dataTransfer.getData("text/atlas") || "null"); } catch (err) { }
        if (!payload) return;
        dropInto(d.key, payload);
      };
      box.appendChild(s);
    });
    document.getElementById("stage-name").textContent =
      `${state.motion.zh} × ${state.A.zh}${state.B ? " × " + state.B.zh : ""}`;

    // 舞台按骨架自己的宽高比撑开，避免被 CSS 拉变形
    const skNow = SK[state.motion.id];
    const stageEl = document.querySelector(".stage");
    if (stageEl && skNow) {
      const boxW = stageEl.clientWidth || 900;
      const maxH = Math.round(Math.min(window.innerHeight * 0.42, boxW * skNow.H / skNow.W));
      stageEl.style.height = maxH + "px";
      stageEl.style.aspectRatio = "auto";
    }
  }

  function dropInto(key, payload) {
    pushHistory();
    if (payload.kind === "motion") {
      const m = MOTIONS.find(x => x.id === payload.id);
      if (!m) return;
      state.motion = m;
      if (key !== "motion") toast("动效只能进骨架槽，已放进去");
      refresh();
      return;
    }
    const s = STYLES.find(x => x.id === payload.id);
    if (!s) return;
    let target = key;
    if (target === "motion") target = state.B ? "A" : "A";   // 拖到骨架槽就默认进 A
    if (target === "A") {
      if (state.B === s) state.B = state.A === s ? null : state.B;
      state.A = s;
    } else {
      if (state.A === s) { if (state.B && state.B !== s) state.A = state.B; else state.A = s; }
      state.B = s;
      if (state.A === s) state.B = null;
    }
    refresh();
    toast(target === "A" ? `A 槽 ← ${s.zh}` : `B 槽 ← ${s.zh}`);
  }

  function renderReport() {
    const sk = SK[state.motion.demo];
    const m = state.motion;
    if (!sk) {
      /* 轨道还没加载：先显示索引里带的元信息，别让面板空着 */
      const c = document.getElementById("rp-conf");
      if (c) c.textContent = "置信度 " + (m.confidence || "—") + "（轨道待载）";
      const dl0 = document.getElementById("rp-stats");
      if (dl0) {
        dl0.innerHTML = "";
        [["几何轨道", m.nTracks != null ? m.nTracks : "—"], ["画布", `${m.W}×${m.H}`], ["周期", `${m.cycle}s`], ["来源包", m.pack]].forEach(([k, v]) => {
          dl0.appendChild(el("dt", null, k)); dl0.appendChild(el("dd", null, v));
        });
      }
      return;
    }
    const conf = (sk.report && sk.report.confidence) || m.confidence || "—";
    document.getElementById("rp-conf").textContent = "置信度 " + conf;
    const dl = document.getElementById("rp-stats"); if (!dl) return;
    dl.innerHTML = "";
    const st = sk.stats || {};
    const rows = [
      ["绘制指令", st.instructions != null ? st.instructions : "—"],
      ["几何轨道", st.tracks != null ? st.tracks : sk.tracks.length],
      ["形状 / 粒子", st.shapes != null ? st.shapes : "—"],
      ["色位", st.colors != null ? st.colors : (sk.colors || []).length],
      ["其中强调色", st.accents != null ? st.accents : "—"],
      ["裁剪丢弃", st.dropped != null ? st.dropped : "—"]
    ];
    rows.forEach(([k, v]) => {
      dl.appendChild(el("dt", null, k));
      dl.appendChild(el("dd", null, v));
    });
    const cb = document.getElementById("rp-colors"); if (!cb) return;
    cb.innerHTML = "";
    sk.colors.slice(0, 8).forEach(c => {
      const s = el("span");
      const i = el("i"); i.style.background = c.hex;
      s.appendChild(i);
      s.appendChild(document.createTextNode(c.role + (c.role === "accent" ? c.idx + 1 : "")));
      cb.appendChild(s);
    });
    const ul = document.getElementById("rp-lost"); if (!ul) return;
    ul.innerHTML = "";
    const lost = (sk.report && sk.report.lost) || m.lost || [];
    (lost.length ? lost : ["没有明显丢失"]).forEach(x => ul.appendChild(el("li", null, x)));
  }

  function renderCandidates() {
    const g = document.getElementById("dgrid"); if (!g) return;
    g.innerHTML = "";
    document.getElementById("dcount").textContent = `${state.candidates.length} / 8`;
    state.candidates.forEach((c, i) => {
      const card = el("div", "dcard" + (i === state.sel ? " sel" : ""));
      const cv = el("canvas");
      const cap = el("div", "cap");
      cap.appendChild(el("b", null, c.motion.zh));
      cap.appendChild(el("small", null, `${Math.round(c.score * 100)} 分 · ${c.A.zh.slice(0, 6)}${c.B ? "×" + c.B.zh.slice(0, 6) : ""}`));
      card.appendChild(cv);
      // 配色单独用色条表达：画布跑原版代码，颜色信息不含糊
      const pal = (c.tk && c.tk.palette) || {};
      const swb = el("div", "swb");
      [pal.bg, pal.surface, pal.line, ...(pal.accent || []).slice(0, 3)].forEach(col => {
        const i2 = document.createElement("i");
        if (col) i2.style.background = col;
        swb.appendChild(i2);
      });
      card.appendChild(swb);
      card.appendChild(cap);
      const row = el("div", "cbtns");
      const bSave = el("button", "mini save", "存库");
      bSave.title = "只把这一组存进库";
      bSave.onclick = e => { e.stopPropagation(); saveOne(i); };
      const bBan = el("button", "mini ban", "⛔ 禁止 ▾");
      bBan.title = "选择禁止范围：整组 / 只禁这个动效 / 只禁这套配色";
      bBan.onclick = e => { e.stopPropagation(); openBanMenu(e.currentTarget, i); };
      row.appendChild(bSave);
      row.appendChild(bBan);
      card.appendChild(row);
      card.onclick = () => { state.sel = i; applyCandidate(i); };
      g.appendChild(card);
      // 每张候选按它自己那套 A/B 配色渲染，光看画面就能分辨差异
      requestAnimationFrame(() => drawStill(cv, c.motion, c.tk, null, false, null, { A: c.A, B: c.B }));
    });
  }

  /* 禁止菜单 */
  function closeBanMenu() {
    const m = document.getElementById("banmenu");
    if (m) m.remove();
  }

  function openBanMenu(anchor, i) {
    closeBanMenu();
    const c = state.candidates[i];
    if (!c) return;
    const r = anchor.getBoundingClientRect();
    const menu = el("div", "banmenu");
    menu.id = "banmenu";
    const items = [
      ["group", `禁整组：${c.motion.zh} × ${c.A.zh}${c.B ? "×" + c.B.zh : ""}`],
      ["motion", `只禁动效：${c.motion.zh}`],
      ["palette", `只禁配色：${c.A.zh}${c.B ? "×" + c.B.zh : ""}`]
    ];
    items.forEach(([kind, label]) => {
      const b = el("button", null, label);
      b.onclick = e => { e.stopPropagation(); closeBanMenu(); banOne(i, kind); };
      menu.appendChild(b);
    });
    document.body.appendChild(menu);
    const w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left)) + "px";
    menu.style.top = Math.max(8, r.top - h - 6) + "px";
    setTimeout(() => {
      document.addEventListener("click", closeBanMenu, { once: true });
    }, 0);
  }

  function renderBan() {
    const chip = document.getElementById("ban-chip"); if (!chip) return;
    chip.textContent = `禁止 ${state.banned.length}`;
    chip.classList.toggle("has", state.banned.length > 0);
    const box = document.getElementById("banbox"); if (!box) return;
    box.innerHTML = "";
    if (!state.banned.length) {
      box.appendChild(el("div", "libempty", "还没有禁止任何配方。候选卡上点「⛔ 禁止 ▾」可选：禁整组 / 只禁动效 / 只禁配色。"));
      return;
    }
    state.banned.slice().reverse().forEach(k => {
      const p = k.split("|");
      let label = k;
      if (p[0] === "M") {
        const m = MOTIONS.find(x => x.id === p[1]);
        label = `动效：${m ? m.zh : p[1]}`;
      } else if (p[0] === "P") {
        const ids = (p[1] || "").split("+");
        const names = ids.map(id => { const s = STYLES.find(x => x.id === id); return s ? s.zh : id; });
        label = `配色：${names.filter(n => n !== "-").join("×")}`;
      } else if (p[0] === "G") {
        const m = MOTIONS.find(x => x.id === p[1]);
        const a = STYLES.find(x => x.id === p[2]);
        const b = STYLES.find(x => x.id === p[3]);
        label = `整组：${m ? m.zh : "?"} × ${a ? a.zh : "?"}${b ? "×" + b.zh : ""}`;
      }
      const row = el("div", "banrow");
      row.appendChild(el("span", null, label));
      const btn = el("button", "mini", "恢复");
      btn.onclick = () => unban(k);
      row.appendChild(btn);
      box.appendChild(row);
    });
  }

  /* ================= 抽签 ================= */
  function recentHues() {
    return state.saved.slice(-8).map(s => s.hue);
  }

  function randomStyle(exclude) {
    const pool = STYLES.filter(s => s !== exclude);
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function bestPair(motion, used) {
    const samples = 32;
    let best = null;
    for (let i = 0; i < samples; i++) {
      const A = randomStyle(null);
      const B = randomStyle(A);
      if (used && used.has(pairKey(A, B))) continue;
      const { score, reason, tk } = scoreCombo(motion, A, B, recentHues());
      const weighted = score * (0.55 + 0.45 * Math.random());   // 留一点不完美，避免每次都同一组
      if (!best || weighted > best.w) best = { w: weighted, score, reason, A, B, tk };
    }
    if (!best) {                                   // 全都用过了，退一步不查重
      const A = randomStyle(null), B = randomStyle(A);
      const r = scoreCombo(motion, A, B, recentHues());
      best = { w: 0, score: r.score, reason: r.reason, A, B, tk: r.tk };
    }
    return best;
  }

  function makeCandidate(forceMotion, used) {
    const motion = forceMotion || MOTIONS[Math.floor(Math.random() * MOTIONS.length)];
    const p = bestPair(motion, used);
    return { motion, A: p.A, B: p.B, score: p.score, reason: p.reason, tk: p.tk };
  }

  /* 禁止：三种粒度
     G|动效|A|B  整组   M|动效  只禁这个动效   P|A|B  只禁这套配色 */
  const BAN = {
    group: c => "G|" + c.motion.id + "|" + c.A.id + "|" + (c.B ? c.B.id : "-"),
    motion: c => "M|" + c.motion.id,
    palette: c => "P|" + [c.A.id, c.B ? c.B.id : "-"].sort().join("+")
  };

  function pairKey(A, B) {
    return [A.id, B ? B.id : "-"].sort().join("+");
  }

  function isBanned(c) {
    return [BAN.group(c), BAN.motion(c), BAN.palette(c)]
      .some(k => state.banned.indexOf(k) >= 0);
  }

  function banOne(i, kind) {
    const c = state.candidates[i];
    if (!c) return;
    const k = BAN[kind || "group"](c);
    if (state.banned.indexOf(k) < 0) state.banned.push(k);
    persist();
    state.candidates.splice(i, 1);
    state.sel = Math.min(state.sel, Math.max(0, state.candidates.length - 1));
    renderCandidates();
    renderBan();
    const what = kind === "motion" ? `动效「${c.motion.zh}」`
      : kind === "palette" ? `配色「${c.A.zh}${c.B ? "×" + c.B.zh : ""}」`
        : `${c.motion.zh} × ${c.A.zh}${c.B ? " × " + c.B.zh : ""}`;
    toast(`已禁止：${what}`);
    if (state.candidates[state.sel]) applyCandidate(state.sel);
  }

  function unban(k) {
    const i = state.banned.indexOf(k);
    if (i >= 0) state.banned.splice(i, 1);
    persist();
    renderBan();
    toast("已恢复，下次抽签可以再出现");
  }

  function saveOne(i) {
    const c = state.candidates[i];
    if (!c) return;
    pushSaved(c);
    persist();
    renderSaved();
    toast(`已存库：${c.motion.zh} × ${c.A.zh}`);
  }

  function rollBatch(n) {
    const out = [];
    const keepMotion = document.getElementById("chk-keep").checked && state.motion;
    const seen = new Set();
    const usedPairs = new Set();          // 同一批里不重复配色
    let guard = 0;
    while (out.length < n && guard++ < n * 40) {
      const c = makeCandidate(keepMotion ? state.motion : null, usedPairs);
      if (isBanned(c)) continue;
      const sig = BAN.group(c);
      if (seen.has(sig)) continue;
      seen.add(sig);
      usedPairs.add(pairKey(c.A, c.B));
      out.push(c);
    }
    out.sort((a, b) => b.score - a.score);
    state.candidates = out;
    state.sel = 0;
    renderCandidates();
    if (out[0]) applyCandidate(0);
  }

  function rollOne(key) {
    pushHistory();
    if (key === "motion") {
      const pool = MOTIONS.filter(m => m !== state.motion);
      state.motion = pool[Math.floor(Math.random() * pool.length)];
    } else if (key === "A") {
      state.A = randomStyle(state.B);
    } else {
      state.B = state.B ? null : randomStyle(state.A);
    }
    refresh();
  }

  function rollAll() {
    pushHistory();
    if (!state.locks.motion) state.motion = MOTIONS[Math.floor(Math.random() * MOTIONS.length)];
    if (!state.locks.A || !state.locks.B) {
      const p = bestPair(state.motion);
      if (!state.locks.A) state.A = p.A;
      if (!state.locks.B) state.B = p.B;
    }
    refresh();
  }

  function applyCandidate(i) {
    const c = state.candidates[i];
    if (!c) return;
    pushHistory();
    state.motion = c.motion;
    state.A = c.A;
    state.B = c.B;
    refresh();
    document.querySelectorAll(".dcard").forEach((d, k) => d.classList.toggle("sel", k === i));
  }

  function pickMotion(m) {
    pushHistory();
    state.motion = m;
    refresh();
  }

  function pushHistory() {
    state.history.push({ motion: state.motion, A: state.A, B: state.B });
    if (state.history.length > 12) state.history.shift();
  }

  function undo() {
    const h = state.history.pop();
    if (!h) return;
    state.motion = h.motion; state.A = h.A; state.B = h.B;
    refresh();
  }

  /* ================= 存库 ================= */
  function pushSaved(c) {
    state.saved.push({
      at: Date.now(),
      motion: c.motion.id,
      motionZh: c.motion.zh,
      A: c.A.id, B: c.B ? c.B.id : null,
      name: `${c.motion.zh} × ${c.A.zh}${c.B ? " × " + c.B.zh : ""}`,
      score: c.score,
      hue: hue(c.tk.palette.accent[0]),
      lineage: { palette: c.A.id, surface: c.B ? c.B.id : c.A.id, light: c.A.id, mix: 0.4, algo: "v1" },
      reason: c.reason,
      prompt: buildPrompt(c)
    });
  }

  function persist() {
    try {
      localStorage.setItem("atlas-mix-saved", JSON.stringify(state.saved));
      localStorage.setItem("atlas-mix-banned", JSON.stringify(state.banned));
    } catch (e) { }
  }

  function saveAll() {
    state.candidates.forEach(c => pushSaved(c));
    persist();
    renderSaved();
    toast(`已存库 ${state.candidates.length} 组`);
  }

  function buildPrompt(c) {
    const p = c.tk.palette;
    return `${c.motion.en} motion, ${c.A.en} base — ${p.bg} ground, ${p.ink} ink, ` +
      `accents ${p.accent.slice(0, 3).join(" / ")}, glow ${c.tk.light.glow}, ` +
      `grain ${c.tk.texture.grain}${c.B ? `, mixed with ${c.B.en}` : ""}.`;
  }

  /* ================= 刷新 ================= */
  function renderSaved() {
    const box = document.getElementById("libgrid"); if (!box) return;
    const n = document.getElementById("lib-count");
    n.textContent = state.saved.length;
    document.getElementById("st-saved").textContent = state.saved.length;
    box.innerHTML = "";
    if (!state.saved.length) {
      box.appendChild(el("div", "libempty", "还没有存货。点「换一批」→ 点其中一张 →「全部存库」"));
      return;
    }
    state.saved.slice(-6).reverse().forEach(s => {
      const c = el("div", "libcard");
      c.appendChild(el("b", null, s.name));
      c.appendChild(el("div", "pl", s.prompt));
      c.appendChild(el("div", "ln", `${s.lineage.palette} × ${s.lineage.surface} · ${Math.round(s.score * 100)} 分`));
      box.appendChild(c);
    });
  }

  function refresh() {
    tOff = state.motion.cycle * 0.45;
    renderMotionList();
    renderStyleList();
    renderSlots();
    renderReport();
    renderSaved();
    renderBan();
    paintOnce();
  }

  /* 右下角轻提示 */
  let toastTimer = null;
  function toast(msg) {
    let t = document.getElementById("toast");
    if (!t) { t = el("div", "toast", ""); t.id = "toast"; document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("on"), 2200);
  }

  /* ================= 事件 ================= */
  function bind() {
    document.querySelectorAll(".mtab").forEach(b => {
      b.onclick = () => {
        document.querySelectorAll(".mtab").forEach(x => x.classList.toggle("on", x === b));
        const t = b.dataset.tab;
        document.getElementById("list-motion").classList.toggle("hide", t !== "motion");
        document.getElementById("list-style").classList.toggle("hide", t !== "style");
      };
    });

    document.getElementById("btn-roll").onclick = rollAll;
    document.getElementById("btn-batch").onclick = () => rollBatch(8);
    document.getElementById("btn-undo").onclick = undo;
    document.getElementById("btn-save-all").onclick = saveAll;
    document.getElementById("btn-drawer-fold").onclick = e => {
      const d = document.getElementById("drawer");
      const mini = d.classList.toggle("mini");
      document.querySelector(".mwrap").style.setProperty("--dpad", mini ? "74px" : "calc(34vh + 18px)");
      e.currentTarget.textContent = mini ? "展开 ▴" : "收起 ▾";
    };
    document.getElementById("st-total").textContent = MOTIONS.length;
    document.getElementById("n-motion").textContent = MOTIONS.length;
    document.getElementById("n-style").textContent = STYLES.length;

    document.getElementById("btn-pause").onclick = e => {
      state.paused = !state.paused;
      e.currentTarget.textContent = state.paused ? "继续动效" : "暂停动效";
      if (state.paused) paintOnce();
    };

    const btnReal = document.getElementById("btn-real");
    if (btnReal) {
      const syncReal = () => {
        btnReal.textContent = state.real ? "原版渲染" : "换色示意";
        btnReal.classList.toggle("on", state.real);
        document.body.classList.toggle("mode-real", state.real);
      };
      btnReal.onclick = () => {
        state.real = !state.real;
        syncReal();
        refresh();   // refresh 内部已 paintOnce，别再清画布，不然暂停时会空一帧
      };
      syncReal();
    }

    ["contrast", "harmony", "affinity", "fresh"].forEach(k => {
      const r = document.getElementById("w-" + k);
      const v = document.getElementById("v-" + k);
      r.oninput = () => {
        state.weights[k] = +r.value;
        v.textContent = r.value;
        rollBatch(8);
      };
    });

    document.getElementById("btn-whelp").onclick = () => {
      const box = document.getElementById("wlegend"); if (!box) return;
      box.hidden = !box.hidden;
    };

    document.getElementById("ban-chip").onclick = () => {
      const box = document.getElementById("banbox"); if (!box) return;
      box.hidden = !box.hidden;
      if (!box.hidden) renderBan();
    };

    try {
      const s = JSON.parse(localStorage.getItem("atlas-mix-saved") || "[]");
      state.saved = Array.isArray(s) ? s : [];
      const b = JSON.parse(localStorage.getItem("atlas-mix-banned") || "[]");
      state.banned = Array.isArray(b) ? b : [];
      document.getElementById("st-saved").textContent = state.saved.length;
    } catch (e) { }
    renderBan();
  }

  /* ================= 外部投喂（主页 → 混搭台） ================= */
  /* 主页是 iframe 的父窗口，也可能是同源弹窗：统一走 postMessage；
     拖拽则读 dataTransfer 里的 application/x-atlas。 */
  const feedQueue = [];
  function applyFeed(items) {
    let changed = false;
    (items || []).forEach(it => {
      if (!it) return;
      if (it.kind === "motion") {
        const m = MOTIONS.find(x => x.id === it.id);
        if (m) { state.motion = m; state.locks.motion = false; ensurePack(m.pack); changed = true; }
      } else if (it.kind === "style") {
        const s = STYLES.find(x => x.id === it.id);
        if (!s) return;
        if (!state.A) state.A = s;
        else if (!state.B) state.B = s;
        else state.B = s;
        changed = true;
      }
    });
    if (changed) { try { renderSlots(); refresh(); } catch (e) {} }
    return changed;
  }
  function feedNow(items) {
    if (window.ATLAS_MIX) applyFeed(items);
    else feedQueue.push(...items);
  }
  window.addEventListener("message", e => {
    const d = e.data;
    if (!d || d.type !== "atlas-feed" || !Array.isArray(d.items)) return;
    feedNow(d.items);
  });
  window.addEventListener("dragover", e => {
    const t = e.dataTransfer && e.dataTransfer.types;
    if (t && (Array.prototype.indexOf.call(t, "application/x-atlas") >= 0)) e.preventDefault();
  }, false);
  window.addEventListener("drop", e => {
    const dt = e.dataTransfer;
    if (!dt) return;
    const raw = dt.getData("application/x-atlas") || dt.getData("text/plain");
    if (!raw) return;
    try {
      const it = JSON.parse(raw);
      if (it && it.kind) { feedNow([it]); e.preventDefault(); }
    } catch (err) {}
  }, false);

  /* ================= 启动 ================= */
  /* 页面可能被别处（预览壳）只加载一段脚本而没有完整 DOM：
     先确认关键节点齐全再启动，缺一个就静默退出，绝不抛错刷屏。 */
  const REQUIRED = ["stage", "slots", "dgrid", "list-motion", "list-style", "rp-stats"];
  function boot() {
    if (window.__mixBooted) return;
    // 被主页当浮窗嵌入（?embed=1）：藏掉自己的顶栏，省出高度
    try {
      if (/[?&]embed=1\b/.test(location.search)) document.body.classList.add("embed");
    } catch (e) {}
    if (!REQUIRED.every(id => document.getElementById(id))) return;
    window.__mixBooted = true;
    try {
      bind();
      renderStyleList();
      renderSlots();
      runExtraction(() => {
        renderMotionList();
        renderReport();
        rollBatch(8);
        t0 = performance.now();
        loop();
        window.ATLAS_MIX = { state, SK, mixTokens, rollBatch, saveAll, rollAll, feed: feedNow,
          pick: (m, a, b) => { if (m) state.motion = m; if (a) state.A = a; state.B = b || null; refresh(); },
          motions: MOTIONS, styles: STYLES, refresh };
        if (feedQueue.length) applyFeed(feedQueue.splice(0));
      });
    } catch (err) {
      console.warn("[atlas-mix] 启动失败：", err && err.message);
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
