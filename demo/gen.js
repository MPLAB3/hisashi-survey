/* AD2 図面生成エンジン (ブラウザ用)
   シーン(プリミティブ配列)を構築し、SVGとDXFの両方に出力する */
"use strict";

const PITCH = 199.7;

/* ---------- ルール(公式カタログ検証済み) ---------- */
function railLength(L){ return Math.round(L * 0.9985 * 10) / 10; }
function boltSpans(L){ return Math.floor((L - 900) / 200) + 3; }
function boltLayout(L){
  const rail = railLength(L), n = boltSpans(L);
  const mid = Math.round(PITCH * n * 10) / 10;
  const margin = Math.round((rail - mid) / 2 * 10) / 10;
  const bolts = [];
  for (let i = 0; i <= n; i++) bolts.push(Math.round((margin + PITCH * i) * 10) / 10);
  return {rail, n, mid, margin, bolts};
}
function hisashiLength(L){ return Math.round((railLength(L) + 10) * 10) / 10; }
function panelComposition(L){
  const n200 = Math.floor((L - 100) / 200);
  let endType, endL, endR;
  if (L % 200 === 100){ endType = 50; endL = 60.0; endR = 40.0; }
  else { endType = 100; endL = 110.0; endR = 90.0; }
  const segments = [[endL, endType + "パネル"]];
  for (let i = 0; i < n200; i++) segments.push([199.5, "200パネル"]);
  segments.push([endR, endType + "パネル"]);
  return {n200, endType, segments};
}
function fmt(v){
  if (Math.abs(v - Math.round(v)) < 0.001) return String(Math.round(v));
  return v.toFixed(1).replace(/\.0$/, "").replace(/(\.\d)0$/, "$1");
}

/* ---------- シーン ---------- */
class Scene {
  constructor(){ this.items = []; }
  line(x1,y1,x2,y2,layer="OBJ"){ this.items.push({t:"line",x1,y1,x2,y2,layer}); }
  rect(x,y,w,h,layer="OBJ"){ this.items.push({t:"rect",x,y,w,h,layer}); }
  circle(x,y,r,layer="OBJ"){ this.items.push({t:"circle",x,y,r,layer}); }
  text(x,y,s,h=2.5,align="MC",layer="TEXT",rot=0){ this.items.push({t:"text",x,y,s,h,align,layer,rot}); }
  solid(pts,layer="DIM"){ this.items.push({t:"solid",pts,layer}); }
  arrow(x,y,size=2.2,angle=0){
    const p1=[x,y], pts=[[x,y]];
    for (const [a,r] of [[Math.PI*0.82,size],[-Math.PI*0.82,size]]){
      const aa=angle+a;
      pts.push([x+r*Math.cos(aa), y+r*Math.sin(aa)]);
    }
    this.solid(pts,"DIM");
  }
  dimH(x1,x2,y,label){
    this.line(x1,y,x2,y,"DIM");
    this.line(x1,y-2,x1,y+1,"DIM");
    this.line(x2,y-2,x2,y+1,"DIM");
    this.arrow(x1,y,2.2,0);
    this.arrow(x2,y,2.2,Math.PI);
    this.text((x1+x2)/2, y+1.8, label, 2.3, "MC", "DIM");
  }
  dimV(y1,y2,x,label,rot=90){
    this.line(x,y1,x,y2,"DIM");
    this.line(x-2,y1,x+1,y1,"DIM");
    this.line(x-2,y2,x+1,y2,"DIM");
    this.arrow(x,y1,2.2,Math.PI/2);
    this.arrow(x,y2,2.2,-Math.PI/2);
    this.text(x-1.8,(y1+y2)/2,label,2.3,"MC","DIM",rot);
  }
  hatch(x,y,w,h,spacing=2.6){
    this.items.push({t:"hatch",x,y,w,h,spacing,layer:"HATCH"});
  }
}

