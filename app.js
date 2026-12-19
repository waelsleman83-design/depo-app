{
const $=i=>document.getElementById(i);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const key=s=>String(s).replace(/[^A-Za-z0-9_-]/g,c=>'~'+c.charCodeAt(0).toString(16));
const norm=s=>String(s||'').trim().toUpperCase();
const FINE=matchMedia('(pointer:fine)').matches;
const foc=el=>{if(el&&FINE)el.focus()};
const S={shelves:new Map,products:new Map,stock:new Map,orders:new Map,invoices:new Map};
let sb=null,ready=false;

/* ---------- storage ----------
   Every change is an "işlem" (op): applied on this phone at once, queued (kept on the phone),
   then sent in order. No connection → the queue waits and goes when the network is back.
   Local depo server (PocketBase): the server applies each op in one transaction, once per uid.
   apply() must follow the same rules as sunucu/pb_hooks/depo_lib.js. */
const CFG=window.WMS_CONFIG||{};
const PB='pocketbase' in CFG,PBU=String(CFG.pocketbase||'');
let PBT='',ROL='yonetici',AD='';
try{const a=JSON.parse(localStorage.getItem('wms-pb')||'null');if(a&&PB){PBT=a.token;ROL=a.rol||'isci';AD=a.ad||''}}catch(e){}
const LS='wms-v1',QK='wms-kuyruk';
let Q=[];try{Q=JSON.parse(localStorage.getItem(QK)||'[]');Q.forEach(o=>delete o.inflight)}catch(e){Q=[]}
const qSave=()=>{try{localStorage.setItem(QK,JSON.stringify(Q))}catch(e){}};
const newId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,10);
const remote=()=>PB?!!PBT:!!sb;
function lsLoad(){try{const d=JSON.parse(localStorage.getItem(LS)||'{}');for(const c in S)for(const[k,v]of Object.entries(d[c]||{}))S[c].set(k,v)}catch(e){}}
function lsSave(){try{const d={};for(const c in S)d[c]=Object.fromEntries(S[c]);localStorage.setItem(LS,JSON.stringify(d))}catch(e){}}
// op → change here; f(col,id) limits it to some docs (re-applying waiting ops on top of fresh server data)
function apply(op,f){
  const setD=(c,i,v)=>{if(!f||f(c,i))v==null?S[c].delete(i):S[c].set(i,v)};
  switch(op.t){
    case 'put':setD(op.col,op.id,op.val);break;
    case 'sil':setD(op.col,op.id,null);break;
    case 'stok':{const id=key(op.raf+'|'+op.bc),c=S.stock.get(id);setD('stock',id,{shelf:op.raf,barcode:op.bc,qty:Math.max(0,(c?.qty||0)+op.n),at:op.at});break}
    case 'topla':case 'sifirla':{const id=key(op.no),o=S.orders.get(id);if(!o||o.status==='done')break;
      if(op.t==='sifirla'){setD('orders',id,{...o,picked:{}});break}
      const it=o.items.find(i=>i.barcode===op.bc);if(!it)break;
      const pk={...(o.picked||{})};pk[op.bc]=Math.min(it.qty,(pk[op.bc]||0)+(op.n||1));setD('orders',id,{...o,picked:pk});break}
    case 'bitir':{const id=key(op.no),o=S.orders.get(id);if(!o||o.status==='done')break;
      for(const r of op.rows)apply({t:'stok',raf:r.shelf,bc:r.barcode,n:-r.qty,at:op.at},f);
      setD('orders',id,{...o,status:'done',doneAt:op.at,doneBy:AD||undefined,taken:op.rows});break}
    case 'yerlestir':{const id=key(op.no),o=S.invoices.get(id);if(!o)break;const l=o.lines.find(x=>x.barcode===op.bc);if(!l)break;
      const m=op.n<0?Math.max(op.n,-l.placed):op.n;if(!m)break;
      apply({t:'stok',raf:op.raf,bc:op.bc,n:m,at:op.at},f);
      const lines=o.lines.map(x=>x===l?{...x,placed:x.placed+m}:x),done=lines.every(x=>x.placed>=x.qty);
      const v={...o,lines,status:done?'done':'open'};if(done)v.doneAt=o.doneAt||op.at;else delete v.doneAt;
      setD('invoices',id,v);break}
  }
}
function doOp(op){
  op.uid=newId();op.at=Date.now();
  apply(op);
  if(remote()){Q.push(op);qSave()} // else: trial on this device only
  lsSave();
  try{render()}catch(e){console.error(e)} // a drawing error must never lose the change
  if(remote()){stat();flush()}
}
const put=(col,id,val)=>doOp({t:'put',col,id,val});
const del=(col,id)=>doOp({t:'sil',col,id});
// fresh docs from the server (answer, live update, reload) + waiting ops on top
let rtT=0;
function srv(docs){
  const t=new Set;
  for(const d of docs){if(!S[d.col])continue;d.data==null?S[d.col].delete(d.k):S[d.col].set(d.k,d.data);t.add(d.col+'|'+d.k)}
  if(!t.size)return;
  const f=(c,i)=>t.has(c+'|'+i);
  for(const op of Q)if(!op.inflight)apply(op,f);
  clearTimeout(rtT);rtT=setTimeout(()=>{lsSave();render()},120);
}
async function send(op){
  const{inflight,...body}=op;
  if(PB){
    let r;
    try{r=await fetch(PBU+'/api/depo/islem',{method:'POST',headers:{'Content-Type':'application/json',Authorization:PBT},body:JSON.stringify(body)})}catch(e){throw{message:'Bağlantı yok'}}
    const j=await r.json().catch(()=>({}));
    if(r.ok)return j;
    if(r.status===401)throw{giris:true,message:'Oturum süresi doldu'};
    if(r.status>=400&&r.status<500)throw{kesin:true,message:String(j.message||'Hata').replace(/\.$/,'')};
    throw{message:'Sunucu hatası'};
  }
  // online version (Supabase)
  const chk=({error})=>{if(error)throw /fetch|network|load failed|timeout/i.test(error.message)?{message:error.message}:{kesin:true,message:error.message}};
  const now=()=>new Date().toISOString();
  const up=(col,id)=>{const v=S[col].get(id);return v?sb.from('docs').upsert({col,id,data:v,updated_at:now()}).then(chk):null};
  const rpc=(raf,bc,n)=>sb.rpc('add_stock',{p_id:key(raf+'|'+bc),p_shelf:raf,p_barcode:bc,p_delta:n}).then(chk);
  switch(op.t){
    case 'put':return sb.from('docs').upsert({col:op.col,id:op.id,data:op.val,updated_at:now()}).then(chk);
    case 'sil':return sb.from('docs').delete().eq('col',op.col).eq('id',op.id).then(chk);
    case 'stok':return rpc(op.raf,op.bc,op.n);
    case 'topla':case 'sifirla':return up('orders',key(op.no));
    case 'bitir':for(const r of op.rows)await rpc(r.shelf,r.barcode,-r.qty);return up('orders',key(op.no));
    case 'yerlestir':await rpc(op.raf,op.bc,op.n);return up('invoices',key(op.no));
  }
}
let busy=false,retryT=0,reT=0;
async function flush(){
  if(busy||!Q.length||!remote())return;busy=true;
  try{
    while(Q.length){
      const op=Q[0];op.inflight=true;let r;
      try{r=await send(op)}
      catch(e){
        op.inflight=false;
        if(e?.kesin){Q.shift();qSave();flash('Kaydedilmedi: '+e.message,true);clearTimeout(reT);reT=setTimeout(()=>loadAll().catch(()=>{}),300);continue}
        if(e?.giris)toLogin();
        break; // no connection: later
      }
      Q.shift();qSave();
      if(r?.docs?.length)srv(r.docs);
      if(r?.notlar?.length)flash('Not: '+r.notlar.join(' · '),true);
    }
  }finally{busy=false;stat();clearTimeout(retryT);if(Q.length)retryT=setTimeout(flush,8000)}
}
// many rows at once (imports): needs the connection, sent in blocks of 500
async function putMany(col,entries,prog){
  for(const[id,val]of entries)S[col].set(id,val);
  lsSave();render();
  if(!remote())return;
  for(let i=0;i<entries.length;i+=500){
    const part=entries.slice(i,i+500);
    if(PB){
      const r=await fetch(PBU+'/api/depo/islem',{method:'POST',headers:{'Content-Type':'application/json',Authorization:PBT},body:JSON.stringify({uid:newId(),t:'toplu',col,items:part})}).catch(()=>null);
      if(!r)throw new Error('Sunucuya bağlanılamıyor');
      if(!r.ok)throw new Error(String((await r.json().catch(()=>({}))).message||'Sunucu hatası').replace(/\.$/,''));
    }else{
      const now=new Date().toISOString();
      const {error}=await sb.from('docs').upsert(part.map(([id,data])=>({col,id,data,updated_at:now})));
      if(error)throw error;
    }
    prog?.(Math.min(i+500,entries.length),entries.length);
  }
}
let flashEl=null;
function flash(t,err){const el=flashEl||$('rMsg');el.textContent=t;el.className='msg'+(err?' err':'')}

