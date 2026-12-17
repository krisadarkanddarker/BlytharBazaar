export default function Footer() {
  return (
    <footer className="relative z-[1] text-center" style={{ marginTop: '-10rem' }}>
      {/* Tall fade — overlaps the page content, dissolving it into black */}
      <div
        className="h-40 pointer-events-none"
        style={{ background: 'linear-gradient(to bottom, transparent, #000)' }}
      />
      <div className="pb-8 pt-2" style={{ background: '#000' }}>
        <div className="max-w-[900px] mx-auto px-4">
          <div className="flex items-center justify-center gap-4 mb-5">
            <a
              href="mailto:krisadarkanddarker@gmail.com"
              className="text-[#d4b45f] hover:text-[#f5d670] text-sm font-bold uppercase tracking-wider transition-colors"
            >
              Contact
            </a>
            <span className="text-white/20">|</span>
            <a
              href="/changelog"
              className="text-[#d4b45f] hover:text-[#f5d670] text-sm font-bold uppercase tracking-wider transition-colors"
            >
              Patch Notes
            </a>
            <span className="text-white/20">|</span>
            <a
              href="https://discord.gg/w4uUhQK3w8"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#d4b45f] hover:text-[#f5d670] text-sm font-bold uppercase tracking-wider transition-colors"
            >
              Discord
            </a>
          </div>
          <p className="text-white/30 text-[11px] leading-relaxed">
            Blythar Bazaar is a fan-made website created by the community and is in no way affiliated with or endorsed by
            IRONMACE, the creators of the video game Dark and Darker. All intellectual property, including but not limited
            to game assets, names, logos, fonts, and trademarks, belong solely to IRONMACE. Blythar Bazaar claims no
            ownership over any content associated with Dark and Darker and fully credits IRONMACE for their incredible
            work. This website is intended for informational and community purposes only and is not an official source
            for Dark and Darker.
          </p>
          <p className="text-white/30 text-[11px] leading-relaxed mt-2">
            IRONMACE ™ and Dark and Darker ™ are trademarks of IRONMACE in the U.S. and/or other countries.
          </p>
          <p className="text-white/30 text-[11px] leading-relaxed mt-2">
            Certain assets and content used on this website are © IRONMACE. All rights reserved. Market data provided
            by <a href="https://darkerdb.com" target="_blank" rel="noopener noreferrer" className="text-[#d4b45f]/60 hover:text-[#d4b45f] underline underline-offset-2">DarkerDB</a>.
          </p>
        </div>
      </div>
    </footer>
  );
}
