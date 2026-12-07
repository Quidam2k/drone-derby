// Shared bits for the online screens: the sign-in gate, remembered display
// name, and error-message cleanup for Convex mutation failures.

import { useState, type ReactNode } from 'react';
import { useConvexAuth } from 'convex/react';
import { useAuthActions } from '@convex-dev/auth/react';
import { ReasonButton } from '../ReasonButton';
import { HeroLineup } from '../HeroLineup'; // #7555
import { CardArt, cardFamily, type CardMotion } from '../cardArt/CardArt'; // #7555

const NAME_KEY = 'droneDerby.name';

export function useSavedName(): [string, (n: string) => void] {
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  return [
    name,
    (n: string) => {
      setName(n);
      localStorage.setItem(NAME_KEY, n);
    },
  ];
}

/** Server errors arrive as "[Request ID …] Server Error Uncaught Error: <msg> at …". */
export function errorMessage(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  const m = raw.match(/Uncaught Error: (.+?)(?:\s+at\s|$)/s);
  return m ? m[1].trim() : raw;
}

export function CenterNote({ children }: { children: ReactNode }) {
  return (
    <div className="screen center-screen">
      <p className="subtitle">{children}</p>
    </div>
  );
}

/**
 * Renders children only when signed in; otherwise a guest sign-in card.
 * Magic link + Google get added here (and in convex/auth.ts) once their
 * credentials are configured — nothing downstream cares which provider
 * produced the userId.
 */
export function SignInGate({ children }: { children: ReactNode }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const { signIn } = useAuthActions();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (isLoading) return <CenterNote>Connecting…</CenterNote>;
  if (isAuthenticated) return <>{children}</>;

  return (
    <div className="screen center-screen">
      {/* The cast of both games (glow-up G3, #7555). */}
      <HeroLineup />
      <h1 className="title brand">Drone Derby</h1>
      <p className="subtitle">Program your robot. Survive the factory. Beat your friends.</p>
      <ReasonButton
        className="primary big"
        disabledReason={busy ? 'Signing in…' : null}
        data-testid="guest-signin"
        onClick={() => {
          setBusy(true);
          setError(null);
          signIn('anonymous').catch((e: unknown) => {
            setError(errorMessage(e));
            setBusy(false);
          });
        }}
      >
        Play as guest
      </ReasonButton>
      <p className="setup-hint">
        Guest games live on this device. Email &amp; Google sign-in are coming soon.
      </p>
      {error && <p className="error-note">{error}</p>}
      <HowATurnWorks />
    </div>
  );
}

/** Three steps under the front door (glow-up G1b, #7555), in the cards' own colours. */
function HowATurnWorks() {
  const steps: { motion: CardMotion; title: string; text: string }[] = [
    { motion: { kind: 'forward', steps: 2 }, title: 'Program', text: 'Lay five cards face down: moves and turns.' },
    { motion: { kind: 'turn', degrees: 90 }, title: 'Reveal', text: 'Everyone flips at once. Highest priority goes first.' },
    { motion: { kind: 'turn', degrees: 180 }, title: 'Race', text: 'Belts, gears, lasers and pushers do the rest. Touch the flags in order.' },
  ];
  return (
    <ol className="how-turn" aria-label="How a turn works">
      {steps.map((s, i) => (
        <li key={s.title} className="how-turn-step">
          <span className="card-face how-turn-card" data-family={cardFamily(s.motion)} aria-hidden="true">
            <CardArt motion={s.motion} size={34} className="card-glyph" />
            <span className="card-priority">{i + 1}</span>
          </span>
          <span className="how-turn-text">
            <strong>{s.title}</strong>
            <span>{s.text}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
