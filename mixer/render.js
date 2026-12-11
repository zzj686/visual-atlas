/* 渲染器：骨架 × 风格 token → 画面
   只做三件事：铺底（bg + 网格 + 暗角）→ 按轨道重放几何 → 按角色上色/发光 */
(function () {
  "use strict";

  const R = window.ATLAS_EXTRACT;

  function parseFont(f) {
    const m = /(?:(\d+(?:\.\d+)?)px)/.exec(f || "");
    return { size: m ? parseFloat(m[1]) : 12 };
  }

  function resolveRole(role, idx, tk, origHex) {
    const p = tk.palette;
    let base;
    switch (role) {
      case "bg": base = p.bg; break;
      case "surface": base = p.surface; break;
      case "line": base = p.line; break;
      case "ink": base = p.ink; break;
      default: base = p.accent[(idx || 0) % p.accent.length];
    }
    // 保留原骨架的明暗关系：色相跟主题走，亮度往原色靠 55%。
    // 否则一格里 7 个不同亮度的形状会全部变成同一个颜色，画面糊成一块。
    if (!origHex || /gradient|object/i.test(origHex)) return base;
    const o = parseHex(origHex);
    if (!o) return base;
    const b = parseHex(base);
    if (!b) return base;
    const L = clampL(b.l * 0.45 + o.l * 0.55);
    return hslToHex(b.h, b.s * 0.9, L, b.a);
  }

  function parseHex(s) {
    if (!s || typeof s !== "string") return null;
    let t = s.trim();
    let a = 1;
    const mRgba = /^rgba?\(([^)]+)\)$/i.exec(t);
    if (mRgba) {
      const parts = mRgba[1].split(",").map(x => parseFloat(x));
      if (parts.length >= 3) {
        if (parts.length > 3) a = isFinite(parts[3]) ? parts[3] : 1;
        return rgbToHsl(parts[0], parts[1], parts[2], a);
      }
      return null;
    }
    if (t[0] === "#") {
      t = t.slice(1);
      if (t.length === 3) t = t.split("").map(c => c + c).join("");
      if (t.length === 8) { a = parseInt(t.slice(6, 8), 16) / 255; t = t.slice(0, 6); }
      if (t.length !== 6) return null;
      return rgbToHsl(parseInt(t.slice(0, 2), 16), parseInt(t.slice(2, 4), 16), parseInt(t.slice(4, 6), 16), a);
    }
    return null;
  }
  function rgbToHsl(r, g, b, a) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    let h = 0, s = 0; const l = (mx + mn) / 2;
    if (mx !== mn) {
      const d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0));
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return { h, s, l, a: a == null ? 1 : a };
  }
  function clampL(l) { return Math.max(0.04, Math.min(0.96, l)); }
  function hslToHex(h, s, l, a) {
    h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(1, s)); l = clampL(l);
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    const to = v => Math.round((v + m) * 255).toString(16).padStart(2, "0");
    const hex = "#" + to(r) + to(g) + to(b);
    return a != null && a < 0.999 ? hexA(hex, a) : hex;
  }

  /* 给每条轨道预先算好「要用风格的哪个色」 */
  function bindRoles(skel) {
    if (skel._bound) return skel._bound;
    const cr = skel.colorRole || {};
    const empty = !Object.keys(cr).length;
    // 颜色聚类没抓到东西的条目：按面积给角色——大块面走 surface、小细节走 accent，
    // 比按顺序轮换更像原稿，也不会把一张卡拆成三种颜色。
    const bound = skel.tracks.map((tr, ti) => {
      const any = tr.samples[0] || {};
      const key = any.fill || any.stroke || "";
      let info = empty ? null : cr[key];
      const g0 = tr.geom || {};
      if (!info) {
        const area = Math.abs((g0.w || 0) * (g0.h || 0)) / Math.max(1, skel.W * skel.H);
        info = { role: area > 0.10 ? "surface" : "accent", idx: ti % 3 };
      }
      let role = tr.op === "text" ? "ink" : info.role;
      // 与底色同色的「形状」不该用 bg，否则换肤后整块消失 —— 降级成 surface
      const g = tr.geom || {};
      const isBackdrop = (g.w || 0) * (g.h || 0) > skel.W * skel.H * 0.85;
      if (role === "bg" && !isBackdrop) role = "surface";
      const idx = info.idx || 0;
      const isStroke = !any.fill && any.stroke;
      return { tr, role, idx, isStroke, hex: key };
    });
    skel._bound = bound;
    return bound;
  }

  function paintBase(ctx, W, H, tk) {
    const p = tk.palette;
    ctx.save();
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, p.bg);
    g.addColorStop(1, mixHex(p.bg, p.surface, 0.55));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // 网格（赛博风用）
    const grid = tk.texture && tk.texture.grid;
    if (grid) {
      ctx.strokeStyle = hexA(p.line, 0.55);
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= W; x += grid) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); }
      for (let y = 0; y <= H; y += grid) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); }
      ctx.stroke();
    }
    // 暗角
    const v = (tk.light && tk.light.vignette) || 0;
    if (v > 0) {
      const rg = ctx.createRadialGradient(W * 0.5, H * 0.45, Math.min(W, H) * 0.25,
        W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
      rg.addColorStop(0, "rgba(0,0,0,0)");
      rg.addColorStop(1, `rgba(0,0,0,${0.55 * v})`);
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }

  function paintGrain(ctx, W, H, tk) {
    const amt = tk.texture && tk.texture.grain;
    if (!amt) return;
    // 用一张小噪点贴图平铺，比逐像素便宜
    if (!paintGrain._tile) {
      const c = document.createElement("canvas");
      c.width = c.height = 96;
      const x = c.getContext("2d");
      const img = x.createImageData(96, 96);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = 128 + (Math.random() - 0.5) * 255;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
      x.putImageData(img, 0, 0);
      paintGrain._tile = c;
    }
    ctx.save();
    ctx.globalAlpha = Math.min(0.14, amt * 0.6);
    ctx.globalCompositeOperation = "overlay";
    const pat = ctx.createPattern(paintGrain._tile, "repeat");
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  function render(ctx, skel, tk, t, opt) {
    opt = opt || {};
    const W = skel.W, H = skel.H;
    const dpr = opt.dpr || 1;

    paintBase(ctx, W, H, tk);

    const bound = bindRoles(skel);
    // 上千个粒子的场景关掉 shadowBlur（太贵），改由底色对比撑住
    let glow = bound.length > 400 ? 0 : ((tk.light && tk.light.glow) || 0);
    // 缩略图网格里不放光：几十张卡同时 shadowBlur 会把掉帧拖到肉眼可见
    if (opt.noGlow) glow = 0;
    // shadowBlur 不吃 transform，得按画布缩放折回去，否则放大后糊成一团
    if (glow > 0 && ctx.getTransform) {
      const sx = ctx.getTransform().a || 1;
      glow = Math.min(14, (glow * 0.35) / Math.max(0.6, sx));
    }

    for (let i = 0; i < bound.length; i++) {
      const { tr, role, idx, isStroke, hex: origHex } = bound[i];
      const s = R.sampleAt(tr, t);
      if (!s) continue;
      const col = resolveRole(role, idx, tk, origHex);
      const alpha = (s.a != null ? s.a : s.alpha) == null ? 1 : (s.a != null ? s.a : s.alpha);
      if (alpha <= 0.005) continue;

      ctx.globalAlpha = alpha;
      ctx.save();
      // 该样本原本画在哪个 mask 里，就先按那个矩形裁出来
      if (s.mk != null && skel.masks && skel.masks[s.mk]) {
        const mk = skel.masks[s.mk].geom;
        ctx.beginPath();
        ctx.rect(mk.x, mk.y, mk.w, mk.h);
        ctx.clip();
      }
      if (s.t2) {
        ctx.translate(s.t2[0], s.t2[1]);
      } else {
        const mm = s.m || tr.m || [1, 0, 0, 1, 0, 0];
        ctx.transform(mm[0], mm[1], mm[2], mm[3], mm[4], mm[5]);
      }

      if (glow > 0 && role !== "bg" && role !== "surface") {
        // 大块面不发光：大色块加 shadowBlur 只会糊成一片雾
        const big = (tr.geom.w * tr.geom.h) > W * H * 0.06;
        if (!big) {
          ctx.shadowBlur = glow * (role === "accent" ? 1 : 0.5);
          ctx.shadowColor = role === "accent" ? hexA(col, 0.85) : hexA(tk.palette.ink, 0.35);
        }
      }

      if (isStroke) {
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(0.6, Math.min(3, (s.sh || s.shadow) ? 1 : 1.2));
      } else {
        ctx.fillStyle = col;
      }

      const g = tr.geom;
      if (tr.op === "rect") {
        if (g.w > W * 0.9 && g.h > H * 0.9) { ctx.restore(); continue; }  // 满屏底色交给 paintBase
        if (isStroke) strokeRound(ctx, g.x, g.y, g.w, g.h, g.r, col);
        else fillRound(ctx, g.x, g.y, g.w, g.h, g.r);
      } else if (tr.op === "circle") {
        ctx.beginPath();
        ctx.arc(g.x, g.y, Math.max(0.4, g.w / 2), 0, Math.PI * 2);
        isStroke ? strokeOnly(ctx, col) : ctx.fill();
      } else if (tr.op === "path") {
        ctx.globalAlpha = alpha * 0.85;
        ctx.fillRect(g.x, g.y, g.w, g.h);
      } else if (tr.op === "text") {
        const fs0 = parseFont(s.fo || s.font).size || 12;
        const fam = (tk.type && tk.type.family) || "ui-sans-serif";
        const wt = (tk.type && tk.type.weight) || 600;
        const str = String(s.tx != null ? s.tx : s.text || "");
        ctx.font = `${wt} ${fs0}px ${fam}`;
        ctx.textAlign = s.al || s.align || "center";
        ctx.textBaseline = s.ba || s.baseline || "middle";
        // 长文案按可用宽度缩字号，别让它溢出画布
        let fs = fs0;
        const avail = Math.max(20, (W - g.x) * 2 * 0.94);
        const w0 = ctx.measureText(str).width;
        if (w0 > avail && w0 > 0) {
          fs = Math.max(fs0 * 0.45, fs0 * avail / w0);
          ctx.font = `${wt} ${fs}px ${fam}`;
        }
        ctx.fillStyle = col;
        if (glow > 0) { ctx.shadowBlur = glow * 0.8; ctx.shadowColor = hexA(col, 0.7); }
        ctx.fillText(str, g.x, g.y);
        if (tk.texture && tk.texture.scanline) { /* 扫描线在全局更省 */ }
      }
      ctx.restore();
    }

    ctx.globalAlpha = 1;
    if (tk.texture && tk.texture.scanline) {
      ctx.save();
      ctx.globalAlpha = 0.18 * tk.texture.scanline;
      ctx.fillStyle = "#000";
      for (let y = 0; y < H; y += 3) ctx.fillRect(0, y, W, 1);
      ctx.restore();
    }
    paintGrain(ctx, W, H, tk);
  }

  function fillRound(ctx, x, y, w, h, r) {
    if (!(w > 0 && h > 0)) return;
    if (r > 0) {
      const rr = Math.min(r, Math.min(w, h) / 2);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y, x + w, y + h, rr);
      ctx.arcTo(x + w, y + h, x, y + h, rr);
      ctx.arcTo(x, y + h, x, y, rr);
      ctx.arcTo(x, y, x + w, y, rr);
      ctx.closePath();
      ctx.fill();
    } else ctx.fillRect(x, y, w, h);
  }
  function strokeRound(ctx, x, y, w, h, r, col) {
    ctx.strokeStyle = col;
    if (r > 0) {
      const rr = Math.min(r, Math.min(w, h) / 2);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y, x + w, y + h, rr);
      ctx.arcTo(x + w, y + h, x, y + h, rr);
      ctx.arcTo(x, y + h, x, y, rr);
      ctx.arcTo(x, y, x + w, y, rr);
      ctx.closePath();
      ctx.stroke();
    } else ctx.strokeRect(x, y, w, h);
  }
  function strokeOnly(ctx, col) { ctx.strokeStyle = col; ctx.stroke(); }

  /* ---------- 颜色小工具 ---------- */
  function hexToRgb(h) {
    let s = String(h).replace("#", "").trim();
    if (s.length === 3) s = s.split("").map(c => c + c).join("");
    const n = parseInt(s, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  function hexA(h, a) {
    if (!/^#/.test(String(h))) return h;
    const { r, g, b } = hexToRgb(h);
    return `rgba(${r},${g},${b},${a})`;
  }
  function mixHex(a, b, p) {
    try {
      const A = hexToRgb(a), B = hexToRgb(b);
      const m = k => Math.round(A[k] + (B[k] - A[k]) * p);
      return `rgb(${m("r")},${m("g")},${m("b")})`;
    } catch (e) { return a; }
  }

  window.ATLAS_RENDER = { render, bindRoles, resolveRole, hexA, mixHex };
})();
