// One seat's programming turn: live board + their hand + 5 register slots.
// A card goes into a register by: tap it then tap a register, tap it twice
// (first free register), drag it onto a register, or Enter/Space on it.
// A placed card leaves the hand; tap a filled register to take it back.
// Locked registers show their held card and cannot be edited.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useUpdateHold } from '../../services/useUpdateHold'; // #8234
import type { Card, Direction, GameState, Program } from '../../engine';
import { countCheckpoints, isRegisterLocked, previewPoses } from '../../engine';
import { play } from '../../services/audio';
import { setFocusPlayer } from '../../services/viewSettings';
import { BoardView } from '../board/BoardView';
import { TurnTimer } from '../online/TurnTimer';
import { PlayerStrip } from '../board/PlayerStrip';
import { CARD_HELP, CARD_LABEL, CARD_MOTION, cardTitle } from '../cards';
import { CardArt, cardFamily } from '../cardArt/CardArt';
import { ClassicBoardLegend } from '../help/ClassicBoardLegend';
import { TurnOrderHelp, TurnsHelp } from '../help/HelpPanels';
import { initialVisual } from '../replay/visualState';
import { ghostMarks } from '../board/ghosts';
import { ReasonButton } from '../ReasonButton';
import { useCardDrag } from './cardDrag';
import { firstFree, placeCard } from './placement';
import { colourOf } from '../../online/robotColours';

function CardFace({ card, small }: { card: Card; small?: boolean }) {
  return (
    <span
      className={`card-face${small ? ' small' : ''}`}
      data-family={cardFamily(CARD_MOTION[card.type])}
      title={cardTitle(CARD_LABEL[card.type], CARD_HELP[card.type], card.priority)}
    >
      <CardArt motion={CARD_MOTION[card.type]} size={small ? 26 : 34} className="card-glyph" />
      <span className="card-name">{CARD_LABEL[card.type]}</span>
      <span className="card-priority">{card.priority}</span>
    </span>
  );
}

const FACING_ARROWS: { dir: Direction; glyph: string }[] = [
  { dir: 'N', glyph: '↑' },
  { dir: 'E', glyph: '→' },
  { dir: 'S', glyph: '↓' },
  { dir: 'W', glyph: '←' },
];

interface ProgrammingViewProps {
  game: GameState;
  seat: number;
  onSubmit: (
    program: Program,
    taunt?: string,
    respawnFacing?: Direction,
    powerDown?: boolean,
  ) => void;
  /** Online timed games: when this turn auto-fills. Absent/null = no countdown. */
  turnDeadline?: number | null;
  /** Controller mode (#8389): board and cards share one phone screen; tighter layout, no replay. */
  compactBoard?: boolean;
  /** Hard mode (#8402): no ghost preview, as on the tabletop. */
  noGhosts?: boolean;
  /**
   * Online (#8409): called with the re-entry facing as soon as it is on screen
   * and on every tap, so the TV can turn the robot before submit. Only fires
   * for a just-respawned robot.
   */
  onFacingPick?: (facing: Direction) => void;
}

const NULL_PROGRAM: Program = [null, null, null, null, null];

