/* 视觉参考图鉴 · 样卡渲染逻辑 */
(function () {
  "use strict";
  const D = window.ATLAS;
  const state = { q: "", cat: "all" };
  const FAM = D.meta.families;
  const fam = key => FAM.find(f => f.key === key) || { key, label: key, chip: key, note: "" };

  /* ---------- 顶栏数字 ---------- */
  const statsEl = document.getElementById("stats");
  statsEl.innerHTML = D.meta.stats
    .map(s => `<div class="stat"><b>${s.n}</b><span>${s.t}</span></div>`)
    .join("");

  /* ---------- 分类下拉：两条轴（大类 / 分类）都从数据里长出来 ---------- */
  const sel = document.getElementById("cat");
  const cats = [...new Set(D.cards.map(c => c.cat))]
    .map(c => ({ key: c, label: D.cards.find(x => x.cat === c).catLabel }))
    .sort((a, b) => a.label.localeCompare(b.label, "zh"));
  const groups = [
    {
      label: "按大类",
      items: [
        { v: "all", t: `全部（${D.cards.length}）` },
        ...FAM.map(f => {
          const n = D.cards.filter(c => (c.family || c.type) === f.key).length;
          return { v: "fam:" + f.key, t: `${f.label}（${n}）` };
        })
      ]
    },
    {
      label: "按分类",
      items: cats.map(c => ({ v: "cat:" + c.key, t: c.label }))
    }
  ];
  sel.innerHTML = groups.map(g =>
    `<optgroup label="${g.label}">` +
    g.items.map(i => `<option value="${i.v}">${i.t}</option>`).join("") +
    `</optgroup>`
  ).join("");

  /* ---------- 复制 ---------- */
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch (_) { ok = false; }
      document.body.removeChild(ta);
      return ok;
    }
  }

  function flash(btn, ok) {
    const old = btn.dataset.label || btn.textContent;
    btn.dataset.label = old;
    btn.textContent = ok ? "已复制 ✓" : "复制失败";
    btn.classList.toggle("done", ok);
    clearTimeout(btn._t);
    btn._t = setTimeout(() => {
      btn.textContent = btn.dataset.label;
      btn.classList.remove("done");
    }, 1300);
  }

  /* ---------- 卡片 ---------- */
  const isAnim = card => (card.family || card.type) === "motion";

  function media(card) {
    if (isAnim(card)) {
      return `<div class="media"><canvas data-demo="${card.demo}"></canvas>
        <span class="tag motion">动效演示</span><span class="no">#${card.no}</span></div>`;
    }
    const tail = (card.family || card.type) === "style" ? " / 321" : "";
    return `<div class="media">${window.ATLAS_DEMOS.still(card.demo)}
      <span class="tag style">示例图 · 占位</span><span class="no">${card.no}${tail}</span></div>`;
  }

  function cardEl(card) {
    const el = document.createElement("article");
    el.className = "card";
    const f = fam(card.family || card.type);
    el.innerHTML = `
      ${media(card)}
      <div class="body">
        <div class="names">
          <div class="zh">${card.zh}</div>
          <div class="en">${card.en}</div>
        </div>
        <div class="meta">
          <span class="chip ${isAnim(card) ? "cat" : "style"}">${card.catLabel}</span>
          <span class="chip">${f.chip}</span>
          <span class="chip">${card.cycle ? "cycle " + card.cycle : card.no}</span>
        </div>
        <p class="intro">${card.intro}</p>
        <div class="promptbox">
          <div class="label">提示词</div>
          <p>${card.prompt}</p>
        </div>
        <div class="actions">
          <button class="btn-copy" data-copy="prompt">复制提示词</button>
          <button class="btn-copy" data-copy="name">复制名称</button>
          <a class="btn-link" href="${card.source}" target="_blank" rel="noopener">出处 ↗</a>
        </div>
        <details class="more">
          <summary>更多 · 细节与出处</summary>
          <div class="inner">
            <ol>${card.spec.map(s => `<li>${s}</li>`).join("")}</ol>
            <div class="tags">${card.tags.map(t => `<span>${t}</span>`).join("")}</div>
            <div class="tags" style="margin-top:6px">
              <span>${card.sourceName}</span>
              <span>${card.type === "motion" ? "MIT · (c) Shohei Ohtaki" : "Atlas of Visual Effects"}</span>
            </div>
          </div>
        </details>
      </div>`;

    // 提示词 / 名称复制
    el.querySelector('[data-copy="prompt"]').addEventListener("click", async e => {
      flash(e.currentTarget, await copy(card.prompt));
    });
    el.querySelector('[data-copy="name"]').addEventListener("click", async e => {
      flash(e.currentTarget, await copy(card.en));
    });

    // 动效演示挂载
    const cv = el.querySelector("canvas[data-demo]");
    if (cv) {
      window.ATLAS_DEMOS[card.demo](cv);
      window.ATLAS_OBSERVE(cv);
    }
    return el;
  }

  /* ---------- 过滤 ---------- */
  function match(card) {
    const f = card.family || card.type;
    if (state.cat.startsWith("fam:") && f !== state.cat.slice(4)) return false;
    if (state.cat.startsWith("cat:") && card.cat !== state.cat.slice(4)) return false;
    const q = state.q.trim().toLowerCase();
    if (!q) return true;
    const hay = [card.zh, card.en, card.intro, card.prompt, card.catLabel, f, card.tags.join(" ")].join(" ").toLowerCase();
    return hay.includes(q);
  }

  /* ---------- 渲染 ---------- */
  const root = document.getElementById("grid-root");
  const countEl = document.getElementById("count");

  function render() {
    root.innerHTML = "";
    const list = D.cards.filter(match);
    countEl.textContent = `显示 ${list.length} / ${D.cards.length} 张`;

    let any = false;
    FAM.forEach(sec => {
      const items = list.filter(c => (c.family || c.type) === sec.key);
      if (!items.length) return;
      any = true;
      const h = document.createElement("div");
      h.className = "group-title";
      h.innerHTML = `${sec.label} <em>${sec.note}</em>`;
      root.appendChild(h);
      const g = document.createElement("div");
      g.className = "grid";
      items.forEach(c => g.appendChild(cardEl(c)));
      root.appendChild(g);
    });

    if (!any) {
      root.innerHTML = `<div class="empty">没有匹配的条目，换个关键词试试</div>`;
    }
  }

  let timer;
  document.getElementById("q").addEventListener("input", e => {
    clearTimeout(timer);
    const v = e.target.value;
    timer = setTimeout(() => { state.q = v; render(); }, 120);
  });
  sel.addEventListener("change", e => { state.cat = e.target.value; render(); });

  const pauseBtn = document.getElementById("pause");
  pauseBtn.addEventListener("click", () => {
    const next = !window.ATLAS_PLAYBACK.isPaused();
    window.ATLAS_PLAYBACK.setPaused(next);
    pauseBtn.textContent = next ? "继续播放" : "暂停全部";
    pauseBtn.classList.toggle("done", next);
  });

  render();
})();