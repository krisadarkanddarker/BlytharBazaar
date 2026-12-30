// Server-rendered pages. Data loads from the JSON API in the browser.
import { esc, randomId, MODES, TYPES, MAPS, RARITIES, PARTY_MIN, PARTY_MAX, ARENA_SETTINGS, REGIONS, LANGS, season } from './util.js';
// Set back to true to show Crafting in the rooms menu again (hidden Dec 30, 2026; matches app/lib/features.ts).
const CRAFTING_LINK = false;

const CSS = `
@font-face{font-family:'Solmoe KimDaeGeon';src:url(__SITE__/fonts/solmoe-kimdaegeon-light.woff2) format('woff2');font-weight:100 599;font-display:swap}
@font-face{font-family:'Solmoe KimDaeGeon';src:url(__SITE__/fonts/solmoe-kimdaegeon-medium.woff2) format('woff2');font-weight:600 900;font-display:swap}
*{box-sizing:border-box}
body{margin:0;font-family:'Solmoe KimDaeGeon',Georgia,serif;color:#d8d2bf;background:#0a140f radial-gradient(ellipse at 70% 0%,#173524 0%,#0a140f 60%) no-repeat;min-height:100vh}
body::before{content:"";position:fixed;inset:0;z-index:-1;background:linear-gradient(rgba(6,14,9,.45),rgba(6,14,9,.75)),url(/background.jpg) center/cover no-repeat,#0a1610}
a{color:#e8c35a}a:hover{color:#f6dc8f}
button,select,input,textarea{font-family:inherit;font-size:16px}
.wrap{max-width:1200px;margin:0 auto;padding:32px 24px 64px;display:flex;flex-direction:column;gap:28px}
.top{display:flex;flex-direction:column;align-items:stretch;gap:2px;padding:8px 16px 10px;border:1px solid rgba(232,197,90,.22);border-radius:14px;background:rgba(7,17,12,.9)}
.top>.row{min-height:60px}
.brand{font-size:30px;color:#e6c65a;text-decoration:none;font-weight:700;display:inline-flex;align-items:center;gap:12px;letter-spacing:.02em}
.brand img{width:48px;height:48px;object-fit:contain}
.nav{display:flex;align-items:center;gap:2px;min-height:44px;font-size:16px;flex-wrap:wrap;row-gap:2px}
.nav::-webkit-scrollbar{display:none}
.nav a{color:rgba(255,255,255,.72);text-decoration:none;white-space:nowrap;padding:8px 10px;border-radius:8px;transition:color .15s,background .15s}.nav a:hover{color:#e6c65a;background:rgba(255,255,255,.05)}.nav .betastamp{display:inline-block;margin-left:6px;vertical-align:middle;padding:1px 4px;border:1px solid #ef4444;border-radius:2px;color:#ef4444;font:800 9px/1 Inter,system-ui,sans-serif;letter-spacing:.15em;text-transform:uppercase;transform:rotate(-12deg);background:rgba(0,0,0,.35)}.nav a[aria-current]{color:#e6c65a;background:rgba(255,255,255,.05)}
.eyebrow{font-size:13px;letter-spacing:.2em;color:#6fcf8a}
h1{margin:0;font-size:52px;line-height:1.05;color:#f3ead2;font-weight:600}
h2{margin:0;font-size:28px;color:#f3ead2;font-weight:600}
h3{margin:0;font-size:20px;line-height:1.25;color:#f3ead2;font-weight:600}
.lead{margin:0;font-size:18px;line-height:1.5;color:#c9c3b0;max-width:600px}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:0 16px;border-radius:10px;border:none;background:#e8c35a;color:#14110a;font-weight:600;text-decoration:none;cursor:pointer;font-size:15px}
.btn:hover{background:#f6dc8f;color:#14110a}
.btn.ghost{background:transparent;border:1px solid #e8c35a;color:#e8c35a;font-weight:400}
.btn.quiet{background:transparent;border:1px solid rgba(216,210,191,.35);color:#d8d2bf;font-weight:400}
.btn.green{background:#6fcf8a;color:#0a1610}
.btn.danger{background:transparent;border:1px solid #ef8f74;color:#ef8f74;font-weight:400}
.btn[disabled]{background:transparent;border:1px solid rgba(216,210,191,.25);color:#9fa898;cursor:not-allowed}
.panel{padding:20px 22px;border:1px solid rgba(232,195,90,.28);border-radius:14px;background:#0f2219;transition:border-color .2s ease,box-shadow .2s ease}
.panel:hover{border-color:rgba(232,195,90,.5);box-shadow:0 8px 22px rgba(0,0,0,.25)}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:12px}
.chip{display:inline-flex;align-items:center;gap:8px;min-height:40px;padding:0 16px;border-radius:999px;border:1px solid rgba(216,210,191,.3);background:transparent;color:#d8d2bf;cursor:pointer;font-size:15px}
.chip[aria-pressed=true]{background:var(--c,#e8c35a);border-color:var(--c,#e8c35a);color:#14110a}
select,input[type=text],input[type=number],input[type=email],input[type=url],textarea{min-height:40px;background:#0a1610;color:#f3ead2;border:1px solid rgba(232,195,90,.4);border-radius:8px;padding:0 12px;font-size:15px}
input[type=file]{width:100%;color-scheme:dark;font-size:13px}
textarea{padding:10px;min-height:80px;resize:vertical}
label{display:flex;flex-direction:column;gap:6px;font-size:15px;color:#f3ead2}
label.inline{flex-direction:row;align-items:center;gap:8px}
.muted{color:#9fa898}.small{font-size:13px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(272px,1fr));gap:16px}
.card{display:flex;flex-direction:column;gap:14px;padding:18px;border-radius:14px;background:#0f2219;border:1px solid rgba(232,195,90,.28);border-top:4px solid var(--c);transition:transform .2s ease,box-shadow .2s ease,border-color .2s ease}
.card:hover{transform:translateY(-2px);box-shadow:0 10px 28px rgba(0,0,0,.4)}
.card.full{opacity:.72}
.card.flash{outline:2px solid var(--c);outline-offset:3px}
@keyframes rbWatch{0%,100%{box-shadow:0 0 0 0 rgba(250,204,21,0);background:rgba(250,204,21,.08)}50%{box-shadow:0 0 12px 2px rgba(250,204,21,.5);background:rgba(250,204,21,.18)}}.nav a.watchhit{color:#e6c65a;animation:rbWatch 1.2s ease-in-out infinite}
@keyframes rbRise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}
.card.rise{animation:rbRise .35s ease both}
main{animation:rbRise .3s ease both}
.btn,.chip{transition:background .15s ease,border-color .15s ease,color .15s ease,transform .1s ease}
.btn:active,.chip:active{transform:translateY(1px)}
@media (prefers-reduced-motion:reduce){.card,.panel,.btn,.chip,main{animation:none!important;transition:none!important}.card:hover,.panel:hover{transform:none}}
.avatar{width:38px;height:38px;flex:none;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:17px;color:#14110a;background:var(--c)}
.pill{padding:4px 10px;border-radius:999px;font-size:13px;white-space:nowrap}
.pill.open{color:#6fcf8a;background:rgba(111,207,138,.14)}.pill.full{color:#b4bcae;background:rgba(159,168,152,.16)}.pill.wait{color:#f0a35a;background:rgba(240,163,90,.14)}
.tag{padding:3px 10px;border-radius:999px;border:1px solid var(--c);color:var(--c);font-size:13px}
.tag.plain{--c:rgba(216,210,191,.5);color:#c9c3b0}
.pips{display:flex;gap:5px}.pip{flex:1;max-width:30px;height:8px;border-radius:3px;background:rgba(216,210,191,.18)}.pip.on{background:#e8c35a}
.bar{height:4px;border-radius:4px;background:rgba(216,210,191,.15)}.bar>div{height:4px;border-radius:4px;background:#6fcf8a}.bar.soon>div{background:#f0a35a}
.codebox{display:flex;align-items:center;gap:10px;padding:8px 8px 8px 14px;border-radius:10px;background:#0a1610;border:1px dashed rgba(232,195,90,.45)}
.codebox.mine{border-style:solid;border-color:#e8c35a}
.code{font-family:ui-monospace,Menlo,monospace;font-size:20px;letter-spacing:.12em;color:#f3ead2}
.code.hidden{color:#6b7368}
.seatbox{display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:10px;background:rgba(111,207,138,.1)}
.seatbox.pending{background:rgba(240,163,90,.1)}
.plist{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}.plist li{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.04)}.avatar.sm{width:30px;height:30px;font-size:14px;flex:0 0 auto}
.err{color:#ef8f74;font-size:14px;margin:0}
.ok{color:#6fcf8a}
.verified{margin-left:6px;font-size:13px;color:#6fcf8a}
.navavatar{width:32px;height:32px;border-radius:50%;object-fit:cover;vertical-align:-8px;margin-right:8px}
.acct{position:relative;display:inline-flex}
.acctbtn{display:inline-flex;align-items:center;gap:8px;background:none;border:none;color:rgba(255,255,255,.72);font:inherit;font-weight:500;cursor:pointer;padding:8px 12px;border-radius:8px;font-size:16px;transition:color .15s,background .15s}
.acctbtn:hover{background:rgba(255,255,255,.06);color:#e6c65a}
.acctbtn.acctname{color:#e6c65a;font-weight:600}
.acctmenu{position:absolute;right:0;top:calc(100% + 6px);min-width:210px;background:#0f1d15;border:1px solid rgba(232,195,90,.3);border-radius:10px;padding:6px;display:flex;flex-direction:column;z-index:70;box-shadow:0 12px 32px rgba(0,0,0,.6)}
.acctmenu a,.acctmenu button{display:block;width:100%;text-align:left;padding:9px 12px;border-radius:7px;color:#d8d2bf;text-decoration:none;font-size:15px;background:none;border:none;cursor:pointer;font-family:inherit}
.acctmenu a:hover,.acctmenu button:hover{background:rgba(255,255,255,.07);color:#f3ead2}
.avatar.img{object-fit:cover;background:#0a1610}
.stars{color:#e8c35a;letter-spacing:2px;font-size:18px}
.stars .off{color:rgba(216,210,191,.3)}
.starbtn{background:none;border:none;font-size:26px;color:rgba(216,210,191,.35);cursor:pointer;padding:2px 4px;line-height:1}
.starbtn.on{color:#e8c35a}
.modal-bg{position:fixed;inset:0;background:rgba(4,10,7,.78);display:flex;align-items:center;justify-content:center;z-index:80;padding:16px}
.modal{max-width:520px;width:100%;max-height:88vh;overflow-y:auto}
.comment{display:flex;gap:10px;padding:12px 0;border-bottom:1px solid rgba(232,195,90,.15)}
.comment:last-child{border-bottom:none}
.histrow{display:flex;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid rgba(232,195,90,.12);font-size:14px}
.histrow:last-child{border-bottom:none}
.linkbtn{min-height:36px;background:none;border:none;color:#9fa898;text-decoration:underline;cursor:pointer;font-size:13px}
.steps{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;list-style:none;margin:0;padding:0}.steps li{padding:8px 4px;text-align:center;border-radius:6px;background:rgba(216,210,191,.1);color:#9fa898;font-size:14px;letter-spacing:.08em}.steps li[aria-current]{background:#6fcf8a;color:#0a1610;font-weight:600}.steps li.done{background:rgba(111,207,138,.25);color:#d8d2bf}
[hidden]{display:none!important}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.dim{opacity:.45}
.chatlog{display:flex;flex-direction:column;gap:6px;max-height:280px;min-height:120px;overflow-y:auto;padding:10px;border-radius:10px;background:#0a1610;border:1px solid rgba(232,195,90,.2);font-size:15px;line-height:1.4;overflow-wrap:anywhere}
.msg .who{color:#e8c35a}.msg .who.host{color:#f6dc8f;font-weight:600}
h1,h2,h3{overflow-wrap:anywhere}
.ligae{background:linear-gradient(90deg,#38bdf8,#22d3ee 45%,#34d399);-webkit-background-clip:text;background-clip:text;color:transparent;font-weight:600}
@media (max-width:600px){h1{font-size:40px}.wrap{padding:20px 14px 48px}}
@media (max-width:760px){.nav{flex-wrap:wrap;gap:6px 16px;overflow:visible}.nav a[aria-current]{padding-bottom:2px}}
.navtoggle{display:none;align-items:center;-webkit-tap-highlight-color:transparent;gap:6px;padding:8px 12px;border:1px solid rgba(232,197,90,.3);border-radius:8px;background:transparent;color:rgba(255,255,255,.8);font:inherit;font-size:16px;cursor:pointer}.navtoggle[aria-expanded=true]{color:#e6c65a;background:rgba(255,255,255,.05)}.navtoggle.watchhit{color:#e6c65a;animation:rbWatch 1.2s ease-in-out infinite}
@media (max-width:760px){.navtoggle{display:inline-flex}.top:not(.navopen) .nav{display:none}.top.navopen .nav{display:grid;grid-template-columns:1fr 1fr;gap:2px}}
.panel,aside,section{min-width:0}
select,input,textarea{max-width:100%;min-width:0}
@media (max-width:760px){select,input[type=text],input[type=number],input[type=email],input[type=url],input[type=search],textarea{font-size:16px}}
`;

