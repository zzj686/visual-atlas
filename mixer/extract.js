/* 抽取器：把一段命令式绘制代码，跑一遍 → 拆成「骨架（几何+时序）+ 色位（用色清单）」
   原理：给绘制函数喂一个记录用 ctx，拦下每一次绘制调用与当时的画笔状态。
   产出 skeleton = { W,H,cycle, tracks:[{key,op,geom,samples:[{t,fill,stroke,alpha,text,font,shadow}]}], colors, stats, report }
   —— 这是"分离做成工具"的核心：原库不动，运行时把它编译成中间表示。 */
(function () {
  "use strict";

  const r1 = v => Math.round(v * 10) / 10;

  class Recorder {
    constructor() { this.stack = []; this.reset(); }
    reset() {
      this.instr = [];
      this.clipDepth = 0;
      this.t = 0;
      this.dropped = 0;
      this.fillStyle = "#000";
      this.strokeStyle = "#000";
      this.lineWidth = 1;
      this.globalAlpha = 1;
      this.font = "10px sans-serif";
      this.textAlign = "start";
      this.textBaseline = "alphabetic";
      this.shadowBlur = 0;
      this.shadowColor = "transparent";
      this.filter = "none";
      this.path = [];
      this._saveCount = 0;
      this.masks = [];
      this.maskStack = [];             // 当前生效的 mask 栈（键名），重放时按它裁剪
      this._maskN = new Map();         // 同帧同名 mask 的出现序号
      this.m = [1, 0, 0, 1, 0, 0];     // 当前变换矩阵（packs 大量用 translate/scale/rotate）
    }
    _mul(n) {
      const m = this.m;
      this.m = [
        m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
        m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
        m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]
      ];
    }
    /* ---- 状态栈 ---- */
    _snap() {
      return {
        fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth,
        globalAlpha: this.globalAlpha, font: this.font, textAlign: this.textAlign,
        textBaseline: this.textBaseline, shadowBlur: this.shadowBlur,
        shadowColor: this.shadowColor, filter: this.filter, clipDepth: this.clipDepth,
        maskLen: this.maskStack.length,
        m: this.m.slice()
      };
    }
    save() { this.stack.push(this._snap()); }
    restore() {
      const s = this.stack.pop();
      if (!s) return;
      const m = this.m;
      const ml = s.maskLen;
      Object.assign(this, s);
      if (ml != null && this.maskStack.length > ml) this.maskStack.length = ml;
      this.m = s.m ? s.m.slice() : m;      // 矩阵是数组，必须拷贝，否则会被共享改写
    }

    /* ---- 无副作用 ---- */
    clearRect() { }

    /* ---- 简单形状 ---- */
    fillRect(x, y, w, h) {
      this._push({ op: "rect", x: r1(x), y: r1(y), w: r1(w), h: r1(h), r: 0,
        fill: this.fillStyle, stroke: null });
    }
    strokeRect(x, y, w, h) {
      this._push({ op: "rect", x: r1(x), y: r1(y), w: r1(w), h: r1(h), r: 0,
        fill: null, stroke: this.strokeStyle });
    }

    /* ---- 路径 ---- */
    beginPath() { this.path = []; }
    moveTo(x, y) { this.path.push(["M", r1(x), r1(y)]); }
    lineTo(x, y) { this.path.push(["L", r1(x), r1(y)]); }
    arcTo(x1, y1, x2, y2, r) { this.path.push(["AT", r1(x1), r1(y1), r1(x2), r1(y2), r1(r)]); }
    arc(x, y, r, a0, a1) { this.path.push(["O", r1(x), r1(y), r1(r), a0, a1]); }
    rect(x, y, w, h) { this.path.push(["R", r1(x), r1(y), r1(w), r1(h)]); }
    roundRect(x, y, w, h, r) {
      const rm = Array.isArray(r) ? Math.max(0, ...r.map(v => +v || 0)) : (+r || 0);
      this.path.push(["RR", r1(x), r1(y), r1(w), r1(h), r1(rm)]);
    }
    bezierCurveTo(a, b, c, d, e, f) { this.path.push(["B", r1(a), r1(b), r1(c), r1(d), r1(e), r1(f)]); }
    quadraticCurveTo(a, b, c, d) { this.path.push(["Q", r1(a), r1(b), r1(c), r1(d)]); }
    closePath() { this.path.push(["Z"]); }
    ellipse(x, y, rx, ry) { this.path.push(["E", r1(x), r1(y), r1(rx), r1(ry)]); }
    setLineDash() { }
    getTransform() { const m = this.m; return { a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] }; }
    setTransform(a, b, c, d, e, f) {
      if (typeof a === "object" && a) { const m = a; this.m = [m.a, m.b, m.c, m.d, m.e, m.f]; }
      else this.m = [a || 1, b || 0, c || 0, d || 1, e || 0, f || 0];
    }
    resetTransform() { this.m = [1, 0, 0, 1, 0, 0]; }
    transform(a, b, c, d, e, f) { this._mul([a || 1, b || 0, c || 0, d || 1, e || 0, f || 0]); }
    drawImage() { this.dropped++; if (this.shapes) this.shapes.images = (this.shapes.images || 0) + 1; }
    getImageData(x, y, w, h) {
      const ww = Math.max(1, Math.round(w) || 1), hh = Math.max(1, Math.round(h) || 1);
      return { width: ww, height: hh, data: new Uint8ClampedArray(ww * hh * 4) };
    }
    putImageData() { this.dropped++; }
    createLinearGradient() { return this._grad(); }
    createRadialGradient() { return this._grad(); }
    _grad() {
      const g = { stops: [], __grad: true, addColorStop(o, c) { this.stops.push(String(c)); } };
      g.toString = () => g.stops[0] || "#000";
      return g;
    }

    clip() {
      const b = this._bbox();
      if (b) {
        const g = "mask|" + [b.x, b.y, b.w, b.h].map(v => Math.round(v)).join(",");
        const n = this._maskN.get(g) || 0;
        this._maskN.set(g, n + 1);
        const key = g + "#" + (n < 6 ? n : 5);
        this.masks.push({ key, x: r1(b.x), y: r1(b.y), w: r1(b.w), h: r1(b.h) });
        this.maskStack.push(key);
      }
      if (this.clipDepth === 0) this.dropped++;
      this.clipDepth++;
    }
    translate(x, y) { this._mul([1, 0, 0, 1, +x || 0, +y || 0]); }
    scale(x, y) { this._mul([+x || 1, 0, 0, (y == null ? (+x || 1) : +y || 1), 0, 0]); }
    rotate(r) { const c = Math.cos(r || 0), s = Math.sin(r || 0); this._mul([c, s, -s, c, 0, 0]); }

    fill() { this._flushPath(this.fillStyle, null); }
    stroke() { this._flushPath(null, this.strokeStyle); }

    /* ---- 文字 ---- */
    fillText(txt, x, y) {
      this._push({ op: "text", x: r1(x), y: r1(y), w: 0, h: 0, r: 0, text: String(txt),
        fill: this.fillStyle, stroke: null });
    }
    strokeText(txt, x, y) { this.fillText(txt, x, y); }
    measureText(txt) {
      const m = /(\d+(?:\.\d+)?)px/.exec(this.font);
      const fs = m ? parseFloat(m[1]) : 12;
      return { width: String(txt).length * fs * 0.62 };
    }

    /* ---- 内部 ---- */
    _flushPath(fill, stroke) {
      const p = this.path;
      if (!p.length) return;
      const shapes = p.filter(s => s[0] === "R" || s[0] === "O" || s[0] === "RR" || s[0] === "E");
      const hasAT = p.some(s => s[0] === "AT");
      let ins = null;
      if (p.length === 1 && shapes.length === 1 && shapes[0][0] === "O") {
        const [, x, y, r] = shapes[0];
        ins = { op: "circle", x, y, w: r * 2, h: r * 2, r, fill, stroke };
      } else if (p.length === 1 && shapes.length === 1 && shapes[0][0] === "E") {
        const [, x, y, rx, ry] = shapes[0];
        ins = { op: "circle", x, y, w: rx * 2, h: ry * 2, r: (rx + ry) / 2, fill, stroke };
      } else if (p.length === 1 && shapes.length === 1 && shapes[0][0] === "RR") {
        const [, x, y, w, h, rr] = shapes[0];
        ins = { op: "rect", x, y, w, h, r: rr, fill, stroke };
      } else if (shapes.length === 1 && shapes[0][0] === "R" && p.length <= 6) {
        const [, x, y, w, h] = shapes[0];
        const rr = hasAT ? r1(Math.max(...p.filter(s => s[0] === "AT").map(s => s[5]))) : 0;
        ins = { op: "rect", x, y, w, h, r: rr, fill, stroke };
      } else {
        const b = this._bbox();
        if (!b) return;
        ins = { op: "path", x: r1(b.x), y: r1(b.y), w: r1(b.w), h: r1(b.h), r: 0, fill, stroke };
      }
      this._push(ins);
    }
    _bbox() {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
      this.path.forEach(s => {
        if (s[0] === "R") { add(s[1], s[2]); add(s[1] + s[3], s[2] + s[4]); }
        else if (s[0] === "O") { add(s[1] - s[3], s[2] - s[3]); add(s[1] + s[3], s[2] + s[3]); }
        else if (s[0] === "M" || s[0] === "L") add(s[1], s[2]);
        else if (s[0] === "AT") add(s[1], s[2]);
        else if (s[0] === "RR") { add(s[1], s[2]); add(s[1] + s[3], s[2] + s[4]); }
        else if (s[0] === "E") { add(s[1] - s[3], s[2] - s[4]); add(s[1] + s[3], s[2] + s[4]); }
        else if (s[0] === "B") { add(s[1], s[2]); add(s[3], s[4]); add(s[5], s[6]); }
        else if (s[0] === "Q") { add(s[1], s[2]); add(s[3], s[4]); }
      });
      if (!isFinite(x0)) return null;
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    _push(ins) {
      ins.seq = this.instr.length;
      ins.m = this.m.map(v => Math.round(v * 1000) / 1000);
      if (this.maskStack.length) ins.mk = this.maskStack[this.maskStack.length - 1];
      if (ins.fill && typeof ins.fill === "object") ins.fill = String(ins.fill);
      if (ins.stroke && typeof ins.stroke === "object") ins.stroke = String(ins.stroke);
      ins.alpha = this.globalAlpha;
      ins.shadow = this.shadowBlur || 0;
      ins.font = this.font;
      ins.align = this.textAlign;
      ins.baseline = this.textBaseline;
      this.instr.push(ins);
    }
  }

  /* ============ 跑一遍，抽成骨架 ============ */
  function extract(drawFn, opt) {
    const W = opt.W || 511, H = opt.H || 170;
    const cycle = opt.cycle || 2;
    const steps = opt.steps || 60;
    const rec = new Recorder();
    const frames = [];
    const masksPerFrame = [];
    let dropped = 0;

    for (let i = 0; i < steps; i++) {
      const t = cycle * i / steps;
      rec.reset();
      rec.t = t;
      try { drawFn(rec, W, H, t); } catch (e) { /* 某个时刻炸了不影响整体 */ }
      dropped += rec.dropped;
      frames.push(rec.instr.slice());
      masksPerFrame.push(rec.masks.slice());
    }

    /* 归并成轨道：同一几何 + 同帧内第 n 次出现 → 一条时间线。
       只按几何归并会把「整版静态布局」的几十个同尺寸色块压成一条轨道（阶段 1 报告的低置信根因），
       所以补一个出现序号桶：同帧第 0/1/2… 次出现的同几何图形各自成轨，最多 8 桶防粒子膨胀。 */
    const tracks = new Map();
    const lastSig = new Map();     // key -> 上一次样本签名（只用于去重，不落盘）
    frames.forEach((list, fi) => {
      const t = cycle * fi / steps;
      const seen = new Map();
      list.forEach(ins => {
        const mm = (ins.m || [1, 0, 0, 1, 0, 0]).map(v => Math.round(v * 100) / 100);
        const base = ins.op + "|" +
          [ins.x, ins.y, ins.w, ins.h, ins.r, ins.text]
            .map(v => (typeof v === "number" ? Math.round(v) : v)).join(",");
        const n = seen.get(base) || 0;
        seen.set(base, n + 1);
        const key = base + "#" + (n < 8 ? n : 7);
        let tr = tracks.get(key);
        if (!tr) {
          tr = { key, op: ins.op,
            geom: { x: ins.x, y: ins.y, w: ins.w, h: ins.h, r: ins.r, text: ins.text },
            m: mm,
            samples: [] };
          tracks.set(key, tr);
        }
        const mStr = mm.join(",");
        const baseM = (tr.m || [1, 0, 0, 1, 0, 0]).join(",");
        const sig = [ins.fill, ins.stroke, r1(ins.alpha), mStr === baseM ? "" : mStr, ins.mk || ""].join("~");
        if (lastSig.get(key) !== sig) {
          lastSig.set(key, sig);
          const smp = { t: r1(t), f: ins.fill };
          if (ins.mk) smp.mk = ins.mk;
          if (ins.stroke) smp.s = ins.stroke;
          if (r1(ins.alpha) !== 1) smp.a = r1(ins.alpha);
          if (ins.shadow) smp.sh = ins.shadow;
          if (ins.text != null && ins.text !== "") {
            smp.tx = ins.text; smp.fo = ins.font; smp.al = ins.align; smp.ba = ins.baseline;
          }
          if (mStr !== baseM) {
            // 纯平移（无旋转/缩放）只存两个整数，省 2/3 体积
            if (Math.abs(mm[0] - 1) < 0.01 && Math.abs(mm[3] - 1) < 0.01 &&
                Math.abs(mm[1]) < 0.01 && Math.abs(mm[2]) < 0.01) {
              smp.t2 = [Math.round(mm[4]), Math.round(mm[5])];
            } else {
              smp.m = mm;
            }
          }
          tr.samples.push(smp);
        }
      });
    });

    /* 色位统计：按覆盖面积 × 出现次数 */
    const colors = new Map();
    tracks.forEach(tr => {
      const g = tr.geom;
      const area = tr.op === "circle" ? Math.PI * (g.r || 0) ** 2 :
        tr.op === "text" ? (String(g.text || "").length * 12 * 10) :
          Math.abs((g.w || 0) * (g.h || 0));
      tr.samples.forEach(s => {
        [s.fill, s.stroke].forEach(c => {
          if (!c) return;
          const e = colors.get(c) || { hex: c, area: 0, n: 0, asText: 0, asStroke: 0, maxW: 0 };
          e.area += area; e.n++;
          if (s.text && s.fill === c) e.asText++;
          if (s.stroke === c) e.asStroke++;
          e.maxW = Math.max(e.maxW, g.w || 0);
          colors.set(c, e);
        });
      });
    });

    /* 颜色聚类：rgba 半透明叠加会炸出几十个近似色值，先归并成 ≤8 个色位。
       关键：文字色 / 描边色 / 填充色分开聚，否则白字会被并进浅底而消失。 */
    const raw = [...colors.values()].sort((a, b) => b.area - a.area);
    const kindOf = c => (c.asText > c.n * 0.6 ? "text" : c.asStroke > c.n * 0.6 ? "stroke" : "fill");
    raw.forEach(c => { c.kind = kindOf(c); });
    const clusters = [];
    const parse = str => {
      const m = /^rgba?\(([^)]+)\)/.exec(String(str));
      if (m) {
        const p = m[1].split(",").map(x => parseFloat(x));
        return { r: p[0] || 0, g: p[1] || 0, b: p[2] || 0 };
      }
      let s = String(str).replace("#", "").trim();
      if (s.length === 3) s = s.split("").map(c => c + c).join("");
      const n = parseInt(s, 16);
      return isNaN(n) ? { r: 0, g: 0, b: 0 } : { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
    };
    const THRESH = { text: 34, stroke: 30, fill: 12 };
    const MAXK = { text: 4, stroke: 3, fill: 8 };
    raw.forEach(c => {
      const p = parse(c.hex);
      let best = null, bd = Infinity;
      clusters.forEach(k => {
        if (k.kind !== c.kind) return;
        const d = (k.r - p.r) ** 2 + (k.g - p.g) ** 2 + (k.b - p.b) ** 2;
        if (d < bd) { bd = d; best = k; }
      });
      const sameKind = clusters.filter(k => k.kind === c.kind).length;
      const th = (THRESH[c.kind] || 30) ** 2 * 3;
      if (!best || (bd > th && sameKind < (MAXK[c.kind] || 4))) {
        best = { r: p.r, g: p.g, b: p.b, area: 0, n: 0, asText: 0, asStroke: 0,
          maxW: 0, hex: c.hex, kind: c.kind, members: [] };
        clusters.push(best);
      }
      best.area += c.area; best.n += c.n;
      best.asText += c.asText; best.asStroke += c.asStroke;
      best.maxW = Math.max(best.maxW, c.maxW);
      best.members.push(c.hex);
    });

    /* 角色判定：背景 / 面板 / 描边 / 文字 / 强调色（按覆盖面积排序） */
    const canvasArea = W * H;
    const list = clusters.sort((a, b) => b.area - a.area);
    const acc = [];
    const topOf = kind => list.find(c => c.kind === kind);
    const topText = topOf("text"), topStroke = topOf("stroke");
    list.forEach(c => {
      const cover = c.area / Math.max(1, canvasArea * steps / 4);
      if (c.kind === "text") {
        if (c === topText) c.role = "ink";
        else { c.role = "accent"; c.idx = acc.length; acc.push(c.hex); }
      } else if (c.kind === "stroke") {
        if (c === topStroke) c.role = "line";
        else { c.role = "accent"; c.idx = acc.length; acc.push(c.hex); }
      } else if (cover > 0.45) c.role = "bg";
      else if (cover > 0.06 && c.maxW > W * 0.3) c.role = "surface";
      else { c.role = "accent"; c.idx = acc.length; acc.push(c.hex); }
    });
    if (!list.some(c => c.role === "bg")) {
      const biggest = list[0];
      if (biggest) biggest.role = "bg";
    }

    const colorRole = {};
    list.forEach(c => {
      c.members.forEach(mh => { colorRole[mh] = { role: c.role, idx: c.idx || 0, hex: c.hex }; });
    });

    /* 裁剪区：clip() 的路径 bbox 单独记成 mask 轨道，并给出「键 → 下标」表，
       渲染时按样本上的 mk 下标裁剪，裁剪区里的内容现在能画出来了。 */
    const maskTracks = new Map();
    masksPerFrame.forEach((ms, fi) => {
      const t = r1(cycle * fi / steps);
      ms.forEach(b => {
        const key = b.key || ("mask|" + [b.x, b.y, b.w, b.h].map(Math.round).join(","));
        let tr = maskTracks.get(key);
        if (!tr) { tr = { key, op: "mask", geom: { x: b.x, y: b.y, w: b.w, h: b.h, r: 0 }, samples: [] }; maskTracks.set(key, tr); }
        if (!tr.samples.length || tr.samples[tr.samples.length - 1].t !== t) tr.samples.push({ t, sig: "mask" });
      });
    });
    const maskList = [...maskTracks.values()];
    const maskIdx = new Map();
    maskList.forEach((tr, i) => maskIdx.set(tr.key, i));
    tracks.forEach(tr => tr.samples.forEach(s => {
      if (typeof s.mk === "string") {
        const i = maskIdx.get(s.mk);
        if (i == null) delete s.mk; else s.mk = i;
      }
    }));

    /* 置信度：抓到的形状越多越结构清晰；裁剪丢弃越多越低 */
    const shapeCount = [...tracks.values()].filter(t => t.op !== "text").length;
    let confidence = shapeCount >= 6 ? "高" : shapeCount >= 2 ? "中" : "低";
    if (dropped > steps * 3) confidence = confidence === "高" ? "中" : "低";

    const lost = [];
    if (maskList.length) lost.push(`裁剪区 ${maskList.length} 条 mask 轨道，已按所属样本重放裁剪`);
    if (shapeCount > 400) lost.push("粒子/网点已抽稀为轨道，保留密度但不保留随机相位");

    return {
      W, H, cycle,
      tracks: [...tracks.values()],
      masks: maskList,
      colors: list.map(c => ({ hex: c.hex, role: c.role, idx: c.idx, area: Math.round(c.area) })),
      colorRole,
      stats: {
        instructions: frames.reduce((a, f) => a + f.length, 0),
        tracks: tracks.size,
        masks: maskTracks.size,
        shapes: shapeCount,
        colors: list.length,
        accents: acc.length,
        dropped
      },
      report: { confidence, lost }
    };
  }

  /* ============ 取某一时刻的状态 ============ */
  function sampleAt(track, t) {
    const s = track.samples;
    if (!s.length) return null;
    if (t < s[0].t) return null;            // 还没出现
    let lo = 0, hi = s.length - 1, best = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (s[mid].t <= t) { best = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return s[best];
  }

  window.ATLAS_EXTRACT = { extract, sampleAt, Recorder };
})();
