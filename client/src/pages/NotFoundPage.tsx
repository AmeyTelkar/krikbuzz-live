import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <main id="main-content" className="mx-auto max-w-md px-4 py-16 text-center">
      <div className="panel-surface p-8 space-y-4">
        <div className="font-display text-5xl font-bold text-[var(--accent)]">404</div>
        <h1 className="font-display text-xl font-bold">Out of bounds</h1>
        <p className="text-sm text-[var(--muted)]">
          That page is not on the scorecard. Head back to the live match.
        </p>
        <Link to="/" className="cta-lime inline-flex min-h-[44px] items-center px-5 text-sm">
          Back to live match
        </Link>
      </div>
    </main>
  );
}
