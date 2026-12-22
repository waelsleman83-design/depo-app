{
const $=i=>document.getElementById(i);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const key=s=>String(s).replace(/[^A-Za-z0-9_-]/g,c=>'~'+c.charCodeAt(0).toString(16));
const norm=s=>String(s||'').trim().toUpperCase();
const FINE=matchMedia('(pointer:fine)').matches;
const foc=el=>{if(el&&FINE)el.focus()};
const S={shelves:new Map,products:new Map,stock:new Map,orders:new Map};
let sb=null,ready=false;

/* ---------- storage: shared db, else this browser ---------- */
const LS='wms-v1';
function lsLoad(){try{const d=JSON.parse(localStorage.getItem(LS)||'{}');for(const c in S)for(const[k,v]of Object.entries(d[c]||{}))S[c].set(k,v)}catch(e){}}
function lsSave(){try{const d={};for(const c in S)d[c]=Object.fromEntries(S[c]);localStorage.setItem(LS,JSON.stringify(d))}catch(e){}}
function put(col,id,val){
  S[col].set(id,val);render();lsSave();
  if(sb)sb.from('docs').upsert({col,id,data:val,updated_at:new Date().toISOString()}).then(({error})=>{if(error)flash('Kaydedilemedi: '+error.message,true)});
}
function del(col,id){
  S[col].delete(id);render();lsSave();
  if(sb)sb.from('docs').delete().eq('col',col).eq('id',id).then(({error})=>{if(error)flash('Silinemedi: '+error.message,true)});
}
let flashEl=null;
function flash(t,err){const el=flashEl||$('rMsg');el.textContent=t;el.className='msg'+(err?' err':'')}

/* ---------- helpers ---------- */
const stockOf=bc=>[...S.stock.values()].filter(s=>s.barcode===bc&&s.qty>0).sort((a,b)=>b.qty-a.qty);
const onShelf=sh=>[...S.stock.values()].filter(s=>s.shelf===sh&&s.qty>0);
const qtxt=(bc,q)=>{const p=S.products.get(key(bc));if(!p||p.tip!=='seri'||!p.seriAdet)return ''+q;const k=Math.floor(q/p.seriAdet),r=q%p.seriAdet;return q+' <span class="hint">('+(k?k+' seri':'')+(k&&r?' + ':'')+(r?r+' parça':'')+')</span>'};
const pname=bc=>{const p=S.products.get(key(bc));return p?(p.name||'Adsız')+(p.variant?' · '+p.variant:''):'Tanımsız ürün'};
function addStock(shelf,bc,n){
  const id=key(shelf+'|'+bc),cur=S.stock.get(id);
  const q=Math.max(0,(cur?.qty||0)+n);
  S.stock.set(id,{shelf,barcode:bc,qty:q,at:Date.now()});render();lsSave();
  // server adds atomically, so two phones scanning at once never lose a count
  if(sb)sb.rpc('add_stock',{p_id:id,p_shelf:shelf,p_barcode:bc,p_delta:n}).then(({error})=>{if(error)flash('Kaydedilemedi: '+error.message,true)});
}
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
  $('rShelfName').innerHTML=shelfLine(c);
  flash('Tamam, şimdi ürünleri okutun');foc($('rProd'));
});
const shelfLine=c=>'Seçili raf: <span class="shelf">'+esc(c)+'</span> · '+onShelf(c).reduce((a,s)=>a+s.qty,0)+' adet';
let pend=null; // product waiting for its count
const num=id=>{const v=parseInt($(id).value,10);return v>0?v:0};
function setTip(t){pend.tip=t;for(const b of $('rTip').children)b.classList.toggle('on',b.dataset.tip===t);$('rTek').classList.toggle('hide',t!=='tek');$('rSeri').classList.toggle('hide',t!=='seri');pendTotal();
  const f=t==='tek'?$('rTekN'):(pend.seriAdet?$('rSeriN'):$('rSeriP'));f.focus();f.select()}
function pendTotal(){if(!pend)return;let t='';
  if(pend.tip==='tek'&&num('rTekN'))t='Toplam: '+num('rTekN')+' parça';
  if(pend.tip==='seri'){const p=num('rSeriP'),n=num('rSeriN');if(p&&n)t='Toplam: '+n+' seri × '+p+' = '+(n*p)+' parça';
    if(pend.seriAdet&&p&&p!==pend.seriAdet)t+=(t?' · ':'')+'Önceki: '+pend.seriAdet+' parça'}
  $('rTotal').textContent=t||(pend.tip?'Adet girin':'Tek parça mı, seri mi? Seçin');
  $('rSeriP').classList.toggle('kontrol',!!pend.seriAdet&&num('rSeriP')===pend.seriAdet)}
