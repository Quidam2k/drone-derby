// Hedgerow Hustle course editor (#/hex/editor): toolbar on top, palette |
// board | validation. The twin of the classic EditorScreen: the draft lives
// in localStorage and "Test play" hands it to hot-seat; with a backend,
// "Save online" stores it in the `boards` table and #/hex/editor/<boardId>
// reopens it (sign-in required, since boards are creator-only).

import { useHedgerowTheme } from '../HedgerowHero';
import { useEffect, useRef, useState } from 'react';
import type { HexBoardDef } from '../../engine';
import { validateBoard } from '../../engine';
import { convex } from '../../../services/convex';
import { navigate } from '../../../services/route';
import { SignInGate } from '../../../components/online/common';
import { forgetHexBoardHydrated, HexCloudLoader, HexSaveOnlineButton } from './HexCloud';
import { useHexGameStore } from '../../store/hexGameStore';
import { MAX_SLAB, MIN_SLAB, requestTestPlay, useHexEditorStore } from '../../store/hexEditorStore';
import { hexEditorKeyCommand } from './hexEditorHotkeys';
import { HexToolPalette } from './HexToolPalette';
import { HexEditorBoard } from './HexEditorBoard';
import { ReasonButton } from '../../../components/ReasonButton';

function Stepper({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <span className="size-stepper">
      {label}
      <ReasonButton
        onClick={() => onChange(value - 1)}
        disabledReason={value <= MIN_SLAB ? `${MIN_SLAB} is the smallest` : null}
      >
        −
      </ReasonButton>
      <span className="size-value" data-testid={`size-${label}`}>
        {value}
      </span>
      <ReasonButton
        onClick={() => onChange(value + 1)}
        disabledReason={value >= MAX_SLAB ? `${MAX_SLAB} is the largest` : null}
      >
        +
      </ReasonButton>
    </span>
  );
}

function HexEditorToolbar({ boardId }: { boardId?: string }) {
  const board = useHexEditorStore((s) => s.board);
  const validation = useHexEditorStore((s) => s.validation);
  const canUndo = useHexEditorStore((s) => s.historyIndex > 0);
  const canRedo = useHexEditorStore((s) => s.historyIndex < s.history.length - 1);
  const { setName, newBoard, undo, redo, loadDraft } = useHexEditorStore.getState();

  const [cols, setCols] = useState(12);
  const [rows, setRows] = useState(10);
  const fileInput = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const hasErrors = validation.errors.length > 0;

  function newCourse() {
    if (!window.confirm('Start a new empty course? Undo brings this one back.')) return;
    newBoard(cols, rows);
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(board, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${board.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'course'}.hex.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function importJson(file: File) {
    setImportError(null);
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const p = parsed as Partial<HexBoardDef> | null;
      if (
        typeof p !== 'object' ||
        p === null ||
        typeof p.cells !== 'object' ||
        p.cells === null ||
        !Array.isArray(p.walls)
      ) {
        setImportError('That file is not a hex course.');
        return;
      }
      const draft = p as HexBoardDef;
      if (typeof draft.name !== 'string' || !draft.name.trim()) draft.name = 'Imported Course';
      // Same rule as the classic editor: only a playable course comes in. A
      // malformed tile or wall would crash the board and then be saved as the
      // draft, crashing every reload after.
      const v = validateBoard(draft);
      if (v.errors.length > 0) {
        setImportError(`Not a playable course: ${v.errors[0]}`);
        return;
      }
      loadDraft(draft);
    } catch {
      setImportError('That file is not a hex course.');
    }
  }

  function testPlay() {
    if (hasErrors) return;
    const { game, screen, newGame } = useHexGameStore.getState();
    if (game && screen !== 'setup' && screen !== 'gameover') {
      if (!window.confirm('Abandon the hot-seat race in progress?')) return;
    }
    if (game) newGame();
    requestTestPlay();
    navigate('#/hex');
  }

  return (
    <div className="editor-toolbar">
      <a className="back-link" href="#/hex">
        ‹ Hedgerow Hustle
      </a>
      <input
        className="board-name"
        value={board.name}
        maxLength={40}
        onChange={(e) => setName(e.target.value)}
        placeholder="Course name"
        data-testid="board-name"
      />

      <Stepper label="cols" value={cols} onChange={setCols} />
      <Stepper label="rows" value={rows} onChange={setRows} />
      <button
        onClick={newCourse}
        title="Replace the draft with an empty course of this size (undoable)"
        data-testid="hex-new"
      >
        New course
      </button>

      <span className="toolbar-group">
        <ReasonButton
          onClick={undo}
          disabledReason={canUndo ? null : 'Nothing to undo'}
          title="Undo (Ctrl+Z)"
          data-testid="hex-undo"
        >
          ↶
        </ReasonButton>
        <ReasonButton
          onClick={redo}
          disabledReason={canRedo ? null : 'Nothing to redo'}
          title="Redo (Ctrl+Y)"
          data-testid="hex-redo"
        >
          ↷
        </ReasonButton>
      </span>

      <span className="toolbar-group">
        <button onClick={exportJson}>Export JSON</button>
        <button onClick={() => fileInput.current?.click()}>Import JSON</button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          hidden
          data-testid="hex-import-file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importJson(f);
            e.target.value = ''; // allow re-importing the same file
          }}
        />
      </span>

      {convex && <HexSaveOnlineButton boardId={boardId} />}

      <ReasonButton
        className="primary"
        onClick={testPlay}
        disabledReason={hasErrors ? `Fix validation errors first: ${validation.errors[0]}` : null}
        reasonShown /* listed under "Fix before playing" */
        title="Race this course hot-seat"
        data-testid="hex-test-play"
      >
        ▶ Test play
      </ReasonButton>

      {importError && <span className="error-note">{importError}</span>}
    </div>
  );
}

function HexValidationPanel() {
  const { errors, warnings } = useHexEditorStore((s) => s.validation);
  return (
    <div className="validation-panel" data-testid="validation-panel">
      {errors.length === 0 ? (
        <div className="validation-ok" data-testid="validation-ok">
          ✔ Course is playable
        </div>
      ) : (
        <>
          <h3>Fix before playing</h3>
          <ul className="validation-list">
            {errors.map((e, i) => (
              <li key={i} className="validation-error">
                {e}
              </li>
            ))}
          </ul>
        </>
      )}
      {warnings.length > 0 && (
        <ul className="validation-list">
          {warnings.map((w, i) => (
            <li key={i} className="validation-warning">
              {w}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function HexEditorScreen({ boardId }: { boardId?: string }) {
  useHedgerowTheme();
  useEffect(() => {
    if (boardId === undefined) forgetHexBoardHydrated();
  }, [boardId]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const cmd = hexEditorKeyCommand({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        targetTag: e.target instanceof Element ? e.target.tagName : undefined,
      });
      if (!cmd) return;
      const s = useHexEditorStore.getState();
      if (cmd.type === 'undo') s.undo();
      else if (cmd.type === 'redo') s.redo();
      else if (cmd.type === 'rotate') s.rotateFacing(cmd.sixths);
      else s.setTool(cmd.tool);
      e.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const cloud = convex !== null && boardId !== undefined;
  const body = (
    <div className="screen editor-screen hex-editor-screen">
      <HexEditorToolbar boardId={cloud ? boardId : undefined} />
      {cloud && <HexCloudLoader boardId={boardId} />}
      <div className="editor-layout">
        <HexToolPalette />
        <HexEditorBoard />
        <HexValidationPanel />
      </div>
    </div>
  );
  return cloud ? <SignInGate>{body}</SignInGate> : body;
}
