/* 会社の「移送リスト」PDF（Excelから作ったPDF）を読み、1行ずつの品物にする
 *
 *   IsoPdf.parse(pages) … pages = [[{str, x, y, w}], …]（pdf.js の文字と位置）
 *   IsoPdf.read(arrayBuffer) … pdf.js を読み込んで parse まで（ブラウザ用）
 *
 *   返す行：{マシンNo, 仕分処理, 出荷日, オーダNo, 担当者, 送先, 得意先名, 客先注番, 数量, 形名コード, 標準品, 特殊品, 特殊仕様, 運送会社, 配達担当者}
 *   見出しの位置を基準に列を決めるので、列の幅が少し変わっても読めます。
 */
(function(root){
  const COLS = ["マシンNo","仕分処理","出荷日","オーダNo","担当者","送先","得意先名","客先注番","数量","形名コード","標準品","特殊品","特殊仕様","備考","運送会社","配達担当者"];
  const SHIWAKE = /^\d{4}[^\d\s]/;   // 「1210移送」「1211配達」など
  const z2h = s => String(s||"").normalize("NFKC").trim();

  function parse(pages){
    const out = [];
    for (const items of pages){
      const it = items.filter(t => z2h(t.str));
      // 見出し（マシンNo・仕分処理…）の位置
      const H = {};
      for (const t of it){ const s = z2h(t.str); if (COLS.includes(s) && !(s in H)) H[s] = t.x; }
      if (H["マシンNo"] == null || H["仕分処理"] == null) continue;
      const hy = it.find(t => z2h(t.str) === "マシンNo").y;
      const h = k => H[k];
      // 列の区切り（見出しの位置から少しずらす。データは左寄せ・右寄せ・中央が混ざるため）
      const cut = {
        name0: h("送先") + 28,  name1: h("客先注番") - 38,
        po1:   h("数量") + 18,
        code0: h("形名コード") - 12, code1: h("形名コード") + 60,
        std1:  h("特殊品") - 20,
        sp1:   h("特殊仕様") - 30,
        biko1: (h("運送会社") ?? 1780) - 12,
        car1:  (h("配達担当者") ?? 1835) - 6
      };
      // 行ごとにまとめる（同じ高さ）
      const rows = new Map();
      for (const t of it){ if (t.y >= hy - 2) continue; const k = Math.round(t.y); let key = [...rows.keys()].find(y => Math.abs(y - k) <= 2); if (key == null){ key = k; rows.set(key, []); } rows.get(key).push(t); }
      const ys = [...rows.keys()].sort((a,b)=>b-a);
      let cur = null;
      for (const y of ys){
        const toks = rows.get(y).sort((a,b)=>a.x-b.x);
        const isHead = toks.some(t => SHIWAKE.test(z2h(t.str)) && t.x < h("出荷日"));
        if (isHead){ cur = Object.fromEntries(COLS.map(c=>[c,""])); out.push(cur); }
        if (!cur) continue;
        const add = (k, v) => { cur[k] = cur[k] ? cur[k] + " " + v : v; };
        for (const t of toks){
          const s = z2h(t.str), cx = t.x + t.w/2;
          if (isHead && t.x < h("仕分処理") - 70 && /^[A-Z0-9]{3}-[A-Z0-9]{5}/i.test(s)){ cur["マシンNo"] = s.toUpperCase(); continue; }
          if (SHIWAKE.test(s) && t.x < h("出荷日")){ cur["仕分処理"] = s; continue; }
          if (/^20\d{6}$/.test(s) && t.x < h("オーダNo")){ cur["出荷日"] = s; continue; }
          if (/^\d{6}$/.test(s) && t.x >= h("オーダNo") + 30 && t.x < h("送先") - 4){ cur["担当者"] = s; continue; }
          if (/^Y\w{1,2}$/.test(s) && t.x < cut.name0){ cur["送先"] = s; continue; }
          if (t.x < h("担当者") - 10 && t.x >= h("出荷日") + 45){ add("オーダNo", s); continue; }
          if (cx < cut.name0) continue;
          if (t.x < cut.name1){ add("得意先名", s); continue; }
          if (/^\d{1,4}$/.test(s) && cx >= h("数量") - 20 && cx < cut.code0 + 4){ cur["数量"] = s; continue; }
          // 「1 21H218」のように数量と形名コードが1つにつながって出ることがある
          const qm = s.match(/^(\d{1,4})\s+(\S+)(?:\s+(.+))?$/);
          if (qm && t.x >= h("数量") - 30 && t.x < cut.code0){ cur["数量"] = qm[1]; if (!cur["形名コード"]) cur["形名コード"] = qm[2]; else add("標準品", qm[2]); if (qm[3]) add("標準品", qm[3]); continue; }
          if (t.x < cut.po1){ add("客先注番", s); continue; }
          if (t.x >= cut.code0 && t.x < cut.code1 && t.x + t.w <= cut.code1 + 40 && !/\s/.test(s) && !cur["形名コード"]){ cur["形名コード"] = s; continue; }
          if (t.x < cut.std1){ add("標準品", s); continue; }
          if (t.x < cut.sp1){ add("特殊品", s); continue; }
          if (t.x < cut.biko1){ add("特殊仕様", s); continue; }
          if (t.x < cut.car1){ add("運送会社", s); continue; }
          add("配達担当者", s);
        }
      }
    }
    // 「1210移送(翌日移送分)」→ 届く日 1210
    out.forEach(r => {
      const m = r["仕分処理"].match(/^(\d{4})(\D+?)(?:\(|（|$)/); r.isoDay = m ? m[1] : ""; r.kind = m ? m[2] : "";
      // 形名コードが標準品とつながって読めたとき（「21H218 YS-8NAA」）は分ける
      if (!r["形名コード"]){ const c = r["標準品"].match(/^([0-9A-Z][0-9A-Z()（）]{4,15})\s+(.+)$/); if (c && /\d/.test(c[1]) && !/-/.test(c[1])){ r["形名コード"] = c[1]; r["標準品"] = c[2]; } }
      r["形名"] = r["標準品"] || r["特殊品"];
    });
    return out;
  }

  async function read(buf){
    if (!root.pdfjsLib){
      await new Promise((ok, ng) => { const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"; s.onload = ok; s.onerror = () => ng(new Error("PDFを読む部品を読み込めません（電波を確認）")); document.head.append(s); });
      root.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    }
    const doc = await root.pdfjsLib.getDocument({data: new Uint8Array(buf)}).promise;
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++){
      const tc = await (await doc.getPage(i)).getTextContent();
      pages.push(tc.items.map(t => ({str:t.str, x:t.transform[4], y:t.transform[5], w:t.width})));
    }
    return parse(pages);
  }
  const api = {parse, read};
  if (typeof module !== "undefined") module.exports = api; else root.IsoPdf = api;
})(typeof window !== "undefined" ? window : globalThis);
