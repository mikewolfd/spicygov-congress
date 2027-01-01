const $=(s,p=document)=>p.querySelector(s), all=(s,p=document)=>[...p.querySelectorAll(s)]
const id=s=>document.getElementById(s), base=$('.logo').getAttribute('href')
function el(tag,props,...kids){
 const e=Object.assign(document.createElement(tag),props)
 e.append(...kids)
 return e
}
const link=(href,label,className='')=>el('a',{href,className},label)
const span=(text,className='s')=>el('span',{className},text)
const count=n=>n.toLocaleString('en-US')
const date=new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeZone:'UTC'})
const day=d=>d&&date.format(new Date(d))
const ordinal=n=>n+(n%100>10&&n%100<14?'th':['th','st','nd','rd'][n%10]||'th')
const stages='law president both one floor stopped committee'.split(' ')
const rankOf=r=>/^Agreed to in the /.test(r[2])||/^(A bill )?to (designate|name|rename) /i.test(r[1])?5:
 stages.indexOf(/^Vetoed/.test(r[2])?'president':r[4])

/** Wait for a pause in typing. */
function soon(run){
 let timer
 function later(){later.cancel();timer=setTimeout(run,200)}
 later.cancel=()=>clearTimeout(timer)
 return later
}
const on=(e,...args)=>e?.addEventListener(...args)
const click=(e,fn)=>on(e,'click',fn)
const submit=(e,fn)=>on(e,'submit',ev=>{ev.preventDefault();fn?.()})
const options=s=>[...s.options].map(o=>o.value)
function choose(s,v){if(s&&options(s).includes(v))s.value=v}
const params=new URLSearchParams(location.search)
const url=p=>'?'+new URLSearchParams(Object.entries(p).filter(([,v])=>v))
function keep(p){
 const u=url(p)
 history.replaceState(null,'',u==='?'?location.pathname:u)
}
const zipIn=t=>/^\s*(\d{5})(?:[-\s]?\d{4})?\s*$/.exec(t)?.[1]
const correction=({changed})=>changed.length?'Showing results for '+changed.map(([a,b])=>'“'+b+'” instead of “'+a+'”').join(' and ')+'. ':''

const track=typeof __civicTrack!='undefined'&&__civicTrack
const now=()=>globalThis.performance?.now()??Date.now()
const route=$('link[rel=canonical]')?.href?.endsWith('/404.html')?
 {route_template:'/404',surface:'not_found'}:track&&track.classifyRoute(location.pathname,base)
const {route_template,surface}=route,engine_path='static-index'
const send=(event,data)=>track&&track.send({event,surface,route_template,status:'ok',...data})
function failed(surface,action_name,e,t,item_id,engine_path='static-index'){
 send('client_error',{surface,action_name,item_id,engine_path,status:'fetch_error',http_status:e.status||0,latency_ms:now()-t})
}
if(track){
 send('view_open',{item_id:route.item_id,referrer_kind:track.classifyReferrer(document.referrer,location.hostname)})
 click(document,({target})=>{
  const a=target.closest?.('a[href]')
  if(!a)return
  let u
  try{u=new URL(a.getAttribute('href'),location.href)}catch{return}
  if(/^https?:$/.test(u.protocol)&&u.origin!==location.origin)
   send('action',{action_name:track.classifyOutbound(u,a.textContent),item_id:u.hostname})
 })
}
function session(box,surface){
 if(!track)return
 const s=track.createSearchSession()
 click(box,({target})=>{
  const a=target.closest('a[href]'),li=a?.closest('li'),ul=li?.parentElement
  if(!ul||!box.contains(ul))return
  const hit=s.flush()
  send('result_click',{surface,rank:[...ul.children].indexOf(li)+1,search_id:hit?.search_id,
   latency_ms:hit?now()-hit.settledAt:0,...track.classifyResultLink(a.getAttribute('href'),base)})
 })
 return s
}

