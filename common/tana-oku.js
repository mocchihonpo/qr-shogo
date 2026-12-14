/* 棚に置く（入荷品カメラ・移送品あんない 共通）
 *
 *   担当者の棚（または 仮置き場KARI1〜3・お引き取りHIKITORI・パレットPALLET）のQR・バーコードを読む → 段を選ぶ → 「この棚に置く」
 *   → 担当棚カメラと同じ「棚在庫」シートに記録する（中継：棚在庫_記録）。
 *   URL・合言葉は、担当棚カメラの設定（tana.set）をそのまま使う。
 *
 *   TanaOku.open({
 *     title: "入荷品",                 // 見出し
 *     how:   "入荷品カメラ",           // 棚在庫の「読み方」欄に入る
 *     mnos:  [{mno, tan, note}],       // マシンNo（なくてもよい）。tan は台帳の担当者（違っても止めない）
 *     photos:[Blob],                   // 写真（1枚目を棚在庫_写真に残す）
 *     memo:  "ひとこと",               // マシンNoが無いとき、伝票写真の行に入る
 *     ocr:   true,                     // マシンNoが無いとき、写真をAIで読んでみる
 *     onDone: r => {}                  // r = {tan, dan, added, moved, photo}
 *   });
 */
(function(){
  const load = (k, d) => { try{ const v = JSON.parse(localStorage.getItem(k)); return v ?? d; }catch(e){ return d; } };
  const save = (k, v) => { try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} };
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const DANS = ["1","2","3","4","5","床","未定"];
  // 担当者番号が分からない／ない置き場のワンタップ入力
  const SPOT_BTNS = [["KARI1","仮置き1"],["KARI2","仮置き2"],["KARI3","仮置き3"],["HIKITORI","お引き取り"],["PALLET","パレット"]];

  /* ---- 見た目 ---- */
  const css = `
  .to-bg{position:fixed;inset:0;z-index:50;background:rgba(8,10,20,.96);color:#eef0f8;display:flex;flex-direction:column;font-family:"BIZ UDPGothic","Hiragino Sans","Noto Sans JP",system-ui,sans-serif;font-size:15px;line-height:1.5;padding:max(10px,env(safe-area-inset-top,0px)) 12px max(10px,env(safe-area-inset-bottom,0px))}
  .to-bg *{box-sizing:border-box}
  .to-in{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:10px;max-width:560px;width:100%;margin:0 auto}
  .to-h{display:flex;align-items:center;gap:8px}
  .to-h b{flex:1;font-size:17px;color:#9fd3ff}
  .to-bg button{font:inherit;font-weight:700;color:#eef0f8;background:#272c55;border:1.5px solid #434a8a;border-radius:10px;min-height:44px;padding:6px 12px;cursor:pointer}
  .to-bg button:disabled{opacity:.45}
  .to-bg input{font:inherit;color:#eef0f8;background:#30366a;border:1.5px solid #434a8a;border-radius:10px;min-height:44px;padding:6px 10px;width:100%}
  .to-what{background:#1c2142;border:1.5px solid #434a8a;border-radius:12px;padding:8px 10px;display:flex;gap:10px;align-items:flex-start}
  .to-what img{width:70px;height:70px;object-fit:cover;border-radius:8px;flex:0 0 auto}
  .to-what .m{font:700 14px "JetBrains Mono",ui-monospace,monospace;word-break:break-all}
  .to-what .s{font-size:12px;color:#c3c7e6}
  .to-cam{position:relative;background:#000;border-radius:14px;overflow:hidden;aspect-ratio:4/3}
  .to-cam video{width:100%;height:100%;object-fit:cover;display:block}
  .to-cam .tap{position:absolute;inset:0;width:100%;height:100%;border-radius:0;background:#1b3a5c;font-size:18px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px}
  .to-cam .tap small{font-size:12px;font-weight:400;color:#c3c7e6}
  .to-cam .tap[hidden]{display:none}
  .to-cam .tap.busy{opacity:.7}
  .to-cam .fr{position:absolute;inset:18% 22%;border:3px solid #9fd3ff;border-radius:12px;pointer-events:none}
  .to-st{border-radius:12px;padding:10px 12px;background:#3a3f66;text-align:center}
  .to-st b{display:block;font-size:20px}
  .to-st span{font-size:13px}
  .to-photo{display:flex;align-items:center;justify-content:center;min-height:46px;border-radius:10px;background:#1b4e7a;border:1.5px solid #3d78ad;font-weight:700;cursor:pointer;text-align:center;padding:4px 8px}
  .to-photo input{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
  .to-man{display:flex;gap:6px}.to-man input{flex:1}.to-man button{flex:0 0 auto}
  .to-spot{display:grid;grid-template-columns:repeat(5,1fr);gap:5px}
  .to-spot button{padding:0 2px;font-size:12px;min-height:44px;background:#3a2f57;border-color:#6b4f9a}
  .to-spot button.on{background:#d9b8ff;color:#1e0f33;border-color:#d9b8ff}
  .to-dan{display:grid;grid-template-columns:repeat(7,1fr);gap:5px}
  .to-dan button{padding:0;font-size:14px;min-height:46px}
  .to-dan button small{display:block;font-size:9px;font-weight:400;line-height:1.1}
  .to-dan button.on{background:#9fd3ff;color:#0c1a2a;border-color:#9fd3ff}
  .to-go{min-height:56px!important;font-size:17px!important;background:#2f6f4b!important;border-color:#2f6f4b!important}
  .to-note{font-size:12px;color:#c3c7e6;margin:0}
  .to-warn{background:#4a3a14;border:1.5px solid #c77700;border-radius:10px;padding:8px 10px;font-size:13px}
  .to-msg{border-radius:10px;padding:8px 12px;font-size:14px}
  .to-msg.ok{background:#1d3a2a}.to-msg.ng{background:#4a1d1a}
  .to-bg a{color:#9fd3ff}`;
  function addCss(){ if (document.getElementById("to-css")) return; const s = document.createElement("style"); s.id = "to-css"; s.textContent = css; document.head.append(s); }

  /* ---- 音・声 ---- */
  let ac = null;
  function audio(){ if(!ac){ const C = window.AudioContext||window.webkitAudioContext; if(C) ac = new C(); } if(ac && ac.state==="suspended") ac.resume(); return ac; }
  function tone(f, st, d, type="sine", vol=.3){ const a = audio(); if(!a) return; const o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.value = f; o.connect(g); g.connect(a.destination); const t = a.currentTime+st; g.gain.setValueAtTime(vol,t); g.gain.exponentialRampToValueAtTime(.001,t+d); o.start(t); o.stop(t+d+.02); }
  const sOK = () => { tone(1320,0,.09); tone(1760,.1,.12); };
  const sNG = () => tone(300,0,.25,"square",.2);
  function say(text){
    if (load("tana.set", {}).voice === false || !("speechSynthesis" in window)) return;
    try{ speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = "ja-JP"; u.rate = 1.1; const v = speechSynthesis.getVoices().find(x => /^ja/i.test(x.lang)); if (v) u.voice = v; speechSynthesis.speak(u); }catch(e){}
  }
  const vib = p => { try{ navigator.vibrate && navigator.vibrate(p); }catch(e){} };

  /* ---- 担当者の名前（担当棚カメラ・移送品あんないの表から借りる） ---- */
  function nameOf(t){
    const tans = load("tana.tans", {}); if (tans[t]) return tans[t];
    for (const line of String(load("iso.people", "")).split(/\r?\n/)){ const c = line.split(/\t|,|，|、/).map(x=>x.trim()); if (c[0] && c[0].replace(/\D/g,"") === t) return c[1]||""; }
    return "";
  }
  const san = s => s ? (/(さん|様)$/.test(s) ? s : s + "さん") : "";
  // 棚のQR・バーコードの中身：担当者番号（例 112206、TANA:112206、バーコードの *112206* や A112206A も可）
  const tanClean = s => String(s||"").normalize("NFKC").trim().replace(/^TANA[:：]?/i,"").replace(/^[*A-D]|[*A-D]$/gi,"").replace(/\s/g,"");
  // 担当者番号（3〜6桁）のほかに、置き場も棚として受け付ける（マシンNoは除く）
  //   仮置き場 KARI1・KARI2・KARI3 ／ お引き取り HIKITORI ／ パレット PALLET・PALLET3・PL-03・パレット3 など
  const isMno = c => /^[A-Z0-9]{3}-?[A-Z][A-Z0-9]\d{3}/i.test(c);
  const SPOTS = [
    {re:/^KARI([123])$/, id:m => "KARI" + m[1], label:m => "仮置き場" + m[1]},
    {re:/^(?:HIKITORI|お引き?取り?)$/, id:()=>"HIKITORI", label:()=>"お引き取り"},
    {re:/^(?:PALLET|PALET|PAL|PL|パレット)[-_ ]?([A-Z0-9\-]{0,8})$/, id:m => "PALLET" + (m[1] ? "-" + m[1].replace(/^-/,"") : ""), label:m => "パレット" + (m[1] ? " " + m[1].replace(/^-/,"") : "")}
  ];
  const spotClean = s => String(s||"").normalize("NFKC").trim().replace(/^TANA[:：]?/i,"").replace(/\s+/g," ").toUpperCase();
  function spotOf(s){ const c = spotClean(s); for (const sp of SPOTS){ const m = c.match(sp.re); if (m) return {id:sp.id(m), label:sp.label(m)}; } return null; }
  const looksTan = s => { if (spotOf(s)) return true; const c = tanClean(s); if (/^\d{3,6}$/.test(c)) return true;
    return !!c && c.length <= 20 && !isMno(c) && (/^TANA[:：]/i.test(String(s||"").normalize("NFKC").trim()) || /[^\x00-\x7F]/.test(c)); };
  const tanOf = s => { const sp = spotOf(s); if (sp) return sp.id; const c = tanClean(s); return /\d/.test(c) && /^[\d\-\s]+$/.test(c) ? c.replace(/\D/g,"") : c; };
  const spotLabel = t => { const sp = spotOf(t); return sp ? sp.label : ""; };

  /* ---- 中継（棚在庫_記録） ---- */
  function conf(){ const s = load("tana.set", {}); return {url:s.url||"", key:s.key||"mocchi2026"}; }
  async function post(body){
    const c = conf(); if (!c.url) throw new Error("担当棚カメラの設定に、棚在庫_記録のURLが入っていません");
    const res = await fetch(c.url, {method:"POST", redirect:"follow", body: JSON.stringify(Object.assign({key:c.key}, body))});
    const j = await res.json(); if (!j.ok) throw new Error(j.error || "失敗しました"); return j;
  }
  function b64(blob){
    return new Promise((ok, ng) => {
      const u = URL.createObjectURL(blob), im = new Image();
      im.onload = () => { const k = Math.min(1, 1800/Math.max(im.naturalWidth, im.naturalHeight)); const c = document.createElement("canvas");
        c.width = Math.round(im.naturalWidth*k); c.height = Math.round(im.naturalHeight*k); c.getContext("2d").drawImage(im,0,0,c.width,c.height);
        URL.revokeObjectURL(u); ok(c.toDataURL("image/jpeg", .85).split(",")[1]); };
      im.onerror = () => { URL.revokeObjectURL(u); ng(new Error("写真を開けません")); };
      im.src = u;
    });
  }

  /* ---- QRを読む ---- */
  let detector = null;
  try{ if ("BarcodeDetector" in window) detector = new BarcodeDetector({formats:["qr_code","code_128","code_39","itf","ean_13","ean_8","codabar","data_matrix"]}); }catch(e){ try{ detector = new BarcodeDetector({formats:["qr_code"]}); }catch(e2){ detector = null; } }
  function loadScript(src){ return new Promise((ok,ng)=>{ const sc = document.createElement("script"); sc.src = src; sc.onload = ok; sc.onerror = ng; document.head.appendChild(sc); }); }
  // QRを読む部品：iPhoneのSafariには標準の読み取り（BarcodeDetector）が無いので、ZXing と jsQR を読み込んで使う
  let libs = null;
  function loadLibs(){
    if (!libs) libs = Promise.all([
      window.ZXingWASM ? 0 : loadScript("https://cdn.jsdelivr.net/npm/zxing-wasm@2.2.4/dist/iife/reader/index.js").catch(()=>{}),
      window.jsQR ? 0 : loadScript("https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js").catch(()=>{})
    ]);
    return libs;
  }
  // 真ん中（枠のあたり）を切り出す
  function crop(cv, k){
    const w = Math.round(cv.width*k), h = Math.round(cv.height*k), c = document.createElement("canvas");
    c.width = w; c.height = h; c.getContext("2d",{willReadFrequently:true}).drawImage(cv, (cv.width-w)/2, (cv.height-h)/2, w, h, 0, 0, w, h); return c;
  }
  async function decode1(cv){
    if (detector){ try{ const r = await detector.detect(cv); if (r && r.length) return r.map(x=>x.rawValue); }catch(e){} }
    const img = cv.getContext("2d",{willReadFrequently:true}).getImageData(0,0,cv.width,cv.height);
    if (window.ZXingWASM){ try{ const r = await ZXingWASM.readBarcodes(img, {formats:["QRCode","Code128","Code39","ITF","EAN-13","EAN-8","Codabar","DataMatrix"], tryHarder:true, maxNumberOfSymbols:4}); const t = (r||[]).filter(x=>x.isValid && x.text).map(x=>x.text); if (t.length) return t; }catch(e){} }
    if (window.jsQR){ const r = jsQR(img.data, cv.width, cv.height, {inversionAttempts:"attemptBoth"}); if (r && r.data) return [r.data]; }
    return [];
  }
  async function decode(cv){
    await loadLibs();
    let r = await decode1(cv); if (r.length) return r;
    r = await decode1(crop(cv, .6)); return r;   // 小さく写っているときは真ん中を大きくして読む
  }

  /* ---- 画面 ---- */
  function open(opt){
    addCss();
    const O = Object.assign({title:"品物", how:"", mnos:[], photos:[], memo:"", ocr:false, onDone:null}, opt||{});
    const st = {tan:"", qr:false, dan:load("tanaoku.dan", "1"), busy:false};
    let stream = null, running = false, lastCode = "";
    const bg = document.createElement("div"); bg.className = "to-bg"; bg.setAttribute("role","dialog"); bg.setAttribute("aria-label","棚に置く");
    const first = O.photos[0] ? URL.createObjectURL(O.photos[0]) : "";
    const mnoTxt = O.mnos.map(x=>x.mno).filter(Boolean);
    bg.innerHTML = `<div class="to-in">
      <div class="to-h"><b>🗄 棚に置く</b><button class="x">閉じる</button></div>
      <div class="to-what">${first ? `<img alt="写真" src="${first}">` : ""}<div style="min-width:0">
        <div class="s">${esc(O.title)}</div>
        <div class="m">${mnoTxt.length ? esc(mnoTxt.join("、")) : "（マシンNoなし・写真で残します）"}</div>
        ${O.memo ? `<div class="s">${esc(O.memo)}</div>` : ""}</div></div>
      <div class="to-cam"><video playsinline muted></video><div class="fr"></div><button class="tap">📷 タップして棚のQR・バーコードを読む<small>担当者の棚に貼ってあるQRかバーコードを枠に入れてください</small></button></div>
      <div class="to-st"><b>棚のQR・バーコードを読んでください</b><span>QRを読むと担当者が決まります</span></div>
      <label class="to-photo">📸 カメラで撮って読む（映像で読めないとき）<input type="file" accept="image/*" capture="environment"></label>
      <div class="to-spot"></div>
      <form class="to-man"><input inputmode="numeric" placeholder="QRが読めないとき：担当者番号（パレットは PALLET3 のように）" aria-label="担当者番号"><button>決める</button></form>
      <div><p class="to-note" style="margin-bottom:4px">段（<b>下から</b>数える。いちばん下が1段）</p><div class="to-dan"></div></div>
      <div class="to-warn" hidden></div>
      <button class="to-go" disabled>この棚に置く</button>
      <div class="to-msg" hidden></div>
      <p class="to-note">記録先は担当棚カメラと同じ「棚在庫」シートです。</p>
    </div>`;
    document.body.append(bg);
    const q = s => bg.querySelector(s);
    const video = q("video"), work = document.createElement("canvas");
    function status(color, big, sub){ const s = q(".to-st"); s.style.background = color; s.innerHTML = `<b>${esc(big)}</b><span>${esc(sub||"")}</span>`; }
    function msg(t, cls){ const m = q(".to-msg"); m.hidden = false; m.className = "to-msg " + (cls||""); m.innerHTML = t; }
    function renderDan(){ q(".to-dan").innerHTML = DANS.map(d => `<button type="button" data-d="${d}" class="${st.dan===d?"on":""}">${d==="床"?"床":d==="未定"?"未定":d+"段"}${d==="1"?"<small>いちばん下</small>":""}</button>`).join(""); }
    const isSpot = () => !!spotLabel(st.tan);
    function where(){
      if (isSpot()) return spotLabel(st.tan);
      return `${st.tan}${nameOf(st.tan) ? " " + san(nameOf(st.tan)) : ""}　${st.dan==="床" ? "床置き" : st.dan==="未定" ? "段未定" : st.dan + "段目"}`;
    }
    function renderSpots(){ q(".to-spot").innerHTML = SPOT_BTNS.map(([c,t]) => `<button type="button" data-s="${c}" class="${st.tan && (st.tan===c || (c==="PALLET" && /^PALLET/.test(st.tan))) ? "on" : ""}">${t}</button>`).join(""); }
    function refresh(){
      q(".to-dan").parentElement.hidden = isSpot();
      renderSpots();
      q(".to-go").disabled = !st.tan || st.busy;
      q(".to-go").textContent = st.tan ? `${where()} に置く` : "先に棚のQR・バーコードを読んでください";
      // 台帳の担当者と違うときは、止めずに知らせるだけ
      const diff = st.tan && !isSpot() ? O.mnos.filter(x => x.tan && x.tan !== st.tan) : [];
      const w = q(".to-warn"); w.hidden = !diff.length;
      if (diff.length) w.textContent = `⚠ データの担当者は ${[...new Set(diff.map(x=>x.tan))].map(t=>t + (nameOf(t) ? " " + san(nameOf(t)) : "")).join("、")} です。違っていても、このまま置けます（データに印を残します）`;
    }
    function setTan(t, byQR){
      t = tanOf(t); if (!t) return;
      st.tan = t; st.qr = !!byQR; sOK(); vib(60);
      status("#2f6f4b", where(), byQR ? "棚のQR・バーコードで決まりました。段を選んで「置く」を押してください" : "番号で決めました。段を選んで「置く」を押してください");
      if (spotLabel(t)){ status("#2f6f4b", where(), "置き場が決まりました。「置く」を押してください"); say(`${spotLabel(t)}です`); }
      else say(`${nameOf(t) ? san(nameOf(t)) : t}の棚です。段を選んでください`);
      refresh();
    }
    let starting = false;
    function camWhy(e){
      const n = (e && e.name) || "";
      if (n === "NotAllowedError") return "カメラが「拒否」になっています。アドレス欄の設定でカメラを「許可」にして、もう一度タップ";
      if (n === "NotReadableError" || n === "AbortError") return "ほかのアプリやタブがカメラを使っています。照合ブザーなどを閉じて、もう一度タップ";
      if (!navigator.mediaDevices) return "このブラウザではカメラが使えません";
      return "もう一度タップしてください" + (n ? "（" + n + "）" : "");
    }
    function showTap(html){ const t = q(".tap"); t.classList.remove("busy"); t.hidden = false; t.innerHTML = html; }
    async function startCam(){
      if (starting) return; starting = true;
      audio(); stopCam();
      // 移送品あんないなど、元の画面のカメラが動いていたら止める（iPhoneはカメラを1つしか使えない）
      try{ if (typeof window.stopCam === "function") window.stopCam(); }catch(e){}
      const t = q(".tap"); t.classList.add("busy"); t.innerHTML = "カメラを起動しています…";
      try{
        if (!navigator.mediaDevices) throw new Error("no mediaDevices");
        try{ stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}, width:{ideal:1280}, height:{ideal:960}}, audio:false}); }
        catch(e){ stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"}, audio:false}); }
      }catch(e){ starting = false; showTap("カメラを使えませんでした<small>" + esc(camWhy(e)) + "。番号を下に入れても決められます</small>"); return; }
      if (!bg.isConnected){ stopCam(); starting = false; return; }
      video.srcObject = stream; await video.play().catch(()=>{});
      stream.getVideoTracks().forEach(tr => tr.onended = () => { if (running){ stopCam(); showTap("📷 タップして棚のQR・バーコードを読む<small>カメラが止まりました。もう一度タップ</small>"); } });
      t.hidden = true; t.classList.remove("busy");
      running = true; starting = false; loop();
    }
    function stopCam(){ running = false; try{ stream && stream.getTracks().forEach(t=>t.stop()); }catch(e){} stream = null; try{ video.srcObject = null; }catch(e){} }
    async function loop(){
      if (!running) return;
      if (video.readyState >= 2 && video.videoWidth){
        const W = video.videoWidth, H = video.videoHeight, k = Math.min(1, 960/Math.max(W,H));
        work.width = Math.round(W*k); work.height = Math.round(H*k);
        work.getContext("2d",{willReadFrequently:true}).drawImage(video,0,0,work.width,work.height);
        try{
          const codes = await decode(work);
          const t = codes.find(looksTan);
          if (!t && codes.length) status("#7a5a14", "読めましたが、担当者番号ではありません", codes[0].slice(0, 40));
          if (t && tanOf(t) !== lastCode){ lastCode = tanOf(t); setTan(t, true); stopCam(); showTap("📷 読み直す<small>違う棚だったときは、もう一度タップ</small>"); return; }
        }catch(e){}
      }
      setTimeout(loop, 120);
    }
    function close(){ stopCam(); if (first) URL.revokeObjectURL(first); bg.remove(); }
    q(".x").onclick = close;
    q(".tap").onclick = e => { e.preventDefault(); lastCode = ""; startCam(); };
    // 動画の上をタップしても読み直せるように
    q(".to-cam").addEventListener("click", e => { if (e.target === video || e.target.classList.contains("fr")) { if (!running) { lastCode = ""; startCam(); } } });
    // 写真から棚のQR・バーコードを読む
    q(".to-photo input").onchange = async e => {
      const f = e.target.files && e.target.files[0]; e.target.value = ""; if (!f) return;
      status("#3a3f66", "写真のQRを読んでいます…", "");
      try{
        const u = URL.createObjectURL(f), im = new Image();
        await new Promise((ok, ng) => { im.onload = ok; im.onerror = ng; im.src = u; });
        const k = Math.min(1, 1600/Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas");
        c.width = Math.round(im.naturalWidth*k); c.height = Math.round(im.naturalHeight*k); c.getContext("2d",{willReadFrequently:true}).drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
        const codes = await decode(c), t = codes.find(looksTan);
        if (t){ stopCam(); setTan(t, true); showTap("📷 読み直す<small>違う棚だったときは、もう一度タップ</small>"); }
        else { sNG(); status("#7a2a24", codes.length ? "担当者番号のQRではありません" : "QR・バーコードが見つかりませんでした", codes.length ? codes[0].slice(0,40) : "QRかバーコードが大きく、まっすぐ写るように撮ってください"); }
      }catch(err){ sNG(); status("#7a2a24", "写真を開けませんでした", ""); }
    };
    q(".to-spot").onclick = e => { const b = e.target.closest("button[data-s]"); if (!b) return; stopCam(); lastCode = ""; setTan(b.dataset.s, false); showTap("📷 読み直す<small>違う棚だったときは、もう一度タップ</small>"); };
    q(".to-man").onsubmit = e => { e.preventDefault(); const v = q(".to-man input").value; q(".to-man input").value = ""; setTan(v, false); };
    q(".to-dan").onclick = e => { const b = e.target.closest("button[data-d]"); if (!b) return; st.dan = b.dataset.d; save("tanaoku.dan", st.dan); renderDan(); refresh(); if (st.tan) status("#2f6f4b", where(), "「置く」を押してください"); say(st.dan==="床"?"床置き":st.dan==="未定"?"段未定":st.dan+"段目"); };
    q(".to-go").onclick = async () => {
      if (!st.tan || st.busy) return;
      if (!conf().url){ msg('担当棚カメラの設定に、棚在庫_記録のURLと合言葉を入れてください。<a href="../tana/">担当棚カメラを開く</a>', "ng"); return; }
      st.busy = true; refresh(); const go = q(".to-go"); go.textContent = "シートに書いています…";
      const spot = spotLabel(st.tan);
      const dan = spot || st.dan === "未定" ? "" : st.dan, name = spot || nameOf(st.tan);
      try{
        let items = O.mnos.filter(x=>x.mno), photo = "", data = O.photos[0] ? await b64(O.photos[0]) : "";
        // マシンNoが無いときは、写真をAIで読んでみる
        if (!items.length && data && O.ocr){
          go.textContent = "写真のマシンNoを読んでいます…";
          try{ const j = await post({action:"ocr", data, keepPhoto:false}); items = (j.items||[]).map(x=>({mno:x.mno, tan:x.ltan||"", note:"写真で読んだ"})); }catch(e){}
        }
        let r;
        if (items.length){
          // 写真は棚在庫_写真に残して、そのリンクを行に付ける
          if (data){
            go.textContent = "写真を残しています…";
            try{ photo = (await post({action:"keep", data, tan:st.tan, dan})).photo || ""; }
            catch(e){ try{ photo = (await post({action:"ocr", data, keepPhoto:true, tan:st.tan, dan})).photo || ""; }catch(e2){} }
          }
          go.textContent = "シートに書いています…";
          const how = x => [O.how, x.note, !spot && x.tan && x.tan !== st.tan ? "台帳と担当違い(" + x.tan + ")" : ""].filter(Boolean).join("・");
          const j = await post({action:"save", tan:st.tan, name, dan, photo, items: items.map(x=>({mno:x.mno, how:how(x), photo}))});
          r = {tan:st.tan, name:spot ? "" : name, label:spot, dan, added:j.added, moved:j.moved, same:j.same, photo, mnos:items.map(x=>x.mno)};
        } else if (data){
          const j = await post({action:"photo", tan:st.tan, name, dan, memo:[O.how, O.memo].filter(Boolean).join("　"), data});
          r = {tan:st.tan, name:spot ? "" : name, label:spot, dan, added:1, moved:0, photo:j.photo, mnos:[]};
        } else throw new Error("マシンNoも写真もありません");
        sOK(); vib(100); say(spot ? `${spot}に置きました` : `${name ? san(name) : st.tan}の棚に置きました`);
        msg(`✓ ${esc(where())} に置きました` + (r.mnos.length ? `（${esc(r.mnos.join("、"))}）` : "（写真で記録）"), "ok");
        st.busy = false; go.textContent = "✓ 置きました";
        if (O.onDone) try{ O.onDone(r); }catch(e){}
        setTimeout(close, 1400);
      }catch(e){
        sNG(); st.busy = false; refresh();
        msg("記録できませんでした：" + esc(e.message || e) + "（もう一度押せます）", "ng");
      }
    };
    renderDan(); refresh();
    if (!conf().url) msg('担当棚カメラの設定に、棚在庫_記録のURLと合言葉が入っていません。先に<a href="../tana/">担当棚カメラ</a>の設定で入れてください。', "ng");
    if (O.tan){ setTan(O.tan, true); showTap("📷 違う棚のときは、タップして読み直す<small>いま読んだ棚：" + esc(tanOf(O.tan)) + "</small>"); } else startCam();
    return {close};
  }
  window.TanaOku = {open, isShelf: looksTan, shelfOf: tanOf, shelfLabel: spotLabel};
})();
