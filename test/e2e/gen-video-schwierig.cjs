// Erzeugt ein Y4M-Testvideo: Scheibe, 3 Darts (T20, D16, Bull-nah S25), Hand, leere Scheibe
const { chromium } = require('playwright');
const fs = require('fs');
const W = 640, H = 480, FPS = 15;
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.setContent('<canvas id=c width=640 height=480></canvas>');
  const frames = await p.evaluate(({ W, H, FPS }) => {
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
    const grab = () => { const d = ctx.getImageData(0,0,W,H).data; const o = new Uint8Array(W*H*3/2); const U0=W*H, V0=W*H*5/4;
      for (let y=0;y<H;y++) for (let x=0;x<W;x++){ const i=(y*W+x)*4; const r=d[i],g=d[i+1],bb=d[i+2];
        o[y*W+x]=0.299*r+0.587*g+0.114*bb;
        if(!(x%2)&&!(y%2)){const j=(y/2)*(W/2)+x/2; o[U0+j]=128-0.1687*r-0.3313*g+0.5*bb; o[V0+j]=128+0.5*r-0.4187*g-0.0813*bb;}}
      let s=''; for (let i=0;i<o.length;i+=8192) s+=String.fromCharCode.apply(null,o.subarray(i,i+8192)); out.push(btoa(s)); };
    let saat = 1; const zufall = () => (saat = (saat * 16807) % 2147483647) / 2147483647; // immer dasselbe Rauschen → wiederholbar
    const noise = () => { const id = ctx.getImageData(0,0,W,H); for (let i=0;i<id.data.length;i+=4){const n=(zufall()-0.5)*6; id.data[i]+=n; id.data[i+1]+=n; id.data[i+2]+=n;} ctx.putImageData(id,0,0); };
    // Szenario B: Dart am Draht, Abpraller, Darts ziehen, Kamera verschoben
    const dB = [[0,-107.4,50,-70],[60,-60,60,40]];
    const scene = (list, hand, shift=0) => { ctx.save(); ctx.translate(shift,0); board(); for (const d of list) dart(...d); ctx.restore(); if (hand) { ctx.fillStyle='#d9a07a'; ctx.fillRect(150,60,300,260);} noise(); };
    const hold = (list, n, hand=false, shift=0) => { for (let i=0;i<n;i++){ scene(list, hand, shift); grab(); } };
    hold([], 45);
    hold([], 2, true); hold([dB[0]], 40);          // Dart 1 direkt am Triple-Draht
    hold([dB[0]], 2, true); hold([dB[0], dB[1]], 40); // Dart 2
    hold([dB[0]], 40);                             // Dart 2 fällt heraus (Abpraller)
    hold([dB[0]], 8, true); hold([], 40);          // Darts ziehen
    hold([], 4, true); hold([], 70, false, 9);     // Kamera um 9 px verschoben
    return out;
  }, { W, H, FPS });
  const fd = fs.openSync(process.argv[2], 'w');
  fs.writeSync(fd, `YUV4MPEG2 W${W} H${H} F${FPS}:1 Ip A1:1 C420jpeg\n`);
  for (const f of frames) { fs.writeSync(fd, 'FRAME\n'); fs.writeSync(fd, Buffer.from(f, 'base64')); }
  fs.closeSync(fd); console.log('frames', frames.length);
  await b.close();
})();
