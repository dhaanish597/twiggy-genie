import { useRef, useState } from "react";
import { Mic, MicOff, Volume2, VolumeX } from "lucide-react";

interface SpeechRecInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export function VoiceControl({
  onTranscript,
  speakEnabled,
  onToggleSpeak,
}: {
  onTranscript: (text: string) => void;
  speakEnabled: boolean;
  onToggleSpeak: () => void;
}) {
  const [listening, setListening] = useState(false);
  const [lang, setLang] = useState<"en-IN" | "hi-IN">("en-IN");
  const [unsupported, setUnsupported] = useState(false);
  const recRef = useRef<SpeechRecInstance | null>(null);

  const toggleListening = () => {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecInstance;
      webkitSpeechRecognition?: new () => SpeechRecInstance;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      setUnsupported(true);
      setTimeout(() => setUnsupported(false), 3000);
      return;
    }

    const rec = new Ctor();
    rec.lang = lang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const result = event.results[0];
      const text = result?.[0]?.transcript;
      if (text) onTranscript(text);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  };

  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => setLang((l) => (l === "en-IN" ? "hi-IN" : "en-IN"))}
        title="Switch voice language (English / Hindi)"
        className="rounded-lg border border-[#E7DFD1] bg-[#FAF8F4] px-1.5 py-1 text-[10px] font-semibold text-stone-600 hover:border-orange-300"
      >
        {lang === "en-IN" ? "EN" : "HI"}
      </button>
      <button
        type="button"
        onClick={toggleListening}
        title={unsupported ? "Voice not supported in this browser" : listening ? "Stop listening" : "Voice input"}
        className={`rounded-xl p-2 transition ${
          listening
            ? "bg-rose-600 text-white animate-pulse"
            : unsupported
              ? "bg-stone-100 text-stone-300"
              : "text-stone-500 hover:bg-[#FAF8F4] hover:text-[#EA580C]"
        }`}
      >
        {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
      </button>
      <button
        type="button"
        onClick={onToggleSpeak}
        title={speakEnabled ? "Mute spoken replies" : "Read replies aloud"}
        className={`rounded-xl p-2 transition ${
          speakEnabled ? "bg-emerald-50 text-emerald-700" : "text-stone-400 hover:bg-[#FAF8F4] hover:text-stone-700"
        }`}
      >
        {speakEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
      </button>
    </div>
  );
}
