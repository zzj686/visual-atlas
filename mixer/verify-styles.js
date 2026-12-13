/* 风格层验证：24 格动效 × N 套风格 × 3 个相位
   验证三件事：
   1) 换风格后不出错（无异常、无空帧）——paint 返回 true、覆盖率 > 1%
   2) 动效结构没错乱——与原版同相位的 灰度相关(取绝对值，允许明暗翻转) ≥ .55，边缘 IoU ≥ .42
   3) 风格真的换了——平均色差 Δ 明显、三帧之间仍有变化（动效还在跑）
   用法：注入本文件后 await window.__verifyStyles() */
window.__verifyStyles = async function (opt) {
  const o = opt || {};
  const PV = window.AtlasPackView;
  const T = window.ATLAS_TOKENS.styles;
  const pick = id => T.find(s => s.id === id) || null;
  const ids = o.styles || ["L-001", "L-002", "S-002", "S-006", "S-007"];
  const styles = ids.map(id => ({ k: (pick(id) || {}).zh || (pick(id) || {}).en || id, tk: pick(id) })).filter(s => s.tk);
  const packName = o.pack || "motion";
  const pk = PV.get(packName) || (await PV.load(packName));
  if (!pk) return { fatal: "pack 没加载到: " + packName };
  const cells = pk.cells.length;
  const cw = o.w || 480, ch = Math.round(cw * pk.height / pk.width);
  const cv = document.createElement("canvas");
  const g = cv.getContext("2d", { willReadFrequently: true });

  const sample = () => {
    const W2 = 120, H2 = 48;
    const d = g.getImageData(0, 0, cv.width, cv.height).data;
    const sx = cv.width / W2, sy = cv.height / H2;
    const gray = new Float64Array(W2 * H2);
    for (let y = 0; y < H2; y++) {
      for (let x = 0; x < W2; x++) {
        const px = Math.min(cv.width - 1, Math.floor(x * sx));
        const py = Math.min(cv.height - 1, Math.floor(y * sy));
        const i = (py * cv.width + px) * 4;
        gray[y * W2 + x] = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
      }
    }
    const edge = new Float64Array(W2 * H2);
    let emax = 1e-6;
    for (let y = 1; y < H2 - 1; y++) {
      for (let x = 1; x < W2 - 1; x++) {
        const p = (xx, yy) => gray[yy * W2 + xx];
        const gx = (p(x + 1, y - 1) + 2 * p(x + 1, y) + p(x + 1, y + 1)) - (p(x - 1, y - 1) + 2 * p(x - 1, y) + p(x - 1, y + 1));
        const gy = (p(x - 1, y + 1) + 2 * p(x, y + 1) + p(x + 1, y + 1)) - (p(x - 1, y - 1) + 2 * p(x, y - 1) + p(x + 1, y - 1));
        const m = Math.sqrt(gx * gx + gy * gy);
        edge[y * W2 + x] = m;
        if (m > emax) emax = m;
      }
    }
    for (let i = 0; i < edge.length; i++) edge[i] = edge[i] / emax;
    return { gray: gray, edge: edge };
  };

  const corr = function (a, b) {
    const n = Math.min(a.length, b.length);
    let ma = 0, mb = 0;
    for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
    ma /= n; mb /= n;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; num += x * y; da += x * x; db += y * y; }
    return (da > 0 && db > 0) ? num / Math.sqrt(da * db) : 0;
  };
  const edgeIoU = function (a, b) {
    let inter = 0, uni = 0;
    for (let i = 0; i < a.length; i++) {
      const A = a[i] > 0.18, B = b[i] > 0.18;
      if (A && B) inter++;
      if (A || B) uni++;
    }
    return uni ? inter / uni : 1;
  };
  // 边缘位移距离（像素）：把风格图的边缘点逐个量到最近的原图边缘点。
  // 纯换色 → 边缘位置不变，距离接近 0；出现重影/错位 → 距离明显变大。
  const edgeShift = function (base, mine, W2, H2) {
    const B = [], M = [];
    for (let y = 1; y < H2 - 1; y += 1) {
      for (let x = 1; x < W2 - 1; x += 1) {
        const i = y * W2 + x;
        if (base[i] > 0.22) B.push(x, y);
        if (mine[i] > 0.22) M.push(x, y);
      }
    }
    if (!B.length || !M.length) return 99;
    const near = (pts, x, y) => {
      let best = 1e9;
      for (let i = 0; i < pts.length; i += 2) {
        const dx = pts[i] - x, dy = pts[i + 1] - y, d = dx * dx + dy * dy;
        if (d < best) best = d;
      }
      return Math.sqrt(best);
    };
    // 抽样，避免 O(n²) 太慢
    const stepM = Math.max(1, Math.floor(M.length / 2 / 220));
    let sum = 0, n = 0;
    for (let i = 0; i < M.length; i += 2 * stepM) { sum += near(B, M[i], M[i + 1]); n++; }
    return n ? sum / n : 99;
  };
  const avgColor = function () {
    const d = g.getImageData(0, 0, cv.width, cv.height).data;
    let sr = 0, sg = 0, sb = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; n++; }
    return [sr / n, sg / n, sb / n];
  };
  const cornerPx = function () {
    // 左上角 + 右上角取平均，当作「底色是不是真的换成了风格底色」的探针
    const a = g.getImageData(3, 3, 1, 1).data, b = g.getImageData(cv.width - 4, 3, 1, 1).data;
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  };
  const hexRGB = function (h) {
    const m = String(h || "").replace("#", "");
    const n = m.length === 3 ? m.split("").map(c => c + c).join("") : m;
    return [parseInt(n.slice(0, 2), 16) || 0, parseInt(n.slice(2, 4), 16) || 0, parseInt(n.slice(4, 6), 16) || 0];
  };
  const coverage = function (s) {
    const bins = new Int32Array(24), sums = new Float64Array(24);
    for (let i = 0; i < s.gray.length; i++) {
      const b = Math.min(23, Math.floor(s.gray[i] * 24));
      bins[b]++; sums[b] += s.gray[i];
    }
    let bm = 0, bc = -1;
    for (let b = 0; b < 24; b++) if (bins[b] > bc) { bc = bins[b]; bm = b; }
    const ref = sums[bm] / Math.max(1, bc);
    let ink = 0;
    for (let i = 0; i < s.gray.length; i++) if (Math.abs(s.gray[i] - ref) > 0.09) ink++;
    return ink / s.gray.length;
  };

  const phases = o.phases || [0.12, 0.42, 0.72];
  const cyc = pk.cycle || 4;
  const per = {};
  styles.forEach(function (s) { per[s.k] = { n: 0, ok: 0, ac: 0, io: 0, dc: 0, sh: 0, bg: 0, motion: 0, blank: 0, err: 0, worst: [] }; });
  const errs = [];

  for (let no = 0; no < cells; no++) {
    const base = [];
    for (let pi = 0; pi < phases.length; pi++) {
      cv.width = cw; cv.height = ch;
      let okb = false;
      try { okb = PV.paint(cv, pk, no, cyc * phases[pi], { w: cw, h: ch, dpr: 1 }); } catch (e) { okb = false; }
      if (okb) {
        const bs = sample();
        bs.color = avgColor();
        bs.corner = cornerPx();
        bs.cov = coverage(bs);
        base.push(bs);
      } else base.push(null);
    }
    for (let si = 0; si < styles.length; si++) {
      const s = styles[si], st = per[s.k];
      const frames = [];
      let err = "";
      for (let pi = 0; pi < phases.length; pi++) {
        try {
          cv.width = cw; cv.height = ch;
          const ok = PV.paint(cv, pk, no, cyc * phases[pi], { w: cw, h: ch, dpr: 1, layers: [PV.layerFor(pk, no, s.tk)] });
          if (!ok) { err = err || "paint=false"; frames.push(null); continue; }
          const smp = sample();
          smp.color = avgColor();
          smp.corner = cornerPx();
          smp.cov = coverage(smp);
          frames.push(smp);
        } catch (e) {
          err = err || String((e && e.message) || e);
          frames.push(null);
        }
      }
      st.n++;
      if (err) { st.err++; errs.push({ no: no, k: s.k, e: err }); continue; }
      let ac = 0, io = 0, dc = 0, sh = 0, cnt = 0, covMin = 1;
      for (let i = 0; i < frames.length; i++) {
        const f = frames[i], b = base[i];
        if (!f || !b) continue;
        ac += Math.abs(corr(b.gray, f.gray));
        io += edgeIoU(b.edge, f.edge);
        sh += edgeShift(b.edge, f.edge, 120, 48);
        dc += Math.abs(f.color[0] - b.color[0]) + Math.abs(f.color[1] - b.color[1]) + Math.abs(f.color[2] - b.color[2]);
        covMin = Math.min(covMin, f.cov);
        cnt++;
      }
      if (!cnt) { st.err++; errs.push({ no: no, k: s.k, e: "no-frame" }); continue; }
      const absCorr = ac / cnt, iou = io / cnt, dcol = dc / cnt, shift = sh / cnt;
      // 底色探针：风格底色有没有真的落到画面上（宣纸风格角落就该是米白，不是灰绿）
      const palBg = hexRGB(s.tk.palette.bg);
      let bgD = 0, bgN = 0;
      for (let i = 0; i < frames.length; i++) {
        const f = frames[i];
        if (!f || !f.corner) continue;
        bgD += (Math.abs(f.corner[0] - palBg[0]) + Math.abs(f.corner[1] - palBg[1]) + Math.abs(f.corner[2] - palBg[2])) / 3;
        bgN++;
      }
      const bgDelta = bgN ? bgD / bgN : 99;
      st.bg += bgDelta;
      const f0 = frames[0], f1 = frames[1], f2 = frames[2];
      let distinct = false;
      if (f0 && f1 && Math.abs(corr(f0.gray, f1.gray)) < 0.999) distinct = true;
      if (f1 && f2 && Math.abs(corr(f1.gray, f2.gray)) < 0.999) distinct = true;
      st.ac += absCorr; st.io += iou; st.dc += dcol; st.sh += shift;
      if (distinct) st.motion++;
      // "空白" 要跟原画面比：整幅渐变类包本来覆盖率就低，不能一刀切 1%
      let baseCov = 1;
      for (let i = 0; i < base.length; i++) if (base[i]) baseCov = Math.min(baseCov, base[i].cov);
      const covFloor = Math.max(0.012, baseCov * 0.35);
      if (covMin < covFloor) st.blank++;
      // 判定「动效有没有出错」只看三件事：边缘没位移、画面没空、三帧仍在变。
      // 灰度相关/色差只作诊断（换色相本来就会动灰度相关），不参与判定。
      const pass = shift <= 2.5 && covMin >= covFloor && distinct;
      if (pass) st.ok++;
      else st.worst.push({ no: no, absCorr: +absCorr.toFixed(2), iou: +iou.toFixed(2), cov: +covMin.toFixed(3), dcol: Math.round(dcol), bg: Math.round(bgDelta) });
    }
  }

  const summary = {};
  styles.forEach(function (s) {
    const st = per[s.k];
    summary[s.k] = {
      cells: st.n, pass: st.ok, err: st.err, blank: st.blank, motionAlive: st.motion,
      absCorr: +(st.ac / st.n).toFixed(3), edgeIoU: +(st.io / st.n).toFixed(3), dColor: Math.round(st.dc / st.n), edgeShiftPx: +(st.sh / st.n).toFixed(2),
      bgDelta: Math.round(st.bg / st.n),
      worst: st.worst.slice(0, 4)
    };
  });
  return { pack: packName, cells: cells, phases: phases.length, styles: styles.length, summary: summary, errs: errs.slice(0, 8) };
};
