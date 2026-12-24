import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Disc3, Sparkles, Calendar, Music2 } from 'lucide-react';
import { DECADES, GENRES, type PublicTrackView } from '@shared/types';

interface VinylTurntableProps {
  isPlaying: boolean;
  revealed: boolean;
  track: PublicTrackView | null;
  progress: number; // 0..1
  currentTime: number;
  duration: number;
  artistWinnerName?: string;
  artistWinnerColor?: string;
  titleWinnerName?: string;
  titleWinnerColor?: string;
  accentColor?: string;
}

export const VinylTurntable: React.FC<VinylTurntableProps> = ({
  isPlaying,
  revealed,
  track,
  progress,
  currentTime,
  duration,
  artistWinnerName,
  artistWinnerColor,
  titleWinnerName,
  titleWinnerColor,
  accentColor = '#f0be52',
}) => {
  const decadeLabel = track?.decade
    ? DECADES.find((d) => d.id === track.decade)?.label
    : null;
  const genreMeta = track?.genre
    ? GENRES.find((g) => g.id === track.genre)
    : null;

  const formatTime = (s: number) => {
    const sec = Math.max(0, Math.floor(s));
    return `0:${sec < 10 ? '0' : ''}${sec}`;
  };

  return (
    <div className="relative flex flex-col items-center justify-center w-full">
      {/* Turntable Plinth + Sleeve Reveal */}
      <div className="relative flex items-center justify-center">
        {/* Ambient spotlight glow behind turntable */}
        <motion.div
          animate={{
            scale: isPlaying ? [1, 1.08, 1] : 0.96,
            opacity: isPlaying ? 0.5 : 0.2,
          }}
          transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute -inset-8 rounded-full blur-3xl pointer-events-none"
          style={{
            background: `radial-gradient(circle, ${accentColor}55 0%, transparent 70%)`,
          }}
        />

        {/* Sleeve sliding out on reveal */}
        <AnimatePresence>
          {revealed && track?.artworkUrl && (
            <motion.div
              initial={{ x: 0, opacity: 0, scale: 0.85, rotate: -6 }}
              animate={{ x: -135, opacity: 1, scale: 1, rotate: -4 }}
              exit={{ x: 0, opacity: 0, scale: 0.85 }}
              transition={{ type: 'spring', stiffness: 120, damping: 16 }}
              className="hidden xl:block absolute z-20 w-64 h-64 rounded-xl overflow-hidden shadow-[0_24px_50px_rgba(0,0,0,0.85)] border-2 border-brass-400/50"
            >
              <img
                src={track.artworkUrl}
                alt={track.title || 'Pochette'}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-tr from-black/30 via-transparent to-white/15 pointer-events-none" />
              <div className="absolute bottom-2 left-2 right-2 px-2.5 py-1 rounded bg-black/75 backdrop-blur-sm text-xs font-mono text-brass-300 truncate">
                {track.year ? `${track.year} • ` : ''}
                {track.album || track.title}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Turntable Platter */}
        <motion.div
          animate={{ x: revealed && track?.artworkUrl ? 65 : 0 }}
          transition={{ type: 'spring', stiffness: 120, damping: 18 }}
          className="relative z-10 p-5 sm:p-7 rounded-[2rem] jukebox-card"
        >
          {/* Decorative corner brass screws */}
          <div className="absolute top-3.5 left-3.5 w-2.5 h-2.5 rounded-full bg-brass-500/50 shadow-inner" />
          <div className="absolute top-3.5 right-3.5 w-2.5 h-2.5 rounded-full bg-brass-500/50 shadow-inner" />
          <div className="absolute bottom-3.5 left-3.5 w-2.5 h-2.5 rounded-full bg-brass-500/50 shadow-inner" />
          <div className="absolute bottom-3.5 right-3.5 w-2.5 h-2.5 rounded-full bg-brass-500/50 shadow-inner" />

          <div className="relative w-64 h-64 sm:w-80 sm:h-80 md:w-[22rem] md:h-[22rem] rounded-full flex items-center justify-center bg-vinyl-950/90 border border-brass-400/20 shadow-inner">
            {/* Spinning Vinyl Disc */}
            <div
              className={`relative w-[92%] h-[92%] rounded-full vinyl-grooves flex items-center justify-center ${
                isPlaying ? 'spin-vinyl' : 'spin-vinyl-paused'
              }`}
            >
              {/* Specular reflection */}
              <div className="absolute inset-0 rounded-full vinyl-sheen pointer-events-none" />
              {/* Subtle outer groove rings */}
              <div className="absolute inset-4 rounded-full border border-white/5 pointer-events-none" />
              <div className="absolute inset-10 rounded-full border border-white/5 pointer-events-none" />
              <div className="absolute inset-16 rounded-full border border-white/5 pointer-events-none" />

              {/* Center Vinyl Label */}
              <div
                className="relative w-28 h-28 sm:w-36 sm:h-36 rounded-full overflow-hidden flex items-center justify-center border-4 border-vinyl-950 shadow-lg"
                style={{
                  background:
                    revealed && track?.artworkUrl
                      ? '#16100c'
                      : `radial-gradient(circle at 30% 30%, ${accentColor}, #b07414 85%)`,
                }}
              >
                {revealed && track?.artworkUrl ? (
                  <img
                    src={track.artworkUrl}
                    alt="Label"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center text-vinyl-950 select-none">
                    <span className="font-mono text-[10px] tracking-[0.22em] uppercase font-bold opacity-80">
                      33⅓ RPM
                    </span>
                    <span className="font-display text-4xl sm:text-5xl font-black leading-none mt-0.5">
                      ?
                    </span>
                    <span className="font-mono text-[9px] tracking-widest uppercase font-semibold opacity-75 mt-1">
                      STEREO
                    </span>
                  </div>
                )}

                {/* Spindle hole */}
                <div className="absolute w-3.5 h-3.5 rounded-full bg-vinyl-950 border border-brass-300/60 shadow-inner" />
              </div>
            </div>

            {/* Articulated Tonearm */}
            <motion.div
              animate={{ rotate: isPlaying ? 26 : 0 }}
              transition={{ type: 'spring', stiffness: 70, damping: 14 }}
              style={{ transformOrigin: '80% 18%' }}
              className="absolute -top-2 -right-3 w-28 h-56 pointer-events-none z-30"
            >
              {/* Pivot base */}
              <div className="absolute top-4 right-3 w-11 h-11 rounded-full bg-gradient-to-br from-brass-300 via-brass-500 to-vinyl-900 border-2 border-brass-300/60 shadow-xl flex items-center justify-center">
                <div className="w-4 h-4 rounded-full bg-vinyl-950 border border-brass-400/50" />
              </div>
              {/* Arm rod */}
              <div className="absolute top-12 right-7 w-2 h-36 bg-gradient-to-b from-brass-300 via-brass-400 to-brass-600 rounded-full shadow-lg origin-top rotate-[18deg]" />
              {/* Cartridge head */}
              <div className="absolute bottom-8 left-4 w-5 h-8 bg-vinyl-800 border border-brass-400/80 rounded-sm rotate-[30deg] shadow-md">
                <div className="w-full h-1.5 bg-jukebox-coral rounded-t-sm" />
              </div>
            </motion.div>

            {/* Strobe LED indicator */}
            <div className="absolute bottom-3 left-5 flex items-center gap-1.5">
              <span
                className={`w-2.5 h-2.5 rounded-full transition-colors ${
                  isPlaying
                    ? 'bg-jukebox-coral shadow-[0_0_10px_#ff5a36]'
                    : 'bg-brass-500/30'
                }`}
              />
              <span className="font-mono text-[10px] uppercase tracking-widest text-cream-300/70">
                {isPlaying ? 'ON AIR' : 'PAUSE'}
              </span>
            </div>
          </div>

          {/* Vintage Radio Progress Dial & Mini Equalizer */}
          <div className="mt-5 w-full">
            <div className="flex items-center justify-between text-xs font-mono text-cream-300/80 mb-1.5">
              <span className="flex items-center gap-1.5">
                <Disc3 className={`w-3.5 h-3.5 text-brass-400 ${isPlaying ? 'animate-spin' : ''}`} />
                {formatTime(currentTime)}
              </span>

              {/* Animated retro EQ bars */}
              <div className="flex items-end gap-1 h-4">
                {[0.5, 0.9, 0.65, 1, 0.75, 0.85, 0.55].map((h, i) => (
                  <motion.div
                    key={i}
                    animate={
                      isPlaying
                        ? { scaleY: [0.25, h, 0.35, h * 0.85, 0.25] }
                        : { scaleY: 0.2 }
                    }
                    transition={{
                      duration: 0.65 + i * 0.08,
                      repeat: Infinity,
                      ease: 'easeInOut',
                    }}
                    style={{ transformOrigin: 'bottom' }}
                    className="w-1 h-4 rounded-full bg-gradient-to-t from-brass-600 via-brass-400 to-jukebox-coral"
                  />
                ))}
              </div>

              <span>{formatTime(duration || 30)}</span>
            </div>

            <div className="relative h-2.5 rounded-full bg-vinyl-950 border border-brass-400/25 overflow-hidden">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-brass-500 via-brass-300 to-jukebox-coral"
                style={{ width: `${Math.min(100, Math.max(0, progress * 100))}%` }}
                transition={{ ease: 'linear', duration: 0.12 }}
              />
            </div>
          </div>
        </motion.div>
      </div>

      {/* Hints & Mystery / Revealed Track Cards */}
      <div className="mt-6 w-full max-w-2xl space-y-3">
        {/* Hint pills (Decade / Genre) */}
        <AnimatePresence>
          {(decadeLabel || genreMeta) && !revealed && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="flex flex-wrap items-center justify-center gap-2.5"
            >
              {decadeLabel && (
                <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-brass-500/20 border border-brass-400/40 text-brass-300 text-sm font-semibold">
                  <Calendar className="w-4 h-4" />
                  Indice : {decadeLabel}
                </span>
              )}
              {genreMeta && (
                <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-jukebox-mint/15 border border-jukebox-mint/40 text-jukebox-mint text-sm font-semibold">
                  <Sparkles className="w-4 h-4" />
                  Style : {genreMeta.emoji} {genreMeta.shortLabel}
                </span>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Two Slot Cards: Artist + Title */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {/* ARTIST SLOT */}
          <motion.div
            layout
            className={`rounded-2xl p-4 border transition-all ${
              track?.artist
                ? 'bg-gradient-to-br from-brass-500/20 to-vinyl-800/90 border-brass-400/60 shadow-[0_0_30px_rgba(240,190,82,0.18)]'
                : 'bg-vinyl-900/75 border-brass-400/15'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-mono uppercase tracking-widest text-cream-300/70 mb-1.5">
              <span>🎤 Artiste</span>
              {artistWinnerName && (
                <span
                  className="px-2 py-0.5 rounded-full text-[11px] font-bold text-vinyl-950"
                  style={{ backgroundColor: artistWinnerColor || '#f0be52' }}
                >
                  {artistWinnerName}
                </span>
              )}
            </div>
            <AnimatePresence mode="wait">
              {track?.artist ? (
                <motion.p
                  key="artist-shown"
                  initial={{ opacity: 0, y: 10, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  className="font-display text-xl sm:text-2xl font-bold text-cream-50 truncate"
                >
                  {track.artist}
                </motion.p>
              ) : (
                <motion.p
                  key="artist-hidden"
                  className="font-mono text-lg text-cream-300/35 tracking-[0.3em]"
                >
                  • • • • • •
                </motion.p>
              )}
            </AnimatePresence>
          </motion.div>

          {/* TITLE SLOT */}
          <motion.div
            layout
            className={`rounded-2xl p-4 border transition-all ${
              track?.title
                ? 'bg-gradient-to-br from-jukebox-coral/20 to-vinyl-800/90 border-jukebox-coral/60 shadow-[0_0_30px_rgba(255,90,54,0.18)]'
                : 'bg-vinyl-900/75 border-brass-400/15'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-mono uppercase tracking-widest text-cream-300/70 mb-1.5">
              <span className="flex items-center gap-1">
                <Music2 className="w-3.5 h-3.5" /> Titre
              </span>
              {titleWinnerName && (
                <span
                  className="px-2 py-0.5 rounded-full text-[11px] font-bold text-vinyl-950"
                  style={{ backgroundColor: titleWinnerColor || '#ff5a36' }}
                >
                  {titleWinnerName}
                </span>
              )}
            </div>
            <AnimatePresence mode="wait">
              {track?.title ? (
                <motion.p
                  key="title-shown"
                  initial={{ opacity: 0, y: 10, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  className="font-display text-xl sm:text-2xl font-bold text-cream-50 truncate"
                >
                  {track.title}
                </motion.p>
              ) : (
                <motion.p
                  key="title-hidden"
                  className="font-mono text-lg text-cream-300/35 tracking-[0.3em]"
                >
                  • • • • • •
                </motion.p>
              )}
            </AnimatePresence>
          </motion.div>
        </div>

        {/* Target reason badge once revealed */}
        <AnimatePresence>
          {revealed && track?.targetReason && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex items-center justify-center gap-2 text-xs sm:text-sm text-cream-200/80 pt-1"
            >
              <span className="px-3 py-1 rounded-full bg-vinyl-800/90 border border-brass-400/25">
                🎯 Ciblé pour : <strong className="text-brass-300">{track.targetReason}</strong>
                {track.year ? ` (${track.year})` : ''}
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