const DEFAULT_DESC = 'Find a Dark and Darker Custom Play party: host a room or join one by code on the Blythar Bazaar room board.';

// Link-preview tags (Discord, Slack, X...). These pages are rendered here, so
// the tags go straight into the HTML for every visitor.
function metaTags(site, { title, description, image, url }) {
  const img = image ? (/^https?:/.test(image) ? image : site + image) : site + '/logo.png';
  const t = esc(`${title} · Blythar Bazaar`);
  const d = esc(description);
  return `<meta name="description" content="${d}"><meta name="theme-color" content="#e6c65a">
<meta property="og:site_name" content="Blythar Bazaar"><meta property="og:type" content="website">${url ? `<meta property="og:url" content="${esc(url)}">` : ''}
<meta property="og:title" content="${t}"><meta property="og:description" content="${d}"><meta property="og:image" content="${esc(img)}">
<meta name="twitter:card" content="summary"><meta name="twitter:title" content="${t}"><meta name="twitter:description" content="${d}"><meta name="twitter:image" content="${esc(img)}">`;
}

function layout(env, ctx, { title, nonce, body, script = '', active = 'rooms', turnstile = false, description = DEFAULT_DESC, image = null, url = null }) {
  const site = env.SITE_URL || '';
  const b = ctx.base;
  const user = ctx.user;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Blythar Bazaar</title><link rel="icon" href="/logo.png"><link rel="apple-touch-icon" href="/logo.png">${metaTags(site, { title, description, image, url })}<style>${CSS.split('__SITE__').join(site)}</style>
${turnstile ? '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" async defer></script>' : ''}
</head><body><div class="wrap">
<header class="top">
<div class="row" style="justify-content:space-between;width:100%"><a class="brand" href="${esc(site)}/"><img src="/logo.png" alt="">Blythar Bazaar</a>
${user ? `<span class="row" style="gap:4px"><a class="acctbtn" href="${esc(site)}/about" style="text-decoration:none;color:#c9c3b0;font-weight:400">About</a><a class="acctbtn" href="${b}/notifications" data-notiflink title="Notifications" style="text-decoration:none">Notifications <span class="pill wait" data-notifcount hidden style="padding:1px 7px;font-size:12px">0</span></a><a class="acctbtn" href="${b}/friends" style="text-decoration:none">Friends</a><span class="acct"><button class="acctbtn acctname" type="button" data-acct aria-haspopup="true" aria-expanded="false">${user.avatar_updated ? `<img class="navavatar" src="${b}/api/avatar/${esc(user.id)}?v=${user.avatar_updated}" alt="">` : ''}${esc(user.display_name || 'Account')}<span aria-hidden="true" style="font-size:11px;opacity:.7">▾</span></button>
<div class="acctmenu" data-acctmenu hidden>
<a href="${b}/u/${esc(user.id)}">View Profile</a>
<a href="${b}/account">Edit Page</a>
<a href="${b}/characters">Verified Characters</a>
<button type="button" data-signout>Sign out</button>
</div></span><button class="navtoggle" type="button" data-navtoggle aria-expanded="false" aria-controls="bb-nav"><span aria-hidden="true">☰</span> Menu</button></span>` : `<span class="row" style="gap:8px"><a class="acctbtn" href="${esc(site)}/about" style="text-decoration:none">About</a><a class="acctbtn" href="${b}/account" style="text-decoration:none">Sign in</a><button class="navtoggle" type="button" data-navtoggle aria-expanded="false" aria-controls="bb-nav"><span aria-hidden="true">☰</span> Menu</button></span>`}</div>
<nav class="nav" id="bb-nav" aria-label="Main">
<a href="${esc(site)}/" data-homelink>Home</a><a href="${esc(site)}/market">Live Market</a><a href="${esc(site)}/trade-chat">Live Trade Chat</a>
<a href="${esc(site)}/item-check">Item Check</a><a href="${esc(site)}/quests">Quest Log</a><a href="${esc(site)}/kits">Kits</a><a href="${esc(site)}/sim">Sim<span class="betastamp" aria-label="Beta">Beta</span></a><a href="${esc(site)}/map">Map</a><a href="${esc(site)}/compendium">Compendium</a>${CRAFTING_LINK ? `<a href="${esc(site)}/crafting">Crafting<span class="betastamp" aria-label="Beta">Beta</span></a>` : ''}
<a href="${b}/""${active === 'rooms' ? ' aria-current="page"' : ''}>Rooms</a>
</nav></header>
${body}
<footer class="row small" style="justify-content:space-between;border-top:1px solid rgba(232,195,90,.2);padding-top:16px">
<span class="muted">Blythar Bazaar is not affiliated with Ironmace.</span>
<nav class="row" aria-label="Footer" style="gap:18px"><a href="https://discord.gg/w4uUhQK3w8" rel="noopener">Discord</a><a href="${b}/admin">Admin</a></nav>
</footer>
</div>
<script nonce="${nonce}">window.RB=${JSON.stringify({ base: b, siteKey: env.TURNSTILE_SITE_KEY, modes: MODES, types: TYPES, maps: MAPS, arena: ARENA_SETTINGS, season: season(env) })};
${CLIENT_COMMON}
${script}</script></body></html>`;
  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': `default-src 'self'; script-src 'nonce-${nonce}' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' ${site}; connect-src 'self'; base-uri 'none'; form-action 'self' https://accounts.google.com https://discord.com`
    }
  });
}