/* ハッチ線分の計算(SVG/DXF共通で使用) */
function hatchSegments(x,y,w,h,spacing){
  const segs=[];
  // 線は x方向に spacing 間隔、角度45度(上り)。矩形内にクリップ
  for(let c=-h; c<w; c+=spacing){
    // 直線: X = c + (Y - y0')... 単純化のため param t in [0,1]: 左下原点で傾き1
    // 始点候補: 下端 y (x in [c, c+h]) または左端 x (y in ...)
    // 線: (X - c) = (Y - y) → X = c + (Y - y)
    // Y=y(下端): X=c → x範囲内なら下端始点
    // X=x+w(右端): Y = y + (x+w-c) → y範囲内なら右端終点 等
    const pts=[];
    const atYbot = c + x*0; // X at Y=y: X = c (相対)
    // 矩形内相対座標で考える: X' in [0,w], Y' in [0,h], 線 X' = c + Y'
    const inter=[];
    // Y'=0 → X'=c
    if (c>=0 && c<=w) inter.push([c,0]);
    // Y'=h → X'=c+h
    if (c+h>=0 && c+h<=w) inter.push([c+h,h]);
    // X'=0 → Y'=-c
    if (-c>=0 && -c<=h) inter.push([0,-c]);
    // X'=w → Y'=w-c
    if (w-c>=0 && w-c<=h) inter.push([w,w-c]);
    if (inter.length>=2){
      segs.push([x+inter[0][0], y+inter[0][1], x+inter[1][0], y+inter[1][1]]);
    }
  }
  return segs;
}

