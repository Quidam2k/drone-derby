// Controller (couch) mode's phone switch (#16450): PROGRAM shows the cards,
// BOARD shows the board full width with its tooltips, so a player can study
// the course privately on their own phone while the TV shows everyone.
// Both games use it; any future game's controller view should too.

export type CouchView = 'program' | 'board';

const VIEWS: { view: CouchView; label: string; title: string }[] = [
  { view: 'program', label: '🃏 Program', title: 'Your cards and registers' },
  { view: 'board', label: '🗺 Board', title: 'Look at the board — hold or tap a square to see what it does' },
];

export function CouchViewSwitch({ view, onChange }: { view: CouchView; onChange: (v: CouchView) => void }) {
  return (
    <div className="couch-view-switch" role="group" aria-label="Phone view" data-testid="couch-view-switch">
      {VIEWS.map((v) => (
        <button
          key={v.view}
          type="button"
          className={view === v.view ? 'selected' : ''}
          aria-pressed={view === v.view}
          title={v.title}
          data-testid={`couch-view-${v.view}`}
          onClick={() => onChange(v.view)}
        >
          {v.label}
        </button>
      ))}
    </div>
  );
}

/** The hint under the board while BOARD is showing: how to get tooltips on a phone. */
export const COUCH_BOARD_HINT = 'Hold or tap a square to see what it does. Numbers on a piece are the registers it acts on.';
