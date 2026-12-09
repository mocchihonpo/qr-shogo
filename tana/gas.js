/**
 * 棚在庫_記録（Google Apps Script）第3版
 *
 * スマホの「担当棚カメラ」（https://mocchihonpo.github.io/qr-shogo/tana/）専用の中継です。
 * 担当者の棚に置いてある品物（いずれ出ていく預かり品）を、スプレッドシート「棚在庫」に記録します。
 *
 *   ・写真1枚 → AIがラベルのマシンNoを全部読む
 *   ・バーコード／QR → そのまま記録
 *   ・同じ品物をまた読んだら、新しい行は作らず「置き場所（担当・段）」を書き換える
 *   ・出ていった品物は「出た」にする（行は消さない）
 *   ・マシンNoが提出用出荷リスト台帳にあれば、形名・得意先・出荷日・台帳の担当者・仕分処理・備考を自動で入れる
 *
 * 第3版で増えたこと
 *   ・入荷品カメラ・移送品あんないの「棚に置く」で、写真だけを残す（keep）
 *   ・会社の移送リストPDF（翌日出荷予定フォルダの「移送リスト_(261210)…pdf」）を移送品あんないへ渡す（isolist・isopdf）
 *   ・移送品あんないが読んだ移送リストの中身を、棚在庫ブックの「移送リスト」タブに残す（isosave）
 *
 * 第2版で増えたこと
 *   ・「担当替え表」（棚在庫ブックの中の、得意先／新担当者／業務 の表＝シート2）から
 *     得意先コードで「今の担当者番号・今の担当者名・アシスタント」を自動で入れる
 *       A列 得意先コード / D列 新担当者番号 / E列 新担当者名 / F列 得意先略漢字 / H列 業務（アシスタント）
 *   ・得意先コードは頭の0を取ってそろえて比べる（台帳の 013002 ＝ 表の 13002）
 *   ・コードで見つからないときだけ、得意先名で探す
 *   ・台帳の「仕分処理」「備考」も入れる（「入荷後ライズへ振替」などが見えるように）
 *   ・新しい列は表の右端に足すので、今までの記録はそのまま使えます
 *
 * 入れ替え方（第2版から）
 *  1. script.google.com の「棚在庫_記録」を開き、コードを全部消してこのコードを貼り付けて保存
 *  2. 関数の選択で testIso を選んで「実行」→ 許可を求められたら許可する
 *     実行ログに「移送リスト：○件（最新 移送リスト_(261210)…）」と出ればOK
 *  3. 「デプロイ」→「デプロイを管理」→ 鉛筆 →「新バージョン」→「デプロイ」（URLは変わりません）
 */

const KEY       = 'mocchi2026';                                  // 合言葉（携帯の設定と同じ）
const LEDGER_ID = '1m5SU6OK972G4e-I-5VmbVyhsxtmbRgGuP1XkDWOTpN0'; // 提出用出荷リスト_履歴
const MODEL     = 'claude-sonnet-5-5';
const PHOTO_DIR = '棚在庫_写真';

const HEAD = ['登録日時', '担当者番号', '担当者名', '段', 'マシンNo', '形名', '得意先名', '出荷日', '状態', '出た日時', '読み方', '写真', '台帳の担当者', '更新日時',
              '得意先コード', '今の担当者番号', '今の担当者名', 'アシスタント', '仕分処理', '備考'];
const TAN_HEAD = ['担当者番号', '担当者名', '3D棚ID', 'メモ'];
const ON = '棚にある', OUT = '出た';

