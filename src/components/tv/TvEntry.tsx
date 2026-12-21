// #/tv — the TV's start page (#8383). A TV browser types the short address
// drone-derby.pages.dev/tv, then the game code with the remote.
// The game itself is #/tv/<code> (TvScreen), which also reports a code that
// matches no game, so this page only has to get the code right.

import { useEffect, useState } from 'react';
import { navigate, TV_SHORT_ADDRESS, tvCodeFrom } from '../../services/route';
import { ReasonButton } from '../ReasonButton';

export function TvEntry() {
  const [text, setText] = useState('');
  const code = tvCodeFrom(text);

  // Same TV sizing as the TV screen itself (#7127): rem scales to the screen.
  useEffect(() => {
    document.documentElement.classList.add('tv-mode');
    return () => document.documentElement.classList.remove('tv-mode');
  }, []);

  const go = () => {
    if (code) navigate(`#/tv/${code}`);
  };

  return (
    <div className="screen center-screen tv-screen tv-entry">
      <h1 className="title brand">Drone Derby</h1>
      <p className="subtitle">Type the game code to put it on this screen</p>
      <input
        className="tv-entry-input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') go();
        }}
        placeholder="abc234"
        aria-label="Game code"
        autoFocus
        autoCapitalize="none"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        data-testid="tv-entry-input"
      />
      <ReasonButton
        className="primary"
        disabledReason={code ? null : 'Type the game code first.'}
        onClick={go}
        data-testid="tv-entry-go"
      >
        📺 Show the game
      </ReasonButton>
      <p className="setup-hint">
        The host finds the code in their game lobby. This page is always {TV_SHORT_ADDRESS}
      </p>
    </div>
  );
}