// Shared browser helpers: API calls, escaping, Turnstile.
const CLIENT_COMMON = `
const $=(s,r=document)=>r.querySelector(s);
const h=(s)=>String(s??'').replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(path,opts={}){const r=await fetch(RB.base+path,{method:opts.method||'GET',headers:opts.body?{'content-type':'application/json'}:{},body:opts.body?JSON.stringify(opts.body):undefined,credentials:'same-origin'});
const d=await r.json().catch(()=>({error:'Unexpected reply.'}));if(!r.ok)throw new Error(d.error||'Request failed.');return d;}
function clock(ms){const s=Math.max(0,Math.floor(ms/1000));const p=(n)=>(n<10?'0':'')+n;return Math.floor(s/3600)+':'+p(Math.floor(s%3600/60))+':'+p(s%60);}
function mmss(ms){const s=Math.max(0,Math.ceil(ms/1000));return Math.floor(s/60)+':'+((s%60)<10?'0':'')+(s%60);}
// Themed failed-to-load panel with a retry button (CSP-safe: bound via addEventListener).
function failBox(msg){return '<div class="panel" style="text-align:center;padding:32px 20px;display:flex;flex-direction:column;align-items:center;gap:8px"><div style="font-size:36px" aria-hidden="true">⚔️</div><p style="margin:0;color:#f3ead2">'+h(msg||'Something failed to load.')+'</p><p class="muted small" style="margin:0">The trail went cold — try again, or come back in a moment.</p><button class="btn" type="button" data-retry>Try again</button></div>';}
function showFail(el,msg,fn){if(!el)return;el.innerHTML=failBox(msg);const b=el.querySelector('[data-retry]');if(b)b.addEventListener('click',()=>{el.innerHTML='<p class="muted">Loading…</p>';fn();});}
function bot(el){return new Promise((res)=>{const go=()=>{if(!window.turnstile)return setTimeout(go,200);el.innerHTML='';const id=turnstile.render(el,{sitekey:RB.siteKey,theme:'dark',callback:()=>{}});res(()=>turnstile.getResponse(id)||'');};go();});}
// Home link flashes while a watched item is at its target (hits saved by the main site's header).
(function(){function upd(){var a=document.querySelector('[data-homelink]');if(!a)return;var on=false;try{var d=JSON.parse(localStorage.getItem('krisa_watch_hits')||'null');on=!!(d&&d.hits&&d.hits.length&&Date.now()-d.at<15*60*1000);}catch(e){}a.classList.toggle('watchhit',on);a.textContent=on?'Home !':'Home';a.title=on?'A watched item is at your target price':'';var t=document.querySelector('[data-navtoggle]');if(t)t.classList.toggle('watchhit',on);}upd();window.addEventListener('storage',upd);setInterval(upd,60000);})();
// Phones: the section links fold behind the Menu button.
(function(){var t=document.querySelector('[data-navtoggle]');var top=document.querySelector('header.top');if(!t||!top)return;t.addEventListener('click',function(){var open=top.classList.toggle('navopen');t.setAttribute('aria-expanded',open?'true':'false');});})();
// Account dropdown in the header.
document.addEventListener('click',function(e){var btn=e.target.closest('[data-acct]');var menu=document.querySelector('[data-acctmenu]');
if(btn){e.stopPropagation();if(menu)menu.hidden=!menu.hidden;return;}
if(menu&&!menu.hidden&&!e.target.closest('[data-acctmenu]'))menu.hidden=true;});
document.addEventListener('click',async function(e){var o=e.target.closest('[data-signout]');if(!o)return;
try{await api('/api/auth/logout',{method:'POST',body:{}});}catch(x){}location.href=RB.base+'/';});
// Unread notification badge in the header — polls quietly, hides when signed out.
(function(){var els=document.querySelectorAll('[data-notifcount]');if(!els.length)return;
function tick(){fetch(RB.base+'/api/me/notifications?unread=1',{credentials:'same-origin'}).then(function(r){return r.ok?r.json():null}).then(function(d){
if(!d){els.forEach(function(el){el.hidden=true;});return;}
els.forEach(function(el){el.hidden=!d.unread;el.textContent=d.unread>99?'99+':d.unread;});}).catch(function(){});}
tick();setInterval(function(){if(!document.hidden)tick();},60000);})();
// Weekly nudge to review character levels. Shows at most once every 7 days per
// browser, only for signed-in players who have a live character.
(function(){try{var KEY='rb_level_nag';if(Date.now()-(+localStorage.getItem(KEY)||0)<7*864e5)return;
fetch(RB.base+'/api/characters',{credentials:'same-origin'}).then(function(r){return r.ok?r.json():null}).then(function(d){if(!d||!d.characters.some(function(c){return c.status==='verified'||c.status==='waiting';}))return;
var b=document.createElement('div');b.className='panel';b.style.cssText='position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:60;max-width:560px;width:calc(100% - 32px);display:flex;gap:12px;align-items:center;border-color:#e8c35a';
b.innerHTML='<span style="flex:1">Character levels change every week. Check your verified characters are current.</span><a class="btn" href="'+RB.base+'/characters" style="padding:8px 14px;min-height:0">Review</a><button class="btn quiet" id="lvlx" type="button" style="min-height:0;padding:8px 10px">Later</button>';
document.body.appendChild(b);var done=function(){try{localStorage.setItem(KEY,String(Date.now()))}catch(e){}b.remove();};
b.querySelector('#lvlx').onclick=done;b.querySelector('a').onclick=done;}).catch(function(){});}catch(e){}})();
const COLORS={Expedition:'#6cc7d4',Skirmish:'#bea8f2'};
function chatBox(el,path){let last=0,stopped=false,timer;
el.innerHTML='<div class="chatlog" data-log aria-live="polite"><p class="muted small" data-empty style="margin:0">No messages yet. Say hi.</p></div><form data-chat-form class="row" style="flex-wrap:nowrap;gap:8px;margin-top:8px"><label class="sr" for="chat-in">Message</label><input id="chat-in" type="text" maxlength="200" autocomplete="off" placeholder="Message the room" style="flex:1;min-width:0"><button class="btn" type="submit">Send</button></form><p class="err" data-cerr></p>';
const log=el.querySelector('[data-log]'),inp=el.querySelector('input'),err=el.querySelector('[data-cerr]');
function add(ms){if(!ms.length)return;const e=log.querySelector('[data-empty]');if(e)e.remove();const near=log.scrollHeight-log.scrollTop-log.clientHeight<40;
ms.forEach((m)=>{if(m.id<=last)return;last=m.id;const d=document.createElement('div');d.className='msg';d.innerHTML='<span class="who'+(m.host?' host':'')+'">'+(m.host?'👑 ':'')+(m.userId?'<a href="'+RB.base+'/u/'+h(m.userId)+'" style="color:inherit">'+h(m.name)+'</a>':h(m.name))+'</span>'+(m.verified?' <span class="verified">✓ Verified</span>':'')+' '+h(m.text);log.appendChild(d);});
if(near||ms.length)log.scrollTop=log.scrollHeight;}
async function poll(){if(stopped)return;try{const d=await api(path+'?after='+last);add(d.messages);err.textContent='';}catch(x){err.textContent=x.message;}if(!stopped)timer=setTimeout(poll,4000);}
el.querySelector('form').addEventListener('submit',async(e)=>{e.preventDefault();const t=inp.value.trim();if(!t)return;err.textContent='';
try{const d=await api(path+'?after='+last,{method:'POST',body:{text:t}});inp.value='';add(d.messages);}catch(x){err.textContent=x.message;}});
poll();return{stop(){stopped=true;clearTimeout(timer);}};}
// Post-game reviews: once a room ends, its account-holding participants can
// rate each other 1-5 stars with optional feedback. The popup walks the
// unrated list, hosts first, and "Later" hides it until the next page load.
function reviewPopup(){try{if(sessionStorage.getItem('rb_rv_later'))return;fetch(RB.base+'/api/me/reviews',{credentials:'same-origin'}).then(function(r){return r.ok?r.json():null}).then(function(d){
if(!d||!d.rooms.length)return;var queue=[];
d.rooms.forEach(function(r){var ps=r.participants.filter(function(p){return !p.rated;});ps.sort(function(a,b){return (b.isHost?1:0)-(a.isHost?1:0);});ps.forEach(function(p){queue.push({roomId:r.roomId,room:r.name,who:p});});});
if(!queue.length)return;var i=0,stars=0;
function show(){if(i>=queue.length){document.getElementById('rv-bg')&&document.getElementById('rv-bg').remove();return;}
var q=queue[i];var bg=document.createElement('div');bg.id='rv-bg';bg.className='modal-bg';
bg.innerHTML='<div class="panel modal" role="dialog" aria-modal="true"><div class="eyebrow">ROOM REVIEW</div><h2 style="font-size:24px;margin:6px 0">Rate '+h(q.who.name)+'</h2>'+
'<p class="muted" style="margin:0 0 10px">'+(q.who.isHost?'They hosted':'They played in')+' '+h(q.room)+'. How was your game?</p>'+
'<div id="rv-stars" style="font-size:30px;letter-spacing:4px;margin:6px 0 12px"></div>'+
'<label>Feedback (optional)<textarea id="rv-fb" maxlength="300" rows="3" placeholder="Good comms, fair play, showed up on time…"></textarea></label>'+
'<p class="err" id="rv-err" role="alert"></p>'+
'<div class="row" style="margin-top:12px"><button class="btn" id="rv-send" disabled>Submit rating</button><button class="btn quiet" id="rv-skip">Skip</button><button class="linkbtn" id="rv-later" style="margin-left:auto">Later</button></div></div>';
document.body.appendChild(bg);
var starEls=[];for(var n=1;n<=5;n++){(function(n){var b=document.createElement('button');b.type='button';b.className='starbtn';b.textContent='★';b.setAttribute('aria-label',n+' star'+(n>1?'s':''));b.onclick=function(){stars=n;starEls.forEach(function(s,j){s.classList.toggle('on',j<n);});document.getElementById('rv-send').disabled=false;};starEls.push(b);document.getElementById('rv-stars').appendChild(b);})(n);}
document.getElementById('rv-skip').onclick=function(){bg.remove();i++;show();};
document.getElementById('rv-later').onclick=function(){try{sessionStorage.setItem('rb_rv_later','1')}catch(e){}bg.remove();};
document.getElementById('rv-send').onclick=async function(){var b=document.getElementById('rv-send');b.disabled=true;document.getElementById('rv-err').textContent='';
try{await api('/api/rooms/'+q.roomId+'/reviews',{method:'POST',body:{targetUserId:q.who.userId,stars:stars,feedback:document.getElementById('rv-fb').value}});bg.remove();i++;show();}
catch(x){document.getElementById('rv-err').textContent=x.message;b.disabled=false;}};}
show();}).catch(function(){});}catch(e){}}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',reviewPopup);else reviewPopup();
// Report modal: typed report with optional evidence files and a link.
function reportModal(roomId,userId,targetName){var bg=document.createElement('div');bg.className='modal-bg';
bg.innerHTML='<div class="panel modal" role="dialog" aria-modal="true"><div class="eyebrow">REPORT</div><h2 style="font-size:24px;margin:6px 0">Report to moderators</h2>'+
'<form id="rp-form" style="display:flex;flex-direction:column;gap:12px"><label>What happened?<select name="type" required><option value="">Pick a type</option><option>Harassment</option><option>Cheating or exploits</option><option>Spam</option><option>Inappropriate content</option><option>Room disruption</option><option>Other</option></select></label>'+
'<label>Who or what is it about? (name, optional)<input type="text" name="targetName" maxlength="40" autocomplete="off" value="'+h(targetName||'')+'"></label>'+
'<label>Details<textarea name="details" maxlength="1000" rows="4" placeholder="What happened, when, and where"></textarea></label>'+
'<label>Link (optional, http/https)<input type="url" name="link" maxlength="300" placeholder="https://…"></label>'+
'<label>Evidence (optional, signed-in players, up to 4 images or videos, 15 MB each)<input type="file" name="evidence" multiple accept="image/png,image/jpeg,image/webp,video/mp4,video/webm"></label>'+
'<p class="err" id="rp-err" role="alert"></p><div class="row"><button class="btn danger" type="submit">Send report</button><button class="btn quiet" type="button" id="rp-x">Cancel</button></div></form></div>';
document.body.appendChild(bg);document.getElementById('rp-x').onclick=function(){bg.remove();};
bg.addEventListener('click',function(e){if(e.target===bg)bg.remove();});
document.getElementById('rp-form').addEventListener('submit',async function(e){e.preventDefault();var f=e.target;var err=document.getElementById('rp-err');err.textContent='';var btn=f.querySelector('[type=submit]');btn.disabled=true;
var fd=new FormData();fd.set('type',f.type.value);fd.set('details',f.details.value);fd.set('link',f.link.value);fd.set('targetName',f.targetName.value);if(roomId)fd.set('roomId',roomId);if(userId)fd.set('targetUserId',userId);
for(var i=0;i<f.evidence.files.length;i++)fd.append('evidence',f.evidence.files[i]);
try{await fetch(RB.base+'/api/reports',{method:'POST',body:fd,credentials:'same-origin'}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||'Report failed.');});});bg.remove();alert('Report sent. Thanks for helping keep the board clean.');}
catch(x){err.textContent=x.message;btn.disabled=false;}});}
// Send a room to a friend: pick from your friend list, it lands in your DM chat.
function sendToFriend(roomId,label){var bg=document.createElement('div');bg.className='modal-bg';
bg.innerHTML='<div class="panel modal" role="dialog" aria-modal="true" style="max-width:400px"><div class="eyebrow">SEND TO FRIEND</div><h2 style="font-size:22px;margin:6px 0">'+h(label)+'</h2><div id="sf-list" class="muted" style="padding:10px 0">Loading friends…</div><p class="err" id="sf-err" role="alert"></p><div class="row" style="margin-top:8px"><button class="btn quiet" id="sf-x" type="button">Cancel</button></div></div>';
document.body.appendChild(bg);document.getElementById('sf-x').onclick=function(){bg.remove();};bg.addEventListener('click',function(e){if(e.target===bg)bg.remove();});
api('/api/friends').then(function(d){var list=(d.friends||[]);var el=document.getElementById('sf-list');
if(!list.length){el.innerHTML='<p class="muted">No friends yet. <a href="'+RB.base+'/friends">Add some on the Friends page</a>.</p>';return;}
el.innerHTML='';list.forEach(function(f){var b=document.createElement('button');b.type='button';b.className='chip';b.style.cssText='width:100%;justify-content:flex-start;margin-bottom:6px';
b.innerHTML=(f.avatar?'<img src="'+h(f.avatar)+'" style="width:22px;height:22px;border-radius:50%;object-fit:cover">':'')+h(f.name);b.onclick=async function(){b.disabled=true;document.getElementById('sf-err').textContent='';
try{await api('/api/friends/'+f.id+'/messages',{method:'POST',body:{roomId:roomId,text:'Room: '+label}});bg.remove();alert('Sent to '+f.name+'.');}
catch(x){document.getElementById('sf-err').textContent=x.message;b.disabled=false;}};el.appendChild(b);});})
.catch(function(x){document.getElementById('sf-list').innerHTML='<p class="err">'+h(x.message)+'</p>';});}
`;


