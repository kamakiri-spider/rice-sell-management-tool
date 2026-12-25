/**
 * 田んぼの諸経費帳（Google Apps Script 版）
 * 写真は自分の Google ドライブに、帳簿は自分のスプレッドシートに入ります。
 * 最初に setup を1回実行してください。手順は README を見てください。
 */
const CATS = ['種苗費', '肥料費', '農薬・衛生費', '諸材料費', '農具費', '修繕費', '動力光熱費', '作業用衣料費', '荷造運賃手数料', '雇人費', '地代・賃借料', '土地改良費', '農業共済掛金', '租税公課', '減価償却費', '利子割引料', '雑費'];
const DATA = 'データ（さわらない）', PAYS = '精算データ（さわらない）';

/* ===== 最初に1回だけ実行する ===== */
function setup() {
  ownerOnly_();
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('ss')) {
    const folder = DriveApp.createFolder('田んぼの諸経費帳');
    const ss = SpreadsheetApp.create('田んぼの諸経費帳');
    DriveApp.getFileById(ss.getId()).moveTo(folder);
    const photos = folder.createFolder('領収書の写真');
    ss.getSheets()[0].setName('リンク');
    ss.insertSheet(DATA).getRange(1, 1, 1, 2).setValues([['id', '内容']]);
    p.setProperties({ ss: ss.getId(), photos: photos.getId(), rev: '1', conf: JSON.stringify({ a: '持ち主', b: '相手', share: 50 }) });
  }
  if (!p.getProperty('ka')) renewLinks();
  Logger.log('準備ができました。スプレッドシートを開いてください： ' + SpreadsheetApp.openById(p.getProperty('ss')).getUrl());
}

/* 名前の最後に _ が付かない関数は画面側から呼べてしまうので、本人以外は止める */
function ownerOnly_() {
  const me = Session.getActiveUser().getEmail();
  if (!me || me !== Session.getEffectiveUser().getEmail()) throw new Error('NOAUTH');
}