/* ---------- 準備 ---------- */
function setup() {
  const ss = book_();
  fixHead_();
  Logger.log('棚在庫：' + ss.getUrl());
  const m = master_();
  Logger.log('担当替え表：' + (m.sheet || '見つかりません（得意先・新担当者の見出しがある表を棚在庫ブックに入れてください）') + '（' + m.count + '件）');
  Logger.log('APIキー：' + (PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY') ? 'あり' : 'まだ入っていません（写真で読むには必要）'));
}
function book_() {
  const P = PropertiesService.getScriptProperties();
  let id = P.getProperty('BOOK_ID'), ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create('棚在庫');
    P.setProperty('BOOK_ID', ss.getId());
    const sh = ss.getSheets()[0]; sh.setName('棚在庫');
    sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold').setBackground('#1d2140').setFontColor('#f2c94c');
    sh.setFrozenRows(1);
    const t = ss.insertSheet('担当者');
    t.getRange(1, 1, 1, TAN_HEAD.length).setValues([TAN_HEAD]).setFontWeight('bold').setBackground('#1d2140').setFontColor('#f2c94c');
    t.setFrozenRows(1);
  }
  return ss;
}
// 第1版の表に、足りない見出しを右端へ足す
function fixHead_() {
  const sh = sheet_('棚在庫');
  const now = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(String);
  if (now.length >= HEAD.length && HEAD.every((h, i) => now[i] === h)) return;
  sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold').setBackground('#1d2140').setFontColor('#f2c94c');
}
function sheet_(name) { return book_().getSheetByName(name); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function now_() { return Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm'); }

// マシンNoの比べ方：英数字の先頭8文字（KKE-B5729-01 と KKEB5729 は同じ品物）
function mbase_(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); }
function tidy_(s) {
  const t = String(s || '').toUpperCase().normalize('NFKC').replace(/[‐－ー—–\s]+/g, '-');
  const m = t.match(/([A-Z0-9]{3})-?([A-Z][A-Z0-9]\d{3})(?:-?(\d{2,3}))?/);
  return m ? m[1] + '-' + m[2] + (m[3] ? '-' + m[3] : '') : t;
}
// 得意先コードのそろえ方：頭の0を取る（013002 → 13002、T22055 はそのまま）
function ccode_(s) {
  let t = String(s == null ? '' : s).normalize('NFKC').trim().toUpperCase().replace(/\.0+$/, '');
  if (/^\d+$/.test(t)) t = t.replace(/^0+(?=\d)/, '');
  return t;
}
// 得意先名のそろえ方：（株）などと空白を取る
function cname_(s) {
  return String(s || '').normalize('NFKC').replace(/\(株\)|\(有\)|株式会社|有限会社|㈱|㈲|\s/g, '');
}
function num_(s) { return String(s == null ? '' : s).trim().replace(/\.0+$/, ''); }

/* ---------- 担当替え表（得意先 → 今の担当者・アシスタント） ---------- */
// 棚在庫ブックの中で、見出しに「得意先」と「新担当者」がある表を探す（シート2 のコピー など）
function master_() {
  const c = CacheService.getScriptCache(), hit = c.get('MASTER');
  if (hit) return JSON.parse(hit);
  const res = { sheet: '', count: 0, byCode: {}, byName: {} };
  const sheets = book_().getSheets();
  for (let s = 0; s < sheets.length && !res.sheet; s++) {
    const sh = sheets[s];
    if (sh.getName() === '棚在庫' || sh.getName() === '担当者' || sh.getName() === '移送リスト') continue;
    const v = sh.getDataRange().getValues();
    for (let r = 0; r < Math.min(v.length, 20); r++) {
      const h = v[r].map(x => String(x).trim());
      const iC = h.indexOf('得意先'), iT = h.indexOf('新担当者');
      if (iC < 0 || iT < 0) continue;
      const iN = h.indexOf('新担当者名'), iK = h.indexOf('得意先略漢字'), iA = h.indexOf('業務');
      for (let k = r + 1; k < v.length; k++) {
        const code = ccode_(v[k][iC]); if (!code) continue;
        const x = { tan: num_(v[k][iT]), name: String(iN >= 0 ? v[k][iN] : '').trim(),
                    cust: String(iK >= 0 ? v[k][iK] : '').trim(), asst: String(iA >= 0 ? v[k][iA] : '').trim() };
        (res.byCode[code] = res.byCode[code] || []).push(x);
        const nm = cname_(x.cust); if (nm && !res.byName[nm]) res.byName[nm] = code;
        res.count++;
      }
      res.sheet = sh.getName();
      break;
    }
  }
  try { c.put('MASTER', JSON.stringify(res), 600); } catch (e) {}
  return res;
}
// 得意先コード（なければ得意先名）から今の担当者を引く。同じ得意先が2行あるときは台帳の担当者と同じ方を選ぶ
function who_(code, custName, ledgerTan) {
  const M = master_();
  let k = ccode_(code);
  if (!M.byCode[k]) { const byN = M.byName[cname_(custName)]; if (byN) k = byN; }
  const list = M.byCode[k];
  if (!list || !list.length) return { code: k, tan: '', name: '', asst: '' };
  const x = list.find(y => y.tan === num_(ledgerTan)) || list[0];
  return { code: k, tan: x.tan, name: x.name, asst: x.asst };
}

/* ---------- 台帳から形名などを引く ---------- */
function ledger_() {
  const sh = SpreadsheetApp.openById(LEDGER_ID).getSheetByName('出荷リスト');
  const v = sh.getDataRange().getValues(), h = v[0].map(String);
  const c = k => h.indexOf(k);
  const iM = c('マシンNo'), iS = c('標準品'), iT = c('特殊品'), iC = c('得意先名'), iD = c('出荷日'), iP = c('担当者'),
        iK = c('得意先'), iW = c('仕分処理'), iB = c('備考');
  const map = {};
  for (let r = 1; r < v.length; r++) {
    const b = mbase_(v[r][iM]); if (!b) continue;
    map[b] = { kata: String(v[r][iS] || v[r][iT] || ''), cust: String(v[r][iC] || ''), day: num_(v[r][iD]), tan: num_(v[r][iP]),
               code: iK >= 0 ? ccode_(v[r][iK]) : '', sort: iW >= 0 ? String(v[r][iW] || '') : '', memo: iB >= 0 ? String(v[r][iB] || '') : '' };
  }
  return map;
}
function enrich_(list) {
  let L = {}; try { L = ledger_(); } catch (e) {}
  return list.map(m => {
    const x = L[mbase_(m)] || {};
    const w = (x.code || x.cust) ? who_(x.code, x.cust, x.tan) : { code: '', tan: '', name: '', asst: '' };
    return { mno: tidy_(m), kata: x.kata || '', cust: x.cust || '', day: x.day || '', ltan: x.tan || '',
             code: w.code || x.code || '', ntan: w.tan, nname: w.name, asst: w.asst, sort: x.sort || '', memo: x.memo || '' };
  });
}

/* ---------- 写真をAIで読む ---------- */
function ocr_(b64) {
  const keyA = PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY');
  if (!keyA) throw new Error('スクリプト プロパティに ANTHROPIC_API_KEY がありません');
  const prompt = 'これは倉庫の棚の写真です。箱や品物に貼ってあるラベルから、三菱電機のマシンNoをすべて読み取ってください。\n' +
    'マシンNoは「英数字3文字-英数字5文字」の形です（例：KKE-B5729、K52-M8536-01）。後ろに -01 などが付くことがあります。\n' +
    'バーコードの数字、注文番号（例 311-4175）、形名（例 RTC-05FA3、CP30-BA）は含めないでください。\n' +
    '読めたものを重複なしで、次のJSONだけで答えてください：{"codes":["KKE-B5729","KKE-B5733"]}　見つからなければ {"codes":[]}';
  const res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-api-key': keyA, 'anthropic-version': '2023-06-01' },
    payload: JSON.stringify({ model: MODEL, max_tokens: 1500, messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b64 } },
      { type: 'text', text: prompt }] }] })
  });
  const j = JSON.parse(res.getContentText());
  if (j.error) throw new Error('AI：' + (j.error.message || j.error.type));
  const text = (j.content || []).map(x => x.text || '').join('');
  const m = text.match(/\{[\s\S]*\}/);
  const codes = m ? (JSON.parse(m[0]).codes || []) : [];
  const seen = {}, outL = [];
  codes.forEach(c => { const t = tidy_(c); const b = mbase_(t); if (/^[A-Z0-9]{3}[A-Z][A-Z0-9]\d{3}$/.test(b) && !seen[b]) { seen[b] = 1; outL.push(t); } });
  return outL;
}
function savePhoto_(b64, tan, dan) {
  const root = DriveApp.getRootFolder(), it = root.getFoldersByName(PHOTO_DIR);
  const dir = it.hasNext() ? it.next() : root.createFolder(PHOTO_DIR);
  const name = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmmss') + '_' + (tan || '担当不明') + '_' + (dan || '') + '段.jpg';
  return dir.createFile(Utilities.newBlob(Utilities.base64Decode(b64), 'image/jpeg', name)).getUrl();
}

