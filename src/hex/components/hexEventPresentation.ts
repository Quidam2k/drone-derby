// How a HexEvent presents itself: how long it holds the screen, what the
// caption says, and which sound clip it plays. Timings are the
// classic replay's, so the two games feel the same.

import type { HexBoardDef, HexEvent } from '../engine';
import { tileAt } from '../engine';
import type { SoundName } from '../../services/audio';
import { CARD_LABEL } from './hexCards';
import { bumpCaption } from '../../components/replay/eventPresentation';

/** Milliseconds each event holds the screen at 1× speed. */
export function eventDuration(e: HexEvent): number {
  switch (e.type) {
    case 'turn-started':
    case 'turn-ended':
      return 400;
    case 'register-started':
      return 550;
    case 'card-revealed':
      return 450;
    case 'racer-moved':
    case 'conveyor-moved':
      return 420;
    case 'racer-teleported':
      return 550;
    case 'repulsed':
      return 450;
    case 'racer-rotated':
    case 'gear-rotated':
    case 'conveyor-rotated':
      return 380;
    case 'racer-blocked':
    case 'pusher-fired':
    case 'crusher-crushed':
      return 450;
    case 'conveyor-bumped':
      // In, bump, back: a little longer than a wall bump so both riders read.
      return 650;
    case 'laser-fired':
      return 550;
    case 'damage':
    case 'repair':
      return 300;
    case 'register-locked':
    case 'register-unlocked':
      return 600;
    case 'racer-fell':
    case 'racer-destroyed':
    case 'player-eliminated':
      return 750;
    case 'life-lost':
      return 400;
    case 'racer-respawned':
      return 550;
    case 'racer-materialized':
      return 450;
    case 'racer-powered-down':
    case 'racer-powered-up':
      return 500;
    case 'checkpoint-claimed':
      return 650;
    case 'game-won':
      return 900;
    default:
      // An event this build doesn't know (a newer server): a short beat, no crash.
      return 400;
  }
}

/**
 * `limitOf` gives a player's destroy-at damage (racers differ); without it
 * the plain racer's 10 is shown.
 */
export function caption(e: HexEvent, limitOf: (player: string) => number = () => 10): string {
  switch (e.type) {
    case 'turn-started':
      return `Turn ${e.turn} begins`;
    case 'register-started':
      return `Register ${e.register}`;
    case 'card-revealed':
      return `${e.player} reveals ${CARD_LABEL[e.card.type]} (${e.card.priority})`;
    case 'racer-moved':
      if (e.leap) return `${e.player} leaps`;
      return e.pushed ? `${e.player} is pushed` : `${e.player} moves`;
    case 'racer-blocked':
      return `${e.player} bumps into a wall`;
    case 'conveyor-bumped':
      return bumpCaption(e.reason, e.riders.map((r) => r.player), 'racer');
    case 'racer-rotated':
      return `${e.player} turns`;
    case 'conveyor-moved':
      return e.express ? `The fast column carries ${e.player}` : `The column carries ${e.player}`;
    case 'gear-rotated':
      return `${e.player} is spun around`;
    case 'conveyor-rotated':
      return `The bend swings ${e.player} around`;
    case 'pusher-fired':
      return `${e.player} is shoved`;
    case 'crusher-crushed':
      return `${e.player} is crushed!`;
    case 'racer-teleported':
      return e.via === 'portal' ? `${e.player} slips through the portal` : `${e.player} is hurled forward`;
    case 'repulsed':
      return `${e.player} is flung back`;
    case 'laser-fired': {
      if (e.source === 'board') return e.hit ? `Magic missiles hit ${e.hit}` : 'Magic missiles fly';
      return e.hit ? `${e.shooter}'s blowgun hits ${e.hit}` : `${e.shooter} fires`;
    }
    case 'damage':
      if (e.source === 'spines') {
        return `${e.player} is pricked by spines (${e.total}/${limitOf(e.player)})`;
      }
      if (e.source === 'bully') {
        return `${e.player} is roughed up by the shove (${e.total}/${limitOf(e.player)})`;
      }
      return `${e.player} takes ${e.amount} damage (${e.total}/${limitOf(e.player)})`;
    case 'repair':
      return `${e.player} mends ${e.amount} damage (${e.total}/${limitOf(e.player)})`;
    case 'register-locked':
      return `${e.player}'s register ${e.register} locks!`;
    case 'register-unlocked':
      return `${e.player}'s register ${e.register} unlocks!`;
    case 'racer-fell':
      return e.cause === 'pit' ? `${e.player} falls into a pit!` : `${e.player} tumbles off the course!`;
    case 'racer-destroyed':
      return `${e.player} is knocked out!`;
    case 'life-lost':
      return `${e.player} loses a life (${e.remaining} left)`;
    case 'player-eliminated':
      return `${e.player} is out of the race!`;
    case 'racer-respawned':
      return e.virtual
        ? `${e.player} is back in the race — virtual, sharing the archive`
        : `${e.player} is back in the race`;
    case 'racer-materialized':
      return `${e.player} is solid again`;
    case 'racer-powered-down':
      return `${e.player} rests next turn`;
    case 'racer-powered-up':
      return `${e.player} is up again`;
    case 'checkpoint-claimed':
      return `${e.player} claims flag ${e.checkpoint}!`;
    case 'game-won':
      return e.reason === 'checkpoints'
        ? `${e.player} wins — every flag claimed!`
        : `${e.player} wins — last racer standing!`;
    case 'turn-ended':
      return `Turn ${e.turn} complete`;
    default:
      // An event this build doesn't know (a newer server): no caption, no crash.
      return '';
  }
}

/**
 * The woodland set (hh-*) where a critter or a hedgerow piece makes the noise;
 * the shared classic clips for the game's bookkeeping (cards, registers,
 * flags, lives). `board` tells a water current from an ant column; without it
 * every belt rustles. Null = silent.
 */
export function eventSound(
  e: HexEvent,
  board?: HexBoardDef,
): { name: SoundName; pitch?: number } | null {
  switch (e.type) {
    case 'card-revealed':
      return { name: 'card-flip' };
    case 'racer-moved':
      if (e.pushed) return { name: 'bump' };
      return e.leap ? { name: 'hh-scamper', pitch: 0.85 } : { name: 'hh-scamper' };
    case 'racer-rotated':
      return { name: 'servo', pitch: 1.2 };
    case 'racer-blocked':
    case 'conveyor-bumped':
    case 'pusher-fired':
    case 'crusher-crushed':
    case 'repulsed':
      return { name: 'bump' };
    case 'conveyor-moved':
      if (board && tileAt(board, e.from)?.kind === 'water') return { name: 'hh-splash' };
      return { name: 'hh-rustle', pitch: e.express ? 1.3 : 1 };
    case 'gear-rotated':
    case 'conveyor-rotated':
      return { name: 'gear' };
    case 'laser-fired':
      return { name: e.source === 'board' ? 'hh-missile' : 'hh-puff' };
    case 'damage':
      return { name: 'hh-squeak' };
    case 'register-locked':
      return { name: 'lock' };
    case 'racer-fell':
      return { name: e.cause === 'pit' ? 'hh-snap' : 'hh-fall' };
    case 'racer-destroyed':
      return { name: 'hh-fall' };
    case 'life-lost':
      return { name: 'life-lost' };
    case 'player-eliminated':
      return { name: 'eliminated' };
    case 'racer-respawned':
    case 'racer-teleported':
      return { name: 'respawn' };
    case 'checkpoint-claimed':
      return { name: 'checkpoint' };
    case 'game-won':
      return { name: 'fanfare' };
    default:
      return null;
  }
}
