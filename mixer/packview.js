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
    // 明度重映射：以两边底色为锚。极性看深浅关系 —— 深底换浅底（如水墨宣纸）要整体反相，
    // 否则白字写在米白纸上，一换就"消失"（覆盖率掉到 1% 以下就是这么来的）。
    const oldLight = bgHSL[2] > 0.5;
    const newLight = newBg[2] > 0.5;
    const dir = (oldLight === newLight) ? 1 : -1;

    // 两点锚定（比单点+缩放稳）：原底色→新底色，原"前景极值"→新前景极值。
    // 极性自动随之翻转，中间层按比例线性插值走，卡面/字/图形的相对关系不会被压成一坨。
    const colLs = cols.map(h => { const r = hex2rgb(h); return r ? rgb2hsl(r[0], r[1], r[2])[2] : null; }).filter(v => v != null);
    const sFg = colLs.length
      ? (oldLight ? Math.min(...colLs, bgHSL[2]) : Math.max(...colLs, bgHSL[2]))
      : (oldLight ? 0 : 1);
    const nFg = newLight ? Math.max(0.03, Math.min(inkL, 0.12)) : Math.min(0.985, Math.max(0.88, newBg[2] + 0.62));
    const dS = sFg - bgHSL[2], dN = nFg - newBg[2];
    const spanOld = oldLight ? Math.max(0.12, bgHSL[2]) : Math.max(0.12, 1 - bgHSL[2]);
    // 新底色的可用对比跨度：深底可往上到白，浅底只能往下到墨色
    const spanNew = newLight ? Math.max(0.12, newBg[2] - inkL) : Math.max(0.12, 1 - newBg[2]);
    const scale = Math.max(0.4, Math.min(2.6, spanNew / spanOld));
    const baseL = l => newBg[2] + dir * (l - bgHSL[2]) * scale;
    const anchorL = (Math.abs(dS) > 0.08 && Math.abs(dN) > 0.08)
      ? (l => newBg[2] + (l - bgHSL[2]) * (dN / dS))
      : baseL;
    const remapL = l => Math.max(0, Math.min(1, anchorL(l)));

    // 彩度按「这套风格自己的彩度」缩放：宣纸/米白这类低彩度风格，内容跟着变淡彩墨，
    // 而不是硬压成灰再糊成橄榄泥；赛博这种高彩度风格几乎不缩，霓虹还是霓虹。
    const accSat = target.length ? target.reduce((a, t) => a + t[1], 0) / target.length : 0.5;
    const chromaK = Math.max(0.12, Math.min(1, accSat * 1.35));
    const desatK = newLight ? 0.15 : 0;
    const desat = hex => {
      if (!desatK) return hex;
      const r = hex2rgb(hex); if (!r) return hex;
      const g = 0.299 * r[0] + 0.587 * r[1] + 0.114 * r[2];
      const mix = v => Math.round(v + (g - v) * desatK);
      const to = n => ("0" + Math.max(0, Math.min(255, n)).toString(16)).slice(-2);
      return ("#" + to(mix(r[0])) + to(mix(r[1])) + to(mix(r[2]))).toUpperCase();
    };

    const map = new Map();
    let ai = 0;
    // 底色单独认领：不参与色相轮转，直接换成风格底色。否则 navy 这种高彩度底色会抢走第一个
    // accent 槽位，后面所有内容的色相整体错位一格（宣纸变灰绿、卡面糊成橄榄泥就是这么来的）。
    const bgHex = String(bgOf(pack, no) || "").toUpperCase();
    const palBgHex = String((pal && pal.bg) || "#0F1A3D").toUpperCase();
    cols.forEach(hex => {
      if (bgHex && hex === bgHex) { map.set(hex, palBgHex); return; }
      const rgb = hex2rgb(hex);
      if (!rgb) return;
      const [h, s, l] = rgb2hsl(rgb[0], rgb[1], rgb[2]);
      // 近底色层（渐变里的深/浅变体、铺底蒙版）：不抢 accent 槽位，跟着底色走，
      // 否则深色包换浅底风格时，底色会被当成"内容"染成内容的色相（宣纸变灰绿）。
      if (Math.abs(l - bgHSL[2]) < 0.12 && s < 0.5) {
        map.set(hex, hsl2hex(newBg[0], Math.min(1, newBg[1] * (0.6 + s)), remapL(l)));
        return;
      }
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
      const ns0 = Math.max(0.2, Math.min(0.95, s * (1 - (o.satMix == null ? 0.5 : o.satMix)) + t[1] * (o.satMix == null ? 0.5 : o.satMix)));
      const ns = Math.max(0.05, Math.min(0.95, newLight ? ns0 * Math.max(0.3, chromaK) : ns0));
      map.set(hex, desat(hsl2hex(nh, ns, remapL(l))));
    });
    return c => {
      const up = String(c).toUpperCase();
      return map.get(up) || map.get(up.replace(/^#(\w)\1(\w)\2(\w)\3$/, "#$1$2$3")) || c;
    };
  }

  /* ================= 风格层：除颜色之外，字体 / 发光 / 线宽 / 圆角 / 质感一起换 =================
     token 结构（styles/tokens-full.js）：
       palette{bg,surface,ink,line,accent[]} light{glow,vignette,key}
       texture{grain,grid,scanline} type{family,weight,tracking}
     换的是「风格气质」：颜色、字体、光、线条、质感、圆角。
     几何与时间线一毫米不动（x/y/w/h/旋转/相位都不碰），所以动效不会错乱。 */
  const FONT_STACK = {
    serif: "'Songti SC','STSong','SimSun','Noto Serif SC',Georgia,serif",
    sans: "'PingFang SC','Microsoft YaHei','Noto Sans SC',ui-sans-serif,system-ui,sans-serif"
  };
  const PAT = new Map();          // 质感 pattern 缓存
  let SCRATCH = null;             // 浅底反相兜底用的临时画布

  function hexA(hex, a) {
    const rgb = hex2rgb(String(hex || "#ffffff").toUpperCase());
    if (!rgb) return `rgba(255,255,255,${a})`;
    return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;
  }

  /* 从 token 推出这一套风格的「非颜色」参数 */
  function styleOf(tk) {
    const t = tk || {};
    const pal = t.palette || {};
    const cat = [t.catLabel, t.cat, t.src, (t.prompt || "").slice(0, 140)].join(" ").toLowerCase();
    const glow = (t.light && t.light.glow) || 0;
    const tex = t.texture || {};
    const type = t.type || {};
    const isInk = /水墨|ink|wash|墨|宣纸|shuimo|国画|山水/.test(cat);
    const isCyber = /cyber|赛博|霓虹|neon|punk|朋克/.test(cat);
    const fam = String(type.family || "ui-sans-serif");
    const serif = /serif|georgia|times|songti|宋/i.test(fam) && !/sans-serif/i.test(fam.replace(/ui-sans-serif/g, ""));
    const family = fam.replace(/ui-sans-serif/g, "").replace(/,$/, "").trim()
      ? fam + ", " + (serif ? FONT_STACK.serif : FONT_STACK.sans)
      : (serif ? FONT_STACK.serif : FONT_STACK.sans);
    return {
      id: t.id || "",
      zh: t.zh || t.en || "",
      ink: pal.ink || "#ffffff",
      bg: pal.bg || "#000000",
      line: pal.line || "#888888",
      accent: (pal.accent || [])[0] || pal.ink || "#ffffff",
      accent2: (pal.accent || [])[1] || (pal.accent || [])[0] || "#ffffff",
      fontFamily: family,
      fontWeight: Math.max(100, Math.min(900, Math.round(type.weight || 600))),
      tracking: type.tracking || 0,
      glow,
      duotone: isInk,   // 水墨走"双色调"：压成明度再印到纸上，不逐个颜色去猜色相
      lineMul: isCyber ? 1.18 : (isInk ? 0.9 : 1),
      radius: isCyber ? 6 : (/print|印刷|纸|paper|historical|历史|photo|摄影/.test(cat) ? 2 : 0),
      fx: {
        grain: Math.min(0.26, (tex.grain || 0) * (isInk ? 1.7 : 1.3)),
        grid: tex.grid || 0,
        scanline: isCyber ? Math.max(tex.scanline || 0, 0.34) : (tex.scanline || 0),
        vignette: (t.light && t.light.vignette) || 0,
        bloom: glow >= 12 ? Math.min(0.22, 0.1 + glow / 120) : 0,
        bleed: isInk ? 0.12 : 0,
        paper: isInk ? 0.5 : 0
      }
    };
  }

  function noisePattern(ctx, level) {
    const key = "grain" + Math.round(level * 100);
    if (PAT.has(key)) return PAT.get(key);
    const c = document.createElement("canvas");
    c.width = c.height = 96;
    const k = c.getContext("2d");
    const img = k.createImageData(96, 96);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random();
      const dark = v < 0.5;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = dark ? 0 : 255;
      img.data[i + 3] = Math.random() * 255 * Math.min(1, level) * (dark ? 0.9 : 0.55);
    }
    k.putImageData(img, 0, 0);
    const p = ctx.createPattern(c, "repeat");
    PAT.set(key, p);
    return p;
  }

  /* 画完之后的质感层：颗粒 / 网格 / 扫描线 / 暗角 / 霓虹泛光 / 水墨洇散 */
  function postFX(ctx, canvas, bw, bh, st) {
    const fx = (st && st.fx) || {};
    if (fx.grain > 0.004) {
      const p = noisePattern(ctx, fx.grain);
      ctx.save();
      ctx.globalCompositeOperation = "overlay";
      ctx.globalAlpha = Math.min(0.9, fx.grain * 2.6);
      ctx.fillStyle = p;
      ctx.fillRect(0, 0, bw, bh);
      ctx.restore();
    }
    if (fx.grid > 4) {
      ctx.save();
      ctx.globalAlpha = 0.16;
      ctx.strokeStyle = st.line;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = fx.grid; x < bw; x += fx.grid) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, bh); }
      for (let y = fx.grid; y < bh; y += fx.grid) { ctx.moveTo(0, y + 0.5); ctx.lineTo(bw, y + 0.5); }
      ctx.stroke();
      ctx.restore();
    }
    if (fx.scanline > 0.01) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.5, fx.scanline * 0.9);
      ctx.fillStyle = "#000";
      for (let y = 0; y < bh; y += 3) ctx.fillRect(0, y, bw, 1);
      ctx.restore();
    }
    if (fx.bloom > 0.01 && canvas) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = fx.bloom;
      try { ctx.filter = "blur(" + Math.max(2, Math.round(bh / 90)) + "px)"; } catch (e) { }
      try { ctx.drawImage(canvas, 0, 0); } catch (e) { }
      ctx.restore();
    }
    if (fx.bleed > 0.01 && canvas) {
      /* 水墨：把画面自己低透明叠一层模糊，模拟宣纸洇开的墨韵 */
      ctx.save();
      ctx.globalCompositeOperation = "multiply";
      ctx.globalAlpha = fx.bleed;
      try { ctx.filter = "blur(" + Math.max(1, Math.round(bh / 220)) + "px)"; } catch (e) { }
      try { ctx.drawImage(canvas, 0, 0); } catch (e) { }
      ctx.restore();
    }
    if (fx.vignette > 0.01) {
      const g = ctx.createRadialGradient(bw / 2, bh / 2, Math.min(bw, bh) * 0.28, bw / 2, bh / 2, Math.max(bw, bh) * 0.72);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, fx.vignette)})`);
      ctx.save();
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, bw, bh);
      ctx.restore();
    }
  }

  /* 把 ctx 包一层：赋色走映射 + 字体 / 发光 / 线宽 / 圆角（其余原样透传） */
  function wrapCtx(ctx, map, st) {
    if (!map && !st) return ctx;
    const conv = v => (typeof v === "string" && v && map) ? map(v) : v;
    const S = st || null;
    const cur = { shadowBlur: 0, shadowColor: "" };

    /* 包自己没写 shadow 时，用风格的 glow 给笔画/文字补一层光 */
    const applyGlow = size => {
      if (!S || !S.glow) return false;
      if (cur.shadowBlur > 0.5) return false;             // 包自己管光，不抢
      const k = Math.max(0.55, Math.min(1.7, (size || 14) / 16));
      ctx.shadowColor = hexA(S.accent, 0.55);
      ctx.shadowBlur = S.glow * k;
      return true;
    };
    const clearGlow = on => {
      if (!on) return;
      ctx.shadowBlur = cur.shadowBlur || 0;
      ctx.shadowColor = cur.shadowColor || "transparent";
    };

    const withGlow = (name, args) => {
      const on = applyGlow(name === "fillText" || name === "strokeText" ? parseFloat(args[2]) || 14 : null);
      const r = typeof ctx[name] === "function" ? ctx[name](...args) : undefined;
      clearGlow(on);
      return r;
    };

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
        if (p === "_style") return S;
        if (!S) return typeof t[p] === "function" ? t[p].bind(t) : t[p];
        /* 圆角：fillRect 换成 roundRect（只在大块上生效，1px 细线保持原样） */
        if (p === "fillRect" && S.radius > 0) {
          return (x, y, w, h) => {
            if (w >= 10 && h >= 10) {
              const r = Math.min(S.radius, Math.min(w, h) * 0.32);
              t.beginPath();
              t.roundRect(x, y, w, h, r);
              t.fill();
            } else t.fillRect(x, y, w, h);
          };
        }
        if (p === "fill" || p === "stroke" || p === "fillText" || p === "strokeText" || p === "strokeRect") {
          return (...a) => withGlow(p, a);
        }
        return typeof t[p] === "function" ? t[p].bind(t) : t[p];
      },
      set(t, p, v) {
        if (p === "fillStyle" || p === "strokeStyle" || p === "shadowColor") {
          if (p === "shadowColor") cur.shadowColor = v;
          t[p] = conv(v);
          return true;
        }
        if (p === "shadowBlur") { cur.shadowBlur = Number(v) || 0; t[p] = v; return true; }
        if (!S) { t[p] = v; return true; }
        /* 字体：换成风格的字体族 / 字重 / 字距，字号沿用原包（版式不炸） */
        if (p === "font") {
          const m = /(\d+(?:\.\d+)?)px/.exec(String(v));
          const size = m ? parseFloat(m[1]) : null;
          const italic = /italic|oblique/i.test(String(v));
          t.font = (italic ? "italic " : "") + S.fontWeight + " " + (size ? size + "px" : String(v)) + " " + S.fontFamily;
          try {
            if (size) t.letterSpacing = (S.tracking * size).toFixed(2) + "px";
          } catch (e) { }
          return true;
        }
        if (p === "lineWidth") {
          t[p] = Math.max(0.4, Number(v) * S.lineMul);
          return true;
        }
        t[p] = v; return true;
      }
    });
  }

  /* 双色调印刷：把画面压成明度，按该格自身底色的亮度归一化，
     暗部印成墨、亮部留成纸。原图的配色差异被"印刷"统一掉，但明暗关系全保留。 */
  function duotone(ctx, bw, bh, pap, ink, bgLum) {
    const img = ctx.getImageData(0, 0, bw, bh);
    const d = img.data;
    const pr = pap[0], pg = pap[1], pb = pap[2];
    const ir = ink[0], ig = ink[1], ib = ink[2];
    const span = Math.max(0.18, bgLum > 0.5 ? bgLum : 1 - bgLum);
    const inv = bgLum > 0.5;                 // 浅底原图：越暗越是墨
    const soft = 0.06;                       // 轻微软肩，避免大平面死黑
    for (let i = 0; i < d.length; i += 4) {
      const L = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
      let t = (inv ? bgLum - L : L - bgLum) / span;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      t = t * t * (3 - 2 * t);               // smoothstep：纸白区域更干净，墨块更实
      if (t < soft) t = t * (t / soft) * 0.5 + t * 0.5;
      d[i] = pr + (ir - pr) * t;
      d[i + 1] = pg + (ig - pg) * t;
      d[i + 2] = pb + (ib - pb) * t;
    }
    ctx.putImageData(img, 0, 0);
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
    /* 水墨这类"印刷感"风格不逐个颜色去猜色相 —— 多色 demo 会被映射成橄榄泥。
       改成保留原色照常绘制，最后整幅压成明度、连到「墨—纸」两点上（见下面的 duotone），
       几何、位置、时间线一毫米不动，只是换了印刷介质。 */
    const preSt = (layers[0] && layers[0].style) || (layers[1] && layers[1].style) || null;
    const duo = !!(preSt && preSt.duotone);
    const drawLayers = duo ? layers.map(l => Object.assign({}, l, { map: null })) : layers;
    let ok = true;
    drawLayers.forEach((ly, i) => {
      ctx.save();
      if (i > 0 && ly.alpha != null) ctx.globalAlpha = ly.alpha;
      if (i > 0 && ly.comp) ctx.globalCompositeOperation = ly.comp;
      ctx.setTransform(k, 0, 0, k, ox, oy);
      ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
      try { fn(wrapCtx(ctx, ly.map, ly.style || null), W, H, u); } catch (e) { ok = false; }
      ctx.restore();
    });
    if (!ok) return false;
    /* 质感层放在所有图层合成之后：颗粒/网格/扫描线/暗角/泛光/洇墨。
       字体/发光/圆角取第一层（主风格），质感取各层最大值 —— B 槽是赛博就把霓虹带进来。 */
    const base0 = (layers[0] && layers[0].style) || null;
    const other = layers.map(l => l.style).filter(s => s && s !== base0)[0] || null;
    let st = base0 || other;
    if (base0 && other && base0.fx && other.fx) {
      const fx = {};
      Object.keys(base0.fx).forEach(k => { fx[k] = Math.max(base0.fx[k] || 0, other.fx[k] || 0); });
      st = Object.assign({}, base0, { fx });
    }
    /* 双色调必须放在质感层之前：此刻画面还是原色，四角的亮度才代表真正的底色。
       顺序反了会把 postFX 的纸纹/泛光当成底色基准，极性整个翻过来 —— 深底原图会被印成
       黑底白卡（正是线上看到的那张"反片"）。 */
    if (duo && preSt) {
      const pap = hex2rgb(String(preSt.bg || "#F7F2E7").toUpperCase()) || [247, 242, 231];
      const ink = hex2rgb(String(preSt.ink || "#17150F").toUpperCase()) || [23, 21, 15];
      let bgLum = 0.1;
      try {
        // 四个角取样当"纸/底"基准：不依赖 pack 里 bgOf 的写法（渐变底、rgba 底都拿得到）
        const pts = [[2, 2], [Math.max(2, bw - 3), 2], [2, Math.max(2, bh - 3)], [Math.max(2, bw - 3), Math.max(2, bh - 3)]];
        let sum = 0;
        for (const [x, y] of pts) {
          const c0 = ctx.getImageData(x, y, 1, 1).data;
          sum += (c0[0] * 0.299 + c0[1] * 0.587 + c0[2] * 0.114) / 255;
        }
        bgLum = sum / pts.length;
      } catch (e) { }
      try { duotone(ctx, bw, bh, pap, ink, Math.min(0.95, Math.max(0.02, bgLum))); } catch (e) { }
      if (st && st.fx) st = Object.assign({}, st, { fx: Object.assign({}, st.fx, { paper: 0, bleed: 0 }) });
    }
    if (st && st.fx) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      try { postFX(ctx, canvas, bw, bh, st); } catch (e) { }
      ctx.restore();
    }
    // 浅底兜底：有些包整幅就是一张深色照片/大面积渐变，逐色映射盖不住底色（宣纸下角落还是深蓝）。
    // 这类不硬反相——反相会把照片变成负片泥浆。改成"宣纸裱画"：留出纸边、把画面缩短一点压进纸里，
    // 加一道发丝墨框。视觉上明确是换了风格，内容本身还是原来的那张图。
    if (st && st.bg && !duo) {
      const want = hex2rgb(String(st.bg).toUpperCase());
      if (want) {
        const lum = (want[0] * 0.299 + want[1] * 0.587 + want[2] * 0.114);
        if (lum > 150) {
          const c0 = ctx.getImageData(2, 2, 1, 1).data;
          const delta = (Math.abs(c0[0] - want[0]) + Math.abs(c0[1] - want[1]) + Math.abs(c0[2] - want[2])) / 3;
          if (delta > 70) {
            try {
              if (!SCRATCH) SCRATCH = document.createElement("canvas");
              const sc = SCRATCH;
              if (sc.width !== bw || sc.height !== bh) { sc.width = bw; sc.height = bh; }
              const sg = sc.getContext("2d");
              sg.setTransform(1, 0, 0, 1, 0, 0);
              sg.clearRect(0, 0, bw, bh);
              sg.drawImage(canvas, 0, 0);
              const pad = Math.max(2, Math.round(Math.min(bw, bh) * 0.045));
              ctx.save();
              ctx.setTransform(1, 0, 0, 1, 0, 0);
              ctx.fillStyle = String(st.bg);
              ctx.fillRect(0, 0, bw, bh);
              ctx.drawImage(sc, pad, pad, bw - pad * 2, bh - pad * 2);
              ctx.strokeStyle = hexA(String((st.ink) || "#17150F"), 0.35);
              ctx.lineWidth = Math.max(1, Math.round(Math.min(bw, bh) / 400));
              ctx.strokeRect(pad + 0.5, pad + 0.5, bw - pad * 2 - 1, bh - pad * 2 - 1);
              ctx.restore();
            } catch (e) { }
          }
        }
      }
    }
    canvas.__cold = false;
    canvas.dataset.real = "1";
    return true;
  }

  /* 便捷入口：给定风格 token，直接产出可塞进 paint 的图层 */
  function layerFor(pack, no, tk, opt) {
    const o = opt || {};
    const st = styleOf(tk);
    return {
      map: (tk && tk.palette) ? mapFor(pack, no, tk.palette, o) : null,
      style: st,
      alpha: o.alpha,
      comp: o.comp,
      tk
    };
  }

  window.AtlasPackView = { load, get, paint, poster, keyOf, colors: colorsOf, mapFor, styleOf, layerFor, base: BASE, packs };
})();
