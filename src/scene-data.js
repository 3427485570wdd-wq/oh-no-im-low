/* All movable objects have persistent world coordinates. Portions are game presets. */
window.OhNoImLow = window.OhNoImLow || {};
window.OhNoImLow.scene = {
  version: "0.6.0",
  explorationWidth: 2,
  width: 1672,
  height: 941,
  // Centers and dimensions are fractions of the world layer, independent of UI.
  // Heights preserve the SVG viewBox or raster sprite-frame ratio at scene size.
  foods: [
    { id: "F03", name: "盒装果汁", asset: "juice-carton.svg",
      x: .085, y: .37, width: .0315, height: .183248, standing: true,
      portion: "1盒，约125mL", carbs: 15, firstResponse: 1 },
    { id: "F05", name: "无糖樱桃汽水", asset: "zero-sugar-soda.svg",
      x: .61, y: .35, width: .037, height: .220875, standing: true,
      portion: "1罐，330mL", carbs: 0, firstResponse: 1 },
    { id: "F04", name: "巧克力豆饼干", asset: "chocolate-chip-cookie-sample-v1.png",
      x: .54, y: .60, width: .057, height: .139585,
      // Frame the transparent source in CSS; keep the generated alpha untouched.
      spriteFrame: { x: 200, y: 184, width: 1010, height: 696, sourceWidth: 1448, sourceHeight: 1086 },
      portion: "1块，约11g", carbs: 7.3, firstResponse: .4 },
    { id: "F06", name: "草莓软糖袋（左）", asset: "strawberry-gummy-packet.svg",
      x: .86, y: .45, width: .0355, height: .087680,
      portion: "1包，20g", carbs: 15.3, firstResponse: 1 },
    { id: "F07", name: "草莓软糖袋（右）", asset: "strawberry-gummy-packet.svg",
      x: .94, y: .62, width: .0375, height: .092620,
      portion: "1包，20g", carbs: 15.3, firstResponse: 1 },
    { id: "F02", name: "心形盒软糖", asset: "heart-gummy-box.svg",
      x: .43, y: .48, width: .041, height: .126274,
      portion: "1盒，10g", carbs: 7.7, firstResponse: 1 },
    { id: "F01", name: "袋装硬糖", asset: "hard-candy-bag.svg",
      x: .18, y: .62, width: .0525, height: .195998,
      portion: "1袋，18g（约3颗）", carbs: 16.5, firstResponse: 1 }
  ],
  // Props are deliberately drawn after food: moving them can reveal a hidden item.
  props: [
    { id: "P01", name: "粉色笔记本", asset: "notebook.svg", x: .075, y: .47, width: .065, height: .19 },
    { id: "P02", name: "紫色笔袋", asset: "pouch.svg", x: .865, y: .49, width: .067, height: .14 },
    { id: "P03", name: "手机", asset: "phone.svg", x: .43, y: .50, width: .041, height: .21 },
    { id: "P04", name: "折叠镜", asset: "mirror.svg", x: .73, y: .62, width: .052, height: .18 },
    { id: "P05", name: "签字笔", asset: "pen.svg", x: .35, y: .64, width: .062, height: .045 },
    { id: "P06", name: "水杯", asset: "bottle.svg", x: .27, y: .35, width: .032, height: .23 },
    { id: "P07", name: "另一支签字笔", asset: "pen.svg", x: .13, y: .31, width: .057, height: .04 },
    { id: "P08", name: "紫色笔记本", asset: "notebook.svg", x: .70, y: .34, width: .062, height: .18 },
    { id: "P09", name: "小收纳袋", asset: "pouch.svg", x: .34, y: .37, width: .054, height: .12 },
    { id: "P10", name: "桌角水杯", asset: "bottle.svg", x: .94, y: .30, width: .028, height: .20 }
  ]
};
