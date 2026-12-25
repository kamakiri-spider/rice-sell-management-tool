// 読み取りルールのテスト： node keihi/test/receipts.cjs（先に build.mjs を実行）
const g=require('./gas.cjs')();const now=new Date('2026-12-25T00:00:00Z');
const H='ナフコ\nNAFCO\n領収証\n様\n株式会社ナフコ\nホームプラザナフコ 山鹿店\nTEL:000-000-0000\n登録番号:T0000000000000\n毎度ありがとうございます\nまたのお越しを\nお待ちしております。\n';
const D='2026年08月22日\n担:0000000/担当\n16:37\n001-95927\n';
const N=['ダッシュ4サイクル SL10','マックスフローSD 50ミリ','サクションホース 50ミリ×','工進 エンジンポンプ SEV','ホースバンド50ミリ 締付範'],C=['20018979','12605491','12606191','20124489','24635943'],P=['¥1,280','¥2,480','¥5,480','¥39,800','¥498'],B=['08','38','38','38','38'];
const Q='クーポン券ご利用につき\n全品3倍とさせていただきます!\n',T='合計 ¥49,538\n10%対象お買上額 ¥49,538\n(10%内消費税額 ¥4,503)\n';
const z=(f)=>N.map((_,i)=>f(i)).join('\n')+'\n';
const V={
'きれい':H+D+z(i=>`${B[i]} ${N[i]}\n${C[i]} ${P[i]}`)+Q+'----------\n'+T,
'全角':H+D+z(i=>`${B[i]} ダッシュ４サイクル　ＳＬ１０`.replace(/ダ.*/,N[i])+`\n${C[i]}　￥${P[i].slice(1).replace(',','，')}`)+Q+T,
'番号と金額が別行':H+D+z(i=>`${B[i]}\n${N[i]}\n${C[i]}\n${P[i]}`)+Q+T,
'同じ行の金額だけ':H+D+z(i=>`${B[i]} ${N[i]}\n${C[i]}\n${P[i]}`)+Q+'合計\n¥49,538\n10%対象お買上額\n¥49,538\n(10%内消費税額\n¥4,503)',
'金額が右の列':H+D+z(i=>`${B[i]} ${N[i]}\n${C[i]}`)+Q+'合計\n10%対象お買上額\n(10%内消費税額\n16:37\n001-95927\n'+P.join('\n')+'\n¥49,538\n¥49,538\n¥4,503)',
'部門番号も別の列':H+D+B.join('\n')+'\n'+z(i=>`${N[i]}\n${C[i]}`)+Q+'合計\n10%対象お買上額\n(10%内消費税額\n'+P.join('\n')+'\n¥49,538\n¥49,538\n¥4,503)',
'金額が先':H+D+P.join('\n')+'\n'+z(i=>`${B[i]} ${N[i]}\n${C[i]}`)+Q+T,
'¥がY・カンマ後空白・点':H+D+z(i=>`${B[i]} ${N[i]}\n${C[i]} ${P[i].replace('¥','Y').replace(',','. ')}`)+Q+'合計 ¥49.538\n',
'1点読み落とし':H+D+z(i=>`${B[i]} ${N[i]}\n${C[i]} ${i==2?'':P[i]}`)+Q+T,
'下が切れて合計だけ':H+D+z(i=>`${B[i]} ${N[i]}\n${C[i]} ${P[i]}`)+Q+'合計 ¥49,538',
};
let ok=0;for(const k in V){const r=g.c.parseReceipt_(V[k],[],now),s=r.items.map(i=>i.name+'='+i.amount).join('|'),good=r.date==='2026-08-22'&&/山鹿店/.test(r.store)&&s===N.map((n,i)=>n+'='+Number(P[i].replace(/\D/g,''))).join('|');ok+=good;
console.log(good?'○':'×',k,good&&!r.check.length&&k!=='きれい'?'':'\n   '+r.date+' '+r.store+'\n   '+r.items.map(i=>i.name+'='+i.amount+'/'+i.cat).join(' | ')+'\n   !'+r.check.join('/'))}


const x=(t,want)=>{const s=g.c.parseReceipt_(t,[],now).items.map(i=>i.name+'='+i.amount).join('|');if(s===want)ok++;else console.log('×',want,'→',s)};
x(H+D+'08 長靴 ¥2,000\n12345678\n値引 -200\n38 鎌\n23456789 ¥980\n合計 ¥2,780','長靴=1800|鎌=980');
x(H+D+'08 長靴\n12345678 ¥2,000\n38 鎌\n23456789 ¥980\n合計 ¥3,180','長靴=2000|鎌=980|残り（まだ品目に分けていない分）=200');
if(ok!==12){console.log('失敗あり');process.exit(1)}console.log('12件すべて合格');
