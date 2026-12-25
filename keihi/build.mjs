// node keihi/build.mjs で2つ作る：Claude 上で動かす claude版.html と、Apps Script に貼り付ける 貼り付け用.gs
// 画面（src/index.html）はどちらも同じもの
import {readFileSync as r, writeFileSync as w} from 'node:fs';
const d=new URL('.',import.meta.url);
const html=r(new URL('src/index.html',d),'utf8').replace('<!--ICON-->',()=>r(new URL('icon.svg',d),'utf8').trim().replace('<svg ','<svg aria-hidden="true" '));
w(new URL('貼り付け用.gs',d), r(new URL('src/server.js',d),'utf8')+'\n/* ===== 画面（自動で作られた部分） ===== */\nfunction pageHtml_() {\n  return [\n'+html.split('\n').map(l=>'    '+JSON.stringify(l)).join(',\n')+'\n  ].join("\\n");\n}\n');
const meta='<meta name="claude:search" content="田んぼの諸経費を二人で管理する帳簿。領収書の写真から日付・支払先・品目・金額・科目を記録し、品目ごとに共同負担か一人の負担かを選ぶ。1月から12月の月別の棒、科目別の集計、除外と復元、精算、CSV書き出しがある。経費管理、レシート管理に近いスマートフォン向けツール。">';
const put=(s,a,b)=>{if(!s.includes(a))throw new Error('見つからない：'+a);return s.replace(a,()=>b)};
let c=put(html,'</title>','</title>\n'+meta);
c=put(c,'</h1>','</h1><claude-share></claude-share>');
c=put(c,'<script>','<script>\n'+r(new URL('src/claude.js',d),'utf8')+'</script>\n<script>');
w(new URL('claude版.html',d),c);
