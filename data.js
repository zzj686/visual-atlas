/* 视觉参考图鉴 · 样卡数据（6 条 / 全量 768 条）
   一条记录一行，页面只读这里的数据画卡。
   动效卡数据源：motion-prompt（MIT, (c) 2026 Shohei Ohtaki）
   风格卡数据源：atlas.letz.ai（视觉特效史）                                        */
window.ATLAS = {
  meta: {
    title: "AI 视频视觉参考图鉴",
    sub: "样卡预览 · 7 张（动效 3 + 风格 3 + 镜头 1）／全量计划 768 张",
    stats: [
      { n: "7", t: "样卡" },
      { n: "768", t: "全量条目" },
      { n: "2", t: "资料源" },
      { n: "3", t: "动态演示" }
    ],
    sources: [
      { name: "motion-prompt 动效提示词库", url: "https://github.com/showheyohtaki/motion-prompt", note: "MIT 许可，代码可商用，需保留首行署名" },
      { name: "Atlas of Visual Effects 视觉特效史", url: "https://atlas.letz.ai", note: "504 条（321 历史 + 183 机器），示例图多为历史影像引用" }
    ],
    /* 大类（顶层分组）= 想加就加一行，页面自动多一个分组和一条筛选；cards 里 family 对上 key 即可 */
    families: [
      { key: "motion", label: "动效配词卡", note: "motion-prompt · 264 条 · MIT", chip: "动效" },
      { key: "style", label: "风格参考卡", note: "Atlas of Visual Effects · 504 条", chip: "风格" },
      { key: "lens", label: "专业镜头语言", note: "运镜 / 构图 / 光学 · 待补录", chip: "镜头" }
    ]
  },
  cards: [
    {
      id: "m002", family: "motion", type: "motion", no: "002", demo: "stagger", cycle: "2.35s",
      zh: "交错动画", en: "Stagger",
      cat: "entrances-text", catLabel: "入场 · 文字",
      intro: "一排柱子、卡片或图标错开一点时间依次出现，每根晚 0.12 秒，落下时略微回弹。适合开场字标、数据条、功能列表依次点亮。",
      prompt: "用交错动画让五张卡片从左到右依次入场，每张间隔 0.08 s。",
      source: "https://showheyohtaki.github.io/motion-prompt/api/v1/e/002.txt",
      sourceName: "motion-prompt #002",
      spec: [
        "一轮 2.35 秒：七根柱子（宽 44、间距 20，高 52/84/68/112/92/136/158），蓝、珊瑚、黄、薄荷四色轮换。",
        "第 i 根柱子在 0.15 + 0.12·i 秒开始，0.5 秒内从 0 长到满高，backOut(s = 2.6)，底部对齐，略过冲后回落。",
        "样卡演示为方便循环观看，把起步提前到 0.02 秒、0.45 秒长成，并省掉了退场段。",
        "柱顶上方 16px 的白点（半径 6.5）比柱子晚 0.34 秒启动，弹簧 1 − e^(−7t)·cos(16t)。",
        "退场：从 1.78 + 0.045·i 秒起柱子用 cubic ease-in 在 0.26 秒内缩小，白点更早，1.70 + 0.045·i 秒起 0.2 秒内消失。"
      ],
      tags: ["stagger", "sequence", "delay", "cascade", "entrance", "bar-chart"]
    },
    {
      id: "m255", family: "motion", type: "motion", no: "255", demo: "splitflap", cycle: "9.4s",
      zh: "翻牌显示", en: "Split-flap display",
      cat: "touch", catLabel: "交互质感 · 文字",
      intro: "像车站时刻牌那样，每个字上下两半分开翻转几次，最后停在下一个字。适合目的地、时间、价格、旅程信息的硬切更换。",
      prompt: "把首屏的目的地和时间做成翻牌显示：每个字的牌上下分开翻转 3 到 5 次后停在下一个字，从左边起每个字晚 0.045 秒开始。",
      source: "https://showheyohtaki.github.io/motion-prompt/api/v1/e/255.txt",
      sourceName: "motion-prompt #255",
      spec: [
        "视口 511 × 170：11 块 34 × 54 的字母牌（圆角 5），间距 4px。一轮 4.7 秒（9.4 秒周期里跑两次）。",
        "切换发生在 0.5 / 2.0 / 3.5 秒：TOKYO 09:30 → PARIS 11:05 → SEOUL 13:40 → 回到起点。第 i 个字晚 i × 0.045 秒起步。",
        "每次翻转 0.09 秒。没变的字母不动；要变的字母在 3 到 5 个中间字母间翻过，停在新字母上。",
        "单次翻转 f（0–1）：背面，上半显示下一个字母、下半显示当前字母；f < 0.5 时当前上半绕中线下折（渐暗），f ≥ 0.5 时下一个下半向下展开。",
        "与 #156 悬停文字滚动、#129 文字抖动不同：翻牌是牌面物理掉落再翻正。"
      ],
      tags: ["split-flap", "solari", "flip", "departure-board", "text", "retro"]
    },
    {
      id: "m263", family: "motion", type: "motion", no: "263", demo: "halftone", cycle: "9.4s",
      zh: "半色调", en: "Halftone",
      cat: "texture", catLabel: "纹理 · 印刷",
      intro: "用网点的大小表现明暗，越亮点越大，像旧报纸、波普海报的印刷质感。适合片头标题底纹、复古包装特写、转场叠化。",
      prompt: "把主视觉做成半色调：8px 间距的网点按亮度决定大小，深蓝和中蓝两层网点以不同角度叠加。",
      source: "https://showheyohtaki.github.io/motion-prompt/api/v1/e/263.txt",
      sourceName: "motion-prompt #263",
      spec: [
        "视口 511 × 170，浅蓝底 #F1F5FF。一轮 4.7 秒（9.4 秒周期跑两次）。",
        "源画面（0–1）：太阳 = 1.15 − 距离/70（圆心 x = 360 + 20·sin a，y = 70 − 10·cos a）；波浪在 118 + 12·sin(0.028x − a) + 6·sin(0.06x + 2a) 这条线下 40px 内由 0 升到 1。a = 2πt/4.7。",
        "8px 网格上的点，半径 = 8 × 0.58 × √亮度（最大约 4.6px）。太阳用 #2F6BEB、15°，波浪用中蓝 #9DB8F6、75°，两者重叠区用 #2F6BEB、45°，以 multiply 叠加。",
        "左边 x = 180–250 处网点收缩，与留白融合。",
        "与 #197 点彩（手绘点阵画风）不同：半色调是规则印刷网屏，把亮度换算成点的大小。"
      ],
      tags: ["halftone", "dots", "print", "screen", "retro", "pop-art"]
    },
    {
      id: "s100", family: "style", type: "style", no: "H100", demo: "technicolor",
      zh: "三色带特艺彩色", en: "Three-Strip Technicolor",
      cat: "1930s", catLabel: "1930s · 色彩工艺",
      intro: "三条黑白胶片分别记录红、绿、蓝，印片时再合成——所以红绿蓝浓得像染料，颜色彼此分得很开，脸是暖的，黑是实心的深黑。适合复古好莱坞感的人物特写与服装戏。",
      prompt: "Apply a Three-Strip Dye-Transfer Cinema treatment with richly saturated reds, emerald greens, clear blues, warm natural skin tones where present, and deep neutral blacks. Use dense dye-like color, controlled luminous highlights, fine film grain, crisp separation between hues, and softly rounded photographic detail. Keep the original subject and composition.",
      source: "https://atlas.letz.ai/effect/three-strip-technicolor",
      sourceName: "Atlas · H100/321",
      spec: [
        "识别：颜色浓而不脏；红、绿、蓝各自成块，暖肤色，深黑位。",
        "原理：分光棱镜把光分到三条黑白胶片，各记一个原色分量，彩色印片时用染料转印重新合成。",
        "代表作：Becky Sharp（1935，首部全片使用该工艺的真人长片）、The Wizard of Oz（1939）。",
        "注意：它是一个拍摄 + 印片流程，不是一层滤镜；不是所有挂「Color by Technicolor」的片子都用过三色带摄影机。"
      ],
      tags: ["1930s", "color", "technicolor", "dye-transfer", "hollywood", "grain"]
    },
    {
      id: "s126", family: "style", type: "style", no: "H126", demo: "dollyzoom",
      zh: "推拉变焦", en: "Dolly Zoom / Contra-zoom",
      cat: "1950s", catLabel: "1950s · 镜头语言",
      intro: "镜头往前走、焦距同时往反方向拉：人不变大，背景却被吸进来或者推出去，空间像突然不稳。适合人物顿悟、恐惧、身份崩塌的那一秒。",
      prompt: "Apply a Dolly Zoom effect as a single cinematic still, keeping the main subject sharp and unchanged in size while stretching background depth along the existing perspective lines. Add restrained radial streaking, exaggerated near-to-far separation, and subtle optical softness toward the edges. Keep the original subject and composition.",
      source: "https://atlas.letz.ai/effect/dolly-zoom",
      sourceName: "Atlas · H126/321",
      spec: [
        "识别：主体大小几乎没变，但背景的空间关系变了，画面有种失重感。",
        "原理：机位前后移动，同时焦距反向变化；主体尺寸靠两者抵消，透视关系却变了。",
        "代表作：Hitchcock《Vertigo》(1958) 楼梯井；Spielberg《Jaws》(1975)。",
        "区别：普通变焦不改变透视，机位移动才是关键；Vertigo 那个经典楼梯镜头其实是用横放的模型拍的。"
      ],
      tags: ["1950s", "camera", "zoom", "perspective", "vertigo", "hitchcock"]
    },
    {
      id: "s216", family: "style", type: "style", no: "H216", demo: "bullettime",
      zh: "子弹时间", en: "Bullet Time",
      cat: "1990s", catLabel: "1990s · 时间切片",
      intro: "动作几乎静止，视线却绕着人飞一圈；空气里的小颗粒悬在半空，只有远处的背景被拉出弧线。适合主角开挂瞬间、产品环绕特写。",
      prompt: "Apply a Bullet Time effect that suggests an orbiting camera around nearly frozen action. Keep the subject exceptionally sharp, suspend tiny airborne particles, and add restrained curved motion streaks only to distant surroundings, emphasizing depth separation and cinematic directional lighting. Keep the original subject and composition.",
      source: "https://atlas.letz.ai/effect/bullet-time",
      sourceName: "Atlas · H216/321",
      spec: [
        "识别：动作近乎冻结，视角在绕着主体移动，微观细节（水珠、碎片、尘埃）被悬停放大。",
        "原理：空间上分布的一圈相机在同一瞬间（或极短间隔）各拍一张，序列跳换视点，再用插帧和数字背景把运动抹平。",
        "代表作：《The Matrix》(1999)，John Gaeta 团队用了多达 120 台相机。",
        "区别：超级慢动作只是把时间放慢、视角不变；子弹时间额外给了空间视点的变化。"
      ],
      tags: ["1990s", "time-slice", "camera-array", "matrix", "frozen", "orbit"]
    },
    {
      id: "l090", family: "lens", type: "lens", no: "L-090", demo: "dutch",
      zh: "荷兰角", en: "Dutch Angle / Canted Framing",
      cat: "framing", catLabel: "运镜 · 构图",
      intro: "把地平线故意歪过去十几度，画面立刻失去重心。人物嘴上说没事，观众已经觉得不对劲。适合心理失衡、对峙、危险逼近的镜头。",
      prompt: "Apply a Dutch Angle (canted framing) as a single cinematic still: tilt the frame 12–20 degrees so the horizon is visibly off-level, keep the subject upright in frame but let verticals lean, hold a calm center-weighted composition, subtle vignette, and keep the original subject and composition.",
      source: "https://atlas.letz.ai",
      sourceName: "示例占位 · 待补 Atlas 编号",
      spec: [
        "识别：地平线或垂直参考线明显倾斜（通常 12–20°，超过 30° 会变成表现主义）。",
        "机制：倾斜带来「不稳」的观感，因为人脑默认地平线水平；倾斜越大，焦虑感越强。",
        "经典：《第三人》(1949) 维也纳下水道的斜线；德国表现主义与黑色电影大量使用；香港武侠片用于对峙。",
        "注意：只倾斜不构图等于随手歪相机——要配合中心构图、对称或强引导线，倾斜才有叙事意义。"
      ],
      tags: ["dutch-angle", "canted", "framing", "noir", "tension", "camera"]
    }
  ]
};