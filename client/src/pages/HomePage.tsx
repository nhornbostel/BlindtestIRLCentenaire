import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Disc3, Monitor, Sliders, ArrowRight, Sparkles } from 'lucide-react';

interface HomePageProps {
  onNavigate: (path: string) => void;
}

export const HomePage: React.FC<HomePageProps> = ({ onNavigate }) => {
  const [eventTitle, setEventTitle] = useState('Le Grand Blindtest du Centenaire');
  const [joinCode, setJoinCode] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (openAs: 'gm' | 'screen' | 'both') => {
    setCreating(true);
    setError(null);
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventTitle }),
      });
      if (!res.ok) throw new Error('Impossible de créer la salle');
      const data = (await res.json()) as { code: string };

      if (openAs === 'both') {
        window.open(`/screen/${data.code}`, '_blank', 'noopener');
        onNavigate(`/gm/${data.code}`);
      } else {
        onNavigate(`/${openAs}/${data.code}`);
      }
    } catch {
      setError('Impossible de joindre le serveur. Vérifiez qu’il est bien lancé.');
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = async (role: 'gm' | 'screen') => {
    const code = joinCode.trim().toUpperCase();
    if (!code) {
      setError('Entrez un code de partie (4 caractères).');
      return;
    }
    setError(null);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`);
      if (!res.ok) {
        setError(`Aucune partie active trouvée pour le code « ${code} ».`);
        return;
      }
      onNavigate(`/${role}/${code}`);
    } catch {
      setError('Impossible de vérifier le code de partie.');
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 sm:p-8 relative overflow-hidden">
      {/* Decorative giant background vinyl */}
      <div className="pointer-events-none fixed -right-44 -bottom-44 w-[32rem] h-[32rem] rounded-full vinyl-grooves opacity-25 spin-vinyl" />

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-4xl relative z-10"
      >
        {/* Header */}
        <div className="text-center mb-8 sm:mb-10">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-brass-500/15 border border-brass-400/35 text-brass-300 font-mono text-xs uppercase tracking-[0.2em] mb-4">
            <Disc3 className="w-4 h-4 animate-spin" />
            Édition Rétro Vinyle & Décennies
          </div>
          <h1 className="font-display text-4xl sm:text-6xl font-black brass-text leading-tight">
            Le Grand Blindtest IRL
          </h1>
          <p className="mt-3 text-cream-200/80 max-w-xl mx-auto text-sm sm:text-base">
            Deux écrans synchronisés en direct : un <strong>Jukebox sur grand écran</strong> pour les scores et les animations, et une <strong>console Maître du Jeu</strong> qui cible la playlist selon les âges et goûts musicaux de la salle.
          </p>
        </div>

        {error && (
          <div className="mb-6 max-w-xl mx-auto rounded-2xl bg-jukebox-coral/15 border border-jukebox-coral/40 text-jukebox-coral px-4 py-3 text-sm text-center">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Card 1: Create new party */}
          <div className="jukebox-card rounded-3xl p-6 sm:p-7 flex flex-col">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-11 h-11 rounded-2xl bg-brass-500/20 border border-brass-400/40 flex items-center justify-center">
                <Sparkles className="w-6 h-6 text-brass-300" />
              </div>
              <div>
                <h2 className="font-display text-2xl font-bold text-cream-50">
                  Nouvelle Partie
                </h2>
                <p className="text-xs text-cream-300/70">
                  Créez une salle avec un code unique
                </p>
              </div>
            </div>

            <label className="block text-xs font-mono uppercase tracking-widest text-cream-300/80 mb-2">
              Nom de la soirée
            </label>
            <input
              type="text"
              value={eventTitle}
              onChange={(e) => setEventTitle(e.target.value)}
              placeholder="Ex: Blindtest du Centenaire"
              className="w-full rounded-xl bg-vinyl-950/90 border border-brass-400/25 px-4 py-3 text-cream-50 focus:outline-none focus:border-brass-400 mb-5"
            />

            <div className="space-y-2.5 mt-auto">
              <button
                onClick={() => handleCreate('both')}
                disabled={creating}
                className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-brass-500 via-brass-400 to-brass-500 text-vinyl-950 font-bold shadow-[0_8px_28px_rgba(240,190,82,0.3)] hover:brightness-110 transition flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4" />
                Lancer les 2 écrans (MJ + TV en 2 onglets)
              </button>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  onClick={() => handleCreate('screen')}
                  disabled={creating}
                  className="py-3 px-3 rounded-xl bg-vinyl-900/90 border border-brass-400/30 hover:border-brass-400 text-cream-100 text-sm font-semibold transition flex items-center justify-center gap-1.5"
                >
                  <Monitor className="w-4 h-4 text-brass-300" />
                  Écran Principal
                </button>
                <button
                  onClick={() => handleCreate('gm')}
                  disabled={creating}
                  className="py-3 px-3 rounded-xl bg-vinyl-900/90 border border-brass-400/30 hover:border-brass-400 text-cream-100 text-sm font-semibold transition flex items-center justify-center gap-1.5"
                >
                  <Sliders className="w-4 h-4 text-jukebox-coral" />
                  Maître du Jeu
                </button>
              </div>
            </div>
          </div>

          {/* Card 2: Join existing party */}
          <div className="jukebox-card rounded-3xl p-6 sm:p-7 flex flex-col">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-11 h-11 rounded-2xl bg-jukebox-mint/15 border border-jukebox-mint/35 flex items-center justify-center">
                <ArrowRight className="w-6 h-6 text-jukebox-mint" />
              </div>
              <div>
                <h2 className="font-display text-2xl font-bold text-cream-50">
                  Rejoindre une Partie
                </h2>
                <p className="text-xs text-cream-300/70">
                  Connectez le 2ᵉ écran avec le code affiché
                </p>
              </div>
            </div>

            <label className="block text-xs font-mono uppercase tracking-widest text-cream-300/80 mb-2">
              Code de partie (4 lettres)
            </label>
            <input
              type="text"
              value={joinCode}
              maxLength={6}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="EX: VNYL"
              className="w-full rounded-xl bg-vinyl-950/90 border border-brass-400/25 px-4 py-3 text-center font-mono text-2xl tracking-[0.35em] font-extrabold text-brass-300 uppercase focus:outline-none focus:border-brass-400 mb-5"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-auto">
              <button
                onClick={() => handleJoin('gm')}
                className="py-3.5 px-4 rounded-2xl bg-jukebox-coral text-vinyl-950 font-bold hover:brightness-110 transition flex items-center justify-center gap-2"
              >
                <Sliders className="w-4 h-4" />
                Console MJ
              </button>
              <button
                onClick={() => handleJoin('screen')}
                className="py-3.5 px-4 rounded-2xl bg-vinyl-900 border border-brass-400/35 hover:border-brass-400 text-cream-100 font-bold transition flex items-center justify-center gap-2"
              >
                <Monitor className="w-4 h-4 text-brass-300" />
                Écran Principal
              </button>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
