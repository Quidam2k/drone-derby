// The sound control. Sounds start off (and a browser only allows them after a
// tap), so while they are off this is a labelled button, not a bare icon: at
// two playtests nobody found the 🔇.
import { useSyncExternalStore } from 'react';
import { setMuted, soundOn, subscribeAudio, turnSoundOn } from '../../services/audio';

export function SoundButton() {
  const on = useSyncExternalStore(subscribeAudio, soundOn, () => false);
  return on ? (
    <button className="mute-btn" onClick={() => setMuted(true)} title="Turn sound off" data-testid="sound-toggle">
      🔊
    </button>
  ) : (
    <button className="sound-on-btn" onClick={turnSoundOn} title="Turn sound on" data-testid="sound-toggle">
      🔇 Turn sound on
    </button>
  );
}
