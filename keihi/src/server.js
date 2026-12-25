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
  const r = Object.assign({ date: '', store: '', memo: '', payer: me, items: [], off: false, ok: false, check: [], err: '', status: 'done' }, clean_(a.data || {}), { photo: photo, created: Date.now() });
  if (photo) { r.status = 'reading'; r.readAt = Date.now(); }
  locked_(() => put_(book_().getSheetByName(DATA).getLastRow() + 1, id, r));
  return Object.assign({ id: id }, r);
}
function opPatch_(a, me, inner) {
  return locked_(() => {
    const x = find_(String(a.id)), d = clean_(a.data || {});
    if (!inner && (x.r.payer === 'b' ? 'b' : 'a') !== me) {      // 相手が払った領収書：負担する人と払った人は変えられない
      if (d.status === 'reading' && x.r.status === 'done') throw new Error('NOTYOURS');
      delete d.payer;
      if (d.items) d.items.forEach((i, n) => { i.who = ((x.r.items || [])[n] || {}).who || 'both'; });
    }
    const r = Object.assign(x.r, d); put_(x.at, x.id, r); return show_(x.id, r); });
}
function opDel_(a) {
  return locked_(() => {
    const x = allRows_().find(x => x.id === String(a.id)); if (!x) return {};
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
  if (x.r.status === 'done' && (x.r.payer === 'b' ? 'b' : 'a') !== me) throw new Error('NOTYOURS');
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