/* ---------- helpers ---------- */
const stockOf=bc=>[...S.stock.values()].filter(s=>s.barcode===bc&&s.qty>0).sort((a,b)=>b.qty-a.qty);
const onShelf=sh=>[...S.stock.values()].filter(s=>s.shelf===sh&&s.qty>0);
const pname=bc=>{const p=S.products.get(key(bc));if(!p)return 'Tanımsız ürün';return([p.code&&p.code!==p.barcode?p.code:'',p.name].filter(Boolean).join(' ')||'Adsız')+(p.brand?' · '+p.brand:'')+(p.variant?' · '+p.variant:'')};
/* product code → barcodes (code 0205 = 205; rebuilt after every change) */
const nk=s=>{s=String(s??'').trim().toUpperCase();return /^\d+$/.test(s)?s.replace(/^0+(?=\d)/,''):s};
let cidx=null;
function codeIdx(){if(cidx)return cidx;cidx=new Map;for(const p of S.products.values()){if(!p.code)continue;const k=nk(p.code);if(!cidx.has(k))cidx.set(k,[]);cidx.get(k).push(p.barcode)}return cidx}
// what the user scanned or typed: a barcode, or a product code → list of barcodes
function resolve(input){
  const t=String(input||'').trim();if(!t)return[];
  if(S.products.has(key(t)))return[t];
  const u=t.toUpperCase();if(S.products.has(key(u)))return[u];
  return[...new Set(codeIdx().get(nk(t))||[])];
}
// one code, several products (same code, other brand) → let the user pick
function choose(el,list,cb){
  el.className='msg';
  el.innerHTML='Bu kod birden fazla üründe var. Hangisi?<br>'+list.slice(0,12).map(bc=>`<button type="button" class="g b" style="min-height:36px;padding:4px 12px;margin:6px 6px 0 0" data-ch="${esc(bc)}">${esc(pname(bc))}</button>`).join('');
  el.onclick=e=>{const b=e.target.closest('[data-ch]');if(!b)return;el.onclick=null;cb(b.dataset.ch)};
}
const addStock=(shelf,bc,n)=>doOp({t:'stok',raf:shelf,bc,n});
function ensureProduct(bc){if(!S.products.has(key(bc)))put('products',key(bc),{barcode:bc,name:'',variant:''})}

/* ---------- tabs ---------- */
const tabs=[...document.querySelectorAll('nav button')];
function show(t){
  if(!$(t))t='home';
  tabs.forEach(b=>b.setAttribute('aria-selected',b.dataset.t===t));
  document.querySelectorAll('main section').forEach(s=>s.classList.toggle('on',s.id===t));
  const f={receive:'rShelf',find:'fQ'}[t];if(f)setTimeout(()=>foc($(f)),50);
}
tabs.forEach(b=>b.onclick=()=>{location.hash=b.dataset.t});
addEventListener('hashchange',()=>show(location.hash.slice(1)));
show(location.hash.slice(1));

/* ---------- receive ---------- */
let curShelf='';const log=[];
$('rShelf').addEventListener('keydown',e=>{
  if(e.key!=='Enter')return;e.preventDefault();
  const c=norm($('rShelf').value);if(!c)return;
  flashEl=$('rMsg');
  if(!S.shelves.has(key(c))){flash('Raf '+c+' tanımlı değil. Önce Raflar sekmesinden ekleyin.',true);$('rShelf').select();return}
  curShelf=c;$('rShelf').value=c;
  $('rShelfName').innerHTML='Seçili raf: <span class="shelf">'+esc(c)+'</span> · '+onShelf(c).reduce((a,s)=>a+s.qty,0)+' adet';
  flash('Tamam, şimdi ürünleri okutun');foc($('rProd'));
});
$('rProd').addEventListener('keydown',e=>{
  if(e.key!=='Enter')return;e.preventDefault();
  const bc=$('rProd').value.trim();if(!bc)return;
  flashEl=$('rMsg');
  // scanned a shelf label by mistake → switch shelf
  if(S.shelves.has(key(norm(bc)))){$('rShelf').value=norm(bc);$('rProd').value='';$('rShelf').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));return}
  if(!curShelf){flash('Önce rafı okutun',true);foc($('rShelf'));return}
  const n=Math.max(1,parseInt($('rQty').value)||1);
  const list=resolve(bc);
  if(list.length>1){$('rProd').value='';choose($('rMsg'),list,b=>receiveOne(b,n));return}
  receiveOne(list[0]||bc,n);
});
function receiveOne(bc,n){
  flashEl=$('rMsg');
  ensureProduct(bc);addStock(curShelf,bc,n);
  log.unshift({shelf:curShelf,bc,n,t:new Date()});log.length=Math.min(log.length,30);
  flash('+'+n+' · '+pname(bc)+' → '+curShelf);
  $('rProd').value='';$('rQty').value=1;foc($('rProd'));
  $('rShelfName').innerHTML='Seçili raf: <span class="shelf">'+esc(curShelf)+'</span> · '+onShelf(curShelf).reduce((a,s)=>a+s.qty,0)+' adet';
  renderLog();
}
function renderLog(){
  $('rLog').innerHTML=log.length?'<table class="stack"><thead><tr><th>Saat</th><th>Ürün</th><th>Raf</th><th>Adet</th><th></th></tr></thead><tbody>'+
  log.map((l,i)=>`<tr><td>${l.t.toLocaleTimeString('tr',{hour:'2-digit',minute:'2-digit'})}</td><td>${esc(pname(l.bc))}<br><span class="hint code">${esc(l.bc)}</span></td><td><span class="shelf">${esc(l.shelf)}</span></td><td>+${l.n}</td><td><button class="x" data-undo="${i}">Geri al</button></td></tr>`).join('')+'</tbody></table>':'Henüz bir şey yok';
}
$('rLog').onclick=e=>{const i=e.target.dataset.undo;if(i==null)return;const l=log[i];addStock(l.shelf,l.bc,-l.n);log.splice(i,1);renderLog();flashEl=$('rMsg');flash('Geri alındı')};

/* ---------- shelves ---------- */
const sel=new Set();
const byCode=(a,b)=>a.localeCompare(b,'en',{numeric:true});
function addShelves(codes){
  let n=0;for(const c of codes){if(!S.shelves.has(key(c))){put('shelves',key(c),{code:c});n++}sel.add(c)}
  renderShelves();$('labelBox').scrollIntoView({behavior:'smooth',block:'start'});
  return n;
}
$('s1Add').onclick=()=>{
  const c=norm($('s1Code').value).replace(/\s+/g,'-').replace(/[^A-Z0-9_-]/g,'');
  flashEl=$('sMsg');if(!c){flash('Raf kodunu yazın',true);return}
  sel.clear();const n=addShelves([c]);$('s1Code').value='';
  flash(n?'Raf eklendi: '+c+' — barkodu aşağıda hazır':'Raf '+c+' zaten var — barkodu aşağıda hazır');
};
$('s1Code').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('s1Add').click()}});
$('sAdd').onclick=()=>{
  const z=norm($('sZone').value).replace(/[^A-Z0-9]/g,'');const a=+$('sFrom').value,b=+$('sTo').value,lv=+$('sLv').value;
  flashEl=$('sMsg');
  if(!z||a<1||b<a||lv<1||(b-a+1)*lv>2000){flash('Sayıları kontrol edin (tek seferde en fazla 2000 raf)',true);return}
  const codes=[];for(let r=a;r<=b;r++)for(let l=1;l<=lv;l++)codes.push(`${z}-${String(r).padStart(2,'0')}-${l}`);
  sel.clear();const n=addShelves(codes);
  flash(n+' yeni raf eklendi; '+codes.length+' raf barkodu aşağıda yazdırmaya hazır');
};
function barcodeSvg(text,h=60,fs=20){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  try{JsBarcode(svg,text,{format:'CODE128',height:h,fontSize:fs,margin:6,displayValue:false})}catch(e){return ''}
  return svg.outerHTML;
}
const label=c=>`<div class="l lab"><b class="code">${esc(c)}</b>${barcodeSvg(c)}</div>`;
function renderLabels(){
  const codes=[...sel].sort(byCode);
  $('selN').textContent=codes.length;
  $('sPrint').disabled=!codes.length;
  $('lPrev').innerHTML=codes.length?codes.slice(0,60).map(label).join('')+(codes.length>60?`<p class="hint" style="width:100%">ve ${codes.length-60} etiket daha yazdırılacak.</p>`:''):'<p class="hint">Raf ekleyin, listeden bir rafın yanındaki «Barkod»a basın ya da birkaç raf seçin.</p>';
}
function renderShelves(){
  const q=norm($('sQ').value);
  const list=[...S.shelves.values()].filter(s=>s.code.includes(q)).sort((a,b)=>byCode(a.code,b.code));
  $('sList').innerHTML=list.length?'<div class="scroll"><table><thead><tr><th>✓</th><th>Raf</th><th>Adet</th><th>Ürünler</th><th></th></tr></thead><tbody>'+
  list.slice(0,500).map(s=>{const st=onShelf(s.code);return `<tr><td><input type="checkbox" style="width:22px;min-height:22px" data-sel="${esc(s.code)}" ${sel.has(s.code)?'checked':''} aria-label="Seç"></td><td><span class="shelf">${esc(s.code)}</span></td><td>${st.reduce((a,x)=>a+x.qty,0)}</td><td>${st.length}</td><td style="white-space:nowrap"><button class="g b" style="min-height:36px;padding:4px 12px" data-bc="${esc(s.code)}">Barkod</button> ${st.length?'':`<button class="x yon" data-del="${esc(s.code)}">Sil</button>`}</td></tr>`}).join('')+
  '</tbody></table></div>'+(list.length>500?'<p class="hint">İlk 500 gösteriliyor. Filtreyi kullanın.</p>':''):'<p class="hint">Henüz raf yok. Yukarıdan raf veya raf grubu ekleyin.</p>';
  renderLabels();
}
$('sQ').oninput=renderShelves;
$('sList').onchange=e=>{const c=e.target.dataset.sel;if(c==null)return;e.target.checked?sel.add(c):sel.delete(c);renderShelves()};
$('sList').onclick=e=>{
  const d=e.target.dataset.del;if(d){del('shelves',key(d));sel.delete(d);return}
  const b=e.target.dataset.bc;if(b){sel.clear();sel.add(b);renderShelves();$('labelBox').scrollIntoView({behavior:'smooth',block:'start'})}
};
$('sAll').onclick=()=>{const q=norm($('sQ').value);const l=[...S.shelves.values()].filter(s=>s.code.includes(q));const all=l.length&&l.every(s=>sel.has(s.code));l.forEach(s=>all?sel.delete(s.code):sel.add(s.code));renderShelves()};
$('sClear').onclick=()=>{sel.clear();renderShelves()};
const SIZES={
  'a4-3':{page:'A4',margin:'8mm',cols:3,w:'auto',h:'auto',font:'24px'},
  'a4-2':{page:'A4',margin:'8mm',cols:2,w:'auto',h:'auto',font:'34px'},
  'roll':{page:'50mm 30mm',margin:'0',cols:1,w:'50mm',h:'30mm',font:'14px',each:true},
  'roll2':{page:'100mm 50mm',margin:'0',cols:1,w:'100mm',h:'50mm',font:'26px',each:true}
};
try{const v=localStorage.getItem('wms-lsize');if(v&&SIZES[v])$('lSize').value=v}catch(e){}
$('lSize').onchange=()=>{try{localStorage.setItem('wms-lsize',$('lSize').value)}catch(e){}};
$('sPrint').onclick=()=>{
  const z=SIZES[$('lSize').value];const codes=[...sel].sort(byCode);
  const css=`@page{size:${z.page};margin:${z.margin}}#printArea .g{grid-template-columns:repeat(${z.cols},1fr);gap:${z.each?0:'4mm'}}#printArea .l{${z.each?`width:${z.w};height:${z.h};border:0;padding:1.5mm 2mm;break-after:page;display:flex;flex-direction:column;justify-content:center;overflow:hidden`:''}}#printArea .l b{font-size:${z.font}}`;
  $('printArea').innerHTML=`<style>${css}</style><div class="g">`+codes.map(c=>`<div class="l"><b>${esc(c)}</b>${barcodeSvg(c,z.each?40:60)}</div>`).join('')+'</div>';
  setTimeout(()=>print(),150);
};

