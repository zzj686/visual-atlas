/* 风格 token 库（样机阶段：手写 8 条，用来验证混搭台）
   正式版由 tokenizer 从 504 条风格卡的提示词批量产出同结构 JSON。
   字段含义见 README「风格 token 结构」。 */
window.ATLAS_TOKENS = {
  version: "tokens/v1",
  styles: [
    {
      id: "L-001", zh: "赛博朋克", en: "Cyberpunk", family: "style", src: "local",
      cat: "cyber", catLabel: "本地预设 · 赛博朋克", lz: "L5",
      prompt: "Near-black violet base, electric cyan and magenta rim light, heavy neon bloom, thin grid backdrop, scanlines, squared-off glyphs.",
      palette: { bg: "#08040F", surface: "#120A22", ink: "#EAF7FF", line: "#2B1D4A",
        accent: ["#00E9FF", "#FF2E97", "#B026FF", "#9DFF3D"] },
      light: { glow: 20, vignette: 0.46, key: 0.95 },
      texture: { grain: 0.05, grid: 34, scanline: 0.4 },
      type: { family: "ui-sans-serif", weight: 700, tracking: -0.005 },
      affinity: { tempo: "fast", prefers: ["stagger", "splitflap"] },
      intro: "深紫黑底 + 青色/品红双主光，发光压边、扫描线铺底，字重加粗。"
    },
    {
      id: "L-002", zh: "中国水墨", en: "Ink Wash", family: "style", src: "local",
      cat: "cn", catLabel: "本地预设 · 中国水墨", lz: "L5",
      prompt: "Rice-paper cream ground, sumi ink blacks graded by wash, vermilion seal accent, hairline strokes, generous negative space, serif brush-written type.",
      palette: { bg: "#F7F2E7", surface: "#EFE7D6", ink: "#17150F", line: "#9A9284",
        accent: ["#A6492F", "#4C6B57", "#5C5A52", "#20201C"] },
      light: { glow: 0, vignette: 0.12, key: 0.35 },
      texture: { grain: 0.06, grid: 0, scanline: 0 },
      type: { family: "Georgia, serif", weight: 500, tracking: 0.04 },
      affinity: { tempo: "slow", prefers: ["splitflap", "stagger"] },
      intro: "宣纸米白底 + 墨色浓淡，细线、纸纹、洇墨，朱砂点睛，衬线字。"
    },
    {
      id: "S-001", zh: "莫兰迪米白", en: "Morandi Paper", family: "style",
      cat: "print", catLabel: "印刷 · 纸感", lz: "L2",
      prompt: "Soft off-white paper base, muted slate blue and sage accents, matte print texture, low contrast, warm neutral ink.",
      palette: { bg: "#F4F1EC", surface: "#EBE7DC", ink: "#2C2E33", line: "#B4AEA0",
        accent: ["#7C8EA6", "#C4B3A4", "#D3C49B", "#8FA396"] },
      light: { glow: 0, vignette: 0.08, key: 0.2 },
      texture: { grain: 0.06, grid: 0, scanline: 0 },
      type: { family: "ui-sans-serif", weight: 600, tracking: 0 },
      affinity: { tempo: "medium", prefers: ["stagger", "splitflap"] },
      intro: "低饱和、纸张底色，适合做参考图鉴的默认底。"
    },
    {
      id: "S-002", zh: "霓虹紫青", en: "Neon Violet-Cyan", family: "style",
      cat: "cyber", catLabel: "赛博 · 霓虹", lz: "L4",
      prompt: "Deep near-black indigo base, electric cyan and violet accents, neon rim glow, thin grid backdrop, high contrast.",
      palette: { bg: "#07060D", surface: "#0E0F1A", ink: "#E8F0FF", line: "#2A2C4E",
        accent: ["#35E0F0", "#8A6BFF", "#FF3D8B", "#63F5B8"] },
      light: { glow: 16, vignette: 0.4, key: 0.9 },
      texture: { grain: 0.1, grid: 26, scanline: 0 },
      type: { family: "ui-sans-serif", weight: 700, tracking: -0.01 },
      affinity: { tempo: "fast", prefers: ["stagger", "halftone"] },
      intro: "深底 + 双主光，发光压在边缘，适合动效强调。"
    },
    {
      id: "S-003", zh: "青绿终端", en: "Jade Terminal", family: "style",
      cat: "cyber", catLabel: "赛博 · 终端", lz: "L3",
      prompt: "Near-black green base, phosphor jade and lime accents, terminal scanlines, crisp mono type.",
      palette: { bg: "#04090A", surface: "#0A1512", ink: "#CFFFE9", line: "#1D3B32",
        accent: ["#22E3B4", "#A8FF60", "#FFB020", "#35E0F0"] },
      light: { glow: 12, vignette: 0.45, key: 0.8 },
      texture: { grain: 0.12, grid: 0, scanline: 0.3 },
      type: { family: "ui-monospace", weight: 600, tracking: 0.02 },
      affinity: { tempo: "fast", prefers: ["splitflap", "stagger"] },
      intro: "磷光绿屏，扫描线质感，适合数据／时刻类动效。"
    },
    {
      id: "S-004", zh: "落日霓虹", en: "Sunset Neon", family: "style",
      cat: "cyber", catLabel: "赛博 · 落日", lz: "L4",
      prompt: "Indigo-magenta night base, hot pink and tangerine accents, warm bloom, soft grain.",
      palette: { bg: "#12061C", surface: "#1D0C2C", ink: "#FFE9F2", line: "#3A1E52",
        accent: ["#FF4D9D", "#9B6BFF", "#FF8A3D", "#FFD166"] },
      light: { glow: 18, vignette: 0.35, key: 0.85 },
      texture: { grain: 0.14, grid: 0, scanline: 0 },
      type: { family: "ui-sans-serif", weight: 700, tracking: -0.02 },
      affinity: { tempo: "medium", prefers: ["halftone", "stagger"] },
      intro: "紫底暖光，粉橘双色，宣传感强，适合封面主视觉。"
    },
    {
      id: "S-005", zh: "冷玻璃", en: "Cold Glass", family: "style",
      cat: "material", catLabel: "材质 · 玻璃", lz: "L1",
      prompt: "Midnight blue base, frosted glass panels, cyan edge light, deep focus, cool neutral ink.",
      palette: { bg: "#0B1220", surface: "#14213A", ink: "#E8F4FF", line: "#26456E",
        accent: ["#5FD3FF", "#2E7DFF", "#9BE7FF", "#6E8CFF"] },
      light: { glow: 22, vignette: 0.3, key: 0.7 },
      texture: { grain: 0.05, grid: 0, scanline: 0 },
      type: { family: "ui-sans-serif", weight: 500, tracking: 0.01 },
      affinity: { tempo: "slow", prefers: ["stagger"] },
      intro: "磨砂玻璃面板 + 青色边缘光，冷、干净、有厚度。"
    },
    {
      id: "S-006", zh: "暖褐胶片", en: "Warm Film", family: "style",
      cat: "print", catLabel: "胶片 · 暖调", lz: "L2",
      prompt: "Warm brown base, sepia and amber accents, heavy film grain, soft halation, no glow.",
      palette: { bg: "#2A1F18", surface: "#3A2B20", ink: "#F2E4CE", line: "#6B4F3A",
        accent: ["#C98B4B", "#8C5A3C", "#D9B382", "#A6703F"] },
      light: { glow: 0, vignette: 0.5, key: 0.5 },
      texture: { grain: 0.2, grid: 0, scanline: 0 },
      type: { family: "Georgia, serif", weight: 600, tracking: 0 },
      affinity: { tempo: "slow", prefers: ["splitflap", "halftone"] },
      intro: "暖褐 + 重颗粒 + 光晕溢出，复古胶片感。"
    },
    {
      id: "S-007", zh: "黑白哑光", en: "Matte Mono", family: "style",
      cat: "print", catLabel: "黑白 · 哑光", lz: "L1",
      prompt: "Near-black matte base, grayscale accents, no glow, no grain, hard geometry.",
      palette: { bg: "#121212", surface: "#1C1C1C", ink: "#F2F2F2", line: "#3A3A3A",
        accent: ["#9A9A9A", "#5A5A5A", "#D0D0D0", "#787878"] },
      light: { glow: 0, vignette: 0.2, key: 0.4 },
      texture: { grain: 0, grid: 0, scanline: 0 },
      type: { family: "Helvetica, Arial, sans-serif", weight: 700, tracking: 0.02 },
      affinity: { tempo: "medium", prefers: ["stagger", "splitflap"] },
      intro: "纯灰阶，靠形状和间距说话，最不容易出错的一套。"
    },
    {
      id: "S-008", zh: "薄雾淡彩", en: "Mist Pastel", family: "style",
      cat: "material", catLabel: "材质 · 雾感", lz: "L1",
      prompt: "Pale warm grey base, dusty pastel accents, very low contrast, airy diffusion, soft shadow.",
      palette: { bg: "#E9E6DF", surface: "#DFDBD2", ink: "#3A3C40", line: "#B9B4A8",
        accent: ["#A8B4BE", "#CDBFAE", "#B6C2B4", "#D6C6C0"] },
      light: { glow: 0, vignette: 0.1, key: 0.25 },
      texture: { grain: 0.04, grid: 0, scanline: 0 },
      type: { family: "ui-sans-serif", weight: 400, tracking: 0.03 },
      affinity: { tempo: "slow", prefers: ["halftone", "stagger"] },
      intro: "低对比、雾面扩散，适合做留白多的版式。"
    }
  ]
};
