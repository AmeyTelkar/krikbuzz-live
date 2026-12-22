import { useRef, useState } from 'react';
import { Mic, MicOff, Send, ShieldCheck, AlertCircle } from 'lucide-react';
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
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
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
  const [history, setHistory] = useState<Array<{ q: string; a: AskResult }>>([]);
  const [listening, setListening] = useState(false);
  const recRef = useRef<SpeechRecognitionLike | null>(null);

  const voiceSupported = typeof window !== 'undefined' && getSpeechCtor() !== null;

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
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to answer right now.');
    } finally {
      setLoading(false);
    }
  };

  const toggleVoice = () => {
    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }
    const Ctor = getSpeechCtor();
    if (!Ctor) return;
    try {
      const rec = new Ctor();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.onresult = (e) => {
        const transcript = e.results[0]?.[0]?.transcript ?? '';
        if (transcript) setQuestion(transcript); // editable before submission!
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  return (
    <section className="panel-surface p-4 space-y-3" aria-label="Ask the match">
      <div>
        <h2 className="font-display text-base font-bold">Ask the match</h2>
        <p className="text-[11px] text-[var(--muted)]">
          Verified answers computed strictly from stored ball data.
        </p>
      </div>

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
            aria-label={listening ? 'Stop voice input' : 'Ask with voice'}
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
