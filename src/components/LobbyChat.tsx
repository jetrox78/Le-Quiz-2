import { Send } from 'lucide-react';
import { motion } from 'motion/react';
import React, { useEffect, useRef, useState } from 'react';
import type { ChatMessage } from '../shared/types.ts';

interface LobbyChatProps {
  messages: ChatMessage[];
  currentPlayerId: string;
  onSendMessage: (text: string) => void;
  streamerMode?: boolean;
  streamerChannel?: string;
}

export function LobbyChat({
  messages,
  currentPlayerId,
  onSendMessage,
  streamerMode = false,
  streamerChannel,
}: LobbyChatProps) {
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSendMessage(trimmed);
    setDraft('');
  };

  return (
    <div
      className={`${
        streamerMode ? 'streamer-surface' : 'arcade-surface'
      } flex h-[340px] flex-col rounded-2xl sm:h-[410px]`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          {streamerMode && (
            <span className="h-2 w-2 shrink-0 rounded-full bg-purple-400" aria-hidden="true" />
          )}
          <h3 className="truncate font-display text-sm font-bold text-slate-100">
            {streamerMode
              ? `Chat Twitch${streamerChannel ? ` · #${streamerChannel}` : ''}`
              : 'Chat du salon'}
          </h3>
        </div>
        <span className="shrink-0 font-mono text-xs tabular-nums text-slate-400">
          {messages.filter((m) => !m.system).length} msg
        </span>
      </div>

      <div ref={listRef} className="flex-1 space-y-2.5 overflow-y-auto px-4 py-3 text-sm">
        {messages.length === 0 && (
          <p className="py-8 text-center text-xs text-slate-500">
            {streamerMode
              ? 'Les messages de votre chat Twitch apparaîtront ici en direct.'
              : 'Dites bonjour en attendant le lancement !'}
          </p>
        )}

        {messages.map((msg) => {
          if (msg.system) {
            return (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, x: -4 }}
                animate={{ opacity: 1, x: 0 }}
                className="text-xs italic text-slate-400"
              >
                {msg.text}
              </motion.div>
            );
          }

          const isMe = msg.playerId === currentPlayerId;
          return (
            <motion.div
              key={msg.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.14 }}
              className="leading-snug break-words"
            >
              {msg.fromTwitch && (
                <span className="mr-1.5 inline-block rounded bg-purple-500/25 px-1.5 py-0.5 align-middle font-mono text-[9px] font-bold uppercase tracking-wider text-purple-200">
                  Twitch
                </span>
              )}
              <span
                className={`font-semibold ${
                  msg.isHost
                    ? 'text-amber-400'
                    : msg.fromTwitch
                      ? 'text-purple-300'
                      : isMe
                        ? 'text-sky-400'
                        : 'text-slate-100'
                }`}
              >
                {msg.nickname}
                {msg.isHost ? ' (Hôte)' : ''}
              </span>
              <span className="text-slate-500"> : </span>
              <span className="text-slate-200">{msg.text}</span>
            </motion.div>
          );
        })}
      </div>

      <form onSubmit={handleSubmit} className="flex items-center gap-2 border-t border-white/10 p-3">
        <input
          type="text"
          maxLength={280}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            streamerMode ? 'Note locale dans le salon...' : 'Écrire un message...'
          }
          className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#070A10]/85 px-3.5 py-2.5 text-base text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none sm:py-2 sm:text-sm"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label="Envoyer le message"
          className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer sm:h-9 sm:w-9 ${
            streamerMode
              ? 'bg-purple-500 text-white hover:bg-purple-400'
              : 'bg-amber-400 text-slate-950 hover:bg-amber-300'
          }`}
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