/* ---------- 図面生成 ---------- */
function generateScene(L, D, tip){
  const sh = new Scene();
  const lay = boltLayout(L);
  const rail = lay.rail, n = lay.n, margin = lay.margin;
  const hl = hisashiLength(L);
  const s20 = 1/20;

  // 図枠
  sh.rect(0,0,420,297,"FRAME");
  sh.rect(5,5,410,287,"FRAME");
  sh.line(5,22,415,22,"FRAME");
  sh.text(210,12,`アルフィンひさし　AD2（基準 先端部化粧材 ${tip}型）　L=${L.toLocaleString()}　出幅D=${D}`,6.0,"MC","TEXT");

  // L=ラベル
  sh.rect(375,280,35,9,"FRAME");
  sh.text(392.5,284.5,`L=${L.toLocaleString()}`,4.0);

  // ===== 吊元正面図 =====
  const fwY = 238;
  const rw = rail * s20;
  const fx0 = 60.0;
  const fwCx = fx0 + rw/2;
  const railH = 62 * s20;
  sh.rect(fx0, fwY-railH/2, rw, railH, "OBJ");
  for (const b of lay.bolts){
    const bx = fx0 + b*s20;
    sh.line(bx, fwY-railH/2, bx, fwY+railH/2, "OBJ");
  }
  for (const ex of [fx0, fx0+rw]){
    sh.line(ex, fwY-railH/2-1, ex, fwY+railH/2+1, "OBJ");
  }
  sh.dimH(fx0, fx0+rw, fwY+16, fmt(rail));
  const xM1 = fx0 + margin*s20, xM2 = fx0 + (margin+lay.mid)*s20;
  sh.dimH(fx0, xM1, fwY+9, fmt(margin));
  sh.dimH(xM1, xM2, fwY+9, fmt(lay.mid));
  sh.dimH(xM2, fx0+rw, fwY+9, fmt(margin));
  sh.text(fwCx, fwY+6.5, `（@${PITCH}×${n}）`, 2.3, "MC", "DIM");
  sh.text(10, fwY+16, "吊元レール寸法", 2.5, "ML");
  sh.line(38, fwY+16, fx0-2, fwY+16, "DIM");
  sh.text(10, fwY+9, "ボルトピッチ", 2.5, "ML");
  sh.line(34, fwY+9, fx0-2, fwY+9, "DIM");
  sh.text(32, 233, "吊元正面図", 3.0);
  sh.text(32, 228.5, "(ボルトピッチ図)", 2.5);
  sh.text(32, 224.5, "S=1:20", 2.5);
  // 中心線
  sh.line(fwCx, fwY-4, fwCx, 168, "CENTER");
  sh.circle(fwCx, 208, 2.5, "CENTER");
  sh.text(fwCx, 208, "C", 2.5);
  // 外観左右
  sh.rect(fx0-2, fwY-12, 12, 5, "FRAME");
  sh.text(fx0+4, fwY-9.5, "外観 左", 2.5);
  sh.rect(fx0+rw-10, fwY-12, 12, 5, "FRAME");
  sh.text(fx0+rw-4, fwY-9.5, "外観 右", 2.5);

  // ===== 平面図 =====
  const pw = rw, px0 = fx0, pyTop = 168;
  const pd = Math.min(D,1000) * s20;
  const pyBot = pyTop - pd;
  sh.rect(px0-8, pyTop, pw+16, 8, "HATCH");
  sh.hatch(px0-8, pyTop, pw+16, 8);
  sh.rect(px0, pyBot, pw, pd, "OBJ");
  const cap = 5*s20;
  const comp = panelComposition(L);
  const innerX0 = px0 + cap, innerW = pw - 2*cap;
  const totalMm = comp.segments.reduce((a,s)=>a+s[0],0);
  const scale = innerW / totalMm;
  let xcur = innerX0, num = comp.n200;
  const bounds=[];
  for (const [w,kind] of comp.segments){
    const segW = w*scale;
    if (kind === "200パネル"){
      sh.text(xcur+segW/2, pyBot+6, String(num), 3.5);
      num--;
    }
    xcur += segW;
    bounds.push(xcur);
  }
  for (const bx of bounds.slice(0,-1)) sh.line(bx, pyBot, bx, pyTop, "OBJ");
  sh.line(innerX0, pyBot, innerX0, pyTop, "OBJ");
  sh.line(px0+pw-cap, pyBot, px0+pw-cap, pyTop, "OBJ");
  // 寸法
  sh.dimH(px0-cap, px0+pw+cap, pyTop+12, `庇L: ${fmt(hl)}（端部フタ含む）`);
  sh.dimH(px0, px0+pw, pyTop+6, fmt(rail));
  sh.dimV(pyBot, pyTop, px0-6, `〜D:${D.toLocaleString()}`);
  sh.dimH(px0, px0+pw, pyBot-5, fmt(rail));
  sh.text(px0-10, pyBot-5, "先端部材", 2.5, "MR");
  sh.text(px0+pw+12, pyTop-8, "端部フタ(左右共)", 2.0, "ML");
  // 水勾配矢印
  for (const fx of [px0+pw*0.3, px0+pw*0.7]){
    const ay = pyTop - pd*0.35;
    sh.line(fx, ay, fx, ay-8, "OBJ");
    sh.arrow(fx, ay-8, 2.0, -Math.PI/2);
  }
  sh.text(32, 150, "平面図", 3.0);
  sh.text(32, 146, "S=1:20", 2.5);

  // ===== 断面図 =====
  const s10=1/10, sx0=30, sy0=95;
  const dd = Math.min(D,1000)*s10;
  const wallX = sx0+dd+15;
  sh.rect(wallX, sy0-45, 8, 55, "OBJ");
  sh.hatch(wallX, sy0-45, 8, 55);
  const slope = 2*Math.PI/180;
  const xEnd = wallX, xStart = sx0;
  const yStart = sy0 - Math.tan(slope)*(dd+15);
  sh.line(xStart, yStart, xEnd, sy0, "OBJ");
  sh.line(xStart, yStart-2.5, xEnd, sy0-2.5, "OBJ");
  sh.rect(wallX-4, sy0-8, 4, 8, "OBJ");
  sh.text(wallX+12, sy0-4, "M10", 2.5, "ML");
  sh.dimH(xStart, xEnd, sy0-42, `〜D:${D.toLocaleString()}`);
  sh.dimV(sy0-7.6, sy0, wallX+14, "76");
  sh.text((xStart+xEnd)/2, sy0+4, "2度勾配以上", 2.3);
  sh.text(xStart, sy0-47, "先端下端", 2.3);
  sh.text(wallX-10, sy0-47, "吊元下端", 2.3);
  sh.text(32, 100, "断面図", 3.0);
  sh.text(32, 96, "S=1:10", 2.5);

  // ===== 注意書き =====
  const nx0=262, ny1=255, nw=148;
  const notes=[
    "●製品及び施工に関するご注意●",
    "・仕上げ材および躯体の強度は、取付け前に",
    "　外壁メーカー様にご確認ください。",
    "・下地の強度不足等による躯体破損、事故等の",
    "　損害についての責任は負いかねます。",
    "・壁面の下地確認と補強対策は必ず行ってください。",
    "・外壁材裏に空気層がある場合は、締付けにより",
    "　外壁材が破損しないよう補強対策を行ってください。",
    "・ボルト・ナットが緩む恐れがありますので、",
    "　緩まないよう緩み止め対策を行ってください。",
  ];
  sh.rect(nx0, ny1-4-notes.length*4.2, nw, 4+notes.length*4.2+4, "FRAME");
  notes.forEach((note,i)=> sh.text(nx0+4, ny1-4-i*4.2, note, 2.6, "ML"));

  // ===== 本体パネルピッチ =====
  const ppy=178;
  sh.text(nx0+nw/2, ppy+14, "本体パネルピッチ", 3.0);
  const ppw=120, px = nx0+nw/2-ppw/2;
  sh.rect(px, ppy, ppw, 3, "OBJ");
  const pm1 = px+15, pm2 = px+ppw-15;
  sh.dimH(px, pm1, ppy+9, fmt(margin));
  sh.dimH(pm1, pm2, ppy+9, `@${PITCH}×n`);
  sh.dimH(pm2, px+ppw, ppy+9, fmt(margin));
  const ptype = Math.abs(margin-149.8)<1 ? "50" : "100";
  sh.text(px-2, ppy-4, `<${ptype}パネル>`, 2.0, "MR");
  sh.text(px-2, ppy-7, "左端部", 2.0, "MR");
  sh.text((pm1+pm2)/2, ppy-4, "<200パネル>", 2.0);
  sh.text((pm1+pm2)/2, ppy-7, "中央部", 2.0);
  sh.text(px+ppw+2, ppy-4, `<${ptype}パネル>`, 2.0, "ML");
  sh.text(px+ppw+2, ppy-7, "右端部", 2.0, "ML");

  // ===== 先端材詳細(吊元指定無し) =====
  const dx0=300;
  sh.rect(nx0, 30, nw, 125, "FRAME");
  sh.text(nx0+nw/2, 148, `Ｓ材（先端化粧材）`, 3.2);
  sh.text(nx0+nw-4, 143, "S=1:5", 2.5, "MR");
  const cx0=dx0+20, cy0=95;
  sh.rect(cx0-40, cy0+18, 55, 4, "OBJ");
  sh.text(cx0-40, cy0+26, "本体パネル", 2.5, "ML");
  sh.line(cx0+15, cy0+22, cx0+15, cy0-8, "OBJ");
  sh.line(cx0+15, cy0+22, cx0+26, cy0+22, "OBJ");
  sh.line(cx0+26, cy0+22, cx0+26, cy0+14, "OBJ");
  sh.line(cx0+15, cy0-8, cx0+19, cy0-8, "OBJ");
  sh.line(cx0+15, cy0+18, cx0+15, cy0+22, "OBJ");
  sh.text(cx0+34, cy0+18, "Ｓ材", 2.5, "ML");
  sh.text(cx0+34, cy0+14.5, "（先端化粧材）", 2.3, "ML");
  sh.dimV(cy0-8, cy0+22, cx0+8, "76");
  const items=[
    "＜部材構成＞",
    "・吊元レール（レール寸法は正面図参照）",
    "・吊元カバー（上）（下）",
    "・本体パネル（右端が1番・右から施工）",
    "・端部フタ（左右各5mm）",
    `・Ｓ材（先端化粧材）`,
    "▽:コーキング（別途）必ず施工してください",
  ];
  items.forEach((it,i)=> sh.text(nx0+6, 86-i*4.4, it, 2.6, "ML"));

  // 注文スタンプ
  sh.circle(392,262,9,"FRAME");
  sh.circle(392,262,7.5,"FRAME");
  ["ご注文の際は","このピッチ図を","注文書に添付","してください"].forEach((t,i)=>
    sh.text(392, 267.5-i*3.6, t, 1.9));
  sh.text(nx0+nw/2, 158, "▽:コーキング（別途）必ず施工してください", 2.2);

  return {scene: sh, lay, hl, comp};
}

