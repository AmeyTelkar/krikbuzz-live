import { lazy, Suspense, useCallback, useState } from 'react';
import { Link, Route, Routes, useMatch, useParams } from 'react-router-dom';
import { Moon, Sun, LogOut, Shield, Calendar } from 'lucide-react';
import { useAuth } from './lib/auth';
import { useTheme } from './lib/theme';
import { BrandMark } from './components/Graphics';
import { AuthSheet } from './components/AuthSheet';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PushBell } from './components/PushBell';
import { SwUpdateBanner } from './components/SwUpdateBanner';
import { LiveMatchPage } from './pages/LiveMatchPage';
import { MatchesPage } from './pages/MatchesPage';
import { NotFoundPage } from './pages/NotFoundPage';

const AdminPage = lazy(() =>
  import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })),
);

function MatchDetailWrapper({ onConnectionChange }: { onConnectionChange: (n: React.ReactNode) => void }) {
  const { id } = useParams();
  return <LiveMatchPage matchId={id ?? 'demo'} onConnectionChange={onConnectionChange} />;
}

export function App() {
  const { user, isAuthenticated, openAuth, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [headerPill, setHeaderPill] = useState<React.ReactNode>(null);
  const routeMatch = useMatch('/matches/:id');
  const activeMatchId = routeMatch?.params.id ?? 'demo';

  const handlePill = useCallback((node: React.ReactNode) => {
    setHeaderPill(node);
  }, []);

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col">
        <SwUpdateBanner />
        <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--header-bg)] backdrop-blur-md">
          <div className="mx-auto flex h-[56px] max-w-[1260px] items-center justify-between gap-2 px-3.5 sm:px-6">
            <div className="flex items-center gap-3 min-w-0">
              <Link to="/" className="flex items-center gap-2 shrink-0">
                <BrandMark size={28} />
                <span className="font-display text-base font-bold tracking-tight whitespace-nowrap">
                  Krikbuzz <span className="text-[var(--accent)]">Live</span>
                </span>
              </Link>
              <Link
                to="/matches"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-[var(--muted)] hover:bg-[var(--control)] hover:text-[var(--text)]"
                aria-label="Matches"
              >
                <Calendar className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Matches</span>
              </Link>
              {isAuthenticated && user?.role === 'admin' && (
                <Link
                  to="/admin"
                  aria-label="Admin Console"
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[var(--muted)] hover:bg-[var(--control)] hover:text-[var(--text)]"
                >
                  <Shield className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Admin</span>
                </Link>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="hidden xs:block sm:block">{headerPill}</div>

              <PushBell matchId={activeMatchId} />

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
                className="control-btn h-9 w-9 flex items-center justify-center"
              >
                {theme === 'light' ? (
                  <Moon className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Sun className="h-4 w-4" aria-hidden="true" />
                )}
              </button>

              {isAuthenticated && user ? (
                <div className="flex items-center gap-1.5">
                  <span
                    title={`${user.name} (${user.role})`}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent)] text-xs font-bold text-[var(--accent-ink)]"
                  >
                    {user.initials}
                  </span>
                  <button
                    type="button"
                    onClick={logout}
                    aria-label="Sign out"
                    className="control-btn h-9 w-9 flex items-center justify-center"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => openAuth('login')}
                  className="cta-lime min-h-[36px] px-3 text-xs whitespace-nowrap"
                >
                  Sign in
                </button>
              )}
            </div>
          </div>
        </header>

        <div className="flex-1">
          <Routes>
            <Route path="/" element={<LiveMatchPage matchId="demo" onConnectionChange={handlePill} />} />
            <Route path="/matches" element={<MatchesPage />} />
            <Route
              path="/matches/:id"
              element={<MatchDetailWrapper onConnectionChange={handlePill} />}
            />
            <Route
              path="/admin"
              element={
                <Suspense fallback={<div className="mx-auto max-w-4xl p-6 text-sm">Loading…</div>}>
                  <AdminPage />
                </Suspense>
              }
            />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </div>

        <AuthSheet />
      </div>
    </ErrorBoundary>
  );
}
