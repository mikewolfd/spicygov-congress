const $=(s,p=document)=>p.querySelector(s),all=(s,p=document)=>[...p.querySelectorAll(s)]
const id=s=>document.getElementById(s),base=$('.logo').getAttribute('href')
const el=(t,p,...k)=>{const e=Object.assign(document.createElement(t),p);e.append(...k);return e}
const cn=(t,c,...k)=>el(t,{className:c},...k),link=(h,l,c='')=>el('a',{href:h,className:c},...(Array.isArray(l)?l:[l]))
const span=(t,c='s')=>cn('span',c,...(Array.isArray(t)?t:[t])),ps=(...k)=>cn('p','s after',...k),sa=(e,k,v)=>e.setAttribute(k,v)
const BILL=/((?<![A-Za-z.])(?:H\.R\.|S\.|[HS]\.(?:J\.|Con\.)?Res\.) \d+\b)/,nw=t=>t.split(BILL).map((p,i)=>i%2?span(p,'nw'):p)
const count=n=>n.toLocaleString('en-US'),date=new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeZone:'UTC'}),day=d=>d&&date.format(new Date(d))
const ordinal=n=>n+(n%100>10&&n%100<14?'th':['th','st','nd','rd'][n%10]||'th')
const stages='law president both one floor stopped committee'.split(' ')
const rankOf=r=>/^Agreed to in the /.test(r[2])||/^(A bill )?to (designate|name|rename) /i.test(r[1])?5:stages.indexOf(/^Vetoed/.test(r[2])?'president':r[4])

/** Wait for a pause in typing. */
function soon(run){let t;function l(){l.cancel();t=setTimeout(run,200)}l.cancel=()=>clearTimeout(t);return l}
const on=(e,...a)=>e?.addEventListener(...a),click=(e,fn)=>on(e,'click',fn),submit=(e,fn)=>on(e,'submit',ev=>{ev.preventDefault();fn?.()})
const options=s=>[...s.options].map(o=>o.value),choose=(s,v)=>{if(s&&options(s).includes(v))s.value=v}
const params=new URLSearchParams(location.search),url=p=>'?'+new URLSearchParams(Object.entries(p).filter(([,v])=>v))
const keep=p=>{const u=url(p);history.replaceState(null,'',u==='?'?location.pathname:u)}
const zipIn=t=>/^\s*(\d{5})(?:[-\s]?\d{4})?\s*$/.exec(t)?.[1]
const correction=({changed})=>changed.length?'Showing results for '+changed.map(([a,b])=>'“'+b+'” instead of “'+a+'”').join(' and ')+'. ':''

