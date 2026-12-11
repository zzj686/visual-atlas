/* 阶段 0 探针：把 motion-prompt 的 264 个 cell 逐个跑一遍，
   用一个"记账型" ctx 记录它们到底用了哪些画法，判断能不能在不改绘制逻辑的前提下换肤。
   本文件只读不改上游代码，产出 batch-report.json。 */
(function () {
  const PACKS = window.MP_PACKS = {};
  window.MotionPrompt = { pack(id, factory) { PACKS[id] = factory; } };

  const PACK_FILES = ["motion", "motion2", "camera", "camera2", "ui", "lp", "lp2", "lp3", "photo", "artstyle", "diagram"];
  const SAMPLES = 12;          // 每条采样 12 帧
  const HARD_OPS = { drawImage: 1, getImageData: 1, putImageData: 1 };

  /* ---------- 记账型 ctx ---------- */
  function makeRecorder() {
    const rec = { ops: {}, colors: new Set(), strings: new Set(), hard: new Set(), methods: new Set(), reads: new Set(), maxAlpha: 0, minAlpha: 1, lineWidths: new Set(), fonts: new Set(), comps: new Set(), dashes: 0, shadows: 0, clips: 0, texts: 0 };
    const noteColor = v => {
      if (typeof v === "string" && v.trim()) {
        const s = v.trim();
        if (s[0] === "#" || s.startsWith("rgb") || s.startsWith("hsl")) rec.colors.add(s);
      }
    };
    const noop = () => { };
    const ctx = {
      canvas: { width: 0, height: 0 },
      __rec: rec
    };
    const proxy = new Proxy(ctx, {
      get(t, k) {
        if (k in t) return t[k];
        const name = String(k);
        return function (...args) {
          rec.ops[name] = (rec.ops[name] || 0) + 1;
          rec.methods.add(name);
          if (name === "arc" || name === "ellipse") rec.ops.arc = (rec.ops.arc || 0) + 0;
          if (HARD_OPS[name]) rec.hard.add(name);
          if (name === "fillText" || name === "strokeText") {
            rec.texts++;
            if (typeof args[0] === "string") rec.strings.add(args[0].slice(0, 24));
          }
          if (name === "setLineDash") rec.dashes++;
          if (name === "clip") rec.clips++;
          if (name === "createLinearGradient" || name === "createRadialGradient") {
            rec.ops.gradient = (rec.ops.gradient || 0) + 1;
            return { addColorStop(off, col) { rec.ops.stop = (rec.ops.stop || 0) + 1; noteColor(col); } };
          }
          if (name === "measureText") { rec.reads.add("measureText"); return { width: 40 }; }
          if (name === "getTransform") { rec.reads.add("getTransform"); return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; }
          return undefined;
        };
      },
      set(t, k, v) {
        t[k] = v;
        const name = String(k);
        if (name === "fillStyle" || name === "strokeStyle" || name === "shadowColor") noteColor(v);
        if (name === "globalAlpha") { rec.maxAlpha = Math.max(rec.maxAlpha, +v || 0); rec.minAlpha = Math.min(rec.minAlpha, +v || 0); if (v !== 1) rec.ops.alpha = (rec.ops.alpha || 0) + 1; }
        if (name === "lineWidth") rec.lineWidths.add(+v);
        if (name === "font") rec.fonts.add(String(v).replace(/\d+(\.\d+)?px/g, "·px"));
        if (name === "globalCompositeOperation") { rec.comps.add(String(v)); rec.ops.comp = (rec.ops.comp || 0) + 1; }
        if (name.startsWith("shadow") && name !== "shadowColor") rec.shadows++;
        if (name === "filter" && v && v !== "none") rec.hard.add("filter");
        return true;
      }
    });
    proxy.addColorStop = noop;
    return proxy;
  }

  function runCell(fn, w, h, samples) {
    const agg = makeRecorder();
    let threw = null;
    for (let i = 0; i < samples; i++) {
      const u = (i / samples) * 1.0;
      const r = makeRecorder();
      try { fn(r, w, h, u); } catch (e) { threw = String(e && e.message || e); }
      r.__rec.colors.forEach(c => agg.__rec.colors.add(c));
      r.__rec.strings.forEach(s => agg.__rec.strings.add(s));
      r.__rec.hard.forEach(s => agg.__rec.hard.add(s));
      r.__rec.methods.forEach(s => agg.__rec.methods.add(s));
      Object.entries(r.__rec.ops).forEach(([k, v]) => { agg.__rec.ops[k] = (agg.__rec.ops[k] || 0) + v; });
      agg.__rec.texts += r.__rec.texts;
      agg.__rec.clips += r.__rec.clips;
      agg.__rec.shadows += r.__rec.shadows;
      agg.__rec.dashes += r.__rec.dashes;
      r.__rec.comps.forEach(c => agg.__rec.comps.add(c));
      agg.__rec.lineWidths && r.__rec.lineWidths.forEach(v => agg.__rec.lineWidths.add(v));
      r.__rec.fonts.forEach(f => agg.__rec.fonts.add(f));
      if (r.__rec.fonts.size > 500) break;
    }
    return { agg: agg.__rec, threw };
  }

  function loadPack(name) {
    return new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = "packs/" + name + ".js";
      s.onload = () => res();
      s.onerror = () => rej(new Error("load fail: " + name));
      document.head.appendChild(s);
    });
  }

  async function main() {
    const log = [];
    for (const n of PACK_FILES) { try { await loadPack(n); log.push("ok " + n); } catch (e) { log.push("FAIL " + n); } }

    const out = [];
    let no = 0;
    for (const n of PACK_FILES) {
      const id = n;
      if (!PACKS[id]) { out.push({ pack: id, error: "not loaded" }); continue; }
      const api = PACKS[id]();
      const cells = api.cells || [];
      const names = Object.keys(cells).filter(k => typeof cells[k] === "function");
      for (const key of names) {
        no++;
        const { agg, threw } = runCell(cells[key], api.width, api.height, SAMPLES);
        const opList = Object.keys(agg.ops).filter(k => k !== "arc" || true);
        const colors = [...agg.colors];
        const hard = [...agg.hard];
        const textOnly = agg.texts > 0 && opList.length <= 3;
        let verdict = "可换肤";
        if (threw) verdict = "报错";
        else if (hard.length) verdict = "需人工";
        else if (agg.fonts.size > 120) verdict = "需人工";
        out.push({
          no,
          pack: id,
          cell: key,
          verdict,
          threw,
          ops: agg.ops,
          opCount: Object.values(agg.ops).reduce((a, b) => a + b, 0),
          colors: colors.length,
          colorList: colors.slice(0, 24),
          gradients: agg.ops.gradient || 0,
          clips: agg.clips,
          shadows: agg.shadows,
          texts: agg.texts,
          strings: [...agg.strings].slice(0, 3),
          comps: [...agg.comps],
          hard,
          reads: [...agg.reads],
          fonts: [...agg.fonts].slice(0, 3)
        });
      }
    }

    const sum = { total: out.length, ok: 0, manual: 0, failed: 0 };
    out.forEach(r => { if (r.verdict === "可换肤") sum.ok++; else if (r.verdict === "需人工") sum.manual++; else sum.failed++; });

    window.__BATCH = { log, sum, rows: out };
    render(sum, out, log);
  }

  function render(sum, rows, log) {
    const box = document.getElementById("out");
    const pct = n => (sum.total ? Math.round((n / sum.total) * 100) : 0);
    box.innerHTML = "";
    const head = document.createElement("div");
    head.className = "sum";
    head.innerHTML = `<b>${sum.total}</b> 条 cell · 可换肤 <b class="g">${sum.ok}</b>（${pct(sum.ok)}%）· 需人工 <b class="y">${sum.manual}</b>（${pct(sum.manual)}%）· 报错 <b class="r">${sum.failed}</b>`;
    box.appendChild(head);

    const tb = document.createElement("table");
    tb.innerHTML = `<thead><tr><th>#</th><th>包</th><th>cell</th><th>判定</th><th>调用</th><th>色值</th><th>渐变</th><th>clip</th><th>文字</th><th>硬依赖</th></tr></thead>`;
    const tbody = document.createElement("tbody");
    rows.forEach(r => {
      const tr = document.createElement("tr");
      tr.className = r.verdict === "可换肤" ? "g" : r.verdict === "需人工" ? "y" : "r";
      tr.innerHTML = `<td>${r.no}</td><td>${r.pack}</td><td>${r.cell}</td><td>${r.verdict}</td>` +
        `<td>${r.opCount}</td><td>${r.colors}</td><td>${r.gradients}</td><td>${r.clips}</td><td>${r.texts}</td>` +
        `<td>${(r.hard || []).join(",") || "—"}</td>`;
      tbody.appendChild(tr);
    });
    tb.appendChild(tbody);
    box.appendChild(tb);

    const pre = document.createElement("pre");
    pre.textContent = log.join("\n");
    box.appendChild(pre);
  }

  window.__runBatch = main;
  main();
})();