export function boardPage(env, ctx) {
  const nonce = randomId(12);
  const allTypes = Object.values(TYPES).flat();
  const allMaps = [...new Set(Object.values(MAPS).flat())];
  const body = `
<section class="row" style="align-items:stretch;gap:24px">
<div style="flex:999 1 520px;display:flex;flex-direction:column;justify-content:center;gap:12px">
<div class="eyebrow">DARK AND DARKER · CUSTOM PLAY</div><h1>Room Board</h1>
<p class="lead">Join a room with a character name to see its code, then join it in Custom Play. The host ticks you in once they see you in game.</p>
<div class="row"><a class="btn" href="${ctx.base}/post">Host a room</a>${ctx.user ? '<button class="btn ghost" id="myroom">My host page</button>' : ''}<a class="btn ghost" href="#how">How joining works</a></div>
<p class="err" id="myroom-err" role="alert"></p>
</div>
<div class="panel" style="flex:1 1 300px;display:flex;flex-direction:column;gap:12px;border-color:rgba(232,195,90,.45)">
<div class="row"><span class="pill open">● Live</span><span style="color:#f3ead2">Right now</span></div>
<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px">
<div><div id="st-open" style="font-size:32px;color:#f3ead2">–</div><div class="small muted">open rooms</div></div>
<div><div id="st-seats" style="font-size:32px;color:#f3ead2">–</div><div class="small muted">free spots</div></div>
<div><div id="st-soon" style="font-size:32px;color:#f0a35a">–</div><div class="small muted">ending within an hour</div></div>
</div></div></section>
<div id="ended" role="status"></div>
<div id="sharenote" role="status"></div>
<section id="myseat" class="panel" hidden style="display:flex;flex-direction:column;gap:14px;border-color:#e8c35a"></section>
<section id="hosting" class="panel" hidden style="display:flex;flex-direction:column;gap:12px;border-color:#e8c35a"></section>
<section class="panel" aria-label="Filters" style="display:flex;flex-direction:column;gap:14px">
<div class="row" id="chips"></div>
<div class="row" style="font-size:15px">
<label class="inline">Type <select id="f-type"><option value="">Any</option>${allTypes.map((t) => `<option>${esc(t)}</option>`).join('')}</select></label>
<label class="inline">Map <select id="f-map"><option value="">Any</option>${allMaps.map((t) => `<option>${esc(t)}</option>`).join('')}</select></label>
<label class="inline">Region <select id="f-region"><option value="">Any</option>${REGIONS.map((r) => `<option>${esc(r)}</option>`).join('')}</select></label>
<label class="inline">Sort <select id="f-sort"><option value="new">Newest</option><option value="soon">Ending soon</option><option value="players">Most players</option></select></label>
<label class="inline"><input type="checkbox" id="f-open" style="width:18px;height:18px;accent-color:#e8c35a"> Open to join only</label>
<label class="inline"><input type="checkbox" id="f-ver" style="width:18px;height:18px;accent-color:#e8c35a"> Verified only</label>
<label class="inline">Host rating <select id="f-rate"><option value="0">Any</option><option value="3">3★+</option><option value="4">4★+</option><option value="4.5">4.5★+</option></select></label>
<span class="muted" style="margin-left:auto" id="shown" aria-live="polite"></span>
</div></section>
<div id="sections"></div>
<section id="how" class="panel" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px;border-color:rgba(232,195,90,.45)">
<div><div style="font-size:30px;color:#e8c35a">1</div><h3>A verified host posts a room</h3><p>Only verified characters can host. The host makes the room in Custom Play, then posts its code, mode, map and party size here.</p></div>
<div><div style="font-size:30px;color:#e8c35a">2</div><h3>Join with a character name</h3><p>Type the character name you'll use, then you see the code. Join the room in Custom Play right away.</p></div>
<div><div style="font-size:30px;color:#e8c35a">3</div><h3>The host ticks you in</h3><p>The host has 60 seconds to see you in game and tick your name, or you're dropped. Once the host starts the game, no one new can join.</p></div>
</section>`;
  const script = `
const S={mode:'All',rooms:[],seat:null,ended:null,hosting:null,taking:null,at:Date.now(),chatFor:null};
async function load(){try{const [a,b]=await Promise.all([api('/api/rooms'),api('/api/me/seat')]);S.rooms=a.rooms;S.seat=b.seat;S.ended=b.ended;S.hosting=b.hosting||null;S.at=Date.now();S.loadErr='';}catch(e){S.loadErr=e.message;}render();}
function left(r){return r.msLeft-(Date.now()-S.at);}
function filtered(){const ty=$('#f-type').value,mp=$('#f-map').value,reg=$('#f-region').value,open=$('#f-open').checked,ver=$('#f-ver').checked,minR=parseFloat($('#f-rate').value);
return S.rooms.filter((r)=>(!ty||r.type===ty)&&(!mp||r.map===mp)&&(!reg||r.region===reg)&&(!open||(r.filled<r.party&&!r.started))&&(!ver||r.verifiedOnly)&&(minR===0||(r.hostRating!=null&&r.hostRating>=minR)));}
function sorted(list){const k=$('#f-sort').value;return list.slice().sort(k==='soon'?(a,b)=>a.msLeft-b.msLeft:k==='players'?(a,b)=>b.filled-a.filled:(a,b)=>b.createdAt-a.createdAt);}
function card(r,i){const c=COLORS[r.mode];const mine=S.seat&&S.seat.roomId===r.id;const full=r.filled>=r.party&&!mine;const other=S.seat&&!mine;const closed=r.started&&!mine;
const riseCls=!S.riseDone?' rise':'';const riseStyle=!S.riseDone?';animation-delay:'+Math.min((i||0)*35,420)+'ms':'';
const pips=Array.from({length:r.party},(_,i)=>'<span class="pip'+(i<r.filled?' on':'')+'"></span>').join('');
const ms=left(r);const soon=ms<3600000;const free=r.party-r.filled;
let codeArea;
if(mine){codeArea='<div class="seatbox" style="background:rgba(232,195,90,.12)"><span style="color:#f3ead2">You joined this room. Your code and chat are at the top of the page.</span></div>';}
else if(S.taking===r.id){codeArea='<form class="panel" data-take="'+h(r.id)+'" style="padding:12px;display:flex;flex-direction:column;gap:8px"><label>Character name<input type="text" name="name" maxlength="20" required autocomplete="nickname" placeholder="The name the host will see in game"></label>'+
(r.verifiedOnly?'<p class="small" style="margin:0;color:#f0a35a">Verified characters only. Sign in and use one of your verified character names.</p>':'<p class="small muted" style="margin:0">This name is only for this room.</p>')+
'<div data-bot></div><p class="err" data-err></p><div class="row"><button class="btn" type="submit" style="flex:1">Join room</button><button class="btn quiet" type="button" data-cancel>Cancel</button></div></form>';}
else{codeArea='<div class="codebox"><div style="flex:1"><div class="small muted" style="letter-spacing:.15em">ROOM CODE</div><div class="code hidden" aria-label="Hidden until you join">• • • • • •</div></div><button class="btn" data-open="'+h(r.id)+'"'+(full||other||closed?' disabled':'')+'>'+(closed?'Started':full?'Room full':other?'You are in a room':'Join room')+'</button></div>';}
const ex=r.extras||{};const bits=[];
if(ex.rarity)bits.push('<span><span class="muted">Max rarity</span> '+h(ex.rarity)+'</span>');
if(ex.gsMin!==undefined)bits.push('<span><span class="muted">Gear score</span> '+ex.gsMin+'–'+ex.gsMax+'</span>');
if(ex.arena){const a=ex.arena;bits.push('<span><span class="muted">First to</span> '+a.winsToWin+' wins · '+a.rounds+' rounds</span>');bits.push('<span><span class="muted">Round result</span> '+a.roundResult+'s · <span class="muted">Intermission</span> '+a.firstIntermission+'s, then '+a.intermission+'s</span>');}
const title=r.name||r.type+' · '+r.map;const status=closed?['Started','full']:full?['Full','full']:['Open','open'];
return '<article id="room-'+h(r.id)+'" class="card'+(full||closed?' full':'')+(S.flash===r.id?' flash':'')+riseCls+'" style="--c:'+c+riseStyle+'"><div class="row" style="gap:10px;flex-wrap:nowrap"><span class="avatar" aria-hidden="true">'+h(r.host.charAt(0))+'</span><div style="flex:1;min-width:0;display:flex;flex-direction:column"><span style="color:#f3ead2"><span aria-label="Host">👑</span> '+(r.hostProfile?'<a href="'+RB.base+'/u/'+h(r.hostProfile)+'" style="color:#f3ead2">'+h(r.host)+'</a>':h(r.host))+(r.hostVerified?'<span class="verified">✓ Verified</span>':'')+'</span><span class="small muted">'+h(r.region)+(r.lang?' · '+h(r.lang):'')+'</span></div><span class="pill '+status[1]+'">'+status[0]+'</span></div>'+
'<div style="display:flex;flex-direction:column;gap:6px"><h3>'+h(title)+'</h3><div class="row" style="gap:6px"><span class="tag">'+h(r.mode)+'</span><span class="tag plain">'+h(r.type)+'</span><span class="tag plain">'+h(r.map)+'</span>'+(r.verifiedOnly?'<span class="tag" style="--c:#6fcf8a">✓ Verified only</span>':'')+'</div></div>'+
'<div style="display:flex;flex-direction:column;gap:6px"><div class="pips">'+pips+'</div><div class="small" style="color:#f3ead2">Party of '+r.party+' · '+(free<=0?'Full':free+(free===1?' spot':' spots')+' open')+' · '+r.filled+' in</div></div>'+
(bits.length?'<div class="small" style="display:flex;flex-direction:column;gap:4px;color:#f3ead2">'+bits.join('')+'</div>':'')+
'<div style="display:flex;flex-direction:column;gap:6px"><div class="row small" style="justify-content:space-between"><span class="muted">Hides in</span><span class="code" style="font-size:15px;color:'+(soon?'#f0a35a':'#f3ead2')+'" data-clock="'+h(r.id)+'">'+clock(ms)+'</span></div><div class="bar'+(soon?' soon':'')+'"><div style="width:'+Math.round(Math.min(1,ms/10800000)*100)+'%"></div></div></div>'+
(r.note?'<p style="margin:0;font-size:14px;line-height:1.45;color:#c9c3b0">'+h(r.note)+'</p>':'')+
'<div style="margin-top:auto;display:flex;flex-direction:column;gap:10px">'+codeArea+'</div>'+
'<div class="row small muted" style="justify-content:space-between"><span>Posted '+ago(r.createdAt)+'</span><span class="row" style="gap:14px"><button class="linkbtn" data-share="'+h(r.id)+'">Share</button><button class="linkbtn" data-send="'+h(r.id)+'|'+h(title)+'">Send</button><button class="linkbtn" data-report="'+h(r.id)+'">Report</button></span></div></article>';}
function ago(t){const m=Math.round((Date.now()-t)/60000);return m<1?'just now':m<60?m+' min ago':Math.round(m/60)+' hr ago';}
function roomEnd(){const el=$('[data-roomend]');const s=S.seat;if(!el||!s||s.roomMsLeft==null)return;const ms=s.roomMsLeft-(Date.now()-S.at);
if(ms>600000){el.hidden=true;return;}el.hidden=false;el.innerHTML='<span style="color:#f3ead2">This room comes off the board in <span class="code">'+mmss(Math.max(0,ms))+'</span>. The host can keep it open from their host page.</span>';}
function shareJump(){const m=/^#room-([A-Za-z0-9_-]+)$/.exec(location.hash);if(!m||S.jumped)return;S.jumped=true;const el=document.getElementById('room-'+m[1]);
if(el){S.flash=m[1];el.classList.add('flash');el.scrollIntoView({behavior:'smooth',block:'center'});}
else{$('#sharenote').innerHTML='<div class="panel" style="border-color:#f0a35a">The room in that link has ended or is no longer on the board.</div>';}}
function seatPanel(){const el=$('#myseat');const s=S.seat;
if(!s){el.hidden=true;el.innerHTML='';if(S.chat){S.chat.stop();S.chat=null;}S.chatFor=null;
$('#ended').innerHTML=S.ended?'<div class="panel" style="border-color:#f0a35a">'+(S.ended.reason==='kicked'?'The host removed you from '+h(S.ended.roomName)+'.':S.ended.reason==='timeout'?'The host didn\\'t tick you in within 60 seconds, so you were dropped from '+h(S.ended.roomName)+'. You can join again if there is room.':h(S.ended.roomName)+' was closed by its host.')+'</div>':'';return;}
$('#ended').innerHTML='';el.hidden=false;
if(S.chatFor!==s.id){S.chatFor=s.id;
el.innerHTML='<div class="row" style="justify-content:space-between"><div style="display:flex;flex-direction:column;gap:4px"><div class="eyebrow">YOUR ROOM</div><h2 style="font-size:22px">'+h(s.roomName||s.roomType+' · '+s.roomMap)+'</h2><span class="small muted">Host: 👑 '+(s.hostUserId?'<a href="'+RB.base+'/u/'+h(s.hostUserId)+'" style="color:#f3ead2">'+h(s.host)+'</a>':h(s.host))+' · You: '+h(s.name)+'</span></div><button class="btn quiet" data-leave="'+h(s.id)+'">Leave room</button></div>'+
'<div class="codebox mine"><div style="flex:1"><div class="small muted" style="letter-spacing:.15em">ROOM CODE</div><div class="code">'+h(s.code)+'</div></div><button class="btn" data-copy="'+h(s.code)+'">Copy</button></div>'+
'<div class="seatbox" data-seatstate role="status"></div><div class="seatbox pending" data-roomend hidden></div><div data-players></div><div data-chat></div>';
S.chat=chatBox(el.querySelector('[data-chat]'),'/api/rooms/'+s.roomId+'/chat');}
const box=el.querySelector('[data-seatstate]');const sl=s.status==='pending'?s.msLeft-(Date.now()-S.at):0;
const pl=s.players||[];el.querySelector('[data-players]').innerHTML='<h3 style="font-size:17px;margin:0 0 8px">Players · '+pl.length+'</h3><ul class="plist">'+pl.map((p)=>'<li><span class="avatar sm" style="--c:'+(p.host?'#e8c35a':p.verified?'#e8c35a':'#9fa898')+'" aria-hidden="true">'+(p.host?'👑':h(p.name.charAt(0)))+'</span><span style="flex:1;min-width:0;overflow-wrap:anywhere;color:#f3ead2">'+(p.userId?'<a href="'+RB.base+'/u/'+h(p.userId)+'" style="color:#f3ead2">'+h(p.name)+'</a>':h(p.name))+(p.you?' <span class="small muted">(you)</span>':'')+(p.verified?'<span class="verified">✓ Verified</span>':'')+'</span><span class="small" style="color:'+(p.host?'#e8c35a':p.status==='pending'?'#f0a35a':'#6fcf8a')+'">'+(p.host?'Host':p.status==='pending'?'Waiting':'In')+'</span></li>').join('')+'</ul>';
roomEnd();box.className='seatbox'+(s.status==='pending'?' pending':'');
box.innerHTML=s.status==='pending'?'<span style="color:#f3ead2">Join the room in Custom Play now. Waiting for the host to tick you in · <span data-seatclock>'+mmss(sl)+'</span></span><span class="small" style="color:#c9c3b0">If the host doesn\\'t tick you in before the timer ends, you are dropped from the room.</span>':'<span style="color:#f3ead2">The host ticked you in. You\\'re in.</span>';}
function hostPanel(){const el=$('#hosting');const hr=S.hosting;
if(!hr){el.hidden=true;el.innerHTML='';return;}
el.hidden=false;const ms=left(hr);
el.innerHTML='<div class="row" style="justify-content:space-between;gap:12px"><div style="display:flex;flex-direction:column;gap:4px;min-width:0"><div class="eyebrow">YOUR ROOM</div><h2 style="font-size:22px;margin:0">'+h(hr.name||hr.type+' · '+hr.map)+'</h2><span class="small muted">'+h(hr.mode)+' · '+h(hr.type)+' · '+h(hr.map)+' · '+hr.filled+'/'+hr.party+' in'+(hr.started?' · started':'')+'</span></div><button class="btn" data-hostpanel type="button" style="flex:none">Open host panel</button></div>'+
'<div class="row small" style="justify-content:space-between"><span class="muted">Comes off the board in</span><span class="code" data-clock="'+h(hr.id)+'" style="color:#f0a35a">'+clock(ms)+'</span></div>';}
function render(){const keep=S.taking&&$('form[data-take="'+S.taking+'"]');
hostPanel();seatPanel();const vis=filtered();const all=S.rooms;
$('#st-open').textContent=all.filter((r)=>r.filled<r.party&&!r.started).length;$('#st-seats').textContent=all.filter((r)=>!r.started).reduce((n,r)=>n+Math.max(0,r.party-r.filled),0);$('#st-soon').textContent=all.filter((r)=>left(r)<3600000).length;
$('#chips').innerHTML=['All'].concat(RB.modes).map((k)=>'<button class="chip" data-mode="'+k+'" aria-pressed="'+(S.mode===k)+'" style="--c:'+(COLORS[k]||'#e8c35a')+'">'+k+' <span style="opacity:.75">'+(k==='All'?vis.length:vis.filter((r)=>r.mode===k).length)+'</span></button>').join('');
if(keep)return;
const modes=S.mode==='All'?RB.modes:[S.mode];let shown=0;
$('#sections').innerHTML=(S.loadErr?'<div class="panel" style="text-align:center;padding:48px 24px;display:flex;flex-direction:column;align-items:center;gap:10px"><div style="font-size:44px" aria-hidden="true">⚔️</div><h2 style="font-size:24px;margin:0">The dungeon gate is sealed</h2><p class="muted" style="margin:0">Couldn\\'t load rooms: '+h(S.loadErr)+'</p><p class="muted small" style="margin:0">The trail went cold — try again, or come back in a moment.</p><button class="btn" id="retryload" type="button">Try again</button></div>':'')+modes.map((m)=>{const rs=sorted(vis.filter((r)=>r.mode===m));shown+=rs.length;
return '<section style="display:flex;flex-direction:column;gap:16px;margin-bottom:28px"><div class="row" style="padding-bottom:10px;border-bottom:1px solid rgba(232,195,90,.2)"><h2>'+m+' rooms</h2></div>'+(rs.length?'<div class="grid">'+rs.map((r,i)=>card(r,i)).join('')+'</div>':'<div class="panel muted">No rooms match right now. <a href="'+RB.base+'/post">Host one</a></div>')+'</section>';}).join('');
S.riseDone=true;
$('#shown').textContent='Showing '+shown+' rooms';if(!S.loadErr)shareJump();
const f=$('form[data-take]');if(f){bot(f.querySelector('[data-bot]')).then((get)=>{f._bot=get;});const inp=f.querySelector('input');try{if(!inp.value)inp.value=localStorage.getItem('rb_name')||'';}catch{}inp.focus();}}
document.addEventListener('click',async(e)=>{const t=e.target.closest('button');if(!t)return;
if(t.id==='retryload'){load();return;}
if(t.dataset.mode){S.mode=t.dataset.mode;S.taking=null;saveFilters();render();}
else if(t.dataset.open){S.taking=t.dataset.open;render();}
else if(t.hasAttribute('data-cancel')){S.taking=null;render();}
else if(t.dataset.copy){try{await navigator.clipboard.writeText(t.dataset.copy);t.textContent='Copied ✓';}catch{t.textContent='Copy failed';}}
else if(t.dataset.leave){if(!confirm('Leave this room?'))return;try{await api('/api/seats/'+t.dataset.leave+'/leave',{method:'POST',body:{}});await load();}catch(err){alert(err.message);load();}}
else if(t.id==='myroom'||t.hasAttribute('data-hostpanel')){$('#myroom-err').textContent='';try{const d=await api('/api/me/room',{method:'POST',body:{}});if(d.room)location.href=d.room.manageUrl;else $('#myroom-err').textContent='You have no live room right now.';}catch(err){$('#myroom-err').textContent=err.message;}}
else if(t.dataset.share){const u=location.origin+RB.base+'/#room-'+t.dataset.share;
try{if(navigator.share){await navigator.share({title:'Dark and Darker room',url:u});}else{await navigator.clipboard.writeText(u);t.textContent='Link copied ✓';}}catch(err){if(err&&err.name!=='AbortError')t.textContent='Copy failed';}}
else if(t.dataset.report){reportModal(t.dataset.report);}
else if(t.dataset.send){const parts=t.dataset.send.split('|');sendToFriend(parts[0],parts.slice(1).join('|')||'a room');}
});
document.addEventListener('submit',async(e)=>{const f=e.target.closest('form[data-take]');if(!f)return;e.preventDefault();const err=f.querySelector('[data-err]');err.textContent='';
try{const d=await api('/api/rooms/'+f.dataset.take+'/seat',{method:'POST',body:{name:f.elements.name.value,turnstile:f._bot?f._bot():''}});try{localStorage.setItem('rb_name',f.elements.name.value.trim());}catch{}S.seat=d.seat;S.taking=null;S.at=Date.now();document.activeElement.blur();await load();window.scrollTo({top:0,behavior:'smooth'});}
catch(x){err.textContent=x.message;if(window.turnstile)turnstile.reset();}});
['#f-type','#f-map','#f-region','#f-sort','#f-open','#f-ver','#f-rate'].forEach((s)=>$(s).addEventListener('change',()=>{S.taking=null;saveFilters();render();}));
const FSAVE='rb_filters';
function saveFilters(){try{localStorage.setItem(FSAVE,JSON.stringify({mode:S.mode,type:$('#f-type').value,map:$('#f-map').value,region:$('#f-region').value,sort:$('#f-sort').value,open:$('#f-open').checked,ver:$('#f-ver').checked,rate:$('#f-rate').value}));}catch{}}
(function(){try{const f=JSON.parse(localStorage.getItem(FSAVE)||'null');if(!f)return;
if(f.mode==='All'||RB.modes.includes(f.mode))S.mode=f.mode;
[['#f-type',f.type],['#f-map',f.map],['#f-region',f.region],['#f-sort',f.sort],['#f-rate',f.rate]].forEach(([s,v])=>{const el=$(s);if(el&&v!=null&&[...el.options].some((o)=>o.value===v))el.value=v;});
$('#f-open').checked=!!f.open;$('#f-ver').checked=!!f.ver;}catch{}})();
setInterval(()=>{document.querySelectorAll('[data-clock]').forEach((el)=>{const r=S.rooms.find((x)=>x.id===el.dataset.clock);if(r)el.textContent=clock(left(r));});
roomEnd();const sc=$('[data-seatclock]');if(sc&&S.seat){const ms=S.seat.msLeft-(Date.now()-S.at);sc.textContent=mmss(ms);if(ms<=0)load();}},1000);
setInterval(load,5000);load();`;
  return layout(env, ctx, { title: 'Room Board', nonce, body, script, turnstile: true });
}

