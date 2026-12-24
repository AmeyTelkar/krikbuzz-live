import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, ShieldCheck, AlertCircle, Volume2, VolumeX } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';

interface AskResult {
  answer: string;
  grounded: boolean;
  tool: string;
  cycleId: number;
  asOfSeq: number;
  evidenceLabel: string;
  mode: 'llm-intent' | 'deterministic-fallback';
  suggestions?: string[];
  linkTab?: 'live' | 'scorecard' | 'insights';
}

type VoiceLang = 'en-IN' | 'hi-IN' | 'mr-IN';

const VOICE_LANGS: Array<{ code: VoiceLang; label: string; name: string }> = [
  { code: 'en-IN', label: 'EN', name: 'English (India)' },
  { code: 'hi-IN', label: 'HI', name: 'Hindi (India)' },
  { code: 'mr-IN', label: 'MR', name: 'Marathi (India)' },
];

const STARTERS = [
  'Who is the top scorer?',
  'How many runs are needed?',
  'Who took the last wicket?',
  'How many sixes so far?',
];

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function speakText(text: string, lang: VoiceLang): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang;
    const voices = window.speechSynthesis.getVoices();
    const prefix = lang.split('-')[0] ?? 'en';
    const match =
      voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ??
      voices.find((v) => v.lang.toLowerCase().startsWith(prefix.toLowerCase()));
    if (match) utter.voice = match;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore speech synthesis errors on restricted devices
  }
}