// Capture record before ask.js redefines it in the preview.
const entry=record
const cache=new Map()
function once(key,get){
 if(!cache.has(key))cache.set(key,get().catch(e=>{cache.delete(key);throw e}))
 return cache.get(key)
}
async function json(key,stat){
 const t=now(),r=await fetch(base+'data/'+key+'.json')
 if(!r.ok){
  if(r.status===404&&key.startsWith('zips/'))return {}
  throw r
 }
 const rows=await r.json()
 if(stat)Object.assign(stat,{ms:now()-t,bytes:+r.headers?.get('content-length')||0})
 return rows
}
const kinds=['lawmakers','bills','hearings','votes']
const labels=['Lawmakers','Bills','Hearings and meetings','Recorded votes']
const stats={}
let cold=true
function load(kind,cs,keys){
 const files=kind==='lawmakers'?[kind]:cs.map(c=>c+'/'+kind)
 keys.push(...files)
 return once('group '+files,async()=>{
  const lists=await Promise.all(files.map((key,i)=>once(key,async()=>{
   const rows=await json(key,stats[key]={})
   return rows.map(row=>entry(row[1],row[2]+' '+row[5],{row,kind,congress:key===kind?null:cs[i],
    ...(/^(bills|topics)/.test(kind)?{number:row[5].split(' ')[0],rank:rankOf(row)}:{})}))
  })))
  return index(lists.flat())
 })
}
function report(keys,surface,item_id,list){
 let ms=0,bytes=0
 for(const k of keys)if(stats[k]){
  ms=Math.max(ms,stats[k].ms)
  bytes+=stats[k].bytes
  delete stats[k]
 }
 if(ms>=100||!list&&cold)send('data_perf',{surface,item_id,engine_path,latency_ms:ms,bytes})
 if(!list)cold=false
}