function openPend(bc){const p=S.products.get(key(bc))||{};pend={bc,tip:'',seriAdet:p.seriAdet||0};
  $('rPName').innerHTML=esc(pname(bc))+' <span class="hint code">'+esc(bc)+'</span>';
  $('rTekN').value='';$('rSeriN').value='';$('rSeriP').value=pend.seriAdet||'';
  $('rPend').classList.remove('hide');$('rProd').value='';
  if(p.tip)setTip(p.tip);else{for(const b of $('rTip').children)b.classList.remove('on');$('rTek').classList.add('hide');$('rSeri').classList.add('hide');pendTotal()}
  flash(pend.seriAdet&&p.tip==='seri'?'Seride '+pend.seriAdet+' parça yazılı — kontrol edin, kaç seri olduğunu girin':'Adet girin')}
function closePend(){pend=null;$('rPend').classList.add('hide');foc($('rProd'))}
$('rTip').onclick=e=>{const t=e.target.dataset.tip;if(t&&pend)setTip(t)};
for(const id of['rTekN','rSeriP','rSeriN']){$(id).oninput=pendTotal;$(id).addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('rOk').click()}if(e.key==='Escape')closePend()})}
$('rCancel').onclick=()=>{closePend();flash('İptal edildi')};
$('rOk').onclick=()=>{
  if(!pend)return;flashEl=$('rMsg');
  if(!pend.tip){flash('Tek parça mı, seri mi? Seçin',true);return}
  const bc=pend.bc,old=S.products.get(key(bc))||{barcode:bc,name:'',variant:''};let n,label,prod={...old,tip:pend.tip};
  if(pend.tip==='tek'){n=num('rTekN');if(!n){flash('Kaç parça olduğunu yazın',true);$('rTekN').focus();return}label=n+' parça'}
  else{const per=num('rSeriP'),cnt=num('rSeriN');
    if(!per){flash('Seride kaç parça olduğunu yazın',true);$('rSeriP').focus();return}
    if(!cnt){flash('Kaç seri olduğunu yazın',true);$('rSeriN').focus();return}
    if(!pend.seriAdet||per===pend.seriAdet||confirm('Bu seri artık hep '+per+' parça mı?\n(Önceki: '+pend.seriAdet+' parça)\n\nTamam = evet, bundan sonra '+per+'\nİptal = sadece bu sefer'))prod.seriAdet=per;
    n=per*cnt;label=cnt+' seri × '+per}
  if(old.tip!==prod.tip||old.seriAdet!==prod.seriAdet||!S.products.has(key(bc)))put('products',key(bc),prod);
  addStock(curShelf,bc,n);
  log.unshift({shelf:curShelf,bc,n,label,t:new Date()});log.length=Math.min(log.length,30);
  flash('+'+n+' parça · '+pname(bc)+' → '+curShelf);
  $('rShelfName').innerHTML=shelfLine(curShelf);renderLog();closePend();
};
$('rProd').addEventListener('keydown',e=>{
  if(e.key!=='Enter')return;e.preventDefault();
  const bc=$('rProd').value.trim();if(!bc)return;
  flashEl=$('rMsg');
  // scanned a shelf label by mistake → switch shelf
  if(S.shelves.has(key(norm(bc)))){if(pend){flash('Önce bu ürünün adedini girin ya da İptal’e basın',true);$('rProd').value='';return}$('rShelf').value=norm(bc);$('rProd').value='';$('rShelf').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));return}
  if(!curShelf){flash('Önce rafı okutun',true);foc($('rShelf'));return}
  if(pend){flash('Önce bu ürünün adedini girin ya da İptal’e basın',true);$('rProd').value='';return}
  openPend(bc);
});
function renderLog(){
  $('rLog').innerHTML=log.length?'<table class="stack"><thead><tr><th>Saat</th><th>Ürün</th><th>Raf</th><th>Adet</th><th></th></tr></thead><tbody>'+
  log.map((l,i)=>`<tr><td>${l.t.toLocaleTimeString('tr',{hour:'2-digit',minute:'2-digit'})}</td><td>${esc(pname(l.bc))}<br><span class="hint code">${esc(l.bc)}</span></td><td><span class="shelf">${esc(l.shelf)}</span></td><td>+${l.n}${l.label&&l.label!==l.n+' parça'?'<br><span class="hint">'+esc(l.label)+'</span>':''}</td><td><button class="x" data-undo="${i}">Geri al</button></td></tr>`).join('')+'</tbody></table>':'Henüz bir şey yok';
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
  list.slice(0,500).map(s=>{const st=onShelf(s.code);return `<tr><td><input type="checkbox" style="width:22px;min-height:22px" data-sel="${esc(s.code)}" ${sel.has(s.code)?'checked':''} aria-label="Seç"></td><td><span class="shelf">${esc(s.code)}</span></td><td>${st.reduce((a,x)=>a+x.qty,0)}</td><td>${st.length}</td><td style="white-space:nowrap"><button class="g b" style="min-height:36px;padding:4px 12px" data-bc="${esc(s.code)}">Barkod</button> ${st.length?'':`<button class="x" data-del="${esc(s.code)}">Sil</button>`}</td></tr>`}).join('')+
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
  const old=S.products.get(key(bc))||{},sa=parseInt($('pSeri').value,10)>0?parseInt($('pSeri').value,10):0;
  put('products',key(bc),{...old,barcode:bc,name:$('pName').value.trim(),variant:$('pVar').value.trim(),tip:sa?'seri':(old.tip==='seri'?'tek':old.tip||''),seriAdet:sa||0});
  ['pCode','pName','pVar','pSeri'].forEach(i=>$(i).value='');foc($('pCode'));
};
$('pCode').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();const p=S.products.get(key($('pCode').value.trim()));if(p){$('pName').value=p.name;$('pVar').value=p.variant;$('pSeri').value=p.seriAdet||''}foc($('pName'))}});
function renderProducts(){
  const q=$('pQ').value.trim().toLowerCase();
  const list=[...S.products.values()].filter(p=>(p.barcode+' '+p.name+' '+p.variant).toLowerCase().includes(q)).sort((a,b)=>(a.name||'\uffff').localeCompare(b.name||'\uffff','tr'));
  $('pList').innerHTML=list.length?'<table class="stack"><thead><tr><th>Ürün</th><th>Barkod</th><th>Stok</th><th>Raflar</th><th></th></tr></thead><tbody>'+
  list.slice(0,400).map(p=>{const st=stockOf(p.barcode);return `<tr><td>${esc(p.name||'Adsız')}${p.variant?' · '+esc(p.variant):''}</td><td class="code">${esc(p.barcode)}</td><td><b>${qtxt(p.barcode,st.reduce((a,s)=>a+s.qty,0))}</b></td><td>${st.map(s=>`<span class="shelf">${esc(s.shelf)}</span> ×${qtxt(p.barcode,s.qty)}`).join(' ')}</td><td><button class="x" data-edit="${esc(p.barcode)}" style="color:inherit">Düzenle</button></td></tr>`}).join('')+'</tbody></table>':'<p class="hint">Ürün yok.</p>';
}
$('pQ').oninput=renderProducts;
$('pList').onclick=e=>{const bc=e.target.dataset.edit;if(bc==null)return;const p=S.products.get(key(bc));$('pCode').value=p.barcode;$('pName').value=p.name;$('pVar').value=p.variant;$('pSeri').value=p.seriAdet||'';foc($('pName'));scrollTo({top:0,behavior:'smooth'})};