/* ---------- products ---------- */
$('pAdd').onclick=()=>{
  const bc=$('pCode').value.trim();if(!bc)return;
  const old=S.products.get(key(bc))||{};
  put('products',key(bc),{...old,barcode:bc,code:$('pKod').value.trim(),name:$('pName').value.trim(),variant:$('pVar').value.trim()});
  ['pCode','pKod','pName','pVar'].forEach(i=>$(i).value='');foc($('pCode'));
};
$('pCode').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();const l=resolve($('pCode').value);const p=l.length===1&&S.products.get(key(l[0]));if(p){$('pCode').value=p.barcode;$('pKod').value=p.code||'';$('pName').value=p.name||'';$('pVar').value=p.variant||''}foc($('pName'))}});
function renderProducts(){
  const q=$('pQ').value.trim().toLocaleLowerCase('tr');
  let list=[...S.products.values()];
  if(q)list=list.filter(p=>ptext(p).includes(q));
  const tot=list.length;
  list=list.sort((a,b)=>(a.name||'\uffff').localeCompare(b.name||'\uffff','tr')).slice(0,400);
  $('pList').innerHTML=list.length?'<p class="hint">'+tot+' ürün'+(tot>400?' · ilk 400 gösteriliyor, aramayı daraltın':'')+'</p><table class="stack"><thead><tr><th>Ürün</th><th>Kod</th><th>Barkod</th><th>Stok</th><th>Raflar</th><th></th></tr></thead><tbody>'+
  list.map(p=>{const st=stockOf(p.barcode);return `<tr><td>${esc(p.name||'Adsız')}${p.brand?' · '+esc(p.brand):''}${p.variant?' · '+esc(p.variant):''}</td><td class="code">${esc(p.code||'')}</td><td class="code">${esc(p.barcode)}</td><td><b>${st.reduce((a,s)=>a+s.qty,0)}</b></td><td>${st.map(s=>`<span class="shelf">${esc(s.shelf)}</span> ×${s.qty}`).join(' ')}</td><td><button class="x" data-edit="${esc(p.barcode)}" style="color:inherit">Düzenle</button></td></tr>`}).join('')+'</tbody></table>':'<p class="hint">Ürün yok.</p>';
}
$('pQ').oninput=renderProducts;
const ptext=p=>(p.barcode+' '+(p.code||'')+' '+(p.name||'')+' '+(p.variant||'')+' '+(p.brand||'')).toLocaleLowerCase('tr');
$('pList').onclick=e=>{const bc=e.target.dataset.edit;if(bc==null)return;const p=S.products.get(key(bc));$('pCode').value=p.barcode;$('pKod').value=p.code||'';$('pName').value=p.name||'';$('pVar').value=p.variant||'';foc($('pName'));scrollTo({top:0,behavior:'smooth'})};

/* ---------- find ---------- */
function renderFind(){
  const q=$('fQ').value.trim();if(!q){$('fRes').innerHTML='';return}
  const Q=norm(q);
  if(S.shelves.has(key(Q))){
    const st=onShelf(Q);
    $('fRes').innerHTML=`<div class="card"><h3 style="margin-top:0">Raf içeriği <span class="shelf">${esc(Q)}</span></h3>`+(st.length?'<table class="stack"><thead><tr><th>Ürün</th><th>Barkod</th><th>Adet</th></tr></thead><tbody>'+st.map(s=>`<tr><td>${esc(pname(s.barcode))}</td><td class="code">${esc(s.barcode)}</td><td><b>${s.qty}</b></td></tr>`).join('')+'</tbody></table>':'<p class="hint">Raf boş</p>')+'</div>';return;
  }
  const lq=q.toLocaleLowerCase('tr'),exact=new Set(resolve(q));
  const ps=[...exact].map(b=>S.products.get(key(b))).filter(Boolean).concat([...S.products.values()].filter(p=>!exact.has(p.barcode)&&ptext(p).includes(lq))).slice(0,30);
  $('fRes').innerHTML=ps.length?ps.map(p=>{const st=stockOf(p.barcode);return `<div class="card" style="margin-bottom:10px"><b>${esc(pname(p.barcode))}</b> <span class="hint code">${esc(p.barcode)}</span><div style="margin-top:6px">${st.length?st.map(s=>`<span class="shelf">${esc(s.shelf)}</span> ×${s.qty}`).join('&nbsp; '):'<span class="msg err">Stok yok</span>'}</div></div>`}).join(''):'<p class="hint">Sonuç bulunamadı</p>';
}
$('fQ').oninput=renderFind;
$('fQ').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();renderFind();$('fQ').select()}});