const track=typeof __civicTrack!='undefined'&&__civicTrack,err=' could not load. Check your connection and try again.'
const now=()=>globalThis.performance?.now()??Date.now()
const route=$('link[rel=canonical]')?.href?.endsWith('/404.html')?{route_template:'/404',surface:'not_found'}:track&&track.classifyRoute(location.pathname,base)
const {route_template,surface}=route,ep='static-index'
const send=(event,d)=>track&&track.send({event,surface,route_template,status:'ok',...d})
const failed=(s,a,e,t,i,p=ep)=>send('client_error',{surface:s,action_name:a,item_id:i,engine_path:p,status:'fetch_error',http_status:e.status||0,latency_ms:now()-t})
if(track){
 send('view_open',{item_id:route.item_id,referrer_kind:track.classifyReferrer(document.referrer,location.hostname)})
 click(document,({target})=>{
  const a=target.closest?.('a[href]')
  if(!a)return
  let u
  try{u=new URL(a.getAttribute('href'),location.href)}catch{return}
  if(/^https?:$/.test(u.protocol)&&u.origin!==location.origin)send('action',{action_name:track.classifyOutbound(u,a.textContent),item_id:u.hostname})
 })
}
function session(box,s){
 if(!track)return
 const x=track.createSearchSession()
 click(box,({target})=>{
  const a=target.closest('a[href]'),li=a?.closest('li'),ul=li?.parentElement
  if(!ul||!box.contains(ul))return
  const h=x.flush()
  send('result_click',{surface:s,rank:[...ul.children].indexOf(li)+1,search_id:h?.search_id,latency_ms:h?now()-h.settledAt:0,...track.classifyResultLink(a.getAttribute('href'),base)})
 })
 return x
}
const entry=record,cache=new Map()
const once=(k,get)=>(cache.has(k)||cache.set(k,get().catch(e=>{cache.delete(k);throw e})),cache.get(k))
async function json(k,st){
 const t=now(),r=await fetch(base+'data/'+k+'.json')
 if(!r.ok){if(r.status===404&&k.startsWith('zips/'))return {};throw r}
 const rows=await r.json()
 if(st)Object.assign(st,{ms:now()-t,bytes:+r.headers?.get('content-length')||0})
 return rows
}
const kinds='lawmakers committees bills hearings votes'.split(' '),labels=['Lawmakers','Committees','Bills','Hearings and meetings','Recorded votes'],stats={}
let cold=true
function load(k,cs,keys){
 const fs=k==='lawmakers'||k==='committees'?[k]:cs.map(c=>c+'/'+k)
 keys.push(...fs)
 return once('g '+fs,async()=>index((await Promise.all(fs.map((f,i)=>once(f,async()=>(await json(f,stats[f]={})).map(row=>entry(row[1],row[2]+' '+row[5],{row,kind:k,congress:f===k?null:cs[i],...(/^(bills|topics)/.test(k)?{number:row[5].split(' ')[0],rank:rankOf(row)}:{})})))))) .flat()))
}
function report(keys,s,i,list){
 let ms=0,bytes=0
 for(const k of keys)if(stats[k]){ms=Math.max(ms,stats[k].ms);bytes+=stats[k].bytes;delete stats[k]}
 if(ms>=100||!list&&cold)send('data_perf',{surface:s,item_id:i,engine_path:ep,latency_ms:ms,bytes})
 if(!list)cold=false
}

