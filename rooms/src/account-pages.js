// Account, email-link confirm, admin review and simple message pages.
import { esc, randomId, REGIONS, season } from './util.js';
import { layout, notFoundPage } from './pages.js';

export const CLASSES = ['Fighter', 'Barbarian', 'Rogue', 'Ranger', 'Wizard', 'Cleric', 'Bard', 'Warlock', 'Druid', 'Sorcerer'];
export const MAX_CHARACTERS = 12;

export function messagePage(env, ctx, title, text, status = 200) {
  const nonce = randomId(12);
  const r = layout(env, ctx, { title, nonce, active: 'account', body: `<h1>${esc(title)}</h1><p class="lead">${esc(text)}</p><p><a href="${ctx.base}/account">Back to sign in</a> · <a href="${ctx.base}/">Room board</a></p>` });
  return new Response(r.body, { status, headers: r.headers });
}

export function accountPage(env, ctx) {
  const nonce = randomId(12);
  if (!ctx.user) {
    const body = `
<div style="display:flex;flex-direction:column;gap:10px"><div class="eyebrow">ACCOUNT</div><h1>Sign in</h1>
<p class="lead">You don't need an account to join a room. Sign in to host rooms, verify your characters and get the ✓ Verified badge.</p></div>
<div class="row" style="align-items:flex-start;gap:24px">
<div class="panel" style="flex:1 1 360px;display:flex;flex-direction:column;gap:14px">
<a class="btn" href="${ctx.base}/auth/google">Continue with Google</a>
<a class="btn" href="${ctx.base}/auth/discord" style="background:#8f9cf5">Continue with Discord</a>
<form id="email" style="display:flex;flex-direction:column;gap:12px;margin-top:8px">
<label>Or get a sign-in link by email<input type="email" name="email" required maxlength="200" autocomplete="email"></label>
<div id="bot"></div><p class="err" id="err" role="alert"></p>
<button class="btn ghost" type="submit">Email me a link</button>
<p class="ok" id="sent" role="status"></p>
</form></div>
<aside class="panel" style="flex:1 1 300px"><h2 style="font-size:20px">What we keep</h2><ul style="padding-left:20px;line-height:1.5">
<li>Google: your email and first name.</li><li>Discord: your user id, display name and username, no email. Your username shows on your profile.</li><li>Email link: just the email.</li>
<li>Character screenshots are seen only by the reviewers.</li></ul></aside></div>`;
    const script = `
let getBot=()=>'';bot($('#bot')).then((g)=>{getBot=g;});
$('#email').addEventListener('submit',async(e)=>{e.preventDefault();const f=e.target;$('#err').textContent='';$('#sent').textContent='';const b=f.querySelector('[type=submit]');b.disabled=true;
try{await api('/api/auth/email',{method:'POST',body:{email:f.email.value,turnstile:getBot()}});$('#sent').textContent='Check your inbox. The link works once and runs out in 15 minutes.';}
catch(x){$('#err').textContent=x.message;}b.disabled=false;if(window.turnstile)turnstile.reset();});`;
    return layout(env, ctx, { title: 'Sign in', nonce, body, script, active: 'account', turnstile: true });
  }
  const u = ctx.user;
  const body = `
<div style="display:flex;flex-direction:column;gap:10px"><div class="eyebrow">ACCOUNT</div><h1>${esc(u.display_name || 'Your account')}</h1>
<p class="lead">Verify up to ${MAX_CHARACTERS} characters. A reviewer checks the screenshot, then your rooms and seats show ✓ Verified.</p></div>
<div class="row" style="align-items:flex-start;gap:24px">
<section class="panel" style="flex:999 1 560px;display:flex;flex-direction:column;gap:16px">
<div class="row" style="justify-content:space-between"><h2>Your characters</h2><span class="muted"><span id="count"></span> · <a href="${ctx.base}/characters">Manage characters →</a></span></div>
<div id="chars" class="grid"></div>
<div id="verify" style="display:flex;flex-direction:column;gap:14px;border-top:1px solid rgba(232,195,90,.2);padding-top:16px">
<h3>Verify by screenshot</h3>
<ol class="steps" aria-label="Verify steps"><li data-s="1" aria-current="step">Step 1</li><li data-s="2">Step 2</li><li data-s="3">Step 3</li><li data-s="4">Result</li></ol>
<form id="s1" style="display:flex;flex-direction:column;gap:14px">
<p style="margin:0;color:#f3ead2;font-size:18px">1. Enter what the screenshot will show</p>
<label>Character name<input type="text" name="name" maxlength="20" required autocomplete="off"><span class="muted small">Capital letters count, so type it exactly as it shows in game.</span></label>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:14px">
<label>Level<input type="number" name="level" min="1" max="999" required></label>
<label>Class<select name="cls">${CLASSES.map((c) => `<option>${c}</option>`).join('')}</select></label>
</div>
<button class="btn" type="submit">Verify this information</button></form>
<form id="s2" hidden style="display:flex;flex-direction:column;gap:14px">
<p style="margin:0;color:#f3ead2;font-size:18px">2. Send a screenshot of your character screen</p>
<p class="muted" style="margin:0">Take it in the lobby so the nameplate under your character clearly shows your name and level. The image below is a sample.</p>
<img src="${ctx.base}/static/sample-character.png" alt="Sample: character screen with the nameplate showing SquireKrisa, Lv. 46, 796 Fame" width="400" height="449" style="max-width:320px;width:100%;height:auto;border-radius:10px;border:1px solid rgba(232,195,90,.3)">
<label>Screenshot (PNG, JPEG or WEBP, up to 5 MB)<input type="file" name="shot" accept="image/png,image/jpeg,image/webp" required></label>
<div class="row"><button class="btn quiet" type="button" id="back">Back</button><button class="btn" type="submit">Send screenshot</button></div></form>
<div id="s3" hidden class="panel" style="background:#0f2219"><p style="margin:0;color:#f3ead2;font-size:18px">3. Checking your screenshot…</p><p class="muted" style="margin:0">The bot is reading the name and level.</p></div>
<div id="s4" hidden style="display:flex;flex-direction:column;gap:12px"><div id="res"></div><button class="btn ghost" type="button" id="again">Verify another character</button></div>
<p class="err" id="err" role="alert"></p><p class="muted" id="reset" aria-live="polite" style="margin:0"></p>
</div></section>
<aside style="flex:1 1 300px;display:flex;flex-direction:column;gap:16px">
<form id="profile" class="panel" style="display:flex;flex-direction:column;gap:12px">
<h2 style="font-size:20px">Profile</h2>
<label>Display name<input type="text" name="displayName" maxlength="20" required value="${esc(u.display_name || '')}"></label>
<label>Region<select name="region"><option value="">Not set</option>${REGIONS.map((r) => `<option${u.region === r ? ' selected' : ''}>${esc(r)}</option>`).join('')}</select></label>
<label>About me <span class="muted small">(shows on your profile, up to 200 characters, no links)</span><textarea name="about" maxlength="200" rows="3">${esc(u.about || '')}</textarea></label>
<p class="err" id="perr" role="alert"></p><p class="ok" id="pok" role="status"></p>
<button class="btn ghost" type="submit">Save</button></form>
<div class="panel" style="display:flex;flex-direction:column;gap:10px">
<h2 style="font-size:20px">Discord</h2>
${u.discord_id ? `<p style="margin:0">Connected${u.discord_name ? ` as <span style="color:#f3ead2">@${esc(u.discord_name)}</span>` : ''}. It shows on your profile.</p>
<p class="err" id="derr" role="alert"></p>${u.email || u.google_sub ? '<button class="btn quiet" id="dc" type="button">Disconnect Discord</button>' : '<p class="muted small" style="margin:0">Discord is how you sign in, so it stays connected.</p>'}` : `<p class="muted" style="margin:0">Connect Discord so players can find you. Your Discord name shows on your profile.</p>
<a class="btn" href="${ctx.base}/auth/discord?link=1" style="background:#8f9cf5">Connect Discord</a>`}</div>
<div class="panel row" style="justify-content:space-between">
<span class="muted small">${u.email ? esc(u.email) : u.discord_id ? 'Signed in with Discord' : ''}</span>
<a href="${ctx.base}/u/${esc(u.id)}">View your profile</a>
${u.isAdminAccount ? `<a href="${ctx.base}/admin">Review queue</a>` : ''}
<button class="btn quiet" id="out" type="button">Sign out</button></div>
</aside></div>`;
  const script = `
const LABEL={verified:'✓ Verified',waiting:'Waiting for review',rejected:'Not approved'};
async function load(){const d=await api('/api/characters');const live=d.characters.filter((c)=>c.status==='verified'||c.status==='waiting');
$('#count').textContent=d.characters.filter((c)=>c.status==='verified').length+' of '+d.max+' verified';
$('#chars').innerHTML=d.characters.length?d.characters.map((c)=>'<div class="card" style="--c:'+(c.status==='verified'?'#6fcf8a':c.status==='waiting'?'#f0a35a':'#9fa898')+'"><h3>'+h(c.name)+'</h3><div class="muted">'+h(c.cls)+' · level '+c.level+'</div><div>'+LABEL[c.status]+(c.reason?' <span class="muted small">('+h(c.reason)+')</span>':'')+'</div><button class="linkbtn" data-rm="'+c.id+'" type="button">Remove</button></div>').join(''):'<p class="muted">No characters yet.</p>';
$('#s1').querySelector('[type=submit]').disabled=live.length>=d.max;}
$('#chars').addEventListener('click',async(e)=>{const b=e.target.closest('[data-rm]');if(!b||!confirm('Remove this character?'))return;try{await api('/api/characters/'+b.dataset.rm+'/remove',{method:'POST'});load();}catch(x){alert(x.message);}});
const steps=(n)=>{for(const i of [1,2,3,4]){const el=$('#s'+i);el.hidden=i!==n;const li=document.querySelector('.steps [data-s="'+i+'"]');if(i===n)li.setAttribute('aria-current','step');else li.removeAttribute('aria-current');li.classList.toggle('done',i<n);}};
let claim=null;
let rt;function showReset(at){clearInterval(rt);const el=$('#reset');if(!at){el.textContent='';return;}const p=(n)=>String(n).padStart(2,'0');const tick=()=>{const s=Math.max(0,Math.ceil((at-Date.now())/1000));el.textContent=s?'Daily limit resets in '+p(Math.floor(s/3600))+':'+p(Math.floor(s%3600/60))+':'+p(s%60):'The daily limit has reset. You can try again now.';if(!s)clearInterval(rt);};tick();rt=setInterval(tick,1000);}
$('#s1').addEventListener('submit',(e)=>{e.preventDefault();const f=e.target;$('#err').textContent='';showReset();claim={name:f.elements.name.value.trim(),level:f.elements.level.value,cls:f.elements.cls.value};steps(2);});
$('#back').addEventListener('click',()=>steps(1));
$('#again').addEventListener('click',()=>{$('#s1').reset();$('#s2').reset();steps(1);});
$('#s2').addEventListener('submit',async(e)=>{e.preventDefault();$('#err').textContent='';showReset();const fd=new FormData();fd.set('name',claim.name);fd.set('level',claim.level);fd.set('cls',claim.cls);fd.set('shot',e.target.elements.shot.files[0]);steps(3);
try{const r=await fetch(RB.base+'/api/characters',{method:'POST',body:fd,credentials:'same-origin'});const d=await r.json().catch(()=>({error:'Unexpected reply.'}));if(!r.ok){const er=new Error(d.error||'Upload failed.');er.resetAt=d.resetAt;throw er;}
const why={mismatch:'The bot read '+h(d.bot.name||'no name')+(d.bot.level!=null?', Lv. '+d.bot.level:'')+', which does not match what you entered.',unread:'The bot could not read the nameplate clearly.',reused:'This screenshot was already used.',clash:'This name is already verified on another account.',limit:'The bot has checked its limit for today.',off:'The bot is not switched on yet.'};
$('#res').innerHTML=d.status==='verified'?'<p class="ok" style="font-size:20px;margin:0">✓ '+h(claim.name)+' is verified.</p>':'<p style="font-size:20px;margin:0;color:#f0a35a">Sent to a reviewer.</p><p class="muted" style="margin:0">'+(why[d.bot.result]||'')+' A person will check it soon.</p>';steps(4);}
catch(x){$('#err').textContent=x.message;showReset(x.resetAt);steps(2);}load();});
$('#profile').addEventListener('submit',async(e)=>{e.preventDefault();const f=e.target;$('#perr').textContent='';$('#pok').textContent='';
try{await api('/api/account',{method:'POST',body:{displayName:f.displayName.value,region:f.region.value,about:f.about.value}});$('#pok').textContent='Saved.';}catch(x){$('#perr').textContent=x.message;}});
const dc=$('#dc');if(dc)dc.addEventListener('click',async()=>{if(!confirm('Disconnect Discord from this account?'))return;try{await api('/api/account/discord/disconnect',{method:'POST'});location.reload();}catch(x){$('#derr').textContent=x.message;}});
$('#out').addEventListener('click',async()=>{await api('/api/auth/logout',{method:'POST'});location.href=RB.base+'/';});
load();`;
  return layout(env, ctx, { title: 'Your account', nonce, body, script, active: 'account' });
}

