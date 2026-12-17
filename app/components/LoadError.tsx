import React from 'react';

// Themed "failed to load" screen — dark dungeon panel, gold trim, retry button.
export default function LoadError({ message, onRetry, compact = false }: { message?: string | null; onRetry?: () => void; compact?: boolean }) {
  return (
    <div className={`flex flex-col items-center justify-center text-center ${compact ? 'py-10 px-4' : 'min-h-[50vh] px-6'}`}>
      <div className={`rounded-2xl border border-[#e6c65a]/30 bg-[#0f1d15]/95 shadow-2xl ${compact ? 'px-6 py-8 max-w-md' : 'px-10 py-14 max-w-lg'}`}>
        <div className="text-5xl mb-4" aria-hidden="true">⚔️</div>
        <h2 className="text-2xl font-bold text-[#f3ecd0] mb-2" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif", textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>
          The dungeon gate is sealed
        </h2>
        <p className="text-[#aebcb1] text-sm mb-1">{message || 'Something failed to load.'}</p>
        <p className="text-white/40 text-xs mb-6">The trail went cold — try again, or come back in a moment.</p>
        {onRetry && (
          <button
            onClick={onRetry}
            className="px-6 py-2.5 rounded-lg border border-[#e6c65a]/50 bg-[#e6c65a]/10 text-[#e6c65a] font-bold text-sm hover:bg-[#e6c65a]/20 transition-colors"
          >
            Try again
          </button>
        )}
      </div>
    </div>
  );
}
