// One seat's programming turn: live board + their hand + 5 register slots.
// A card goes into a register by: tap it then tap a register, tap it twice
// (first free register), drag it onto a register, or Enter/Space on it.
// A placed card leaves the hand; tap a filled register to take it back.
// Locked registers show their held card.

import { useEffect, useMemo, useState } from 'react';
import { useUpdateHold } from '../../services/useUpdateHold'; // #8234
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
import { setFocusPlayer } from '../../services/viewSettings';
import { TurnTimer } from '../../components/online/TurnTimer';
import { HexBoardView } from './HexBoardView';
import { HexPlayerStrip } from './HexScreens';
import { ghostMarks } from './hexBoardShared';
import { CARD_HELP, CARD_LABEL, CARD_MOTION } from './hexCards';
import { CardArt, cardFamily } from '../../components/cardArt/CardArt';
import { cardTitle } from '../../components/cards';
import { TurnsHelp } from '../../components/help/HelpPanels';
import { HEX_PRIORITY_ORDER, HexBoardLegend } from './HexBoardLegend';
import { initialVisual } from './hexVisualState';
import { ReasonButton } from '../../components/ReasonButton';
import { useCardDrag } from '../../components/programming/cardDrag';
import { firstFree, placeCard } from '../../components/programming/placement';
import { COUCH_BOARD_HINT, CouchViewSwitch, type CouchView } from '../../components/programming/CouchViewSwitch';

function CardFace({ card, small }: { card: Card; small?: boolean }) {
  return (
    <span
      className={`card-face${small ? ' small' : ''}`}
      data-family={cardFamily(CARD_MOTION[card.type])}
      title={cardTitle(CARD_LABEL[card.type], CARD_HELP[card.type], card.priority, HEX_PRIORITY_ORDER)}
    >
      <CardArt motion={CARD_MOTION[card.type]} size={small ? 26 : 34} className="card-glyph" />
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
  // Controller mode: the phone shows ONE of program / board at a time (#16450).
  const [couchView, setCouchView] = useState<CouchView>('program');
  const boardOpen = !compactBoard || couchView === 'board';
  const programOpen = !compactBoard || couchView === 'program';
  const racer = game.racers[seat];
  const hand = game.hands[racer.player];
  const def = racerDef(racer.species);
  const isDown = racer.poweredDown === true;
  const [slots, setSlots] = useState<(Card | null)[]>([null, null, null, null, null]);
  useUpdateHold(slots.some((c) => c !== null)); // #8234: never reload a half-filled program
  const [selected, setSelected] = useState<Card | null>(null);
  // A just-respawned racer picks its facing (any of six) while programming.
  const choosingFacing = racer.justRespawned === true;
  const [respawnFacing, setRespawnFacing] = useState<Facing>(racer.facing);
  const [powerDown, setPowerDown] = useState(false);

  // Whoever is programming is "me" for the 3D camera's My-racer lock, in
  // hot-seat and online alike; cleared on the way out so a pass-and-play
  // replay doesn't inherit the last seat (HexOnlineGame re-asserts its own).
  useEffect(() => {
    setFocusPlayer(racer.player);
    return () => setFocusPlayer(null);
  }, [racer.player]);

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

  const lockedAt = (i: number) => locked(i + 1);

  const placeIn = (i: number) => {
    if (locked(i + 1)) return;
    if (slots[i]) {
      setSlots(slots.map((c, j) => (j === i ? null : c)));
      return;
    }
    if (!selected) return;
    setSlots(placeCard(slots, selected, i, lockedAt));
    setSelected(null);
  };

  /** Straight into the first free register (second tap, Enter/Space). */
  const placeNext = (card: Card) => {
    const free = firstFree(slots, lockedAt);
    if (free !== -1) setSlots(placeCard(slots, card, free, lockedAt));
    setSelected(null);
  };

  /** First tap selects; a second tap on the same card places it. */
  const pick = (card: Card) => {
    if (selected?.id === card.id) placeNext(card);
    else setSelected(card);
  };

  const dragProps = useCardDrag((cardId, i) => {
    const card = hand.find((c) => c.id === cardId);
    if (!card) return;
    setSlots((current) => placeCard(current, card, i, lockedAt));
    setSelected(null);
  });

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
      {/* Controller mode only: Program | Board, so the board is private on the phone. */}
      {compactBoard && <CouchViewSwitch view={couchView} onChange={setCouchView} />}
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
      {header(`turn ${game.turn}`)}

      {boardOpen && (
        <div className="game-layout">
          <HexBoardView board={game.board} visual={liveVisual} ghosts={ghosts} />
          <HexPlayerStrip visual={liveVisual} checkpointTarget={countCheckpoints(game.board)} activeSeat={seat} />
        </div>
      )}
      {compactBoard && couchView === 'board' && <p className="hint couch-board-hint">{COUCH_BOARD_HINT}</p>}
      {boardOpen && <HexBoardLegend board={game.board} />}

      {programOpen && (
        <>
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

          <TurnsHelp game="hex" handSize={hand.length} />

          <p className="registers-label" data-testid="registers-label">
            Your program: one card per register. Registers 1–5 are the five phases of this turn and
            run in order once everyone submits.
          </p>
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
                  data-register={i}
                  data-testid={`register-${i + 1}`}
                >
                  <span className="register-label">{isLocked ? `🔒 ${i + 1}` : i + 1}</span>
                  {held ? <CardFace card={held} small /> : <span className="register-empty">—</span>}
                </ReasonButton>
              );
            })}
          </div>

          <div className="submit-row">
            <ReasonButton
              className="primary big submit-program"
              disabledReason={ready ? null : 'Fill all five registers first.'}
              onClick={submit}
              data-testid="submit-program"
            >
              {ready ? 'Submit program ✓' : 'Submit program'}
            </ReasonButton>
          </div>

          <p className="hint hand-hint">
            {selected
              ? 'Tap a register to place it, or tap the card again for the next free one'
              : ready
                ? 'All registers set — submit when you are happy'
                : 'Drag a card onto a register, or tap it twice'}
          </p>
          <div className="hand" data-testid="hand">
            {hand
              .filter((card) => !placedIds.has(card.id))
              .map((card) => (
                <button
                  key={card.id}
                  className={`hand-card${selected?.id === card.id ? ' selected' : ''}`}
                  onClick={() => pick(card)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return;
                    e.preventDefault();
                    placeNext(card);
                  }}
                  {...dragProps(card.id)}
                  data-testid={`card-${card.id}`}
                  data-card-type={card.type}
                >
                  <CardFace card={card} />
                </button>
              ))}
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
          </div>
        </>
      )}
    </div>
  );
}
