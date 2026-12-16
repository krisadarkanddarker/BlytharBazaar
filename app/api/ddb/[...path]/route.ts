import { NextRequest, NextResponse } from 'next/server';

const API_KEY = process.env.DARKERDB_API_KEY || '';
const API_VERSION = '2026-08-21';
const BASE = 'https://api.darkerdb.com';

export async function GET(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const url = `${BASE}/${path.join('/')}${req.nextUrl.search}`;
  try {
    const res = await fetch(url, {
      headers: { 'X-API-Key': API_KEY, 'X-API-Version': API_VERSION },
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: 'Upstream fetch failed' }, { status: 502 });
  }
}