/* ---------- orders ---------- */
let lines=[];
$('newOrderBtn').onclick=()=>{lines=[];$('oNo').value='';$('oCust').value='';$('oMsg').textContent='';renderLines();$('dlg').showModal();foc($('oNo'))};
$('oCancel').onclick=()=>$('dlg').close();
function addLine(){
  const raw=$('oProd').value.trim();if(!raw)return;const n=Math.max(1,parseInt($('oQty').value)||1);
  const go=bc=>{const l=lines.find(x=>x.barcode===bc);l?l.qty+=n:lines.push({barcode:bc,qty:n});$('oMsg').className='msg err';$('oMsg').textContent='';$('oQty').value=1;foc($('oProd'));renderLines()};
  const list=resolve(raw);$('oProd').value='';
  if(list.length>1){choose($('oMsg'),list,go);return}
  go(list[0]||raw);
}
$('oAddLine').onclick=addLine;
$('oProd').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();addLine()}});
$('oNo').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();foc($('oProd'))}});
function renderLines(){
  $('oLines').innerHTML=lines.length?'<table><thead><tr><th>Ürün</th><th>Adet</th><th>Mevcut</th><th></th></tr></thead><tbody>'+lines.map((l,i)=>{const av=stockOf(l.barcode).reduce((a,s)=>a+s.qty,0);return `<tr><td>${esc(pname(l.barcode))}<br><span class="hint code">${esc(l.barcode)}</span></td><td>${l.qty}</td><td style="${av<l.qty?'color:var(--bad);font-weight:700':''}">${av}</td><td><button class="x" data-rm="${i}">×</button></td></tr>`}).join('')+'</tbody></table>':'<p class="hint">Siparişe ürün ekleyin</p>';
}
$('oLines').onclick=e=>{const i=e.target.dataset.rm;if(i!=null){lines.splice(i,1);renderLines()}};
$('oSave').onclick=()=>{
  const no=$('oNo').value.trim();
  if(!no){$('oMsg').textContent='Sipariş numarasını yazın';return}
  if(S.orders.has(key(no))){$('oMsg').textContent='Bu numarayla bir sipariş zaten var';return}
  if(!lines.length){$('oMsg').textContent='En az bir ürün ekleyin';return}
  put('orders',key(no),{no,channel:$('oCh').value,customer:$('oCust').value.trim(),items:lines,status:'new',created:Date.now(),picked:{}});
  $('dlg').close();openPick(no);
};
function plan(o){
  // allocate each item from shelves, largest stock first; then sort by shelf code = walking route
  const rows=[],short=[];
  for(const it of o.items){let need=it.qty;for(const s of stockOf(it.barcode)){if(!need)break;const t=Math.min(need,s.qty);rows.push({shelf:s.shelf,barcode:it.barcode,qty:t});need-=t}if(need)short.push({barcode:it.barcode,qty:need})}
  rows.sort((a,b)=>a.shelf.localeCompare(b.shelf,'en',{numeric:true}));
  return{rows,short};
}
const fmtD=t=>new Date(t).toLocaleString('tr',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
function renderOrders(){
  const f=$('oFilter').value;
  const list=[...S.orders.values()].filter(o=>f==='all'||(f==='done'?o.status==='done':o.status!=='done')).sort((a,b)=>b.created-a.created);
  $('oList').innerHTML=list.length?'<table class="stack"><thead><tr><th>Sipariş no</th><th>Kanal</th><th>Adet</th><th>Tarih</th><th>Durum</th><th></th></tr></thead><tbody>'+
  list.slice(0,300).map(o=>`<tr><td class="code"><b>${esc(o.no)}</b></td><td>${esc(o.channel)}</td><td>${o.items.reduce((a,i)=>a+i.qty,0)}</td><td>${fmtD(o.created)}</td><td>${o.status==='done'?'<span class="pill ok">Tamamlandı</span>':'<span class="pill new">Yeni</span>'}</td><td><button class="g b" data-open="${esc(o.no)}">${o.status==='done'?'Görüntüle':'Hazırla'}</button></td></tr>`).join('')+'</tbody></table>':'<p class="hint">Burada sipariş yok.</p>';
  const nw=[...S.orders.values()].filter(o=>o.status!=='done').sort((a,b)=>a.created-b.created);
  $('homeOrders').innerHTML=nw.length?nw.slice(0,8).map(o=>`<div class="row" style="justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line)"><span><b class="code">${esc(o.no)}</b> · ${esc(o.channel)} · ${o.items.reduce((a,i)=>a+i.qty,0)} adet</span><button class="g b" data-open="${esc(o.no)}">Hazırla</button></div>`).join(''):'<p class="hint">Bekleyen sipariş yok</p>'.replace(' 👌','');
}
$('oFilter').onchange=renderOrders;
document.addEventListener('click',e=>{const n=e.target.dataset.open;if(n!=null){location.hash='orders';openPick(n)}});
let pickNo=null;
function openPick(no){pickNo=no;renderPick();$('pick').scrollIntoView({behavior:'smooth'});setTimeout(()=>foc($('pkScan')),300)}
function renderPick(){
  const o=S.orders.get(key(pickNo||''));const el=$('pick');
  if(!o){el.style.display='none';return}
  el.style.display='block';
  const head=`<div class="row" style="justify-content:space-between"><h2 style="margin:0">Sipariş <span class="code">${esc(o.no)}</span> · ${esc(o.channel)}</h2><button class="g b" id="pkClose">Kapat</button></div>${o.customer?`<p class="hint">Müşteri: ${esc(o.customer)}</p>`:''}`;
  if(o.status==='done'){
    el.innerHTML=head+`<p><span class="pill ok">Tamamlandı</span> ${o.doneAt?fmtD(o.doneAt):''}</p><table class="stack"><thead><tr><th>Raf</th><th>Ürün</th><th>Adet</th></tr></thead><tbody>`+(o.taken||[]).map(r=>`<tr><td><span class="shelf">${esc(r.shelf)}</span></td><td>${esc(pname(r.barcode))}</td><td>${r.qty}</td></tr>`).join('')+'</tbody></table>';
    return;
  }
  const {rows,short}=plan(o),pk=o.picked||{};
  const total=rows.reduce((a,r)=>a+r.qty,0),got=Object.values(pk).reduce((a,b)=>a+b,0);
  el.innerHTML=head+
  `<label style="margin-top:10px">Raftan aldığınız her ürünü okutun<span class="scanrow"><input id="pkScan" class="big code" autocomplete="off"><button type="button" class="cam" data-scan="pkScan" aria-label="Kamerayla okut"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10 8v8M14 8v8M17 8v8"/></svg></button></span></label><div id="pkMsg" class="msg"></div>`+
  `<p><b>${got}</b> / <b>${total}</b> adet · rota raf sırasına göre</p>`+
  '<table class="stack"><thead><tr><th>Raf</th><th>Ürün</th><th>Barkod</th><th>Adet</th><th>Alınan</th></tr></thead><tbody>'+
  (()=>{const left={...pk};return rows.map(r=>{const t=Math.min(left[r.barcode]||0,r.qty);left[r.barcode]=(left[r.barcode]||0)-t;return `<tr class="${t>=r.qty?'done':''}"><td><span class="shelf">${esc(r.shelf)}</span></td><td>${esc(pname(r.barcode))}${(o.items.find(i=>i.barcode===r.barcode)||{}).note?'<br><span class="hint">'+esc(o.items.find(i=>i.barcode===r.barcode).note)+'</span>':''}</td><td class="code">${esc(r.barcode)}</td><td><b>${r.qty}</b></td><td>${t}/${r.qty}</td></tr>`}).join('')})()+'</tbody></table>'+
  (short.length?`<div class="msg err">Stokta eksik: ${short.map(s=>esc(pname(s.barcode))+' ×'+s.qty).join(', ')}</div>`:'')+
  `<div class="row" style="justify-content:space-between;margin-top:14px"><button class="x yon" id="pkDel">Siparişi sil</button><span class="row"><button class="g b" id="pkReset">Okutmaları sıfırla</button><button class="b" id="pkDone" ${short.length?'disabled':''}>Hazırlandı — stoktan düş</button></span></div>`;
  $('pkClose').onclick=()=>{pickNo=null;renderPick()};
  $('pkDel').onclick=()=>{if($('pkDel').dataset.sure){del('orders',key(o.no));pickNo=null;renderPick()}else{$('pkDel').dataset.sure=1;$('pkDel').textContent='Onaylamak için tekrar basın'}};
  $('pkReset').onclick=()=>doOp({t:'sifirla',no:o.no});
  $('pkDone').onclick=()=>{
    if(got<total&&!$('pkDone').dataset.sure){$('pkDone').dataset.sure=1;$('pkDone').textContent=`Hepsi okutulmadı (${got}/${total}). onaylamak için basın`;return}
    doOp({t:'bitir',no:o.no,rows:rows.map(({shelf,barcode,qty})=>({shelf,barcode,qty}))});
  };
  $('pkScan').addEventListener('keydown',e=>{
    if(e.key!=='Enter')return;e.preventDefault();
    const raw=$('pkScan').value.trim();$('pkScan').value='';if(!raw)return;
    const bc=o.items.some(i=>i.barcode===raw)?raw:(resolve(raw).find(b=>o.items.some(i=>i.barcode===b))||raw);
    const need=o.items.find(i=>i.barcode===bc);const m=$('pkMsg');
    if(!need){m.textContent='⚠ Bu ürün siparişte yok!';m.className='msg err';return}
    if((pk[bc]||0)>=need.qty){m.textContent='Bu üründen tüm adet alındı';m.className='msg err';return}
    doOp({t:'topla',no:o.no,bc,n:1});
    setTimeout(()=>{$('pkMsg').textContent='✓ '+pname(bc);foc($('pkScan'))},0);
  });
}

/* ---------- Excel (SheetJS loads only when a file is picked) ---------- */
let xlsxP=null;
function loadXlsx(){
  return xlsxP||(xlsxP=new Promise((ok,no)=>{
    if(window.XLSX)return ok(window.XLSX);
    const s=document.createElement('script');s.src='vendor/xlsx.full.min.js';
    s.onload=()=>ok(window.XLSX);s.onerror=()=>{xlsxP=null;no(new Error('Excel okuyucu yüklenemedi'))};
    document.head.appendChild(s);
  }));
}
async function readBook(file){const X=await loadXlsx();return X.read(await file.arrayBuffer(),{type:'array',cellDates:true})}
const sheetRows=ws=>window.XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:''});
const ymd=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const cellStr=v=>v==null?'':v instanceof Date?ymd(v):typeof v==='number'?String(v):String(v).trim();
// Turkish-safe compare: "Ürün Cinsi" → "urun cinsi"
const fold=s=>String(s??'').toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i').trim();
const colOf=(row,re)=>row.findIndex(c=>re.test(fold(c)));
const pause=()=>new Promise(r=>setTimeout(r,0));