export function postPage(env, ctx) {
  const nonce = randomId(12);
  const signIn = !ctx.user;
  const body = `
<a href="${ctx.base}/">← Back to the room board</a>
<div style="display:flex;flex-direction:column;gap:10px"><div class="eyebrow">CUSTOM PLAY · HOST</div><h1>Host a room</h1>
<p class="lead">Make the room in game first, then post its code here. Only verified characters can host. You get a host page to tick players in, start the game and chat.</p></div>
${signIn ? `<div class="panel" style="display:flex;flex-direction:column;gap:12px;border-color:#e8c35a"><h2 style="font-size:22px">Sign in to host</h2><p style="margin:0">Hosting needs an account with a verified character.</p><div class="row"><a class="btn" href="${ctx.base}/account">Sign in</a></div></div>` : `
<div id="noverified" class="panel" hidden style="display:flex;flex-direction:column;gap:12px;border-color:#e8c35a"><h2 style="font-size:22px">Verify a character to host</h2><p style="margin:0">Only verified characters can host rooms. Verify one on your account page, then come back.</p><div class="row"><a class="btn" href="${ctx.base}/account">Go to my account</a></div></div>
<div class="row" style="align-items:flex-start;gap:24px" id="formwrap" hidden>
<form id="post" class="panel" style="flex:999 1 560px;display:flex;flex-direction:column;gap:18px;background:#0f2219;border-color:rgba(232,195,90,.3)">
<label>Room code<input type="text" name="code" required maxlength="20" autocomplete="off" placeholder="Paste the code from Custom Play" style="font-family:ui-monospace,Menlo,monospace;font-size:20px;letter-spacing:.12em;min-height:52px;text-transform:uppercase"></label>
<div id="types" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px"></div>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:14px">
<label>Map<select name="map" id="map" required></select></label>
<label>Party size<input type="number" name="party" min="${PARTY_MIN}" max="${PARTY_MAX}" value="3" required></label>
<label>Region<select name="region">${REGIONS.map((r) => `<option>${esc(r)}</option>`).join('')}</select></label>
<label>Host as<select name="host" id="host"></select></label>
</div>
<label>Room name (optional)<input type="text" name="name" maxlength="50" placeholder="Late night High Roller, chill"></label>
<label class="inline"><input type="checkbox" name="verifiedOnly" style="width:20px;height:20px;accent-color:#e8c35a"> Verified characters only</label>
<fieldset style="border:1px solid rgba(232,195,90,.25);border-radius:10px;margin:0;padding:14px;display:flex;flex-direction:column;gap:14px">
<legend style="color:#f3ead2;padding:0 6px">Extra details (optional)</legend>
<p class="small muted" style="margin:0">Tick a detail to fill it in and show it on your listing.</p>
<div class="opt"><label class="inline"><input type="checkbox" data-show="rarity"> Rarity limit</label><div data-for="rarity" hidden><label>Highest rarity allowed<select name="rarity">${RARITIES.map((r) => `<option>${esc(r)}</option>`).join('')}</select></label></div></div>
<div class="opt"><label class="inline"><input type="checkbox" data-show="gear"> Gear score</label><div data-for="gear" hidden style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px"><label>Minimum<input type="number" name="gsMin" min="0" max="1000" value="0"></label><label>Maximum<input type="number" name="gsMax" min="0" max="1000" value="1000"></label></div></div>
<div class="opt" id="arena-opt" hidden><label class="inline"><input type="checkbox" data-show="arena"> Arena settings</label><div data-for="arena" hidden style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px">${ARENA_SETTINGS.map(([k, label, lo, hi]) => `<label>${esc(label)}<input type="number" name="ar-${k}" min="${lo}" max="${hi}" value="${lo}"></label>`).join('')}</div></div>
<div class="opt"><label class="inline"><input type="checkbox" data-show="lang"> Language</label><div data-for="lang" hidden><label>Language<select name="lang">${LANGS.map((r) => `<option>${esc(r)}</option>`).join('')}</select></label></div></div>
<div class="opt"><label class="inline"><input type="checkbox" data-show="note"> Note</label><div data-for="note" hidden><label>Note (no links)<textarea name="note" maxlength="140"></textarea></label></div></div>
</fieldset>
<div id="bot"></div>
<p class="err" id="err" role="alert"></p>
<button class="btn" type="submit" style="min-height:52px">Post room</button>
</form>
<aside class="panel" style="flex:1 1 300px"><h2 style="font-size:20px">Board rules</h2><ul style="padding-left:20px;line-height:1.5">
<li>One live room per host.</li><li>No links, trades or selling in notes or chat.</li><li>Your code stays hidden until someone joins.</li>
<li>Tick each player within 60 seconds of them joining, or they're dropped.</li><li>Posts hide after 3 hours unless you tap Still open.</li><li>Three reports hide a post.</li></ul></aside>
</div>`}`;
  const script = signIn ? '' : `
let type='';const shown={};
function drawTypes(){$('#types').innerHTML=RB.modes.map((m)=>{const on=RB.types[m].includes(type);const dim=type&&!on;
return '<fieldset class="'+(dim?'dim':'')+'" style="border:1px solid rgba(232,195,90,.25);border-radius:10px;margin:0;padding:12px"><legend style="color:#f3ead2;padding:0 6px">'+m+'</legend><div class="row">'+RB.types[m].map((t)=>'<button type="button" class="chip" data-t="'+h(t)+'" aria-pressed="'+(t===type)+'" style="--c:'+COLORS[m]+'">'+h(t)+'</button>').join('')+'</div></fieldset>';}).join('');
const maps=type?RB.maps[type]:[];const keep=$('#map').value;$('#map').innerHTML=type?'<option value="">Pick a map</option>'+maps.map((x)=>'<option'+(x===keep?' selected':'')+'>'+h(x)+'</option>').join(''):'<option value="">Pick a mode first</option>';$('#map').disabled=!type;
$('#arena-opt').hidden=type!=='Arena';if(type!=='Arena'){shown.arena=false;const c=$('[data-show=arena]');c.checked=false;$('[data-for=arena]').hidden=true;}}
$('#types').addEventListener('click',(e)=>{const b=e.target.closest('[data-t]');if(b){type=b.dataset.t;drawTypes();}});
document.querySelectorAll('[data-show]').forEach((c)=>c.addEventListener('change',()=>{shown[c.dataset.show]=c.checked;$('[data-for='+c.dataset.show+']').hidden=!c.checked;}));
const modeOf=(t)=>RB.modes.find((m)=>RB.types[m].includes(t));
let getBot=()=>'';
api('/api/characters').then((d)=>{const v=d.characters.filter((c)=>c.status==='verified'&&c.season===RB.season);if(!v.length){$('#noverified').hidden=false;return;}
$('#host').innerHTML=v.map((c)=>'<option value="'+h(c.id)+'">'+h(c.name)+'</option>').join('');$('#formwrap').hidden=false;drawTypes();bot($('#bot')).then((g)=>{getBot=g;});})
.catch((e)=>{$('#noverified').hidden=false;$('#noverified').querySelector('p').textContent=e.message;});
$('#post').addEventListener('submit',async(e)=>{e.preventDefault();const f=e.target;$('#err').textContent='';
if(!type){$('#err').textContent='Pick a mode: Normal, High Roller, Squire Royale or Arena.';return;}
const btn=f.querySelector('[type=submit]');btn.disabled=true;const arena={};RB.arena.forEach(([k])=>{arena[k]=+f['ar-'+k].value;});
try{const d=await api('/api/rooms',{method:'POST',body:{code:f.code.value,mode:modeOf(type),type,map:f.map.value,party:+f.party.value,region:f.region.value,hostCharacterId:f.host.value,
name:f.elements.name.value,verifiedOnly:f.verifiedOnly.checked,show:shown,rarity:f.rarity.value,gsMin:+f.gsMin.value,gsMax:+f.gsMax.value,arena,lang:f.lang.value,note:f.note.value,turnstile:getBot()}});
location.href=d.manageUrl+'?new=1';}catch(x){$('#err').textContent=x.message;btn.disabled=false;if(window.turnstile)turnstile.reset();}});`;
  return layout(env, ctx, { title: 'Host a room', nonce, body, script, turnstile: !signIn });
}