/* ---------- SVG出力 ---------- */
function sceneToSVG(scene){
  const NS = "http://www.w3.org/2000/svg";
  const H = 297;
  const fy = y => H - y;  // CAD y-up → SVG y-down
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 420 297");
  svg.setAttribute("width", "100%");
  svg.style.background = "#fff";
  const col = {FRAME:"#444", OBJ:"#111", DIM:"#444", TEXT:"#111", HATCH:"#888", CENTER:"#c0304e"};
  for (const it of scene.items){
    let e = null;
    if (it.t === "line"){
      e = document.createElementNS(NS,"line");
      e.setAttribute("x1",it.x1); e.setAttribute("y1",fy(it.y1));
      e.setAttribute("x2",it.x2); e.setAttribute("y2",fy(it.y2));
      e.setAttribute("stroke", col[it.layer]||"#111");
      e.setAttribute("stroke-width", it.layer==="FRAME"?0.5:0.35);
    } else if (it.t === "rect"){
      e = document.createElementNS(NS,"rect");
      e.setAttribute("x",it.x); e.setAttribute("y",fy(it.y+it.h));
      e.setAttribute("width",it.w); e.setAttribute("height",it.h);
      e.setAttribute("fill","none");
      e.setAttribute("stroke", col[it.layer]||"#111");
      e.setAttribute("stroke-width", it.layer==="FRAME"?0.5:0.35);
    } else if (it.t === "circle"){
      e = document.createElementNS(NS,"circle");
      e.setAttribute("cx",it.x); e.setAttribute("cy",fy(it.y)); e.setAttribute("r",it.r);
      e.setAttribute("fill","none");
      e.setAttribute("stroke", col[it.layer]||"#111");
      e.setAttribute("stroke-width", 0.35);
    } else if (it.t === "solid"){
      e = document.createElementNS(NS,"polygon");
      e.setAttribute("points", it.pts.map(p=>p[0]+","+fy(p[1])).join(" "));
      e.setAttribute("fill", col.DIM);
    } else if (it.t === "hatch"){
      for (const [x1,y1,x2,y2] of hatchSegments(it.x,it.y,it.w,it.h,it.spacing)){
        const le = document.createElementNS(NS,"line");
        le.setAttribute("x1",x1); le.setAttribute("y1",fy(y1));
        le.setAttribute("x2",x2); le.setAttribute("y2",fy(y2));
        le.setAttribute("stroke", col.HATCH);
        le.setAttribute("stroke-width", 0.25);
        svg.appendChild(le);
      }
      continue;
    } else if (it.t === "text"){
      e = document.createElementNS(NS,"text");
      const lines = String(it.s).split("\n");
      let anchor = "middle";
      if (it.align==="ML") anchor="start";
      if (it.align==="MR") anchor="end";
      e.setAttribute("text-anchor", anchor);
      e.setAttribute("font-size", it.h);
      e.setAttribute("fill", col[it.layer]||"#111");
      e.setAttribute("font-family", "'Hiragino Sans','Noto Sans JP',sans-serif");
      const rot = it.rot ? -it.rot : 0;
      lines.forEach((ln,li)=>{
        const ts = document.createElementNS(NS,"tspan");
        ts.setAttribute("x", it.x);
        ts.setAttribute("dy", li===0 ? 0 : it.h*1.25);
        ts.textContent = ln;
        e.appendChild(ts);
      });
      e.setAttribute("x", it.x);
      e.setAttribute("y", fy(it.y) + it.h*0.35);
      if (rot) e.setAttribute("transform", `rotate(${rot} ${it.x} ${fy(it.y)})`);
    }
    if (e) svg.appendChild(e);
  }
  return svg;
}

