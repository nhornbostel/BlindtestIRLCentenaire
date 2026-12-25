import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import QRCode from 'qrcode';
import {
  Disc3,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
  Users,
  Wifi,
  Sparkles,
  ExternalLink,
} from 'lucide-react';
import { GENRES, DECADES, type MainScreenState } from '@shared/types';
import { getSocket } from '../lib/socket';
import { retroSfx } from '../lib/sfx';
import { VinylTurntable } from '../components/VinylTurntable';
import { Scoreboard } from '../components/Scoreboard';
import { AnswerRevealOverlay } from '../components/AnswerRevealOverlay';
import { TasteBreakdown } from '../components/TasteBreakdown';
import { PodiumView } from '../components/PodiumView';

interface MainScreenProps {
  code: string;
  onNavigate: (path: string) => void;
}

export const MainScreen: React.FC<MainScreenProps> = ({ code, onNavigate }) => {
  const [state, setState] = useState<MainScreenState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [gmJoinUrl, setGmJoinUrl] = useState<string>('');
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Audio playback tracking
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioProgress, setAudioProgress] = useState(0);
  const [audioTime, setAudioTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(30);
  const lastSeekSeqRef = useRef<number>(-1);
  const lastTrackIdRef = useRef<string | null>(null);

  // Overlay celebration state
  const lastEventIdRef = useRef<string | null>(null);
  const [overlayVisible, setOverlayVisible] = useState(false);
  const [highlightPlayerId, setHighlightPlayerId] = useState<string | null>(null);
  const prevPlayerCountRef = useRef<number>(0);

  // Connect to room as Main Screen
  useEffect(() => {
    const socket = getSocket();

    const join = () => {
      socket.emit(
        'room:join',
        { code, role: 'screen' },
        (res: { ok: boolean; error?: string }) => {
          if (!res.ok) setError(res.error || 'Partie introuvable');
          else setError(null);
        }
      );
    };

    const handleState = (next: MainScreenState) => {
      setState(next);
    };

    socket.on('screen:state', handleState);
    socket.on('connect', join);
    if (socket.connected) join();

    return () => {
      socket.off('screen:state', handleState);
      socket.off('connect', join);
    };
  }, [code]);

  // Generate QR code pointing to GM console (using LAN IP if local so phone on same Wi-Fi works!)
  useEffect(() => {
    const buildUrl = async () => {
      let baseOrigin = window.location.origin;
      try {
        if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
          const res = await fetch('/api/network-info');
          if (res.ok) {
            const info = (await res.json()) as { lanIp: string | null };
            if (info.lanIp) {
              const port = window.location.port ? `:${window.location.port}` : '';
              baseOrigin = `${window.location.protocol}//${info.lanIp}${port}`;
            }
          }
        }
      } catch {
        // Use current origin
      }
      const url = `${baseOrigin}/gm/${code}`;
      setGmJoinUrl(url);
      try {
        const dataUrl = await QRCode.toDataURL(url, {
          width: 240,
          margin: 1,
          color: { dark: '#16100c', light: '#fdf9f2' },
        });
        setQrDataUrl(dataUrl);
      } catch {
        // Ignore
      }
    };
    buildUrl();
  }, [code]);

  // Unlock audio cleanly on first click anywhere
  const unlockAudio = () => {
    if (audioUnlocked) return;
    setAudioUnlocked(true);
    const el = audioRef.current;
    if (el && state?.currentRound?.isPlaying) {
      el.play().catch(() => {});
    }
  };

  // Sync HTMLAudioElement with room state
  useEffect(() => {
    const el = audioRef.current;
    if (!el || !state) return;

    el.volume = state.volume ?? 0.85;

    const round = state.currentRound;
    const track = state.currentTrack;

    if (!round || !track || state.phase !== 'playing') {
      el.pause();
      if (lastTrackIdRef.current !== null) {
        lastTrackIdRef.current = null;
        setAudioProgress(0);
        setAudioTime(0);
      }
      return;
    }

    const trackChanged = lastTrackIdRef.current !== track.id;
    const seekTriggered = lastSeekSeqRef.current !== round.audioSeekSeq;

    if (trackChanged) {
      lastTrackIdRef.current = track.id;
      lastSeekSeqRef.current = round.audioSeekSeq;
      el.src = track.previewUrl;
      el.currentTime = 0;
      setAudioProgress(0);
      setAudioTime(0);
    } else if (seekTriggered) {
      lastSeekSeqRef.current = round.audioSeekSeq;
      el.currentTime = 0;
      setAudioProgress(0);
      setAudioTime(0);
    }

    if (round.isPlaying) {
      el.play()
        .then(() => setAudioUnlocked(true))
        .catch(() => {
          // Browser blocked autoplay before first user gesture
          setAudioUnlocked(false);
        });
    } else {
      el.pause();
    }
  }, [
    state?.phase,
    state?.volume,
    state?.currentTrack?.id,
    state?.currentTrack?.previewUrl,
    state?.currentRound?.isPlaying,
    state?.currentRound?.audioSeekSeq,
  ]);

  // Trigger celebratory overlay & sound effects on new award events
  useEffect(() => {
    const ev = state?.currentRound?.lastEvent;
    if (!ev || ev.id === lastEventIdRef.current) return;
    lastEventIdRef.current = ev.id;

    setOverlayVisible(true);
    if (ev.playerId) {
      setHighlightPlayerId(ev.playerId);
      setTimeout(() => setHighlightPlayerId(null), 5000);
    }

    if (state?.settings.sfxEnabled) {
      if (ev.type === 'both') retroSfx.playCorrectDouble();
      else if (ev.type === 'artist' || ev.type === 'title') retroSfx.playCorrectSingle();
      else if (ev.type === 'missed') retroSfx.playMissed();
    }
  }, [state?.currentRound?.lastEvent?.id, state?.settings.sfxEnabled]);

  // Chime when a new player joins in lobby
  useEffect(() => {
    if (!state) return;
    if (state.phase === 'lobby' && state.players.length > prevPlayerCountRef.current && prevPlayerCountRef.current > 0) {
      if (state.settings.sfxEnabled) retroSfx.playPlayerJoined();
    }
    prevPlayerCountRef.current = state.players.length;
  }, [state?.players.length, state?.phase, state?.settings.sfxEnabled]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  if (error) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center">
        <div className="jukebox-card rounded-3xl p-8 max-w-md">
          <p className="text-4xl mb-3">💿</p>
          <h1 className="font-display text-2xl font-bold text-cream-50 mb-2">Partie introuvable</h1>
          <p className="text-cream-300/80 text-sm mb-6">{error}</p>
          <button
            onClick={() => onNavigate('/')}
            className="px-5 py-2.5 rounded-xl bg-brass-400 text-vinyl-950 font-bold"
          >
            Retour à l’accueil
          </button>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-brass-300">
          <Disc3 className="w-12 h-12 animate-spin" />
          <p className="font-mono text-sm uppercase tracking-widest">Connexion au Jukebox...</p>
        </div>
      </div>
    );
  }

  const round = state.currentRound;
  const artistWinner = state.players.find((p) => p.id === round?.artistWinnerId);
  const titleWinner = state.players.find((p) => p.id === round?.titleWinnerId);
  const accentColor =
    round?.lastEvent?.playerColor ||
    artistWinner?.color ||
    titleWinner?.color ||
    '#f0be52';

  return (
    <div
      onClick={unlockAudio}
      className="min-h-screen flex flex-col p-4 sm:p-6 lg:p-8 select-none overflow-x-hidden"
    >
      {/* Hidden synchronized audio player */}
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          const dur = el.duration && !Number.isNaN(el.duration) ? el.duration : 30;
          setAudioDuration(dur);
          setAudioTime(el.currentTime);
          setAudioProgress(el.currentTime / dur);
        }}
        onEnded={() => {
          setAudioProgress(1);
        }}
      />

      {/* Top Navigation / Status Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-brass-500/20 border border-brass-400/40 flex items-center justify-center">
            <Disc3 className={`w-6 h-6 text-brass-300 ${round?.isPlaying ? 'animate-spin' : ''}`} />
          </div>
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-black brass-text leading-none">
              {state.settings.eventTitle}
            </h1>
            <div className="flex items-center gap-3 mt-1 text-xs font-mono text-cream-300/75">
              <span>CODE : <strong className="text-brass-300">{state.code}</strong></span>
              <span className="flex items-center gap-1">
                <Wifi className={`w-3.5 h-3.5 ${state.gmConnected ? 'text-jukebox-mint' : 'text-jukebox-coral'}`} />
                {state.gmConnected ? 'MJ connecté' : 'En attente du MJ'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {state.phase === 'playing' && round && (
            <div className="px-4 py-2 rounded-2xl jukebox-card font-mono text-sm font-bold text-brass-300">
              {state.settings.infiniteMode
                ? `Manche #${round.index + 1} • ∞`
                : `Manche ${round.index + 1} / ${state.totalTracks}`}
            </div>
          )}

          {!audioUnlocked && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                unlockAudio();
              }}
              className="px-4 py-2 rounded-2xl bg-jukebox-coral text-vinyl-950 font-bold text-sm flex items-center gap-2 animate-pulse shadow-[0_0_24px_rgba(255,90,54,0.5)]"
            >
              <VolumeX className="w-4 h-4" />
              Activer le son
            </button>
          )}

          {audioUnlocked && (
            <div className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-vinyl-900/80 border border-brass-400/20 text-xs font-mono text-jukebox-mint">
              <Volume2 className="w-4 h-4" />
              Audio prêt
            </div>
          )}

          <button
            onClick={(e) => {
              e.stopPropagation();
              toggleFullscreen();
            }}
            title="Plein écran"
            className="p-2.5 rounded-xl bg-vinyl-900/80 border border-brass-400/25 hover:border-brass-400 text-cream-200 transition"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* ===================== PHASE: LOBBY ===================== */}
      {state.phase === 'lobby' && (
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: QR Code & Welcome */}
          <div className="lg:col-span-4 jukebox-card rounded-3xl p-6 flex flex-col items-center text-center">
            <span className="font-mono text-xs uppercase tracking-[0.2em] text-brass-300/80 mb-2">
              Console Maître du Jeu
            </span>
            <div className="font-mono text-5xl font-black tracking-[0.22em] text-cream-50 mb-4 px-5 py-2 rounded-2xl bg-vinyl-950 border border-brass-400/35">
              {state.code}
            </div>

            {state.gmClaimed ? (
              <div className="w-full py-6 px-4 rounded-2xl bg-jukebox-mint/10 border border-jukebox-mint/35 mb-4">
                <p className="text-3xl mb-2">🔒</p>
                <p className="font-display text-lg font-bold text-jukebox-mint">
                  {state.gmConnected ? 'Maître du Jeu connecté' : 'Maître du Jeu attribué'}
                </p>
                <p className="text-xs text-cream-200/75 mt-1">
                  L’accès MJ est verrouillé sur un seul appareil pour cette partie.
                </p>
              </div>
            ) : (
              <>
                {qrDataUrl && (
                  <div className="p-3 rounded-2xl bg-cream-50 shadow-xl mb-4">
                    <img src={qrDataUrl} alt="QR Code Maître du Jeu" className="w-48 h-48" />
                  </div>
                )}

                <p className="text-sm text-cream-200/80 mb-3">
                  Scannez ce QR Code depuis le smartphone du Maître du Jeu pour prendre le contrôle (verrouillé au premier connecté).
                </p>

                <a
                  href={`/gm/${state.code}`}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1.5 text-xs font-mono text-brass-300 hover:underline break-all"
                >
                  {gmJoinUrl || `/gm/${state.code}`}
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              </>
            )}
          </div>

          {/* Right: Live Roster + Weighted Taste DNA */}
          <div className="lg:col-span-8 space-y-6">
            <div className="jukebox-card rounded-3xl p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2.5">
                  <Users className="w-5 h-5 text-brass-300" />
                  <h2 className="font-display text-2xl font-bold text-cream-50">
                    Participants inscrits ({state.players.length})
                  </h2>
                </div>
                <span className="text-xs font-mono text-cream-300/70">
                  {state.settings.infiniteMode
                    ? 'Mode Infini (génération continue)'
                    : `${state.settings.totalRounds} manches prévues`}
                </span>
              </div>

              {state.players.length === 0 ? (
                <div className="py-12 text-center text-cream-300/60">
                  <p className="text-4xl mb-3">🎙️</p>
                  <p className="text-lg font-medium text-cream-200">
                    Le Maître du Jeu va bientôt vous présenter !
                  </p>
                  <p className="text-sm mt-1">
                    Âges et goûts musicaux serviront à doser la playlist sur-mesure.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <AnimatePresence>
                    {state.players.map((p) => (
                      <motion.div
                        key={p.id}
                        layout
                        initial={{ opacity: 0, scale: 0.85, y: 15 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.85 }}
                        className="rounded-2xl p-4 bg-vinyl-950/75 border flex items-start gap-3.5"
                        style={{ borderColor: `${p.color}55` }}
                      >
                        <div
                          className="w-12 h-12 rounded-full flex items-center justify-center text-2xl shrink-0 border-2 border-vinyl-950 shadow-lg"
                          style={{
                            background: `radial-gradient(circle at 30% 30%, ${p.color}, #16100c 145%)`,
                          }}
                        >
                          {p.avatar}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="font-display text-lg font-bold text-cream-50 truncate">
                              {p.name}
                            </h3>
                            <span className="font-mono text-xs px-2 py-0.5 rounded-full bg-vinyl-800 text-brass-300 shrink-0">
                              {p.kind === 'team' ? 'Équipe' : `${p.age} ans`}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5 mt-2">
                            {p.genres.map((gId) => {
                              const g = GENRES.find((x) => x.id === gId);
                              return (
                                <span
                                  key={gId}
                                  className="text-[11px] px-2 py-0.5 rounded-md bg-vinyl-800/90 text-cream-200 border border-brass-400/15"
                                >
                                  {g?.emoji} {g?.shortLabel}
                                </span>
                              );
                            })}
                          </div>
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {p.decades.map((dId) => (
                              <span
                                key={dId}
                                className="font-mono text-[10px] text-brass-300/80"
                              >
                                {DECADES.find((d) => d.id === dId)?.label}
                              </span>
                            ))}
                          </div>
                        </div>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </div>
              )}
            </div>

            {state.tasteBreakdown.length > 0 && (
              <div className="jukebox-card rounded-3xl p-6">
                <div className="flex items-center gap-2 mb-3">
                  <Sparkles className="w-5 h-5 text-brass-300" />
                  <h3 className="font-display text-xl font-bold text-cream-50">
                    ADN Musical de la Soirée (Répartition Pondérée)
                  </h3>
                </div>
                <TasteBreakdown
                  buckets={state.tasteBreakdown}
                  infiniteMode={state.settings.infiniteMode}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================== PHASE: GENERATING ===================== */}
      {state.phase === 'generating' && (
        <div className="flex-1 flex flex-col items-center justify-center text-center py-12">
          <div className="relative w-44 h-44 rounded-full vinyl-grooves spin-vinyl flex items-center justify-center mb-8 border-4 border-brass-400/40">
            <div className="w-16 h-16 rounded-full bg-gradient-to-br from-brass-300 to-brass-600 flex items-center justify-center">
              <div className="w-3.5 h-3.5 rounded-full bg-vinyl-950" />
            </div>
          </div>
          <h2 className="font-display text-3xl sm:text-4xl font-bold brass-text mb-2">
            Gravure des vinyles en cours...
          </h2>
          <p className="text-cream-200/80 font-mono text-sm mb-6">
            {state.generationProgress?.message || 'Préparation de la playlist sur-mesure...'}
          </p>
          {state.generationProgress && (
            <div className="w-full max-w-md">
              <div className="h-3 rounded-full bg-vinyl-900 border border-brass-400/25 overflow-hidden">
                <motion.div
                  className="h-full bg-gradient-to-r from-brass-500 via-brass-300 to-jukebox-coral"
                  animate={{
                    width: `${Math.round(
                      (state.generationProgress.current /
                        Math.max(1, state.generationProgress.total)) *
                        100
                    )}%`,
                  }}
                />
              </div>
              <p className="font-mono text-xs text-brass-300 mt-2">
                {state.generationProgress.current} / {state.generationProgress.total} morceaux prêts
              </p>
            </div>
          )}
        </div>
      )}

      {/* ===================== PHASE: PLAYING ===================== */}
      {state.phase === 'playing' && round && (
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Center Stage: Vinyl Turntable */}
          <div className="lg:col-span-8 flex flex-col items-center justify-center">
            <VinylTurntable
              isPlaying={round.isPlaying}
              revealed={round.revealed}
              track={state.currentTrack}
              progress={audioProgress}
              currentTime={audioTime}
              duration={audioDuration}
              artistWinnerName={artistWinner?.name}
              artistWinnerColor={artistWinner?.color}
              titleWinnerName={titleWinner?.name}
              titleWinnerColor={titleWinner?.color}
              accentColor={accentColor}
            />

            {/* Mini History Ribbon */}
            {state.history.length > 0 && (
              <div className="mt-6 w-full max-w-2xl">
                <p className="text-[11px] font-mono uppercase tracking-widest text-cream-300/50 mb-2">
                  Vinyles déjà passés
                </p>
                <div className="flex gap-2.5 overflow-x-auto pb-1">
                  {state.history.slice(0, 6).map((h) => (
                    <div
                      key={h.roundIndex}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-vinyl-900/75 border border-brass-400/15 shrink-0 max-w-[220px]"
                    >
                      {h.artworkUrl && (
                        <img
                          src={h.artworkUrl}
                          alt=""
                          className="w-8 h-8 rounded-md object-cover shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-cream-100 truncate">{h.artist}</p>
                        <p className="text-[11px] text-cream-300/70 truncate">{h.title}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Live Animated Scoreboard */}
          <div className="lg:col-span-4 min-h-[420px]">
            <Scoreboard
              players={state.players}
              artistWinnerId={round.artistWinnerId}
              titleWinnerId={round.titleWinnerId}
              highlightPlayerId={highlightPlayerId}
            />
          </div>
        </div>
      )}

      {/* ===================== PHASE: FINISHED ===================== */}
      {state.phase === 'finished' && (
        <div className="flex-1 flex items-center justify-center">
          <PodiumView players={state.players} eventTitle={state.settings.eventTitle} />
        </div>
      )}

      {/* Fullscreen Answer & Player Celebration Overlay */}
      <AnswerRevealOverlay
        event={round?.lastEvent ?? null}
        track={state.currentTrack}
        visible={overlayVisible}
        onDismiss={() => setOverlayVisible(false)}
      />
    </div>
  );
};
