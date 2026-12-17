// Character verification: users upload an inventory screenshot, admins approve or reject.
import { json, fail, randomId, UserError, readJson, cleanName, pick, int, cleanText, sha256, ipHash, rateLimited, cookie, season } from './util.js';
import { adminPage, adminCodePage, CLASSES, MAX_CHARACTERS } from './account-pages.js';
import SAMPLE_CHARACTER from './assets/sample-character.png';
import { readNameplate, sha256Bytes } from './vision.js';
import { adminDeviceCheck, ADMIN_DEVICE_MS } from './auth.js';

const MAX_SHOT = 5 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;
const ACCOUNT_DAILY_LIMIT = 5; // verification uploads per account per day (Robert, 2026-12-17)
const ADMIN_UNLOCK_MS = 12 * 60 * 60 * 1000; // an unlocked session stays unlocked for 12 hours

// Check the file's first bytes rather than trusting its name or type.
function imageType(bytes) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
  return null;
}

function needUser(ctx) { if (!ctx.user) throw new UserError('Sign in first.', 401); }
function needAdmin(ctx) { if (!ctx.user || !ctx.user.isAdmin) throw new UserError('Not found.', 404); }

export async function characterRoutes(req, env, ctx, url, path) {
  const m = req.method;
  let p;
  if (path === '/api/characters' && m === 'GET') {
    needUser(ctx);
    const { results } = await env.DB.prepare(`SELECT id, name, cls, level, status, reason, season, created_at FROM characters WHERE user_id = ? AND status != 'removed' ORDER BY created_at DESC`).bind(ctx.user.id).all();
    return json({ characters: results, max: MAX_CHARACTERS, season: season(env) });
  }
  if (path === '/api/characters' && m === 'POST') {
    needUser(ctx);
    const len = Number(req.headers.get('content-length') || 0);
    if (len > MAX_SHOT + 64 * 1024) throw new UserError('The screenshot is over 5 MB.', 413);
    let form;
    try { form = await req.formData(); } catch { throw new UserError('Upload failed. Please try again.'); }
    const name = cleanName(form.get('name'), 'Character name');
    const cls = pick(form.get('cls'), CLASSES, 'class');
    const level = int(form.get('level'), 1, 999, 'Level');
    const file = form.get('shot');
    if (!file || typeof file === 'string') throw new UserError('Add a screenshot.');
    if (file.size > MAX_SHOT) throw new UserError('The screenshot is over 5 MB.', 413);
    const buf = new Uint8Array(await file.arrayBuffer());
    const type = imageType(buf);
    if (!type) throw new UserError('The screenshot must be a PNG, JPEG or WEBP image.');
    // A verified character from an older season no longer holds a slot or its name.
    const sNow = season(env);
    const live = await env.DB.prepare(`SELECT COUNT(*) AS n FROM characters WHERE user_id = ? AND (status = 'waiting' OR (status = 'verified' AND season = ?))`).bind(ctx.user.id, sNow).first();
    if (live.n >= MAX_CHARACTERS) throw new UserError(`You already have ${MAX_CHARACTERS} characters verified or waiting. Remove one first.`);
    const dupe = await env.DB.prepare(`SELECT id FROM characters WHERE user_id = ? AND (status = 'waiting' OR (status = 'verified' AND season = ?)) AND lower(name) = lower(?)`).bind(ctx.user.id, sNow, name).first();
    if (dupe) throw new UserError('You already have that character verified or waiting.');
    // Daily limits reset at 00:00 UTC, the same moment Workers AI's free allowance resets.
    // Both are checked before anything is saved; the reply carries resetAt so the page can show a countdown.
    const dayStart = Math.floor(Date.now() / DAY_MS) * DAY_MS, resetAt = dayStart + DAY_MS;
    const usedToday = async (key, kind) => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM hits WHERE ip_hash = ? AND kind = ? AND at >= ?`).bind(key, kind, dayStart).first())?.n || 0;
    const botMax = Number(env.BOT_DAILY_LIMIT || 300);
    if (await usedToday('global', 'bot') >= botMax) throw new UserError('Site Limit Reached, Try again Tomorrow', 429, { resetAt });
    if (await usedToday('u:' + ctx.user.id, 'char') >= ACCOUNT_DAILY_LIMIT) throw new UserError('Account Limit Reached, Try again Tomorrow', 429, { resetAt });
    await env.DB.prepare('INSERT INTO hits (ip_hash, kind, at) VALUES (?, ?, ?)').bind('u:' + ctx.user.id, 'char', Date.now()).run();

    const id = randomId(12);
    const shotHash = await sha256Bytes(buf);
    await env.SHOTS.put(`shot:${id}`, buf, { metadata: { type } });

    // The bot check. Anything short of a clean match waits for an admin instead of failing.
    let bot = { result: 'off', name: null, level: null };
    const reused = await env.DB.prepare(`SELECT 1 FROM characters WHERE shot_hash = ? AND status != 'removed' AND NOT (user_id = ? AND lower(name) = lower(?)) LIMIT 1`).bind(shotHash, ctx.user.id, name).first();
    if (reused) bot.result = 'reused';
    else if (!env.AI && !env.VISION_MOCK) bot.result = 'off';
    else if (await usedToday('global', 'bot') >= botMax) bot.result = 'limit'; // only if the cap was hit between the check above and here
    else {
      await env.DB.prepare('INSERT INTO hits (ip_hash, kind, at) VALUES (?, ?, ?)').bind('global', 'bot', Date.now()).run();
      const read = await readNameplate(env, buf, type);
      if (!read) bot.result = 'unread';
      else {
        bot = { result: 'mismatch', name: read.name, level: read.level };
        if (read.name === name && read.level === level) {
          const clash = await env.DB.prepare(`SELECT 1 FROM characters WHERE status = 'verified' AND season = ? AND lower(name) = lower(?) AND user_id != ? LIMIT 1`).bind(sNow, name, ctx.user.id).first();
          bot.result = clash ? 'clash' : 'match';
        }
      }
    }
    const now = Date.now();
    const status = bot.result === 'match' ? 'verified' : 'waiting';
    await env.DB.prepare(`INSERT INTO characters (id, user_id, name, cls, level, status, shot_type, created_at, reviewed_at, reviewed_by, shot_hash, bot_result, bot_name, bot_level, season)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, ctx.user.id, name, cls, level, status, type, now, status === 'verified' ? now : null, status === 'verified' ? 'bot' : null, shotHash, bot.result, bot.name, bot.level, sNow).run();
    return json({ ok: true, id, status, bot });
  }
  // Levels change every week; the owner can update the number without re-verifying.
  if ((p = path.match(/^\/api\/characters\/([\w-]{8,40})\/level$/)) && m === 'POST') {
    needUser(ctx);
    const b = await readJson(req);
    const level = int(b.level, 1, 999, 'Level');
    const r = await env.DB.prepare(`UPDATE characters SET level = ? WHERE id = ? AND user_id = ? AND status != 'removed'`).bind(level, p[1], ctx.user.id).run();
    if (!r.meta.changes) return fail('Character not found.', 404);
    return json({ ok: true });
  }
  if ((p = path.match(/^\/api\/characters\/([\w-]{8,40})\/remove$/)) && m === 'POST') {
    needUser(ctx);
    const r = await env.DB.prepare(`UPDATE characters SET status = 'removed' WHERE id = ? AND user_id = ? AND status != 'removed'`).bind(p[1], ctx.user.id).run();
    if (!r.meta.changes) return fail('Character not found.', 404);
    await env.SHOTS.delete(`shot:${p[1]}`);
    return json({ ok: true });
  }

  if (path === '/static/sample-character.png' && m === 'GET') {
    return new Response(SAMPLE_CHARACTER, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } });
  }
  if (path === '/admin' && m === 'GET') return ctx.user?.isAdmin ? adminPage(env, ctx) : adminCodePage(env, ctx);
  if (path === '/api/admin/unlock' && m === 'POST') {
    const b = await readJson(req);
    if (!ctx.user) throw new UserError('Sign in first.', 401);
    const ip = await ipHash(req, env);
    // Few tries per network and per account, so the short code can't be guessed.
    if (await rateLimited(env, ip, 'admin', 5, 15 * 60 * 1000) || await rateLimited(env, 'u:' + ctx.user.id, 'admin', 10, 24 * 60 * 60 * 1000)) {
      throw new UserError('Too many tries. Try again later.', 429);
    }
    const given = String(b.code ?? '').trim().slice(0, 64);
    const good = !!env.ADMIN_CODE && given.length > 0 && (await sha256('admin:' + given)) === (await sha256('admin:' + env.ADMIN_CODE));
    if (!good || !ctx.user.isAdminAccount) throw new UserError('That code or account is not accepted.', 403);
    await env.DB.prepare('UPDATE sessions SET admin_until = ? WHERE id_hash = ?').bind(Date.now() + ADMIN_UNLOCK_MS, ctx.user.sessionHash).run();
    // Remember this device, so the code is asked once per device and not at every sign-in.
    const token = randomId(32), now = Date.now();
    await env.DB.prepare('INSERT INTO admin_devices (token_hash, user_id, code_check, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)')
      .bind(await sha256(token), ctx.user.id, await adminDeviceCheck(token, env.ADMIN_CODE), now, now).run();
    ctx.setCookies.push(cookie('rb_admin_dev', token, { maxAge: ADMIN_DEVICE_MS / 1000, path: ctx.base }));
    return json({ ok: true });
  }
  if (path === '/api/admin/queue' && m === 'GET') {
    needAdmin(ctx);
    const { results } = await env.DB.prepare(`
      SELECT c.id, c.name, c.cls, c.level, c.created_at, c.bot_result, c.bot_name, c.bot_level, coalesce(u.display_name, 'Player') AS owner,
        EXISTS (SELECT 1 FROM characters o WHERE o.status = 'verified' AND o.season = ? AND lower(o.name) = lower(c.name) AND o.user_id != c.user_id) AS clash
      FROM characters c JOIN users u ON u.id = c.user_id WHERE c.status = 'waiting' ORDER BY c.created_at LIMIT 50`).bind(season(env)).all();
    const recent = await env.DB.prepare(`
      SELECT c.id, c.name, c.cls, c.level, c.reviewed_at, coalesce(u.display_name, 'Player') AS owner
      FROM characters c JOIN users u ON u.id = c.user_id WHERE c.status = 'verified' AND c.reviewed_by = 'bot' ORDER BY c.reviewed_at DESC LIMIT 20`).all();
    return json({ queue: results.map((r) => ({ ...r, clash: !!r.clash })), recentBot: recent.results });
  }
  if ((p = path.match(/^\/admin\/shot\/([\w-]{8,40})$/)) && m === 'GET') {
    needAdmin(ctx);
    const { value, metadata } = await env.SHOTS.getWithMetadata(`shot:${p[1]}`, { type: 'arrayBuffer' });
    if (!value) return fail('Not found.', 404);
    return new Response(value, { headers: { 'content-type': metadata?.type || 'application/octet-stream', 'cache-control': 'private, no-store', 'content-disposition': 'inline' } });
  }
  if ((p = path.match(/^\/api\/admin\/characters\/([\w-]{8,40})\/(approve|reject)$/)) && m === 'POST') {
    needAdmin(ctx);
    const b = await readJson(req);
    const now = Date.now();
    const c = await env.DB.prepare(`SELECT * FROM characters WHERE id = ?`).bind(p[1]).first();
    // Waiting characters can be approved or rejected. A bot-verified one can still be taken back.
    const ok = c && (c.status === 'waiting' || (p[2] === 'reject' && c.status === 'verified' && c.reviewed_by === 'bot'));
    if (!ok) return fail('Already reviewed or removed.', 409);
    if (p[2] === 'approve') {
      // Only one account holds a name's badge. Approving here takes it from any other account.
      const sNow = season(env);
      await env.DB.batch([
        env.DB.prepare(`UPDATE characters SET status = 'rejected', reason = 'Verified on another account', reviewed_at = ?, reviewed_by = ? WHERE status = 'verified' AND season = ? AND lower(name) = lower(?) AND user_id != ?`).bind(now, ctx.user.id, sNow, c.name, c.user_id),
        env.DB.prepare(`UPDATE characters SET status = 'verified', reason = NULL, season = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ?`).bind(sNow, now, ctx.user.id, c.id)
      ]);
    } else {
      const reason = cleanText(b.reason, { max: 80, field: 'Reason', allowEmpty: true }) || 'Screenshot did not match';
      await env.DB.prepare(`UPDATE characters SET status = 'rejected', reason = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ?`).bind(reason, now, ctx.user.id, c.id).run();
    }
    return json({ ok: true });
  }
  return null;
}
