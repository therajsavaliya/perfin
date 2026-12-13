// Voice typing for entries. Speak in Gujarati or English, e.g. "ચા 50" or
// "Petrol 500". The words go into "What for?", and a spoken number fills the
// amount if it is still empty. Uses the phone browser's own speech service.
import { Mic, MicOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

type VoiceLang = 'gu-IN' | 'en-IN';
const KEY = 'myfinance.voiceLang';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const SR: Rec = typeof window !== 'undefined' ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : undefined;
export const voiceSupported = !!SR;

const GU_DIGITS = '૦૧૨૩૪૫૬૭૮૯';
const toAscii = (s: string) => s.replace(/[૦-૯]/g, (d) => String(GU_DIGITS.indexOf(d)));

/** Split "ચા 50 રૂપિયા" → { words: "ચા", amount: "50" }. */
export function splitSpeech(text: string): { words: string; amount: string | null } {
  const ascii = toAscii(text);
  const m = ascii.match(/(\d[\d,]*(?:\.\d{1,2})?)/);
  const amount = m ? m[1].replace(/,/g, '') : null;
  let words = m ? ascii.slice(0, m.index) + ascii.slice((m.index ?? 0) + m[0].length) : ascii;
  words = words.replace(/(₹|rs\.?|rupees?|rupiya|રૂપિયા|રૂ\.?)/gi, ' ').replace(/\s+/g, ' ').trim();
  // keep the person's own script for words (Gujarati digits only matter for the amount)
  if (!m) words = text.replace(/\s+/g, ' ').trim();
  return { words, amount };
}

export function VoiceButton({ onText, label }: { onText: (text: string) => void; label: string }) {
  const [lang, setLang] = useState<VoiceLang>(() => {
    try {
      return localStorage.getItem(KEY) === 'en-IN' ? 'en-IN' : 'gu-IN';
    } catch {
      return 'gu-IN';
    }
  });
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const recRef = useRef<Rec>(null);
  useEffect(() => () => recRef.current?.abort?.(), []);
  if (!SR) return null;

  const pick = (l: VoiceLang) => {
    setLang(l);
    try {
      localStorage.setItem(KEY, l);
    } catch {
      /* ignore */
    }
  };

  const start = () => {
    if (listening) {
      recRef.current?.stop();
      return;
    }
    setProblem(null);
    const rec = new SR();
    rec.lang = lang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e: Rec) => {
      const text = String(e.results?.[0]?.[0]?.transcript ?? '').trim();
      if (text) onText(text);
    };
    rec.onerror = (e: Rec) => {
      setProblem(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'Allow the microphone for this app in Chrome settings.' : e.error === 'no-speech' ? 'Didn’t hear anything. Tap the mic and speak again.' : 'Voice typing is not working right now. Use the keyboard.');
    };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  return (
    <div className="voice">
      <button type="button" className={`voice-btn ${listening ? 'on' : ''}`} onClick={start} aria-label={label} aria-pressed={listening}>
        {listening ? <MicOff size={20} /> : <Mic size={20} />}
        <span>{listening ? 'Listening… tap to stop' : label}</span>
      </button>
      <div className="voice-lang" role="radiogroup" aria-label="Voice language">
        <button type="button" role="radio" aria-checked={lang === 'gu-IN'} className={lang === 'gu-IN' ? 'on' : ''} onClick={() => pick('gu-IN')}>
          ગુજરાતી
        </button>
        <button type="button" role="radio" aria-checked={lang === 'en-IN'} className={lang === 'en-IN' ? 'on' : ''} onClick={() => pick('en-IN')}>
          English
        </button>
      </div>
      {problem && <p className="field-error">{problem}</p>}
    </div>
  );
}
