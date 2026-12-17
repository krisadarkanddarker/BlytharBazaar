import { getCloudflareContext } from '@opennextjs/cloudflare';
// The room board worker, mounted inside the main site so blytharbazaar.com/rooms/*
// is served by this deployment. Same D1/KV/AI bindings via wrangler.jsonc.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore - plain JS worker module
import roomsWorker from '../../../rooms/src/index.js';

export const dynamic = 'force-dynamic';

// The worker imports its sample screenshots as binary modules (wrangler Data
// rule); under Next those resolve to image metadata, so serve them from
// public/rooms-static instead.
const STATIC: Record<string, string> = {
  '/rooms/static/sample-character.png': '/rooms-static/sample-character.png',
  '/rooms/static/sample-nameplate.png': '/rooms-static/sample-nameplate.png',
};

async function handle(req: Request) {
  const { env } = getCloudflareContext();
  const pathname = new URL(req.url).pathname;
  const asset = STATIC[pathname];
  if (asset && env.ASSETS) {
    return env.ASSETS.fetch(new Request(new URL(asset, req.url)));
  }
  // @ts-ignore - worker fetch signature is (req, env)
  return roomsWorker.fetch(req, env);
}

export {
  handle as GET,
  handle as POST,
  handle as PUT,
  handle as PATCH,
  handle as DELETE,
  handle as HEAD,
  handle as OPTIONS,
};
