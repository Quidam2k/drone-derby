// The two in-game explainers from the Salon playtest (#16322), shared by
// both games' programming screens:
// - TurnsHelp: "How turns work", open by itself on a device's first turn
//   of a game kind, a one-tap toggle after that.
// - BoardLegend: "What's on this board?", collapsed; one row per piece that
//   is actually on THIS board plus the card types. A legend rather than
//   hover-picking, so it works on the 3D board and on phones alike.

import { useState, type ReactNode } from 'react';
import { PIECE_TIP, type PieceKey } from './pieces';
import { AFTER_REGISTERS_CLASSIC, TURN_ORDER_CLASSIC, turnLines, type GameKind } from './turnsText';

const seenKey = (game: GameKind) => `dd.turnsHelpSeen.${game}`;

/** Has this device already shown the turns panel for this game kind? */
export function turnsHelpSeen(game: GameKind, storage: Pick<Storage, 'getItem'> | null = safeStorage()): boolean {
  try {
    return storage?.getItem(seenKey(game)) === '1';
  } catch {
    return false;
  }
}

export function markTurnsHelpSeen(game: GameKind, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  try {
    storage?.setItem(seenKey(game), '1');
  } catch {
    // Private mode etc.: the panel just opens again next time.
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function TurnsHelp({ game, handSize }: { game: GameKind; handSize: number }) {
  // Decided once per mount: open on the first turn ever, and remember it
  // straight away so the next turn starts closed.
  const [open, setOpen] = useState(() => {
    const first = !turnsHelpSeen(game);
    if (first) markTurnsHelpSeen(game);
    return first;
  });
  return (
    <details
      className="help-panel turns-help"
      open={open}
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
      data-testid="turns-help"
    >
      <summary>How turns work</summary>
      <ol>
        {turnLines(game, handSize).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ol>
    </details>
  );
}

/** Reference card: what happens, in order, inside every register (classic). */
export function TurnOrderHelp() {
  return (
    <details className="help-panel turn-order-help" data-testid="turn-order-help">
      <summary>Turn order: what happens in each register</summary>
      <ol>
        {TURN_ORDER_CLASSIC.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ol>
      <p className="hint">{AFTER_REGISTERS_CLASSIC}</p>
    </details>
  );
}

export interface LegendCard {
  glyph: string;
  label: string;
  help: string;
}

export function BoardLegend({
  pieces,
  icon,
  cards,
  order = 'higher goes first',
  open,
  edge,
}: {
  pieces: PieceKey[];
  /** What the rim of this board does to you, when it needs saying. */
  edge?: string;
  /** How priority orders cards in a register (hex adds racer initiative). */
  order?: string;
  /** The piece drawn the way this board draws it. */
  icon: (key: PieceKey) => ReactNode;
  cards: LegendCard[];
  /** Start expanded (#8388: the TV shows the key open, nobody can tap it). */
  open?: boolean;
}) {
  return (
    <details className="help-panel board-legend" data-testid="board-legend" open={open}>
      <summary>What's on this board?</summary>
      <ul className="board-legend-rows">
        {pieces.map((key) => {
          const [name, ...rest] = PIECE_TIP[key].split(': ');
          return (
            <li key={key} data-piece={key}>
              <span className="board-legend-icon" aria-hidden="true">
                {icon(key)}
              </span>
              <span>
                <strong>{name}</strong> — {rest.join(': ')}
              </span>
            </li>
          );
        })}
        {edge && (
          <li data-piece="edge">
            <span className="board-legend-icon" aria-hidden="true">
              <span className="legend-edge" />
            </span>
            <span>
              <strong>Board edge</strong> — {edge}
            </span>
          </li>
        )}
      </ul>
      <p className="board-legend-cards">
        <strong>Cards:</strong>{' '}
        {cards.map((c, i) => (
          <span key={c.label}>
            {i > 0 && ' · '}
            <span className="card-glyph">{c.glyph}</span> {c.label} = {c.help}
          </span>
        ))}
        . The number on a card is its priority: in each register, {order}.
      </p>
    </details>
  );
}
