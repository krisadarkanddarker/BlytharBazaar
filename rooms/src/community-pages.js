// Friends page (list, requests, chat).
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
let loading=false;
async function load(){if(loading)return;loading=true;try{const d=await api('/api/friends');D=d;
$('#reqs').innerHTML=(d.incoming.length||d.outgoing.length)?(d.incoming.map((u)=>'<div class="panel row" style="padding:10px;gap:8px">'+personBtn(u)+'<span class="row" style="gap:6px"><button class="btn green" data-act="accept" data-id="'+u.id+'" style="padding:6px 10px;min-height:0">Accept</button><button class="btn quiet" data-act="decline" data-id="'+u.id+'" style="padding:6px 10px;min-height:0">Decline</button></span></div>').join('')+d.outgoing.map((u)=>'<div class="panel row" style="padding:10px;gap:8px">'+personBtn(u)+'<span class="muted small">waiting…</span><button class="linkbtn" data-act="remove" data-id="'+u.id+'">Cancel</button></div>').join('')):'<p class="muted">No requests.</p>';
$('#flist').innerHTML=d.friends.length?d.friends.map((u)=>personBtn(u,'<span style="display:flex;align-items:center;gap:10px;flex:none">'+(u.unread?'<span class="pill wait">'+u.unread+'</span>':'')+'<a class="linkbtn" href="'+RB.base+'/u/'+u.id+'" style="font-size:13px;min-height:0;padding:0">Profile</a><button class="linkbtn" data-act="remove" data-id="'+u.id+'" title="Remove friend" style="min-height:0;padding:0">Remove</button></span>')).join(''):'<p class="muted">No friends yet — add someone by their display name.</p>';}catch(x){showFail($('#reqs'),x.message,load);showFail($('#flist'),x.message,load);}finally{loading=false;}}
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
async function poll(){if(!cur)return;try{const d=await api('/api/friends/'+cur+'/messages?after='+last);add(d.messages);load();}catch(x){/* ignore */}}
$('#cform').addEventListener('submit',async(e)=>{e.preventDefault();const inp=$('#din');const t=inp.value.trim();if(!t)return;$('#derr').textContent='';try{await api('/api/friends/'+cur+'/messages',{method:'POST',body:{text:t}});inp.value='';await poll();}catch(x){$('#derr').textContent=x.message;}});
load();setInterval(()=>{if(!document.hidden)load();},15000);`;
  return layout(env, ctx, { title: 'Friends', nonce, body, script, active: 'account' });
}

const KIND_LABEL = { friend: 'Friends', dm: 'Messages', seat: 'Seats', room: 'Rooms', watch: 'Watchlist', pins: 'Map pins', craft: 'Crafting' };

export function notificationsPage(env, ctx) {
  const nonce = randomId(12);
  if (!ctx.user) {
    return layout(env, ctx, { title: 'Notifications', nonce, active: 'account', body: `<h1>Notifications</h1><p class="lead">Sign in to see friend requests, messages and room updates.</p><p><a class="btn" href="${ctx.base}/account">Sign in</a></p>` });
  }
  const body = `
<div style="display:flex;flex-direction:column;gap:10px"><div class="eyebrow">NOTIFICATIONS</div>
<div class="row" style="justify-content:space-between;align-items:center"><div><h1>Notifications</h1>
<p class="lead">Friend requests, messages, seat confirmations and room updates.</p></div>
<button class="btn quiet" id="readall" type="button">Mark all read</button></div></div>
<div id="notifs" class="panel" style="display:flex;flex-direction:column;gap:4px"><p class="muted">Loading…</p></div>`;
  const script = `
const KIND=${JSON.stringify(KIND_LABEL)};
function ago2(t){const m=Math.round((Date.now()-t)/60000);if(m<1)return'just now';if(m<60)return m+'m ago';const h2=Math.round(m/60);if(h2<24)return h2+'h ago';return Math.round(h2/24)+'d ago';}
async function load(){try{const d=await api('/api/me/notifications');
$('#notifs').innerHTML=d.notifications.length?d.notifications.map((n)=>'<div class="notif" data-id="'+n.id+'" data-read="'+(n.read?1:0)+'" style="border-bottom:1px solid rgba(232,195,90,.12);cursor:pointer'+(n.read?'':';background:rgba(232,195,90,.06)')+'">'
+'<div class="row" style="justify-content:space-between;gap:12px;padding:10px 4px">'
+'<div style="min-width:0"><span class="tag plain" style="margin-right:8px">'+h(KIND[n.kind]||n.kind)+'</span>'
+'<span class="ntext" style="color:#f3ead2;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">'+h(n.text)+'</span></div>'
+'<span class="row" style="gap:10px;flex:none;align-items:center"><span class="muted small">'+ago2(n.at)+'</span><span class="muted small" aria-hidden="true">▾</span></span></div>'
+'<div class="nexp" hidden style="display:flex;gap:12px;align-items:center;padding:0 4px 10px">'
+'<span class="muted small">'+(n.read?'Read':'New')+' · '+ago2(n.at)+(n.read?' · deletes 48h after reading':'')+'</span>'
+(n.link?'<a class="linkbtn" href="'+h(n.link)+'">Open →</a>':'')
+'</div></div>').join(''):'<p class="muted">Nothing yet — friend requests, messages and room updates show up here.</p>';bumpUnread(d.unread);}catch(x){showFail($('#notifs'),x.message,load);}}
function bumpUnread(n){document.querySelectorAll('[data-notifcount]').forEach((el)=>{el.textContent=n;el.hidden=n<1;});}
$('#notifs').addEventListener('click',async(e)=>{const a=e.target.closest('a');if(a)return;const row=e.target.closest('.notif');if(!row)return;
const exp=row.querySelector('.nexp');const opening=exp.hasAttribute('hidden');exp.toggleAttribute('hidden',!opening);
if(opening&&row.dataset.read!=='1'){row.dataset.read='1';
try{await api('/api/me/notifications/read',{method:'POST',body:{id:Number(row.dataset.id)}});}catch(x){}
row.style.background='';const t=row.querySelector('.ntext');if(t)t.style.webkitLineClamp='';
document.querySelectorAll('[data-notifcount]').forEach((el)=>{const n=Math.max(0,(parseInt(el.textContent,10)||1)-1);el.textContent=n;el.hidden=n<1;});}});
$('#readall').addEventListener('click',async()=>{try{await api('/api/me/notifications/read',{method:'POST',body:{all:true}});load();bumpUnread(0);}catch(x){alert(x.message);}});
load();`;
  return layout(env, ctx, { title: 'Notifications', nonce, body, script, active: 'account' });
}


