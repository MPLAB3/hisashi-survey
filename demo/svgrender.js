/* シーンをSVGに描画(モデル座標8400x5940をビューポートに縮尺) */
function sceneToSVGElement(scene, width) {
  const NS = "http://www.w3.org/2000/svg";
  const W = 420 * (scene.N || 20), H = 297 * (scene.N || 20);  // A3×N倍の用紙
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("width", width || "100%");
  svg.style.background = "#fff";
  const fy = y => H - y;
  const ACI = {0:"#000",1:"red",2:"yellow",3:"green",4:"cyan",5:"blue",6:"magenta",7:"#222",8:"#999",50:"#c8c800",140:"#00c8c8",256:null};
  const layerCol = {"寸法線":"#999","引出線":"#999","ハッチ":"#999","ボルト・ビス":"#999","ｶﾊﾞｰ4":"magenta","フタ":"magenta","ｶﾊﾞｰ1":"cyan","ｶﾊﾞｰ3":"green"};
  function strokeOf(it) {
    if (it.color !== undefined && it.color !== 256 && ACI[it.color]) return ACI[it.color];
    return layerCol[it.layer] || "#222";
  }
  const lw = W/840;  // 線幅: 印刷0.1mm相当
  for (const it of scene.items) {
    let e = null;
    if (it.t === "line") {
      e = document.createElementNS(NS, "line");
      e.setAttribute("x1", it.x1); e.setAttribute("y1", fy(it.y1));
      e.setAttribute("x2", it.x2); e.setAttribute("y2", fy(it.y2));
      e.setAttribute("stroke", strokeOf(it));
      e.setAttribute("stroke-width", lw);
    } else if (it.t === "circle") {
      e = document.createElementNS(NS, "circle");
      e.setAttribute("cx", it.x); e.setAttribute("cy", fy(it.y)); e.setAttribute("r", it.r);
      e.setAttribute("fill", "none"); e.setAttribute("stroke", strokeOf(it));
      e.setAttribute("stroke-width", lw);
    } else if (it.t === "arc") {
      const a1 = it.a1 * Math.PI/180, a2 = it.a2 * Math.PI/180;
      const x1 = it.x + it.r*Math.cos(a1), y1 = it.y + it.r*Math.sin(a1);
      const x2 = it.x + it.r*Math.cos(a2), y2 = it.y + it.r*Math.sin(a2);
      const large = (it.a2 - it.a1 + 360) % 360 > 180 ? 1 : 0;
      e = document.createElementNS(NS, "path");
      e.setAttribute("d", `M ${x1} ${fy(y1)} A ${it.r} ${it.r} 0 ${large} 0 ${x2} ${fy(y2)}`);
      e.setAttribute("fill", "none"); e.setAttribute("stroke", strokeOf(it));
      e.setAttribute("stroke-width", lw);
    } else if (it.t === "ellipse") {
      e = document.createElementNS(NS, "ellipse");
      const rx = Math.hypot(it.mx, it.my), ry = rx * it.ratio;
      const rot = Math.atan2(it.my, it.mx) * 180/Math.PI;
      e.setAttribute("cx", it.x); e.setAttribute("cy", fy(it.y));
      e.setAttribute("rx", rx); e.setAttribute("ry", ry);
      e.setAttribute("transform", `rotate(${-rot} ${it.x} ${fy(it.y)})`);
      e.setAttribute("fill", "none"); e.setAttribute("stroke", strokeOf(it));
      e.setAttribute("stroke-width", lw);
    } else if (it.t === "text") {
      e = document.createElementNS(NS, "text");
      e.setAttribute("x", it.x);
      e.setAttribute("y", fy(it.y));
      e.setAttribute("font-size", it.h);
      e.setAttribute("fill", strokeOf(it));
      e.setAttribute("font-family", "'Hiragino Sans','Noto Sans JP',sans-serif");
      if (it.rot) e.setAttribute("transform", `rotate(${-it.rot} ${it.x} ${fy(it.y)})`);
      e.textContent = it.s;
    }
    if (e) svg.appendChild(e);
  }
  return svg;
}