/* リンクが他人に知られたときに実行すると、古いリンクが使えなくなる */
function renewLinks() {
  ownerOnly_();
  const p = PropertiesService.getScriptProperties();
  const key = () => (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  const ka = key(), kb = key();
  p.setProperties({ ka: ka, kb: kb });
  const s = SpreadsheetApp.openById(p.getProperty('ss')).getSheetByName('リンク');
  const f = k => '=IF($B$1="","B1にURLを貼ると出ます",TRIM($B$1)&"?k=' + k + '")';
  s.getRange('A1:A5').setValues([['ウェブアプリのURLを右に貼る →'], [''], ['あなた用のリンク'], ['もう一人用のリンク'], ['※このリンクを知っている人は誰でも帳簿を開けます。二人以外に送らないでください。']]);
  s.getRange('B3').setFormula(f(ka));
  s.getRange('B4').setFormula(f(kb));
  s.setColumnWidth(1, 240).setColumnWidth(2, 700);
}

/* ===== 画面を返す ===== */
function doGet(e) {
  const k = String((e && e.parameter && e.parameter.k) || ''), who = whoIs_(k);
  if (!who) return ContentService.createTextOutput('このリンクでは開けません。専用のリンクをもう一度確認してください。');
  const html = pageHtml_().replace('"__KEY__"', JSON.stringify(k)).replace('"__ME__"', JSON.stringify(who));
  return HtmlService.createHtmlOutput(html).setTitle('田んぼの諸経費帳').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
function whoIs_(k) {
  const p = PropertiesService.getScriptProperties();
  if (!k || k.length < 32) return '';
  return k === p.getProperty('ka') ? 'a' : k === p.getProperty('kb') ? 'b' : '';
}

/* ===== 画面からの呼び出しは、すべてここを通る ===== */
function api(k, op, arg) {
  const me = whoIs_(k);
  if (!me) throw new Error('NOAUTH');
  const fn = { list: opList_, add: opAdd_, read: opRead_, patch: opPatch_, del: opDel_, conf: opConf_, photo: opPhoto_, ledger: opLedger_, text: opText_, payAdd: opPayAdd_, payDel: opPayDel_ };
  if (!Object.prototype.hasOwnProperty.call(fn, op)) throw new Error('NOOP');
  return JSON.stringify(fn[op](arg || {}, me));
}

/* ---- 保存場所 ---- */
const prop_ = k => PropertiesService.getScriptProperties().getProperty(k);
const book_ = () => SpreadsheetApp.openById(prop_('ss'));
function locked_(f) {
  const l = LockService.getScriptLock(); l.waitLock(25000);
  try { const r = f(); SpreadsheetApp.flush(); PropertiesService.getScriptProperties().setProperty('rev', String(Number(prop_('rev')) + 1)); return r; } finally { l.releaseLock(); }
}
function allRows_(name) {
  const s = book_().getSheetByName(name || DATA); if (!s) return [];
  const n = s.getLastRow();
  if (n < 2) return [];
  return s.getRange(2, 1, n - 1, 2).getValues().map((v, i) => { try { return { at: i + 2, id: String(v[0]), r: JSON.parse(v[1]) }; } catch (e) { return null; } }).filter(Boolean);
}
const find_ = id => { const x = allRows_().find(x => x.id === id); if (!x) throw new Error('GONE'); return x; };
const put_ = (at, id, r) => book_().getSheetByName(DATA).getRange(at, 1, 1, 2).setValues([[id, JSON.stringify(r)]]);

/* 画面から届いた内容を、決まった形だけに整える */
function clean_(d) {
  const o = {}, str = (v, n) => String(v == null ? '' : v).slice(0, n);
  if ('date' in d) o.date = validDate_(d.date) ? d.date : '';
  if ('store' in d) o.store = str(d.store, 100);
  if ('memo' in d) o.memo = str(d.memo, 500);
  if ('payer' in d) o.payer = d.payer === 'b' ? 'b' : 'a';
  if ('off' in d) o.off = !!d.off;
  if ('ok' in d) o.ok = !!d.ok;
  if ('status' in d) o.status = ['done', 'reading', 'error'].indexOf(d.status) >= 0 ? d.status : 'done';
  if ('readAt' in d) o.readAt = Number(d.readAt) || 0;
  if ('err' in d) o.err = str(d.err, 200);
  if (Array.isArray(d.check)) o.check = d.check.slice(0, 8).map(x => str(x, 200));
  if (Array.isArray(d.items)) o.items = d.items.slice(0, 80).map(i => ({ name: str(i.name, 120), amount: Math.round(Number(i.amount)) || 0, cat: CATS.indexOf(i.cat) >= 0 ? i.cat : '雑費', off: !!i.off, who: i.who === 'a' || i.who === 'b' ? i.who : 'both', ...(i.rest ? { rest: true } : {}) }));
  if ('text' in d) o.text = str(d.text, 6000);
  return o;
}

/* 読み取った元の文字は長いので、ふだんは画面に送らない */
const show_ = (id, r) => { const o = Object.assign({}, r, { id: id }); delete o.text; return o; };
function opText_(a) { return { text: find_(String(a.id)).r.text || '' }; }

function opList_(a) {
  const rev = prop_('rev');
  if (a.rev === rev) return { same: true };
  return { rev: rev, conf: JSON.parse(prop_('conf')), rows: allRows_().map(x => show_(x.id, x.r)), pays: allRows_(PAYS).map(x => Object.assign(x.r, { id: x.id })) };
}
/* 二人の間で実際に払ったお金の記録。year は何年分の精算か（翌年1月に払っても前の年の分にできる） */
function opPayAdd_(a, me) {     // 払った本人だけが記録できる。誰が払ったかは、画面ではなくリンクの鍵で決める
  const p = { year: Math.round(Number(a.year)), date: validDate_(a.date) ? a.date : '', from: me, amount: Math.round(Number(a.amount)), created: Date.now() };
  if (!(p.year > 2000 && p.year < 2100) || !p.date || !(p.amount > 0 && p.amount < 1e9)) throw new Error('BADPAY');
  const id = Utilities.getUuid();
  return locked_(() => {
    const ss = book_(); let s = ss.getSheetByName(PAYS);
    if (!s) { s = ss.insertSheet(PAYS); s.getRange(1, 1, 1, 2).setValues([['id', '内容']]); }
    s.getRange(s.getLastRow() + 1, 1, 1, 2).setValues([[id, JSON.stringify(p)]]);
    return Object.assign({ id: id }, p);
  });
}
function opPayDel_(a, me) {
  return locked_(() => { const x = allRows_(PAYS).find(x => x.id === String(a.id)); if (x && x.r.from !== me) throw new Error('NOTYOURS'); if (x) book_().getSheetByName(PAYS).deleteRow(x.at); return {}; });
}
function opAdd_(a, me) {
  const id = Utilities.getUuid(); let photo = '';
  if (a.photo) {
    const name = '領収書_' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmmss') + '_' + id.slice(0, 4) + '.jpg';
    photo = DriveApp.getFolderById(prop_('photos')).createFile(Utilities.newBlob(Utilities.base64Decode(a.photo), 'image/jpeg', name)).getId();
  }
  const r = Object.assign({ date: '', store: '', memo: '', payer: me, items: [], off: false, ok: false, check: [], err: '', status: 'done' }, clean_(a.data || {}), { payer: me, photo: photo, created: Date.now() });
  if (photo) { r.status = 'reading'; r.readAt = Date.now(); }
  locked_(() => put_(book_().getSheetByName(DATA).getLastRow() + 1, id, r));
  return Object.assign({ id: id }, r);
}
/* 直す・除外する・消す・読み直すのは、その領収書を払った本人だけ。相手は見るだけ */
function mine_(r, me) { if ((r.payer === 'b' ? 'b' : 'a') !== me) throw new Error('NOTYOURS'); }
function opPatch_(a, me, inner) {
  return locked_(() => {
    const x = find_(String(a.id)), d = clean_(a.data || {});
    if (!inner) mine_(x.r, me);
    const r = Object.assign(x.r, d); put_(x.at, x.id, r); return show_(x.id, r); });
}
function opDel_(a, me) {
  return locked_(() => {
    const x = allRows_().find(x => x.id === String(a.id)); if (!x) return {};
    mine_(x.r, me);
    book_().getSheetByName(DATA).deleteRow(x.at);
    if (x.r.photo) try { DriveApp.getFileById(x.r.photo).setTrashed(true); } catch (e) { }
    return {};
  });
}
function opConf_(a) {
  const c = { a: String(a.a || '').trim().slice(0, 20) || '持ち主', b: String(a.b || '').trim().slice(0, 20) || '相手', share: Math.min(100, Math.max(0, Math.round(Number(a.share)) || 0)) };
  return locked_(() => { PropertiesService.getScriptProperties().setProperty('conf', JSON.stringify(c)); return c; });
}
function opPhoto_(a) {
  const x = find_(String(a.id)); if (!x.r.photo) return {};
  return { b64: Utilities.base64Encode(DriveApp.getFileById(x.r.photo).getBlob().getBytes()) };
}

/* ---- 読み取り：Google ドライブの文字認識 → 決まりにそって整理 ---- */
function opRead_(a, me) {
  const id = String(a.id), x = find_(id); let got;
  mine_(x.r, me);
  try {
    const text = ocr_(DriveApp.getFileById(x.r.photo).getBlob());
    if (text.replace(/\s/g, '').length < 6) got = { status: 'error', err: '文字を読み取れませんでした。明るい所で撮り直すか、内容を入力してください。' };
    else got = parseReceipt_(text, allRows_().filter(y => !y.r.off).map(y => y.r), new Date());
    got.text = text;
  } catch (e) {
    console.error(e);
    got = { status: 'error', err: /Drive is not defined|has not been used|disabled/.test(String(e)) ? 'Drive API が追加されていません。手順の「サービスを追加」を確認してください。' : '読み取れませんでした。時間をおいてもう一度読み取るか、内容を入力してください。' };
  }
  return opPatch_({ id: id, data: got }, me, true);
}
function ocr_(blob) {
  const f = Drive.Files.create({ name: '読み取り用（自動で消えます）', mimeType: 'application/vnd.google-apps.document' }, blob, { ocrLanguage: 'ja' });
  try { return DocumentApp.openById(f.id).getBody().getText(); } finally { DriveApp.getFileById(f.id).setTrashed(true); }
}

function validDate_(s) {
  if (!/^\d{4}-\d\d-\d\d$/.test(String(s || ''))) return false;
  const d = new Date(s + 'T00:00:00Z'); return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const RULES = [
  ['種苗費', /苗(?!箱|土)|種もみ|種籾|種子|もみ種/],
  ['農薬・衛生費', /農薬|除草|殺虫|殺菌|粒剤|乳剤|水和剤|フロアブル|ジャンボ剤|ラウンドアップ|バスタ|消毒|忌避|展着/],
  ['肥料費', /肥料|化成|一発|尿素|硫安|石灰|堆肥|ケイカル|ようりん|熔リン|追肥|元肥|基肥|鶏糞|牛糞/],
  ['動力光熱費', /軽油|ガソリン|レギュラー|ハイオク|灯油|混合油|[24]サイクル|給油|電気料|電気代|電力|水道|オイル(?!.*交換)/],
  ['修繕費', /修理|修繕|交換|整備|点検|部品|工賃|ベルト|パッキン|タイヤ|プラグ|フィルター|車検/],
  ['作業用衣料費', /長靴|地下足袋|手袋|軍手|作業着|作業服|合羽|カッパ|雨衣|帽子|田植え?靴/],
  ['荷造運賃手数料', /米袋|送料|運賃|宅配|宅急便|飛脚|ゆうパック|ダンボール|段ボール|梱包|切手|手数料/],
  ['土地改良費', /水利|土地改良|用水|賦課金/],
  ['農業共済掛金', /共済/],
  ['地代・賃借料', /リース|レンタル|賃借|地代|小作|使用料|ライスセンター|乾燥調製/],
  ['租税公課', /固定資産税|自動車税|印紙|証紙|軽自動車税/],
  ['雇人費', /日当|アルバイト|賃金|人夫/],
  ['利子割引料', /利息|利子/],
  ['減価償却費', /トラクター|コンバイン|田植機|乾燥機|籾摺機/],
  ['諸材料費', /ホース|マックスフロー|サクション|継手|バルブ|育苗|培土|床土|マルチ|ビニール|シート|ロープ|ひも|紐|ネット|支柱|針金|波板|あぜ|畦|塩ビ|杭|テープ|ハウス/],
  ['農具費', /鎌|スコップ|シャベル|鍬|くわ|レーキ|刈払|草刈|噴霧|チップソー|工具|ドライバー|レンチ|ペンチ|ドリル|バケツ|一輪車|コンテナ|[ポボ]ンプ/]
];
const FOOD = /弁当|おにぎり|パン(?!ク|チ|フ)|お茶|コーヒー|ビール|菓子|アイス|牛乳|惣菜|たばこ|ジュース|洗剤|シャンプー/;

/* 文字の並びから、日付・支払先・合計・品目を取り出す */
function parseReceipt_(text, past, now) {
  const check = [], L = String(text).normalize('NFKC').replace(/[−―‐]/g, '-').replace(/[\\￥]/g, '¥')
    .replace(/(合|小|総|領|釣)[ \u3000]+(計|収|銭)/g, '$1$2').replace(/(\d)[ \t]*,[ \t]*(\d{3})(?!\d)/g, '$1,$2')
    .replace(/(^|[ \t])[Y半羊][ \t]*(?=\d{1,3}(?:[ \t]*[,.][ \t]*\d{3}|[ \t]*$))/gm, '$1¥').replace(/(¥[ \t]*\d{1,3})[ \t]*\.[ \t]*(\d{3})(?!\d)/g, '$1,$2').replace(/[▲△]\s*(?=¥?\d)/g, '-')
    .split(/[\r\n]+/).map(s => s.replace(/[ \t]+/g, ' ').trim()).map(s => s.replace(/^\d{6,}(?=\s|$)/, '').trim()).filter(Boolean);     // 行の頭の商品番号は使わない

  // ¥付きの金額が並ぶレシートでは、¥もカンマもない数字（商品番号・型番・部門番号）を金額とみなさない
  const yenDoc = L.filter(s => /¥\s*\d/.test(s)).length >= 2;
  // 金額：¥・カンマ・円が付くものは確か、数字だけのものは弱い手がかり
  const amounts = s => { const o = [], re = /(-?)\s*(¥?)\s*(-?)(\d{1,3}(?:,\d{3})+|\d+)(?![\d.]*%)\s*(円|点|個|本|枚|袋|kg|g|L|ml|cm|mm|m)?/gi; let m;
    while ((m = re.exec(s))) { if (m[5] && m[5] !== '円') continue; const st = !!(m[2] || m[5] || m[4].indexOf(',') > 0);
      const at = m.index + m[0].search(/\S/), neg = m[1] || m[3];
      if (!st && (yenDoc && !neg || m[4].length > 6 || /[^\s(:]/.test(s.charAt(at - 1)))) continue; const n = Number(m[4].replace(/,/g, '')) * (m[1] || m[3] ? -1 : 1); o.push({ n: n, strong: st, i: m.index }); } return o; };
  const last = s => { const a = amounts(s), st = a.filter(x => x.strong); return st.length ? st[st.length - 1].n : a.length ? a[a.length - 1].n : null; };
  const only = s => /^-?\s*¥?\s*-?(\d{1,3}(,\d{3})+|\d{2,6})\s*(円|-)?\s*[※*軽内外込非A-Z)]{0,2}$/.test(s) && amounts(s).length === 1;
  let cols = null;
  const label = (re, no) => { for (let i = 0; i < L.length; i++) { const m = L[i].match(re); if (!m || (no && no.test(L[i]))) continue;
      const t = L[i].slice(m.index + m[0].length), v = last(t); if (v !== null) return v;
      for (let j = i + 1; j < Math.min(L.length, i + 3); j++) if (only(L[j])) {
        const run = []; for (let q = j; q < L.length && only(L[q]); q++) run.push(last(L[q]));
        if (run.length === 1) return run[0];
        // 金額だけが別の列にまとまって読まれたとき：前の行の和になっている金額を合計とみなす
        let acc = 0; for (let q = 0; q < run.length; q++) { if (q > 1 && run[q] === acc) { cols = run.slice(0, q); return run[q]; } acc += run[q]; }
        if (run.every(v => v === run[0])) return run[0];
        check.push('金額の並びがはっきりしません。合計を確認してください。'); return Math.max.apply(null, run);
      } } return null; };

  /* 日付 */
  let date = ''; const pad = n => ('0' + n).slice(-2), y0 = now.getFullYear();
  for (const pass of [0, 1]) for (const s of L) {
    if (date || (!pass && /期限|有効|まで|発行予定/.test(s))) continue;
    let m, y, r = s.replace(/\s*([年月.\/-])\s*/g, '$1');
    if ((m = r.match(/(?:令和|R)(元|\d{1,2})[年.\/-](\d{1,2})[月.\/-](\d{1,2})/i))) y = 2018 + (m[1] === '元' ? 1 : +m[1]);
    else if ((m = r.match(/(20\d\d)[年.\/-](\d{1,2})[月.\/-](\d{1,2})/))) y = +m[1];
    else if ((m = r.match(/(?:^|[^\d])(\d\d)[年.\/](\d{1,2})[月.\/](\d{1,2})(?!\d)/))) { y = +m[1]; y = Math.abs(2000 + y - y0) <= 1 ? 2000 + y : 2018 + y; }
    else continue;
    const d = y + '-' + pad(m[2]) + '-' + pad(m[3]); if (validDate_(d)) date = d;
  }
  if (date) { const t = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy-MM-dd'); if (date > t || +date.slice(0, 4) < y0 - 1) check.push('日付の年月が正しいか確認してください。'); }

  /* 合計 */
  const NG = /小計|対象|消費税|内税|外税|点数|預|釣|ポイント/;
  let total = label(/(?:ご?請求|領収|お?支払い?|お買上げ?)(?:合計|金額|額)|総合計|税込合計|合計金額|総額/, NG);
  if (total === null) total = label(/合計|お買上げ?計/, NG);
  const paid = label(/お?預り?(?:金額|金|合計|計)?/), change = label(/お?釣(?:り|銭)?/);
  if (paid !== null && change !== null && paid - change > 0) {
    if (total === null) total = paid - change; else if (total !== paid - change) check.push('合計と、お預り・お釣りの計算が合いません。金額を確認してください。');
  }
  if (total === null) {        // 金額だけの列の中で、前の並びの和になっているものを合計とみなす
    let len = 0; for (let i = 0; i < L.length; i++) for (let j = i, t = 0; j < L.length && only(L[j]); j++) { if (j - i > 1 && last(L[j]) === t && j - i > len) { total = t; len = j - i; } t += last(L[j]); }
  }
  if (total === null) { const s = L.find(s => /^(?:領収(?:書|証)|金額|金)?\s*[:：]?\s*¥?\s*\d{1,3}(?:,\d{3})+\s*(?:円|-|也|※)/.test(s) || /^金\s*¥?\s*[\d,]+/.test(s)); if (s) total = last(s); }
  if (total === null) { const v = []; L.forEach(s => { if (!/預|釣|残高|限度|ポイント|TEL|電話/i.test(s)) amounts(s).forEach(x => x.strong && v.push(x.n)); });
    if (v.length) { total = Math.max.apply(null, v); check.push('「合計」の文字が見つからず、一番大きい金額を入れました。'); } }

  /* 支払先 */
  const noise = /電話|TEL|FAX|〒|登録番号|T\d{10,}|レジ|担当|責任|伝票|領収|レシート|請求書|納品|明細|但し?|様$|御中|ポイント|カード|クレジット|会員|承認|営業時間|ありがと|毎度|またの|^No|^担|番号|\d:\d\d|消費税|内税|外税|税率|税額|対象|印紙|取引|端末|http|www/i;
  const shop = /株式会社|有限会社|\((株|有)\)|合同会社|農業協同組合|農協|^JA|土地改良区|商店|商会|センター|ホームセンター|コメリ|コーナン|ナフコ|カインズ|DCM|ダイキ|ワークマン|クボタ|ヤンマー|ヰセキ|イセキ|三菱マヒンドラ|エネオス|ENEOS|出光|コスモ|郵便局|石油|(支|本|営業)店$|^.{2,15}店$/i;
  const isAddr = s => /[都道府県].*[市郡区町村]|\d+番地|丁目|\d+-\d+-\d+/.test(s), isDate = s => /\d{1,4}[年.\/-]\d{1,2}[月.\/-]\d{1,2}/.test(s.replace(/\s/g, ''));
  const okS = s => !/様|御中|登録番号|ありがと|https?:|¥/.test(s) && !isAddr(s) && !isDate(s) && s.length <= 40;
  let store = L.slice(0, 15).find(s => /.{3,}店$/.test(s) && okS(s) && !noise.test(s)) || L.find(s => shop.test(s) && okS(s)) || L.slice(0, 5).find(s => okS(s) && !noise.test(s) && /[^\d\s\-*=.,#]{2}/.test(s) && !amounts(s).some(a => a.strong)) || '';
  store = store.replace(/\s*(TEL|電話).*$/i, '').trim();
  if (!store) check.push('支払先が読み取れませんでした。');

  /* 品目：合計より上にある「名前と金額」 */
  let end = L.findIndex(s => /小計|合計|お買上げ?計|ご?請求(金額|額)/.test(s)); if (end < 0) end = L.length;
  const promo = /クーポン|ご利用|いただ|全品|お得|キャンペーン|セール|ください|下さい|ございま|お待ち|お越し|\d倍|ポイント/, dept = s => s.replace(/^\d{2,3}\s+(?=[^\d\s¥,.-])/, '');
  let its = [], names = [], run = [], unp = [], all = [];
  const settle = () => { if (!run.length) return; const k = Math.min(run.length, names.length), n = names.slice(names.length - k);
    n.forEach((x, i) => add(x, run[i])); unp = unp.concat(names.slice(0, names.length - k)); names = []; run = []; };
  const add = (n, v) => { if (/値引|割引|クーポン/.test(n) || v < 0) { if (its.length) its[its.length - 1].amount -= Math.abs(v); } else its.push({ name: n, amount: v }); };
  for (const s0 of L.slice(0, end)) {
    const s = dept(s0).replace(/(?:@|単価?)\s*¥?\s*[\d,.]+/g, '').trim(); if (!s) continue;     // 単価は品目の金額ではない
    if (only(s)) { run.push(last(s)); continue; }
    settle();
    if (isDate(s) || isAddr(s) || /TEL|電話|レジ|〒|登録番号|^担|^\d+-\d+$|^\d+:\d\d/i.test(s)) { names = []; unp = []; if (!its.length) all = []; continue; }   // ここまでは店の案内なので品目ではない
    if (s === store || noise.test(s) || promo.test(s) && !amounts(s).length || shop.test(s) && !/\d$/.test(s)) continue;
    const a = amounts(s), z = a[a.length - 1], tail = z && /^-?\s*¥?\s*-?[\d,]+\s*(円|-)?\s*[※*軽内外込非A-Z]{0,2}$/.test(s.slice(z.i).trim()), n = s.slice(0, z ? z.i : 0).replace(/^[\d\s*※#.-]{4,}/, '').replace(/[@¥]?\s*[\d,]+\s*(円|個|点|本|袋)?\s*[x×X*]\s*[\d,]*\s*(個|点|本|袋)?\s*$/, '').replace(/[\s¥×@:.-]+$/, '').trim();
    if (tail && (z.strong || Math.abs(z.n) >= 10)) {
      if (/[^\d\s\-*=.,#()×xX@個点単価]{2}|[一-龥]/.test(n.replace(/[個点単価]/g, ''))) { all.push(n); add(n, z.n); }
      else if (names.length) add(names.pop(), z.n);
      continue;
    }
    if (/[^\d\s\-*=.,#()×xX@]{2}/.test(s) || /^[鎌鍬鋤鉈鋸紐縄網杭苗土]$/.test(s)) { const n = s.replace(/^[\d*※]{4,}\s*/, ''); names.push(n); all.push(n); }
  }
  if (!its.length && !run.length && cols && names.length === cols.length) run = cols;
  settle(); unp = unp.concat(names); its = its.filter(i => i.amount !== 0);

  const for1 = L.map(s => s.match(/但し?[、,:\s]*(.{2,40}?)\s*(?:代)?\s*(?:として|と\s*し|上記)/)).find(Boolean);
  const add_ = l => l.reduce((s, i) => s + i.amount, 0), n0 = check.length, sub = label(/小計/); check.length = n0;
  const fits = v => v === total || (sub !== null && v === sub), strongs = L.reduce((o, s) => o.concat(amounts(s).filter(x => x.strong).map(x => x.n)), []),
    taxed = v => { if (total === null) return false; const g = total - v; if (!g) return true; if (g < 0 || g > v * 0.101 + 2) return false;     // 税らしいという裏付けがあるときだけ
      return v === sub || [1.1, 1.08].some(t => Math.abs(total - v * t) <= its.length + 1) || strongs.indexOf(g) >= 0; };
  if (total !== null && !taxed(add_(its))) {
    // 名前と金額が別々のかたまりで読まれたとき：足すと合計になる金額の並びを探して、名前と順に組み合わせる
    const runs = []; let cur = []; L.concat('').forEach(s => { if (only(s)) cur.push(last(s)); else { if (cur.length > 1) runs.push(cur); cur = []; } });
    let best = null; runs.forEach(v => { for (let i = 0; i < v.length; i++) for (let j = i + 2, t = v[i] + v[i + 1]; j <= v.length; t += v[j++] || 0) if (fits(t) && j - i <= all.length && (!best || j - i > best.length)) best = v.slice(i, j); });
    if (best) { its = all.slice(-best.length).map((n, i) => ({ name: n, amount: best[i] })); if (all.length !== best.length) check.push('品目と金額の組み合わせを確認してください。'); }
    else if (its.length > 2 && its.length <= 40) {          // 単価などを品目と取り違えたとき：外すと合計に合う行を外す
      const t = add_(its), n = its.length; let drop = null;
      for (let i = 0; i < n && !drop; i++) if (fits(t - its[i].amount)) drop = [i];
      for (let i = 0; i < n && !drop; i++) for (let j = i + 1; j < n && !drop; j++) if (fits(t - its[i].amount - its[j].amount)) drop = [i, j];
      if (drop) { check.push('合計に合わない行を外しました：' + drop.map(i => its[i].name).join('、')); its = its.filter((x, i) => drop.indexOf(i) < 0); }
    }
  }
  const sum = add_(its); let gap = total === null ? 0 : total - sum;
  if (total === null && its.length) check.push('支払合計が読み取れませんでした。金額を確認してください。');
  if (its.length && gap > 0 && taxed(sum)) {     // 税抜で並んでいるレシート：税を各品目に割り振る
    let left = gap; its.forEach(i => { const t = Math.floor(gap * i.amount / sum); i.amount += t; left -= t; });
    its.reduce((m, i) => i.amount > m.amount ? i : m).amount += left; gap = 0;
  }
  if (for1 && (!its.length || gap < 0)) { its = [{ name: for1[1].trim(), amount: total || 0 }]; gap = 0; }
  if (gap || !its.length) {     // 合わなくても品目はまとめず、1つずつ並べる。足りない分は「残り」の行にする
    unp = unp.slice(-15); const one = unp.length === 1 && gap > 0 && its.length;     // 金額が読めなかった品目が1つだけなら、差額がその金額
    its = its.concat(unp.map(n => ({ name: n, amount: one ? gap : 0 })));
    its = its.map((x, i) => [all.indexOf(x.name), i, x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
    if (one) { check.push('「' + unp[0] + '」の金額が読めなかったため、合計との差額 ' + gap.toLocaleString('ja-JP') + '円を入れました。'); gap = 0; }
    if (one) { /* 入れ終わり */ }
    else if (its.length === 1 && !sum) its[0].amount = total || 0;
    else if (!its.length) { its = [{ name: '品目不明', amount: total || 0 }]; check.push('品目が読み取れませんでした。'); }
    else if (total !== null) { its.push({ name: '残り（まだ品目に分けていない分）', amount: total - sum, rest: true });
      check.push('金額が合わない品目があります。品目の金額を直すと「残り」が自動で減り、0になると消えます。'); }
  }
  if (total === null && !its[0].amount) check.push('金額が読み取れませんでした。');

  /* 科目と負担：前に同じ品目があれば、そのときの選び方にそろえる */
  past = past.slice().sort((a, b) => (b.created || 0) - (a.created || 0));
  const key = s => String(s).normalize('NFKC').replace(/\s/g, '');
  let food = false;
  its = its.map(i => {
    let hit = null; for (const r of past) { hit = (r.items || []).find(p => key(p.name) === key(i.name) && p.name !== '品目不明' && !p.off); if (hit) break; }
    if (!hit && FOOD.test(i.name)) food = true;
    let cat = hit ? hit.cat : (RULES.find(r => r[1].test(i.name)) || (its.length === 1 || i.rest ? RULES.find(r => r[1].test(L.slice(0, end).join(' '))) : null) || (/石油|エネオス|ENEOS|出光|コスモ/i.test(store) ? ['動力光熱費'] : ['雑費']))[0];
    if (!hit && cat === '農具費' && i.amount >= 100000) cat = '減価償却費';
    if (!hit && cat === '減価償却費' && i.amount < 100000) cat = '農具費';
    return { name: i.name, amount: i.amount, cat: cat, off: false, who: hit ? hit.who || 'both' : 'both', ...(i.rest ? { rest: true } : {}) };
  });
  if (food) check.push('農業用ではなさそうな品目があります。負担を変えるか、不要なら除外してください。');
  return { date: date, store: store, items: its, check: check, ok: false, status: 'done', err: '' };
}

/* ---- 1年分をスプレッドシートの表に書き出す ---- */
function opLedger_(a) {
  const y = Number(a.year); if (!(y > 2000 && y < 2100)) throw new Error('BADYEAR');
  const c = JSON.parse(prop_('conf')), nm = { a: c.a, b: c.b, both: '共同' }, rows = [], cat = {}; let owe = 0;
  const txt = s => { s = String(s || ''); return /^[=+\-@']/.test(s) ? "'" + s : s; };
  allRows_().map(x => x.r).filter(r => !r.off && r.status !== 'reading' && String(r.date || '').slice(0, 4) === String(y)).sort((p, q) => p.date < q.date ? -1 : p.date > q.date ? 1 : 0)
    .forEach(r => (r.items || []).filter(i => !i.off && !(i.rest && !i.amount)).forEach(i => {
      const n = Number(i.amount) || 0, pa = i.who === 'a' ? n : i.who === 'b' ? 0 : Math.round(n * c.share / 100);
      rows.push([r.date, txt(r.store), i.cat, txt(i.name), n, txt(nm[r.payer]), txt(nm[i.who] || '共同'), pa, n - pa, txt(r.memo)]);
      owe += r.payer === 'b' ? -pa : n - pa;
      const k = cat[i.cat] = cat[i.cat] || [0, 0, 0]; k[0] += n; k[1] += pa; k[2] += n - pa;
    }));
  locked_(() => {
    const ss = book_(), fill = (name, head, body) => { const s = ss.getSheetByName(name) || ss.insertSheet(name); s.clear(); const v = [head].concat(body); s.getRange(1, 1, v.length, head.length).setValues(v); s.setFrozenRows(1); s.getRange(1, 1, 1, head.length).setFontWeight('bold'); };
    fill(y + '年 明細', ['日付', '支払先', '科目', '品目', '金額（税込）', '払った人', '負担', txt(c.a + 'の負担'), txt(c.b + 'の負担'), 'メモ'], rows);
    const cs = CATS.filter(k => cat[k]).map(k => [k].concat(cat[k])), sum = [1, 2, 3].map(j => cs.reduce((s, r) => s + r[j], 0));
    fill(y + '年 科目別', ['科目', '合計', txt(c.a + 'の負担'), txt(c.b + 'の負担')], cs.concat([['合計'].concat(sum)]));
    const ps = allRows_(PAYS).map(x => x.r).filter(p => p.year === y).sort((p, q) => p.date < q.date ? -1 : 1), paid = ps.reduce((s, p) => s + (p.from === 'a' ? -p.amount : p.amount), 0);
    const way = d => d ? txt((d > 0 ? c.b : c.a) + 'から' + (d > 0 ? c.a : c.b) + 'へ') : 'なし';
    fill(y + '年 精算', ['日付', '内容', '金額'], ps.map(p => [p.date, way(p.from === 'a' ? -1 : 1), p.amount]).concat([['', '精算の総額：' + way(owe), Math.abs(owe)], ['', '残り：' + way(owe - paid), Math.abs(owe - paid)]]));
  });
  return { n: rows.length };
}

/* ===== 画面（自動で作られた部分） ===== */
function pageHtml_() {
  return [
    "<!DOCTYPE html>",
    "<html lang=\"ja\">",
    "<head>",
    "<meta charset=\"utf-8\">",
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">",
    "<title>田んぼの諸経費帳</title>",
    "<link rel=\"stylesheet\" href=\"https://fonts.googleapis.com/css2?family=Zen+Kaku+Gothic+New:wght@500;700;900&display=swap\">",
    "<style>",
    ":root{color-scheme:light dark;",
    "--bg:light-dark(#fff,#14190f);--ink:light-dark(#1b2a17,#f0eedd);--sub:light-dark(#5a6653,#a9b09c);--line:light-dark(#dfe2d6,#343c2b);",
    "--ho:light-dark(#f5c63c,#4a3c0c);--hoink:light-dark(#1b2a17,#fbe9ae);--bar:light-dark(#2f6b2c,#e2b737);--barbg:light-dark(#e3b22a,#5f4e14);",
    "--act:light-dark(#22541f,#8cc474);--actink:light-dark(#fff,#10190b);--red:light-dark(#b92f1f,#ff9684);--redbg:light-dark(#fdebe7,#3d1d17);--soft:light-dark(#f4f5ee,#20271a)}",
    ":root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}",
    "*{box-sizing:border-box;min-width:0;-webkit-tap-highlight-color:transparent}",
    "body{margin:0;background:var(--bg);color:var(--ink);font:500 16px/1.55 \"Zen Kaku Gothic New\",\"Hiragino Sans\",sans-serif;overflow-x:clip;font-feature-settings:\"palt\"}",
    "button,input,select,textarea{font:inherit;color:inherit}",
    "button{cursor:pointer;border:0;background:none;min-height:44px;padding:0 12px;border-radius:10px}",
    "input,select,textarea{width:100%;min-height:44px;padding:8px 10px;font-size:16px;background:var(--bg);border:1px solid var(--line);border-radius:10px}",
    ":focus-visible{outline:3px solid var(--red);outline-offset:2px}",
    ".w{max-width:760px;margin:0 auto;padding-inline:16px}",
    "header{background:var(--ho);color:var(--hoink);padding-block:10px 0}",
    ".top{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px}",
    "h1{font-size:18px;font-weight:700;margin:0;display:flex;align-items:center;gap:10px}h1 svg{width:38px;height:38px;border-radius:9px;flex:none}",
    ".yr{display:flex;align-items:center;margin-inline:-14px 0}",
    ".yr b{font-size:18px;font-weight:700}",
    ".yr button{font-size:24px;width:44px;padding:0}",
    "#sum{font-size:clamp(40px,12vw,56px);line-height:1.05;font-weight:900;font-variant-numeric:tabular-nums}",
    "#sub{font-size:14px;min-height:22px}",
    "#now{font-weight:700;font-size:18px;line-height:1.4;margin-top:4px}",
    ".vi{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 12px;padding:12px 0;border-bottom:1px solid var(--line);overflow-wrap:anywhere}.vi small{grid-column:1/-1;font-size:14px;color:var(--sub)}.vi.x b{text-decoration:line-through;color:var(--sub)}",
    ".ow{grid-column:1/-1;font-size:15px;font-weight:700;color:var(--act)}.ow:empty{display:none}.mt.ow{font-size:14px}",
    ".pays{background:var(--ho);color:var(--hoink);padding:12px 14px;border-radius:12px;font-weight:700;font-size:18px;line-height:1.4}.pays small{display:block;font-size:14px;font-weight:500}",
    ".payf{display:grid;gap:10px;background:var(--soft);padding:14px;border-radius:12px}.payf .hint{margin:0}.payf .ln{background:var(--bg)}",
    ".settle small{display:block;font-size:15px;font-weight:500}",
    ".pr{display:flex;justify-content:space-between;align-items:center;gap:8px;border-bottom:1px solid var(--line)}.pr span{padding:10px 0}.pr small{display:block;font-size:14px;color:var(--sub)}.pr button{color:var(--red);font-size:14px;padding:0 0 0 12px;flex:none}",
    "#months{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:3px;margin-top:10px}",
    "#months button{padding:0;border-radius:0;display:flex;flex-direction:column;justify-content:flex-end;height:112px;font-size:13px}",
    "#months i{display:block;background:var(--bar);border-radius:3px 3px 0 0}",
    "#months span{padding:3px 0 6px;text-align:center}",
    "#months [aria-pressed=true] span{background:var(--hoink);color:var(--ho);font-weight:700}",
    "nav{position:sticky;top:0;background:var(--bg);border-bottom:1px solid var(--line);z-index:5}",
    "nav .w{display:flex;gap:20px}",
    "nav button{padding:0;font-weight:700;color:var(--sub);border-radius:0;border-bottom:3px solid transparent;min-height:48px}",
    "nav [aria-selected=true]{color:var(--ink);border-color:var(--ink)}",
    "main{padding-block:14px 130px}",
    ".tools{display:grid;gap:10px}",
    ".chips{display:flex;gap:8px;flex-wrap:wrap}",
    ".chips button{border:1px solid var(--line);border-radius:22px;padding:0 14px;font-size:15px}",
    ".chips [aria-pressed=true]{background:var(--ink);color:var(--bg);border-color:var(--ink)}",
    "h2{font-size:20px;line-height:1.3;margin:32px 0 8px}",
    ".mh{display:flex;justify-content:space-between;font-weight:700;margin:22px 0 0;padding-bottom:6px;border-bottom:2px solid var(--ink)}",
    ".row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;border-bottom:1px solid var(--line)}",
    ".row .open{display:grid;grid-template-columns:34px minmax(0,1fr) auto;gap:8px;align-items:center;text-align:left;padding:10px 0;border-radius:0;width:100%}",
    ".day{font-size:20px;font-weight:700;text-align:center;font-variant-numeric:tabular-nums}",
    ".st{display:block;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    ".mt{display:block;font-size:13px;color:var(--sub);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    ".am{font-weight:700;font-size:17px;font-variant-numeric:tabular-nums;white-space:nowrap}",
    ".ex{color:var(--red);font-size:14px;padding:0 0 0 12px}",
    ".off .am,.off .st{text-decoration:line-through;color:var(--sub)}.off .ex{color:var(--act);font-weight:700}",
    ".tag{color:var(--red);font-weight:700}",
    ".cap{position:fixed;inset:auto 0 0;padding:12px 16px calc(14px + env(safe-area-inset-bottom,0px));background:linear-gradient(transparent,var(--bg) 35%);z-index:6}",
    ".cap div{max-width:728px;margin:auto;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px}",
    ".cap label,.big{display:flex;align-items:center;justify-content:center;min-height:56px;border-radius:14px;background:var(--act);color:var(--actink);font-weight:700;font-size:18px;cursor:pointer}",
    ".cap label:focus-within{outline:3px solid var(--red);outline-offset:2px}",
    ".cap input{position:absolute;opacity:0;width:1px;height:1px;min-height:0;padding:0}",
    ".cap button{background:var(--soft);border:1px solid var(--line);border-radius:14px;font-size:15px}",
    ".big{width:100%}.ln{border:1px solid var(--line);width:100%;font-weight:700}",
    ".empty{padding:36px 0;max-width:30em}.empty b{font-size:22px;line-height:1.35;display:block;margin-bottom:8px}",
    ".note{background:var(--redbg);border-radius:10px;padding:10px 12px;margin:12px 0;font-size:15px}.note p{margin:0 0 4px}",
    ".bars button{display:block;width:100%;padding:7px 0;text-align:left;border-radius:4px}",
    ".bars span{display:flex;justify-content:space-between;gap:10px}.bars i{display:block;height:12px;background:var(--bar);border-radius:0 3px 3px 0;margin-top:3px;min-width:2px}",
    ".pay{display:grid;grid-template-columns:1fr 1fr;gap:16px}.pay b{display:block;font-size:24px;font-variant-numeric:tabular-nums}",
    ".settle{background:var(--ho);color:var(--hoink);padding:16px;border-radius:12px;margin:14px 0;font-weight:700;font-size:20px;line-height:1.4}",
    ".hint{font-size:14px;color:var(--sub);margin:6px 0}",
    ".grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.f{display:block;font-size:14px;color:var(--sub)}.f>*{margin-top:3px;color:var(--ink)}",
    "dialog{border:0;padding:0;margin:auto auto 0;width:100%;max-width:760px;height:94dvh;max-height:none;background:var(--bg);color:var(--ink);border-radius:18px 18px 0 0}",
    "dialog::backdrop{background:#0009}",
    ".dh{position:sticky;top:0;background:var(--bg);display:flex;justify-content:space-between;align-items:center;padding:6px 4px 6px 16px;border-bottom:1px solid var(--line);z-index:2;font-weight:700}",
    ".db{padding:14px 16px 60px;display:grid;gap:12px}",
    ".ph{max-height:38vh;overflow:auto;background:var(--soft);border-radius:10px;padding:0;width:100%}",
    ".ph img{display:block;max-width:100%;max-height:36vh;margin:auto}.ph.z{max-height:75vh}.ph.z img{max-width:none;width:180%;max-height:none}",
    ".it{display:grid;grid-template-columns:minmax(0,1fr) 104px;gap:6px;padding:12px 0;border-bottom:1px solid var(--line)}",
    ".it button{border:1px solid var(--line);color:var(--red);font-weight:700;padding:0}",
    ".it.x input,.it.x select{color:var(--sub);text-decoration:line-through;background:var(--soft)}.it.x button{color:var(--act)}",
    ".seg{grid-column:1/-1;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border:1px solid var(--line);border-radius:10px;overflow:hidden}.it .seg button,.seg button{border:0;border-radius:0;color:var(--ink);font-weight:500;font-size:15px;padding:0 4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.it .seg button[aria-pressed=true],.seg button[aria-pressed=true]{background:var(--act);color:var(--actink);font-weight:700}.it.x .seg{opacity:.4}",
    ".bars small{font-size:14px;color:var(--sub)}",
    ".num{text-align:right;font-variant-numeric:tabular-nums}",
    ".tot{display:flex;justify-content:space-between;align-items:baseline;font-weight:700}.tot b{font-size:28px}",
    ".del{color:var(--red)}",
    "#toast{position:fixed;left:16px;right:16px;bottom:96px;margin:auto;max-width:480px;background:var(--ink);color:var(--bg);border-radius:12px;padding:6px 8px 6px 16px;display:flex;align-items:center;justify-content:space-between;min-height:52px;z-index:20;border:0}",
    "#toast[hidden]{display:none}#toast button{font-weight:700;text-decoration:underline;flex:none}",
    "[hidden]{display:none!important}",
    "</style>",
    "</head>",
    "<body>",
    "<header><div class=\"w\">",
    "  <div class=\"top\"><h1><svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 1024 1024\"><rect width=\"1024\" height=\"1024\" fill=\"#22541f\"/><path d=\"M250 150H774V842L730 892L687 842L643 892L599 842L556 892L512 842L468 892L425 842L381 892L337 842L294 892L250 842Z\" fill=\"#163a14\" transform=\"translate(26 26)\"/><path d=\"M250 150H774V842L730 892L687 842L643 892L599 842L556 892L512 842L468 892L425 842L381 892L337 842L294 892L250 842Z\" fill=\"#fffdf4\"/><path d=\"M330 250H560M330 318H480\" stroke=\"#b9c2ae\" stroke-width=\"26\" stroke-linecap=\"round\"/><g transform=\"translate(60 40)\"><path d=\"M262 800C300 620 420 400 700 372\" fill=\"none\" stroke=\"#2f6b2c\" stroke-width=\"20\" stroke-linecap=\"round\"/><path d=\"M272 740C330 640 400 640 455 690C400 700 330 720 272 760Z\" fill=\"#2f6b2c\"/><ellipse cx=\"42\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(352 602) rotate(-99)\" fill=\"#f5c63c\"/><ellipse cx=\"42\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(352 602) rotate(-23)\" fill=\"#e0a51f\"/><ellipse cx=\"42\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(377 561) rotate(-94)\" fill=\"#f5c63c\"/><ellipse cx=\"42\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(377 561) rotate(-18)\" fill=\"#e0a51f\"/><ellipse cx=\"42\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(406 522) rotate(-88)\" fill=\"#f5c63c\"/><ellipse cx=\"42\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(406 522) rotate(-12)\" fill=\"#e0a51f\"/><ellipse cx=\"42\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(438 488) rotate(-82)\" fill=\"#f5c63c\"/><ellipse cx=\"42\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(438 488) rotate(-6)\" fill=\"#e0a51f\"/><ellipse cx=\"42\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(473 457) rotate(-75)\" fill=\"#f5c63c\"/><ellipse cx=\"42\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(473 457) rotate(1)\" fill=\"#e0a51f\"/><ellipse cx=\"42\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(513 431) rotate(-69)\" fill=\"#f5c63c\"/><ellipse cx=\"42\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(513 431) rotate(7)\" fill=\"#e0a51f\"/><ellipse cx=\"42\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(556 408) rotate(-62)\" fill=\"#f5c63c\"/><ellipse cx=\"42\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(556 408) rotate(14)\" fill=\"#e0a51f\"/><ellipse cx=\"42\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(603 391) rotate(-55)\" fill=\"#f5c63c\"/><ellipse cx=\"42\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(603 391) rotate(21)\" fill=\"#e0a51f\"/><ellipse cx=\"42\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(654 378) rotate(-49)\" fill=\"#f5c63c\"/><ellipse cx=\"42\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(654 378) rotate(27)\" fill=\"#e0a51f\"/><ellipse cx=\"38\" cy=\"0\" rx=\"46\" ry=\"21\" transform=\"translate(692 373) rotate(-7)\" fill=\"#f5c63c\"/></g></svg>田んぼの諸経費帳</h1></div>",
    "  <div class=\"yr\"><button id=\"yp\" aria-label=\"前の年\">‹</button><b id=\"yl\"></b><button id=\"yn\" aria-label=\"次の年\">›</button></div>",
    "  <div id=\"sum\">¥0</div><div id=\"sub\"></div><div id=\"now\"></div>",
    "  <div id=\"months\"></div>",
    "</div></header>",
    "<nav><div class=\"w\" role=\"tablist\"><button role=\"tab\" id=\"t-list\">領収書</button><button role=\"tab\" id=\"t-sum\">集計と精算</button></div></nav>",
    "<main class=\"w\">",
    "  <div id=\"msg\" class=\"note\" hidden></div>",
    "  <section id=\"v-list\">",
    "    <div class=\"tools\" id=\"tools\"><input id=\"q\" type=\"search\" placeholder=\"店名・品目・科目で探す\" aria-label=\"検索\"><div class=\"chips\" id=\"chips\"></div></div>",
    "    <div id=\"list\"></div>",
    "  </section>",
    "  <section id=\"v-sum\" hidden>",
    "    <div id=\"settle\"></div>",
    "    <button class=\"big\" id=\"payopen\"></button><p class=\"hint\" id=\"paywait\"></p>",
    "    <form id=\"payform\" class=\"payf\" hidden>",
    "      <div class=\"grid\"><label class=\"f\">日付<input type=\"date\" id=\"pd\"></label><label class=\"f\">金額<input id=\"pm\" class=\"num\" inputmode=\"numeric\"></label></div>",
    "      <p class=\"hint\" id=\"ph\"></p>",
    "      <button class=\"big\">記録する</button><button type=\"button\" class=\"ln\" id=\"payx\">やめる</button>",
    "    </form>",
    "    <div id=\"pays\"></div>",
    "    <div id=\"stats\"></div>",
    "    <h2>書き出し</h2>",
    "    <button class=\"ln\" id=\"csv\">この年の表をスプレッドシートに作る</button>",
    "    <p class=\"hint\">持ち主のGoogleスプレッドシート「田んぼの諸経費帳」に、明細・科目別・精算の表を作り直します。二人それぞれの負担額も入ります。除外したものと日付のないものは入りません。</p>",
    "    <h2>二人の設定</h2>",
    "    <div class=\"grid\"><label class=\"f\">持ち主の名前<input id=\"na\"></label><label class=\"f\">もう一人の名前<input id=\"nb\"></label></div>",
    "    <label class=\"f\" style=\"margin-top:10px\"><span id=\"shl\"></span><input id=\"share\" inputmode=\"numeric\"></label>",
    "    <p class=\"hint\">共同負担の分をどう分けるかです。50なら折半です。変えると、すべての年の精算額が計算し直されます。</p>",
    "    <p class=\"hint\" style=\"margin-top:32px\">プログラムの版：2026年12月25日 第5版</p>",
    "    <button class=\"ln\" id=\"who\" hidden></button>",
    "  </section>",
    "</main>",
    "<div class=\"cap\"><div><label><input type=\"file\" id=\"file\" accept=\"image/*\" multiple><span id=\"cl\">領収書を撮る・選ぶ</span></label><button id=\"man\">手入力</button></div></div>",
    "<dialog id=\"dlg\" aria-label=\"領収書の内容\"></dialog>",
    "<div id=\"toast\" role=\"status\" hidden><span></span><button hidden>元に戻す</button></div>",
    "<script>",
    "{",
    "const CATS=['種苗費','肥料費','農薬・衛生費','諸材料費','農具費','修繕費','動力光熱費','作業用衣料費','荷造運賃手数料','雇人費','地代・賃借料','土地改良費','農業共済掛金','租税公課','減価償却費','利子割引料','雑費'];",
    "const $=i=>document.getElementById(i);",
    "const esc=s=>String(s??'').replace(/[&<>\"']/g,c=>'&#'+c.charCodeAt(0)+';');",
    "const yen=n=>(n<0?'−':'')+'¥'+Math.abs(n).toLocaleString('ja-JP');",
    "const num=v=>{const s=String(v??'').normalize('NFKC').replace(/[−ー―]/g,'-').replace(/[^\\d.-]/g,'');return Math.round(Number(s))||0};",
    "const isDate=s=>{if(!/^\\d{4}-\\d\\d-\\d\\d$/.test(s||''))return false;const d=new Date(s+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===s};",
    "const today=()=>{const d=new Date();return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(x=>String(x).padStart(2,'0')).join('-')};",
    "",
    "const KEY=\"__KEY__\";let me=\"__ME__\";if(window.backend)me='a';   // me: このリンクの持ち主（a / b）",
    "let ready=false,loadFail='',rev='',mut=0,busyN=0;",
    "const photos={},texts={};let redo=false;",
    "let whoDraw=()=>{};let pays=[],snap={},pend={},fly={},busy={},conf={a:'持ち主',b:'相手',share:50};",
    "let year=new Date().getFullYear(),month=0,filter='all',tab='list',openId=null,sending=0,armed=false;",
    "const active=new Set();   // この端末で読み取り中の領収書",
    "",
    "const items=r=>Array.isArray(r.items)?r.items:[];",
    "const net=r=>r.off?0:items(r).reduce((s,i)=>s+(i.off?0:num(i.amount)),0);",
    "const gross=r=>items(r).reduce((s,i)=>s+num(i.amount),0);",
    "const yearOf=r=>isDate(r.date)?+r.date.slice(0,4):new Date(r.created||Date.now()).getFullYear();",
    "const monOf=r=>isDate(r.date)?+r.date.slice(5,7):0;",
    "const row=id=>({...snap[id],...fly[id],...pend[id],id});",
    "const rows=()=>Object.keys(snap).map(row);",
    "const half=i=>{const n=num(i.amount);return i.who==='a'?n:i.who==='b'?0:Math.round(n*conf.share/100)};  // 1つの品目のうち a の負担分",
    "// 立て替えの精算：プラスなら b が a に払う、マイナスなら a が b に払う",
    "const owe=(r,i)=>r.off||i.off?0:r.payer==='b'?-half(i):num(i.amount)-half(i);",
    "const oweAll=r=>items(r).reduce((s,i)=>s+owe(r,i),0);",
    "const oweText=d=>d?`${d>0?conf.b:conf.a}から${d>0?conf.a:conf.b}へ ${yen(Math.abs(d))}`:'';",
    "const mineR=r=>(r.payer==='b'?'b':'a')===me;     // 自分が払った領収書か（負担する人を変えられるのは払った本人だけ）",
    "const paidOf=y=>pays.filter(p=>p.year===y).reduce((s,p)=>s+(p.from==='a'?-1:1)*num(p.amount),0);   // すでに払った分（b→a がプラス）",
    "const whoName=w=>w==='a'?conf.a:w==='b'?conf.b:'共同';",
    "const api=(op,arg)=>window.backend?window.backend(op,arg):new Promise((ok,ng)=>{const g=window.google?.script?.run;if(!g)return ng(new Error('NOGAS'));",
    "  g.withSuccessHandler(s=>ok(JSON.parse(s))).withFailureHandler(ng).api(KEY,op,arg||{})});",
    "const save=async(op,arg)=>{mut++;busyN++;try{return await api(op,arg)}finally{busyN--;mut++}};",
    "const name=k=>k==='b'?conf.b:conf.a;",
    "const stale=r=>r.status==='reading'&&!active.has(r.id)&&Date.now()-(r.readAt||0)>4*60000;",
    "",
    "function dupMap(all){          // 同じ日・同じ金額が先に登録されていれば「二重かも」",
    "  const seen={},d=new Set();",
    "  for(const r of [...all].sort((x,y)=>(x.created||0)-(y.created||0))){",
    "    if(r.off||!isDate(r.date)||!gross(r))continue;",
    "    const k=r.date+'|'+gross(r);if(seen[k])d.add(r.id);else seen[k]=1;",
    "  }return d}",
    "const why=(r,d)=>{const w=[];if(r.off)return w;",
    "  if(r.status==='error')w.push(r.err||'読み取れませんでした。内容を入力するか、もう一度読み取ってください。');",
    "  if(stale(r))w.push('読み取りが途中で止まりました。もう一度読み取ってください。');",
    "  if(r.status==='reading')return w;",
    "  if(!isDate(r.date))w.push('日付がありません。');",
    "  if(!r.ok){if(d.has(r.id))w.push('同じ日・同じ金額の領収書がほかにもあります。二重登録なら除外してください。');",
    "    for(const x of Array.isArray(r.check)?r.check:[])w.push(x)}",
    "  return w};",
    "",
    "/* ---- 保存：1件ずつ順番に ---- */",
    "function patch(id,data){pend[id]={...pend[id],...data};draw();return flush(id)}",
    "async function flush(id){",
    "  if(busy[id])return;busy[id]=1;",
    "  while(pend[id]){fly[id]=pend[id];delete pend[id];",
    "    try{const r=await save('patch',{id,data:fly[id]});if(snap[id])snap[id]=r}",
    "    catch(e){toast(/GONE/.test(e?.message)?'この領収書はもう一人が削除しました。':/NOTYOURS/.test(e?.message)?'直せるのは、払った本人だけです。':'保存できませんでした。通信を確認して、もう一度操作してください。')}",
    "    delete fly[id]}",
    "  delete busy[id];draw()}",
    "",
    "let tt;function toast(m,undo,label='元に戻す'){const t=$('toast');t.firstElementChild.textContent=m;const b=t.lastElementChild;b.hidden=!undo;b.textContent=label;b.onclick=()=>{t.hidden=true;undo&&undo()};",
    "  ($('dlg').open?$('dlg'):document.body).append(t);t.hidden=false;clearTimeout(tt);tt=setTimeout(()=>t.hidden=true,label==='変える'?12000:6000)}",
    "function setOff(id,off){patch(id,{off});toast(off?'集計から除外しました':'集計に戻しました',()=>patch(id,{off:!off}))}",
    "",
    "/* ---- 写真と読み取り ---- */",
    "const load=src=>new Promise((ok,ng)=>{const i=new Image;i.onload=()=>ok(i);i.onerror=ng;i.src=src});",
    "const blobOf=(c,q)=>new Promise((ok,ng)=>c.toBlob(b=>b?ok(b):ng(new Error('blob')),'image/jpeg',q));",
    "function cut(img,sy,sh,max){const w=img.naturalWidth,k=Math.min(1,max/Math.max(w,sh)),c=document.createElement('canvas');",
    "  c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(sh*k));const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,sy,w,sh,0,0,c.width,c.height);return c}",
    "async function pack(img){       // ドライブの文字読み取りは2MBまでなので、その中でできるだけ大きく残す",
    "  for(const [m,q] of [[3400,.8],[3000,.7],[2600,.65],[2200,.6],[1600,.5]]){const b=await blobOf(cut(img,0,img.naturalHeight,m),q);if(b.size<1.8e6||m===1600)return b}}",
    "const b64=b=>new Promise((ok,ng)=>{const f=new FileReader;f.onload=()=>ok(f.result.split(',')[1]);f.onerror=ng;f.readAsDataURL(b)});",
    "",
    "async function read(id,again){",
    "  if(active.has(id))return;active.add(id);",
    "  try{if(again)await patch(id,{status:'reading',readAt:Date.now()});",
    "    const r=await save('read',{id});if(snap[id])snap[id]=r}",
    "  catch(e){await patch(id,{status:'error',err:'読み取れませんでした。もう一度読み取るか、内容を入力してください。'})}",
    "  finally{active.delete(id);draw()}}",
    "",
    "const queue=[];let workers=0;",
    "async function work(){workers++;",
    "  while(queue.length){const f=queue.shift();let url;",
    "    try{url=URL.createObjectURL(f);const img=await load(url);",
    "      const data=await b64(await pack(img)),r=await save('add',{photo:data});snap[r.id]=r;photos[r.id]='data:image/jpeg;base64,'+data;",
    "      const y=yearOf(r);if(y!==year){year=y;month=0}",
    "      sending--;draw();await read(r.id)",
    "    }catch(e){sending--;draw();toast('写真を保存できませんでした。通信を確認して、もう一度選んでください。')}",
    "    finally{url&&URL.revokeObjectURL(url)}}",
    "  workers--}",
    "$('file').onchange=e=>{const fs=[...e.target.files];e.target.value='';if(!fs.length||!can())return;",
    "  queue.push(...fs);sending+=fs.length;draw();while(workers<2&&workers<queue.length+workers)work()};",
    "const can=()=>{if(ready)return true;toast(loadFail||'読み込み中です。少し待ってからお試しください。');return false};",
    "$('man').onclick=async()=>{if(!can())return;$('man').disabled=true;",
    "  try{const r=await save('add',{data:{date:today(),items:[{name:'',amount:0,cat:'雑費',off:false,who:'both'}]}});snap[r.id]=r;show(r.id)}catch{toast('追加できませんでした。')}",
    "  $('man').disabled=false};",
    "",
    "/* ---- 画面 ---- */",
    "function draw(){",
    "  const all=rows(),ys=all.filter(r=>yearOf(r)===year),dup=dupMap(all),live=ys.filter(r=>!r.off),total=live.reduce((s,r)=>s+net(r),0);",
    "  $('yl').textContent=year+'年';$('sum').textContent=yen(total);",
    "  const n=live.filter(r=>r.status!=='reading').length;",
    "  const own={both:0,a:0,b:0};live.forEach(r=>items(r).forEach(i=>i.off||(own[i.who==='a'||i.who==='b'?i.who:'both']+=num(i.amount))));",
    "  $('sub').textContent=ready?`1月〜12月　${n}件${own.a||own.b?`　共同${yen(own.both)}・${conf.a}だけ${yen(own.a)}・${conf.b}だけ${yen(own.b)}`:''}`:loadFail?'':'読み込んでいます…';",
    "  const yd=live.reduce((s,r)=>s+oweAll(r),0);rest=yd-paidOf(year),any=pays.some(p=>p.year===year);",
    "  $('now').textContent=rest?(any?'残りの精算　':'精算　')+oweText(rest):any?'精算はすべて済みました':live.length?'精算　支払いなし':'';",
    "  const ms=Array(13).fill(0);live.forEach(r=>ms[monOf(r)]+=net(r));const mx=Math.max(1,...ms.slice(1));",
    "  html($('months'),ms.slice(1).map((v,i)=>`<button data-m=\"${i+1}\" aria-pressed=\"${month===i+1}\" aria-label=\"${i+1}月 ${yen(v)}\"><i style=\"height:${v>0?Math.max(3,Math.round(v/mx*80)):0}px\"></i><span>${i+1}</span></button>`).join(''));",
    "  for(const t of ['list','sum']){$('t-'+t).setAttribute('aria-selected',tab===t);$('v-'+t).hidden=tab!==t}",
    "  $('msg').hidden=!loadFail;$('msg').textContent=loadFail;",
    "  $('cl').textContent=sending?`写真を保存中（残り${sending}枚）`:'領収書を撮る・選ぶ';",
    "  drawList(ys,dup);drawSum(live,total);if(openId)drawSheet(false)}",
    "",
    "function drawList(ys,dup){",
    "  const w=r=>why(r,dup).length,need=ys.filter(w).length,off=ys.filter(r=>r.off||items(r).some(i=>i.off)).length;",
    "  $('tools').hidden=!ys.length;",
    "  html($('chips'),[['all','すべて'],['need','要確認 '+need],['off','除外あり '+off]].map(([k,l])=>`<button data-f=\"${k}\" aria-pressed=\"${filter===k}\">${l}</button>`).join('')+(month?`<button data-m=\"0\" aria-pressed=\"true\">${month}月だけ ×</button>`:''));",
    "  const q=$('q').value.normalize('NFKC').toLowerCase().trim();",
    "  const v=ys.filter(r=>(!month||monOf(r)===month)&&(filter==='all'||(filter==='need'?w(r):r.off||items(r).some(i=>i.off)))&&",
    "    (!q||[r.store,r.memo,name(r.payer),...items(r).flatMap(i=>[i.name,i.cat,whoName(i.who)+'負担'])].join(' ').normalize('NFKC').toLowerCase().includes(q)))",
    "    .sort((a,b)=>(b.date||'9').localeCompare(a.date||'9')||(b.created||0)-(a.created||0));",
    "  if(!v.length){html($('list'),!ready?'':ys.length?'<div class=\"empty\">当てはまる領収書はありません。</div>':`<div class=\"empty\"><b>${year}年の領収書はまだありません</b>下のボタンから領収書を撮ると、日付・支払先・品目・金額・科目が自動で入ります。写真は何枚でもまとめて選べます。</div>`);return}",
    "  let h='',cur=null;",
    "  for(const r of v){const m=monOf(r);",
    "    if(m!==cur){cur=m;h+=`<div class=\"mh\"><span>${m?m+'月':'日付がまだないもの'}</span><span>${yen(v.filter(x=>monOf(x)===m).reduce((s,x)=>s+net(x),0))}</span></div>`}",
    "    const rd=r.status==='reading'&&!stale(r),its=items(r),cs=[...new Set(its.filter(i=>!i.off&&(!i.rest||num(i.amount))).map(i=>i.cat))],xo=its.filter(i=>i.off).length,ws=[...new Set(its.filter(i=>!i.off&&(!i.rest||num(i.amount))).map(i=>whoName(i.who)))];",
    "    h+=`<div class=\"row${r.off?' off':''}\"><button class=\"open\" data-o=\"${esc(r.id)}\"><span class=\"day\">${m?+r.date.slice(8):'–'}</span><span><span class=\"st\">${rd?'読み取り中…':esc(r.store||'支払先なし')}</span><span class=\"mt\">${r.off?'除外中　':w(r)?'<span class=\"tag\">要確認</span>　':''}${xo&&!r.off?xo+'品を除外　':''}${rd?'終わるまで画面を開いておいてください':esc([cs[0]?cs[0]+(cs.length>1?` ほか${cs.length-1}`:''):'',name(r.payer)+'が支払い',ws.length>1?'負担は品目別':ws[0]&&ws[0]!=='共同'?ws[0]+'の負担':''].filter(Boolean).join('・'))}</span><span class=\"mt ow\">${rd?'':esc(oweText(oweAll(r)))}</span></span><span class=\"am\">${rd?'':yen(r.off?gross(r):net(r))}</span></button>${mineR(r)?`<button class=\"ex\" data-x=\"${esc(r.id)}\">${r.off?'戻す':'除外'}</button>`:''}</div>`}",
    "  html($('list'),h)}",
    "",
    "function drawSum(live,total){",
    "  const c={},p={a:0,b:0};let ba=0;",
    "  for(const r of live){p[r.payer==='b'?'b':'a']+=net(r);for(const i of items(r))if(!i.off){const k=c[i.cat]=c[i.cat]||[0,0],h=half(i);k[0]+=num(i.amount);k[1]+=h;ba+=h}}",
    "  const cs=Object.entries(c).filter(x=>x[1][0]).sort((a,b)=>b[1][0]-a[1][0]),mx=Math.max(1,...cs.map(x=>x[1][0]));",
    "  const d=p.a-ba;",
    "  const mine=pays.filter(x=>x.year===year).sort((a,b)=>b.date.localeCompare(a.date)||b.created-a.created),left=d-paidOf(year);",
    "  const mineDue=me==='a'?-left:left,other=me==='a'?'b':'a';     // 自分が払う側のときだけ記録できる",
    "  $('payopen').dataset.left=mineDue;$('payopen').textContent=`${name(other)}に払ったことを記録`;",
    "  $('payopen').hidden=mineDue<=0||!$('payform').hidden;if(mineDue<=0)$('payform').hidden=true;",
    "  $('paywait').textContent=mineDue<0?`${name(other)}が払ったら、${name(other)}のiPhoneから記録してもらってください。記録できるのは、払った本人だけです。`:'';",
    "  html($('settle'),`<h2 style=\"margin-top:8px\">${year}年の精算</h2><div class=\"settle\">${mine.length?`${left?'<small>残り</small>':''}${esc(oweText(left)||'すべて精算済みです')}<small>精算の総額　${esc(oweText(d)||'なし')}</small>`:esc(oweText(d)||'精算はありません')}</div>`);",
    "  html($('pays'),mine.length?`<h2>精算の記録</h2>${mine.map(x=>`<div class=\"pr\"><span>${esc(oweText(x.from==='a'?-num(x.amount):num(x.amount)))}<small>${esc(x.date.replace(/-0?/g,'/'))}・${esc(name(x.from))}が記録</small></span>${x.from===me?`<button data-pd=\"${esc(x.id)}\">取り消す</button>`:''}</div>`).join('')}`:'');",
    "  $('stats').innerHTML=`<h2>払った額と負担</h2><div class=\"pay\"><div>${esc(conf.a)}が払った分<b>${yen(p.a)}</b></div><div>${esc(conf.b)}が払った分<b>${yen(p.b)}</b></div><div>${esc(conf.a)}の負担<b>${yen(ba)}</b></div><div>${esc(conf.b)}の負担<b>${yen(total-ba)}</b></div></div>",
    "  <p class=\"hint\">負担は、共同の分を割合で分けたものに、その人だけの負担の品目を足した額です。</p>",
    "  <h2>科目別</h2><div class=\"bars\">${cs.map(([k,v])=>`<button data-c=\"${esc(k)}\"><span><span>${esc(k)}</span><b>${yen(v[0])}</b></span><i style=\"width:${Math.max(0,v[0]/mx*100)}%\"></i><small>${esc(conf.a)} ${yen(v[1])}・${esc(conf.b)} ${yen(v[0]-v[1])}</small></button>`).join('')||'<p class=\"hint\">まだ集計するものがありません。</p>'}</div>",
    "  <p class=\"hint\">科目は農業所得の決算書でよく使う名前に合わせた、自動の仕分けです。「減価償却費」は買った金額をそのまま集計しているので、申告では耐用年数に分けた計算が別に必要です。</p>`;",
    "  for(const [i,k] of [['na','a'],['nb','b'],['share','share']])if(document.activeElement!==$(i))$(i).value=conf[k];",
    "  whoDraw();",
    "  $('shl').textContent=`共同負担のうち${conf.a}の割合（％）`}",
    "",
    "const opt=(l,v)=>l.map(([k,t])=>`<option value=\"${esc(k)}\"${k===v?' selected':''}>${esc(t)}</option>`).join('');",
    "const html=(el,h)=>{if(el._h!==h){el._h=h;el.innerHTML=h}};   // 変わったときだけ描き直す",
    "const seg=(n,v)=>`<div class=\"seg\" role=\"group\" aria-label=\"負担する人\">${[['both','共同負担'],['a',conf.a+'だけ'],['b',conf.b+'だけ']].map(([k,t])=>`<button data-a=\"who\" data-n=\"${n}\" data-w=\"${k}\" aria-pressed=\"${k===v}\">${esc(t)}</button>`).join('')}</div>`;",
    "/* 相手が払った領収書は見るだけ */",
    "const viewOf=(r,tot)=>`<p class=\"hint\" style=\"margin:0\">${esc(name(r.payer))}が払った領収書なので、見るだけです。直したい所があれば、${esc(name(r.payer))}に伝えてください。</p>",
    "  <div><b style=\"font-size:19px\">${esc(r.store||'支払先なし')}</b><br>${isDate(r.date)?esc(r.date.replace(/-0?/g,'/')):'日付なし'}・${esc(name(r.payer))}が支払い</div>",
    "  <div><b>品目と負担</b>${items(r).filter(i=>!i.rest||num(i.amount)).map(i=>`<div class=\"vi${i.off?' x':''}\"><b>${esc(i.name||'品名なし')}</b><b>${yen(i.amount)}</b><small>${esc(i.cat)}・${i.off?'除外中':esc(i.who==='a'||i.who==='b'?whoName(i.who)+'だけの負担':'共同負担')}</small><small>${esc(oweText(owe(r,i)))}</small></div>`).join('')}</div>",
    "  <div class=\"tot\"><span>${r.off?'除外中の金額':'経費に入れる金額'}</span><b id=\"s-tot\">${tot}</b></div>",
    "  <div class=\"pays\"><small>この領収書の精算（${esc(name(r.payer))}が支払い済み）</small><span id=\"s-owe\">${esc(oweText(oweAll(r))||'支払いなし')}</span></div>",
    "  ${r.memo?`<div>メモ：${esc(r.memo)}</div>`:''}`;",
    "let last='',hold=0,ht;   // hold: 指で押している間と直後は描き直さない（ボタンが消えて押せなくなるため）",
    "function drawSheet(force){",
    "  const d=$('dlg');if(!snap[openId]){if(d.open)d.close();return}",
    "  const r=row(openId),dup=dupMap(rows()),w=why(r,dup),rd=r.status==='reading'&&!stale(r),my=mineR(r);",
    "  const tot=yen(r.off?gross(r):net(r));",
    "  const sig=JSON.stringify([r,w,rd,conf]);if(!force&&sig===last)return;",
    "  if(!force&&d.contains(document.activeElement)&&/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)||!force&&Date.now()<hold){const t=$('s-tot');if(t)t.textContent=tot;const o=$('s-owe');if(o)o.textContent=oweText(oweAll(r))||'支払いなし';items(r).forEach((i,n)=>{const e=$('o-'+n);if(e)e.textContent=oweText(owe(r,i))});",
    "    clearTimeout(ht);ht=setTimeout(()=>openId&&drawSheet(false),500);return}",
    "  last=sig;const y=d.scrollTop,z=d.querySelector('.ph.z');",
    "  $('toast').parentNode===d&&document.body.append($('toast'));",
    "  d.innerHTML=`<div class=\"dh\"><span>${r.off?'除外中の領収書':'領収書の内容'}</span><button data-a=\"close\">閉じる</button></div><div class=\"db\">",
    "  ${r.photo?`<button class=\"ph${z?' z':''}\" data-a=\"zoom\" aria-label=\"写真を拡大・縮小\">${photos[r.id]?`<img alt=\"領収書の写真\" src=\"${esc(photos[r.id])}\">`:'<span>写真を読み込んでいます…</span>'}</button>`:''}",
    "  ${rd?'<p>読み取っています。終わるまで画面を開いておいてください。</p>':''}",
    "  ${w.length?`<div class=\"note\" style=\"margin:0\">${w.map(x=>`<p>${esc(x)}</p>`).join('')}${my&&r.status!=='error'&&!stale(r)&&isDate(r.date)?'<button class=\"ln\" data-a=\"ok\">確認しました</button>':''}</div>`:''}",
    "  ${my&&r.photo&&!rd&&(r.status==='error'||stale(r))?'<button class=\"big\" data-a=\"reread\">もう一度読み取る</button>':''}",
    "  ${rd?'':!my?viewOf(r,tot):`<div class=\"grid\"><label class=\"f\">日付<input type=\"date\" id=\"s-date\" data-k=\"date\" value=\"${esc(r.date)}\"></label><label class=\"f\">払った人<select id=\"s-payer\" data-k=\"payer\">${opt([['a',conf.a],['b',conf.b]],r.payer)}</select></label></div>",
    "  <label class=\"f\">支払先<input id=\"s-store\" data-k=\"store\" value=\"${esc(r.store)}\"></label>",
    "  <div><b>品目と負担</b>${items(r).length>1?`<div class=\"f\" style=\"margin-top:8px\">全部の品目をまとめて変える${seg('all',items(r).every(i=>(i.who||'both')===(items(r)[0].who||'both'))?items(r)[0].who||'both':'')}</div>`:''}${items(r).map((i,n)=>`<div class=\"it${i.off?' x':''}\"${i.rest&&!num(i.amount)?' hidden':''}><input id=\"i-n${n}\" data-i=\"${n}\" data-k=\"name\" aria-label=\"品目\" placeholder=\"品目\" value=\"${esc(i.name)}\"><input id=\"i-a${n}\" class=\"num\" data-i=\"${n}\" data-k=\"amount\" aria-label=\"金額\" value=\"${esc(num(i.amount).toLocaleString('ja-JP'))}\"><select id=\"i-c${n}\" data-i=\"${n}\" data-k=\"cat\" aria-label=\"科目\">${opt(CATS.map(c=>[c,c]),i.cat)}</select><button data-a=\"item\" data-n=\"${n}\">${i.off?'戻す':'除外'}</button>${seg(n,i.who||'both')}<span class=\"ow\" id=\"o-${n}\">${esc(oweText(owe(r,i)))}</span></div>`).join('')}",
    "  <button data-a=\"add\" style=\"padding:0;font-weight:700;color:var(--act)\">＋ 品目を足す</button></div>",
    "  <div class=\"tot\"><span>${r.off?'除外中の金額':'経費に入れる金額'}</span><b id=\"s-tot\">${tot}</b></div>",
    "  <div class=\"pays\"><small>この領収書の精算（${esc(name(r.payer))}が支払い済み）</small><span id=\"s-owe\">${esc(oweText(oweAll(r))||'支払いなし')}</span></div>",
    "  <label class=\"f\">メモ<input id=\"s-memo\" data-k=\"memo\" value=\"${esc(r.memo)}\"></label>`}",
    "  ${r.photo&&r.status==='done'?`${my?`<button class=\"ln\" data-a=\"redo\">${redo?'もう一度押すと読み直します（直した内容は消えます）':'品目を読み取り直す'}</button>`:''}${window.backend?'':'<button class=\"ln\" data-a=\"text\">読み取った文字を見る</button>'}${texts[r.id]!=null?`<pre style=\"white-space:pre-wrap;font:14px/1.5 inherit;background:var(--soft);padding:12px;border-radius:10px;margin:0;user-select:text;-webkit-user-select:text\">${esc(texts[r.id]||'まだ保存されていません。「品目を読み取り直す」を押すと見られます。')}</pre>`:''}`:''}",
    "  ${my?`<button class=\"ln\" data-a=\"off\">${r.off?'集計に戻す':'この領収書をまるごと除外'}</button>`:''}",
    "  ${rd||!my?'':`<button class=\"del\" data-a=\"del\">${armed?'もう一度押すと完全に削除します（元に戻せません）':'完全に削除'}</button>`}</div>`;",
    "  d.scrollTop=y}",
    "function show(id){openId=id;armed=redo=false;last='';drawSheet(true);if(row(id).photo&&!photos[id])api('photo',{id}).then(p=>{if(p.b64||p.url){photos[id]=p.url||'data:image/jpeg;base64,'+p.b64;last='';if(openId===id)drawSheet(false)}}).catch(()=>{});if(!$('dlg').open)$('dlg').showModal();$('dlg').scrollTop=0}",
    "$('dlg').addEventListener('close',()=>{document.activeElement?.blur?.();document.body.append($('toast'));openId=null});",
    "$('dlg').addEventListener('pointerdown',()=>hold=Date.now()+1500,true);",
    "for(const t of ['pointerup','pointercancel'])$('dlg').addEventListener(t,()=>hold=Date.now()+400,true);",
    "$('dlg').addEventListener('focusout',()=>hold=Math.max(hold,Date.now()+400),true);",
    "$('dlg').addEventListener('change',e=>{const t=e.target,k=t.dataset.k,id0=openId;if(!k||!openId||!mineR(row(openId)))return;",
    "  if(t.dataset.i!=null){const its=items(row(openId)).map(x=>({...x})),i=its[+t.dataset.i];if(!i)return;const old=num(i.amount);i[k]=k==='amount'?num(t.value):t.value;",
    "    if(k==='amount'){t.value=i.amount.toLocaleString('ja-JP');const x=its.findIndex(y=>y.rest);   // 「残り」から差し引いて、領収書の合計を保つ",
    "      if(i.rest)delete i.rest;else if(x>=0){its[x].amount=num(its[x].amount)+old-i.amount;const f=$('i-a'+x);if(f){f.value=its[x].amount.toLocaleString('ja-JP');f.closest('.it').hidden=!its[x].amount}}}",
    "    edit({items:its})}",
    "  else if(k==='payer'&&t.value!==me){t.value=me;const o=me==='a'?'b':'a';     // 相手のものにすると自分では戻せないので、先に確かめる",
    "    toast(`${name(o)}が払ったことにしますか？ 後から変えられるのは${name(o)}だけです。`,()=>{patch(id0,{payer:o});openId===id0&&drawSheet(true)},'変える')}",
    "  else edit({[k]:t.value})});",
    "const edit=d=>{const r=row(openId);patch(openId,r.status==='error'||stale(r)?{...d,status:'done',err:''}:d)};",
    "$('dlg').addEventListener('click',async e=>{const d=$('dlg');if(e.target===d)return d.close();",
    "  const b=e.target.closest('[data-a]');if(!b)return;const a=b.dataset.a,id=openId,r=row(id);",
    "  if(!mineR(r)&&!['close','zoom','text'].includes(a))return;",
    "  if(a==='close')d.close();",
    "  if(a==='zoom')b.classList.toggle('z');",
    "  if(a==='ok')patch(id,{ok:true,check:[]}),drawSheet(true);",
    "  if(a==='off')d.close(),setOff(id,!r.off);",
    "  if(a==='reread')read(id,true);",
    "  if(a==='redo'){if(!redo){redo=true;return drawSheet(true)}redo=false;delete texts[id];read(id,true)}",
    "  if(a==='text')api('text',{id}).then(x=>{texts[id]=x.text;if(openId===id)drawSheet(true)}).catch(()=>toast('読み込めませんでした。'));",
    "  if(a==='who')edit({items:items(r).map((x,i)=>b.dataset.n==='all'||i===+b.dataset.n?{...x,who:b.dataset.w}:x)}),drawSheet(true);",
    "  if(a==='add')edit({items:[...items(r),{name:'',amount:0,cat:items(r)[0]?.cat||'雑費',off:false,who:'both'}]}),drawSheet(true);",
    "  if(a==='item'){const n=+b.dataset.n,on=!items(r)[n]?.off,tg=v=>patch(id,{items:items(row(id)).map((x,i)=>i===n?{...x,off:v}:x)});tg(on);drawSheet(true);toast(on?'この品目を除外しました':'この品目を戻しました',()=>{tg(!on);openId&&drawSheet(true)})}",
    "  if(a==='del'){if(!armed){armed=true;return drawSheet(true)}",
    "    try{await save('del',{id});delete snap[id];d.close();draw();toast('削除しました')}catch{toast('削除できませんでした。')}}});",
    "",
    "document.addEventListener('click',e=>{const t=e.target.closest('[data-m],[data-f],[data-o],[data-x],[data-c]');if(!t||$('dlg').contains(t))return;const s=t.dataset;",
    "  if(s.m!=null){month=+s.m===month?0:+s.m;tab='list';draw()}",
    "  else if(s.f){filter=s.f;draw()}else if(s.o)show(s.o);else if(s.x)setOff(s.x,!row(s.x).off);",
    "  else if(s.c){$('q').value=s.c;month=0;filter='all';tab='list';draw();scrollTo(0,0)}});",
    "if(window.backend){const w=()=>{$('who').textContent=`お試し：いま「${name(me)}」として操作中（押すと切り替え）`};$('who').hidden=false;$('who').onclick=()=>{me=me==='a'?'b':'a';$('payform').hidden=true;draw();scrollTo(0,0)};whoDraw=w}",
    "$('t-list').onclick=()=>{tab='list';draw()};$('t-sum').onclick=()=>{tab='sum';draw()};",
    "$('yp').onclick=()=>{year--;month=0;payShow(false);draw()};$('yn').onclick=()=>{year++;month=0;payShow(false);draw()};",
    "$('q').oninput=draw;",
    "let sq=Promise.resolve();",
    "for(const [i,k] of [['na','a'],['nb','b'],['share','share']])$(i).onchange=()=>{if(!can())return draw();",
    "  const v=k==='share'?Math.min(100,Math.max(0,num($(i).value))):$(i).value.trim().slice(0,20);if(v==='')return draw();conf={...conf,[k]:v};draw();",
    "  const c={...conf};sq=sq.then(()=>save('conf',c)).catch(()=>toast('設定を保存できませんでした。'))};",
    "/* 精算の記録 */",
    "const payShow=on=>{$('payform').hidden=!on;draw()};",
    "$('payopen').onclick=()=>{if(!can())return;$('pd').value=today();$('pm').value=num($('payopen').dataset.left).toLocaleString('ja-JP');",
    "  $('ph').textContent=`${name(me)}から${name(me==='a'?'b':'a')}へ、${year}年分の精算として記録します。一部だけ払ったときは、金額を直してください。`;$('payform').dataset.y=year;payShow(true)};",
    "$('payx').onclick=()=>payShow(false);",
    "const payAdd=async p=>{const x=await save('payAdd',p);if(!pays.some(y=>y.id===x.id))pays=[...pays,x];draw()};",
    "const payDel=async id=>{await save('payDel',{id});pays=pays.filter(x=>x.id!==id);draw()};",
    "$('payform').onsubmit=async e=>{e.preventDefault();const p={year:+$('payform').dataset.y,date:$('pd').value,from:me,amount:num($('pm').value)};",
    "  if(!isDate(p.date)||p.amount<=0)return toast('日付と、1円以上の金額を入れてください。');",
    "  if(p.amount>num($('payopen').dataset.left))return toast(`残りの ${yen(num($('payopen').dataset.left))} より多くは記録できません。`);",
    "  const b=e.submitter||$('payform').querySelector('.big');b.disabled=true;",
    "  try{await payAdd(p);payShow(false);toast('精算を記録しました')}catch{toast('記録できませんでした。通信を確認して、もう一度お試しください。')}b.disabled=false};",
    "$('pays').onclick=async e=>{const b=e.target.closest('[data-pd]');if(!b)return;const x=pays.find(p=>p.id===b.dataset.pd);if(!x)return;b.disabled=true;",
    "  try{await payDel(x.id);toast('精算の記録を取り消しました',()=>payAdd({year:x.year,date:x.date,from:x.from,amount:x.amount}).catch(()=>toast('戻せませんでした。')))}catch{b.disabled=false;toast('取り消せませんでした。')}};",
    "",
    "const CSV=window.backend?'この年の明細をCSVで保存':'この年の表をスプレッドシートに作る';",
    "if(window.backend){$('csv').textContent=CSV;$('csv').nextElementSibling.textContent='二人それぞれの負担額も入ります。除外したものと日付のないものは入りません。'}",
    "$('csv').onclick=async()=>{if(!can())return;const b=$('csv');b.disabled=true;b.textContent='作っています…';",
    "  try{const r=await api('ledger',{year});toast(!r.n?`${year}年の明細はまだありません`:window.backend?`${r.n}行を書き出しました`:`スプレッドシートに${year}年の表を作りました（${r.n}行）`)}catch(e){if(e?.code!=='declined')toast('表を作れませんでした。時間をおいてもう一度お試しください。')}",
    "  b.disabled=false;b.textContent=CSV};",
    "",
    "/* ---- 起動 ---- */",
    "let pt;async function poll(){     // もう一人の変更を取り込む。保存中に届いた古い内容は使わない",
    "  clearTimeout(pt);const m=mut;let next=30000;",
    "  try{const x=await api('list',{rev});",
    "    if(m!==mut||busyN)next=2500;",
    "    else{if(!x.same){rev=x.rev;conf=x.conf;pays=x.pays||[];snap=Object.fromEntries(x.rows.map(r=>[r.id,r]))}ready=true;loadFail='';draw()}}",
    "  catch(e){loadFail=/NOAUTH/.test(e?.message)?'このリンクは使えなくなりました。新しいリンクで開いてください。':'データにつながりません。通信状況を確認してください。つながると自動で表示されます。';draw()}",
    "  if(!document.hidden)pt=setTimeout(poll,next)}",
    "document.addEventListener('visibilitychange',()=>document.hidden?clearTimeout(pt):poll());",
    "draw();poll();",
    "}",
    "</script>",
    "</body>",
    "</html>",
    ""
  ].join("\n");
}
