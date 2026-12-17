// Friends page (list, requests, chat) and the public published-kits list.
import { esc, randomId } from './util.js';
import { layout } from './pages.js';

export function friendsPage(env, ctx) {
  const nonce = randomId(12);
  if (!ctx.user) {
    return layout(env, ctx, { title: 'Friends', nonce, active: 'account', body: `<h1>Friends</h1><p class="lead">Sign in to add friends, chat and share kits and rooms.</p><p><a class="btn" href="${ctx.base}/account">Sign in</a></p>` });
  }
  const body = `
<div style="display:flex;flex-direction:column;gap:10px"><div class="eyebrow">SOCIAL</div><h1>Friends</h1>
<p class="lead">Add players by their display name, chat, and send each other kits and rooms.</p></div>
<div class="row" style="align-items:flex-start;gap:24px">
<aside style="flex:1 1 300px;display:flex;flex-direction:column;gap:16px">
<section class="panel" style="display:flex;flex-direction:column;gap:10px"><h2 style="font-size:20px">Add a friend</h2>
<form id="addf" style="display:flex;gap:8px"><input type="text" name="name" maxlength="20" placeholder="Their display name" required style="flex:1;min-width:0"><button class="btn" type="submit">Add</button></form>
<p class="err" id="aerr" role="alert"></p><p class="ok" id="aok" role="status"></p></section>
<section class="panel" style="display:flex;flex-direction:column;gap:8px"><h2 style="font-size:20px">Friend requests</h2><div id="reqs"><p class="muted">Loading…</p></div></section>
<section class="panel" style="display:flex;flex-direction:column;gap:8px"><h2 style="font-size:20px">Friends</h2><div id="flist"><p class="muted">Loading…</p></div></section>
</aside>
<section id="chat" class="panel" style="flex:999 1 520px;display:flex;flex-direction:column;gap:12px;min-height:420px">
<div id="chathead" class="row" style="justify-content:space-between"><h2 style="font-size:20px">Chat</h2><span class="muted small">Pick a friend</span></div>
<div id="log" class="chatlog" style="min-height:280px" aria-live="polite"><p class="muted small" data-empty style="margin:0">Select a friend on the left to start chatting.</p></div>
<form id="cform" hidden style="display:flex;flex-direction:column;gap:8px"><label class="sr" for="din">Message</label>
<input id="din" type="text" maxlength="1000" autocomplete="off" placeholder="Message…" style="width:100%">
<p class="err" id="derr" role="alert"></p><button class="btn" type="submit">Send</button></form>
<p class="muted small">Tip: paste a kit-builder or room link into chat and it opens for them.</p>
</section></div>`;
  const script = `
const ME=${JSON.stringify(ctx.user.id)};const SITE=${JSON.stringify(env.SITE_URL || '')};let D=null,cur=null,last=0,timer=null;
function avatarHtml(u,sz){return u.avatar?'<img src="'+h(u.avatar)+'" alt="" style="width:'+sz+'px;height:'+sz+'px;border-radius:50%;object-fit:cover;flex:none">':'<span class="avatar sm" style="width:'+sz+'px;height:'+sz+'px;font-size:'+(sz*0.45)+'px;--c:'+(u.verified?'#e8c35a':'#9fa898')+'">'+h((u.name||'?').charAt(0))+'</span>';}
function personBtn(u,extra){return '<button class="linkbtn" data-p="'+u.id+'" style="display:flex;align-items:center;gap:10px;width:100%;text-align:left;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.04)">'+avatarHtml(u,30)+'<span style="flex:1;min-width:0;color:#f3ead2;overflow-wrap:anywhere">'+h(u.name)+(u.verified?' <span class="verified">✓ Verified</span>':'')+'</span>'+(extra||'')+'</button>';}
async function load(){const d=await api('/api/friends');D=d;
$('#reqs').innerHTML=(d.incoming.length||d.outgoing.length)?(d.incoming.map((u)=>'<div class="panel row" style="padding:10px;gap:8px">'+personBtn(u)+'<span class="row" style="gap:6px"><button class="btn green" data-act="accept" data-id="'+u.id+'" style="padding:6px 10px;min-height:0">Accept</button><button class="btn quiet" data-act="decline" data-id="'+u.id+'" style="padding:6px 10px;min-height:0">Decline</button></span></div>').join('')+d.outgoing.map((u)=>'<div class="panel row" style="padding:10px;gap:8px">'+personBtn(u)+'<span class="muted small">waiting…</span><button class="linkbtn" data-act="remove" data-id="'+u.id+'">Cancel</button></div>').join('')):'<p class="muted">No requests.</p>';
$('#flist').innerHTML=d.friends.length?d.friends.map((u)=>personBtn(u,(u.unread?'<span class="pill wait">'+u.unread+'</span>':''))).join(''):'<p class="muted">No friends yet — add someone by their display name.</p>';}
$('#addf').addEventListener('submit',async(e)=>{e.preventDefault();$('#aerr').textContent='';$('#aok').textContent='';try{const d=await api('/api/friends/requests',{method:'POST',body:{name:e.target.name.value}});e.target.name.value='';$('#aok').textContent=d.accepted?'They had already asked you — you are now friends!':'Request sent.';load();}catch(x){$('#aerr').textContent=x.message;}});
document.addEventListener('click',async(e)=>{const a=e.target.closest('[data-act]');if(a){try{await api('/api/friends/'+a.dataset.id+'/'+a.dataset.act,{method:'POST',body:{}});load();}catch(x){alert(x.message);}return;}
const p=e.target.closest('[data-p]');if(p){cur=p.dataset.p;last=0;clearInterval(timer);const f=(D?D.friends.concat(D.incoming):[]).find((x)=>x.id===cur)||{id:cur,name:'Friend'};
$('#chathead').innerHTML='<h2 style="font-size:20px">'+h(f.name)+'</h2><span class="muted small">Friend</span>';$('#log').innerHTML='';$('#cform').hidden=false;$('#derr').textContent='';poll();timer=setInterval(poll,4000);}});
function add(ms){if(!ms.length)return;const e=$('#log').querySelector('[data-empty]');if(e)e.remove();const near=$('#log').scrollHeight-$('#log').scrollTop-$('#log').clientHeight<40;
ms.forEach((m)=>{if(m.id<=last)return;last=m.id;const mine=m.from===ME;const d=document.createElement('div');d.style.cssText='display:flex;flex-direction:column;align-items:'+(mine?'flex-end':'flex-start');
let inner='';if(m.text)inner+='<div style="max-width:85%;padding:8px 12px;border-radius:12px;background:'+(mine?'#e8c35a':'rgba(255,255,255,.08)')+';color:'+(mine?'#14110a':'#f3ead2')+'">'+linkify(m.text)+'</div>';
if(m.kit){const k=m.kit;inner+='<a href="'+SITE+'/kit-builder?kit='+encodeURIComponent(k.payload)+'" class="panel" style="max-width:85%;padding:10px;display:block"><span class="small muted">KIT</span><div style="color:#f3ead2">'+h(k.name)+'</div><div class="small muted">'+(k.cls?h(k.cls)+' · ':'')+(k.gearScore!=null?'GS '+k.gearScore:'')+(k.cost!=null?' · '+k.cost.toLocaleString()+'g':'')+'</div></a>';}
if(m.roomId)inner+='<a href="'+RB.base+'/#room-'+h(m.roomId)+'" class="panel" style="max-width:85%;padding:10px;display:block"><span class="small muted">ROOM</span><div style="color:#f3ead2">Shared a room</div></a>';
d.innerHTML=inner;$('#log').appendChild(d);});
if(near)$('#log').scrollTop=$('#log').scrollHeight;}
function linkify(t){return h(t).replace(/(https?:\\/\\/[^\\s]+)/g,'<a href="$1" target="_blank" rel="noopener">$1</a>');}
async function poll(){if(!cur)return;try{const d=await api('/api/friends/'+cur+'/messages?after='+last);add(d.messages);}catch(x){/* ignore */}}
$('#cform').addEventListener('submit',async(e)=>{e.preventDefault();const inp=$('#din');const t=inp.value.trim();if(!t)return;$('#derr').textContent='';try{await api('/api/friends/'+cur+'/messages',{method:'POST',body:{text:t}});inp.value='';await poll();}catch(x){$('#derr').textContent=x.message;}});
load();`;
  return layout(env, ctx, { title: 'Friends', nonce, body, script, active: 'account' });
}