/* ---------- find ---------- */
function renderFind(){
  const q=$('fQ').value.trim();if(!q){$('fRes').innerHTML='';return}
  const Q=norm(q);
  if(S.shelves.has(key(Q))){
    const st=onShelf(Q);
    $('fRes').innerHTML=`<div class="card"><h3 style="margin-top:0">Raf içeriği <span class="shelf">${esc(Q)}</span></h3>`+(st.length?'<table class="stack"><thead><tr><th>Ürün</th><th>Barkod</th><th>Adet</th></tr></thead><tbody>'+st.map(s=>`<tr><td>${esc(pname(s.barcode))}</td><td class="code">${esc(s.barcode)}</td><td><b>${qtxt(s.barcode,s.qty)}</b></td></tr>`).join('')+'</tbody></table>':'<p class="hint">Raf boş</p>')+'</div>';return;
  }
  const lq=q.toLowerCase();
  const ps=[...S.products.values()].filter(p=>p.barcode===q||(p.name+' '+p.variant+' '+p.barcode).toLowerCase().includes(lq)).slice(0,30);
  $('fRes').innerHTML=ps.length?ps.map(p=>{const st=stockOf(p.barcode);return `<div class="card" style="margin-bottom:10px"><b>${esc(pname(p.barcode))}</b> <span class="hint code">${esc(p.barcode)}</span><div style="margin-top:6px">${st.length?st.map(s=>`<span class="shelf">${esc(s.shelf)}</span> ×${qtxt(p.barcode,s.qty)}`).join('&nbsp; '):'<span class="msg err">Stok yok</span>'}</div></div>`}).join(''):'<p class="hint">Sonuç bulunamadı</p>';
}
$('fQ').oninput=renderFind;
$('fQ').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();renderFind();$('fQ').select()}});

