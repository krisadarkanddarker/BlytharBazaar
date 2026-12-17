// Room, seat and room-chat API.
import {
  ROOM_TTL_MS, SEAT_PENDING_MS, MODES, TYPES, MAPS, RARITIES, PARTY_MIN, PARTY_MAX, ARENA_SETTINGS, REGIONS, LANGS,
  json, fail, randomId, sha256, cleanText, cleanName, cleanCode, pick, int,
  UserError, ipHash, rateLimited, verifyTurnstile, readJson, season, notify, discordPing
} from './util.js';

// A seat counts while it is checked by the host, or while it is new and inside the host's 60-second window.
// 'in' is kept for seats made before the redesign.
const ACTIVE_SEAT = `(s.status IN ('in','confirmed') OR (s.status = 'pending' AND s.deadline_at > ?1))`;
const CHAT_MAX = 200;
// A host link stops working when My host page makes a new one, so say that instead of a bare "not found".
const HOST_LINK_GONE = 'This host link no longer works. If you host this room, open My host page on the room board for a new link.';

function parseExtras(text) {
  try { const v = JSON.parse(text || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}

// Public room shape: never includes the code.
function publicRoom(r, now) {
  return {
    id: r.id, mode: r.mode, type: r.team, map: r.map, name: r.name, note: r.note,
    host: r.host_name, hostVerified: !!r.host_verified, hostProfile: r.host_user_id || null, region: r.region, lang: r.lang,
    party: r.max_players, filled: Math.min(r.max_players, r.players_now + (r.taken || 0)),
    extras: parseExtras(r.extras), verifiedOnly: !!r.verified_only, started: !!r.started,
    hostRating: r.host_rating != null ? Math.round(r.host_rating * 10) / 10 : null,
    createdAt: r.created_at, expiresAt: r.expires_at, msLeft: Math.max(0, r.expires_at - now)
  };
}

const HOST_VERIFIED_SQL = (s) => `(SELECT 1 FROM characters c WHERE c.user_id = r.host_user_id AND c.status = 'verified' AND c.season = ${s} AND lower(c.name) = lower(r.host_name) LIMIT 1)`;

export async function listRooms(env, url) {
  const now = Date.now();
  const q = (k) => url.searchParams.get(k);
  const where = ['r.closed = 0', 'r.expires_at > ?1', 'r.reports < 3'];
  const binds = [now];
  const add = (col, v) => { binds.push(v); where.push(`r.${col} = ?${binds.length}`); };
  if (MODES.includes(q('mode'))) add('mode', q('mode'));
  if (Object.values(TYPES).flat().includes(q('type'))) add('team', q('type'));
  if (Object.values(MAPS).flat().includes(q('map'))) add('map', q('map'));
  if (REGIONS.includes(q('region'))) add('region', q('region'));
  if (q('verified') === '1') where.push('r.verified_only = 1');
  const minRating = parseInt(q('minRating') || '0', 10);
  if (minRating >= 1 && minRating <= 5) where.push(`(SELECT AVG(rt.stars) FROM ratings rt WHERE rt.target_user_id = r.host_user_id) >= ?${binds.push(minRating)}`);
  const sNow = season(env);
  const sql = `SELECT r.*, (SELECT COUNT(*) FROM seats s WHERE s.room_id = r.id AND ${ACTIVE_SEAT}) AS taken, ${HOST_VERIFIED_SQL(sNow)} AS host_verified,
      (SELECT AVG(rt.stars) FROM ratings rt WHERE rt.target_user_id = r.host_user_id) AS host_rating
    FROM rooms r WHERE ${where.join(' AND ')} ORDER BY r.created_at DESC LIMIT 200`;
  const { results } = await env.DB.prepare(sql).bind(...binds).all();
  return json({ now, rooms: results.map((r) => publicRoom(r, now)) });
}

// Optional details: each is saved only if the host chose to show it.
function readExtras(b, type) {
  const show = b.show && typeof b.show === 'object' ? b.show : {};
  const extras = {};
  if (show.rarity) extras.rarity = pick(b.rarity, RARITIES, 'rarity limit');
  if (show.gear) {
    const min = int(b.gsMin, 0, 1000, 'Minimum gear score');
    const max = int(b.gsMax, 0, 1000, 'Maximum gear score');
    if (min > max) throw new UserError('Minimum gear score has to be at most the maximum.');
    extras.gsMin = min; extras.gsMax = max;
  }
  if (show.arena) {
    if (type !== 'Arena') throw new UserError('Arena settings are only for Arena rooms.');
    const a = b.arena && typeof b.arena === 'object' ? b.arena : {};
    extras.arena = {};
    for (const [k, label, lo, hi] of ARENA_SETTINGS) extras.arena[k] = int(a[k], lo, hi, label);
  }
  return {
    extras,
    lang: show.lang ? pick(b.lang, LANGS, 'language') : '',
    note: show.note ? cleanText(b.note, { max: 140, field: 'Note' }) : ''
  };
}

export async function createRoom(req, env, ctx) {
  if (!ctx.user) throw new UserError('Sign in to host a room.', 401);
  const ip = await ipHash(req, env);
  const b = await readJson(req);
  await verifyTurnstile(env, b.turnstile, req);
  const character = await env.DB.prepare("SELECT id, name FROM characters WHERE id = ? AND user_id = ? AND status = 'verified' AND season = ?")
    .bind(String(b.hostCharacterId || ''), ctx.user.id, season(env)).first();
  if (!character) throw new UserError('Only verified characters can host. Pick one of your verified characters.', 403);
  const mode = pick(b.mode, MODES, 'mode');
  const type = pick(b.type, TYPES[mode], 'room type');
  const opt = readExtras(b, type);
  const room = {
    code: cleanCode(b.code),
    mode, type,
    map: pick(b.map, MAPS[type], 'map'),
    party: int(b.party, PARTY_MIN, PARTY_MAX, 'Party size'),
    region: pick(b.region, REGIONS, 'region'),
    name: cleanText(b.name, { max: 50, field: 'Room name', allowEmpty: true }),
    verifiedOnly: b.verifiedOnly === true ? 1 : 0,
    ...opt
  };
  const now = Date.now();
  const existing = await env.DB.prepare('SELECT id FROM rooms WHERE (host_guest = ? OR host_user_id = ?) AND closed = 0 AND expires_at > ?')
    .bind(ctx.guest, ctx.user.id, now).first();
  if (existing) throw new UserError('You already have a live room. Close it from its host page before posting another.', 409);
  if (await rateLimited(env, ip, 'post', 5, 60 * 60 * 1000)) throw new UserError('Too many rooms posted from your network. Try again later.', 429);
  const id = randomId(9);
  const token = randomId(24);
  const tokenHash = await sha256(token);
  await env.DB.prepare(`INSERT INTO rooms (id, code, mode, team, map, players_now, max_players, region, lang, host_name, name, note, extras,
      verified_only, host_character_id, host_token_hash, host_token_hashes, host_guest, host_user_id, ip_hash, created_at, expires_at)
      VALUES (?,?,?,?,?,1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, room.code, room.mode, room.type, room.map, room.party, room.region, room.lang, character.name, room.name, room.note,
      JSON.stringify(room.extras), room.verifiedOnly, character.id, tokenHash, JSON.stringify([tokenHash]), ctx.guest, ctx.user.id, ip, now, now + ROOM_TTL_MS).run();
  return json({ id, manageUrl: `${env.BASE_PATH}/manage/${token}` }, 201);
}

// Signed-in hosts can get back to their live room's host page from any device: this makes a fresh host link.
export async function myRoomLink(env, ctx) {
  if (!ctx.user) return json({ room: null });
  const now = Date.now();
  const room = await env.DB.prepare('SELECT id, name, mode, team, map, host_token_hash, host_token_hashes FROM rooms WHERE host_user_id = ? AND closed = 0 AND expires_at > ? ORDER BY created_at DESC LIMIT 1')
    .bind(ctx.user.id, now).first();
  if (!room) return json({ room: null });
  const token = randomId(24);
  const tokenHash = await sha256(token);
  // Keep the last few tokens valid so other open manage tabs don't die when a
  // fresh link is issued (the manage page self-heals through this endpoint).
  let hashes = [];
  try { hashes = JSON.parse(room.host_token_hashes || '[]'); } catch { hashes = []; }
  if (!Array.isArray(hashes)) hashes = [];
  if (room.host_token_hash && !hashes.includes(room.host_token_hash)) hashes.push(room.host_token_hash);
  hashes.push(tokenHash);
  hashes = hashes.slice(-4);
  await env.DB.prepare('UPDATE rooms SET host_token_hash = ?, host_token_hashes = ? WHERE id = ?').bind(tokenHash, JSON.stringify(hashes), room.id).run();
  return json({ room: { id: room.id, name: room.name, mode: room.mode, type: room.team, map: room.map, manageUrl: `${env.BASE_PATH}/manage/${token}` } });
}

async function activeSeatFor(env, guest, now) {
  return env.DB.prepare(`SELECT s.*, r.code, r.name AS room_name, r.host_name, r.team AS room_type, r.map AS room_map, r.expires_at AS room_expires, r.host_user_id FROM seats s JOIN rooms r ON r.id = s.room_id
      WHERE s.guest = ?2 AND ${ACTIVE_SEAT} AND r.closed = 0 AND r.expires_at > ?1 ORDER BY s.created_at DESC LIMIT 1`).bind(now, guest).first();
}

function seatView(s, now) {
  return { id: s.id, roomId: s.room_id, roomName: s.room_name, roomType: s.room_type, roomMap: s.room_map, host: s.host_name, hostUserId: s.host_user_id || null, name: s.name,
    status: s.status === 'in' ? 'confirmed' : s.status, code: s.code, msLeft: s.status === 'pending' ? Math.max(0, s.deadline_at - now) : null,
    roomMsLeft: s.room_expires ? Math.max(0, s.room_expires - now) : null };
}

// Everyone in a room sees who else is in it: the host first, then each player in join order.
async function roomPlayers(env, seat, now) {
  const { results } = await env.DB.prepare(`SELECT s.id, s.name, s.status, s.character_id, s.user_id FROM seats s
      WHERE s.room_id = ?2 AND ${ACTIVE_SEAT} ORDER BY s.created_at`).bind(now, seat.room_id).all();
  const hv = await env.DB.prepare(`SELECT ${HOST_VERIFIED_SQL(season(env))} AS v FROM rooms r WHERE r.id = ?`).bind(seat.room_id).first();
  return [{ name: seat.host_name, host: true, verified: !!hv?.v, status: 'host', userId: seat.host_user_id || null },
    ...results.map((p) => ({ name: p.name, you: p.id === seat.id, verified: !!p.character_id, status: p.status === 'pending' ? 'pending' : 'confirmed', userId: p.user_id || null }))];
}

export async function mySeat(env, ctx) {
  const now = Date.now();
  // When the visitor is hosting, surface their live room so the board can pin it.
  let hosting = null;
  if (ctx.user) {
    const hr = await env.DB.prepare(`SELECT r.*, (SELECT COUNT(*) FROM seats s WHERE s.room_id = r.id AND ${ACTIVE_SEAT}) AS taken, ${HOST_VERIFIED_SQL(season(env))} AS host_verified
      FROM rooms r WHERE r.host_user_id = ? AND r.closed = 0 AND r.expires_at > ? ORDER BY r.created_at DESC LIMIT 1`).bind(now, ctx.user.id, now).first();
    if (hr) hosting = publicRoom(hr, now);
  }
  const s = await activeSeatFor(env, ctx.guest, now);
  if (s) return json({ seat: { ...seatView(s, now), players: await roomPlayers(env, s, now) }, hosting });
  // Tell the player why a recent seat ended, so a kick or a timeout isn't silent.
  const last = await env.DB.prepare(`SELECT s.status, s.deadline_at, s.updated_at, r.name AS room_name, r.team AS room_type, r.closed FROM seats s
      JOIN rooms r ON r.id = s.room_id WHERE s.guest = ? AND s.created_at > ? ORDER BY s.created_at DESC LIMIT 1`).bind(ctx.guest, now - 15 * 60 * 1000).first();
  let ended = null;
  if (last) {
    const reason = last.status === 'kicked' ? 'kicked' : last.status === 'left' ? null : last.closed ? 'closed' : last.status === 'pending' ? 'timeout' : null;
    if (reason) ended = { reason, roomName: last.room_name || last.room_type };
  }
  return json({ seat: null, ended, hosting });
}

export async function takeSeat(req, env, ctx, roomId) {
  const ip = await ipHash(req, env);
  const b = await readJson(req);
  await verifyTurnstile(env, b.turnstile, req);
  const name = cleanName(b.name, 'Character name');
  let characterId = null;
  if (ctx.user) {
    // A signed-in player whose name matches one of their verified characters gets the badge on this seat.
    const c = await env.DB.prepare("SELECT id FROM characters WHERE user_id = ? AND status = 'verified' AND season = ? AND lower(name) = lower(?) LIMIT 1").bind(ctx.user.id, season(env), name).first();
    if (c) characterId = c.id;
  }
  const now = Date.now();
  if (await activeSeatFor(env, ctx.guest, now)) throw new UserError('You already have a seat. Leave it before taking another.', 409);
  if (await rateLimited(env, ip, 'seat', 30, 60 * 60 * 1000)) throw new UserError('Too many seats taken from your network. Try again later.', 429);
  const room = await env.DB.prepare('SELECT * FROM rooms WHERE id = ? AND closed = 0 AND expires_at > ? AND reports < 3').bind(roomId, now).first();
  if (!room) throw new UserError('This room is closed or gone.', 404);
  if (room.host_guest === ctx.guest || (ctx.user && room.host_user_id === ctx.user.id)) throw new UserError("That's your own room.");
  if (room.started) throw new UserError('This room has started and is not taking new players.', 409);
  if (room.verified_only && !characterId) {
    throw new UserError(ctx.user ? 'This room is for verified characters only. Use the name of one of your verified characters.'
      : 'This room is for verified characters only. Sign in and use one of your verified characters.', 403);
  }
  const seatId = randomId(9);
  // Insert only if a seat is still free, in one statement, so two people can't take the last seat.
  const res = await env.DB.prepare(`INSERT INTO seats (id, room_id, name, guest, user_id, character_id, status, ip_hash, created_at, deadline_at, updated_at)
      SELECT ?2, ?3, ?4, ?5, ?6, ?7, 'pending', ?8, ?1, ?9, ?1
      WHERE (SELECT r.players_now + (SELECT COUNT(*) FROM seats s WHERE s.room_id = r.id AND ${ACTIVE_SEAT}) FROM rooms r WHERE r.id = ?3) < ?10`)
    .bind(now, seatId, roomId, name, ctx.guest, ctx.user?.id || null, characterId, ip, now + SEAT_PENDING_MS, room.max_players).run();
  if (!res.meta.changes) throw new UserError('The room just filled up.', 409);
  const s = await activeSeatFor(env, ctx.guest, now);
  // Let the host know — in-app always, Discord too if they set a webhook.
  if (room.host_user_id) {
    const label = room.name || `${room.team} · ${room.map}`;
    await notify(env, room.host_user_id, 'seat', `${name} requested a seat in "${label}".`, `${env.BASE_PATH}/manage/${room.id}`);
    await discordPing(env, room.host_user_id, `🔔 **${name}** requested a seat in **${label}** — ${env.BASE_PATH}/`);
  }
  return json({ seat: seatView(s, now) }, 201);
}

export async function seatAction(env, ctx, seatId, action) {
  const now = Date.now();
  const s = await env.DB.prepare('SELECT * FROM seats WHERE id = ? AND guest = ?').bind(seatId, ctx.guest).first();
  if (!s) return fail('Seat not found.', 404);
  if (action !== 'leave') return fail('Unknown action.', 404);
  await env.DB.prepare("UPDATE seats SET status = 'left', updated_at = ? WHERE id = ? AND status IN ('pending','in','confirmed')").bind(now, seatId).run();
  return mySeat(env, ctx);
}

export async function reportRoom(req, env, ctx, roomId) {
  const ip = await ipHash(req, env);
  if (await rateLimited(env, ip, 'report', 20, 60 * 60 * 1000)) throw new UserError('Too many reports. Try again later.', 429);
  const room = await env.DB.prepare('SELECT id FROM rooms WHERE id = ? AND closed = 0').bind(roomId).first();
  if (!room) throw new UserError('This room is closed or gone.', 404);
  // One report per network, so one person clearing cookies can't hide a room alone.
  const r = await env.DB.prepare('INSERT OR IGNORE INTO reports (room_id, guest, created_at) VALUES (?, ?, ?)').bind(roomId, 'ip:' + ip, Date.now()).run();
  if (r.meta.changes) await env.DB.prepare('UPDATE rooms SET reports = reports + 1 WHERE id = ?').bind(roomId).run();
  return json({ ok: true });
}

// Host side, keyed by the private manage token.
async function roomByToken(env, token) {
  if (!token || token.length < 20) return null;
  const hash = await sha256(token);
  return env.DB.prepare(`SELECT * FROM rooms WHERE host_token_hash = ?
    OR EXISTS(SELECT 1 FROM json_each(COALESCE(host_token_hashes, '[]')) je WHERE je.value = ?)`).bind(hash, hash).first();
}

export async function hostView(env, token) {
  const room = await roomByToken(env, token);
  if (!room) return fail(HOST_LINK_GONE, 404);
  const now = Date.now();
  const { results } = await env.DB.prepare(`SELECT s.id, s.name, s.status, s.deadline_at, s.updated_at, s.character_id, s.user_id FROM seats s
      WHERE s.room_id = ?2 AND ${ACTIVE_SEAT} ORDER BY s.created_at`).bind(now, room.id).all();
  const hv = await env.DB.prepare(`SELECT ${HOST_VERIFIED_SQL(season(env))} AS v FROM rooms r WHERE r.id = ?`).bind(room.id).first();
  return json({
    room: { ...publicRoom({ ...room, taken: results.length, host_verified: hv?.v }, now), code: room.code, closed: !!room.closed,
      live: !room.closed && room.expires_at > now, reports: room.reports },
    seats: results.map((s) => ({ id: s.id, name: s.name, status: s.status === 'in' ? 'confirmed' : s.status, verified: !!s.character_id, userId: s.user_id || null,
      msLeft: s.status === 'pending' ? Math.max(0, s.deadline_at - now) : null, updatedAt: s.updated_at }))
  });
}

export async function hostAction(env, token, action, seatId) {
  const room = await roomByToken(env, token);
  if (!room) return fail(HOST_LINK_GONE, 404);
  const now = Date.now();
  if (action === 'bump') {
    if (room.closed) return fail('This room is closed.', 409);
    // A hidden room can come back, but not if the host has posted a new room since: one live room per host.
    if (room.expires_at <= now) {
      const other = await env.DB.prepare('SELECT id FROM rooms WHERE id != ? AND (host_guest = ? OR host_user_id = ?) AND closed = 0 AND expires_at > ?')
        .bind(room.id, room.host_guest, room.host_user_id, now).first();
      if (other) return fail('You have a newer live room, so this one can\'t come back. Close the other room first.', 409);
    }
    await env.DB.prepare('UPDATE rooms SET expires_at = ?, reminded_30 = 0, reminded_10 = 0 WHERE id = ?').bind(now + ROOM_TTL_MS, room.id).run();
  } else if (action === 'close') {
    await env.DB.prepare('UPDATE rooms SET closed = 1 WHERE id = ?').bind(room.id).run();
    // Tell everyone in the room the game is over so the review popup has context.
    const { results: parts } = await env.DB.prepare(`SELECT DISTINCT user_id FROM seats WHERE room_id = ? AND user_id IS NOT NULL AND status IN ('in','confirmed')`).bind(room.id).all();
    for (const p of parts) await notify(env, p.user_id, 'room', `"${room.name || `${room.team} · ${room.map}`}" ended — rate your game when you get a chance.`, `${env.BASE_PATH}/`);
    if (room.host_user_id && !parts.some((p) => p.user_id === room.host_user_id)) await notify(env, room.host_user_id, 'room', `Your room "${room.name || `${room.team} · ${room.map}`}" ended.`, `${env.BASE_PATH}/`);
  } else if (action === 'start') {
    if (room.closed) return fail('This room is closed.', 409);
    await env.DB.prepare('UPDATE rooms SET started = 1 WHERE id = ?').bind(room.id).run();
    const { results: players } = await env.DB.prepare(`SELECT DISTINCT s.user_id FROM seats s WHERE ${ACTIVE_SEAT} AND s.room_id = ?2 AND s.user_id IS NOT NULL`).bind(now, room.id).all();
    for (const p of players) await notify(env, p.user_id, 'room', `"${room.name || `${room.team} · ${room.map}`}" just started — good luck!`, `${env.BASE_PATH}/`);
    if (room.host_user_id) await discordPing(env, room.host_user_id, `🚀 Room "${room.name || `${room.team} · ${room.map}`}" started with ${players.length} confirmed player(s).`);
  } else if (action === 'confirm') {
    const r = await env.DB.prepare(`UPDATE seats SET status = 'confirmed', updated_at = ?1 WHERE id = ?2 AND room_id = ?3
        AND (status IN ('in','confirmed') OR (status = 'pending' AND deadline_at > ?1))`).bind(now, seatId, room.id).run();
    if (!r.meta.changes) return fail('That player already timed out or left.', 404);
    const seat = await env.DB.prepare('SELECT user_id FROM seats WHERE id = ?').bind(seatId).first();
    if (seat?.user_id) await notify(env, seat.user_id, 'seat', `The host confirmed your seat in "${room.name || `${room.team} · ${room.map}`}".`, `${env.BASE_PATH}/`);
  } else if (action === 'kick') {
    const r = await env.DB.prepare(`UPDATE seats SET status = 'kicked', updated_at = ?1 WHERE id = ?2 AND room_id = ?3
        AND (status IN ('in','confirmed') OR (status = 'pending' AND deadline_at > ?1))`).bind(now, seatId, room.id).run();
    if (!r.meta.changes) return fail('That player is already gone.', 404);
    const seat = await env.DB.prepare('SELECT user_id FROM seats WHERE id = ?').bind(seatId).first();
    if (seat?.user_id) await notify(env, seat.user_id, 'seat', `Your seat in "${room.name || `${room.team} · ${room.map}`}" was removed by the host.`, `${env.BASE_PATH}/`);
  } else return fail('Unknown action.', 404);
  return hostView(env, token);
}

// Room chat: only the host and players who hold a seat can read or post. It ends with the room.
// `verified` marks messages from accounts with a live verified character this season.
async function readChat(env, roomId, after) {
  const a = Number.isFinite(after) && after > 0 ? after : 0;
  const sNow = season(env);
  const VER = `CASE WHEN m.is_host = 1
      THEN EXISTS(SELECT 1 FROM characters c WHERE c.id = r.host_character_id AND c.status = 'verified' AND c.season = ?1)
      ELSE EXISTS(SELECT 1 FROM seats s JOIN characters c ON c.id = s.character_id WHERE s.id = m.seat_id AND c.status = 'verified' AND c.season = ?1) END`;
  const UID = `CASE WHEN m.is_host = 1 THEN r.host_user_id
      ELSE (SELECT s2.user_id FROM seats s2 WHERE s2.id = m.seat_id) END`;
  const COLS = `m.id, m.name, m.is_host, m.body, m.created_at, ${VER} AS verified, ${UID} AS user_id`;
  const { results } = a
    ? await env.DB.prepare(`SELECT ${COLS} FROM room_messages m JOIN rooms r ON r.id = m.room_id WHERE m.room_id = ?2 AND m.id > ?3 ORDER BY m.id LIMIT 100`).bind(sNow, roomId, a).all()
    : await env.DB.prepare(`SELECT * FROM (SELECT ${COLS} FROM room_messages m JOIN rooms r ON r.id = m.room_id WHERE m.room_id = ?2 ORDER BY m.id DESC LIMIT 100) ORDER BY id`).bind(sNow, roomId).all();
  return results.map((m) => ({ id: m.id, name: m.name, host: !!m.is_host, verified: !!m.verified, userId: m.user_id || null, text: m.body, at: m.created_at }));
}

async function postChat(req, env, roomId, seatId, name, isHost) {
  const ip = await ipHash(req, env);
  const b = await readJson(req);
  const text = cleanText(b.text, { max: CHAT_MAX, field: 'Message' });
  if (await rateLimited(env, ip, 'chat', 20, 60 * 1000)) throw new UserError('Slow down a little before sending more messages.', 429);
  await env.DB.prepare('INSERT INTO room_messages (room_id, seat_id, name, is_host, body, created_at) VALUES (?,?,?,?,?,?)')
    .bind(roomId, seatId, name, isHost ? 1 : 0, text, Date.now()).run();
}

export async function seatChat(req, env, ctx, roomId, url) {
  const now = Date.now();
  const s = await activeSeatFor(env, ctx.guest, now);
  if (!s || s.room_id !== roomId) throw new UserError('Only players in this room can use its chat.', 403);
  if (req.method === 'POST') await postChat(req, env, roomId, s.id, s.name, false);
  return json({ messages: await readChat(env, roomId, Number(url.searchParams.get('after'))) });
}

export async function hostChat(req, env, token, url) {
  const room = await roomByToken(env, token);
  if (!room) return fail(HOST_LINK_GONE, 404);
  if (room.closed || room.expires_at <= Date.now()) throw new UserError('This room is closed, so its chat has ended.', 409);
  if (req.method === 'POST') await postChat(req, env, room.id, null, room.host_name, true);
  return json({ messages: await readChat(env, room.id, Number(url.searchParams.get('after'))) });
}
