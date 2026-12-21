// #8398 — Back for the installed app, which has no browser back button.
// Mounted once in App; renders nothing in a normal browser tab. On the TV
// routes it is smaller and fainter (out of the board's way) and Escape /
// Backspace work too.

import { useEffect } from 'react';
import { useRoute, navigate } from '../services/route';
import { backAction, isStandaloneApp, isTvRoute, keyGoesBack, showAppBack } from '../services/appBack';
import './appBack.css';

function goBack() {
  if (backAction(window.history.length) === 'back') window.history.back();
  else navigate('#/');
}

export function AppBackButton() {
  const route = useRoute();
  const show = showAppBack(route.name, isStandaloneApp());

  useEffect(() => {
    if (!show) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !keyGoesBack(route.name, e.key, e.target)) return;
      e.preventDefault();
      goBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [show, route.name]);

  if (!show) return null;
  return (
    <button
      type="button"
      className={`app-back-btn${isTvRoute(route.name) ? ' on-tv' : ''}`}
      data-testid="app-back"
      aria-label="Back"
      title="Back"
      onClick={goBack}
    >
      ‹ Back
    </button>
  );
}