/* ---------- branch shortage list → order ("2 seri" × asorti) ---------- */
// "S2 M2 L2"=6, "STD 20"=20, "STD-10"=10, "S/M-1 M/L-2 L/XL-1"=4, "36-2 38-2"=4; plain "STD" → 0 (ask)
const perSeri=a=>{let n=0;String(a||'').replace(/(\d{2}|[a-zçğıöşü\/]+)\s*[-:x]?\s*(\d{1,3})(?!\d)/gi,(m,z,c)=>{n+=+c;return m});return n};
const ORD_RE=/^(\d+)\s*(seri|adet|ad|pcs)?\.?$/i;
let xo=null;
$('xFile').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';if(!f)return;
  const m=$('xMsg');m.className='msg';m.textContent='Dosya okunuyor…';await pause();
  try{
    const wb=await readBook(f);let best=null;
    for(const n of wb.SheetNames){
      const R=sheetRows(wb.Sheets[n]);if(!R.length)continue;
      const W=Math.max(...R.slice(0,60).map(r=>r.length));
      const score=i=>R.filter(r=>/^[A-Z0-9ÇĞİÖŞÜ][A-Z0-9ÇĞİÖŞÜ-]{7,15}$/.test(cellStr(r[i]))&&/\d/.test(cellStr(r[i]))).length;
      let code=-1,cs=0;for(let i=0;i<W;i++){const v=score(i);if(v>cs){cs=v;code=i}}
      if(code<0)continue;
      let ord=-1,os=0;for(let i=0;i<W;i++){if(i===code)continue;const v=R.filter(r=>{const t=cellStr(r[i]);return /[a-z]/i.test(t)&&ORD_RE.test(t)}).length;if(v>os){os=v;ord=i}}
      if(!best||cs>best.cs)best={R,code,ord,cs,sheet:n};
    }
    if(!best||best.ord<0){m.className='msg err';m.textContent='Dosyada ürün kodu ve «seri / adet» sütunu bulunamadı';return}
    const{R,code,ord}=best;
    // asorti: the column (other than code/order) whose cells give a size count most often
    const W=Math.max(...R.slice(0,60).map(r=>r.length));let aso=-1,as=0;
    for(let i=0;i<W;i++){if(i===code||i===ord)continue;const v=R.filter(r=>{const t=cellStr(r[i]),c=cellStr(r[code]);return t.length<=30&&/[a-z]/i.test(t)&&!(c&&t.includes(c))&&(perSeri(t)>0||/^std$/i.test(t))}).length;if(v>as){as=v;aso=i}}
    const br=cellStr(R.slice(0,3).flat().find(c=>{const t=cellStr(c);return t&&!/^\d+$/.test(t)&&t.length<40})||'');
    const lines=[];
    for(const r of R){
      const c=cellStr(r[code]),o=cellStr(r[ord]),mm=o.match(ORD_RE);
      if(!/^[A-Z0-9ÇĞİÖŞÜ][A-Z0-9ÇĞİÖŞÜ-]{7,15}$/.test(c)||!mm||!(+mm[1]>0))continue;
      const seri=!/^(adet|ad|pcs)$/i.test(mm[2]||'');
      const ps=seri?perSeri(aso>=0?r[aso]:''):1;
      lines.push({code:c,variant:cellStr(r[code+1]),name:cellStr(r[code+2]),order:o,n:+mm[1],seri,aso:aso>=0?cellStr(r[aso]):'',ps});
    }
    if(!lines.length){m.className='msg err';m.textContent='Siparişli satır bulunamadı';return}
    xo={file:f.name,lines};
    const d=new Date();$('xBr').value=br;
    $('xNo').value=(br?fold(br).toUpperCase().replace(/[^A-Z0-9]+/g,''):'SUBE')+'-'+ymd(d).replace(/-/g,'');
    m.textContent='';$('xMap').classList.remove('hide');renderX();
  }catch(err){m.className='msg err';m.textContent='Dosya okunamadı: '+err.message}
};
const xQty=l=>l.n*(l.ps||0);
function renderX(){
  const L=xo.lines,miss=L.filter(l=>!l.ps).length,tot=L.reduce((a,l)=>a+xQty(l),0);
  $('xPrev').innerHTML=`<p class="hint" style="margin:0 0 6px">${L.length} satır · ${tot} adet${miss?` · <b style="color:var(--uyari)">${miss} satırda seri adedi bilinmiyor, yazın</b>`:''}</p><table><thead><tr><th>Ürün</th><th>Renk</th><th>Sipariş</th><th>Asorti</th><th>Seri adedi</th><th>Adet</th><th>Stok</th></tr></thead><tbody>`+
  L.map((l,i)=>{const av=stockOf(l.code).reduce((a,s)=>a+s.qty,0),q=xQty(l);return `<tr><td><span class="code">${esc(l.code)}</span><br><span class="hint">${esc(l.name)}</span></td><td>${esc(l.variant)}</td><td>${esc(l.order)}</td><td>${esc(l.aso)}</td><td>${l.seri?`<input data-ps="${i}" type="number" min="0" value="${l.ps||''}" style="width:72px;min-height:36px${l.ps?'':';outline:2px solid var(--uyari)'}">`:'—'}</td><td><b>${q||'?'}</b></td><td style="${av<q?'color:var(--uyari);font-weight:700':''}">${av}</td></tr>`}).join('')+'</tbody></table>';
  $('xSave').disabled=!!miss;
}
$('xPrev').oninput=e=>{const i=e.target.dataset.ps;if(i==null)return;xo.lines[i].ps=Math.max(0,parseInt(e.target.value)||0);
  const tr=e.target.closest('tr');tr.children[5].innerHTML='<b>'+(xQty(xo.lines[i])||'?')+'</b>';e.target.style.outline=xo.lines[i].ps?'':'2px solid var(--uyari)';
  const miss=xo.lines.filter(l=>!l.ps).length;$('xSave').disabled=!!miss;};
$('xPrev').addEventListener('change',()=>{if(xo)renderX()});
$('xCancel').onclick=()=>{xo=null;$('xMap').classList.add('hide');$('xMsg').textContent=''};
$('xSave').onclick=async()=>{
  const m=$('xMsg'),no=$('xNo').value.trim();
  if(!no){m.className='msg err';m.textContent='Sipariş numarasını yazın';return}
  if(S.orders.has(key(no))){m.className='msg err';m.textContent='Bu numarayla bir sipariş zaten var';return}
  // one line per product (stock is per product code); colours go into the note
  const by=new Map;
  for(const l of xo.lines){const q=xQty(l);if(!q)continue;const it=by.get(l.code);const nt=(l.variant?l.variant+' ':'')+l.order;
    if(it){it.qty+=q;it.note+=' · '+nt}else by.set(l.code,{barcode:l.code,qty:q,note:nt,name:l.name})}
  const items=[...by.values()];
  const fresh=items.filter(i=>!S.products.has(key(i.barcode))).map(i=>[key(i.barcode),{barcode:i.barcode,code:i.barcode,name:i.name,variant:'',src:'siparis'}]);
  $('xSave').disabled=true;
  try{if(fresh.length)await putMany('products',fresh)}catch(err){m.className='msg err';m.textContent='Ürünler kaydedilemedi: '+err.message;$('xSave').disabled=false;return}
  put('orders',key(no),{no,channel:'Şube',customer:$('xBr').value.trim(),file:xo.file,items:items.map(({barcode,qty,note})=>({barcode,qty,note})),status:'new',created:Date.now(),picked:{}});
  xo=null;$('xMap').classList.add('hide');m.className='msg';m.textContent='Sipariş kaydedildi: '+items.length+' ürün, '+items.reduce((a,i)=>a+i.qty,0)+' adet';
  openPick(no);
};

/* ---------- dashboard → products ---------- */
$('dFile').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';if(!f)return;
  const m=$('dMsg');m.className='msg';m.textContent='Dosya okunuyor…';await pause();
  try{
    const wb=await readBook(f);
    const sheet=re=>{const n=wb.SheetNames.find(n=>re.test(fold(n)));return n?sheetRows(wb.Sheets[n]):null};
    const found=new Map; // barcode → product
    // 1) kod sözlüğü: Model = barcode, "Stok Adı" = "<kod> <ad>"
    const sz=sheet(/sozlug/);let nSz=0;
    if(sz){
      const h=sz.findIndex(r=>r.some(c=>fold(c)==='model'));
      if(h>=0){
        const H=sz[h],iM=colOf(H,/^model/),iS=colOf(H,/^stok/),iSe=colOf(H,/^sezon/),iMa=colOf(H,/^marka/),iC=colOf(H,/cinsi/),iG=colOf(H,/grubu/);
        for(const r of sz.slice(h+1)){
          const bc=cellStr(r[iM]);if(!bc||/^adi$/i.test(cellStr(r[iS])))continue;
          const ad=cellStr(r[iS]),mm=ad.match(/^(\S*\d\S*)\s+(.+)$/);
          found.set(bc,{barcode:bc,code:mm?mm[1]:'',name:mm?mm[2]:ad,variant:'',brand:cellStr(r[iMa]),season:iSe>=0?cellStr(r[iSe]):'',kind:iC>=0?cellStr(r[iC]):'',group:iG>=0?cellStr(r[iG]):'',src:'dashboard'});
          nSz++;
        }
      }
    }
    // 2) Toplam: codes the dictionary does not have yet (barcode = the code itself)
    const tp=sheet(/^toplam$/);let nTp=0;
    if(tp&&tp.length){
      const h=Math.max(0,tp.findIndex(r=>r.some(c=>fold(c)==='kod')));
      const H=tp[h],iK=colOf(H,/^kod$/),iF=colOf(H,/^firma/),iC=colOf(H,/cinsi/);
      if(iK>=0){
        const have=new Set([...found.values()].map(p=>nk(p.code)).filter(Boolean));
        for(const r of tp.slice(h+1)){
          const kod=cellStr(r[iK]);if(!kod||have.has(nk(kod)))continue;
          const firma=iF>=0?cellStr(r[iF]):'',old=found.get(kod);
          if(old){if(firma&&!old.brand.split(' / ').includes(firma))old.brand+=' / '+firma;continue}
          found.set(kod,{barcode:kod,code:kod,name:iC>=0?cellStr(r[iC]):'',variant:'',brand:firma,src:'dashboard'});nTp++;
        }
      }
    }
    if(!found.size){m.className='msg err';m.textContent='Bu dosyada «kod sözlüğü» ya da «Toplam» sayfası bulunamadı';return}
    // merge: names typed in the app win over the file
    const out=[];let nNew=0;
    for(const np of found.values()){
      const id=key(np.barcode),old=S.products.get(id);
      const val=old?{...old,...np,name:old.name&&old.src!=='dashboard'?old.name:np.name,variant:old.variant||''}:np;
      if(old&&JSON.stringify(old)===JSON.stringify(val))continue;
      if(!old)nNew++;out.push([id,val]);
    }
    if(!out.length){m.textContent='Değişiklik yok: '+found.size+' ürünün hepsi zaten güncel';return}
    m.textContent=out.length+' ürün kaydediliyor…';
    await putMany('products',out,(d,t)=>{m.textContent=d+' / '+t+' ürün kaydedildi…'});
    m.textContent=`Tamam: ${nNew} yeni, ${out.length-nNew} güncellenen ürün (sözlükten ${nSz}, Toplam'dan sözlükte olmayan ${nTp} kod). Toplam ${S.products.size} ürün.`;
  }catch(err){m.className='msg err';m.textContent='Aktarılamadı: '+(err.message||err)}
};