export function emailConfirmPage(env, ctx, token) {
  const nonce = randomId(12);
  const body = `<h1>Finish signing in</h1><p class="lead">Tap the button to sign in to the room board.</p>
<p class="err" id="err" role="alert"></p><p><button class="btn" id="go" type="button">Sign in</button></p>`;
  const script = `const T=${JSON.stringify(String(token).slice(0, 100))};
$('#go').addEventListener('click',async()=>{$('#go').disabled=true;try{await api('/api/auth/email/verify',{method:'POST',body:{token:T}});location.replace(RB.base+'/account');}catch(x){$('#err').textContent=x.message;}});`;
  return layout(env, ctx, { title: 'Sign in', nonce, body, script, active: 'account' });
}

export function adminPage(env, ctx) {
  const nonce = randomId(12);
  const body = `<div style="display:flex;flex-direction:column;gap:10px"><div class="eyebrow">ADMIN</div><h1>Character review</h1>
<p class="lead">Approve when the screenshot clearly shows the same name and level. Otherwise give a short reason.</p></div>
<div id="q" style="display:flex;flex-direction:column;gap:16px"></div>
<h2>Verified by the bot</h2><p class="muted" style="margin:0">Take one back if it looks wrong.</p><div id="recent" style="display:flex;flex-direction:column;gap:10px"></div>`;
  const script = `
const BOT={match:'matched',mismatch:'did not match',unread:'could not read',reused:'screenshot used before',clash:'name verified elsewhere',limit:'daily limit reached',off:'off'};
async function load(){const d=await api('/api/admin/queue');
$('#recent').innerHTML=d.recentBot.length?d.recentBot.map((c)=>'<div class="panel row" data-id="'+c.id+'"><a href="'+RB.base+'/admin/shot/'+c.id+'" target="_blank" rel="noopener">'+h(c.name)+'</a><span class="muted">'+h(c.cls)+' · Lv. '+c.level+' · '+h(c.owner)+'</span><input type="hidden" class="reason" value="Taken back by a reviewer"><button class="btn danger" data-a="reject" type="button">Take back</button></div>').join(''):'<p class="muted">None yet.</p>';$('#q').innerHTML=d.queue.length?d.queue.map((c)=>'<div class="panel row" style="align-items:flex-start;gap:20px" data-id="'+c.id+'">'
+'<a href="'+RB.base+'/admin/shot/'+c.id+'" target="_blank" rel="noopener"><img src="'+RB.base+'/admin/shot/'+c.id+'" alt="Screenshot for '+h(c.name)+'" style="max-width:420px;width:100%;border-radius:8px"></a>'
+'<div style="flex:1 1 260px;display:flex;flex-direction:column;gap:10px"><h3>'+h(c.name)+'</h3><div class="muted">'+h(c.cls)+' · level '+c.level+' · from '+h(c.owner)+'</div>'
+'<div class="small">Bot: '+h(BOT[c.bot_result]||'not run')+(c.bot_name||c.bot_level!=null?' (read '+h(c.bot_name||'?')+', Lv. '+(c.bot_level??'?')+')':'')+'</div>'
+(c.clash?'<p class="err">This name is already verified on another account. Approving moves the badge here.</p>':'')
+'<label>Reason if not approved<input type="text" maxlength="80" class="reason"></label>'
+'<div class="row"><button class="btn green" data-a="approve" type="button">Approve</button><button class="btn danger" data-a="reject" type="button">Don\\'t approve</button></div></div></div>').join(''):'<p class="muted">Nothing waiting.</p>';}
document.addEventListener('click',async(e)=>{const b=e.target.closest('[data-a]');if(!b)return;const box=b.closest('[data-id]');b.disabled=true;
try{await api('/api/admin/characters/'+box.dataset.id+'/'+b.dataset.a,{method:'POST',body:{reason:box.querySelector('.reason').value}});load();}catch(x){alert(x.message);b.disabled=false;}});
load();`;
  return layout(env, ctx, { title: 'Character review', nonce, body, script, active: 'account' });
}

