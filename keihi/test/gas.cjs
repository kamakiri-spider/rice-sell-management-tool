// Apps Script の代わりになる最小の模型。実物の「貼り付け用.gs」を読み込む
const fs=require('fs'),vm=require('vm'),cr=require('crypto');
module.exports=(o={})=>{const P={},F={},S={};let n=0;let user='me@x';const O={text:''};
const sheet=(nm)=>{const s={nm,d:[],getLastRow:()=>s.d.length,setName(x){delete S[s.nm];s.nm=x;S[x]=s;return s},clear(){s.d=[]},deleteRow(r){s.d.splice(r-1,1)},setColumnWidth(){return s},setFrozenRows(){},getName:()=>s.nm,
 getRange(a,b,h=1,w=1){if(typeof a==='string'){const m=a.match(/[A-Z](\d+)/);b=a.charCodeAt(0)-64;a=+m[1]}return{setValues(v){v.forEach((x,i)=>{s.d[a-1+i]=s.d[a-1+i]||[];x.forEach((y,j)=>{if(typeof y==='string'&&y.length>50000)throw Error('cell');s.d[a-1+i][b-1+j]=y})});if(v.some(x=>x.length!==v[0].length))throw Error('ragged')},setFormula(f){(s.d[a-1]=s.d[a-1]||[])[b-1]=f},setFontWeight(){},getValues:()=>Array.from({length:h},(_,i)=>Array.from({length:w},(_,j)=>s.d[a-1+i]?.[b-1+j]??''))}}};S[nm]=s;return s};
const file=(b)=>{const id='f'+(++n);F[id]={getId:()=>id,b,trashed:false,getBlob:()=>b,moveTo(){},setTrashed(v){this.trashed=v}};return F[id]};
const folder={getId:()=>'fold',createFolder:()=>folder,createFile:file};
const c={console,JSON,Date,Math,Object,Array,String,Number,Error,Logger:{log(){}},Session:{getActiveUser:()=>({getEmail:()=>user}),getEffectiveUser:()=>({getEmail:()=>'me@x'})},
PropertiesService:{getScriptProperties:()=>({getProperty:k=>P[k]??null,setProperty(k,v){P[k]=v},setProperties(x){Object.assign(P,x)}})},
SpreadsheetApp:{flush(){},create:()=>{sheet('s1');return ss},openById:()=>ss},DriveApp:{createFolder:()=>folder,getFolderById:()=>folder,getFileById:id=>F[id]||file()},
LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},Utilities:{getUuid:()=>cr.randomUUID(),base64Decode:x=>Buffer.from(x,'base64'),base64Encode:b=>Buffer.from(b).toString('base64'),newBlob:(b)=>({getBytes:()=>b}),formatDate:d=>new Date(d.getTime()+9*36e5).toISOString().slice(0,10)},
Drive:{Files:{create:(r,b,x)=>{if(x.ocrLanguage!=='ja')throw 1;O.id=file().getId();return{id:O.id}}}},DocumentApp:{openById:()=>({getBody:()=>({getText:()=>O.text})})},
ContentService:{createTextOutput:t=>({denied:t})},HtmlService:{createHtmlOutput:h=>({h,setTitle(){return this},addMetaTag(){return this}})}};
const ss={getId:()=>'ss',getUrl:()=>'url',getSheets:()=>Object.values(S),insertSheet:sheet,getSheetByName:k=>S[k]||null};
vm.createContext(c);vm.runInContext(fs.readFileSync(require('path').join(__dirname,'../貼り付け用.gs'),'utf8'),c);
return{c,P,F,S,O,setUser:u=>user=u}};