/* ---------- invoices ---------- */
const IF=[ // field, label, header pattern (first match wins, each column used once)
  ['barcode','Barkod',/barkod|barcode|ean|gtin/],
  ['code','Ürün kodu',/kod|model|code|sku/],
  ['name','Ürün adı',/urun|aciklama|cins|tanim|isim|^ad|adi$|description|malzeme|mal |hizmet/],
  ['variant','Renk / beden',/renk|beden|varyant|color|size/],
  ['qty','Adet',/adet|miktar|qty|quantity|sayi/]
];
let imp=null; // {rows, hdr, map:{field:col}, file}
function guessMap(H){
  const map={},used=new Set;
  for(const[f,,re]of IF){const i=H.findIndex((c,j)=>!used.has(j)&&cellStr(c)&&re.test(fold(c)));map[f]=i;if(i>=0)used.add(i)}
  return map;
}
$('iFile').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';if(!f)return;
  const m=$('iMsg');m.className='msg';m.textContent='Dosya okunuyor…';await pause();
  try{
    const wb=await readBook(f);
    const rows=sheetRows(wb.Sheets[wb.SheetNames[0]]).filter(r=>r.some(c=>cellStr(c)));
    if(!rows.length){m.className='msg err';m.textContent='Dosya boş';return}
    // header = first row (of the top 30) that names quantity and a product column
    let hdr=0,best=-1;
    rows.slice(0,30).forEach((r,i)=>{const mp=guessMap(r),sc=Object.values(mp).filter(x=>x>=0).length+(mp.qty>=0?2:0);if(sc>best&&sc>=3){best=sc;hdr=i}});
    imp={rows,hdr,map:guessMap(rows[hdr]),file:f.name};
    // invoice no / supplier / date written above the table
    let no='',sup='',dt='';
    for(const r of rows.slice(0,hdr))r.forEach((c,i)=>{
      const t=fold(c),nx=()=>cellStr(r.slice(i+1).find(x=>cellStr(x))||'');
      if(!no&&/fatura ?(no|numara)|belge ?no|invoice/.test(t))no=nx();
      else if(!sup&&/tedarikci|satici|firma|unvan/.test(t))sup=nx();
      else if(!dt&&/tarih|date/.test(t)){const v=r.slice(i+1).find(x=>cellStr(x));dt=v instanceof Date?ymd(v):''}
    });
    $('iNo').value=no||f.name.replace(/\.[^.]+$/,'');$('iSup').value=sup;$('iDate').value=dt||ymd(new Date());
    $('iMap').classList.remove('hide');m.textContent='';renderImp();
  }catch(err){m.className='msg err';m.textContent='Okunamadı: '+(err.message||err)}
};
function impLines(){
  const{rows,hdr,map}=imp,g=(r,f)=>map[f]>=0?cellStr(r[map[f]]):'';
  const by=new Map;
  for(const r of rows.slice(hdr+1)){
    const q=Math.round(parseFloat(g(r,'qty').replace(/\./g,(x,i,s)=>s.includes(',')?'':x).replace(',','.')));
    if(!(q>0))continue;
    let bc=g(r,'barcode');const code=g(r,'code');
    if(!bc&&!code)continue; // totals, notes
    if(!bc){
      let l=resolve(code);
      const sup=fold($('iSup').value);
      if(l.length>1&&sup)l=l.filter(b=>{const br=fold(S.products.get(key(b))?.brand);return br&&(sup.includes(br)||br.includes(sup))});
      bc=l.length===1?l[0]:code;
    }
    const o=by.get(bc);
    if(o)o.qty+=q;else by.set(bc,{barcode:bc,code,name:g(r,'name'),variant:g(r,'variant'),qty:q,placed:0});
  }
  return[...by.values()];
}
function renderImp(){
  const H=imp.rows[imp.hdr];
  $('iCols').innerHTML=IF.map(([f,l])=>`<label style="flex:1 1 140px">${l}<select data-f="${f}"><option value="-1">— yok —</option>${H.map((c,i)=>`<option value="${i}" ${imp.map[f]===i?'selected':''}>${esc(cellStr(c)||'Sütun '+(i+1))}</option>`).join('')}</select></label>`).join('');
  const L=impLines(),known=L.filter(l=>S.products.has(key(l.barcode))).length;
  $('iPrev').innerHTML=L.length?`<p class="hint" style="margin:0 0 6px">${L.length} satır · ${L.reduce((a,l)=>a+l.qty,0)} adet · ${known} ürün tanınıyor${L.length-known?', '+(L.length-known)+' yeni ürün eklenecek':''}</p><table><thead><tr><th>Barkod</th><th>Kod</th><th>Ürün</th><th>Adet</th></tr></thead><tbody>`+
    L.slice(0,8).map(l=>`<tr><td class="code">${esc(l.barcode)}</td><td class="code">${esc(l.code)}</td><td>${esc(S.products.has(key(l.barcode))?pname(l.barcode):[l.name,l.variant].filter(Boolean).join(' · ')||'—')}</td><td>${l.qty}</td></tr>`).join('')+'</tbody></table>'+(L.length>8?`<p class="hint">ve ${L.length-8} satır daha</p>`:'')
    :'<p class="msg err">Adet ve barkod / kod sütunlarını seçin</p>';
  $('iSave').disabled=!L.length;
}
$('iSup').oninput=()=>{if(imp)renderImp()};
$('iCols').onchange=e=>{const f=e.target.dataset.f;if(f){imp.map[f]=+e.target.value;renderImp()}};
$('iCancel').onclick=()=>{imp=null;$('iMap').classList.add('hide');$('iMsg').textContent=''};
$('iSave').onclick=async()=>{
  const m=$('iMsg'),no=$('iNo').value.trim();
  if(!no){m.className='msg err';m.textContent='Fatura numarasını yazın';return}
  if(S.invoices.has(key(no))){m.className='msg err';m.textContent='Bu numarayla bir fatura zaten var';return}
  const lines=impLines();if(!lines.length)return;
  const fresh=lines.filter(l=>!S.products.has(key(l.barcode))).map(l=>[key(l.barcode),{barcode:l.barcode,code:l.code,name:l.name,variant:l.variant,src:'fatura'}]);
  $('iSave').disabled=true;
  try{if(fresh.length)await putMany('products',fresh)}catch(err){m.className='msg err';m.textContent='Ürünler kaydedilemedi: '+err.message;$('iSave').disabled=false;return}
  put('invoices',key(no),{no,supplier:$('iSup').value.trim(),date:$('iDate').value,file:imp.file,lines,status:'open',created:Date.now()});
  imp=null;$('iMap').classList.add('hide');m.className='msg';m.textContent='Fatura kaydedildi: '+lines.length+' satır'+(fresh.length?', '+fresh.length+' yeni ürün':'');
  openPut(no);
};
const invSum=o=>[o.lines.reduce((a,l)=>a+l.qty,0),o.lines.reduce((a,l)=>a+Math.min(l.placed,l.qty),0)];
function renderInvoices(){
  const f=$('iFilter').value;
  const list=[...S.invoices.values()].filter(o=>f==='all'||(f==='done'?o.status==='done':o.status!=='done')).sort((a,b)=>b.created-a.created);
  $('iList').innerHTML=list.length?'<table class="stack"><thead><tr><th>Fatura no</th><th>Tedarikçi</th><th>Tarih</th><th>Rafta</th><th>Durum</th><th></th></tr></thead><tbody>'+
  list.slice(0,300).map(o=>{const[t,p]=invSum(o);return `<tr><td class="code"><b>${esc(o.no)}</b></td><td>${esc(o.supplier||'')}</td><td>${esc(o.date||'')}</td><td>${p} / ${t}</td><td>${o.status==='done'?'<span class="pill ok">Tamamlandı</span>':'<span class="pill new">Rafa konacak</span>'}</td><td><button class="g b" data-inv="${esc(o.no)}">${o.status==='done'?'Görüntüle':'Rafa yerleştir'}</button></td></tr>`}).join('')+'</tbody></table>':'<p class="hint">Burada fatura yok.</p>';
}
$('iFilter').onchange=renderInvoices;
$('iList').onclick=e=>{const n=e.target.dataset.inv;if(n!=null)openPut(n)};

