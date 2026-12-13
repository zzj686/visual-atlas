/* 原版渲染器垫片 —— 直接跑 Motion Prompt 各包自带的 canvas 代码。
   为什么要有它：骨架（sk/pack-*.js）是「扁平化」录制产物，path 只留下 bbox、
   文字被替换字体族，所以按骨架重画必然和原站不一致（重影/错位就是这么来的）。
   包代码是纯函数 cells[i](ctx, w, h, u)，MIT，已在 credits/LICENSE-motion-prompt.txt 署名。

   暴露 window.AtlasPackView：
     load(pack)        -> Promise<pack|null>     按需注入 packs/<pack>/pack.js
     get(pack)         -> pack|null              已就绪的包
     paint(canvas, pack, no, u, opt) -> bool     把第 no 格画到 canvas（contain 居中）
     poster(pack, no)  -> u                      该格信息量最大的一帧（缓存）
     keyOf(item)       -> {pack, no}             从卡片/骨架对象取包与序号
*/
(function () {
  const BASE = (function () {
    const s = document.currentScript && document.currentScript.src;
    return s ? s.replace(/[^/]*$/, "") : "";
  })();

  const packs = {};        // pack -> Promise
  const bgCache = {};      // "pack#no" -> css color
  const posterCache = {};  // "pack#no" -> u

  function get(pack) {
    const M = window.MotionPrompt;
    return (M && M.packs && M.packs[pack]) || null;
  }

  function load(pack) {
    if (!pack) return Promise.resolve(null);
    const ready = get(pack);
    if (ready) return Promise.resolve(ready);
    if (packs[pack]) return packs[pack];
    packs[pack] = new Promise(res => {
      const s = document.createElement("script");
      s.src = BASE + "packs/" + pack + "/pack.js";
      s.async = true;
      /* file:// 直接双击打开时，浏览器把本地图片当跨域，`crossOrigin="anonymous"` 会让
         Image 直接加载失败（artstyle 这种「只贴生成图」的包就整片空白）。
         注入脚本期间临时摘掉 crossOrigin 赋值，脚本加载完立刻还原 —— 不影响别的代码。 */
      let restore = null;
      if (location.protocol === "file:") {
        const proto = HTMLImageElement.prototype;
        const d = Object.getOwnPropertyDescriptor(proto, "crossOrigin");
        if (d && d.configurable) {
          try {
            Object.defineProperty(proto, "crossOrigin", { configurable: true, get() { return null; }, set() { } });
            restore = () => Object.defineProperty(proto, "crossOrigin", d);
          } catch (e) { restore = null; }
        }
      }
      const done = () => {
        if (restore) { try { restore(); } catch (e) { } restore = null; }
        const p = get(pack);
        // 有 ready（图片包）就等图，省得先给用户看一片空白
        if (p && p.ready && typeof p.ready.then === "function") p.ready.then(() => res(p), () => res(p));
        else res(p);
      };
      s.onload = done;
      s.onerror = () => { if (restore) { try { restore(); } catch (e) { } } packs[pack] = null; res(null); };
      document.head.appendChild(s);
    });
    return packs[pack];
  }

  function keyOf(item) {
    if (!item) return null;
    const pack = item.pack || (item.id && String(item.id).split("#")[0]);
    if (!pack) return null;
    let no = item.cell;
    if (no == null && item.no != null) no = parseInt(item.no, 10) - 1;
    no = Number(no);
    return { pack, no: Number.isFinite(no) ? no : 0 };
  }

  function cellOf(pack, no) {
    const c = pack && pack.cells;
    if (!c || !c.length) return null;
    return c[Math.max(0, Math.min(c.length - 1, no | 0))] || null;
  }

  /* 该格里“东西最多”的一帧：低分辨率试画 32 帧，取偏离平均值最大的那帧。
     卡片不在视口里、或截图定格时用它，比固定 0.62 周期靠谱得多。 */
  function poster(pack, no) {
    const key = pack.id + "#" + no;
    if (posterCache[key] != null) return posterCache[key];
    const fn = cellOf(pack, no);
    if (!fn) return (posterCache[key] = 0);
    const W = pack.width, H = pack.height, cyc = pack.cycle || 4;
    const sw = 96, sh = Math.max(8, Math.round(sw * H / W));
    const off = document.createElement("canvas");
    off.width = sw; off.height = sh;
    const k = off.getContext("2d", { willReadFrequently: true });
    const N = 24, frames = [];
    try {
      for (let i = 0; i < N; i++) {
        const u = cyc * i / N;
        k.setTransform(1, 0, 0, 1, 0, 0);
        k.clearRect(0, 0, sw, sh);
        k.setTransform(sw / W, 0, 0, sh / H, 0, 0);
        try { fn(k, W, H, u); } catch (e) { /* 单帧出错不影响其它帧 */ }
        frames.push(k.getImageData(0, 0, sw, sh).data);
      }
    } catch (e) {
      // file:// 打开时贴图包（artstyle）会把画布染色，读不了像素 —— 给个固定相位
      return (posterCache[key] = cyc * 0.42);
    }
    const n = sw * sh * 4;
    /* 选“内容最多”的那帧：先估出该帧自己的底色（量化直方图取众数），
       再数「明显不同于底色」的像素占比。比方差稳 —— 底色本身没内容，
       方差会被「半个画布是透明/空白」这类情况带偏（diagram 那种先空后组装的包就是这样被选成空帧的）。 */
    let best = 0, bestScore = -1;
    frames.forEach((f, idx) => {
      const bins = new Int32Array(4096), sums = new Float64Array(4096 * 3);
      for (let i = 0; i < n; i += 4) {
        const b = ((f[i] >> 4) << 8) | ((f[i + 1] >> 4) << 4) | (f[i + 2] >> 4);
        bins[b]++;
        sums[b * 3] += f[i]; sums[b * 3 + 1] += f[i + 1]; sums[b * 3 + 2] += f[i + 2];
      }
      let bm = 0, bc = -1;
      for (let b = 0; b < 4096; b++) if (bins[b] > bc) { bc = bins[b]; bm = b; }
      const br = sums[bm * 3] / Math.max(1, bc), bg = sums[bm * 3 + 1] / Math.max(1, bc), bb = sums[bm * 3 + 2] / Math.max(1, bc);
      let ink = 0;
      for (let i = 0; i < n; i += 4) {
        if (Math.abs(f[i] - br) + Math.abs(f[i + 1] - bg) + Math.abs(f[i + 2] - bb) > 48) ink++;
      }
      const score = ink / (n / 4);
      if (score > bestScore) { bestScore = score; best = idx; }
    });
    return (posterCache[key] = cyc * best / N);
  }

  function bgOf(pack, no) {
    const key = pack.id + "#" + no;
    if (bgCache[key]) return bgCache[key];
    const fn = cellOf(pack, no);
    let col = "#0F1A3D";
    if (fn) {
      const off = document.createElement("canvas");
      off.width = 8; off.height = 8;
      const k = off.getContext("2d", { willReadFrequently: true });
      k.setTransform(8 / pack.width, 0, 0, 8 / pack.height, 0, 0);
      try { fn(k, pack.width, pack.height, poster(pack, no)); } catch (e) { }
      try {
        const d = k.getImageData(1, 1, 1, 1).data;
        if (d[3] > 8) col = `rgb(${d[0]},${d[1]},${d[2]})`;
      } catch (e) { }
    }
    bgCache[key] = col;
    return col;
  }

  /* 把一格画进 canvas：等比 contain + 居中，补边用该格背景色，不裁切、不拉伸。 */
  function paint(canvas, pack, no, u, opt) {
    const fn = cellOf(pack, no);
    if (!canvas || !fn) return false;
    const o = opt || {};
    const dpr = o.dpr != null ? o.dpr : Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const W = pack.width, H = pack.height;
    const cw = canvas.clientWidth || o.w || W;
    const ch = canvas.clientHeight || o.h || Math.round(cw * H / W);
    const bw = Math.max(1, Math.round(cw * dpr)), bh = Math.max(1, Math.round(ch * dpr));
    if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, bw, bh);
    const k = Math.min(bw / W, bh / H);
    const ox = (bw - W * k) / 2, oy = (bh - H * k) / 2;
    if (Math.abs(W * k - bw) > 1 || Math.abs(H * k - bh) > 1) {
      ctx.fillStyle = bgOf(pack, no);
      ctx.fillRect(0, 0, bw, bh);
    }
    ctx.save();
    ctx.setTransform(k, 0, 0, k, ox, oy);
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
    try { fn(ctx, W, H, u); } catch (e) { return false; }
    ctx.restore();
    canvas.__cold = false;
    canvas.dataset.real = "1";
    return true;
  }

  window.AtlasPackView = { load, get, paint, poster, keyOf, base: BASE, packs };
})();