/* ---------- orders ---------- */
let lines=[];
$('newOrderBtn').onclick=()=>{lines=[];$('oNo').value='';$('oCust').value='';$('oMsg').textContent='';renderLines();$('dlg').showModal();foc($('oNo'))};
$('oCancel').onclick=()=>$('dlg').close();
function addLine(){
  const bc=$('oProd').value.trim();if(!bc)return;const n=Math.max(1,parseInt($('oQty').value)||1);
  const l=lines.find(x=>x.barcode===bc);l?l.qty+=n:lines.push({barcode:bc,qty:n});
  $('oProd').value='';$('oQty').value=1;foc($('oProd'));renderLines();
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
  (()=>{const left={...pk};return rows.map(r=>{const t=Math.min(left[r.barcode]||0,r.qty);left[r.barcode]=(left[r.barcode]||0)-t;return `<tr class="${t>=r.qty?'done':''}"><td><span class="shelf">${esc(r.shelf)}</span></td><td>${esc(pname(r.barcode))}</td><td class="code">${esc(r.barcode)}</td><td><b>${r.qty}</b></td><td>${t}/${r.qty}</td></tr>`}).join('')})()+'</tbody></table>'+
  (short.length?`<div class="msg err">Stokta eksik: ${short.map(s=>esc(pname(s.barcode))+' ×'+s.qty).join(', ')}</div>`:'')+
  `<div class="row" style="justify-content:space-between;margin-top:14px"><button class="x" id="pkDel">Siparişi sil</button><span class="row"><button class="g b" id="pkReset">Okutmaları sıfırla</button><button class="b" id="pkDone" ${short.length?'disabled':''}>Hazırlandı — stoktan düş</button></span></div>`;
  $('pkClose').onclick=()=>{pickNo=null;renderPick()};
  $('pkDel').onclick=()=>{if($('pkDel').dataset.sure){del('orders',key(o.no));pickNo=null;renderPick()}else{$('pkDel').dataset.sure=1;$('pkDel').textContent='Onaylamak için tekrar basın'}};
  $('pkReset').onclick=()=>put('orders',key(o.no),{...o,picked:{}});
  $('pkDone').onclick=()=>{
    if(got<total&&!$('pkDone').dataset.sure){$('pkDone').dataset.sure=1;$('pkDone').textContent=`Hepsi okutulmadı (${got}/${total}). onaylamak için basın`;return}
    rows.forEach(r=>addStock(r.shelf,r.barcode,-r.qty));
    put('orders',key(o.no),{...o,status:'done',doneAt:Date.now(),taken:rows});
  };
  $('pkScan').addEventListener('keydown',e=>{
    if(e.key!=='Enter')return;e.preventDefault();
    const bc=$('pkScan').value.trim();$('pkScan').value='';if(!bc)return;
    const need=o.items.find(i=>i.barcode===bc);const m=$('pkMsg');
    if(!need){m.textContent='⚠ Bu ürün siparişte yok!';m.className='msg err';return}
    if((pk[bc]||0)>=need.qty){m.textContent='Bu üründen tüm adet alındı';m.className='msg err';return}
    put('orders',key(o.no),{...o,picked:{...pk,[bc]:(pk[bc]||0)+1}});
    setTimeout(()=>{$('pkMsg').textContent='✓ '+pname(bc);foc($('pkScan'))},0);
  });
}

