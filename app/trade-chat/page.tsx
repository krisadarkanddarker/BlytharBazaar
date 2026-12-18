'use client';

import React, { useEffect, useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Header from '../components/Header';
import Loader from '../components/Loader';
import LoadError from '../components/LoadError';
import { getCachedItem, fetchItem, subscribeCache, getCachedSales, fetchSales } from '../lib/itemCache';
import { isScrolling, onScrollStart } from '../lib/scrollState';
import { KEY_ITEMS, TERMS, TERM_REGEX, TERM_CLASS } from '../lib/chatTerms';
import { getVerifiedNames } from '../lib/verifiedNames';
import { nameClass } from '../lib/names';

function Sparkline({ data }: { data: { price: number; at: number }[] }) {
  if (data.length < 2) return null;
  const W = 200, H = 36;
  const prices = data.map(d => d.price);
  const min = Math.min(...prices), max = Math.max(...prices);
  const span = max - min || 1;
  const pts = data.map((d, i) => `${(i / (data.length - 1)) * W},${H - 4 - ((d.price - min) / span) * (H - 8)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-9 mt-1">
      <polyline points={pts} fill="none" stroke="#38bdf8" strokeWidth="1.5" />
      <circle cx={pts.split(' ').pop()!.split(',')[0]} cy={pts.split(' ').pop()!.split(',')[1]} r="2.5" fill="#facc15" />
    </svg>
  );
}

interface ChatItem {
  item_id: string;
  archetype: string;
  instance_id: string;
  primary_attributes: Array<{ attribute: string; value: number }>;
  secondary_attributes: Array<{ attribute: string; value: number }>;
  sockets: string[];
}

interface ChatMessage {
  id: number;
  sender_id: number;
  sender: string;
  message: string;
  items: ChatItem[];
  timestamp: string;
}

const stripP = (s: string) => String(s).replace(/^(primary_|secondary_|effect_)/, '');


const RARITY_FROM_SUFFIX: Record<string, string> = {
  '1001': 'poor', '2001': 'common', '3001': 'uncommon', '4001': 'rare',
  '5001': 'epic', '6001': 'legendary', '7001': 'unique', '8001': 'artifact',
};

function priceCheckUrl(item: ChatItem) {
  const p = new URLSearchParams();
  p.set('item', item.archetype || item.item_id.replace(/_\d+$/, ''));
  const suffix = item.item_id.match(/_(\d+)$/)?.[1];
  if (suffix && RARITY_FROM_SUFFIX[suffix]) p.set('rarity', RARITY_FROM_SUFFIX[suffix]);
  for (const attr of item.secondary_attributes || []) {
    const slug = attr.attribute.replace(/^(effect_|secondary_)/, '');
    p.set(slug, String(attr.value));
  }
  return `/item-check?${p}`;
}

function formatItemName(item: ChatItem) {
  // Fall back to archetype-derived name
  return item.archetype.replace(/^id\.item\./, '').replace(/_\d+$/, '').replace(/_/g, ' ');
}

export default function TradeChat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [, forceRender] = useState(0);
  const [tip, setTip] = useState<{ x: number; y: number; item?: ChatItem; term?: { abbr: string; meaning: string } } | null>(null);
  const [verified, setVerified] = useState<{ names: Set<string>; users: Map<string, string> }>({ names: new Set(), users: new Map() });
  useEffect(() => { getVerifiedNames().then(setVerified); }, []);
  useEffect(() => onScrollStart(() => setTip(null)), []);
  const seenIds = useRef<Set<number>>(new Set());
  const [newIds, setNewIds] = useState<Set<number>>(new Set());
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const copyMessage = (msg: ChatMessage) => {
    const text = `${msg.sender}: ${msg.message}`;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId(c => (c === msg.id ? null : c)), 1500);
  };
  // Re-render when the shared cache populates
  useEffect(() => subscribeCache(() => forceRender(n => n + 1)), []);
  const itemInfo = (id: string) => getCachedItem(id);
  const feedRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  const getItemName = (item: ChatItem) => {
    return itemInfo(item.item_id)?.name || formatItemName(item);
  };

  const getItemRarityColor = (item: ChatItem) => {
    const rarity = itemInfo(item.item_id)?.rarity?.toLowerCase();
    const colors: Record<string, string> = {
      poor: 'text-gray-500 hover:text-gray-400',
      common: 'text-gray-300 hover:text-gray-200',
      uncommon: 'text-green-400 hover:text-green-300',
      rare: 'text-blue-400 hover:text-blue-300',
      epic: 'text-purple-400 hover:text-purple-300',
      legendary: 'text-orange-400 hover:text-orange-300',
      unique: 'text-yellow-300 hover:text-yellow-200',
      artifact: 'text-red-400 hover:text-red-300',
    };
    return colors[rarity || ''] || 'text-sky-300 hover:text-sky-200';
  };

  const fetchChat = async (initial = false) => {
    try {
      const response = await fetch('/api/ddb/v2/trades/chat?limit=25&locale=en');

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const data = await response.json();
      const body: ChatMessage[] = data.body || [];
      // Flag messages not seen before so they flash in
      if (!initial && body.length) {
        const fresh = new Set(body.filter(m => !seenIds.current.has(m.id)).map(m => m.id));
        if (fresh.size) {
          setNewIds(fresh);
          setTimeout(() => setNewIds(new Set()), 1200);
        }
      }
      body.forEach(m => seenIds.current.add(m.id));
      setMessages(body);
      setLastRefresh(new Date());
      // Fetch real names for all attached items (artifacts resolve to their proper names)
      for (const msg of body) {
        for (const item of msg.items || []) {
          if (!itemInfo(item.item_id)) fetchItem(item.item_id);
        }
      }
      if (initial) setLoading(false);
    } catch (err) {
      if (initial) {
        setError(err instanceof Error ? err.message : 'Failed to fetch trade chat');
        setLoading(false);
      } else {
        console.error('Chat refresh failed:', err);
      }
    }
  };

  useEffect(() => {
    fetchChat(true);
    const interval = setInterval(() => { if (!document.hidden) fetchChat(false); }, 15000);
    return () => clearInterval(interval);
  }, []);

  const formatTime = (ts: string) => {
    const date = new Date(ts);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };

  // Plain text between bracketed items: highlight trade shorthand (SK, GK, FK,
  // WTB, WTS, WTT, BiS, LFG, with an optional leading count like "2SK"). Hovering
  // shows what it means; keys also show the item card and link to Item Check.
  const renderPlain = (text: string, keyBase: string): React.ReactNode[] => {
    const out: React.ReactNode[] = [];
    let last = 0;
    let n = 0;
    for (const m of text.matchAll(TERM_REGEX)) {
      const idx = m.index ?? 0;
      if (idx > last) out.push(text.slice(last, idx));
      const abbr = m[2].toLowerCase();
      const term = { abbr: abbr.toUpperCase(), meaning: TERMS[abbr] };
      const itemId = KEY_ITEMS[abbr];
      const keyItem: ChatItem | undefined = itemId
        ? { item_id: itemId, archetype: itemId, instance_id: '', primary_attributes: [], secondary_attributes: [], sockets: [] }
        : undefined;
      out.push(
        <span
          key={`${keyBase}-t-${n++}`}
          className={`${TERM_CLASS} ${keyItem ? 'cursor-pointer' : ''}`}
          onClick={keyItem ? (e) => { e.stopPropagation(); router.push(priceCheckUrl(keyItem)); } : undefined}
          onMouseEnter={(e) => {
            if (isScrolling()) return;
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            if (keyItem) { fetchItem(keyItem.item_id); fetchSales(keyItem.item_id); }
            setTip({ x: rect.left, y: rect.top, item: keyItem, term });
          }}
          onMouseLeave={() => setTip(null)}
        >
          {m[0]}
        </span>
      );
      last = idx + m[0].length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  };

  // Render the message, turning each bracketed item mention into a hoverable
  // tooltip link showing the item's real name and rolled stats.
  const renderMessage = (msg: ChatMessage) => {
    const items = msg.items || [];
    let itemIndex = 0;
    const parts: React.ReactNode[] = [];
    const regex = /\[([^\]]+)\]/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(msg.message)) !== null) {
      if (match.index > lastIndex) {
        parts.push(...renderPlain(msg.message.slice(lastIndex, match.index), `${msg.id}-a${itemIndex}`));
      }
      const item = itemIndex < items.length ? items[itemIndex] : null;
      itemIndex++;
      if (item) {
        parts.push(
          <a
            key={`${msg.id}-item-${itemIndex}`}
            href={priceCheckUrl(item)}
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); router.push(priceCheckUrl(item)); }}
            onMouseEnter={(e) => {
              if (isScrolling()) return;
              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
              fetchSales(item.item_id);
              setTip({ x: rect.left, y: rect.top, item });
            }}
            onMouseLeave={() => setTip(null)}
            className={`${getItemRarityColor(item)} cursor-pointer capitalize font-bold`}
          >
            [{getItemName(item)}]
          </a>
        );
      } else {
        parts.push(match[0]);
      }
      lastIndex = match.index + match[0].length;
    }
    if (lastIndex < msg.message.length) {
      parts.push(...renderPlain(msg.message.slice(lastIndex), `${msg.id}-z`));
    }
    return parts;
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <Loader size={48} />
          <p className="text-[#d4b45f] mt-3">Loading trade chat...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen p-8 relative">
        <div className="max-w-[1600px] mx-auto relative z-10">
          <Header />
          <LoadError message={error} onRetry={() => fetchChat(true)} />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen p-8 relative">

      <div className="max-w-[1600px] mx-auto relative z-10">
        <Header />
        <header className="mb-8 flex flex-wrap items-end justify-between gap-4 max-w-[1200px] mx-auto">
          <div>
            <h1 className="text-4xl md:text-5xl font-bold text-[#f3ecd0]" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif", textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>Live Trade Chat</h1>
            <p className="mt-2 text-[#aebcb1]" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>
              What players are buying and selling right now. Tap an item to price-check it.
            </p>
          </div>
          <div className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#0f1d15]/90 border border-green-400/35 text-green-400 text-sm font-semibold">
            <span className="w-2 h-2 rounded-full bg-green-400" />
            Live{lastRefresh && <span className="text-white/40 font-normal">· updated {lastRefresh.toLocaleTimeString()}</span>}
          </div>
        </header>

        <div ref={feedRef} className="max-w-[1200px] mx-auto bb-panel rounded-2xl shadow-2xl divide-y divide-white/10">
          {messages.length === 0 && (
            <div className="text-center py-12">
              <p className="text-[#d4b45f]">No trade messages</p>
            </div>
          )}
          {messages.map((msg) => {
            const vkey = (msg.sender || '').toLowerCase();
            const isVerified = verified.names.has(vkey);
            const profileId = verified.users.get(vkey);
            return (
            <div key={msg.id} className={`flex gap-3.5 px-5 py-4 hover:bg-white/5 transition-colors ${newIds.has(msg.id) ? 'msg-new' : ''}`}>
              <div className="flex-none w-10 h-10 rounded-full bg-[#1b3326] text-[#e6c65a] flex items-center justify-center font-bold">
                {(msg.sender || '?').charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-3 mb-1">
                  {profileId ? (
                    <a href={`/rooms/u/${profileId}`} className={`font-semibold text-sm hover:underline ${isVerified ? 'text-green-400' : 'text-[#ecefe9]'} ${nameClass(msg.sender)}`}>{msg.sender}</a>
                  ) : (
                    <span className={`font-semibold text-sm ${isVerified ? 'text-green-400' : 'text-[#ecefe9]'} ${nameClass(msg.sender)}`}>{msg.sender}</span>
                  )}
                  {isVerified && (
                    <span className="text-green-400 text-xs font-bold" title="Verified character">✓ Verified</span>
                  )}
                  <span className="text-[#9fb0a3] text-xs">{formatTime(msg.timestamp)}</span>
                  <button
                    onClick={() => copyMessage(msg)}
                    title="Copy message"
                    className={`text-[10px] px-1.5 py-0.5 rounded border transition-colors ${copiedId === msg.id ? 'text-green-300 border-green-400/40' : 'text-white/30 border-white/10 hover:text-white/70 hover:border-white/30'}`}
                  >
                    {copiedId === msg.id ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="text-white/90 whitespace-pre-wrap">{renderMessage(msg)}</p>
              </div>
            </div>
            );
          })}
        </div>
      </div>

      {/* Custom item tooltip — replaces DarkerDB tooltips */}
      {tip && !tip.item && tip.term && (
        <div
          className="fixed z-[9999] bg-[#14181f] border border-white/20 rounded px-3 py-2 shadow-2xl w-60 pointer-events-none text-center animate-[tooltipFade_0.15s_ease-out]"
          style={{ left: tip.x, top: tip.y - 8, transform: 'translateY(-100%)' }}
        >
          <p className="font-bold text-[#e6c65a]">{tip.term.abbr}</p>
          <p className="text-xs text-white/80">{tip.term.meaning}</p>
        </div>
      )}
      {tip && tip.item && (() => {
        const it = tip.item;
        const info = itemInfo(it.item_id);
        const primarySlugs = new Set((info?.primary_attributes || []).map((a: any) => stripP(a.attribute)));
        const primaries = (it.primary_attributes || []).filter(a => primarySlugs.size === 0 || primarySlugs.has(stripP(a.attribute)));
        const secondaries = it.secondary_attributes || [];
        const fmtV = (v: number) => `${v > 0 ? '+' : ''}${v}`;
        return (
          <div
            className="fixed z-[9999] bg-[#14181f] border border-white/20 rounded px-3 py-2 shadow-2xl w-60 pointer-events-none text-center animate-[tooltipFade_0.15s_ease-out]"
            style={{ left: tip.x, top: tip.y - 8, transform: 'translateY(-100%)' }}
          >
            {tip.term && <p className="text-[10px] uppercase tracking-wide text-[#e6c65a]/80 mb-0.5">{tip.term.abbr} = {tip.term.meaning.split('. ')[0]}</p>}
            <p className={`font-bold capitalize ${getItemRarityColor(it).split(' ')[0] || 'text-white'}`}>
              {getItemName(it)}
            </p>
            {info?.flavor && <p className="text-white/40 text-[10px] italic leading-tight mb-0.5">({info.flavor})</p>}
            {info?.effect && <p className="text-amber-200/90 text-[10px] leading-tight mb-0.5">{info.effect}</p>}
            {primaries.map((a, i) => (
              <p key={`p${i}`} className="text-xs text-white capitalize">{fmtV(a.value)} {stripP(a.attribute).replace(/_/g, ' ')}</p>
            ))}
            {secondaries.map((a, i) => (
              <p key={`s${i}`} className="text-xs text-[#d4b45f] capitalize">{fmtV(a.value)} {stripP(a.attribute).replace(/_/g, ' ')}</p>
            ))}
            {(() => {
              const sales = getCachedSales(it.item_id);
              return sales && sales.length >= 2 ? (
                <>
                  <p className="text-white/40 text-[10px] mt-1">{sales.length} recent sales</p>
                  <Sparkline data={sales} />
                </>
              ) : null;
            })()}
          </div>
        );
      })()}
    </div>
  );
}