export function AskPanel({
  matchId,
  onJumpTab,
}: {
  matchId: string;
  onJumpTab?: (tab: 'live' | 'scorecard' | 'insights') => void;
}) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [history, setHistory] = useState<Array<{ q: string; a: AskResult }>>([]);
  const [listening, setListening] = useState(false);
  const [voiceLang, setVoiceLang] = useState<VoiceLang>('en-IN');
  const [speakAnswers, setSpeakAnswers] = useState(false);
  const recRef = useRef<SpeechRecognitionLike | null>(null);

  const voiceSupported = getSpeechCtor() !== null;
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    return () => {
      recRef.current?.stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const submitQuestion = async (qText: string) => {
    const trimmed = qText.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<AskResult>(
        `/api/matches/${encodeURIComponent(matchId)}/ask`,
        { method: 'POST', body: { question: trimmed } },
      );
      setHistory((prev) => [{ q: trimmed, a: res }, ...prev.slice(0, 7)]);
      setQuestion('');
      if (speakAnswers && ttsSupported) {
        speakText(res.answer, voiceLang);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to answer right now.');
    } finally {
      setLoading(false);
    }
  };

  const toggleVoice = () => {
    setVoiceNotice(null);
    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setVoiceNotice("Voice input isn't supported in this browser. Try Chrome or Edge.");
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = voiceLang;
      rec.interimResults = false;
      rec.onresult = (e) => {
        const transcript = e.results[0]?.[0]?.transcript ?? '';
        if (transcript) {
          setQuestion(transcript); // editable before submission through /ask
          setVoiceNotice('Transcript ready — edit if needed, then press Send.');
        }
      };
      rec.onerror = (e) => {
        setListening(false);
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          setVoiceNotice('Microphone permission blocked. Allow mic access or type below.');
        } else if (e.error === 'no-speech') {
          setVoiceNotice('No speech detected. Tap the mic and try again.');
        } else if (e.error === 'language-not-supported') {
          setVoiceNotice(`Speech recognition for ${voiceLang} is unavailable on this device.`);
        } else {
          setVoiceNotice('Voice recognition stopped. You can type your question below.');
        }
      };
      rec.onend = () => setListening(false);
      recRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      setVoiceNotice('Could not start microphone input on this browser.');
    }
  };

  const toggleSpeakAnswers = () => {
    const next = !speakAnswers;
    setSpeakAnswers(next);
    if (!next && ttsSupported) {
      window.speechSynthesis.cancel();
    }
  };

  return (
    <section className="panel-surface p-4 space-y-3" aria-label="Ask the match">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold">Ask the match</h2>
          <p className="text-[11px] text-[var(--muted)]">
            Verified answers computed strictly from stored ball data.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <label htmlFor={`ask-lang-${matchId}`} className="sr-only">
            Voice language
          </label>
          <select
            id={`ask-lang-${matchId}`}
            value={voiceLang}
            onChange={(e) => setVoiceLang(e.target.value as VoiceLang)}
            className="min-h-[30px] rounded-lg border border-[var(--border)] bg-[var(--panel-elevated)] px-1.5 text-[11px] font-semibold text-[var(--text)]"
            aria-label="Voice language"
          >
            {VOICE_LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label} ({l.code})
              </option>
            ))}
          </select>

          {ttsSupported && (
            <button
              type="button"
              onClick={toggleSpeakAnswers}
              aria-pressed={speakAnswers}
              aria-label={speakAnswers ? 'Mute spoken answers' : 'Speak answers aloud'}
              title={speakAnswers ? 'Spoken answers on' : 'Speak answers aloud'}
              className={`control-btn h-[30px] w-[30px] shrink-0 flex items-center justify-center ${
                speakAnswers ? 'border-[var(--connected)] text-[var(--connected)]' : ''
              }`}
            >
              {speakAnswers ? (
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </div>

      {!voiceSupported && (
        <p
          role="note"
          className="rounded-lg border border-[var(--border)] bg-[var(--panel-elevated)] px-2.5 py-1.5 text-[11px] text-[var(--muted)]"
        >
          Voice input is not supported in this browser (e.g. Firefox). Try Chrome or Edge, or type
          your question below.
        </p>
      )}

      <div className="flex flex-wrap gap-1.5">
        {STARTERS.map((s) => (
          <button
            key={s}
            type="button"
            disabled={loading}
            onClick={() => void submitQuestion(s)}
            className="control-btn min-h-[34px] px-2.5 text-[11px] font-medium"
          >
            {s}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitQuestion(question);
        }}
        className="flex items-center gap-2"
      >
        <label htmlFor={`ask-input-${matchId}`} className="sr-only">
          Ask a question about this match
        </label>
        <input
          id={`ask-input-${matchId}`}
          type="text"
          maxLength={300}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Who is the top scorer?"
          className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--panel-elevated)] px-3 text-sm text-[var(--text)] placeholder:text-[var(--muted)]"
        />
        {voiceSupported && (
          <button
            type="button"
            onClick={toggleVoice}
            aria-label={listening ? 'Stop voice input' : `Ask with voice (${voiceLang})`}
            aria-pressed={listening}
            className={`control-btn min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center ${
              listening ? 'border-[var(--wicket)] text-[var(--wicket)]' : ''
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
        )}
        <button
          type="submit"
          disabled={loading || !question.trim()}
          aria-label="Ask question"
          className="cta-lime min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>

      {voiceNotice && (
        <p role="status" className="text-[11px] text-[var(--muted)]">
          {voiceNotice}
        </p>
      )}

      {error && (
        <p role="alert" className="text-xs text-[var(--wicket)]">
          {error}
        </p>
      )}

      {history.length > 0 && (
        <div className="custom-scroll max-h-[280px] space-y-2.5 overflow-y-auto pr-1">
          {history.map((item, idx) => (
            <article
              key={`${item.a.asOfSeq}-${idx}`}
              className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                item.a.grounded
                  ? 'border-[var(--connected)]/30 bg-[var(--connected)]/8'
                  : 'border-[var(--extra)]/35 bg-[var(--extra)]/8'
              }`}
            >
              <p className="font-semibold text-[var(--muted)]">{item.q}</p>
              <p className="text-sm leading-snug text-[var(--text)]">{item.a.answer}</p>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[var(--muted)]">
                <span className="inline-flex items-center gap-1">
                  {item.a.grounded ? (
                    <>
                      <ShieldCheck className="h-3.5 w-3.5 text-[var(--connected)]" aria-hidden="true" />
                      Answered from match data · {item.a.evidenceLabel}
                    </>
                  ) : (
                    <>
                      <AlertCircle className="h-3.5 w-3.5 text-[var(--extra)]" aria-hidden="true" />
                      Out of scope
                    </>
                  )}
                </span>
                {item.a.linkTab && onJumpTab && (
                  <button
                    type="button"
                    onClick={() => onJumpTab(item.a.linkTab!)}
                    className="font-semibold text-[var(--accent)] hover:underline"
                  >
                    View {item.a.linkTab}
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