/* ---------- 記録 ---------- */
function rows_() {
  const sh = sheet_('棚在庫'), n = sh.getLastRow();
  return n < 2 ? [] : sh.getRange(2, 1, n - 1, HEAD.length).getValues();
}
function saveItems_(p) {
  fixHead_();
  const sh = sheet_('棚在庫'), v = rows_(), t = now_();
  const col = k => HEAD.indexOf(k);
  const idx = {}; v.forEach((r, i) => { if (r[col('状態')] === ON) idx[mbase_(r[col('マシンNo')])] = i; });
  const items = enrich_((p.items || []).map(x => x.mno));
  const add = []; let moved = 0, same = 0;
  items.forEach((x, k) => {
    const src = p.items[k] || {};
    const b = mbase_(x.mno), i = idx[b];
    if (i != null && i >= 0) {
      const r = v[i];
      if (String(r[col('担当者番号')]) === String(p.tan) && String(r[col('段')]) === String(p.dan || '')) { same++; return; }
      const row = i + 2;
      sh.getRange(row, col('担当者番号') + 1, 1, 2).setValues([[p.tan, p.name || '']]);
      sh.getRange(row, col('段') + 1).setValue(p.dan || '');
      sh.getRange(row, col('更新日時') + 1).setValue(t);
      moved++; return;
    }
    if (i === -1) return;   // 同じ写真の中で2回読んだもの
    idx[b] = -1;
    add.push([t, p.tan, p.name || '', p.dan || '', x.mno, x.kata, x.cust, x.day, ON, '', src.how || '', src.photo || p.photo || '', x.ltan, t,
              x.code, x.ntan, x.nname, x.asst, x.sort, x.memo]);
  });
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, HEAD.length).setValues(add);
  if (p.tan) saveTan_(p.tan, p.name);
  return { added: add.length, moved: moved, same: same, items: items };
}
function markOut_(mnos) {
  const sh = sheet_('棚在庫'), v = rows_(), t = now_();
  const col = k => HEAD.indexOf(k), want = {}, exact = {};
  (mnos || []).forEach(m => { exact[String(m)] = 1; if (!/^伝票写真/.test(m)) want[mbase_(m)] = 1; });
  let n = 0;
  v.forEach((r, i) => {
    const m = String(r[col('マシンNo')]);
    if (r[col('状態')] === ON && (exact[m] || (!/^伝票写真/.test(m) && want[mbase_(m)]))) {
      sh.getRange(i + 2, col('状態') + 1, 1, 2).setValues([[OUT, t]]);
      sh.getRange(i + 2, col('更新日時') + 1).setValue(t);
      n++;
    }
  });
  return n;
}
function saveTan_(tan, name) {
  const sh = sheet_('担当者'), n = sh.getLastRow();
  const v = n < 2 ? [] : sh.getRange(2, 1, n - 1, 2).getValues();
  const i = v.findIndex(r => String(r[0]) === String(tan));
  // 名前が来なかったときは、担当替え表の新担当者名を使う
  if (!name) { const M = master_(); Object.keys(M.byCode).some(k => M.byCode[k].some(x => { if (x.tan === num_(tan) && x.name) { name = x.name; return true; } return false; })); }
  if (i < 0) sh.appendRow([tan, name || '', '', '']);
  else if (name && String(v[i][1]) !== String(name)) sh.getRange(i + 2, 2).setValue(name);
}
function tanList_() {
  const sh = sheet_('担当者'), n = sh.getLastRow();
  return n < 2 ? [] : sh.getRange(2, 1, n - 1, 3).getValues().map(r => ({ tan: String(r[0]), name: String(r[1]), tana3d: String(r[2]) }));
}
function listOn_(tan) {
  const col = k => HEAD.indexOf(k);
  return rows_().filter(r => r[col('状態')] === ON && (!tan || String(r[col('担当者番号')]) === String(tan)))
    .map(r => ({ how: String(r[col('読み方')]), photo: String(r[col('写真')]), tan: String(r[col('担当者番号')]), name: String(r[col('担当者名')]), dan: String(r[col('段')]), mno: String(r[col('マシンNo')]),
      kata: String(r[col('形名')]), cust: String(r[col('得意先名')]), day: String(r[col('出荷日')]), at: String(r[col('更新日時')] || r[col('登録日時')]), ltan: String(r[col('台帳の担当者')]),
      code: String(r[col('得意先コード')]), ntan: String(r[col('今の担当者番号')]), nname: String(r[col('今の担当者名')]), asst: String(r[col('アシスタント')]),
      sort: String(r[col('仕分処理')]), memo: String(r[col('備考')]) }));
}