// Shown at /admin until the signed-in admin account enters the admin code. The code is checked on the server only.
export function adminCodePage(env, ctx) {
  const nonce = randomId(12);
  if (!ctx.user) {
    return layout(env, ctx, { title: 'Admin', nonce, active: 'account', body: `<h1>Admin</h1><p class="lead">Sign in first.</p><p><a class="btn" href="${ctx.base}/account">Sign in</a></p>` });
  }
  const body = `<h1>Admin</h1>
<form id="unlock" class="panel" style="max-width:420px;display:flex;flex-direction:column;gap:14px">
<label>Admin code<input type="password" name="code" required maxlength="64" autocomplete="off" inputmode="numeric"></label>
<p class="muted">You only need it once on this device.</p>
<p class="err" id="err" role="alert"></p>
<button class="btn" type="submit">Open admin panel</button></form>`;
  const script = `$('#unlock').addEventListener('submit',async(e)=>{e.preventDefault();const f=e.target;$('#err').textContent='';const b=f.querySelector('[type=submit]');b.disabled=true;
try{await api('/api/admin/unlock',{method:'POST',body:{code:f.code.value}});location.reload();}catch(x){$('#err').textContent=x.message;f.code.value='';b.disabled=false;}});`;
  return layout(env, ctx, { title: 'Admin', nonce, body, script, active: 'account' });
}