export function kitsPage(env, ctx) {
  const nonce = randomId(12);
  const site = env.SITE_URL || '';
  const body = `
<div style="display:flex;flex-direction:column;gap:10px"><div class="eyebrow">COMMUNITY</div>
<div class="row" style="justify-content:space-between;align-items:flex-end"><div><h1>Published Kits</h1>
<p class="lead">Loadouts players built and shared. Open one to load it straight into the Kit Builder.</p></div>
<a class="btn" href="${site}/kit-builder">Create a kit</a></div></div>
<div id="kits" class="grid"></div><p class="muted" id="more"></p>`;
  const script = `
let page=1;
async function load(){const d=await api('/api/kits?page='+page);page++;
$('#kits').insertAdjacentHTML('beforeend',d.kits.map((k)=>'<div class="card" style="--c:#bea8f2"><div class="row" style="gap:8px"><span class="avatar sm" style="--c:#bea8f2">'+(k.posterAvatar?'<img src="'+h(k.posterAvatar)+'" style="width:100%;height:100%;border-radius:50%;object-fit:cover">':h((k.poster||'?').charAt(0)))+'</span><div style="flex:1;min-width:0"><h3 style="font-size:17px">'+h(k.name)+'</h3><div class="small muted"><a href="'+RB.base+'/u/'+h(k.posterId)+'" style="color:#c9c3b0">'+h(k.poster)+'</a>'+(k.posterVerified?' <span class="verified">✓ Verified</span>':'')+'</div></div></div>'+
'<div class="muted small">'+(k.cls?h(k.cls):'')+(k.gearScore!=null?' · GS '+k.gearScore:'')+(k.cost!=null?' · '+k.cost.toLocaleString()+'g':'')+'</div>'+
(k.description?'<p class="small" style="margin:0;color:#c9c3b0">'+h(k.description)+'</p>':'')+
'<button class="btn" data-use="'+h(k.id)+'" type="button">Use this kit</button></div>').join(''));
$('#more').innerHTML=d.hasMore?'<button class="linkbtn" id="next" type="button">Load more</button>':'<span class="muted">Showing all '+$('#kits').children.length+' kits.</span>';}
document.addEventListener('click',async(e)=>{if(e.target.id==='next'){load();return;}const b=e.target.closest('[data-use]');if(!b)return;b.disabled=true;
try{const k=await api('/api/kits/'+b.dataset.use);location.href=${JSON.stringify(site)}+'/kit-builder?kit='+encodeURIComponent(k.payload);}catch(x){alert(x.message);b.disabled=false;}});
load();`;
  return layout(env, ctx, { title: 'Published Kits', nonce, body, script, active: 'rooms' });
}
