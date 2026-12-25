import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LogOut, Mail, Shield, User, X } from 'lucide-react';
import type { PublicUser } from '@krikbuzz/shared';

export function ProfileMenu({
  user,
  onLogout,
}: {
  user: PublicUser;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open]);

  const isAdmin = user.role === 'admin';

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={`Account menu for ${user.name}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent)] text-xs font-bold text-[var(--accent-ink)] ring-2 ring-transparent transition hover:ring-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        {user.initials}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Account profile"
          className="absolute right-0 top-11 z-50 w-[min(92vw,280px)] rounded-2xl border border-[var(--border-strong)] bg-[var(--popover-bg)] p-4 shadow-2xl space-y-3 text-xs"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                aria-hidden="true"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-sm font-bold text-[var(--accent-ink)]"
              >
                {user.initials}
              </div>
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-bold text-[var(--text)]">
                  {user.name}
                </p>
                <span
                  className={`mt-0.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                    isAdmin
                      ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                      : 'bg-[var(--control)] text-[var(--muted)]'
                  }`}
                >
                  {isAdmin ? (
                    <Shield className="h-2.5 w-2.5" aria-hidden="true" />
                  ) : (
                    <User className="h-2.5 w-2.5" aria-hidden="true" />
                  )}
                  {isAdmin ? 'Admin' : 'Fan'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close profile menu"
              className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--control)] hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--control)]/45 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              <Mail className="h-3 w-3 shrink-0" aria-hidden="true" />
              Signed in as
            </div>
            <p className="mt-0.5 break-all text-xs font-semibold text-[var(--text)]">
              {user.email}
            </p>
          </div>

          <div className="space-y-1.5 pt-0.5">
            {isAdmin && (
              <Link
                to="/admin"
                onClick={() => setOpen(false)}
                className="control-btn flex min-h-[38px] w-full items-center justify-center gap-1.5 px-3 text-xs font-semibold"
              >
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                Open Admin Console
              </Link>
            )}
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onLogout();
              }}
              className="flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--wicket)] px-3 text-xs font-semibold text-white transition hover:opacity-90"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
