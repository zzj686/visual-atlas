/* 阶段 1 · 264 条动效批量出骨架
   复用 extract.js 的 Recorder 假 Canvas：逐 cell 跑 48 帧 → 归并轨道 → 颜色聚类 → 角色判定。
   产出 skeletons.json（264 条）+ 覆盖率统计。上游代码一行未改。 */
(function () {
  const PACKS = window.MP_PACKS = {};
  window.MotionPrompt = { pack(id, factory) { PACKS[id] = factory; } };

  const PACK_FILES = ["motion", "motion2", "camera", "camera2", "ui", "lp", "lp2", "lp3", "photo", "artstyle", "diagram"];
  const STEPS = 48;

  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = () => res();
      s.onerror = () => rej(new Error("load fail: " + src));
      document.head.appendChild(s);
    });
  }

  function tick() { return new Promise(r => setTimeout(r, 0)); }

  async function main() {
    const status = document.getElementById("status");
    const setStatus = t => { if (status) status.textContent = t; };

    for (const n of PACK_FILES) { try { await loadScript("packs/" + n + ".js"); } catch (e) { } }
    await loadScript("extract.js");
    const EX = window.ATLAS_EXTRACT;
    if (!EX) { setStatus("extract.js 没加载上"); return; }

    const out = [];
    let no = 0, failed = 0;
    const t0 = performance.now();

    for (const n of PACK_FILES) {
      if (!PACKS[n]) { continue; }
      const api = PACKS[n]();
      const cells = api.cells || [];
      const keys = Object.keys(cells).filter(k => typeof cells[k] === "function");
      for (const key of keys) {
        no++;
        const started = performance.now();
        try {
          const sk = EX.extract(cells[key], { W: api.width, H: api.height, cycle: api.cycle, steps: STEPS });
          out.push({
            no, pack: n, cell: key,
            W: sk.W, H: sk.H, cycle: sk.cycle,
            stats: sk.stats,
            report: sk.report,
            colors: sk.colors,
            colorRole: sk.colorRole,
            tracks: sk.tracks,
            masks: sk.masks,
            ms: Math.round(performance.now() - started)
          });
        } catch (e) {
          failed++;
          out.push({ no, pack: n, cell: key, error: String(e && e.message || e) });
        }
        if (no % 8 === 0) { setStatus(`已抽 ${no}/264 …`); await tick(); }
      }
    }

    const ms = Math.round(performance.now() - t0);
    const okRows = out.filter(r => !r.error);
    const sum = {
      total: out.length,
      ok: okRows.length,
      failed,
      ms,
      withTracks: okRows.filter(r => (r.stats.tracks || 0) > 0).length,
      withShapes: okRows.filter(r => (r.stats.shapes || 0) > 0).length,
      confHigh: okRows.filter(r => r.report.confidence === "高").length,
      confMid: okRows.filter(r => r.report.confidence === "中").length,
      confLow: okRows.filter(r => r.report.confidence === "低").length,
      avgTracks: Math.round(okRows.reduce((a, r) => a + (r.stats.tracks || 0), 0) / Math.max(1, okRows.length)),
      maxTracks: okRows.reduce((a, r) => Math.max(a, r.stats.tracks || 0), 0),
      totalDropped: okRows.reduce((a, r) => a + (r.stats.dropped || 0), 0),
      bytes: JSON.stringify({ rows: out }).length
    };

    window.__SKELETONS = { sum, rows: out };
    setStatus(`完成：${sum.ok} 条成功 / ${sum.failed} 条失败，用时 ${(ms / 1000).toFixed(1)}s，JSON ${(sum.bytes / 1048576).toFixed(1)}MB`);

    const box = document.getElementById("out");
    if (box) {
      const d = document.createElement("div");
      d.className = "sum";
      d.innerHTML = `<b>${sum.total}</b> 条 · 出骨架 <b class="g">${sum.withTracks}</b> · 有形状 <b class="g">${sum.withShapes}</b>` +
        ` · 置信 高/中/低 = <b class="g">${sum.confHigh}</b>/<b class="y">${sum.confMid}</b>/<b class="r">${sum.confLow}</b>` +
        ` · 平均轨道 ${sum.avgTracks} · 最多 ${sum.maxTracks} · 用时 ${(ms / 1000).toFixed(1)}s · JSON ${(sum.bytes / 1048576).toFixed(1)}MB`;
      box.appendChild(d);

      const tb = document.createElement("table");
      tb.innerHTML = `<thead><tr><th>#</th><th>包</th><th>cell</th><th>轨道</th><th>形状</th><th>色位</th><th>丢弃</th><th>置信</th><th>ms</th><th>丢失</th></tr></thead>`;
      const body = document.createElement("tbody");
      out.forEach(r => {
        const tr = document.createElement("tr");
        tr.className = !r.error ? (r.report.confidence === "高" ? "g" : r.report.confidence === "中" ? "y" : "r") : "r";
        tr.innerHTML = r.error
          ? `<td>${r.no}</td><td>${r.pack}</td><td>${r.cell}</td><td colspan="7">${r.error}</td>`
          : `<td>${r.no}</td><td>${r.pack}</td><td>${r.cell}</td><td>${r.stats.tracks}</td><td>${r.stats.shapes}</td>` +
            `<td>${r.stats.colors}</td><td>${r.stats.dropped}</td><td>${r.report.confidence}</td><td>${r.ms}</td>` +
            `<td>${(r.report.lost || []).join("；") || "—"}</td>`;
        body.appendChild(tr);
      });
      tb.appendChild(body);
      box.appendChild(tb);
    }
  }

  window.__runSkeletonBatch = main;
  main();
})();
