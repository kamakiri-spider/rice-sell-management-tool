// src の2つを、Apps Script に貼り付ける1つのファイルにまとめる： node keihi/build.mjs
import {readFileSync as r, writeFileSync as w} from 'node:fs';
const d=new URL('.',import.meta.url);
const html=r(new URL('src/index.html',d),'utf8');
w(new URL('貼り付け用.gs',d), r(new URL('src/server.js',d),'utf8')+'\n/* ===== 画面（自動で作られた部分） ===== */\nfunction pageHtml_() {\n  return [\n'+html.split('\n').map(l=>'    '+JSON.stringify(l)).join(',\n')+'\n  ].join("\\n");\n}\n');