// 読めない伝票は、写真のまま1行にする（マシンNo欄は「伝票写真-日時」）
function savePhotoRow_(p) {
  fixHead_();
  const sh = sheet_('棚在庫'), t = now_();
  const url = savePhoto_(p.data, p.tan, p.dan);
  const id = '伝票写真-' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd-HHmmss');
  sh.appendRow([t, p.tan, p.name || '', p.dan || '', id, '（伝票写真）', p.memo || '', '', ON, '', '伝票写真', url, '', t, '', '', '', '', '', '']);
  if (p.tan) saveTan_(p.tan, p.name);
  return { id: id, photo: url };
}

// 今までの行（第1版で記録した分）に、得意先コード・今の担当者・アシスタント・仕分処理・備考を入れる。1回だけ実行
function fillOldRows() {
  fixHead_();
  CacheService.getScriptCache().remove('MASTER');
  const sh = sheet_('棚在庫'), v = rows_(), col = k => HEAD.indexOf(k);
  let n = 0;
  v.forEach((r, i) => {
    const m = String(r[col('マシンNo')]);
    if (!m || /^伝票写真/.test(m)) return;
    const x = enrich_([m])[0];
    sh.getRange(i + 2, col('得意先コード') + 1, 1, 6).setValues([[x.code, x.ntan, x.nname, x.asst, x.sort, x.memo]]);
    n++;
  });
  Logger.log('入れ直した行：' + n);
}