// Verified characters page: every reviewed character, slot count, level edits, removals.
export function charactersPage(env, ctx) {
  const nonce = randomId(12);
  if (!ctx.user) {
    return layout(env, ctx, { title: 'Characters', nonce, active: 'account', body: `<h1>Characters</h1><p class="lead">Sign in first.</p><p><a class="btn" href="${ctx.base}/account">Sign in</a></p>` });
  }
  const sNow = season(env);
  const body = `
<div style="display:flex;flex-direction:column;gap:10px"><div class="eyebrow">ACCOUNT</div><h1>Characters</h1>
<p class="lead">Season ${sNow} — the ✓ Verified badge only counts for the current season. When a new season starts, verify your characters again. Levels change every week; update them here any time.</p></div>
<div class="row" style="justify-content:space-between;align-items:center"><h2>Your characters</h2><span class="muted" id="count"></span></div>
<div id="chars" class="grid"></div>
<p class="muted">Need a new one? <a href="${ctx.base}/account">Verify a character on your account page</a>.</p>`;
  const script = `
const S=${sNow};
const LABEL={verified:'✓ Verified',waiting:'Waiting for review',rejected:'Not approved'};
function state(c){if(c.status==='verified')return c.season===S?{t:'✓ Verified · Season '+c.season,c:'#6fcf8a'}:{t:'Season '+c.season+' — verify again for Season '+S,c:'#f0a35a'};return{t:LABEL[c.status]||c.status,c:c.status==='waiting'?'#f0a35a':'#9fa898'};}
async function load(){const d=await api('/api/characters');const live=d.characters.filter((c)=>c.status==='verified'&&c.season===d.season||c.status==='waiting');
$('#count').textContent=live.filter((c)=>c.status==='verified').length+' of '+d.max+' verified';
$('#chars').innerHTML=d.characters.length?d.characters.map((c)=>{const s=state(c);const lv=c.status==='verified'?'<span class="row" style="gap:6px;align-items:center"><span class="muted small">Lv.</span><input type="number" min="1" max="999" value="'+c.level+'" data-lv="'+c.id+'" style="width:76px;padding:6px 8px;border-radius:8px;border:1px solid rgba(232,195,90,.3);background:#0a1610;color:#f3ead2"><button class="linkbtn" data-save="'+c.id+'" type="button">Save</button></span>':'level '+c.level;
return '<div class="card" style="--c:'+s.c+'"><h3>'+h(c.name)+'</h3><div class="muted">'+h(c.cls)+' · '+lv+'</div><div>'+s.t+(c.reason?' <span class="muted small">('+h(c.reason)+')</span>':'')+'</div><button class="linkbtn" data-rm="'+c.id+'" type="button">Remove</button></div>';}).join(''):'<p class="muted">No characters yet.</p>';}
$('#chars').addEventListener('click',async(e)=>{const sv=e.target.closest('[data-save]');const rm=e.target.closest('[data-rm]');
if(sv){const inp=document.querySelector('[data-lv="'+sv.dataset.save+'"]');try{await api('/api/characters/'+sv.dataset.save+'/level',{method:'POST',body:{level:+inp.value}});load();}catch(x){alert(x.message);}}
else if(rm&&confirm('Remove this character?')){try{await api('/api/characters/'+rm.dataset.rm+'/remove',{method:'POST'});load();}catch(x){alert(x.message);}}});
load();`;
  return layout(env, ctx, { title: 'Characters', nonce, body, script, active: 'account' });
}

