import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import confetti from 'canvas-confetti';
import { Sparkles, Music2, Mic2, Disc3 } from 'lucide-react';
import type { PublicTrackView, RoundAward } from '@shared/types';

interface AnswerRevealOverlayProps {
  event: RoundAward | null;
  track: PublicTrackView | null;
  visible: boolean;
  onDismiss: () => void;
}

export const AnswerRevealOverlay: React.FC<AnswerRevealOverlayProps> = ({
  event,
  track,
  visible,
  onDismiss,
}) => {
  // Fire personalized confetti burst in the winning player's vinyl color + gold!
  useEffect(() => {
    if (!visible || !event || event.type === 'missed') return;

    const primaryColor = event.playerColor || '#f0be52';
    const colors = [primaryColor, '#f0be52', '#fdf9f2', '#ff5a36'];

    const fire = (particleRatio: number, opts: confetti.Options) => {
      confetti({
        origin: { y: 0.62 },
        colors,
        ...opts,
        particleCount: Math.floor((event.type === 'both' ? 140 : 80) * particleRatio),
      });
    };

    fire(0.3, { spread: 50, startVelocity: 50, angle: 60, origin: { x: 0.15, y: 0.7 } });
    fire(0.3, { spread: 50, startVelocity: 50, angle: 120, origin: { x: 0.85, y: 0.7 } });
    if (event.type === 'both') {
      setTimeout(() => {
        fire(0.45, { spread: 100, startVelocity: 45, scalar: 1.15, origin: { x: 0.5, y: 0.55 } });
      }, 180);
    }

    const timer = setTimeout(onDismiss, event.type === 'both' ? 4600 : 3400);
    return () => clearTimeout(timer);
  }, [visible, event?.id]);

  // Also auto-dismiss missed banner
  useEffect(() => {
    if (!visible || !event || event.type !== 'missed') return;
    const timer = setTimeout(onDismiss, 3600);
    return () => clearTimeout(timer);
  }, [visible, event?.id]);

  if (!event) return null;

  const isMissed = event.type === 'missed';
  const accent = event.playerColor || '#f0be52';

  const badgeText =
    event.type === 'both'
      ? `DOUBLÉ PARFAIT ! +${event.pointsAwarded} PTS`
      : event.type === 'artist'
        ? `ARTISTE TROUVÉ ! +${event.pointsAwarded} PT${event.pointsAwarded > 1 ? 'S' : ''}`
        : event.type === 'title'
          ? `TITRE TROUVÉ ! +${event.pointsAwarded} PT${event.pointsAwarded > 1 ? 'S' : ''}`
          : 'PERSONNE N’A TROUVÉ !';

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key={event.id}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onDismiss}
          className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-vinyl-950/70 backdrop-blur-md cursor-pointer"
        >
          {/* Expanding shockwave rings in player's color */}
          {!isMissed && (
            <>
              <motion.div
                initial={{ scale: 0.3, opacity: 0.85 }}
                animate={{ scale: 2.3, opacity: 0 }}
                transition={{ duration: 1.2, ease: 'easeOut' }}
                className="absolute w-72 h-72 rounded-full border-4 pointer-events-none"
                style={{ borderColor: accent }}
              />
              <motion.div
                initial={{ scale: 0.2, opacity: 0.7 }}
                animate={{ scale: 1.9, opacity: 0 }}
                transition={{ duration: 1.0, delay: 0.12, ease: 'easeOut' }}
                className="absolute w-72 h-72 rounded-full border-2 border-brass-300 pointer-events-none"
              />
            </>
          )}

          {/* Main Celebration Card */}
          <motion.div
            initial={{ scale: 0.65, y: 40, rotate: -3 }}
            animate={{ scale: 1, y: 0, rotate: 0 }}
            exit={{ scale: 0.85, y: -30, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 240, damping: 20 }}
            className="relative max-w-2xl w-full rounded-[2rem] p-7 sm:p-9 jukebox-card text-center overflow-hidden"
            style={{
              borderColor: isMissed ? 'rgba(203,179,144,0.3)' : accent,
              boxShadow: isMissed
                ? '0 24px 60px rgba(0,0,0,0.8)'
                : `0 0 80px ${accent}55, 0 24px 60px rgba(0,0,0,0.85)`,
            }}
          >
            {/* Top color ribbon */}
            <div
              className="absolute top-0 left-0 right-0 h-2"
              style={{
                background: isMissed
                  ? 'linear-gradient(90deg, #524338, #8c7563, #524338)'
                  : `linear-gradient(90deg, transparent, ${accent}, #f0be52, ${accent}, transparent)`,
              }}
            />

            {/* Badge */}
            <motion.div
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.1 }}
              className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full font-mono text-xs sm:text-sm font-extrabold tracking-widest uppercase mb-5"
              style={{
                backgroundColor: isMissed ? 'rgba(203,179,144,0.15)' : `${accent}28`,
                color: isMissed ? '#cbb390' : accent,
                border: `1px solid ${isMissed ? 'rgba(203,179,144,0.3)' : accent}`,
              }}
            >
              {event.type === 'both' && <Sparkles className="w-4 h-4" />}
              {event.type === 'artist' && <Mic2 className="w-4 h-4" />}
              {event.type === 'title' && <Music2 className="w-4 h-4" />}
              {isMissed && <Disc3 className="w-4 h-4" />}
              {badgeText}
            </motion.div>

            {/* Winning Player Spotlight */}
            {!isMissed && event.playerName && (
              <motion.div
                initial={{ y: 18, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ delay: 0.14 }}
                className="flex flex-col items-center mb-6"
              >
                <div
                  className="w-20 h-20 sm:w-24 sm:h-24 rounded-full flex items-center justify-center text-4xl sm:text-5xl shadow-2xl border-4 border-vinyl-950 mb-3"
                  style={{
                    background: `radial-gradient(circle at 30% 30%, ${accent}, #16100c 140%)`,
                    boxShadow: `0 0 36px ${accent}80`,
                  }}
                >
                  {event.playerAvatar || '💿'}
                </div>
                <h2 className="font-display text-4xl sm:text-5xl font-black text-cream-50 tracking-tight">
                  Bravo <span style={{ color: accent }}>{event.playerName}</span> !
                </h2>
              </motion.div>
            )}

            {isMissed && (
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-cream-200 mb-5">
                C’était pourtant un classique !
              </h2>
            )}

            {/* Revealed Song Answer Box */}
            <motion.div
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.22 }}
              className="flex flex-col sm:flex-row items-center justify-center gap-5 bg-vinyl-950/80 rounded-2xl p-4 sm:p-5 border border-brass-400/25"
            >
              {track?.artworkUrl && (
                <img
                  src={track.artworkUrl}
                  alt={track.title || 'Pochette'}
                  className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl object-cover shadow-xl border border-brass-400/40 shrink-0"
                />
              )}
              <div className="text-center sm:text-left min-w-0">
                {(event.type === 'artist' || event.type === 'both' || isMissed || track?.artist) && (
                  <p className="text-xs font-mono uppercase tracking-widest text-brass-300/80">
                    Artiste
                  </p>
                )}
                {track?.artist && (
                  <p className="font-display text-2xl sm:text-3xl font-extrabold text-cream-50 leading-tight">
                    {track.artist}
                  </p>
                )}

                {track?.title && (
                  <div className="mt-2">
                    <p className="text-xs font-mono uppercase tracking-widest text-jukebox-coral/90">
                      Titre
                    </p>
                    <p className="text-xl sm:text-2xl font-bold text-cream-100 leading-tight">
                      « {track.title} »
                    </p>
                  </div>
                )}

                {track?.year && (
                  <p className="mt-2 font-mono text-xs text-cream-300/70">
                    Sorti en {track.year}
                    {track.targetReason ? ` • ${track.targetReason}` : ''}
                  </p>
                )}
              </div>
            </motion.div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