/* ---------- overview ---------- */
function renderHome(){
  const st=[...S.stock.values()];
  const used=new Set(st.filter(s=>s.qty>0).map(s=>s.shelf));
  const k=[[st.reduce((a,s)=>a+s.qty,0),'adet stokta'],[S.products.size,'ürün'],[S.shelves.size,'raf'],[S.shelves.size-[...S.shelves.values()].filter(s=>used.has(s.code)).length,'boş raf'],[[...S.orders.values()].filter(o=>o.status!=='done').length,'hazırlanacak sipariş']];
  $('kpis').innerHTML=k.map(([v,l])=>`<div class="kpi"><b>${v}</b><span>${l}</span></div>`).join('');
}
function render(){if(!ready)return;renderHome();renderShelves();renderProducts();renderOrders();renderPick();renderFind()}

/* ---------- camera scanning ---------- */
const CONT=new Set(['pkScan','oProd']); // keep camera open for many scans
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
let client=null,chan=null;
async function loadAll(){
  const all=[];
  for(let from=0;;from+=1000){
    const {data,error}=await client.from('docs').select('col,id,data').range(from,from+999);
    if(error)throw error;all.push(...data);if(data.length<1000)break;
  }
  for(const c in S)S[c].clear();
  for(const r of all)if(S[r.col])S[r.col].set(r.id,r.data);
  lsSave();render();
}
async function startSync(){
  screen('app');$('logoutBtn').classList.remove('hide');
  $('status').textContent='Veriler yükleniyor…';
  try{await loadAll()}catch(e){$('status').textContent='Bağlantı yok — cihazdaki son kayıt gösteriliyor';sb=client;window.__depoHazir=true;return}
  sb=client;window.__depoHazir=true;
  $('status').textContent='Bağlı · veriler tüm çalışanlarla ortak';
  chan?.unsubscribe();
  chan=client.channel('docs').on('postgres_changes',{event:'*',schema:'public',table:'docs'},p=>{
    if(p.eventType==='DELETE'){const o=p.old;if(S[o.col]){S[o.col].delete(o.id)}}
    else{const n=p.new;if(S[n.col])S[n.col].set(n.id,n.data)}
    lsSave();render();
  }).subscribe(s=>{if(s==='CHANNEL_ERROR'||s==='TIMED_OUT')$('status').textContent='Canlı bağlantı koptu — kendiliğinden yeniden bağlanır'});
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&sb)loadAll().catch(()=>{})});
addEventListener('online',()=>{if(sb)loadAll().then(()=>$('status').textContent='Bağlı · veriler tüm çalışanlarla ortak').catch(()=>{})});

$('loginForm').onsubmit=async e=>{
  e.preventDefault();$('lMsg').textContent='';
  const {error}=await client.auth.signInWithPassword({email:$('lEmail').value.trim().toLowerCase(),password:$('lPass').value});
  if(error){const m=String(error.message||error);$('lMsg').textContent=(/invalid login|credentials/i.test(m)?'E-posta veya şifre hatalı':/api key|apikey|jwt|401/i.test(m)?'Veritabanı anahtarı projeyle eşleşmiyor':/fetch|network/i.test(m)?'Veritabanına bağlanılamıyor':'Hata')+' ('+m+')';return}
  $('lPass').value='';startSync();
};
$('logoutBtn').onclick=async()=>{
  if(localStorage.getItem('wms-mode')==='local'){localStorage.removeItem('wms-mode');location.reload();return}
  await client?.auth.signOut();try{localStorage.removeItem(LS)}catch(e){}location.reload();
};
$('setupForm').onsubmit=e=>{
  e.preventDefault();const u=$('cUrl').value.trim(),k=$('cKey').value.trim();
  if(!/^https:\/\/.+/.test(u)||!k)return;
  localStorage.setItem('wms-cfg',JSON.stringify({supabaseUrl:u,supabaseKey:k}));location.reload();
};
$('localBtn').onclick=()=>{localStorage.setItem('wms-mode','local');location.reload()};

/* ---------- boot ---------- */
lsLoad();ready=true;render();
(async()=>{
  if(localStorage.getItem('wms-mode')==='local'){screen('app');$('logoutBtn').classList.remove('hide');$('logoutBtn').textContent='Veritabanına bağlan';$('status').textContent='Deneme: veriler sadece bu cihazda';window.__depoHazir=true;return}
  const cfg=getCfg();
  if(!cfg||typeof supabase==='undefined'){screen('setup');$('status').textContent='';return}
  client=supabase.createClient(cfg.supabaseUrl,cfg.supabaseKey,{auth:{persistSession:true,autoRefreshToken:true}});
  const {data}=await client.auth.getSession();
  if(data.session)startSync();else{screen('login');$('status').textContent=''}
})();

}
