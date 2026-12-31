// =============================================================================
// FULCRUM-INDIA 3.0 — Zero-Cost Voice-to-Text Dictation Button (EN-IN & தமிழ்)
// Uses native browser Web Speech API so rural/Tier-2 founders can dictate
// messages and milestones naturally in Indian English or Tamil without typing.
// =============================================================================

import React, { useEffect, useRef, useState } from "react";
import { Mic, MicOff } from "lucide-react";
import { cn } from "./primitives";

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function VoiceDictateButton({
  onTranscript,
  className,
}: {
  onTranscript: (text: string) => void;
  className?: string;
}) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [lang, setLang] = useState<"en-IN" | "ta-IN">("en-IN");
  const recRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const w = window as unknown as Record<string, unknown>;
    setSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
    return () => {
      try {
        recRef.current?.stop();
      } catch {
        // Ignore teardown stop error
      }
    };
  }, []);

  if (!supported) return null;

  const toggleDictation = () => {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }

    const w = window as unknown as Record<string, new () => SpeechRecognitionLike>;
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;

    const rec = new Ctor();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (event) => {
      let chunk = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          chunk += `${event.results[i][0].transcript} `;
        }
      }
      if (chunk.trim()) onTranscript(chunk.trim());
    };
    rec.onerror = () => setListening(false);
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
    <div className={cn("inline-flex items-center gap-1 rounded-xl border border-border bg-muted/40 p-0.5", className)}>
      <button
        type="button"
        onClick={() => setLang((prev) => (prev === "en-IN" ? "ta-IN" : "en-IN"))}
        title="Switch dictation language (Indian English / Tamil)"
        className="rounded-lg px-2 py-1 text-[10px] font-bold text-muted-foreground hover:bg-card hover:text-foreground transition-colors cursor-pointer"
      >
        {lang === "en-IN" ? "EN" : "தமிழ்"}
      </button>
      <button
        type="button"
        onClick={toggleDictation}
        aria-label={listening ? "Stop voice dictation" : "Start voice dictation"}
        title={listening ? "Listening — click to stop" : `Speak in ${lang === "en-IN" ? "Indian English" : "Tamil"}`}
        className={cn(
          "inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition-all cursor-pointer",
          listening
            ? "bg-rose-500 text-white shadow-sm animate-pulse"
            : "text-muted-foreground hover:bg-card hover:text-primary"
        )}
      >
        {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
        <span className="hidden sm:inline">{listening ? "Listening..." : "Dictate"}</span>
      </button>
    </div>
  );
}
