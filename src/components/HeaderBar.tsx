import { Heart, LogOut, Volume2, VolumeX } from 'lucide-react';

interface HeaderBarProps {
  muted: boolean;
  onToggleMute: () => void;
  roomCode?: string | null;
  phaseLabel?: string;
  streamerMode?: boolean;
  streamerChannel?: string;
  twitchConnected?: boolean;
  onLeaveRoom?: () => void;
}

export function HeaderBar({
  muted,
  onToggleMute,
  roomCode,
  phaseLabel,
  streamerMode = false,
  streamerChannel,
  twitchConnected = false,
  onLeaveRoom,
}: HeaderBarProps) {
  return (
    <header
      className={`sticky top-0 z-20 w-full border-b backdrop-blur-md transition-colors ${
        streamerMode
          ? 'border-violet-500/35 bg-[#120B22]/55'
          : 'border-white/10 bg-[#070A10]/35'
      }`}
    >
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-3 py-2 sm:gap-6 sm:px-6 sm:py-3">
        <div className="flex min-w-0 items-center gap-2 shrink-0">
          <a
            href="/"
            onClick={(e) => {
              if (roomCode && onLeaveRoom) {
                e.preventDefault();
                onLeaveRoom();
              }
            }}
            className="font-display text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 hover:text-amber-400 transition-colors sm:text-xl"
          >
            Le Quiz
          </a>
          {roomCode && streamerMode ? (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-violet-400/40 bg-violet-500/20 px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider text-violet-200 md:hidden">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  twitchConnected ? 'animate-pulse bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              <span>STREAM</span>
            </span>
          ) : (
            roomCode && (
              <span className="rounded-md border border-amber-400/25 bg-amber-400/10 px-1.5 py-0.5 font-mono text-[11px] font-bold tracking-wider text-amber-400 md:hidden">
                {roomCode}
              </span>
            )
          )}
        </div>

        {roomCode && streamerMode ? (
          <div className="hidden md:flex items-center gap-2.5 rounded-full border border-violet-400/35 bg-violet-500/15 px-3.5 py-1 text-xs font-bold text-violet-100 whitespace-nowrap shrink-0">
            <span
              className={`h-2 w-2 rounded-full ${
                twitchConnected ? 'animate-pulse bg-emerald-400' : 'bg-amber-400'
              }`}
            />
            <span className="uppercase tracking-wider text-violet-300">Mode Streamer</span>
            {streamerChannel && (
              <>
                <span aria-hidden="true" className="text-violet-400/60">·</span>
                <span className="font-mono text-white">#{streamerChannel}</span>
              </>
            )}
            {phaseLabel && (
              <>
                <span aria-hidden="true" className="text-violet-400/60">·</span>
                <span className="font-medium text-violet-200">{phaseLabel}</span>
              </>
            )}
          </div>
        ) : (
          roomCode && (
            <div className="hidden md:flex items-center gap-3 text-sm text-slate-300 whitespace-nowrap shrink-0">
              <span className="font-mono font-bold tracking-widest text-amber-400">
                CODE {roomCode}
              </span>
              {phaseLabel && (
                <>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className="text-slate-200">{phaseLabel}</span>
                </>
              )}
            </div>
          )
        )}

        <div className="flex items-center gap-1.5 shrink-0 sm:gap-2.5">
          <a
            href="https://ko-fi.com/jetrox"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-400/12 px-2.5 py-1.5 text-[11px] font-bold text-amber-300 hover:border-amber-400/65 hover:bg-amber-400/20 hover:text-amber-200 transition-colors whitespace-nowrap shrink-0 sm:px-3.5 sm:py-2 sm:text-xs"
          >
            <Heart className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            <span>Me soutenir</span>
          </a>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Activer les effets sonores' : 'Couper les effets sonores'}
            className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/5 px-2 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer sm:px-3 sm:py-2"
          >
            {muted ? <VolumeX className="h-4 w-4 text-slate-400" /> : <Volume2 className="h-4 w-4 text-amber-400" />}
            <span className="hidden sm:inline">{muted ? 'Muet' : 'Son'}</span>
          </button>

          {roomCode && onLeaveRoom && (
            <button
              type="button"
              onClick={onLeaveRoom}
              aria-label="Quitter la partie"
              className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-2 py-1.5 text-xs font-medium text-slate-200 hover:border-rose-500/50 hover:text-rose-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer sm:px-3 sm:py-2"
            >
              <LogOut className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              <span className="hidden sm:inline">Quitter</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
