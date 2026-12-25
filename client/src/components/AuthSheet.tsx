import { motion, AnimatePresence } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Shield, User, X } from 'lucide-react';
import type { PublicUser } from '@krikbuzz/shared';
import { apiRequest, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';

type AuthPortal = 'fan' | 'admin';

export function AuthSheet() {
  const { authModalOpen, authMode, closeAuth, setSession } = useAuth();
  const navigate = useNavigate();
  const [portal, setPortal] = useState<AuthPortal>('fan');
  const [mode, setMode] = useState<'login' | 'signup'>(authMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setMode(authMode);
    setError(null);
    if (authModalOpen && window.location.pathname === '/admin') {
      setPortal('admin');
    } else if (authModalOpen) {
      setPortal('fan');
    }
  }, [authMode, authModalOpen]);

  useEffect(() => {
    if (!authModalOpen) return;
    firstInputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAuth();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [authModalOpen, closeAuth]);

  if (!authModalOpen) return null;

  const isAdminPortal = portal === 'admin';
  const effectiveMode = isAdminPortal ? 'login' : mode;

  const switchPortal = (next: AuthPortal) => {
    setPortal(next);
    setError(null);
    if (next === 'admin') {
      setMode('login');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    const trimmedName = name.trim();
    if (!trimmedEmail || !password) {
      setError('Please enter both email and password.');
      return;
    }

    setPending(true);
    setError(null);
    try {
      const path = effectiveMode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const payload =
        effectiveMode === 'signup'
          ? { name: trimmedName, email: trimmedEmail, password }
          : { email: trimmedEmail, password };
      const res = await apiRequest<{ token: string; user: PublicUser }>(path, {
        method: 'POST',
        body: payload,
      });

      if (isAdminPortal && res.user.role !== 'admin') {
        setError(
          `This account has role "${res.user.role}". Switch to the Fan tab or sign in with an admin account.`,
        );
        return;
      }

      setSession(res.token, res.user);
      setPassword('');

      if (isAdminPortal && res.user.role === 'admin') {
        navigate('/admin');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed. Please try again.');
    } finally {
      setPending(false);
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16 }}
        className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-dialog-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) closeAuth();
        }}
      >
        <motion.div
          initial={{ y: 20, opacity: 0.92, scale: 0.98 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="panel-surface w-full max-w-md rounded-b-none rounded-t-3xl p-5 sm:rounded-2xl"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border)]">
            <h2 id="auth-dialog-title" className="font-display text-xl font-bold">
              {isAdminPortal
                ? 'Admin sign in'
                : effectiveMode === 'signup'
                  ? 'Create fan account'
                  : 'Sign in to Krikbuzz Live'}
            </h2>
            <button
              type="button"
              onClick={closeAuth}
              aria-label="Close sign in dialog"
              className="control-btn h-10 w-10 flex items-center justify-center"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Dedicated Fan vs Admin portal switcher */}
          <div
            className="mt-3.5 grid grid-cols-2 gap-1 rounded-xl border border-[var(--border)] bg-[var(--control)]/60 p-1"
            role="tablist"
            aria-label="Account login type"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isAdminPortal}
              onClick={() => switchPortal('fan')}
              className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition ${
                !isAdminPortal
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <User className="h-3.5 w-3.5" aria-hidden="true" />
              Fan Login
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isAdminPortal}
              onClick={() => switchPortal('admin')}
              className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition ${
                isAdminPortal
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              Admin Login
            </button>
          </div>

          {isAdminPortal && (
            <p className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--control)]/45 px-3 py-2 text-[11px] leading-snug text-[var(--muted)]">
              Restricted evaluator admin login — redirects straight to <code>/admin</code> after
              server verification. No public admin signup.
            </p>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3.5">
            {effectiveMode === 'signup' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-xs font-semibold text-[var(--muted)] mb-1"
                >
                  Display name
                </label>
                <input
                  ref={firstInputRef}
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  required
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--panel-elevated)] px-3 text-sm text-[var(--text)]"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-semibold text-[var(--muted)] mb-1"
              >
                {isAdminPortal ? 'Admin email' : 'Email'}
              </label>
              <input
                ref={effectiveMode === 'login' ? firstInputRef : undefined}
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                placeholder={isAdminPortal ? 'admin@krikbuzz.demo' : 'fan@krikbuzz.demo'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--panel-elevated)] px-3 text-sm text-[var(--text)] placeholder:text-[var(--muted)]/60"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-semibold text-[var(--muted)] mb-1"
              >
                Password {effectiveMode === 'signup' ? '(min 8 characters)' : ''}
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={effectiveMode === 'signup' ? 'new-password' : 'current-password'}
                  required
                  minLength={effectiveMode === 'signup' ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--panel-elevated)] pl-3 pr-11 text-sm text-[var(--text)]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--text)]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-lg bg-[var(--wicket)]/15 px-3 py-2 text-xs text-[var(--wicket)]"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={pending}
              className="cta-lime min-h-[46px] w-full text-sm"
            >
              {pending
                ? 'Please wait…'
                : isAdminPortal
                  ? 'Sign in to Admin Console'
                  : effectiveMode === 'signup'
                    ? 'Create account'
                    : 'Sign in'}
            </button>
          </form>

          {!isAdminPortal && (
            <div className="mt-4 text-center text-xs text-[var(--muted)]">
              {effectiveMode === 'signup' ? (
                <>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                    }}
                    className="font-semibold text-[var(--accent)] hover:underline"
                  >
                    Sign in
                  </button>
                </>
              ) : (
                <>
                  New here?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signup');
                      setError(null);
                    }}
                    className="font-semibold text-[var(--accent)] hover:underline"
                  >
                    Create a free fan account
                  </button>
                </>
              )}
            </div>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
