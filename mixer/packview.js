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

  /* ================= 调色：让原版包也能按风格改色 =================
     原站每个包都是写死色值（C.navy / C.coral …）。做法不是重画，
     而是拦一层 ctx：把写入的 fillStyle / strokeStyle / 渐变撞色值换算成
     「保留明度、换成风格色相」的颜色，几何一毫米不动，所以不会出现重影。 */
  const CACHE = new Map();          // pack|no -> 该格出现过的颜色
  const recCtx = new Map();

  function hex2rgb(h) {
    if (!h || h[0] !== "#") return null;
    let s = h.slice(1);
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    if (s.length !== 6) return null;
    return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
  }
  function rgb2hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    let h = 0, s = 0;
    if (mx !== mn) {
      const d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (mx === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
    }
    return [h * 360, s, l];
  }
  function hsl2hex(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = t => {
      t = (t + 1) % 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const to = v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0");
    return "#" + to(f(h + 1 / 3)) + to(f(h)) + to(f(h - 1 / 3));
  }

  /* 记录某格用到的颜色：跑一遍整周期，把每次赋色抓下来（只抓第一次，之后走缓存） */
  function colorsOf(pack, no) {
    const key = pack.id + "#" + no;
    if (CACHE.has(key)) return CACHE.get(key);
    const fn = cellOf(pack, no);
    const seen = [];
    const push = v => {
      if (typeof v !== "string") return;
      const m = v.trim();
      if (m[0] === "#" && seen.indexOf(m.toUpperCase()) < 0) seen.push(m.toUpperCase());
    };
    if (fn) {
      const off = document.createElement("canvas");
      off.width = 96; off.height = Math.max(8, Math.round(96 * pack.height / pack.width));
      const base = off.getContext("2d");
      const spy = new Proxy(base, {
        get(t, p) {
          if (p === "createLinearGradient" || p === "createRadialGradient" || p === "createPattern") {
            return (...a) => {
              const g = t[p](...a);
              if (g && g.addColorStop) {
                const add = g.addColorStop.bind(g);
                g.addColorStop = (o, c) => { push(c); return add(o, mapColorQuick(c)); };
              }
              return g;
            };
          }
          return typeof t[p] === "function" ? t[p].bind(t) : t[p];
        },
        set(t, p, v) {
          if (p === "fillStyle" || p === "strokeStyle" || p === "shadowColor") push(v);
          t[p] = v; return true;
        }
      });
      const N = 12;
      for (let i = 0; i < N; i++) {
        try { fn(spy, pack.width, pack.height, (pack.cycle || 4) * i / N); } catch (e) { }
      }
    }
    CACHE.set(key, seen);
    return seen;
  }
  function mapColorQuick(c) { return c; }

  /* 生成一个颜色映射函数：结构/明暗关系不变，底色换成风格的底色，彩色换成风格色相 */
  function mapFor(pack, no, pal, opt) {
    const o = opt || {};
    const cols = colorsOf(pack, no);
    const accents = (pal && pal.accent) || [];
    const target = accents.map(c => hex2rgb(c)).filter(Boolean).map(c => rgb2hsl(c[0], c[1], c[2]));
    const tHSL = target.length ? target : [[210, 0.3, 0.5]];

    // 原底色 → 风格底色：整幅的明度基准跟着换，浅色风格才不会还是一块深蓝
    const bgRGB = hex2rgb(String(bgOf(pack, no)).toUpperCase()) || hex2rgb("#0F1A3D");
    const bgHSL = bgRGB ? rgb2hsl(bgRGB[0], bgRGB[1], bgRGB[2]) : [220, 0.6, 0.15];
    const palBg = hex2rgb((pal && pal.bg) || "#0F1A3D");
    const newBg = palBg ? rgb2hsl(palBg[0], palBg[1], palBg[2]) : [220, 0.2, 0.12];
    const inkRGB = hex2rgb((pal && pal.ink) || "#111111");
    const inkL = inkRGB ? rgb2hsl(inkRGB[0], inkRGB[1], inkRGB[2])[2] : 0.08;
    // 明度重映射：以两边底色为锚，按比例压缩/拉伸对比
    const spanOld = Math.max(0.12, 1 - bgHSL[2]);
    const spanNew = Math.max(0.12, (newBg[2] < 0.5 ? 1 - newBg[2] : 1 - inkL));
    const scale = Math.max(0.55, Math.min(2.4, spanNew / spanOld));
    const remapL = l => Math.max(0, Math.min(1, newBg[2] + (l - bgHSL[2]) * scale));

    const map = new Map();
    let ai = 0;
    cols.forEach(hex => {
      const rgb = hex2rgb(hex);
      if (!rgb) return;
      const [h, s, l] = rgb2hsl(rgb[0], rgb[1], rgb[2]);
      if (s < 0.10) {                       // 近灰阶：认成底色/墨色，直接换成风格对应层
        map.set(hex, hsl2hex(newBg[0], newBg[1], remapL(l)));
        return;
      }
      if (l > bgHSL[2] + 0.05 && s < 0.22) { // 淡色/阴影层
        map.set(hex, hsl2hex(newBg[0], newBg[1] * 0.6, remapL(l)));
        return;
      }
      const t = tHSL[ai++ % tHSL.length];
      const nh = t[0] + (o.hueShift || 0);
      const ns = Math.max(0.2, Math.min(0.95, s * (1 - (o.satMix == null ? 0.5 : o.satMix)) + t[1] * (o.satMix == null ? 0.5 : o.satMix)));
      map.set(hex, hsl2hex(nh, ns, remapL(l)));
    });
    return c => {
      const up = String(c).toUpperCase();
      return map.get(up) || map.get(up.replace(/^#(\w)\1(\w)\2(\w)\3$/, "#$1$2$3")) || c;
    };
  }

  /* 把 ctx 包一层：赋色走映射，其余原样透传 */
  function wrapCtx(ctx, map) {
    if (!map) return ctx;
    const conv = v => (typeof v === "string" && v) ? map(v) : v;
    return new Proxy(ctx, {
      get(t, p) {
        if (p === "createLinearGradient" || p === "createRadialGradient") {
          return (...a) => {
            const g = t[p](...a);
            if (g && g.addColorStop) {
              const add = g.addColorStop.bind(g);
              g.addColorStop = (off, col) => add(off, conv(col));
            }
            return g;
          };
        }
        if (p === "_raw") return t;
        return typeof t[p] === "function" ? t[p].bind(t) : t[p];
      },
      set(t, p, v) {
        if (p === "fillStyle" || p === "strokeStyle" || p === "shadowColor") {
          t[p] = conv(v);
          return true;
        }
        t[p] = v; return true;
      }
    });
  }

  /* 把一格画进 canvas：等比 contain + 居中，补边用该格背景色，不裁切、不拉伸。
     opt.layers: [{ map, alpha, comp }] —— 多层叠画（A 底色 + B 叠加） */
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
    const layers = (o.layers && o.layers.length ? o.layers : [{ map: o.map || null }]).filter(Boolean);
    // 补边留白也用第一层映射过的底色，不然黑边会露出来
    if (Math.abs(W * k - bw) > 1 || Math.abs(H * k - bh) > 1) {
      let bgc = bgOf(pack, no);
      const m0 = layers[0] && layers[0].map;
      if (m0 && typeof bgc === "string" && bgc[0] === "#") bgc = m0(bgc);
      else if (m0) {
        const rgb = (bgc.match(/\d+/g) || []).map(Number);
        if (rgb.length >= 3) bgc = m0("#" + rgb.slice(0, 3).map(v => v.toString(16).padStart(2, "0")).join(""));
      }
      ctx.fillStyle = bgc;
      ctx.fillRect(0, 0, bw, bh);
    }
    let ok = true;
    layers.forEach((ly, i) => {
      ctx.save();
      if (i > 0 && ly.alpha != null) ctx.globalAlpha = ly.alpha;
      if (i > 0 && ly.comp) ctx.globalCompositeOperation = ly.comp;
      ctx.setTransform(k, 0, 0, k, ox, oy);
      ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
      try { fn(wrapCtx(ctx, ly.map), W, H, u); } catch (e) { ok = false; }
      ctx.restore();
    });
    if (!ok) return false;
    canvas.__cold = false;
    canvas.dataset.real = "1";
    return true;
  }

  window.AtlasPackView = { load, get, paint, poster, keyOf, colors: colorsOf, mapFor, base: BASE, packs };
})();
