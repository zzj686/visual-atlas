/* 主题切换：莫兰迪米白（默认）/ 霓虹紫青 / 青绿终端 / 落日霓虹 */
(function () {
  "use strict";

  const THEMES = [
    { key: "light", name: "莫兰迪米白", sw: ["#F4F1EC", "#7C8EA6", "#C4B3A4"] },
    { key: "violet", name: "霓虹紫青", sw: ["#0B0913", "#35E0F0", "#FF3D8B"] },
    { key: "jade", name: "青绿终端", sw: ["#060D0C", "#22E3B4", "#FFB020"] },
    { key: "sunset", name: "落日霓虹", sw: ["#160824", "#FF4D9D", "#9B6BFF"] }
  ];

  const STORE = "atlas-theme";

  function apply(key) {
    const t = THEMES.some(x => x.key === key) ? key : "light";
    if (t === "light") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", t);

    // 让 Canvas 演示重新读取主题色
    if (typeof window.ATLAS_REFRESH_PALETTE === "function") window.ATLAS_REFRESH_PALETTE();

    document.querySelectorAll(".themebar button").forEach(b => {
      b.setAttribute("aria-pressed", String(b.dataset.theme === t));
    });

    try { localStorage.setItem(STORE, t); } catch (e) { /* file:// 下可能被限制，忽略 */ }
    return t;
  }

  function build() {
    const bar = document.createElement("div");
    bar.className = "themebar";
    bar.innerHTML = `<span class="lab">配色</span>` + THEMES.map(t =>
      `<button data-theme="${t.key}" aria-pressed="false" title="${t.name}">
         <span class="sw" style="background:${t.sw[0]};box-shadow:0 0 0 1px ${t.sw[1]}, inset 0 0 6px ${t.sw[2]}"></span>${t.name}
       </button>`).join("");
    bar.addEventListener("click", e => {
      const b = e.target.closest("button[data-theme]");
      if (b) apply(b.dataset.theme);
    });
    document.body.appendChild(bar);
  }

  let saved = "light";
  try { saved = localStorage.getItem(STORE) || "light"; } catch (e) { saved = "light"; }

  build();
  apply(saved);

  // 供截图/外部调用：window.ATLAS_SET_THEME('violet')
  window.ATLAS_SET_THEME = apply;
  window.ATLAS_THEMES = THEMES;
})();