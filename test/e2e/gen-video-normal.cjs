// Erzeugt ein Y4M-Testvideo: Scheibe, 3 Darts (T20, D12, 25), Hand, leere Scheibe
// Aufruf: node gen-video-normal.cjs ziel.y4m [einzeln|fisch]
//   einzeln – Darts einzeln ziehen (kleine Hand)
//   fisch   – Bild wie von einer günstigen Actioncam: 150°-Fischauge über die Bilddiagonale (äquidistant)
const { chromium } = require('playwright');
const fs = require('fs');
const W = 640, H = 480, FPS = 15;
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.setContent('<canvas id=c width=640 height=480></canvas>');
  const single = process.argv[3] === 'einzeln'; // Darts einzeln ziehen (kleine Hand, keine große Verdeckung)
  const fish = process.argv[3] === 'fisch';
  const frames = await p.evaluate(({ W, H, FPS, single, fish }) => {
    const c = document.getElementById('c'); const ctx = c.getContext('2d');
    const S = 1.2, SY = 0.8, CX = 320, CY = 240;
    const SEG = [20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
    const toImg = (x, y) => [CX + x * S, CY + y * S * SY];
    function board() {
      ctx.fillStyle = '#556'; ctx.fillRect(0, 0, W, H);
      ctx.save(); ctx.translate(CX, CY); ctx.scale(S, S * SY);
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(0,0,200,0,7); ctx.fill();
      const ring = (r0, r1, a0, a1, col) => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(0,0,r1,a0,a1); ctx.arc(0,0,r0,a1,a0,true); ctx.fill(); };
      for (let i = 0; i < 20; i++) {
        const a0 = ((i*18-9-90)*Math.PI)/180, a1 = a0 + Math.PI/10, d = i%2===0;
        ring(15.9,99,a0,a1,d?'#1b1b1b':'#e9dfc4'); ring(99,107,a0,a1,d?'#d0312d':'#1e8f4e');
        ring(107,162,a0,a1,d?'#1b1b1b':'#e9dfc4'); ring(162,170,a0,a1,d?'#d0312d':'#1e8f4e');
      }
      ctx.fillStyle='#1e8f4e'; ctx.beginPath(); ctx.arc(0,0,15.9,0,7); ctx.fill();
      ctx.fillStyle='#d0312d'; ctx.beginPath(); ctx.arc(0,0,6.35,0,7); ctx.fill();
      ctx.restore();
    }
    function dart(mx, my, dx, dy) {
      const [tx, ty] = toImg(mx, my); const ex = tx + dx, ey = ty + dy;
      ctx.strokeStyle = '#c0c0c0'; ctx.lineCap = 'round';
      ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx + dx*0.3, ty + dy*0.3); ctx.stroke();
      ctx.lineWidth = 5; ctx.strokeStyle = '#ddd'; ctx.beginPath(); ctx.moveTo(tx + dx*0.3, ty + dy*0.3); ctx.lineTo(tx + dx*0.75, ty + dy*0.75); ctx.stroke();
      ctx.lineWidth = 18; ctx.strokeStyle = '#30c0ff'; ctx.beginPath(); ctx.moveTo(tx + dx*0.75, ty + dy*0.75); ctx.lineTo(ex, ey); ctx.stroke();
    }
    const darts = [[0,-103,50,-70],[-87,-140,-60,-50],[3,9,55,-60]]; // T20, D16-Bereich, 25
    const out = [];
    // Fischauge: für jeden Bildpunkt der Kamera die Stelle im geraden Bild (Tabelle einmal berechnen)
    let fishMap = null;
    if (fish) {
      const A = W / H, S = 0.5 * Math.hypot(A, 1), TM = 75 * Math.PI / 180;
      fishMap = new Float32Array(W * H * 2);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const X = ((x + 0.5) / W - 0.5) * A, Y = (y + 0.5) / H - 0.5, rd = Math.hypot(X, Y) / S;
        const k = rd < 1e-9 ? 1 : Math.tan(rd * TM) / TM / rd;
        fishMap[(y * W + x) * 2] = ((X * k) / A + 0.5) * W - 0.5; fishMap[(y * W + x) * 2 + 1] = (Y * k + 0.5) * H - 0.5;
      }
    }
    const warp = (src) => {
      const o = new Uint8ClampedArray(W * H * 4);
      for (let i = 0; i < W * H; i++) {
        const sx = fishMap[i * 2], sy = fishMap[i * 2 + 1];
        const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
        if (x0 < 0 || y0 < 0 || x0 >= W - 1 || y0 >= H - 1) { o[i * 4 + 3] = 255; continue; }
        for (let c = 0; c < 3; c++) {
          const a = src[(y0 * W + x0) * 4 + c], b = src[(y0 * W + x0 + 1) * 4 + c], cc = src[((y0 + 1) * W + x0) * 4 + c], d = src[((y0 + 1) * W + x0 + 1) * 4 + c];
          o[i * 4 + c] = a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + cc * (1 - fx) * fy + d * fx * fy;
        }
        o[i * 4 + 3] = 255;
      }
      return o;
    };
    const grab = () => { let d = ctx.getImageData(0,0,W,H).data; if (fish) d = warp(d); const o = new Uint8Array(W*H*3/2); const U0=W*H, V0=W*H*5/4;
      for (let y=0;y<H;y++) for (let x=0;x<W;x++){ const i=(y*W+x)*4; const r=d[i],g=d[i+1],bb=d[i+2];
        o[y*W+x]=0.299*r+0.587*g+0.114*bb;
        if(!(x%2)&&!(y%2)){const j=(y/2)*(W/2)+x/2; o[U0+j]=128-0.1687*r-0.3313*g+0.5*bb; o[V0+j]=128+0.5*r-0.4187*g-0.0813*bb;}}
      let s=''; for (let i=0;i<o.length;i+=8192) s+=String.fromCharCode.apply(null,o.subarray(i,i+8192)); out.push(btoa(s)); };
    let saat = 1; const zufall = () => (saat = (saat * 16807) % 2147483647) / 2147483647; // immer dasselbe Rauschen → wiederholbar
    const noise = () => { const id = ctx.getImageData(0,0,W,H); for (let i=0;i<id.data.length;i+=4){const n=(zufall()-0.5)*6; id.data[i]+=n; id.data[i+1]+=n; id.data[i+2]+=n;} ctx.putImageData(id,0,0); };
    const scene = (k, hand) => { board(); for (let i=0;i<k;i++) dart(...darts[i]); if (hand) { ctx.fillStyle='#d9a07a'; ctx.fillRect(150,60,300,260);} noise(); };
    const hold = (k, n, hand=false) => { for (let i=0;i<n;i++){ scene(k, hand); grab(); } };
    hold(0, 45);
    for (let k = 1; k <= 3; k++) { hold(k-1, 2, true); hold(k, 40); }
    if (!single) { hold(3, 8, true); hold(0, 60); return out; }
    // Ziehen Dart für Dart: kleine Hand am jeweiligen Dart, dazwischen ruhige Bilder
    const sceneSet = (list, handAt) => { board(); for (const i of list) dart(...darts[i]); if (handAt) { ctx.fillStyle = '#d9a07a'; ctx.fillRect(handAt[0] - 25, handAt[1] - 25, 50, 50); } noise(); };
    const toPx = (i) => { const [tx, ty] = toImg(darts[i][0], darts[i][1]); return [tx + darts[i][2] * 0.6, ty + darts[i][3] * 0.6]; };
    let left = [0, 1, 2];
    for (const i of [2, 0, 1]) {
      for (let n = 0; n < 4; n++) { sceneSet(left, toPx(i)); grab(); }
      left = left.filter((x) => x !== i);
      for (let n = 0; n < 25; n++) { sceneSet(left); grab(); }
    }
    for (let n = 0; n < 40; n++) { sceneSet([]); grab(); }
    return out;
  }, { W, H, FPS, single, fish });
  const fd = fs.openSync(process.argv[2], 'w');
  fs.writeSync(fd, `YUV4MPEG2 W${W} H${H} F${FPS}:1 Ip A1:1 C420jpeg\n`);
  for (const f of frames) { fs.writeSync(fd, 'FRAME\n'); fs.writeSync(fd, Buffer.from(f, 'base64')); }
  fs.closeSync(fd); console.log('frames', frames.length);
  await b.close();
})();
