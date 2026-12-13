/* 视觉素材库 · 主页逻辑
   数据源：
     window.ATLAS_SKELETONS_INDEX  → 264 条动效骨架元数据（mixer/sk/index.js）
     window.ATLAS_TOKENS.styles    → 8 条风格 token（mixer/tokens.js）
     window.ATLAS_RENDER.render    → 用骨架 + token 画一帧（mixer/render.js）
   骨架按包懒加载：sk/pack-<pack>.js 往 window.ATLAS_SK_PACKS[pack] 里塞 {id: skel} */
(function () {
  "use strict";

  const IDX = window.ATLAS_SKELETONS_INDEX || { list: [], meta: {} };
  const TOK = (window.ATLAS_TOKENS && window.ATLAS_TOKENS.styles) || [];
  const LIST = window.ATLAS_STYLES || [];   // Atlas 504 条：只有卡面字段 + 摘要，全文在 detail/
  const RD = window.ATLAS_RENDER;
  const SK_PACKS = (window.ATLAS_SK_PACKS = window.ATLAS_SK_PACKS || {});
  const SK = {};                 // id -> skeleton
  const loadedPacks = new Set();
  const thumbCache = new Map();  // id -> dataURL
  const pending = new Set();

  const MOT = IDX.list.map(m => ({ ...m, kind: "motion" }));
  // 504 条 Atlas 风格的 token 在 styles/tokens-full.js，按需加载（见 loadTokens）
  let TOK_BY_ID = new Map(((window.ATLAS_TOKENS_FULL) || []).map(t => [t.id, t]));
  const tokOf = (id) => TOK_BY_ID.get(id) || null;
  const STY = [
    ...TOK.map((s, i) => ({ ...s, kind: "style", src: "token", no: String(i + 1).padStart(2, "0") })),
    ...LIST.map(s => ({ ...s, kind: "style", token: null }))
  ];
  const ITEMS = MOT.concat(STY);

  const $ = s => document.querySelector(s);
  const el = (t, c) => { const e = document.createElement(t); if (c) e.className = c; return e; };

  /* ---------- 回收站（localStorage 持久化） ----------
     删卡不销毁数据：库里只记一份"已删 id 集合"，回收站存一份最小快照，
     所以刷新、换天再打开都还在。 */
  const TRASH_KEY = "atlas:trash:v1";
  let TRASH = loadTrash();
  let DELETED = new Set(TRASH.map(t => t.id));

  function loadTrash() {
    try {
      const a = JSON.parse(localStorage.getItem(TRASH_KEY) || "[]");
      return Array.isArray(a) ? a.filter(x => x && x.id) : [];
    } catch (e) { return []; }
  }
  function saveTrash() {
    try { localStorage.setItem(TRASH_KEY, JSON.stringify(TRASH)); } catch (e) {}
    syncTrashUI();
  }
  function syncTrashUI() {
    const b = $("#btn-trash"), n = $("#trashn");
    if (n) n.textContent = TRASH.length;
    if (b) b.classList.toggle("has", TRASH.length > 0);
  }
  function snapshot(item) {
    return {
      id: item.id, kind: item.kind, zh: item.zh, en: item.en,
      pack: item.pack, src: item.src, image: item.image,
      cat: item.cat, catLabel: item.catLabel, era: item.era,
      no: item.no, W: item.W, H: item.H, cycle: item.cycle,
      nTracks: item.nTracks, confidence: item.confidence, lz: item.lz,
      palette: item.palette, at: Date.now()
    };
  }
  function deleteItem(item, cardEl) {
    if (!item || DELETED.has(item.id)) return;
    TRASH.unshift(snapshot(item));
    DELETED.add(item.id);
    saveTrash();
    if (cardEl) {
      cardEl.style.transition = "opacity .18s, transform .18s";
      cardEl.style.opacity = "0";
      cardEl.style.transform = "scale(.97)";
      setTimeout(() => { render(true); }, 190);
    } else {
      render(true);
    }
    toast(`已移入回收站：${item.zh || item.en || item.id}`);
  }
  function restoreItem(id) {
    const i = TRASH.findIndex(t => t.id === id);
    if (i < 0) return;
    TRASH.splice(i, 1);
    DELETED.delete(id);
    saveTrash();
    render(true);
    if (!$("#twrap").hidden) renderTrash();
    toast("已还原");
  }
  function purgeItem(id) {
    const i = TRASH.findIndex(t => t.id === id);
    if (i < 0) return;
    TRASH.splice(i, 1);
    saveTrash();
    if (!$("#twrap").hidden) renderTrash();
  }
  function purgeAll() {
    if (!TRASH.length) return;
    if (!confirm(`永久删除回收站里的 ${TRASH.length} 张卡？这一步不可撤销。`)) return;
    TRASH = [];
    DELETED = new Set();
    saveTrash();
    render(true);
    renderTrash();
    toast("回收站已清空");
  }

  /* ---------- 链接分享：当前筛选全部落在 URL 上 ----------
     ?f=动效&c=分类&q=搜索&s=排序&p=每页&n=页码&t=facet:tag,tag|facet2:tag
     发给别人打开就是这一屏；自己刷新/后退也不会丢条件。 */
  function readURL() {
    let p;
    try { p = new URLSearchParams(location.search); } catch (e) { return false; }
    let hit = false;
    const f = p.get("f"); if (f && ["all", "motion", "style"].includes(f)) { state.filter = f; hit = true; }
    const c = p.get("c"); if (c) { state.chip = c; hit = true; }
    const q = p.get("q"); if (q) { state.q = q; hit = true; }
    const s = p.get("s"); if (s) { state.sort = s; hit = true; }
    const ps = parseInt(p.get("p"), 10); if (ps === 24 || ps === 48 || ps === 96) { state.pageSize = ps; hit = true; }
    const pn = parseInt(p.get("n"), 10); if (pn > 0) { state.pageNo = pn; hit = true; }
    const t = p.get("t");
    if (t) {
      t.split("|").forEach(seg => {
        const i = seg.indexOf(":");
        if (i < 0) return;
        const k = seg.slice(0, i), v = seg.slice(i + 1);
        if (!state.tags[k]) return;
        v.split(",").filter(Boolean).forEach(x => { try { state.tags[k].add(decodeURIComponent(x)); hit = true; } catch (e) { state.tags[k].add(x); hit = true; } });
      });
    }
    return hit;
  }

  function urlQuery() {
    const p = new URLSearchParams();
    if (state.filter !== "all") p.set("f", state.filter);
    if (state.chip && state.chip !== "all") p.set("c", state.chip);
    if (state.q) p.set("q", state.q);
    if (state.sort && state.sort !== "pack") p.set("s", state.sort);
    if (state.pageSize !== 24) p.set("p", String(state.pageSize));
    if (state.pageNo > 1) p.set("n", String(state.pageNo));
    const parts = [];
    TAGS.facets.forEach(f => {
      const sel = state.tags[f.key];
      if (sel && sel.size) parts.push(f.key + ":" + [...sel].map(encodeURIComponent).join(","));
    });
    if (parts.length) p.set("t", parts.join("|"));
    return p.toString();
  }

  function shareLink() {
    const qs = urlQuery();
    // 本地 file:// 打开时复制出来的是磁盘路径，别人打不开；这时给线上地址
    const base = location.protocol === "file:"
      ? "https://zzj686.github.io/visual-atlas/"
      : location.href.split("#")[0].split("?")[0];
    return base + (qs ? "?" + qs : "");
  }

  let urlTimer = null;
  function writeURL() {
    clearTimeout(urlTimer);
    urlTimer = setTimeout(() => {
      const qs = urlQuery();
      try {
        history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash);
      } catch (e) { /* file:// 下个别浏览器不给 replaceState，忽略即可，分享按钮仍可用 */ }
    }, 220);
  }

  function syncURLtoUI() {
    const q = $("#q");
    if (q && state.q) { q.value = state.q; q.closest(".searchbox").classList.toggle("hasval", true); }
    const seg = $("#seg");
    if (seg) seg.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.f === state.filter));
    const so = $("#sort"); if (so && state.sort) so.value = state.sort;
    const ps = $("#psize"); if (ps) ps.value = String(state.pageSize);
  }

  /* ---------- 状态 ---------- */
  const state = {
    filter: "all",
    chip: "all",
    q: "",
    sort: "pack",
    pageSize: 24,
    pageNo: 1,
    shown: 0,
    picked: null,
    mixerOpen: false,
    mixerReady: false
  };

  /* ---------- 包加载（同一个包只发一次请求，后来者复用同一个 Promise） ---------- */
  const packPromises = Object.create(null);
  function ensurePack(pack) {
    if (!pack) return Promise.resolve(false);
    if (packPromises[pack]) return packPromises[pack];
    packPromises[pack] = new Promise(res => {
      const s = document.createElement("script");
      s.src = "mixer/sk/pack-" + pack + ".js";
      s.onload = () => {
        const map = SK_PACKS[pack] || {};
        Object.keys(map).forEach(id => {
          // 轨道对象本身不带包/序号，补上：原版渲染要按 "包 + 第几格" 找到对应 cell
          const sk = map[id];
          sk.pack = pack;
          sk.cell = Number(String(id).split("#")[1]) || 0;
          SK[id] = sk;
        });
        loadedPacks.add(pack);
        $("#loadinfo").textContent = "已载入 " + loadedPacks.size + " 个包";
        res(true);
      };
      s.onerror = () => res(false);
      document.head.appendChild(s);
    });
    return packPromises[pack];
  }

  /* ---------- 给每条动效配一个稳定的风格 token（按 id 哈希） ----------
     动效骨架原本就画在深底上，浅色 token 会把形状吞掉，所以缩略图只用深色 token。 */
  function luma(hex) {
    const h = String(hex || "#000").replace("#", "");
    const n = h.length >= 6 ? parseInt(h.slice(0, 6), 16) : 0;
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  }
  const DARKS = (() => {
    const d = TOK.filter(t => t.palette && luma(t.palette.bg) < 0.42);
    return d.length ? d : TOK;
  })();

  function tokenFor(m) {
    if (!TOK.length) return { palette: { bg: "#14161B", surface: "#1D2028", ink: "#E8EAF0", line: "#2A2E38", accent: ["#7C8EA6", "#C4B3A4"] }, light: {}, texture: {}, type: {} };
    let h = 0;
    const s = m.id + (m.pack || "");
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return DARKS[h % DARKS.length];
  }

  /* ---------- 缩略图 ---------- */
  function paint(canvas, skel, tk, tRatio) {
    window.__paintN = (window.__paintN || 0) + 1;
    /* 优先跑原版包代码：骨架是扁平化录制，path 只剩 bbox、字被换字体，重画必然走形。
       包没到位就先按骨架画着，包一到补一帧（视口内的卡下一帧自然会用上）。 */
    if (paintReal(canvas, skel, tRatio)) return;
    const W = skel.W || 539, H = skel.H || 208;
    // 分页之后同屏只有 24 张，不必再为省位图而降到 1x；按设备像素比画，线条和字才不发虚
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const cw = canvas.clientWidth || 320;
    const ch = canvas.clientHeight || Math.round(cw * H / W);
    const bw = Math.round(cw * dpr), bh = Math.round(ch * dpr);
    // 只在尺寸真的变了才重设 backing store，逐帧重设会白扔内存与时间
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const k = Math.min(canvas.width / W, canvas.height / H);
    ctx.setTransform(k, 0, 0, k, (canvas.width - W * k) / 2, (canvas.height - H * k) / 2);
    try {
      RD.render(ctx, skel, tk, (skel.cycle || 4) * (tRatio == null ? 0.62 : tRatio), { dpr, noGlow: true });
    } catch (e) {
      ctx.fillStyle = tk.palette.bg || "#EEE";
      ctx.fillRect(0, 0, W, H);
    }
  }

  /* 原版渲染：拿到包就返回 true；包还没到就顺手发起加载（加载完补画一帧）。 */
  function paintReal(canvas, skel, tRatio) {
    const PV = window.AtlasPackView;
    if (!PV || !canvas || window.ATLAS_REAL === false) return false;
    const key = PV.keyOf(skel);
    if (!key) return false;
    const pk = PV.get(key.pack);
    if (!pk) {
      // 包还没到：先按骨架画一帧，包到齐了再覆盖成原版
      PV.load(key.pack).then(ok => {
        if (ok && canvas.isConnected && !POOL.live.has(canvas)) paint(canvas, skel, tRatio, null);
      });
      return false;
    }
    const cyc = pk.cycle || skel.cycle || 4;
    const u = tRatio == null ? PV.poster(pk, key.no) : cyc * tRatio;
    const ok = PV.paint(canvas, pk, key.no, u);
    if (ok && tRatio == null && !canvas.dataset.realU) {
      canvas.dataset.realU = String(u);
      PV.load(key.pack).then(() => {
        // 包加载前画过骨架的卡，等包到了用静态帧覆盖一次
        if (canvas.isConnected && !POOL.live.has(canvas)) paint(canvas, skel, null, null);
      });
    }
    return ok;
  }

  // 离开视口很久的缩略图把位图缩掉，别让 264 张 canvas 常驻显存
  function coolCanvas(cv) {
    if (!cv || cv.__cold) return;
    cv.__cold = true;
    cv.width = 8;
    cv.height = 4;
  }

  function styleSwatch(host, st) {
    const p = st.palette || {};
    const wrap = el("div", "swatches");
    [p.bg, p.surface, p.line, ...(p.accent || []).slice(0, 3)].forEach(c => {
      const i = document.createElement("i");
      i.style.background = c || "#DDD";
      wrap.appendChild(i);
    });
    host.appendChild(wrap);
    const lz = el("span", "lz");
    lz.textContent = st.lz || "";
    host.appendChild(lz);
  }

  /* ---------- 卡片 ---------- */
  function cardFor(item) {
    const c = el("article", "card" + (item.kind === "style" ? " style" : ""));
    c.dataset.kind = item.kind;
    c.dataset.id = item.id;

    const thumb = el("div", "thumb");
    if (item.kind === "style") {
      if (item.image) {
        const img = document.createElement("img");
        img.loading = "lazy";
        img.decoding = "async";
        img.alt = item.en || item.zh || "";
        img.src = item.image;
        img.onerror = () => { img.remove(); styleSwatch(thumb, item); };
        thumb.appendChild(img);
        const era = el("span", "badge");
        era.textContent = (item.era || "") + (item.label ? " · " + item.label : (item.slide ? " · " + item.id : ""));
        thumb.appendChild(era);
      } else {
        styleSwatch(thumb, item);
      }
    } else {
      const cv = document.createElement("canvas");
      cv.dataset.sid = item.id;
      thumb.appendChild(cv);
      const ph = el("span", "ph dots");
      ph.innerHTML = "<i></i><i></i><i></i>";
      ph.title = "骨架载入中";
      thumb.appendChild(ph);
      const cached = thumbCache.get(item.id);
      if (cached) {
        const img = new Image();
        img.onload = () => { ph.remove(); cv.replaceWith(img); };
        img.src = cached;
      } else {
        lazyPaint(cv, ph, item);
      }
      const b = el("span", "badge");
      b.textContent = (item.pack || "") + " · " + (item.nTracks || 0) + " 轨";
      thumb.appendChild(b);
      const conf = el("span", "badge r");
      conf.textContent = item.confidence === "高" ? "高置信" : (item.confidence === "中" ? "中" : "低");
      if (item.confidence === "低") conf.style.color = "#A45B4B";
      thumb.appendChild(conf);
    }

    const grip = el("div", "grip");
    grip.title = "拖进混搭台";
    grip.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><circle cx="4" cy="3" r="1.2"/><circle cx="8" cy="3" r="1.2"/><circle cx="4" cy="6" r="1.2"/><circle cx="8" cy="6" r="1.2"/><circle cx="4" cy="9" r="1.2"/><circle cx="8" cy="9" r="1.2"/></svg>';
    thumb.appendChild(grip);

    const delBtn = el("button", "del");
    delBtn.type = "button";
    delBtn.title = "移到回收站";
    delBtn.setAttribute("draggable", "false");
    delBtn.textContent = "✕";
    delBtn.addEventListener("pointerdown", ev => ev.stopPropagation());
    delBtn.addEventListener("click", ev => {
      ev.stopPropagation();
      ev.preventDefault();
      deleteItem(item, c);
    });
    thumb.appendChild(delBtn);

    const meta = el("div", "meta");
    const h3 = el("h3");
    h3.innerHTML = `<span></span><em></em>`;
    h3.querySelector("span").textContent = item.zh || item.en || "未命名";
    // Atlas 卡没有中文名，标题就用英文；编号留给下面那行，别重复两次
    h3.querySelector("em").textContent = item.zh ? (item.en || "") : (item.src === "atlas" ? "" : (item.id || ""));
    const sub = el("p", "sub");
    if (item.kind === "style") {
      if (item.src === "atlas") {
        sub.innerHTML = `<i class="k">${item.catLabel}</i><i>·</i><i>${item.era}</i><i>·</i><i>${item.label || item.id}</i>`;
      } else {
        sub.innerHTML = `<i class="k">${item.catLabel || item.cat}</i><i>·</i><i>${item.lz}</i><i>·</i><i>${(item.affinity && item.affinity.tempo) || ""}</i>`;
      }
    } else {
      sub.innerHTML = `<i class="k">${item.catLabel || item.cat || item.pack}</i><i>·</i><i>#${item.no}</i><i>·</i><i>${item.W}×${item.H}</i><i>·</i><i>${item.cycle}s</i>`;
    }
    meta.appendChild(h3); meta.appendChild(sub);

    c.appendChild(thumb); c.appendChild(meta);

    c.draggable = true;
    c.addEventListener("click", () => openPanel(item, c));
    c.addEventListener("dragstart", ev => {
      const payload = JSON.stringify({ kind: item.kind, id: item.id, zh: item.zh, en: item.en, pack: item.pack });
      try {
        ev.dataTransfer.setData("application/x-atlas", payload);
        ev.dataTransfer.setData("text/plain", payload);
        ev.dataTransfer.effectAllowed = "copy";
      } catch (e) {}
      c.classList.add("drag");
      if (state.mixerOpen) document.getElementById("mwrap").classList.add("dropping");
    });
    c.addEventListener("dragend", () => {
      c.classList.remove("drag");
      document.getElementById("mwrap").classList.remove("dropping");
    });
    return c;
  }

  /* ---------- 缩略图：先画一帧，进视口后转为播放 ---------- */
  const visIO = ("IntersectionObserver" in window) ? new IntersectionObserver(entries => {
    entries.forEach(e => {
      const cv = e.target;
      const id = cv.dataset.sid;
      if (!id) return;
      if (e.isIntersecting) {
        const item = MOT.find(m => m.id === id);
        if (item) poolAdd(cv, item);   // 进视口就一直动
      } else {
        poolRemove(cv);
        // 离得远了就把位图缩掉（rootMargin 之外再走一段才算凉）
        const r = cv.getBoundingClientRect();
        if (r.bottom < -900 || r.top > innerHeight + 900) coolCanvas(cv);
      }
    });
  }, { rootMargin: "160px 0px" }) : null;

  function lazyPaint(cv, ph, item) {
    cv.dataset.sid = item.id;
    loadAndPaint(cv, ph, item);
    if (visIO) visIO.observe(cv);
  }

  /* ---------- 视口内才播：单 rAF 池 ----------
     规则：卡片进入视口 → 加入播放池；离开视口 → 移出（停在最后一帧）。
     只用一个 rAF 驱动全部，按"可见数量"动态限帧，避免 20 张卡各跑一条时间线。
     播放走原版包（mixer/packview.js），不再用扁平化骨架。 */
  const POOL = {
    live: new Map(),      // canvas -> { item, key, pk, t0 }
    raf: 0,
    paused: false,
    last: 0,
    fps: 24
  };

  function poolAdd(cv, item) {
    if (!cv || !item) return;
    const PV = window.AtlasPackView;
    if (!PV) return;
    const key = PV.keyOf(item);
    if (!key) return;
    if (cv.__cold) cv.__cold = false;
    let ent = POOL.live.get(cv);
    if (!ent) {
      // 一页最多 96 张，播放池放宽到 32；再多就按进入顺序踢掉旧的（它停在最后一帧，看不出来）
      if (POOL.live.size >= 32) {
        const first = POOL.live.keys().next();
        if (!first.done) POOL.live.delete(first.value);
      }
      const pk = PV.get(key.pack);
      const cyc = (pk && pk.cycle) || 4;
      // 每张卡随机错开相位，否则 24 张整齐划一地动，看着像假图
      ent = { item, key, pk, t0: performance.now() - Math.random() * cyc * 1000 };
      POOL.live.set(cv, ent);
    }
    if (!ent.pk) {
      PV.load(key.pack).then(p => {
        if (p) { ent.pk = p; poolKick(); }
      });
    }
    poolKick();
  }
  function poolRemove(cv) {
    POOL.live.delete(cv);
  }
  /* 不再按"可见张数"降帧：分页之后同屏就 20 多张，直接跟着刷新率跑。
     只保留一个自适应的安全阀 —— 某帧算画超过 26ms，就隔帧更新，别把整页拖成幻灯片。 */
  function poolKick() {
    if (POOL.raf || POOL.paused || !POOL.live.size) return;
    POOL.last = 0;
    POOL.cost = 0;
    let skip = false;
    const loop = (now) => {
      POOL.raf = 0;
      if (POOL.paused || !POOL.live.size) return;
      if (skip) { skip = false; POOL.raf = requestAnimationFrame(loop); return; }
      const PV = window.AtlasPackView;
      const t0 = performance.now();
      POOL.live.forEach((ent, cv) => {
        if (!cv.isConnected) { POOL.live.delete(cv); return; }
        if (!ent.pk || !PV) return;
        const cyc = ent.pk.cycle || 4;
        PV.paint(cv, ent.pk, ent.key.no, ((now - ent.t0) / 1000) % cyc);
      });
      const cost = performance.now() - t0;
      POOL.cost = POOL.cost ? POOL.cost * 0.7 + cost * 0.3 : cost;
      if (POOL.cost > 26 && POOL.live.size > 6) skip = true;
      POOL.raf = requestAnimationFrame(loop);
    };
    POOL.raf = requestAnimationFrame(loop);
  }
  function poolPause(on) {
    POOL.paused = !!on;
    if (!on) poolKick();
  }


  function loadAndPaint(cv, ph, item) {
    if (SK[item.id]) { renderThumb(cv, ph, item, SK[item.id]); return; }
    if (pending.has(item.id)) return;
    pending.add(item.id);
    ensurePack(item.pack).then(() => {
      pending.delete(item.id);
      const sk = SK[item.id];
      if (sk) renderThumb(cv, ph, item, sk);
      else if (ph) ph.textContent = "骨架缺失";
    });
  }

  function renderThumb(cv, ph, item, sk) {
    if (!cv.isConnected) return;
    paint(cv, sk, tokenFor(item));
    if (ph) ph.remove();
    // 纯图片类（artstyle 等）抽不出形状，给个说明；已经跑原版渲染的卡不需要这句
    if ((item.nTracks || 0) < 6 && !cv.dataset.real) {
      const note = el("span", "ph empty-note");
      note.textContent = "骨架极简 · 建议复用原效果";
      cv.parentNode.appendChild(note);
    }
  }

  /* ---------- 列表渲染 ---------- */
  function matches(item, skipFacet) {
    if (DELETED.has(item.id)) return false;
    if (state.filter === "motion" && item.kind !== "motion") return false;
    if (state.filter === "style" && item.kind !== "style") return false;
    if (state.chip !== "all") {
      if (item.kind === "motion" && item.pack !== state.chip) return false;
      if (item.kind === "style" && item.cat !== state.chip) return false;
    }
    if (!passTags(item, skipFacet)) return false;
    if (!state.q) return true;
    const q = state.q.toLowerCase();
    const bodyTxt = (item.body || []).map(b => b.label + " " + b.text).join(" ");
    const hay = [item.zh, item.en, item.catLabel, item.pack, item.ask, item.summary, item.prompt, item.intro,
      item.era, item.decade, item.caption, item.credit, item.distinction, bodyTxt,
      (item.highlights || []).join(" "), (item.tags || []).join(" ")]
      .filter(Boolean).join(" ").toLowerCase();
    return hay.indexOf(q) >= 0;
  }

  function sorted(list) {
    const arr = list.slice();
    if (state.sort === "tracks") arr.sort((a, b) => (b.nTracks || 0) - (a.nTracks || 0));
    else if (state.sort === "name") arr.sort((a, b) => String(a.zh || a.en).localeCompare(String(b.zh || b.en), "zh"));
    else if (state.sort === "era") {
      arr.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "motion" ? -1 : 1;
        if (a.kind === "motion") return (parseInt(a.no, 10) || 0) - (parseInt(b.no, 10) || 0);
        return (parseInt(a.era, 10) || 0) - (parseInt(b.era, 10) || 0) || (a.slide || 0) - (b.slide || 0);
      });
    }
    else if (state.sort === "conf") {
      const r = { "高": 0, "中": 1, "低": 2 };
      arr.sort((a, b) => (r[a.confidence] ?? 3) - (r[b.confidence] ?? 3) || (b.nTracks || 0) - (a.nTracks || 0));
    } else {
      // 包按"画面信息量"排：图片类（artstyle）沉底，别让首屏一片空白
      const PACK_ORDER = ["motion", "motion2", "ui", "camera", "camera2", "photo", "lp", "lp2", "lp3", "diagram", "artstyle"];
      const rank = p => { const i = PACK_ORDER.indexOf(p); return i < 0 ? 90 : i; };
      arr.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "motion" ? -1 : 1;
        const d = rank(a.pack) - rank(b.pack);
        if (d) return d;
        return (parseInt(a.no, 10) || 0) - (parseInt(b.no, 10) || 0);
      });
    }
    return arr;
  }

  let lastSig = "", lastPage = 0, booting = true;
  function filterSig() {
    return [
      state.filter, state.chip, state.q, state.sort, state.pageSize,
      TAGS.facets.map(f => [...state.tags[f.key]].sort().join(",")).join("|")
    ].join("§");
  }

  function render(reset) {
    const grid = $("#grid");
    const sig = filterSig();
    if (sig !== lastSig) { lastSig = sig; if (!booting) state.pageNo = 1; }   // 条件一变就回第一页（首次带 ?n= 打开时不重置）
    const all = sorted([...MOT, ...STY].filter(matches));
    $("#cnt").textContent = all.length;
    $("#empty").hidden = all.length > 0;

    const size = state.pageSize;
    const pages = Math.max(1, Math.ceil(all.length / size));
    if (state.pageNo > pages) state.pageNo = pages;
    if (state.pageNo < 1) state.pageNo = 1;
    const from = (state.pageNo - 1) * size;

    if (reset || state.pageNo !== lastPage) {
      grid.innerHTML = "";
      const slice = all.slice(from, from + size);
      const frag = document.createDocumentFragment();
      slice.forEach(it => frag.appendChild(cardFor(it)));
      grid.appendChild(frag);
      lastPage = state.pageNo;
      // 只预取"下一页"要用的包，翻页时不至于空一片
      const next = all.slice(from + size, from + size * 2);
      setTimeout(() => [...new Set(next.map(x => x.pack).filter(Boolean))].forEach(p => ensurePack(p)), 400);
    }
    renderPager(all.length);
    if (Object.keys(facetEls).length) paintFacets();
    if (!state.mixerOpen) writeURL();
    booting = false;
  }

  /* ---------- 分页器 ---------- */
  function pageList(cur, total) {
    // 1 … 4 5 [6] 7 8 … 20
    const out = [];
    const add = (n) => out.push(n);
    if (total <= 9) { for (let i = 1; i <= total; i++) add(i); return out; }
    add(1);
    if (cur > 4) out.push("…");
    const s = Math.max(2, cur - 2), e = Math.min(total - 1, cur + 2);
    for (let i = s; i <= e; i++) add(i);
    if (cur < total - 3) out.push("…");
    add(total);
    return out;
  }

  function renderPager(total) {
    const host = $("#pager");
    const pages = Math.max(1, Math.ceil(total / state.pageSize));
    host.innerHTML = "";
    host.hidden = pages <= 1;
    if (pages <= 1) { host.hidden = true; return; }

    const mk = (label, page, opts) => {
      const b = el("button");
      b.textContent = label;
      if (opts && opts.disabled) b.disabled = true;
      if (opts && opts.on) b.classList.add("on");
      if (page != null) b.addEventListener("click", () => {
        state.pageNo = page;
        render(true);
        window.scrollTo({ top: 0, behavior: "smooth" });
        paintFacets();
      });
      return b;
    };

    host.appendChild(mk("‹", state.pageNo - 1, { disabled: state.pageNo === 1 }));
    pageList(state.pageNo, pages).forEach(p => {
      if (p === "…") { const s = el("span", "gap"); s.textContent = "…"; host.appendChild(s); }
      else host.appendChild(mk(String(p), p, { on: p === state.pageNo }));
    });
    host.appendChild(mk("›", state.pageNo + 1, { disabled: state.pageNo === pages }));

    const info = el("span", "pinfo");
    info.textContent = `第 ${state.pageNo} / ${pages} 页 · 共 ${total} 条`;
    host.appendChild(info);
  }

  /* ---------- chips ---------- */
  function buildChips() {
    const hosts = $("#chips");
    hosts.innerHTML = "";
    const packs = new Map();
    MOT.forEach(m => packs.set(m.pack, (packs.get(m.pack) || 0) + 1));

    const mk = (val, label, n) => {
      const b = el("button", "chip");
      b.dataset.chip = val;
      b.innerHTML = label + (n != null ? `<i>${n}</i>` : "");
      b.addEventListener("click", () => {
        state.chip = val;
        hosts.querySelectorAll(".chip").forEach(x => x.classList.toggle("on", x.dataset.chip === val));
        render(true);
      });
      if (val === state.chip) b.classList.add("on");
      return b;
    };

    hosts.appendChild(mk("all", "全部包"));
    [...packs.entries()].sort((a, b) => b[1] - a[1]).forEach(([p, n]) => hosts.appendChild(mk(p, p, n)));

    // 风格：手写 8 条的 cat + 全量 504 的两大类
    const styleCats = new Map();
    STY.forEach(s => {
      const k = s.src === "atlas" ? s.cat : s.cat;
      const label = s.src === "atlas" ? s.catLabel : (s.catLabel || s.cat);
      const cur = styleCats.get(k);
      if (cur) cur.n++;
      else styleCats.set(k, { label, n: 1 });
    });
    styleCats.forEach((v, k) => hosts.appendChild(mk(k, v.label, v.n)));
  }

  /* ---------- 语义标签（7 组 facet） ---------- */
  const TAGS = window.ATLAS_TAGS || { facets: [], items: {} };
  state.tags = Object.create(null);
  TAGS.facets.forEach(f => { state.tags[f.key] = new Set(); });

  function tagsOf(item) {
    return TAGS.items[item.id] || null;
  }

  function passTags(item, skipFacet) {
    const t = tagsOf(item);
    for (const f of TAGS.facets) {
      if (f.key === skipFacet) continue;
      const sel = state.tags[f.key];
      if (!sel || !sel.size) continue;
      if (!t || !t[f.key]) return false;
      let hit = false;
      for (const v of t[f.key]) { if (sel.has(v)) { hit = true; break; } }
      if (!hit) return false;
    }
    return true;
  }

  const facetEls = Object.create(null);

  function buildFacets() {
    const host = $("#facets");
    host.innerHTML = "";
    TAGS.facets.forEach(f => {
      const row = el("div", "frow");
      const lab = el("span", "flabel");
      lab.textContent = f.label;
      row.appendChild(lab);

      const all = el("button", "chip sm");
      all.dataset.all = f.key;
      all.innerHTML = `全部<i class="n">0</i>`;
      all.addEventListener("click", () => {
        state.tags[f.key].clear();
        paintFacets();
        render(true);
      });
      row.appendChild(all);

      const box = el("span", "fbox");
      f.values.forEach(v => {
        const b = el("button", "chip sm");
        b.dataset.k = v.k;
        b.innerHTML = `${v.label}<i class="n">0</i>`;
        b.title = `${f.label} · ${v.label}`;
        b.addEventListener("click", () => {
          const set = state.tags[f.key];
          set.has(v.k) ? set.delete(v.k) : set.add(v.k);
          paintFacets();
          render(true);
        });
        box.appendChild(b);
      });
      row.appendChild(box);
      host.appendChild(row);
      facetEls[f.key] = row;
    });
    paintFacets();
  }

  // 计数：其它条件都算上、自己这组不算，这样同一组里还能来回换
  function paintFacets() {
    let total = 0;
    TAGS.facets.forEach(f => {
      const row = facetEls[f.key];
      if (!row) return;
      const sel = state.tags[f.key];
      total += sel.size;
      let facetTotal = 0;
      const counts = Object.create(null);
      for (const it of ITEMS) {
        if (!matches(it, f.key)) continue;
        facetTotal++;
        const t = tagsOf(it);
        if (t && t[f.key]) for (const v of t[f.key]) counts[v] = (counts[v] || 0) + 1;
      }
      row.querySelectorAll(".chip.sm[data-k]").forEach(b => {
        const k = b.dataset.k;
        const n = counts[k] || 0;
        b.querySelector(".n").textContent = n;
        b.classList.toggle("on", sel.has(k));
        b.disabled = n === 0 && !sel.has(k);
      });
      const allBtn = row.querySelector(".chip.sm[data-all]");
      allBtn.querySelector(".n").textContent = facetTotal;
      allBtn.classList.toggle("on", sel.size === 0);
    });
    $("#fcount").hidden = total === 0;
    $("#btn-clear-f").hidden = total === 0;
    $("#fcount").textContent = "已选 " + total + " 个标签";
    const badge = $("#ftoggle-n");           // 窄屏折叠按钮上的角标
    if (badge) { badge.hidden = total === 0; badge.textContent = total; }
  }

  /* ---------- 详情侧栏 ---------- */
  /* ---------- 详情懒加载 ----------
     504 条全文 2 MB，首屏不能跟着下。列表只带 intro（≤160 字），
     点开某条才拉 styles/detail/<id>.json，拉过的进内存 Map。 */
  const DETAIL = new Map();       // id -> detail
  const DETAIL_WAIT = new Map();  // id -> [resolve...]
  let tokensPromise = null;

  function loadTokens() {
    // 504 条色彩 token 只有混搭台和"折算 token"那块要用，等真需要了再加载
    if (window.ATLAS_TOKENS_FULL) return Promise.resolve();
    if (tokensPromise) return tokensPromise;
    tokensPromise = new Promise((res) => {
      const s = document.createElement("script");
      s.src = "styles/tokens-full.js";
      s.onload = () => { TOK_BY_ID = new Map((window.ATLAS_TOKENS_FULL || []).map(t => [t.id, t])); res(); };
      s.onerror = () => res();
      document.head.appendChild(s);
    });
    return tokensPromise;
  }

  let detailBundle = null;
  function ensureDetailsBundle() {
    // file:// 下 fetch 不可用，退回整包（2 MB，本地读盘，只加载一次）
    if (window.ATLAS_DETAILS) return Promise.resolve(window.ATLAS_DETAILS);
    if (detailBundle) return detailBundle;
    detailBundle = new Promise((res) => {
      const s = document.createElement("script");
      s.src = "styles/details.js";
      s.onload = () => res(window.ATLAS_DETAILS || {});
      s.onerror = () => res({});
      document.head.appendChild(s);
    });
    return detailBundle;
  }

  function loadDetail(id) {
    if (DETAIL.has(id)) return Promise.resolve(DETAIL.get(id));
    if (DETAIL_WAIT.has(id)) return new Promise(r => DETAIL_WAIT.get(id).push(r));
    const waiters = [];
    DETAIL_WAIT.set(id, waiters);
    const done = (d) => {
      if (d) DETAIL.set(id, d);
      DETAIL_WAIT.delete(id);
      waiters.forEach(w => w(d));
      return d;
    };
    return fetch(`styles/detail/${encodeURIComponent(id)}.json`)
      .then(r => { if (!r.ok) throw new Error("nf"); return r.json(); })
      .catch(() => ensureDetailsBundle().then(all => all[id] || null))
      .then(done);
  }

  function openPanel(item, cardEl) {
    document.querySelectorAll(".card.sel").forEach(c => c.classList.remove("sel"));
    if (cardEl) cardEl.classList.add("sel");
    state.picked = item;

    const body = $("#pbody");
    body.innerHTML = "";

    // 第一次点开 Atlas 风格：先给个壳，详情和 token 一起到齐后整块重画
    if (item.src === "atlas" && !item.__hydrated) {
      const pv = el("div", "pv");
      if (item.image) {
        const img = document.createElement("img");
        img.src = item.image; img.style.cssText = "display:block;width:100%";
        pv.appendChild(img);
      }
      body.appendChild(pv);
      const h2 = el("h2");
      h2.innerHTML = `<span></span><em>${item.label || item.id}</em>`;
      h2.querySelector("span").textContent = item.en || item.id;
      body.appendChild(h2);
      const tip = el("p");
      tip.style.cssText = "font-size:12px;color:#9B9FA6;margin:6px 0 0";
      tip.textContent = "正在读取详情…";
      body.appendChild(tip);
      showPanel();

      Promise.all([loadDetail(item.id), loadTokens()]).then(([d]) => {
        if (d) Object.assign(item, d);      // 详情字段并回卡片数据
        item.__hydrated = !!d;
        if (state.picked === item) openPanel(item, cardEl);
      });
      return;
    }

    if (item.kind === "motion") {
      const pv = el("div", "pv");
      const cv = document.createElement("canvas");
      pv.appendChild(cv);
      body.appendChild(pv);
      const PV = window.AtlasPackView;
      if (PV) {
        // 弹窗大预览也跑原版包：先给个占位高度，包到了直接播
        const pk0 = PV.get(item.pack);
        const w0 = (pk0 && pk0.width) || 539, h0 = (pk0 && pk0.height) || 208;
        cv.style.width = "100%";
        cv.style.display = "block";
        cv.style.aspectRatio = `${w0} / ${h0}`;
        if (PV.get(item.pack)) startPackStage(cv, item);
        else PV.load(item.pack).then(() => startPackStage(cv, item));
      } else {
        ensurePack(item.pack).then(() => {
          const sk = SK[item.id];
          if (!sk) return;
          startStage(cv, sk, tokenFor(item));
        });
      }
    } else if (item.src === "atlas") {
      const pv = el("div", "pv");
      if (item.image) {
        const img = document.createElement("img");
        img.src = item.image;
        img.style.cssText = "display:block;width:100%";
        pv.appendChild(img);
      }
      body.appendChild(pv);
    } else {
      const pv = el("div", "pv");
      const bars = el("div", "swatches");
      bars.style.height = "96px";
      [item.palette.bg, item.palette.surface, item.palette.line, ...item.palette.accent].forEach(c => {
        const i = document.createElement("i"); i.style.background = c; bars.appendChild(i);
      });
      pv.appendChild(bars);
      body.appendChild(pv);
    }

    const h2 = el("h2");
    h2.innerHTML = `<span></span><em></em>`;
    h2.querySelector("span").textContent = item.zh || item.en;
    h2.querySelector("em").textContent = item.zh ? (item.en || "") : "";
    body.appendChild(h2);

    const pills = el("div", "pills");
    const P = (t) => { const s = el("span", "pill"); s.textContent = t; pills.appendChild(s); };
    if (item.kind === "motion") {
      P("动效"); P(item.pack + " #" + item.no); P(item.W + "×" + item.H); P("cycle " + item.cycle + "s");
      P((item.nTracks || 0) + " 轨"); P("置信 " + (item.confidence || "-"));
    } else if (item.src === "atlas") {
      P(item.catLabel); P(item.era); P(item.label || item.id); if (item.font) P("字 " + item.font);
    } else {
      P("风格"); P(item.catLabel || item.cat); P(item.lz); P((item.affinity && item.affinity.prefers || []).join(" / "));
    }
    body.appendChild(pills);

    // 语义标签：点一下就等于在筛选区勾上它，方便顺着一条线索看同类
    const tg = tagsOf(item);
    if (tg && Object.keys(tg).length) {
      const row = el("div", "ptags");
      TAGS.facets.forEach(f => {
        const vals = tg[f.key] || [];
        vals.forEach(k => {
          const v = f.values.find(x => x.k === k);
          if (!v) return;
          const b = el("button", "chip sm");
          b.textContent = v.label;
          b.title = `${f.label} · ${v.label} — 点一下按它筛选`;
          b.addEventListener("click", () => {
            state.tags[f.key].add(k);
            closePanel();
            render(true);
            window.scrollTo({ top: 0, behavior: "smooth" });
            toast(`已筛：${v.label}`);
          });
          row.appendChild(b);
        });
      });
      body.appendChild(row);
    }

    const sec = (title, html) => {
      const s = el("div", "sec");
      const h = el("h4"); h.textContent = title; s.appendChild(h);
      if (typeof html === "string") { const p = el("p"); p.innerHTML = html; s.appendChild(p); }
      else if (html) s.appendChild(html);
      body.appendChild(s);
      return s;
    };

    if (item.kind === "motion") {
      if (item.summary) sec("画面内容", item.summary);
      if (item.ask) sec("一句话意图", item.ask);
      if (item.lost && item.lost.length) sec("抽取时丢了什么", item.lost.map(x => "· " + x).join("<br>"));
    } else if (item.src === "atlas") {
      if (item.caption) sec("原图说明", item.caption);
      (item.body || []).forEach(b => sec(b.label, b.text));
      if (item.distinction) sec("别搞混", item.distinction);
      if (item.highlights && item.highlights.length) sec("关键特征", item.highlights.map(x => "· " + x).join("<br>"));
      const pre = el("pre"); pre.textContent = item.prompt || "";
      sec("提示词（可直接粘给出图模型）", pre);
      const tk = tokOf(item.id) || item.token;
      if (tk) {
        const box = el("div");
        const bars = el("div", "swatches");
        bars.style.cssText = "height:34px;border-radius:7px;overflow:hidden;margin-bottom:8px";
        [tk.palette.bg, tk.palette.surface, tk.palette.line, ...tk.palette.accent].forEach(c => {
          const i = document.createElement("i"); i.style.background = c; bars.appendChild(i);
        });
        box.appendChild(bars);
        const line = el("p");
        line.style.cssText = "margin:0;font-size:11.5px;color:#7C8087";
        line.textContent = `${tk.lz} · ${tk.affinity.tempo} · 颗粒 ${tk.texture.grain} · 发光 ${tk.light.glow} · ${tk.type.family.split(",")[0]}`;
        box.appendChild(line);
        sec("折算出的 token（可直接拖进混搭台）", box);
      }
      if (item.credit) sec("版权 / 出处", item.credit);
      if (item.sourceUrl) {
        const a = document.createElement("a");
        a.href = item.sourceUrl; a.target = "_blank"; a.rel = "noreferrer";
        a.textContent = "原始来源 ↗";
        a.style.cssText = "font-size:12px;color:#4C6C8F";
        sec("链接", a);
      }
    } else {
      if (item.intro) sec("适合用来", item.intro);
      const pre = el("pre"); pre.textContent = item.prompt || "";
      sec("风格提示词（可直接粘给出图模型）", pre);
    }

    const row = el("div", "prow");
    const b1 = el("button", "primary");
    const feedable = item.kind === "motion" || item.src === "token" || !!tokOf(item.id) || !!item.token;
    if (feedable) {
      b1.textContent = item.kind === "motion" ? "送进混搭台 →" : "用作风格 →";
      b1.addEventListener("click", () => feed(item, true));
    } else {
      b1.textContent = "复制提示词 →";
      b1.addEventListener("click", () => copy(item.prompt || ""));
    }
    const b2 = el("button");
    b2.textContent = feedable ? "复制提示词" : "复制原文";
    b2.addEventListener("click", () => {
      const txt = item.kind === "style"
        ? (item.prompt || "")
        : [item.zh, item.en, item.summary, item.ask].filter(Boolean).join("\n");
      copy(txt);
    });
    row.appendChild(b1); row.appendChild(b2);
    if (!feedable) {
      const note = el("p");
      note.style.cssText = "margin:8px 0 0;font-size:11.5px;color:#9B9FA6";
      note.textContent = "这条风格还没生成 token，暂时不能直接进混搭台；提示词可复制使用。";
      body.appendChild(row); body.appendChild(note);
    } else {
      body.appendChild(row);
    }

    // 详情栏里也能删，不用非要回卡片上找那个小叉
    const delRow = el("div", "prow");
    delRow.style.marginTop = "8px";
    const bDel = el("button", "del-flat");
    bDel.textContent = "移到回收站";
    bDel.addEventListener("click", () => {
      deleteItem(item);
      closePanel();
    });
    delRow.appendChild(bDel);
    body.appendChild(delRow);

    showPanel();
  }

  /* 弹窗里的大图要真动起来：用独立 rAF，关窗即停 */
  let stageRaf = 0, stageCv = null, stageGen = 0;
  function stopStage() {
    stageGen++;                       // 让所有旧循环自杀，否则残留的 rAF 会互相抢画布 → 一帧内容一帧空白
    if (stageRaf) cancelAnimationFrame(stageRaf);
    stageRaf = 0; stageCv = null;
  }
  /* 弹窗大预览：原版包播放 */
  function startPackStage(cv, item) {
    const PV = window.AtlasPackView;
    const key = PV && PV.keyOf(item);
    const pk = key && PV.get(key.pack);
    if (!pk) return;
    stopStage();
    stageCv = cv;
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const cyc = pk.cycle || 4;
    /* 从「最有信息量的一帧」起步：否则很多包的开头是空场，一开窗看着像没渲染 */
    const p0 = PV.poster(pk, key.no) || 0;
    const t0 = performance.now() - p0 * 1000;
    /* 先同步补一帧，避免弹窗打开的头几帧是空白 */
    try {
      const w0 = cv.clientWidth || 800;
      const h0 = Math.round(w0 * (pk.height || 208) / (pk.width || 539));
      cv.width = Math.round(w0 * Math.min(2, Math.max(1, window.devicePixelRatio || 1)));
      cv.height = Math.round(h0 * Math.min(2, Math.max(1, window.devicePixelRatio || 1)));
      PV.paint(cv, pk, key.no, p0);
    } catch (e) { /* 尺寸异常就交给下面的循环 */ }
    const gen = stageGen;
    const loop = (now) => {
      if (gen !== stageGen || !cv.isConnected) { return; }
      const cw = cv.clientWidth || 800;
      const ch = Math.round(cw * (pk.height || 208) / (pk.width || 539));
      const bw = Math.round(cw * dpr), bh = Math.round(ch * dpr);
      if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
      PV.paint(cv, pk, key.no, ((now - t0) / 1000) % cyc);
      stageRaf = requestAnimationFrame(loop);
    };
    stageRaf = requestAnimationFrame(loop);
  }

  function startStage(cv, sk, tk) {
    stopStage();
    stageCv = cv;
    const t0 = performance.now();
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const cyc = sk.cycle || 4;
    const gen = stageGen;
    const loop = (now) => {
      if (gen !== stageGen || !cv.isConnected) { return; }
      const cw = cv.clientWidth || 800;
      const ch = Math.round(cw * (sk.H || 208) / (sk.W || 539));
      const bw = Math.round(cw * dpr), bh = Math.round(ch * dpr);
      if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
      const t = ((now - t0) / 1000) % cyc;
      paint(cv, sk, tk, t / cyc);
      stageRaf = requestAnimationFrame(loop);
    };
    stageRaf = requestAnimationFrame(loop);
  }

  function showPanel() {
    const wrap = $("#pwrap");
    wrap.hidden = false;
    document.body.style.overflow = "hidden";
    poolPause(true);            // 弹窗盖住列表，列表里的动画停掉
    const panel = $("#panel");
    requestAnimationFrame(() => panel.classList.add("on"));
  }

  function closePanel() {
    stopStage();
    const wrap = $("#pwrap");
    const panel = $("#panel");
    panel.classList.remove("on");
    setTimeout(() => { if (!panel.classList.contains("on")) wrap.hidden = true; }, 200);
    document.body.style.overflow = "";
    if (!state.mixerOpen) poolPause(false);
    document.querySelectorAll(".card.sel").forEach(c => c.classList.remove("sel"));
    state.picked = null;
  }

  /* ---------- 混搭台浮窗 ---------- */
  function openMixer() {
    const wrap = $("#mwrap");
    wrap.hidden = false;
    state.mixerOpen = true;
    poolPause(true);              // 浮窗盖住库，库里的动画停掉省 CPU
    if (!state.mixerReady) {
      const f = $("#mframe");
      f.src = "mixer/index.html?embed=1";
      f.addEventListener("load", () => {
        state.mixerReady = true;
        $("#mload").hidden = true;
      });
    }
    document.getElementById("mixdot").hidden = false;
  }

  function closeMixer() {
    $("#mwrap").hidden = true;
    state.mixerOpen = false;
    poolPause(false);
  }

  function feed(item, openFirst) {
    const doFeed = () => {
      const f = $("#mframe");
      if (!f.contentWindow) return;
      f.contentWindow.postMessage({ type: "atlas-feed", items: [{ kind: item.kind, id: item.id, zh: item.zh, en: item.en, pack: item.pack }] }, "*");
      toast((item.kind === "motion" ? "已送入动效槽：" : "已送入风格槽：") + item.zh);
    };
    if (openFirst && !state.mixerOpen) {
      state.mixerReady = false;                 // 首次打开需要等 load
      openMixer();
      const f = $("#mframe");
      const once = () => { f.removeEventListener("load", once); setTimeout(doFeed, 260); };
      if (!state.mixerReady) f.addEventListener("load", once);
      else setTimeout(doFeed, 260);
    } else {
      if (!state.mixerOpen) openMixer();
      setTimeout(doFeed, state.mixerReady ? 60 : 600);
    }
  }

  /* ---------- 回收站界面 ---------- */
  const tPicked = new Set();

  function openTrash() {
    const w = $("#twrap");
    w.hidden = false;
    poolPause(true);
    renderTrash();
  }
  function closeTrash() {
    const w = $("#twrap");
    if (w.hidden) return;
    w.hidden = true;
    tPicked.clear();
    if (!state.mixerOpen) poolPause($("#btn-pause-lib").classList.contains("on"));
  }

  function renderTrash() {
    const grid = $("#tgrid");
    grid.innerHTML = "";
    $("#tempty").hidden = TRASH.length > 0;
    $("#thint").textContent = TRASH.length
      ? `${TRASH.length} 张卡在回收站里，还原后会回到原来的位置`
      : "删掉的卡片会先放在这里，随时能还原";
    $("#tpick-all").textContent = (tPicked.size && tPicked.size === TRASH.length) ? "取消全选" : "全选";

    TRASH.forEach(entry => grid.appendChild(trashCardFor(entry)));
    updateSelFoot();
  }

  function updateSelFoot() {
    const n = tPicked.size;
    $("#tsel").textContent = n ? `已选 ${n} 张` : "未选";
    $("#trestore-sel").disabled = !n;
    $("#tpurge-sel").disabled = !n;
    $("#trestore-sel").style.opacity = n ? 1 : .45;
    $("#tpurge-sel").style.opacity = n ? 1 : .45;
  }

  function trashCardFor(entry) {
    const c = el("article", "card tcard");
    const thumb = el("div", "thumb");

    if (entry.kind === "motion") {
      const cv = document.createElement("canvas");
      thumb.appendChild(cv);
      ensurePack(entry.pack).then(() => {
        const sk = SK[entry.id];
        if (sk && cv.isConnected) paint(cv, sk, tokenFor(entry));
        else if (cv.isConnected) { cv.remove(); styleSwatch(thumb, { palette: { bg: "#EFECE5", surface: "#E6E2D9", line: "#D8D3C8", accent: ["#C9C2B4"] }, lz: "" }); }
      });
      const b = el("span", "badge");
      b.textContent = (entry.pack || "") + " · " + (entry.nTracks || 0) + " 轨";
      thumb.appendChild(b);
    } else if (entry.image) {
      const img = document.createElement("img");
      img.loading = "lazy";
      img.src = entry.image;
      img.alt = entry.en || entry.zh || "";
      thumb.appendChild(img);
      const era = el("span", "badge");
      era.textContent = (entry.era || "") + (entry.id ? " · " + entry.id : "");
      thumb.appendChild(era);
    } else {
      styleSwatch(thumb, entry.palette ? entry : { palette: { bg: "#EFECE5", surface: "#E6E2D9", line: "#D8D3C8", accent: ["#C9C2B4"] }, lz: entry.lz || "" });
    }

    const meta = el("div", "meta");
    const h3 = el("h3");
    h3.innerHTML = `<span></span><em></em>`;
    h3.querySelector("span").textContent = entry.zh || entry.en || entry.id;
    h3.querySelector("em").textContent = entry.zh ? (entry.en || "") : (entry.id || "");
    const sub = el("p", "sub");
    sub.innerHTML = `<i>${timeAgo(entry.at)}</i>`;
    meta.appendChild(h3); meta.appendChild(sub);

    const row = el("div", "row");
    const b1 = el("button"); b1.textContent = "↩ 还原";
    b1.addEventListener("click", ev => { ev.stopPropagation(); restoreItem(entry.id); });
    const b2 = el("button", "rm"); b2.textContent = "永久删除";
    b2.addEventListener("click", ev => {
      ev.stopPropagation();
      if (!confirm(`永久删除「${entry.zh || entry.en || entry.id}」？不可撤销。`)) return;
      purgeItem(entry.id);
    });
    row.appendChild(b1); row.appendChild(b2);
    meta.appendChild(row);

    c.appendChild(thumb); c.appendChild(meta);
    if (tPicked.has(entry.id)) c.classList.add("pick");
    c.addEventListener("click", () => {
      if (tPicked.has(entry.id)) { tPicked.delete(entry.id); c.classList.remove("pick"); }
      else { tPicked.add(entry.id); c.classList.add("pick"); }
      updateSelFoot();
      $("#tpick-all").textContent = (tPicked.size && tPicked.size === TRASH.length) ? "取消全选" : "全选";
    });
    return c;
  }

  function timeAgo(ts) {
    if (!ts) return "已删除";
    const d = Math.floor((Date.now() - ts) / 1000);
    if (d < 60) return "刚刚删除";
    if (d < 3600) return Math.floor(d / 60) + " 分钟前删除";
    if (d < 86400) return Math.floor(d / 3600) + " 小时前删除";
    const dt = new Date(ts);
    return `${dt.getMonth() + 1} 月 ${dt.getDate()} 日删除`;
  }

  /* ---------- 小工具 ---------- */
  let toastTimer = 0;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    requestAnimationFrame(() => t.classList.add("on"));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      t.classList.remove("on");
      setTimeout(() => { t.hidden = true; }, 200);
    }, 1800);
  }

  function copy(txt) {
    if (!txt) return;
    const done = () => toast("已复制");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done, () => fallback());
    } else fallback();
    function fallback() {
      const ta = document.createElement("textarea");
      ta.value = txt;
      ta.style.cssText = "position:fixed;opacity:0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); done(); } catch (e) { toast("复制失败"); }
      ta.remove();
    }
  }

  /* ---------- 事件绑定 ---------- */
  function bind() {
    const q = $("#q");
    let t = 0;
    q.addEventListener("input", () => {
      q.closest(".searchbox").classList.toggle("hasval", !!q.value);
      clearTimeout(t);
      t = setTimeout(() => { state.q = q.value.trim(); render(true); }, 120);
    });

    document.addEventListener("keydown", e => {
      if (e.key === "/" && document.activeElement !== q) { e.preventDefault(); q.focus(); }
      if (e.key === "Escape") {
        if (!$("#twrap").hidden) closeTrash();
        else if (state.mixerOpen) closeMixer();
        else if (!$("#pwrap").hidden) closePanel();
      }
    });

    $("#seg").addEventListener("click", e => {
      const b = e.target.closest("button");
      if (!b) return;
      state.filter = b.dataset.f;
      $("#seg").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
      render(true);
    });

    $("#sort").addEventListener("change", e => { state.sort = e.target.value; render(true); });

    const btnShare = $("#btn-share");
    if (btnShare) btnShare.addEventListener("click", () => {
      const link = shareLink();
      const n = $("#cnt").textContent;
      copy(link);
      toast(`已复制这一屏的链接（${n} 条）`);
    });
    const ps = $("#psize");
    if (ps) ps.addEventListener("change", e => { state.pageSize = parseInt(e.target.value, 10) || 24; render(true); });
    $("#pclose").addEventListener("click", closePanel);
    $("#pwrap").addEventListener("click", e => {
      if (e.target.closest("[data-pclose]")) closePanel();
    });

    $("#btn-reset").addEventListener("click", () => {
      q.value = "";
      state.q = "";
      state.filter = "all";
      state.chip = "all";
      $("#seg").querySelectorAll("button").forEach(x => x.classList.toggle("on", x.dataset.f === "all"));
      document.querySelectorAll("#chips .chip").forEach((c, i) => c.classList.toggle("on", i === 0));
      TAGS.facets.forEach(f => state.tags[f.key].clear());
      render(true);
      q.focus();
    });

    $("#btn-clear-f").addEventListener("click", () => {
      TAGS.facets.forEach(f => state.tags[f.key].clear());
      render(true);
    });

    // 窄屏「筛选」折叠；计数徽章跟着选中标签走
    const ft = $("#btn-filters");
    if (ft) {
      ft.addEventListener("click", () => {
        const f = document.querySelector(".filters");
        const open = f.classList.toggle("open");
        ft.setAttribute("aria-expanded", open ? "true" : "false");
      });
    }

    const pl = $("#btn-pause-lib");
    pl.addEventListener("click", () => {
      const on = !POOL.paused;
      poolPause(on);
      pl.classList.toggle("on", on);
      pl.textContent = on ? "继续动效" : "暂停动效";
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) poolPause(true);
      else if (!state.mixerOpen && !pl.classList.contains("on")) poolPause(false);
    });

    $("#btn-mixer").addEventListener("click", () => (state.mixerOpen ? closeMixer() : openMixer()));

    /* 回收站 */
    $("#btn-trash").addEventListener("click", openTrash);
    $("#tclose").addEventListener("click", closeTrash);
    $("#twrap").addEventListener("click", e => { if (e.target.dataset.tclose) closeTrash(); });
    $("#tpurge").addEventListener("click", purgeAll);
    $("#tpick-all").addEventListener("click", () => {
      if (tPicked.size === TRASH.length) tPicked.clear();
      else TRASH.forEach(t => tPicked.add(t.id));
      renderTrash();
    });
    $("#trestore-sel").addEventListener("click", () => {
      const ids = [...tPicked];
      tPicked.clear();
      ids.forEach(id => {
        const i = TRASH.findIndex(t => t.id === id);
        if (i >= 0) { TRASH.splice(i, 1); DELETED.delete(id); }
      });
      saveTrash(); render(true); renderTrash();
      toast(`已还原 ${ids.length} 张`);
    });
    $("#tpurge-sel").addEventListener("click", () => {
      const n = tPicked.size;
      if (!n) return;
      if (!confirm(`永久删除选中的 ${n} 张？不可撤销。`)) return;
      const ids = new Set(tPicked);
      TRASH = TRASH.filter(t => !ids.has(t.id));
      tPicked.clear();
      saveTrash(); renderTrash();
      toast(`已永久删除 ${n} 张`);
    });
    syncTrashUI();
    $("#mclose").addEventListener("click", closeMixer);
    $("#mwrap").addEventListener("click", e => { if (e.target.dataset.close) closeMixer(); });
    $("#mreload").addEventListener("click", () => {
      const f = $("#mframe");
      state.mixerReady = false;
      $("#mload").hidden = false;
      f.src = "mixer/index.html?embed=1&r=" + Date.now();
    });

    // 拖到浮窗上松手 → 读 dataTransfer 转给 iframe
    const wrap = $("#mwrap");
    wrap.addEventListener("dragover", e => {
      if (!state.mixerOpen) return;
      e.preventDefault();
      wrap.classList.add("dropping");
    });
    wrap.addEventListener("dragleave", e => {
      if (e.target === wrap) wrap.classList.remove("dropping");
    });
    wrap.addEventListener("drop", e => {
      if (!state.mixerOpen) return;
      e.preventDefault();
      wrap.classList.remove("dropping");
      const raw = (e.dataTransfer && (e.dataTransfer.getData("application/x-atlas") || e.dataTransfer.getData("text/plain"))) || "";
      if (!raw) return;
      try {
        const it = JSON.parse(raw);
        feed(it, false);
      } catch (err) {}
    });

    // iframe 内也接一次（同源/跨源都能用 postMessage，不依赖父文档访问）
    window.addEventListener("message", e => {
      if (!e.data || e.data.type !== "atlas-thumb") return;
    });

    window.addEventListener("resize", () => {
      // 缩略图重绘交给浏览器缩放 canvas 即可，这里只处理侧栏
      if (window.innerWidth < 860) closePanel();
    });
  }

  /* ---------- 启动 ---------- */
  // 三个分段的数字跟着数据走，别写死在 HTML 里
  (function syncSeg() {
    const seg = $("#seg");
    const set = (f, n) => { const b = seg.querySelector(`[data-f="${f}"] b`); if (b) b.textContent = n; };
    set("all", MOT.length + STY.length);
    set("motion", MOT.length);
    set("style", STY.length);
  })();

  readURL();
  buildChips();
  buildFacets();
  syncURLtoUI();
  render(true);
  bind();

  // 首屏先把前 8 条的包预热，滚动时不至于一片"骨架按需载入"
  const warm = [...new Set(MOT.slice(0, 24).map(m => m.pack))];
  warm.forEach(p => ensurePack(p));

  window.__home = { state, MOT, STY, SK, feed, openMixer, ensurePack, refresh: () => render(true), pool: POOL, poolPause };
})();