/* ---------- DXF出力 ---------- */
function sceneToDXF(scene){
  let ents = "";
  const L = {
    line: (x1,y1,x2,y2,lay) =>
      `0\nLINE\n100\nAcDbEntity\n8\n${lay}\n100\nAcDbLine\n10\n${r4(x1)}\n20\n${r4(y1)}\n30\n0\n11\n${r4(x2)}\n21\n${r4(y2)}\n31\n0\n`,
    circle: (x,y,r,lay) =>
      `0\nCIRCLE\n100\nAcDbEntity\n8\n${lay}\n100\nAcDbCircle\n10\n${r4(x)}\n20\n${r4(y)}\n30\n0\n40\n${r4(r)}\n`,
  };
  for (const it of scene.items){
    if (it.t === "line"){
      ents += L.line(it.x1,it.y1,it.x2,it.y2,it.layer);
    } else if (it.t === "rect"){
      const pts = [[it.x,it.y],[it.x+it.w,it.y],[it.x+it.w,it.y+it.h],[it.x,it.y+it.h]];
      ents += `0\nLWPOLYLINE\n100\nAcDbEntity\n8\n${it.layer}\n100\nAcDbPolyline\n90\n4\n70\n1\n` +
        pts.map(p=>`10\n${r4(p[0])}\n20\n${r4(p[1])}\n`).join("");
    } else if (it.t === "circle"){
      ents += L.circle(it.x,it.y,it.r,it.layer);
    } else if (it.t === "solid"){
      const p = it.pts;
      ents += `0\nSOLID\n100\nAcDbEntity\n8\n${it.layer}\n100\nAcDbTrace\n` +
        `10\n${r4(p[0][0])}\n20\n${r4(p[0][1])}\n30\n0\n` +
        `11\n${r4(p[1][0])}\n21\n${r4(p[1][1])}\n31\n0\n` +
        `12\n${r4(p[2][0])}\n22\n${r4(p[2][1])}\n32\n0\n` +
        `13\n${r4(p[2][0])}\n23\n${r4(p[2][1])}\n33\n0\n`;
    } else if (it.t === "hatch"){
      for (const [x1,y1,x2,y2] of hatchSegments(it.x,it.y,it.w,it.h,it.spacing)){
        ents += L.line(x1,y1,x2,y2,"HATCH");
      }
    } else if (it.t === "text"){
      const lines = String(it.s).split("\n");
      lines.forEach((ln,li)=>{
        const yy = it.y - li*it.h*1.4;
        let hcode = 1;
        if (it.align==="ML") hcode = 0;
        if (it.align==="MR") hcode = 2;
        ents += `0\nTEXT\n100\nAcDbEntity\n8\n${it.layer}\n100\nAcDbText\n` +
          `10\n${r4(it.x)}\n20\n${r4(yy)}\n30\n0\n40\n${r4(it.h)}\n1\n${ln}\n7\nGOTHIC\n50\n${it.rot||0}\n` +
          `100\nAcDbText\n72\n${hcode}\n73\n2\n11\n${r4(it.x)}\n21\n${r4(yy)}\n31\n0\n`;
      });
    }
  }
  const layers = ["FRAME","OBJ","DIM","TEXT","HATCH","CENTER"];
  const tables = "0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLTYPE\n70\n1\n" +
    "0\nLTYPE\n2\nCONTINUOUS\n70\n0\n3\nSolid line\n72\n65\n73\n0\n40\n0\n0\nENDTAB\n" +
    "0\nTABLE\n2\nLAYER\n70\n" + layers.length + "\n" +
    layers.map(l=>`0\nLAYER\n2\n${l}\n70\n0\n62\n7\n6\nCONTINUOUS\n`).join("") +
    "0\nENDTAB\n" +
    "0\nTABLE\n2\nSTYLE\n70\n1\n" +
    "0\nSTYLE\n2\nGOTHIC\n70\n0\n40\n0\n41\n1\n50\n0\n71\n0\n42\n2.5\n3\nmsgothic.ttc\n4\n\n" +
    "0\nENDTAB\n0\nENDSEC\n";
  const header = "0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1021\n9\n$DWGCODEPAGE\n3\nUTF-8\n0\nENDSEC\n";
  return header + tables + "0\nSECTION\n2\nENTITIES\n" + ents + "0\nENDSEC\n0\nEOF\n";
}
function r4(v){ return Math.round(v*10000)/10000; }
