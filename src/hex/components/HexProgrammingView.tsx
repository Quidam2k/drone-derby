// One seat's programming turn: live board + their hand + 5 register slots.
// Tap a hand card to select it, then a register to place it; tap a filled
// register to take the card back. Locked registers show their held card.

import { useEffect, useMemo, useState } from 'react';
import type { Card, Facing, GameState, Program } from '../engine';
import {
  FACINGS,
  autoFillProgram,
  countCheckpoints,
  createRng,
  isLocked,
  previewPoses,
  racerDef,
  statsOf,
} from '../engine';
import { play } from '../../services/audio';
import { TurnTimer } from '../../components/online/TurnTimer';
import { HexBoardView } from './HexBoardView';
import { HexPlayerStrip } from './HexScreens';
import { ghostMarks } from './hexBoardShared';
import { CARD_GLYPH, CARD_LABEL } from './hexCards';
import { initialVisual } from './hexVisualState';
import { ReasonButton } from '../../components/ReasonButton';

function CardFace({ card, small }: { card: Card; small?: boolean }) {
  return (
    <span className={`card-face${small ? ' small' : ''}`}>
      <span className="card-glyph">{CARD_GLYPH[card.type]}</span>
      <span className="card-name">{CARD_LABEL[card.type]}</span>
      <span className="card-priority">{card.priority}</span>
    </span>
  );
}

/** Flat-top: 0 is straight up the board, then clockwise. */
const FACING_GLYPH: Record<Facing, string> = { 0: '↑', 1: '↗', 2: '↘', 3: '↓', 4: '↙', 5: '↖' };

interface HexProgrammingViewProps {
  game: GameState;
  seat: number;
  onSubmit: (program: Program, respawnFacing?: Facing, powerDown?: boolean) => void;
  /** Online timed games: epoch ms this turn auto-fills at. Absent/null = no clock. */
  turnDeadline?: number | null;
  /** Controller mode (the course is on a TV): board and strip start folded, cards first. */
  compactBoard?: boolean;
}

const NULL_PROGRAM: Program = [null, null, null, null, null];