let putNo=null,puShelfCur='',puLast=null;
function openPut(no){putNo=no;puLast=null;$('puMsg').textContent='';$('put').classList.remove('hide');renderPut();$('put').scrollIntoView({behavior:'smooth'});setTimeout(()=>foc($(puShelfCur?'puProd':'puShelf')),300)}
function renderPut(){
  const o=S.invoices.get(key(putNo||''));
  if(!o){$('put').classList.add('hide');return}
  const[t,p]=invSum(o);
  $('puTitle').innerHTML='Fatura <span class="code">'+esc(o.no)+'</span>'+(o.status==='done'?' <span class="pill ok">Tamamlandı</span>':'');
  $('puSub').textContent=[o.supplier,o.date,o.file].filter(Boolean).join(' · ');
  $('puCnt').textContent=p+' / '+t+' adet rafa kondu';
  const L=[...o.lines].sort((a,b)=>(a.placed>=a.qty)-(b.placed>=b.qty));
  $('puTable').innerHTML='<table class="stack"><thead><tr><th>Ürün</th><th>Barkod</th><th>Faturada</th><th>Rafta</th><th>Kalan</th><th></th></tr></thead><tbody>'+
  L.map(l=>{const k=Math.max(0,l.qty-l.placed);return `<tr class="${k?'':'done'}"><td>${esc(pname(l.barcode))}</td><td class="code">${esc(l.barcode)}</td><td>${l.qty}</td><td>${l.placed}</td><td><b>${k}</b></td><td>${k&&puShelfCur?`<button class="g b" style="min-height:36px;padding:4px 12px" data-all="${esc(l.barcode)}">${k} adedi ${esc(puShelfCur)} rafına koy</button>`:''}</td></tr>`}).join('')+'</tbody></table>';
}
function puFlash(t,err){const m=$('puMsg');m.onclick=null;m.className='msg'+(err?' err':'');m.textContent=t}
$('puShelf').addEventListener('keydown',e=>{
  if(e.key!=='Enter')return;e.preventDefault();
  const c=norm($('puShelf').value);if(!c)return;
  if(!S.shelves.has(key(c))){puFlash('Raf '+c+' tanımlı değil. Önce Raflar sekmesinden ekleyin.',true);$('puShelf').select();return}
  puShelfCur=c;$('puShelf').value=c;puFlash('Raf '+c+' seçildi, şimdi ürünleri okutun');renderPut();foc($('puProd'));
});
function place(bc,n){
  const o=S.invoices.get(key(putNo||''));if(!o)return;
  const l=o.lines.find(x=>x.barcode===bc);const k=l.qty-l.placed;
  if(k<=0){puFlash('Bu üründen faturadaki adedin hepsi zaten rafa kondu',true);return}
  if(n>k){puFlash('Faturada bu üründen sadece '+k+' adet kaldı',true);return}
  doOp({t:'yerlestir',no:o.no,bc,raf:puShelfCur,n});
  const done=S.invoices.get(key(o.no))?.status==='done';
  puLast={no:o.no,bc,n,shelf:puShelfCur};
  const m=$('puMsg');m.className='msg';m.innerHTML=`✓ +${n} · ${esc(pname(bc))} → <span class="shelf">${esc(puShelfCur)}</span> <button class="x" type="button" id="puUndo">Geri al</button>`+(done?'<br>Faturadaki her şey rafa kondu.':'');
  $('puUndo').onclick=undo;$('puQty').value=1;foc($('puProd'));
}
function undo(){
  const u=puLast;puLast=null;if(!u)return;
  const o=S.invoices.get(key(u.no));if(!o)return;
  doOp({t:'yerlestir',no:o.no,bc:u.bc,raf:u.shelf,n:-u.n});
  puFlash('Geri alındı');
}
$('puProd').addEventListener('keydown',e=>{
  if(e.key!=='Enter')return;e.preventDefault();
  const raw=$('puProd').value.trim();$('puProd').value='';if(!raw)return;
  if(S.shelves.has(key(norm(raw)))){$('puShelf').value=norm(raw);$('puShelf').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));return}
  if(!puShelfCur){puFlash('Önce rafı okutun',true);foc($('puShelf'));return}
  const o=S.invoices.get(key(putNo||''));if(!o)return;
  const n=Math.max(1,parseInt($('puQty').value)||1);
  const cand=new Set([raw,...resolve(raw)]);
  const hits=o.lines.filter(l=>cand.has(l.barcode)||(l.code&&nk(l.code)===nk(raw))).map(l=>l.barcode);
  if(!hits.length){puFlash('⚠ Bu ürün bu faturada yok: '+raw,true);return}
  if(hits.length>1){choose($('puMsg'),hits,b=>place(b,n));return}
  place(hits[0],n);
});
$('puTable').onclick=e=>{const bc=e.target.dataset.all;if(bc==null)return;const o=S.invoices.get(key(putNo||''));const l=o?.lines.find(x=>x.barcode===bc);if(l)place(bc,l.qty-l.placed)};
$('puClose').onclick=()=>{putNo=null;renderPut()};
$('puDel').onclick=()=>{const b=$('puDel');if(b.dataset.sure){delete b.dataset.sure;b.textContent='Faturayı sil';del('invoices',key(putNo));putNo=null;renderPut();return}b.dataset.sure=1;b.textContent='Silmek için tekrar basın (stok değişmez)'};

/* ---------- overview ---------- */
function renderHome(){
  const st=[...S.stock.values()];
  const used=new Set(st.filter(s=>s.qty>0).map(s=>s.shelf));
  const k=[[st.reduce((a,s)=>a+s.qty,0),'adet stokta'],[S.products.size,'ürün'],[S.shelves.size,'raf'],[S.shelves.size-[...S.shelves.values()].filter(s=>used.has(s.code)).length,'boş raf'],[[...S.orders.values()].filter(o=>o.status!=='done').length,'hazırlanacak sipariş'],[[...S.invoices.values()].filter(o=>o.status!=='done').length,'rafa konacak fatura']];
  $('kpis').innerHTML=k.map(([v,l])=>`<div class="kpi"><b>${v}</b><span>${l}</span></div>`).join('');
}
function render(){cidx=null;if(!ready)return;renderHome();renderShelves();renderProducts();renderOrders();renderPick();renderFind();renderInvoices();renderPut()}

/* ---------- camera scanning ---------- */
const CONT=new Set(['rProd','pkScan','oProd','puProd']); // keep camera open for many scans
let qr=null,scanTarget=null,lastCode='',lastAt=0;
function feed(id,code){
  const el=$(id);if(!el)return;
  el.value=code;
  el.dispatchEvent(new Event('input',{bubbles:true}));
  el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
}
async function stopScan(){try{if(qr?.isScanning)await qr.stop()}catch(e){}$('scanDlg').open&&$('scanDlg').close()}
async function startScan(id){
  if(typeof Html5Qrcode==='undefined'){alert('Barkod okuyucu yüklenemedi');return}
  scanTarget=id;$('scanMsg').textContent='Kamerayı barkoda tutun';$('scanDlg').showModal();
  const F=Html5QrcodeSupportedFormats;
  qr=qr||new Html5Qrcode('reader',{formatsToSupport:[F.CODE_128,F.EAN_13,F.EAN_8,F.UPC_A,F.UPC_E,F.CODE_39,F.ITF,F.QR_CODE],experimentalFeatures:{useBarCodeDetectorIfSupported:true},verbose:false});
  try{
    await qr.start({facingMode:'environment'},{fps:12,qrbox:(w,h)=>({width:Math.floor(w*.85),height:Math.floor(Math.min(h,w)*.45)})},code=>{
      const now=Date.now();if(code===lastCode&&now-lastAt<1500)return;lastCode=code;lastAt=now;
      navigator.vibrate?.(60);
      if(CONT.has(scanTarget)){feed(scanTarget,code);$('scanMsg').textContent='✓ '+code+' — sıradakini okutun ya da Kapat’a basın'}
      else{const t=scanTarget;stopScan().then(()=>feed(t,code))}
    });
  }catch(e){$('scanMsg').textContent='Kamera açılamadı. Tarayıcı ayarlarından kamera izni verin.'}
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-scan]');if(b){e.preventDefault();startScan(b.dataset.scan)}});
$('scanClose').onclick=stopScan;
$('scanDlg').addEventListener('cancel',e=>{e.preventDefault();stopScan()});

/* ---------- day / night (HADİSE v2) ---------- */
function setTema(t){document.documentElement.dataset.tema=t;$('themeColor')?.setAttribute('content',t==='koyu'?'#08090b':'#e2e5e1');try{localStorage.setItem('wms-tema',t)}catch(e){}}
setTema(document.documentElement.dataset.tema||'acik');
$('temaBtn').onclick=()=>setTema(document.documentElement.dataset.tema==='koyu'?'acik':'koyu');