/* ---------- 移送リスト（会社から毎朝届くPDF。翌日出荷予定フォルダ） ---------- */
const ISO_FOLDER_ID = '1H-hwqGofmypj7dFUnN0SREipS8mZTDhX';   // 翌日出荷予定
const ISO_RE = /^移送リスト_\((\d{6})\).*\.pdf$/i;
const ISO_HEAD = ['移送日', 'マシンNo', '仕分処理', '出荷日', 'オーダNo', '担当者', '送先', '得意先名', '客先注番', '数量', '形名コード', '標準品', '特殊品', '特殊仕様', '運送会社', '配達担当者', '元ファイル', '読んだ日時'];
function isoFiles_() {
  const it = DriveApp.getFolderById(ISO_FOLDER_ID).getFiles(), a = [];
  while (it.hasNext()) {
    const f = it.next(), m = f.getName().match(ISO_RE);
    if (m) a.push({ id: f.getId(), name: f.getName(), day: '20' + m[1], at: f.getLastUpdated().getTime() });
  }
  // 同じ日のコピーは新しい方だけ
  const by = {};
  a.forEach(x => { if (!by[x.day] || by[x.day].at < x.at) by[x.day] = x; });
  return Object.values(by).sort((x, y) => y.day.localeCompare(x.day)).slice(0, 20);
}
function isoPdf_(id) {
  const f = DriveApp.getFileById(id), ps = f.getParents();
  let inFolder = false;
  while (ps.hasNext()) if (ps.next().getId() === ISO_FOLDER_ID) inFolder = true;
  if (!inFolder || !ISO_RE.test(f.getName())) throw new Error('移送リストのPDFではありません');
  return { name: f.getName(), data: Utilities.base64Encode(f.getBlob().getBytes()) };
}
function isoSave_(p) {
  const ss = book_();
  const sh = ss.getSheetByName('移送リスト') || (function () {
    const t = ss.insertSheet('移送リスト');
    t.getRange(1, 1, 1, ISO_HEAD.length).setValues([ISO_HEAD]).setFontWeight('bold').setBackground('#1d2140').setFontColor('#f2c94c');
    t.setFrozenRows(1); return t;
  })();
  const day = String(p.day || ''), rows = p.rows || [];
  if (!/^\d{8}$/.test(day)) throw new Error('移送日がありません');
  // その日の分はいったん消して入れ直す（読み直したとき二重にならないように）
  const last = sh.getLastRow();
  if (last > 1) {
    const v = sh.getRange(2, 1, last - 1, 1).getDisplayValues();
    for (let i = v.length - 1; i >= 0; i--) if (v[i][0] === day) sh.deleteRow(i + 2);
  }
  if (rows.length) {
    const t = now_();
    const out = rows.map(r => [day].concat(ISO_HEAD.slice(1, -2).map(k => String(r[k] == null ? '' : r[k]))).concat([p.name || '', t]));
    sh.getRange(sh.getLastRow() + 1, 1, out.length, ISO_HEAD.length).setNumberFormat('@').setValues(out);
  }
  return { n: rows.length };
}
// 貼り替えたあと1回だけ実行：翌日出荷予定フォルダの移送リストが見えるか確かめる
function testIso() {
  const f = isoFiles_();
  Logger.log('移送リスト：' + f.length + '件' + (f.length ? '（最新 ' + f[0].name + '）' : '（翌日出荷予定フォルダに見つかりません）'));
}