export function HexProgrammingView({
  game,
  seat,
  onSubmit,
  turnDeadline,
  compactBoard = false,
}: HexProgrammingViewProps) {
  const [boardOpen, setBoardOpen] = useState(!compactBoard);
  const racer = game.racers[seat];
  const hand = game.hands[racer.player];
  const def = racerDef(racer.species);
  const isDown = racer.poweredDown === true;
  const [slots, setSlots] = useState<(Card | null)[]>([null, null, null, null, null]);
  const [selected, setSelected] = useState<Card | null>(null);
  // A just-respawned racer picks its facing (any of six) while programming.
  const choosingFacing = racer.justRespawned === true;
  const [respawnFacing, setRespawnFacing] = useState<Facing>(racer.facing);
  const [powerDown, setPowerDown] = useState(false);

  useEffect(() => {
    if (!isDown) play('card-deal');
  }, [isDown]);

  // The live board with the facing picker applied — purely visual until the
  // choice ships with the submission.
  const liveVisual = useMemo(() => {
    const v = initialVisual(game);
    if (choosingFacing) v.racers[seat] = { ...v.racers[seat], facing: respawnFacing };
    return v;
  }, [game, seat, choosingFacing, respawnFacing]);

  // Ghost preview: one numbered ghost per programmed register, at that
  // register's end pose — a solo engine run, so other racers are excluded.
  const ghosts = useMemo(() => {
    const poses = previewPoses(game, racer.player, slots, choosingFacing ? respawnFacing : undefined);
    if (poses.length === 0) return undefined;
    return { marks: ghostMarks(poses), seat, trail: [racer.pos, ...poses.map((p) => p.pos)] };
  }, [game, racer.player, racer.pos, slots, choosingFacing, respawnFacing, seat]);

  const placedIds = new Set(slots.filter((c): c is Card => c !== null).map((c) => c.id));
  const locked = (r: number) => isLocked(racer, r);
  const ready = slots.every((c, i) => locked(i + 1) || c !== null);

  const placeIn = (i: number) => {
    if (locked(i + 1)) return;
    if (slots[i]) {
      setSlots(slots.map((c, j) => (j === i ? null : c)));
      return;
    }
    if (!selected) return;
    setSlots(slots.map((c, j) => (j === i ? selected : c)));
    setSelected(null);
  };

  /** Tap a hand card twice (or with nothing else selected, once then a slot). */
  const pick = (card: Card) => {
    if (selected?.id !== card.id) return setSelected(card);
    // Second tap on the same card: drop it into the first free register.
    const free = slots.findIndex((c, i) => c === null && !locked(i + 1));
    if (free !== -1) setSlots(slots.map((c, j) => (j === free ? card : c)));
    setSelected(null);
  };

  const fillRest = () => {
    play('click');
    // Seeded from the turn so the same tap gives the same fill.
    setSlots(
      autoFillProgram(
        hand,
        racer.damage,
        slots,
        createRng(game.turn * 7919 + seat),
        statsOf(racer).lockFrom,
      ),
    );
    setSelected(null);
  };

  const submit = () => {
    play('click');
    onSubmit(
      slots.map((c, i) => (locked(i + 1) ? null : c)),
      choosingFacing ? respawnFacing : undefined,
      powerDown || undefined,
    );
  };

  const header = (title: string) => (
    <header className="programming-header">
      <h2>
        <span className="player-swatch" style={{ background: `var(--player-${seat})` }} />
        {racer.player}
        {def ? ` the ${def.name}` : ''} — {title}
      </h2>
      <TurnTimer deadline={turnDeadline ?? null} />
      {/* Controller mode only: the board is one tap away rather than gone. */}
      {compactBoard && (
        <button
          className="quiet board-toggle"
          onClick={() => setBoardOpen((o) => !o)}
          data-testid="board-toggle"
        >
          {boardOpen ? 'Hide board ▴' : 'Show board ▾'}
        </button>
      )}
      {def && (
        <p className="racer-traits" data-testid="racer-traits">
          <span className="racer-perk">▲ {def.perk}</span>{' '}
          <span className="racer-flaw">▼ {def.flaw}</span>
        </p>
      )}
    </header>
  );

  if (isDown) {
    const choose = (stay: boolean) => {
      play('click');
      onSubmit(NULL_PROGRAM, undefined, stay);
    };
    return (
      <div className="screen programming-screen">
        {header(`turn ${game.turn}: resting`)}
        {boardOpen && (
          <div className="game-layout">
            <HexBoardView board={game.board} visual={liveVisual} />
            <HexPlayerStrip visual={liveVisual} checkpointTarget={countCheckpoints(game.board)} activeSeat={seat} />
          </div>
        )}
        <div className="powered-down-panel" data-testid="powered-down-choice">
          <p className="powered-down-note">
            Your racer is resting — all damage clears as the turn starts, but it can't move, and
            the course and the other racers can still push and hit it.
          </p>
          <div className="powered-down-buttons">
            <button className="primary" onClick={() => choose(true)} data-testid="stay-powered-down">
              ⏻ Keep resting
            </button>
            <button className="primary" onClick={() => choose(false)} data-testid="wake-up">
              Get up
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="screen programming-screen">
      {header(`program turn ${game.turn}`)}

      {boardOpen && (
        <div className="game-layout">
          <HexBoardView board={game.board} visual={liveVisual} ghosts={ghosts} />
          <HexPlayerStrip visual={liveVisual} checkpointTarget={countCheckpoints(game.board)} activeSeat={seat} />
        </div>
      )}

      {choosingFacing && (
        <div className="respawn-facing-row" data-testid="respawn-facing">
          <span className="respawn-facing-label">Back in the race — face:</span>
          {FACINGS.map((f) => (
            <button
              key={f}
              className={respawnFacing === f ? 'selected' : ''}
              onClick={() => {
                play('click');
                setRespawnFacing(f);
              }}
              title={`face ${FACING_GLYPH[f]}`}
              data-testid={`respawn-facing-${f}`}
            >
              {FACING_GLYPH[f]}
            </button>
          ))}
        </div>
      )}

      {ghosts && boardOpen && (
        <p className="ghost-caption" data-testid="ghost-caption">
          Numbered ghosts show where you end each register — course effects included, assumes no
          pushes from other racers.
        </p>
      )}

      <div className="registers" data-testid="registers">
        {slots.map((slot, i) => {
          const isLocked = locked(i + 1);
          const held = isLocked ? racer.lockedRegisters[i] : slot;
          return (
            <ReasonButton
              key={i}
              className={`register-slot${isLocked ? ' locked' : ''}${held ? ' filled' : ''}`}
              onClick={() => placeIn(i)}
              disabledReason={isLocked ? 'Locked by damage: this card stays until you repair' : null}
              reasonShown
              data-testid={`register-${i + 1}`}
            >
              <span className="register-label">{isLocked ? `🔒 ${i + 1}` : i + 1}</span>
              {held ? <CardFace card={held} small /> : <span className="register-empty">—</span>}
            </ReasonButton>
          );
        })}
      </div>

      <div className="hand" data-testid="hand">
        {hand.map((card) => {
          const placed = placedIds.has(card.id);
          return (
            <ReasonButton
              key={card.id}
              className={`hand-card${selected?.id === card.id ? ' selected' : ''}${placed ? ' placed' : ''}`}
              disabledReason={placed ? 'Already in a register' : null}
              reasonShown
              onClick={() => pick(card)}
              data-testid={`card-${card.id}`}
              data-card-type={card.type}
            >
              <CardFace card={card} />
            </ReasonButton>
          );
        })}
      </div>

      <div className="programming-footer">
        <ReasonButton
          className="quiet"
          disabledReason={ready ? 'Every register is already set.' : null}
          onClick={fillRest}
          data-testid="fill-rest"
        >
          Fill the rest for me
        </ReasonButton>
        <button
          className={`power-down-toggle${powerDown ? ' selected' : ''}`}
          onClick={() => {
            play('click');
            setPowerDown(!powerDown);
          }}
          title="Rest next turn: your racer sheds ALL damage but can't move or shoot, while the course still acts on it"
          data-testid="power-down-toggle"
        >
          ⏻ Rest next turn{powerDown ? ' ✓' : ''}
        </button>
        <span className="hint">
          {selected
            ? 'Tap a register to place the card'
            : ready
              ? 'All registers set'
              : 'Select a card from your hand'}
        </span>
        <ReasonButton
          className="primary"
          disabledReason={ready ? null : 'Fill all five registers first.'}
          onClick={submit}
          data-testid="submit-program"
        >
          Submit program
        </ReasonButton>
      </div>
    </div>
  );
}