export function ProgrammingView({
  game,
  seat,
  onSubmit,
  turnDeadline = null,
  compactBoard = false,
  noGhosts = false,
  onFacingPick,
}: ProgrammingViewProps) {
  const robot = game.robots[seat];
  const hand = game.hands[robot.player];
  // Powered down this turn: no hand, no registers — the whole turn is the
  // one-tap stay/wake choice below, riding an all-null program.
  const isDown = robot.poweredDown === true;
  const [slots, setSlots] = useState<(Card | null)[]>([null, null, null, null, null]);
  const [selected, setSelected] = useState<Card | null>(null);
  useUpdateHold(slots.some((c) => c !== null)); // #8234: never reload a half-filled program
  const [taunt, setTaunt] = useState('');
  // Just-respawned robots pick their re-entry facing while programming; the
  // choice rides the submission and the engine turns them at the start of
  // the next turn. Default N matches the engine's no-choice behavior.
  const choosingFacing = robot.justRespawned === true;
  const [respawnFacing, setRespawnFacing] = useState<Direction>('N');
  // Tell the TV (#8409). The default N is announced too, so the TV shows what
  // the engine will do even if the player never taps. A ref keeps an inline
  // callback from re-firing this on every render.
  const facingPick = useRef(onFacingPick);
  facingPick.current = onFacingPick;
  useEffect(() => {
    if (choosingFacing) facingPick.current?.(respawnFacing);
  }, [choosingFacing, respawnFacing]);
  // Any robot may announce a power-down for NEXT turn (1994 rule) — the
  // counterweight to the repair economy: all damage clears at that turn's
  // start, at the price of sitting exposed through it.
  const [powerDown, setPowerDown] = useState(false);

  // Play card-deal sound when the hand is first rendered.
  useEffect(() => {
    if (!isDown) play('card-deal');
  }, [isDown]);

  // Whoever is programming is "me" for the 3D camera's My-robot lock — true
  // in hot-seat and online alike. Cleared on the way out so a pass-and-play
  // replay, which has no single local player, doesn't inherit the last seat;
  // OnlineGameScreen re-publishes its own seat every render, so the online
  // lock survives this component unmounting.
  useEffect(() => {
    setFocusPlayer(robot.player);
    return () => setFocusPlayer(null);
  }, [robot.player]);

  // The live board with the facing picker applied: the robot on the board
  // turns as the picker is toggled (the 3D rig eases the swing, the DOM
  // board just re-renders). Everything the engine will do is unchanged —
  // this is a purely visual override until the choice ships with submit.
  const liveVisual = useMemo(() => {
    const v = initialVisual(game);
    if (choosingFacing) v.robots[seat] = { ...v.robots[seat], facing: respawnFacing };
    return v;
  }, [game, seat, choosingFacing, respawnFacing]);

  // Ghost preview: one translucent, numbered ghost per programmed register,
  // at that register's end pose — a solo engine sim, so board effects play
  // out but other robots are excluded (they may push us; the caption says so).
  const ghosts = useMemo(() => {
    // Hard mode (#8402) drops only the ghosts and their route; the respawn
    // facing preview above (liveVisual) stays.
    if (noGhosts) return undefined;
    const poses = previewPoses(game, robot.player, slots, choosingFacing ? respawnFacing : undefined);
    if (poses.length === 0) return undefined;
    // The dashed route: live robot, then each ghost in register order.
    return { marks: ghostMarks(poses), seat, trail: [robot.pos, ...poses.map((p) => p.pos)] };
  }, [game, robot.player, robot.pos, slots, choosingFacing, respawnFacing, seat, noGhosts]);

  const placedIds = new Set(slots.filter((c): c is Card => c !== null).map((c) => c.id));
  const locked = (r: number) => isRegisterLocked(robot.damage, r);
  const ready = slots.every((c, i) => locked(i + 1) || c !== null);

  const lockedAt = (i: number) => locked(i + 1);

  const placeIn = (i: number) => {
    if (locked(i + 1)) return;
    if (slots[i]) {
      // Take the card back to the hand.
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

  const submit = () => {
    play('click');
    // Locked slots are ignored by the engine; send null there.
    onSubmit(
      slots.map((c, i) => (locked(i + 1) ? null : c)),
      taunt.trim() || undefined,
      choosingFacing ? respawnFacing : undefined,
      powerDown || undefined,
    );
  };

  // The powered-down turn is a single choice: stay down another turn or wake
  // up. It still submits (same await as any other player) — an all-null
  // program the engine ignores, carrying the stay/wake flag.
  if (isDown) {
    const choose = (stay: boolean) => {
      play('click');
      onSubmit(NULL_PROGRAM, undefined, undefined, stay);
    };
    return (
      <div className={`screen programming-screen${compactBoard ? ' compact-board' : ''}`}>
        <header className="programming-header">
          <h2>
            <span className="player-swatch" style={{ background: `var(--player-${colourOf(robot, seat)})` }} />
            {robot.player} — turn {game.turn}: powered down
          </h2>
          <TurnTimer deadline={turnDeadline} />
        </header>

        <div className="game-layout">
          <BoardView board={game.board} visual={liveVisual} />
          <PlayerStrip
            visual={liveVisual}
            checkpointTarget={countCheckpoints(game.board)}
            activeSeat={seat}
          />
        </div>

        <div className="powered-down-panel" data-testid="powered-down-choice">
          <p className="powered-down-note">
            Your robot is powered down — all damage clears as the turn starts, but it can't
            move, and belts, pushes and lasers still hit it.
          </p>
          <div className="powered-down-buttons">
            <button
              className="primary"
              onClick={() => choose(true)}
              data-testid="stay-powered-down"
            >
              ⏻ Stay powered down
            </button>
            <button className="primary" onClick={() => choose(false)} data-testid="wake-up">
              Wake up
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`screen programming-screen split${compactBoard ? ' compact-board' : ''}`}>
      <header className="programming-header">
        <h2>
          <span className="player-swatch" style={{ background: `var(--player-${colourOf(robot, seat)})` }} />
          {robot.player} — turn {game.turn}
        </h2>
        <TurnTimer deadline={turnDeadline} />
      </header>

      {/* Wide landscape screens (12/15 playtest) put the board and the cards
          side by side via .programming-screen.split; everywhere else the two
          columns simply stack as before. */}
      <div className="programming-body">
      <div className="programming-board-col">
      <div className="game-layout">
        <BoardView board={game.board} visual={liveVisual} ghosts={ghosts} />
        <PlayerStrip
          visual={liveVisual}
          checkpointTarget={countCheckpoints(game.board)}
          activeSeat={seat}
        />
      </div>
      <ClassicBoardLegend board={game.board} />
      </div>

      <div className="programming-program-col">
        {choosingFacing && (
          <div className="respawn-facing-row" data-testid="respawn-facing">
            <span className="respawn-facing-label">Back in play — face:</span>
            {FACING_ARROWS.map(({ dir, glyph }) => (
              <button
                key={dir}
                className={respawnFacing === dir ? 'selected' : ''}
                onClick={() => {
                  play('click');
                  setRespawnFacing(dir);
                }}
                title={`face ${dir}`}
                data-testid={`respawn-facing-${dir}`}
              >
                {glyph}
              </button>
            ))}
          </div>
        )}

        {noGhosts && (
          <p className="ghost-caption" data-testid="hard-mode-caption">
            Hard mode: no ghost preview. Work out your moves the old-school way.
          </p>
        )}
        {ghosts && (
          <p className="ghost-caption" data-testid="ghost-caption">
            Numbered ghosts show where you end each register — board effects included,
            assumes no pushes from other robots.
          </p>
        )}

        <TurnsHelp game="classic" handSize={hand.length} />
        <TurnOrderHelp />

        <p className="registers-label" data-testid="registers-label">
          Your program: one card per register. Registers 1–5 are the five phases of this turn and
          run in order once everyone submits.
        </p>
        <div className="registers" data-testid="registers">
          {slots.map((slot, i) => {
            const isLocked = locked(i + 1);
            const held = isLocked ? robot.lockedRegisters[i] : slot;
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
          <input
            className="taunt-input"
            value={taunt}
            maxLength={60}
            placeholder="Say something… (shown in the replay)"
            onChange={(e) => setTaunt(e.target.value)}
            data-testid="taunt-input"
          />
          <button
            className={`power-down-toggle${powerDown ? ' selected' : ''}`}
            onClick={() => {
              play('click');
              setPowerDown(!powerDown);
            }}
            title="Announce a power-down: next turn your robot repairs ALL damage but sits inert — no moves, no laser — while the board still acts on it"
            data-testid="power-down-toggle"
          >
            ⏻ Power down next turn{powerDown ? ' ✓' : ''}
          </button>
        </div>
      </div>
      </div>
    </div>
  );
}