const unicode=/[^\x00-\x7f]/
const fold=t=>t.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'')
 .replace(/\b(?:[a-z]\.){2,}/g,s=>s.replaceAll('.','')).replace(/['’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const stem=w=>w.length>4&&!NOT_PLURAL.has(w)?w.replace(/ies$/,'y').replace(/([^sui])s$/,'$1'):w
const stop=new Set('as at be been from has have how is it or that this was what which who will with would are were does do did'.split(' '))
const tokens=t=>[...new Set(t.split(' ').filter(w=>w&&!FILLER.has(w)&&!stop.has(w)).map(stem))]
function parse(t){
 const ids=[]
 const text=fold(t).replace(/(?<!\S)(?:h ?r|s|[hs] ?(?:j ?|con ?)?res) ?\d{1,5}(?: 1[12]\d(?:th|st|nd|rd)?(?: congress)?)?(?!\S)/g,s=>{
  ids.push(billNumber(s))
  return ''
 })
 return {ids,text:text.trim(),terms:tokens(text)}
}
// One entry per row per term.
function index(rows){
 const map=rows.terms=new Map()
 rows.forEach(({row:r,number,all},i)=>{
  const t=r[1]+' '+r[2]+' '+r[5],keys=tokens(unicode.test(t)?fold(t):all)
  if(number)keys.push('#'+number)
  else if(/\d/.test(t))for(const b of parse(t).ids)keys.push('#'+b.id)
  for(const w of keys){
   if(!map.has(w))map.set(w,[])
   map.get(w).push(i)
  }
 })
 return rows
}
function lookup(groups,raw,{ids,text,terms}=parse(raw)){
 const n=terms.length
 if(!raw||text&&!ids.length&&n<3&&!unicode.test(text)){
  const r=search(groups,n?text.split(' ').filter(w=>!stop.has(w)).join(' '):text)
  if(!/ies\b/.test(text)||r.found.some(g=>g.length))return r
 }
 const words=terms.map(typed=>({typed,any:[typed]}))
 const context=ids.length&&wordsOf(text)
 const overlap=r=>context.filter(w=>has(r,w)).length
 const some=[],need=Math.max(2,Math.ceil(n*.35))
 const found=groups.map(g=>{
  const hits=new Int32Array(g.length),title=[],other=[],part=[],exact=[]
  some.push(part)
  for(const w of terms)for(const i of g.terms.get(w)||[])hits[i]++
  for(const b of ids)for(const i of g.terms.get('#'+b.id)||[])
   if(!b.congress||g[i].congress===b.congress)hits[i]=-1
  for(let i=0;i<g.length;i++){
   if(!hits[i])continue
   const r=g[i]
   if(hits[i]<0)exact.push(r)
   else if(hits[i]===n){
    const t=tokens(fold(r.row[1]))
    if(terms.every(w=>t.includes(w)))title.push(r)
    else other.push(r)
   }else if(hits[i]>=need)part.push(i)
  }
  const rank=(a,b)=>(a.rank||0)-(b.rank||0)
  return exact.sort((a,b)=>overlap(b)-overlap(a)).concat(mixed(title.sort(rank)),mixed(other.sort(rank)))
 })
 let extra=0
 if(n>=2&&found.flat().length<10){
  const size=w=>groups.reduce((a,g)=>a+(w?g.terms.get(w)?.length||0:g.length),0)
  const total=size()+1,weights=terms.map(w=>1+Math.log(total/(1+size(w))))
  groups.forEach((g,k)=>{
   const a=some[k]
   if(!a.length)return
   const score=new Float64Array(g.length)
   terms.forEach((w,j)=>{for(const i of g.terms.get(w)||[])score[i]+=weights[j]})
   a.sort((x,y)=>score[y]-score[x])
   extra+=a.length
   for(const i of a)found[k].push(g[i])
  })
 }
 return {found,words,changed:[],extra,need}
}

function detail({row,kind},words){
 const [,title,d,,,names]=row
 if(kind!=='hearings'||!words.length||mentions(title+' '+d,words,true))return d
 const a=names.split(' | ')
 return a.find(s=>mentions(s,words,true))||a.find(s=>mentions(s,words))||d
}
function pager(box,button,size,line,start){
 let rows,shown,note
 function more(){
  box.append(...rows.slice(shown,shown+size).map(line))
  shown=Math.min(shown+size,rows.length)
  button.hidden=shown===rows.length
  note(rows.length,button.hidden?'':' '+count(shown)+' shown.')
 }
 click(button,()=>rows?more():start())
 return (items,notify)=>{
  rows=items
  shown=0
  note=notify
  box.replaceChildren()
  more()
 }
}

for(const form of [...all('[data-search]'),...all('[data-list]')]){
 const {list,congress,earlier}=form.dataset,full=form.dataset.search==='all'
 const input=$('input',form),scope=$('select',form),box=list?$('[data-rows]'):$('[data-hits]',form.parentElement)
 const surface=list?list.startsWith('topics/')?'topic_list':list+'_list':full?'search':'home_search'
 const log=session(box,surface),key=list?'group':'in'
 const path=full||list?'':base+'search/'
 let turn=0,words
 const show=list&&pager(box,$('[data-next]'),50,r=>el('li',{},span(day(r.row[3])),link(base+r.row[0],r.row[1]),span(detail(r,words))))
 const choices=scope&&options(scope)
 function sources(q,keys){
  const named=q.ids.find(b=>b.congress)?.congress||billNumber(q.text)?.congress
  const c=list?congress:choices?.includes(named)?named:scope?.value||congress
  const cs=c==='all'?choices.filter(x=>x!=='all'):[c]
  return {c,cs,data:Promise.all((list?[list]:kinds).map(k=>load(k,cs,keys)))}
 }
 async function run(immediate=false){
  const t=now(),mine=++turn,q=input.value.trim(),v=scope?.value
  if(!list&&q.length<2){log?.clear();box.replaceChildren();return}
  const parsed=parse(q),keys=[],p={q,[key]:v}
  try{
   const {c,cs,data}=sources(parsed,keys),groups=await data
   if(mine!==turn)return
   report(keys,surface,list?keys[0]:c,list)
   if(list&&v)groups[0]=await once('filter '+v,async()=>index(groups[0].filter(r=>r.row[4]===v)))
   const result=lookup(groups,q,parsed),{found,extra,maybe}=result
   words=result.words
   const total=found.reduce((n,g)=>n+g.length,0)
   log?.record({surface,route_template,query:q,result_count:total,latency_ms:now()-t,immediate,
    filters:'congress='+c+(list&&v?'&group='+v:'')})
   const msg=[correction(result)]
   if(extra)msg.push(el('strong',{},'Partial matches include at least '+result.need+' of '+words.length+' search words. '))
   if(maybe)msg.push('Did you mean ',link(path+url({...p,q:maybe}),'“'+maybe+'”'),'? ')
   const none='Nothing matches. Try fewer words.'
   if(list){
    show(found[0],(n,s)=>$('[data-count]').replaceChildren(...msg,n?count(n)+' found.'+s:v||groups[0].length?none:'Nothing is on record yet.'))
    keep(p)
    return
   }
   const zip=zipIn(q),counts=found.map(({length:n},i)=>n&&count(n)+' '+(n===1?kinds[i].slice(0,-1):kinds[i]))
   const note=el('p',{className:'s after'},...msg,total?'Found '+counts.filter(Boolean).join(', ')+'.':zip?'':none)
   if(zip)note.append(' ',link(base+'lawmakers/?q='+zip,'See who represents ZIP code '+zip))
   if(earlier!==undefined||scope&&!total&&!zip&&v!=='all')note.append(' ',link(path+url({q,in:'all'}),'Search every Congress'))
   function item(r){
    const [href,title,,date,type]=r.row
    return el('li',{},el('a',{href:base+href},title,span([r.kind==='hearings'&&type,day(date),detail(r,words)].filter(Boolean).join('. '),'')))
   }
   const hits=rows=>el('ul',{className:'hits',ariaLabel:'Results'},...rows.map(item))
   if(full){
    box.replaceChildren(note)
    found.forEach((g,i)=>{
     if(!g.length)return
     const section=el('section',{},el('h2',{},labels[i]),hits(g.slice(0,12)))
     if(g.length>12){
      const rest=el('p',{className:'s after'},'See the rest:')
      for(const c of i?cs:['']){
       const n=c?g.filter(r=>r.congress===c).length:g.length
       if(n)rest.append(' ',link(base+kinds[i]+'/'+(c?c+'/':'')+url({q}),(c?ordinal(+c)+' Congress':'Lawmakers')+', '+count(n)))
      }
      section.append(rest)
     }
     box.append(section)
    })
   }else{
    const rows=found.flat(),top=new Set(found.flatMap((g,i)=>g.slice(0,[1,2,2,1][i])))
    for(const r of rows){if(top.size===6)break;top.add(r)}
    if(total>6)note.append(' ',link(path+url({q}),'See all results'))
    box.replaceChildren(...(total?[hits(rows.filter(r=>top.has(r)))]:[]),note)
   }
   box.setAttribute('role','status')
  }catch(e){
   if(mine!==turn)return
   ;(list?$('[data-count]'):box).textContent=list?'The full list could not load. The newest records are shown.':'Search could not load. Check your connection and try again.'
   failed(surface,list?'list_index_load':'search_index_load',e,t,list&&keys[0])
  }
 }
 const later=soon(run)
 on(input,'input',later)
 if(!list)on(input,'focus',()=>sources(parse(input.value),[]).data.catch(()=>{}),{once:true})
 if(list||full){
  input.value=params.get('q')||''
  choose(scope,list?params.get('group'):params.get('in')??params.get('congress'))
  const go=()=>{
   later.cancel()
   if(full)keep({q:input.value.trim(),in:scope?.value})
   run(true)
  }
  submit(form,go)
  on(scope,'change',go)
  run(true)
 }else on(form,'submit',()=>{later.cancel();log?.flush()})
}

for(const a of all('.congs a'))click(a,()=>a.search=location.search)
function buttons(box,key,fn){
 const sel='[data-'+key+']'
 click(box,e=>{
  const b=e.target.closest(sel)
  if(b)fn(b.dataset[key])
 })
 return v=>all(sel,box).forEach(b=>b.setAttribute('aria-pressed',String(v===b.dataset[key])))
}
for(const box of all('[data-picker]')){
 const press=buttons(box,'pick',v=>{
  press(v)
  for(const p of all('[data-panel]',box))p.hidden=p.dataset.panel!==v
  if(matchMedia('(max-width: 820px)').matches)$('.pb',box).scrollIntoView({block:'start'})
 })
}
for(const box of all('[data-filter]')){
 const table=id(box.dataset.filter),more=$('[data-more="'+table.id+'"]'),size=+table.dataset.page
 const rows=[...table.tBodies[0].rows],input=$('[data-find="'+table.id+'"]')
 const texts=input&&rows.map(r=>entry(r.cells[2].textContent,r.textContent,{r}))
 let wanted=rows,kind='All',limit=size
 const press=buttons(box,'show',v=>{kind=v;limit=size;draw()})
 const counts=all('button',box).map(b=>[b.dataset.show,b.appendChild(document.createTextNode(''))])
 const match=k=>wanted.filter(r=>k==='All'||r.dataset.kind.split(' ').includes(k))
 function draw(){
  const found=match(kind),visible=new Set(found.slice(0,limit))
  for(const r of rows)r.hidden=!visible.has(r)
  press(kind)
  more.hidden=found.length<=limit
 }
 function seek(){
  const q=input.value.trim(),r=search([texts],q)
  wanted=r.found[0].map(x=>x.r)
  limit=size
  $('[data-found]').textContent=q?correction(r)+(wanted.length?count(wanted.length)+' found.':'Nothing matches. Try fewer words.'):''
  history.replaceState(null,'',q?url({q}):location.pathname+location.hash)
  tally()
  draw()
 }
 function tally(){for(const [k,t] of counts)t.data=' '+count(match(k).length)}
 if(input){
  submit(input.form)
  on(input,'input',soon(seek))
  input.value=params.get('q')||''
  if(input.value)seek()
  const target=location.hash&&id(location.hash.slice(1))
  if(target){
   limit=Math.max(limit,rows.indexOf(target)+1)
   requestAnimationFrame(()=>target.scrollIntoView({block:'center'}))
  }
 }
 click(more,()=>{limit+=size;draw()})
 tally()
 draw()
}

const form=$('[data-lawmakers]')
if(form){
 const q=id('find'),st=id('state'),ch=id('chamber')
 const note=$('[data-count]'),intro=note.textContent,more=$('[data-everyone]'),split=$('[data-split]'),gone=$('.gone')
 const people=all('[data-people] li'),active=people.filter(p=>!gone?.contains(p)),list=active[0]?.parentElement
 const names=people.map(p=>entry($('a',p).textContent,p.textContent+' '+(p.dataset.also||''),{p}))
 const places=Object.fromEntries([...st.options].map(o=>[o.value,o.textContent.replace(/^(?=District|Northern|U\.S\.)/,'the ')]))
 const seat=([s,d])=>places[s]+(d?'’s '+ordinal(d)+' District':'')
 let open=false,moved=false,turn=0,last=''
 function emit(item_id,result_count,t){
  const filters=ch.value&&'chamber='+ch.value.toLowerCase()
  if(last===item_id+filters)return
  last=item_id+filters
  send('action',{surface:'lawmakers',action_name:'lawmaker_lookup',item_id,result_count,filters,
   status:result_count?'ok':'zero',engine_path:item_id.startsWith('zip:')?'zip-lookup':engine_path,latency_ms:now()-t})
 }
 function show(rows){
  const set=new Set(rows)
  return people.filter(p=>{
   const {place,chamber:c}=p.dataset
   return !(p.hidden=!set.has(p)||!!st.value&&place!==st.value||!!ch.value&&c!==ch.value)
  })
 }
 async function byZip(zip,t,mine){
  st.value=''
  const pre=zip.slice(0,3),key='zips/'+pre,item='zip:'+pre+'xx'
  let data
  try{data=(await once(key,()=>json(key)))[zip]}catch(e){
   if(turn===mine){
    show([])
    note.textContent='The ZIP code list could not load. Try again or choose your state.'
    failed('lawmakers','zip_load',e,t,item,'zip-lookup')
   }
   return
  }
  if(turn!==mine)return
  split.hidden=!!data
  more.hidden=true
  if(gone)gone.hidden=true
  const parts=data?.now.filter(([s])=>places[s])||[],label='ZIP code '+zip
  const rows=active.filter(({dataset:r})=>r.chamber==='Senate'&&parts.some(([s])=>s===r.place)),vacant=[]
  for(const part of parts){
   const [s,d]=part
   const reps=active.filter(({dataset:r})=>r.chamber==='House'&&r.place===s&&(d===0||r.district===String(d)))
   if(!reps.length&&d!==null)vacant.push(seat(part))
   rows.push(...reps)
  }
  emit(item,show(rows).length,t)
  if(!parts.length)return note.replaceChildren(data?label+' is outside the places that send someone to Congress.':
   'We don’t have '+label+'. Check the number or choose a state.')
  list?.prepend(...rows)
  moved=true
  const [p,...rest]=parts,{next}=data
  note.replaceChildren(label,!rest.length?' is in '+seat(p)+'.':
   !rest[0][2]?' is almost all in '+seat(p)+'. Less than 1% is in '+rest.map(seat).join(', ')+'.':
   ' is split. '+parts.map(p=>(p[2]?'About '+Math.min(p[2],99)+'%':'Less than 1%')+' is in '+seat(p)+'.').join(' '))
  if(p[1]===null)note.append(' We can’t tell the district for some post office boxes.')
  if(rest.length||p[1]===null)note.append(' ',link(form.dataset.house,'Find your district by street address'),'.')
  if(vacant.length)note.append(' No one is listed for '+vacant.join(', ')+'.')
  if(next)note.append(' In January '+form.dataset.next+', '+(next.length>1?'the largest part':'this ZIP')+' will be in '+seat(next[0])+'.')
 }
 function draw(){
  const t=now(),mine=++turn,text=q.value.trim(),zip=zipIn(text)
  if(zip)return byZip(zip,t,mine)
  split.hidden=false
  if(moved)list?.append(...active)
  moved=false
  const half=/^\d{1,4}$/.test(text),result=search([names],half?'':text)
  const rows=show(result.found[0].map(x=>x.p)),n=rows.length,f=rows.filter(p=>gone?.contains(p)).length
  const filtered=result.words.length||st.value||ch.value
  more.hidden=!!filtered||open
  if(!more.hidden)for(const p of rows.slice(50))p.hidden=true
  if(gone)gone.hidden=!f||!more.hidden
  note.textContent=half?'Type all five digits of the ZIP code.':correction(result)+(!filtered?intro:n?
   count(n-f)+' in office'+(f?', and '+count(f)+' no longer in Congress':'')+'.':'Nobody matches. Try a last name or another place.')
  if(st.value)emit(st.value,n,t)
  else last=''
 }
 choose(st,params.get('state'))
 q.value=params.get('q')||''
 click(more,()=>{open=true;draw()})
 form.hidden=false
 submit(form,draw)
 on(form,'input',e=>{
  if(e.target===st&&zipIn(q.value))q.value=''
  draw()
  keep({q:q.value.trim(),state:st.value})
 })
 draw()
}

// Lowercase = party split.
const box=$('[data-ballots]')
if(box){
 const cast=JSON.parse(id('ballots').textContent)
 const input=$('input',box),scope=$('select',box),note=$('[data-found]'),older=$('[data-older]')
 const word={Y:'Yes',N:'No',G:'Guilty',Q:'Not guilty',P:'Present',M:'Did not vote',O:'Other'}
 const split=l=>l!==l.toUpperCase()
 const ask=s=>s?span(s,'s ask'):''
 const td=(...kids)=>el('td',{},...kids)
 const show=pager($('[data-cast]'),older,25,({vote,letter})=>{
  const [date,title,path,q,result,yes,no,u]=vote,l=letter.toUpperCase()
  const icon=el('i',{className:'sq'+('YG'.includes(l)?' y':'NQ'.includes(l)?'':' a')})
  return el('tr',{},el('td',{className:'nw'},day(date)),td(path?link(base+path,title,'t'):span(title,'t'),ask(q)),
   td(el('span',{className:'nw'},icon,word[l]),ask(split(letter)&&'Against most of the party')),
   td(span(result+', '+count(yes)+' to '+count(no),'nw'),' ',typeof u==='string'&&/^https?:\/\/[^\s\u0000-\u001f\u007f]+$/i.test(u)?link(u,'Vote record','s'):''))
 },draw)
 let kind=box.dataset.ballots,turn=0
 const latest=(a,b)=>b.vote[0].localeCompare(a.vote[0])
 async function draw(){
  const t=now(),mine=++turn,c=scope?.value||Object.keys(cast)[0]
  press(kind)
  note.textContent='Loading the votes.'
  try{
   const rows=await once(c,()=>Promise.all(Object.entries(cast[c]).map(async([ch,letters])=>{
    const votes=await json(c+'/'+ch.toLowerCase()+'-votes')
    return votes.flatMap((vote,i)=>letters[i]?.trim()?[entry(vote[1],vote[3]+' '+(vote[9]||''),
     {vote,letter:letters[i],congress:c,number:vote[2].split('/')[2]})]:[])
   })).then(a=>a.flat().sort(latest)))
   if(turn!==mine)return
   const q=input.value.trim(),result=search([rows],q)
   show(result.found[0].filter(({letter:l,vote:v})=>kind==='all'||(kind==='split'?split(l):kind==='missed'?l==='M':v[8])).sort(latest),
    (n,s)=>note.textContent=correction(result)+(n?count(n)+(n===1?' vote.':' votes.')+s:
     !q?'No votes like that on record.':kind==='all'?'No recorded vote matches that. Try a bill’s name or number.':'Nothing under this filter matches. Try “Every vote”.'))
  }catch(e){
   if(turn!==mine)return
   note.textContent='The full record could not load. Check your connection and try again.'
   failed('lawmaker','ballots_load',e,t,route.item_id)
  }
 }
 const later=soon(draw)
 const press=buttons(box,'show',v=>{later.cancel();kind=v;draw()})
 on(scope,'change',()=>{later.cancel();draw()})
 on(input,'input',()=>{if(input.value.trim()&&kind==='bills')kind='all';later()})
 box.hidden=older.hidden=false
}
