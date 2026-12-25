import { useEffect, useRef, useState } from "react";
import { Mic, Square, Volume2, VolumeX, Languages } from "lucide-react";

interface Recognition {
  lang: string;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: (event: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
}

const languages = { "en-IN": "English (India) / Hinglish", "hi-IN": "Hindi", "en-US": "English (US)" };
const voiceErrors: Record<string, string> = {
  "not-allowed": "Allow microphone access in site settings, or type instead.",
  "service-not-allowed": "This browser blocked speech recognition. Try typing.",
  "no-speech": "No speech detected. Tap the mic to try again.",
  network: "Speech service unavailable. You can still type.",
  "audio-capture": "No microphone available. Check the selected audio input.",
};

export function useVoice(input: string, setInput: (value: string) => void) {
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [lang, setLang] = useState("en-IN");
  const [notice, setNotice] = useState("");
  const recognizer = useRef<Recognition | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);

  const silence = () => {
    utterance.current = null;
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  };

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      const current = recognizer.current;
      recognizer.current = null;
      current?.abort();
      utterance.current = null;
      window.speechSynthesis?.cancel();
    },
    [],
  );

  const speak = (text: string) => {
    if (!text || recognizer.current) return;
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      setNotice("Spoken replies aren't supported here.");
      return;
    }
    silence();
    setNotice("");
    const next = new SpeechSynthesisUtterance(text.replace(/\*\*/g, ""));
    next.lang = /[\u0900-\u097f]/.test(text) ? "hi-IN" : lang;
    utterance.current = next;
    next.onstart = () => {
      if (next === utterance.current) setSpeaking(true);
    };
    next.onend = () => {
      if (next === utterance.current) setSpeaking(false);
    };
    next.onerror = () => {
      if (next !== utterance.current) return;
      setSpeaking(false);
      setNotice("Audio unavailable. Check your browser’s speech settings.");
    };
    window.speechSynthesis.speak(next);
  };

  const toggleMic = () => {
    if (recognizer.current) {
      recognizer.current.stop();
      return;
    }
    silence();
    setNotice("");
    const w = window as Window & {
      SpeechRecognition?: new () => Recognition;
      webkitSpeechRecognition?: new () => Recognition;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      setNotice("Voice input isn't supported here. Type your request instead.");
      return;
    }
    const rec = new Ctor();
    rec.lang = lang;
    rec.interimResults = true;
    const finish = () => {
      if (recognizer.current !== rec) return;
      window.clearTimeout(timer.current);
      recognizer.current = null;
      setListening(false);
    };
    rec.onresult = ({ results }) => {
      if (recognizer.current !== rec) return;
      const transcript = Array.from(results, (r) => r[0].transcript).join(" ");
      setInput([input.trim(), transcript.trim()].filter(Boolean).join(" "));
    };
    rec.onerror = ({ error }) => {
      if (recognizer.current !== rec) return;
      setNotice(voiceErrors[error] ?? "Couldn’t recognise speech. Edit or type your request.");
      finish();
    };
    rec.onend = finish;
    recognizer.current = rec;
    try {
      rec.start();
      setListening(true);
      timer.current = window.setTimeout(() => {
        finish();
        rec.abort();
        setNotice("Listening timed out. Check the text before sending.");
      }, 30_000);
    } catch {
      finish();
      setNotice("Microphone unavailable. You can still type.");
    }
  };
  return { lang, setLang, notice, enabled, setEnabled, speaking, listening, speak, silence, toggleMic };
}

export function VoiceControl({ voice, busy }: { voice: ReturnType<typeof useVoice>; busy: boolean }) {
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={voice.toggleMic}
        disabled={busy}
        aria-label={voice.listening ? "Stop listening" : "Voice input"}
        title="Dictate a request for review. Your browser may process audio online."
        className={`grid size-10 place-items-center rounded-full ${voice.listening ? "bg-rose-700 text-white animate-pulse" : "bg-orange-50 text-brand-dark hover:bg-orange-100"}`}
      >
        {voice.listening ? <Square size={15} fill="currentColor" /> : <Mic size={19} />}
      </button>
      <label className="relative inline-flex h-10 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-stone-600 hover:bg-stone-100 focus-within:ring-2">
        <Languages size={16} /> {voice.lang}
        <select
          aria-label="Voice language"
          value={voice.lang}
          disabled={voice.listening}
          onChange={(e) => voice.setLang(e.target.value)}
          className="absolute inset-0 w-full opacity-0"
        >
          {Object.entries(languages).map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        disabled={busy || voice.listening}
        onClick={() => {
          voice.silence();
          voice.setEnabled(!voice.enabled);
        }}
        className="inline-flex h-10 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-stone-600 hover:bg-stone-100"
        aria-pressed={voice.enabled}
        aria-label={voice.enabled ? "Mute spoken replies" : "Read replies aloud"}
      >
        {voice.enabled ? <Volume2 size={17} className="text-emerald-700" /> : <VolumeX size={17} />}
        <span className="hidden sm:inline">Read aloud</span>
      </button>
      {voice.speaking && (
        <button
          type="button"
          onClick={voice.silence}
          aria-label="Stop speaking"
          className="inline-flex h-10 items-center gap-1 text-xs text-brand-dark"
        >
          <Square size={14} fill="currentColor" /> Stop
        </button>
      )}
    </div>
  );
}