/* ---------- install ---------- */
const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
let deferred=null;
addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;if(!standalone)$('installBtn').classList.remove('hide')});
const ios=/iphone|ipad|ipod/i.test(navigator.userAgent);
if(ios&&!standalone)$('installBtn').classList.remove('hide');
$('installBtn').onclick=async()=>{
  if(deferred){deferred.prompt();await deferred.userChoice;deferred=null;$('installBtn').classList.add('hide');return}
  alert('iPhone: Safari’de Paylaş düğmesine (oklu kare) basın, sonra «Ana Ekrana Ekle».');
};
if('serviceWorker' in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('sw.js').catch(()=>{});

/* ---------- login & sync ---------- */
const screen=w=>{for(const s of['login','setup','app'])$(s).classList.toggle('hide',s!==w);$('nav').classList.toggle('hide',w!=='app');if(w!=='app')window.__depoHazir=true};
function getCfg(){
  const c=window.WMS_CONFIG||{};if(c.supabaseUrl&&c.supabaseKey)return c;
  try{return JSON.parse(localStorage.getItem('wms-cfg')||'null')}catch(e){return null}
}
let client=null,chan=null,durum='',online=true;
function stat(d){if(d!=null)durum=d;const n=Q.length;$('status').textContent=durum+(n?` · ${n} işlem gönderilmeyi bekliyor`:'')}
function rolUygula(){document.documentElement.classList.toggle('isci',PB&&ROL!=='yonetici')}
/* local depo server (PocketBase) */
const pbH=()=>({Authorization:PBT});
let since='',es=null,rtBuf=[],rtT2=0;
const maxU=(rows,m)=>rows.reduce((a,r)=>r.updated>a?r.updated:a,m||'');
async function pbAll(filter,coll='docs',fields='col,k,data,updated'){
  const out=[];
  for(let p=1;;p++){
    const r=await fetch(PBU+`/api/collections/${coll}/records?page=${p}&perPage=1000&skipTotal=1&sort=id&fields=${fields}`+(filter?'&filter='+encodeURIComponent(filter):''),{headers:pbH()});
    if(r.status===401||r.status===403)throw{giris:true};
    if(!r.ok)throw new Error('Sunucu '+r.status);
    const j=await r.json();out.push(...j.items);if(j.items.length<1000)break;
  }
  return out;
}
// only what changed since the last load (and what was deleted)
async function pbDelta(){
  if(!since)return loadAll();
  const t=new Date(new Date(since.replace(' ','T')).getTime()-5000).toISOString().replace('T',' ');
  const ch=await pbAll(`updated>="${t}"`);
  const gone=await pbAll(`tur="sil"&&created>="${t}"`,'hareket','col,k,created');
  srv([...gone.filter(g=>!ch.some(r=>r.col===g.col&&r.k===g.k)).map(g=>({col:g.col,k:g.k,data:null})),...ch.map(r=>({col:r.col,k:r.k,data:r.data}))]);
  since=maxU(ch,since);
}
function pbLive(){
  es?.close();es=new EventSource(PBU+'/api/realtime');
  es.addEventListener('PB_CONNECT',async e=>{
    try{
      const r=await fetch(PBU+'/api/realtime',{method:'POST',headers:{'Content-Type':'application/json',...pbH()},body:JSON.stringify({clientId:JSON.parse(e.data).clientId,subscriptions:['docs']})});
      if(r.status===401||r.status===403){toLogin();return}
      await pbDelta();online=true;stat('Bağlı · depo sunucusu'+(AD?' · '+AD:''));flush();
    }catch(err){if(err?.giris)toLogin()}
  });
  es.addEventListener('docs',e=>{
    try{const d=JSON.parse(e.data),r=d.record;rtBuf.push({col:r.col,k:r.k,data:d.action==='delete'?null:r.data});if(r.updated>since)since=r.updated}catch(err){}
    clearTimeout(rtT2);rtT2=setTimeout(()=>{const b=rtBuf;rtBuf=[];srv(b)},100);
  });
  es.onerror=()=>{if(online){online=false;stat('Sunucuya bağlanılamıyor — cihazdaki son kayıt gösteriliyor, değişiklikler bekletiliyor')}};
}
function pbSaveAuth(j){PBT=j.token;ROL=j.record?.rol||'isci';AD=j.record?.name||j.record?.email||'';localStorage.setItem('wms-pb',JSON.stringify({token:PBT,rol:ROL,ad:AD}));rolUygula()}
function toLogin(){PBT='';es?.close();try{localStorage.removeItem('wms-pb')}catch(e){}screen('login');stat('')}
async function pbStart(){
  screen('app');$('logoutBtn').classList.remove('hide');rolUygula();
  stat('Veriler yükleniyor…');
  try{await loadAll();stat('Bağlı · depo sunucusu'+(AD?' · '+AD:''))}
  catch(e){if(e?.giris){toLogin();return}online=false;stat('Sunucuya bağlanılamıyor — cihazdaki son kayıt gösteriliyor, değişiklikler bekletiliyor')}
  window.__depoHazir=true;pbLive();flush();
}
async function loadAll(){
  let all;
  if(PB){all=(await pbAll()).map(r=>({col:r.col,id:r.k,data:r.data,updated:r.updated}));since=maxU(all,'')}
  else{
    all=[];
    for(let from=0;;from+=1000){
      const {data,error}=await client.from('docs').select('col,id,data').range(from,from+999);
      if(error)throw error;all.push(...data);if(data.length<1000)break;
    }
  }
  for(const c in S)S[c].clear();
  for(const r of all)if(S[r.col])S[r.col].set(r.id,r.data);
  for(const op of Q)if(!op.inflight)apply(op);
  lsSave();render();
}
async function startSync(){
  screen('app');$('logoutBtn').classList.remove('hide');
  stat('Veriler yükleniyor…');
  try{await loadAll()}catch(e){stat('Bağlantı yok — cihazdaki son kayıt gösteriliyor');sb=client;window.__depoHazir=true;return}
  sb=client;window.__depoHazir=true;
  stat('Bağlı · veriler tüm çalışanlarla ortak');flush();
  chan?.unsubscribe();
  chan=client.channel('docs').on('postgres_changes',{event:'*',schema:'public',table:'docs'},p=>{
    if(p.eventType==='DELETE'){const o=p.old;srv([{col:o.col,k:o.id,data:null}])}
    else{const n=p.new;srv([{col:n.col,k:n.id,data:n.data}])}
  }).subscribe(s=>{if(s==='CHANNEL_ERROR'||s==='TIMED_OUT')stat('Canlı bağlantı koptu — kendiliğinden yeniden bağlanır')});
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)return;if(PB){if(PBT)pbDelta().then(flush).catch(()=>{})}else if(sb)loadAll().then(flush).catch(()=>{})});
addEventListener('online',()=>{if(PB){if(PBT)flush()}else if(sb)loadAll().then(()=>{stat('Bağlı · veriler tüm çalışanlarla ortak');flush()}).catch(()=>{})});

$('loginForm').onsubmit=async e=>{
  e.preventDefault();$('lMsg').textContent='';
  const em=$('lEmail').value.trim().toLowerCase(),pw=$('lPass').value;
  if(PB){
    let r;try{r=await fetch(PBU+'/api/collections/users/auth-with-password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({identity:em,password:pw})})}catch(err){$('lMsg').textContent='Depo sunucusuna bağlanılamıyor';return}
    const j=await r.json().catch(()=>({}));
    if(!r.ok){$('lMsg').textContent=r.status===400?'E-posta veya şifre hatalı':'Hata ('+(j.message||r.status)+')';return}
    $('lPass').value='';pbSaveAuth(j);pbStart();return;
  }
  const {error}=await client.auth.signInWithPassword({email:em,password:pw});
  if(error){const m=String(error.message||error);$('lMsg').textContent=(/invalid login|credentials/i.test(m)?'E-posta veya şifre hatalı':/api key|apikey|jwt|401/i.test(m)?'Veritabanı anahtarı projeyle eşleşmiyor':/fetch|network/i.test(m)?'Veritabanına bağlanılamıyor':'Hata')+' ('+m+')';return}
  $('lPass').value='';startSync();
};
$('logoutBtn').onclick=async()=>{
  if(localStorage.getItem('wms-mode')==='local'){localStorage.removeItem('wms-mode');location.reload();return}
  if(Q.length&&!confirm(Q.length+' işlem henüz sunucuya gönderilmedi. Çıkarsanız bunlar kaybolur. Yine de çıkılsın mı?'))return;
  if(PB){es?.close();try{localStorage.removeItem('wms-pb')}catch(e){}}
  else await client?.auth.signOut();
  try{localStorage.removeItem(LS);localStorage.removeItem(QK)}catch(e){}location.reload();
};
$('setupForm').onsubmit=e=>{
  e.preventDefault();const u=$('cUrl').value.trim(),k=$('cKey').value.trim();
  if(!/^https:\/\/.+/.test(u)||!k)return;
  localStorage.setItem('wms-cfg',JSON.stringify({supabaseUrl:u,supabaseKey:k}));location.reload();
};
$('localBtn').onclick=()=>{localStorage.setItem('wms-mode','local');location.reload()};

/* ---------- move data: download everything as JSON; on the depo server load it back ---------- */
$('vIndir').onclick=()=>{
  const d={depo:1,tarih:new Date().toISOString(),data:{}};for(const c in S)d.data[c]=Object.fromEntries(S[c]);
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(d)],{type:'application/json'}));
  a.download='depo-veri-'+ymd(new Date())+'.json';document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1000);
};
$('vYukle').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';if(!f)return;const m=$('vMsg');m.className='msg';
  try{
    const d=JSON.parse(await f.text());if(!d||d.depo!==1||!d.data)throw new Error('Bu bir depo veri dosyası değil');
    let n=0;
    for(const c of['shelves','products','orders','invoices','stock']){
      const en=Object.entries(d.data[c]||{});if(!en.length)continue;
      await putMany(c,en,(x,t)=>{m.textContent=c+': '+x+' / '+t});n+=en.length;
    }
    m.textContent='Tamam: '+n+' kayıt sunucuya yüklendi';
  }catch(err){m.className='msg err';m.textContent='Yüklenemedi: '+(err.message||err)}
};
$('vYukleBox').classList.toggle('hide',!PB);

/* ---------- boot ---------- */
lsLoad();ready=true;rolUygula();render();stat();
(async()=>{
  if(PB){
    if(!PBT){screen('login');stat('');return}
    try{
      const r=await fetch(PBU+'/api/collections/users/auth-refresh',{method:'POST',headers:pbH()});
      if(r.status===401||r.status===403||r.status===404){toLogin();return}
      if(r.ok)pbSaveAuth(await r.json());
    }catch(e){} // no connection: open with what is on the phone
    pbStart();return;
  }
  if(localStorage.getItem('wms-mode')==='local'){screen('app');$('logoutBtn').classList.remove('hide');$('logoutBtn').textContent='Veritabanına bağlan';stat('Deneme: veriler sadece bu cihazda');window.__depoHazir=true;return}
  const cfg=getCfg();
  if(!cfg||typeof supabase==='undefined'){screen('setup');stat('');return}
  client=supabase.createClient(cfg.supabaseUrl,cfg.supabaseKey,{auth:{persistSession:true,autoRefreshToken:true}});
  const {data}=await client.auth.getSession();
  if(data.session)startSync();else{screen('login');stat('')}
})();

}