export function hostPage(env, ctx, token) {
  const nonce = randomId(12);
  const body = `
<a href="${ctx.base}/">← Back to the room board</a>
<div id="saved" class="panel ok" hidden>Your room is live. You can always get back here with My host page on the board while you're signed in.</div>
<section class="row" style="justify-content:space-between;align-items:flex-end">
<div style="display:flex;flex-direction:column;gap:8px"><div class="eyebrow">YOUR ROOM · HOST PAGE</div><h1 id="title">Loading…</h1><div class="muted" id="sub"></div></div>
<div class="row"><button class="btn" id="start">Start game</button><button class="btn ghost" id="bump">Still open</button><button class="btn danger" id="close">Close room</button></div></section>
<p class="small muted" style="margin:0">Start game stops anyone new from joining. Players already in stay.</p>
<div class="row" style="align-items:flex-start;gap:24px">
<section style="flex:999 1 440px;display:flex;flex-direction:column;gap:12px"><div class="row" style="padding-bottom:10px;border-bottom:1px solid rgba(232,195,90,.2)"><h2>Players</h2>
<span class="muted">When you see someone in the in-game room, tick their name. Anyone you don't tick within 60 seconds is dropped.</span></div><div id="seats" aria-live="polite"></div>
<p class="muted small">Kicking someone frees their spot on the board. Kick them in game too if they're already in the room.</p></section>
<section class="panel" style="flex:1 1 320px;display:flex;flex-direction:column;gap:10px"><h2 style="font-size:20px">Room chat</h2><div id="chat"></div></section>
</div>`;
  const script = `
const T=${JSON.stringify(token)};if(new URLSearchParams(location.search).has('new'))$('#saved').hidden=false;
let D=null,at=0,chat=null,healed=false;
async function load(){try{D=await api('/api/manage/'+T);at=Date.now();draw();if(!chat&&D.room.live)chat=chatBox($('#chat'),'/api/manage/'+T+'/chat');if(chat&&!D.room.live){chat.stop();chat=null;$('#chat').innerHTML='<p class="muted">The room is closed, so its chat has ended.</p>';}}catch(e){$('#title').textContent='Room not found';$('#sub').textContent=e.message;
if(!healed){healed=true;try{const d=await api('/api/me/room',{method:'POST',body:{}});if(d.room&&d.room.manageUrl)location.href=d.room.manageUrl;}catch(_){}}}}
function draw(){const r=D.room;$('#title').textContent=r.name||r.type+' · '+r.map;
$('#sub').innerHTML=h(r.mode)+' · '+h(r.type)+' · '+h(r.map)+' · Code <span class="code" style="font-size:16px">'+h(r.code)+'</span> · '+r.filled+' of '+r.party+' in · '+(r.live?(r.started?'Started, joining closed · ':'')+'Hides in <span data-roomleft style="font-variant-numeric:tabular-nums">'+clock(r.msLeft-(Date.now()-at))+'</span>'+(r.reports>=3?' · Hidden from the board after 3 reports':''):'Closed or hidden');
$('#bump').disabled=!r.live&&r.closed;$('#close').disabled=r.closed;$('#start').disabled=r.started||r.closed;$('#start').textContent=r.started?'Game started':'Start game';
const hostRow='<div class="panel row" style="background:#0f2219;border-color:#e8c35a"><span class="avatar" style="--c:#e8c35a" aria-hidden="true">👑</span><div style="flex:1 1 220px;display:flex;flex-direction:column"><span style="color:#f3ead2;font-size:17px">'+(r.hostProfile?'<a href="'+RB.base+'/u/'+h(r.hostProfile)+'" style="color:#f3ead2">'+h(r.host)+'</a>':h(r.host))+(r.hostVerified?'<span class="verified">✓ Verified</span>':'')+'</span><span class="small muted">Host</span></div></div>';
$('#seats').innerHTML=hostRow+(D.seats.length?D.seats.map((s)=>{const pend=s.status==='pending';const ms=pend?s.msLeft-(Date.now()-at):0;
return '<div class="panel row" style="background:#0f2219"><span class="avatar" style="--c:'+(s.verified?'#e8c35a':'#9fa898')+'">'+h(s.name.charAt(0))+'</span><div style="flex:1 1 200px;display:flex;flex-direction:column"><span style="color:#f3ead2;font-size:17px">'+(s.userId?'<a href="'+RB.base+'/u/'+h(s.userId)+'" style="color:#f3ead2">'+h(s.name)+'</a>':h(s.name))+(s.verified?'<span class="verified">✓ Verified</span>':'')+'</span><span class="small" style="color:'+(pend?'#f0a35a':'#6fcf8a')+'">'+(pend?'Tick within <span data-left="'+h(s.id)+'">'+mmss(ms)+'</span> or they\\'re dropped':'In the room')+'</span></div>'+
(pend?'<button class="btn green" data-confirm="'+h(s.id)+'" aria-label="Tick '+h(s.name)+' as joined" title="They joined the in-game room" style="font-size:22px;min-width:52px">✓</button>':'<span class="pill open">✓ In</span>')+'<button class="btn quiet" data-kick="'+h(s.id)+'">Kick</button></div>';}).join(''):'<div class="panel muted">No one has joined yet.</div>');}
document.addEventListener('click',async(e)=>{const b=e.target.closest('button');if(!b||b.closest('[data-chat-form]'))return;let path;
if(b.id==='bump')path='/bump';else if(b.id==='start'){if(!confirm('Start the game? No one new can join after this.'))return;path='/start';}
else if(b.id==='close'){if(!confirm('Close this room? It leaves the board and its chat ends.'))return;path='/close';}else if(b.dataset.confirm)path='/confirm/'+b.dataset.confirm;else if(b.dataset.kick){if(!confirm('Kick this player?'))return;path='/kick/'+b.dataset.kick;}else return;
try{D=await api('/api/manage/'+T+path,{method:'POST',body:{}});at=Date.now();draw();if(path==='/close')load();}catch(x){alert(x.message);load();}});
setInterval(()=>{if(!D)return;const rl=document.querySelector('[data-roomleft]');if(rl)rl.textContent=clock(D.room.msLeft-(Date.now()-at));document.querySelectorAll('[data-left]').forEach((el)=>{const s=D.seats.find((x)=>x.id===el.dataset.left);if(s){const ms=s.msLeft-(Date.now()-at);el.textContent=mmss(ms);if(ms<=0)load();}});},1000);
setInterval(load,5000);load();`;
  return layout(env, ctx, { title: 'Your room', nonce, body, script });
}

export function notFoundPage(env, ctx) {
  const nonce = randomId(12);
  const r = layout(env, ctx, { title: 'Not found', nonce, body: `<h1>Page not found</h1><p><a href="${ctx.base}/">Back to the room board</a></p>` });
  return new Response(r.body, { status: 404, headers: r.headers });
}

export { layout };