/* ---------- 入口 ---------- */
function doGet(e) {
  try {
    const q = e.parameter || {};
    if ((q.key || '') !== KEY) return out_({ ok: false, error: '合言葉が違います' });
    if (q.action === 'list') return out_({ ok: true, rows: listOn_(q.tan || ''), tans: tanList_() });
    if (q.action === 'isolist') return out_({ ok: true, files: isoFiles_() });          // 移送リストPDFの一覧（翌日出荷予定フォルダ）
    if (q.action === 'isopdf') return out_(Object.assign({ ok: true }, isoPdf_(q.id))); // 移送リストPDFの中身
    return out_({ ok: true, book: book_().getUrl(), tans: tanList_() });
  } catch (err) { return out_({ ok: false, error: String(err && err.message || err) }); }
}
function doPost(e) {
  try {
    const p = JSON.parse(e.postData.contents);
    if (p.key !== KEY) return out_({ ok: false, error: '合言葉が違います' });
    if (p.action === 'ocr') {
      const codes = ocr_(p.data);
      const photo = p.keepPhoto ? savePhoto_(p.data, p.tan, p.dan) : '';
      return out_({ ok: true, items: enrich_(codes), photo: photo });
    }
    if (p.action === 'keep') return out_({ ok: true, photo: savePhoto_(p.data, p.tan, p.dan) });   // 写真だけ残す（入荷品カメラ・移送品あんないの「棚に置く」）
    if (p.action === 'save') return out_(Object.assign({ ok: true }, saveItems_(p)));
    if (p.action === 'photo') return out_(Object.assign({ ok: true }, savePhotoRow_(p)));
    if (p.action === 'out') return out_({ ok: true, n: markOut_(p.mnos) });
    if (p.action === 'info') return out_({ ok: true, items: enrich_(p.mnos || []) });
    if (p.action === 'isosave') return out_(Object.assign({ ok: true }, isoSave_(p)));   // 読んだ移送リストを「移送リスト」タブに残す
    return out_({ ok: false, error: '知らない操作です' });
  } catch (err) { return out_({ ok: false, error: String(err && err.message || err) }); }
}
