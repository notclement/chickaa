import { useRef, useEffect, useState } from 'react';
import { Button } from '../ui/index.tsx';
type Voice = {
  lang: string;
  start(): void;
  abort(): void;
  onresult: (e: { results: { transcript: string }[][] }) => void;
  onerror: () => void;
  onend: () => void;
};
export function VoiceEntry({ fill }: { fill: (s: string) => void }) {
  const engine = useRef<Voice | null>(null);
  const [msg, set] = useState('');
  useEffect(() => () => engine.current?.abort(), []);
  const w = window as unknown as { SpeechRecognition?: new () => Voice; webkitSpeechRecognition?: new () => Voice };
  const Speech = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Speech) return <p className="text-xs">Use keyboard dictation for voice entry on this device.</p>;
  return (
    <>
      <Button
        variant="ghost"
        onClick={() => {
          if (engine.current) {
            engine.current.abort();
            set('');
            return;
          }
          if (!confirm('Your browser may send audio to its speech service. Dictate an expense for review?')) return;
          try {
            const r = (engine.current = new Speech());
            r.lang = 'en-SG';
            r.onresult = (e) => {
              const s = e.results[0]?.[0]?.transcript;
              if (s) fill(s.replace(/[.]$/, '').replace(/paid \$/i, 'paid '));
              set('Review the text, then fill the expense.');
            };
            r.onerror = () => set('Speech unavailable. Type or use keyboard dictation.');
            r.onend = () => {
              engine.current = null;
              set((s) => (s === 'Listening…' ? '' : s));
            };
            r.start();
            set('Listening…');
          } catch {
            engine.current = null;
            set('Use keyboard dictation instead.');
          }
        }}
      >
        {msg === 'Listening…' ? 'Stop listening' : 'Dictate expense'}
      </Button>
      <p className="text-sm" role="status">
        {msg}
      </p>
    </>
  );
}