const unicode=/[^\x00-\x7f]/
const fold=t=>t.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'')
 .replace(/\b(?:[a-z]\.){2,}/g,s=>s.replaceAll('.','')).replace(/['’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const stem=w=>w.length>4&&!NOT_PLURAL.has(w)?w.replace(/ies$/,'y').replace(/([^sui])s$/,'$1'):w
const stop=new Set('as at be been from has have how is it or that this was what which who will with would are were does do did'.split(' '))
const tokens=t=>[...new Set(t.split(' ').filter(w=>w&&!FILLER.has(w)&&!stop.has(w)).map(stem))]
function parse(t){
 const ids=[],text=fold(t).replace(/(?<!\S)(?:h ?r|s|[hs] ?(?:j ?|con ?)?res) ?\d{1,5}(?: 1[12]\d(?:th|st|nd|rd)?(?: congress)?)?(?!\S)/g,s=>(ids.push(billNumber(s)),''))
 return {ids,text:text.trim(),terms:tokens(text)}
}
function index(rows){
 const m=rows.terms=new Map()
 rows.forEach(({row:r,number,all},i)=>{
  const t=r[1]+' '+r[2]+' '+r[5],ks=tokens(unicode.test(t)?fold(t):all)
  if(number)ks.push('#'+number)
  else if(/\d/.test(t))for(const b of parse(t).ids)ks.push('#'+b.id)
  for(const w of ks){if(!m.has(w))m.set(w,[]);m.get(w).push(i)}
 })
 return rows
}
function lookup(gs,raw,{ids,text,terms}=parse(raw)){
 const n=terms.length
 if(!raw||text&&!ids.length&&n<3&&!unicode.test(text)){
  const r=search(gs,n?text.split(' ').filter(w=>!stop.has(w)).join(' '):text)
  if(!/ies\b/.test(text)||r.found.some(g=>g.length))return r
 }
 const words=terms.map(typed=>({typed,any:[typed]})),ctx=ids.length&&wordsOf(text),ov=r=>ctx.filter(w=>has(r,w)).length
 const some=[],need=Math.max(2,Math.ceil(n*.35))
 const found=gs.map(g=>{
  const h=new Int32Array(g.length),ti=[],ot=[],pt=[],ex=[]
  some.push(pt)
  for(const w of terms)for(const i of g.terms.get(w)||[])h[i]++
  for(const b of ids)for(const i of g.terms.get('#'+b.id)||[])if(!b.congress||g[i].congress===b.congress)h[i]=-1
  for(let i=0;i<g.length;i++){
   if(!h[i])continue
   const r=g[i]
   if(h[i]<0)ex.push(r)
   else if(h[i]===n){const t=tokens(fold(r.row[1]));(terms.every(w=>t.includes(w))?ti:ot).push(r)}
   else if(h[i]>=need)pt.push(i)
  }
  const rk=(a,b)=>(a.rank||0)-(b.rank||0)
  return ex.sort((a,b)=>ov(b)-ov(a)).concat(mixed(ti.sort(rk)),mixed(ot.sort(rk)))
 })
 let extra=0
 if(n>=2&&found.flat().length<10){
  const sz=w=>gs.reduce((a,g)=>a+(w?g.terms.get(w)?.length||0:g.length),0),tot=sz()+1,wt=terms.map(w=>1+Math.log(tot/(1+sz(w))))
  gs.forEach((g,k)=>{
   const a=some[k]
   if(!a.length)return
   const sc=new Float64Array(g.length)
   terms.forEach((w,j)=>{for(const i of g.terms.get(w)||[])sc[i]+=wt[j]})
   a.sort((x,y)=>sc[y]-sc[x]);extra+=a.length
   for(const i of a)found[k].push(g[i])
  })
 }
 return {found,words,changed:[],extra,need}
}
function detail({row,kind},words){
 const [,ti,d,,,nm]=row
 if(kind!=='hearings'||!words.length||mentions(ti+' '+d,words,true))return d
 const a=nm.split(' | ')
 return a.find(s=>mentions(s,words,true))||a.find(s=>mentions(s,words))||d
}
function pager(box,btn,sz,line,start){
 let rows,shown,note
 const more=()=>{box.append(...rows.slice(shown,shown+sz).map(line));shown=Math.min(shown+sz,rows.length);btn.hidden=shown===rows.length;note(rows.length,btn.hidden?'':' '+count(shown)+' shown.')}
 click(btn,()=>rows?more():start())
 return (items,notify)=>{rows=items;shown=0;note=notify;box.replaceChildren();more()}
}

for(const form of [...all('[data-search]'),...all('[data-list]')]){
 const {list,congress,earlier}=form.dataset,full=form.dataset.search==='all'
 const inp=$('input',form),sc=$('select',form),box=list?$('[data-rows]'):$('[data-hits]',form.parentElement)
 const sf=list?list.startsWith('topics/')?'topic_list':list+'_list':full?'search':'home_search',log=session(box,sf),key=list?'group':'in',path=full||list?'':base+'search/'
 let turn=0,words
 const show=list&&pager(box,$('[data-next]'),50,r=>el('li',{},span(day(r.row[3])),link(base+r.row[0],r.row[1]),span(nw(detail(r,words))))),ch=sc&&options(sc)
 const src=(q,keys)=>{
  const nm=q.ids.find(b=>b.congress)?.congress||billNumber(q.text)?.congress,c=list?congress:ch?.includes(nm)?nm:sc?.value||congress,cs=c==='all'?ch.filter(x=>x!=='all'):[c]
  return {c,cs,data:Promise.all((list?[list]:kinds).map(k=>load(k,cs,keys)))}
 }
 async function run(imm=false){
  const t=now(),mine=++turn,q=inp.value.trim(),v=sc?.value
  if(!list&&q.length<2){log?.clear();sa(box,'aria-busy','false');box.replaceChildren();return}
  if(!list){sa(box,'aria-busy','true');box.replaceChildren(ps('Searching bills, hearings, and votes…'))}
  const parsed=parse(q),keys=[],p={q,[key]:v}
  try{
   const {c,cs,data}=src(parsed,keys),gs=await data
   if(mine!==turn)return
   report(keys,sf,list?keys[0]:c,list)
   if(list&&v)gs[0]=await once('filter '+v,async()=>index(gs[0].filter(r=>r.row[4]===v)))
   const res=lookup(gs,q,parsed),{found,extra,maybe}=res,tot=found.reduce((n,g)=>n+g.length,0)
   words=res.words
   log?.record({surface:sf,route_template,query:q,result_count:tot,latency_ms:now()-t,immediate:imm,filters:'congress='+c+(list&&v?'&group='+v:'')})
   const msg=[correction(res)],none='Nothing matches. Try fewer words.'
   if(extra)msg.push(el('strong',{},'Partial matches include at least '+res.need+' of '+words.length+' search words. '))
   if(maybe)msg.push('Did you mean ',link(path+url({...p,q:maybe}),'“'+maybe+'”'),'? ')
   if(list){show(found[0],(n,s)=>$('[data-count]').replaceChildren(...msg,n?count(n)+' found.'+s:v||gs[0].length?none:'Nothing is on record yet.'));keep(p);return}
   const zip=zipIn(q),cnts=found.map(({length:n},i)=>n&&count(n)+' '+(n===1?kinds[i].slice(0,-1):kinds[i]))
   const note=ps(...msg,tot?'Found '+cnts.filter(Boolean).join(', ')+'.':zip?'':none)
   if(zip)note.append(' ',link(base+'lawmakers/?q='+zip,'See who represents ZIP code '+zip))
   if(earlier!==undefined||sc&&!tot&&!zip&&v!=='all')note.append(' ',link(path+url({q,in:'all'}),'Search every Congress'))
   const hits=rows=>el('ul',{className:'hits',ariaLabel:'Results'},...rows.map(r=>{const [h,ti,,d,ty]=r.row;return el('li',{},el('a',{href:base+h},ti,span(nw([r.kind==='hearings'&&ty,day(d),detail(r,words)].filter(Boolean).join('. ')),'')))}))
   if(full){
    box.replaceChildren(note)
    found.forEach((g,i)=>{
     if(!g.length)return
     const sec=el('section',{},el('h2',{},labels[i]),hits(g.slice(0,12)))
     if(g.length>12){
      const rest=ps('See the rest:')
      for(const c of i>1?cs:['']){const n=c?g.filter(r=>r.congress===c).length:g.length;if(n)rest.append(' ',link(base+kinds[i]+'/'+(c?c+'/':'')+url({q}),(c?ordinal(+c)+' Congress':labels[i])+', '+count(n)))}
      sec.append(rest)
     }
     box.append(sec)
    })
   }else{
    const rows=found.flat(),top=new Set(found.flatMap((g,i)=>g.slice(0,[1,1,2,1,1][i])))
    for(const r of rows){if(top.size===6)break;top.add(r)}
    if(tot>6)note.append(' ',link(path+url({q}),'See all results'))
    box.replaceChildren(...(tot?[hits(rows.filter(r=>top.has(r)))]:[]),note)
   }
   sa(box,'aria-busy','false');sa(box,'role','status')
  }catch(e){
   if(mine!==turn)return
   if(!list)sa(box,'aria-busy','false')
   ;(list?$('[data-count]'):box).textContent=list?'The full list could not load. The newest records are shown.':'Search'+err
   failed(sf,list?'list_index_load':'search_index_load',e,t,list&&keys[0])
  }
 }
 const later=soon(run)
 on(inp,'input',later)
 if(!list)on(inp,'focus',()=>src(parse(inp.value),[]).data.catch(()=>{}),{once:true})
 if(list||full){
  inp.value=params.get('q')||'';choose(sc,list?params.get('group'):params.get('in')??params.get('congress'))
  const go=()=>{later.cancel();if(full)keep({q:inp.value.trim(),in:sc?.value});run(true)}
  submit(form,go);on(sc,'change',go);run(true)
 }else on(form,'submit',()=>{later.cancel();log?.flush()})
}
for(const a of all('.congs a'))click(a,()=>a.search=location.search)
function buttons(box,key,fn){
 const sel='[data-'+key+']'
 click(box,e=>{const b=e.target.closest(sel);if(b)fn(b.dataset[key])})
 return v=>all(sel,box).forEach(b=>sa(b,'aria-pressed',String(v===b.dataset[key])))
}
for(const box of all('[data-picker]')){
 const press=buttons(box,'pick',v=>{
  press(v)
  for(const p of all('[data-panel]',box))p.hidden=p.dataset.panel!==v
  if(matchMedia('(max-width: 820px)').matches)$('.pb',box).scrollIntoView({block:'start'})
 })
}
for(const box of all('[data-filter]')){
 const tbl=id(box.dataset.filter),more=$('[data-more="'+tbl.id+'"]'),sz=+tbl.dataset.page
 const rows=[...tbl.tBodies[0].rows],input=$('[data-find="'+tbl.id+'"]'),texts=input&&rows.map(r=>entry(r.cells[2].textContent,r.textContent,{r}))
 let wanted=rows,kind='All',lim=sz
 const press=buttons(box,'show',v=>{kind=v;lim=sz;draw()}),counts=all('button',box).map(b=>[b.dataset.show,b.appendChild(document.createTextNode(''))])
 const match=k=>wanted.filter(r=>k==='All'||r.dataset.kind.split(' ').includes(k))
 const draw=()=>{const f=match(kind),vis=new Set(f.slice(0,lim));for(const r of rows)r.hidden=!vis.has(r);press(kind);more.hidden=f.length<=lim}
 const tally=()=>{for(const [k,t] of counts)t.data=' '+count(match(k).length)}
 function seek(){
  const q=input.value.trim(),r=search([texts],q)
  wanted=r.found[0].map(x=>x.r);lim=sz
  $('[data-found]').textContent=q?correction(r)+(wanted.length?count(wanted.length)+' found.':'Nothing matches. Try fewer words.'):''
  history.replaceState(null,'',q?url({q}):location.pathname+location.hash);tally();draw()
 }
 if(input){
  submit(input.form);on(input,'input',soon(seek));input.value=params.get('q')||''
  if(input.value)seek()
  const tg=location.hash&&id(location.hash.slice(1))
  if(tg){lim=Math.max(lim,rows.indexOf(tg)+1);requestAnimationFrame(()=>tg.scrollIntoView({block:'center'}))}
 }
 click(more,()=>{lim+=sz;draw()});tally();draw()
}
const form=$('[data-lawmakers]')
if(form){
 const q=id('find'),st=id('state'),ch=id('chamber'),note=$('[data-count]'),intro=note.textContent,more=$('[data-everyone]'),split=$('[data-split]'),gone=$('.gone')
 const ppl=all('[data-people] li'),act=ppl.filter(p=>!gone?.contains(p)),list=act[0]?.parentElement
 const names=ppl.map(p=>entry($('a',p).textContent,p.textContent+' '+(p.dataset.also||''),{p}))
 const plc=Object.fromEntries([...st.options].map(o=>[o.value,o.textContent.replace(/^(?=District|Northern|U\.S\.)/,'the ')]))
 const seat=([s,d])=>plc[s]+(d?'’s '+ordinal(d)+' District':'')
 let open=false,moved=false,turn=0,last=''
 const emit=(item_id,n,t)=>{
  const filters=ch.value&&'chamber='+ch.value.toLowerCase()
  if(last===item_id+filters)return
  last=item_id+filters
  send('action',{surface:'lawmakers',action_name:'lawmaker_lookup',item_id,result_count:n,filters,status:n?'ok':'zero',engine_path:item_id.startsWith('zip:')?'zip-lookup':ep,latency_ms:now()-t})
 }
 const show=rows=>{const set=new Set(rows);return ppl.filter(p=>{const {place,chamber:c}=p.dataset;return !(p.hidden=!set.has(p)||!!st.value&&place!==st.value||!!ch.value&&c!==ch.value)})}
 async function byZip(zip,t,mine){
  st.value=''
  const pre=zip.slice(0,3),key='zips/'+pre,item='zip:'+pre+'xx'
  let data
  try{data=(await once(key,()=>json(key)))[zip]}catch(e){
   if(turn===mine){show([]);note.textContent='The ZIP code list could not load. Try again or choose your state.';failed('lawmakers','zip_load',e,t,item,'zip-lookup')}
   return
  }
  if(turn!==mine)return
  split.hidden=!!data;more.hidden=true;if(gone)gone.hidden=true
  const parts=data?.now.filter(([s])=>plc[s])||[],lb='ZIP code '+zip
  const rows=act.filter(({dataset:r})=>r.chamber==='Senate'&&parts.some(([s])=>s===r.place)),vac=[]
  for(const part of parts){
   const [s,d]=part,reps=act.filter(({dataset:r})=>r.chamber==='House'&&r.place===s&&(d===0||r.district===String(d)))
   if(!reps.length&&d!==null)vac.push(seat(part))
   rows.push(...reps)
  }
  emit(item,show(rows).length,t)
  if(!parts.length)return note.replaceChildren(data?lb+' is outside the places that send someone to Congress.':'We don’t have '+lb+'. Check the number or choose a state.')
  list?.prepend(...rows);moved=true
  const [p,...rest]=parts,{next}=data
  note.replaceChildren(lb,!rest.length?' is in '+seat(p)+'.':!rest[0][2]?' is almost all in '+seat(p)+'. Less than 1% is in '+rest.map(seat).join(', ')+'.':' is split. '+parts.map(x=>(x[2]?'About '+Math.min(x[2],99)+'%':'Less than 1%')+' is in '+seat(x)+'.').join(' '))
  if(p[1]===null)note.append(' We can’t tell the district for some post office boxes.')
  if(rest.length||p[1]===null)note.append(' ',link(form.dataset.house,'Find your district by street address'),'.')
  if(vac.length)note.append(' No one is listed for '+vac.join(', ')+'.')
  if(next)note.append(' In January '+form.dataset.next+', '+(next.length>1?'the largest part':'this ZIP')+' will be in '+seat(next[0])+'.')
 }
 function draw(){
  const t=now(),mine=++turn,text=q.value.trim(),zip=zipIn(text)
  if(zip)return byZip(zip,t,mine)
  split.hidden=false;if(moved)list?.append(...act);moved=false
  const half=/^\d{1,4}$/.test(text),res=search([names],half?'':text),rows=show(res.found[0].map(x=>x.p)),n=rows.length,f=rows.filter(p=>gone?.contains(p)).length,flt=res.words.length||st.value||ch.value
  more.hidden=!!flt||open
  if(!more.hidden)for(const p of rows.slice(50))p.hidden=true
  if(gone)gone.hidden=!f||!more.hidden
  note.textContent=half?'Type all five digits of the ZIP code.':correction(res)+(!flt?intro:n?count(n-f)+' in office'+(f?', and '+count(f)+' no longer in Congress':'')+'.':'Nobody matches. Try a last name or another place.')
  if(st.value)emit(st.value,n,t);else last=''
 }
 choose(st,params.get('state'));q.value=params.get('q')||''
 click(more,()=>{open=true;draw()});form.hidden=false;submit(form,draw)
 on(form,'input',e=>{if(e.target===st&&zipIn(q.value))q.value='';draw();keep({q:q.value.trim(),state:st.value})})
 draw()
}
const isSplit=l=>l!==l.toUpperCase(),box=$('[data-ballots]')
if(box){
 const cast=JSON.parse(id('ballots').textContent),inp=$('input',box),sc=$('select',box),note=$('[data-found]'),old=$('[data-older]')
 const word={Y:'Yes',N:'No',G:'Guilty',Q:'Not guilty',P:'Present',M:'Did not vote',O:'Other'},ask=s=>s?span(s,'s ask'):'',td=(...k)=>el('td',{},...k)
 const show=pager($('[data-cast]'),old,25,({vote:[d,ti,p,q,rs,y,no,u,,,vp],letter})=>{
  const l=letter.toUpperCase(),ic=cn('i','sq'+('YG'.includes(l)?' y':'NQ'.includes(l)?'':' a'))
  const vl=vp?link(base+vp,'Vote details','s'):typeof u==='string'&&/^https?:\/\/[^\s\u0000-\u001f\u007f]+$/i.test(u)?link(u,'Vote record','s'):''
  return el('tr',{},cn('td','nw',day(d)),td(p?link(base+p,nw(ti),'t'):span(nw(ti),'t'),ask(q)),td(span([ic,word[l]],'nw'),ask(isSplit(letter)&&'Against most of the party')),td(span(rs+', '+count(y)+' to '+count(no),'nw'),' ',vl))
 },draw)
 let kind=box.dataset.ballots,turn=0
 const lat=(a,b)=>b.vote[0].localeCompare(a.vote[0])
 async function draw(){
  const t=now(),mine=++turn,c=sc?.value||Object.keys(cast)[0]
  press(kind);note.textContent='Loading the votes.'
  try{
   const rows=await once(c,()=>Promise.all(Object.entries(cast[c]).map(async([ch,ls])=>(await json(c+'/'+ch.toLowerCase()+'-votes')).flatMap((v,i)=>ls[i]?.trim()?[entry(v[1],v[3]+' '+(v[9]||''),{vote:v,letter:ls[i],congress:c,number:v[2].split('/')[2]})]:[]))).then(a=>a.flat().sort(lat)))
   if(turn!==mine)return
   const q=inp.value.trim(),res=search([rows],q)
   show(res.found[0].filter(({letter:l,vote:v})=>kind==='all'||(kind==='split'?isSplit(l):kind==='missed'?l==='M':v[8])).sort(lat),(n,s)=>note.textContent=correction(res)+(n?count(n)+(n===1?' vote.':' votes.')+s:!q?'No votes like that on record.':kind==='all'?'No recorded vote matches that. Try a bill’s name or number.':'Nothing under this filter matches. Try “Every vote”.'))
  }catch(e){if(turn!==mine)return;note.textContent='The full record'+err;failed('lawmaker','ballots_load',e,t,route.item_id)}
 }
 const later=soon(draw),press=buttons(box,'show',v=>{later.cancel();kind=v;draw()})
 on(sc,'change',()=>{later.cancel();draw()});on(inp,'input',()=>{if(inp.value.trim()&&kind==='bills')kind='all';later()})
 box.hidden=old.hidden=false
}
const roll=$('[data-roll]')
if(roll){
 const body=$('[data-roll-body]',roll)
 on(roll,'toggle',async()=>{
  if(!roll.open||roll.dataset.loaded)return
  const t=now(),[c,ch,i]=roll.dataset.roll.split('/'),n=+i
  body.textContent='Loading roll call…'
  try{
   const rows=await once(c+'/'+ch+'-roll',()=>json(c+'/'+ch+'-roll')),g={y:[],n:[],p:[],m:[],o:[]}
   let gy=0,gn=0
   for(const [mid,nm,pt,st,ls] of rows){
    const l=ls[n]
    if(!l||l===' ')continue
    const u=l.toUpperCase(),pl=[pt,st].filter(Boolean).join('-')
    if(u==='G')gy=1;if(u==='Q')gn=1
    g['YG'.includes(u)?'y':'NQ'.includes(u)?'n':u==='P'?'p':u==='M'?'m':'o'].push(el('li',{},mid?link(base+'lawmakers/'+mid+'/',nm):nm,pl?', '+pl:'',...(isSplit(l)?[' ',span('(against party)')]:[])))
   }
   const out=[]
   for(const [k,lb] of [['y',gy?'Guilty':'Yes'],['n',gn?'Not guilty':'No'],['p','Present'],['m','Did not vote'],['o','Other']])if(g[k].length)out.push(cn('h3','cong',lb+' ('+count(g[k].length)+')'),cn('ul','names',...g[k]))
   body.replaceChildren(...(out.length?out:[cn('p','s','No individual votes on record.')]))
   roll.dataset.loaded='1'
  }catch(e){body.textContent='The full roll call'+err;failed('vote','roll_load',e,t,roll.dataset.roll)}
 })
}