// Public profile: what other players see. Never shows email, sign-in method, screenshots or room codes.
export async function profilePage(env, ctx, id) {
  const u = await env.DB.prepare('SELECT id, display_name, region, about, discord_name, created_at FROM users WHERE id = ?').bind(id).first();
  if (!u) return notFoundPage(env, ctx);
  const [chars, hosted, joined] = await Promise.all([
    env.DB.prepare("SELECT name, cls, level FROM characters WHERE user_id = ? AND status = 'verified' AND season = ? ORDER BY level DESC, lower(name)").bind(id, season(env)).all(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM rooms WHERE host_user_id = ?').bind(id).first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM seats WHERE user_id = ? AND status = 'confirmed'").bind(id).first()
  ]);
  const list = chars.results || [];
  const own = ctx.user?.id === u.id;
  const since = new Date(u.created_at).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const stat = (n, label) => `<div class="panel" style="flex:1 1 160px;display:flex;flex-direction:column;gap:4px"><span style="font-size:34px;color:#f3ead2">${n}</span><span class="muted">${label}</span></div>`;
  const nonce = randomId(12);
  const body = `
<div style="display:flex;flex-direction:column;gap:10px"><div class="eyebrow">PROFILE</div>
<h1>${esc(u.display_name || 'Player')}${list.length ? '<span class="verified" style="font-size:20px">✓ Verified</span>' : ''}</h1>
<p class="lead">${u.region ? esc(u.region) + ' · ' : ''}Member since ${esc(since)}</p>
${u.discord_name ? `<p style="margin:0;color:#c9c3b0">Discord: <span style="color:#f3ead2">@${esc(u.discord_name)}</span></p>` : ''}</div>
${u.about ? `<section class="panel" style="display:flex;flex-direction:column;gap:8px"><h2 style="font-size:20px">About</h2><p style="margin:0;line-height:1.5;color:#f3ead2">${esc(u.about)}</p></section>` : ''}
${own ? `<div class="panel row" style="justify-content:space-between"><span>This is how other players see you.</span><a href="${ctx.base}/account">Edit on your account page</a></div>` : ''}
<div class="row" style="gap:16px;align-items:stretch">${stat(list.length, 'Verified characters')}${stat(hosted?.n || 0, 'Rooms hosted')}${stat(joined?.n || 0, 'Games joined')}</div>
<section style="display:flex;flex-direction:column;gap:16px"><h2>Characters</h2>
${list.length ? `<div class="grid">${list.map((c) => `<div class="card" style="--c:#6fcf8a"><h3>${esc(c.name)}<span class="verified">✓ Verified</span></h3><div class="muted">${esc(c.cls)} · level ${Number(c.level)}</div></div>`).join('')}</div>` : '<p class="muted">No verified characters yet.</p>'}
</section>
<p><a href="${ctx.base}/">Back to the room board</a></p>`;
  return layout(env, ctx, { title: `${u.display_name || 'Player'} · Profile`, nonce, body, active: 'account' });
}
