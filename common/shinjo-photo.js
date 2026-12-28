/* 新庄倉庫から Teams で届く「配送リスト」の写真（JPEG）から、行ごとのチェック印を読む
 *
 *   ShinjoPhoto.analyze(gray, w, h, red) … 画素の配列から行を読む（テスト用・中身）
 *   ShinjoPhoto.read(file)             … 写真ファイル（Blob）を読んで analyze まで（ブラウザ用）
 *
 *   返す：{rows:[{check:true/false, struck:true/false, ink:0〜1}], found:行数}
 *   ・表の左はしにある「マシンNo」の列で、1行ずつの帯を見つける（見出しの行は自動で外す）
 *   ・マシンNoのすぐ右の小さな枠に手書きの✓があるかを、黒い点の割合で見る
 *   ・赤い横線（「ダブリ」など）が引かれた行は struck にする
 *   ・マシンNoを文字として読んでいるわけではないので、行の並びは「移送リスト」と同じ順であることが前提
 */
(function(root){
  const clamp = (v,a,b) => Math.max(a, Math.min(b, v));

  function analyze(gray, w, h, red){
    // 黒い字の境目（暗い側の8%と中央値の間）
    const hist = new Uint32Array(256); for (let i = 0; i < gray.length; i += 7) hist[gray[i]]++;
    const tot = hist.reduce((a,b)=>a+b,0); let acc = 0, p8 = 0, med = 128, got8 = false;
    for (let v = 0; v < 256; v++){ acc += hist[v]; if (!got8 && acc >= tot*0.08){ p8 = v; got8 = true; } if (acc >= tot*0.5){ med = v; break; } }
    const TH = p8 + (med - p8)*0.45;
    const dark = (x,y) => gray[y*w+x] < TH;

    // 表の左右のはし：ページの上半分で、黒い点が多い列の最初と最後
    const y0 = Math.round(h*0.06), y1 = Math.round(h*0.46);
    // まず紙の左右（机の木目より明るいところ）を見つける
    const bright = new Float32Array(w);
    for (let x = 0; x < w; x++){ let sum = 0, n = 0; for (let y = y0; y < y1; y += 3){ sum += gray[y*w+x]; n++; } bright[x] = sum/n; }
    let bmin = 255, bmax = 0; for (let x = 0; x < w; x++){ if (bright[x] < bmin) bmin = bright[x]; if (bright[x] > bmax) bmax = bright[x]; }
    const pth = (bmin + bmax)/2;
    let px0 = 0, px1 = w-1;
    for (let x = 0; x < w-8; x++){ let ok = 0; for (let k = 0; k < 8; k++) if (bright[x+k] > pth) ok++; if (ok === 8){ px0 = x; break; } }
    for (let x = w-1; x >= 8; x--){ let ok = 0; for (let k = 0; k < 8; k++) if (bright[x-k] > pth) ok++; if (ok === 8){ px1 = x; break; } }
    // 紙の中で、黒い点が多い列の最初と最後が表の左右のはし
    const colP = new Uint32Array(w);
    for (let y = y0; y < y1; y++) for (let x = px0; x <= px1; x++) if (dark(x,y)) colP[x]++;
    let cmax = 0; for (let x = px0; x <= px1; x++) if (colP[x] > cmax) cmax = colP[x];
    let x0 = px0, x1 = px1;
    const need = Math.max(12, cmax*0.12);
    for (let x = px0; x <= px1; x++){ let ok = 0; for (let k = 0; k < 6 && x+k <= px1; k++) if (colP[x+k] > need) ok++; if (ok >= 5){ x0 = x; break; } }
    for (let x = px1; x >= px0; x--){ let ok = 0; for (let k = 0; k < 6 && x-k >= px0; k++) if (colP[x-k] > need) ok++; if (ok >= 5){ x1 = x; break; } }
    const W = x1 - x0; if (W < w*0.4) return {rows:[], found:0, error:"表が見つかりません"};

    // 1行ずつの帯：マシンNoの列（表の左から0〜6%）で黒い点がある横の帯
    const nx0 = x0, nx1 = x0 + Math.round(W*0.062);
    const prof = new Uint32Array(h);
    for (let y = 0; y < h; y++){ let c = 0; for (let x = nx0; x < nx1; x++) if (dark(x,y)) c++; prof[y] = c; }
    const minHit = Math.max(2, (nx1-nx0)*0.03);
    const bands = []; let s = -1;
    for (let y = 0; y < h; y++){
      const on = prof[y] > minHit;
      if (on && s < 0) s = y;
      if (!on && s >= 0){ if (y - s >= W*0.0028) bands.push([s,y]); s = -1; }
    }
    // 近すぎる帯はつなげる
    const merged = [];
    for (const b of bands){ const l = merged[merged.length-1]; if (l && b[0]-l[1] < W*0.0012) l[1] = b[1]; else merged.push([b[0],b[1]]); }
    // 行の高さがそろっているものだけ（下の余白に書いた手書きの字などを外す）
    const hs = merged.map(b=>b[1]-b[0]).sort((a,b)=>a-b), mh = hs[Math.floor(hs.length/2)] || 1;
    // 赤い線などで2行がくっついた帯は、行数で等分して割る。背が高すぎるもの（机など）と低すぎるものは外す
    const rows0 = [];
    const mp0 = (() => { const p = []; for (let i = 1; i < merged.length; i++){ const d = merged[i][0]-merged[i-1][0]; if (d > mh*0.8 && d < mh*2.2) p.push(d); } p.sort((a,b)=>a-b); return p[Math.floor(p.length/2)] || mh*1.5; })();
    for (const b of merged){
      const hh = b[1]-b[0];
      if (hh < mh*0.6 || hh > mh*4) continue;
      if (hh <= mh*1.7){ rows0.push(b); continue; }
      const n = Math.max(2, Math.round((hh + (mp0-mh))/mp0)), seg = hh/n;
      for (let k = 0; k < n; k++) rows0.push([Math.round(b[0]+k*seg), Math.round(b[0]+(k+1)*seg)]);
    }
    let rows = rows0;
    // 行の間隔が大きく開いたところから下は表ではない（余白・手書き）。そこで切る
    const pitch = []; for (let i = 1; i < rows.length; i++) pitch.push(rows[i][0]-rows[i-1][0]);
    const mp = pitch.slice().sort((a,b)=>a-b)[Math.floor(pitch.length/2)] || 1;
    let cut = rows.length;
    for (let i = 1; i < rows.length; i++) if (rows[i][0]-rows[i-1][0] > mp*2.5){ cut = i; break; }
    rows = rows.slice(0, cut);

    // ✓の枠：マシンNoの右どなり（表の幅の 5.5〜7.4%）
    const cx0 = x0 + Math.round(W*0.056), cx1 = x0 + Math.round(W*0.074);
    const out = rows.map(([a,b]) => {
      let ink = 0, tot2 = 0;
      for (let y = a; y < b; y++) for (let x = cx0; x < cx1; x++){ tot2++; if (dark(x,y)) ink++; }
      // 赤い横線：表の幅のうち、赤い点がある列の数
      let redCols = 0;
      if (red){ for (let x = x0; x < x1; x += 2){ let r = 0; for (let y = a-1; y <= b+1; y++) if (red(x,y)) { r++; break; } if (r) redCols++; } }
      const frac = ink / (tot2 || 1);
      return {check: frac > 0.08, struck: red ? redCols > (W/2)*0.4 : false, ink: Math.round(frac*100)/100};
    });
    // 見出しの行（マシンNo と書いてある行）は✓が無い。最初の行が極端に薄ければ外す
    let header = false;
    if (out.length && !out[0].check){ header = true; out.shift(); }
    return {rows: out, found: out.length, header, table:{x0,x1,W}, dbg:{merged, mh, mp, nx:[nx0,nx1]}};
  }

  // 写真を rot 度（0/90/180/270、時計回り）まわして、画素の配列にする
  function pixels(bmp, rot, maxW){
    const sw = (rot === 90 || rot === 270) ? bmp.height : bmp.width, sh = (rot === 90 || rot === 270) ? bmp.width : bmp.height;
    const k = Math.min(1, (maxW||2000)/sw), w = Math.round(sw*k), h = Math.round(sh*k);
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const cx = cv.getContext("2d", {willReadFrequently:true});
    cx.translate(w/2, h/2); cx.rotate(rot*Math.PI/180);
    const dw = Math.round(bmp.width*k), dh = Math.round(bmp.height*k);
    cx.drawImage(bmp, -dw/2, -dh/2, dw, dh);
    const d = cx.getImageData(0, 0, w, h).data;
    const gray = new Uint8ClampedArray(w*h);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) gray[j] = (d[i]*0.3 + d[i+1]*0.59 + d[i+2]*0.11) | 0;
    const red = (x,y) => { if (x<0||y<0||x>=w||y>=h) return false; const i = (y*w+x)*4; return d[i] > 80 && d[i]-d[i+1] > 22 && d[i]-d[i+2] > 22; };
    return {gray, w, h, red};
  }
  // 横向きで保存された写真もあるので、4つの向きを試して、行がいちばん多く見つかる向きで読む
  async function read(file, maxW){
    const bmp = await createImageBitmap(file);
    let best = null;
    for (const rot of [0, 90, 270, 180]){
      const px = pixels(bmp, rot, maxW);
      const r = analyze(px.gray, px.w, px.h, px.red);
      r.rot = rot; delete r.dbg;
      if (!best || r.found > best.found) best = r;
      if (r.found >= 8 && rot === 0) break;      // 正しい向きなら、そこで止める
    }
    return best;
  }
  root.ShinjoPhoto = {analyze, read};
})(typeof window !== "undefined" ? window : globalThis);
