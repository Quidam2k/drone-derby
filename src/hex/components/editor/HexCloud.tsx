// The Hedgerow Hustle course editor's cloud side: "Save online" and the loader
// for #/hex/editor/<boardId>. Close copies of the classic SaveOnlineButton
// (EditorToolbar.tsx) and CloudBoardLoader (EditorScreen.tsx), against the
// same `boards` table with gameKind 'hex'. Only mounted when Convex is
// configured, since both use Convex hooks.

import { useEffect, useRef, useState } from 'react';
import { useConvexAuth, useMutation, useQuery } from 'convex/react';
import { useAuthActions } from '@convex-dev/auth/react';
import { api } from '../../../../convex/_generated/api';
import type { Id } from '../../../../convex/_generated/dataModel';
import type { HexBoardDef } from '../../engine';
import { navigate } from '../../../services/route';
import { errorMessage } from '../../../components/online/common';
import { useHexEditorStore } from '../../store/hexEditorStore';
import { ReasonButton } from '../../../components/ReasonButton';

/**
 * The cloud course already hydrated into the local draft, so the boards.get
 * subscription never clobbers fresh edits: not on re-renders, and not right
 * after a first save navigates to #/hex/editor/<newId>. Separate from the
 * classic editor's guard.
 */
let hydratedHexBoardId: string | null = null;
export function markHexBoardHydrated(boardId: string): void {
  hydratedHexBoardId = boardId;
}
/**
 * The editor opened on the local draft (no boardId): the draft may now be a
 * different course, so returning to a cloud course must load it afresh, or
 * "Save" would write this draft over it.
 */
export function forgetHexBoardHydrated(): void {
  hydratedHexBoardId = null;
}

/** Fetches a cloud course once per boardId and loads it into the editor. */
export function HexCloudLoader({ boardId }: { boardId: string }) {
  const result = useQuery(api.boards.get, { boardId: boardId as Id<'boards'>, gameKind: 'hex' });

  useEffect(() => {
    if (result && hydratedHexBoardId !== boardId) {
      markHexBoardHydrated(boardId);
      useHexEditorStore.getState().loadDraft(result.board as unknown as HexBoardDef);
    }
  }, [result, boardId]);

  if (result === null) {
    return (
      <p className="error-note" data-testid="hex-cloud-missing">
        That course wasn't found — it may have been deleted. <a href="#/hex/editor">Back to the editor</a>
      </p>
    );
  }
  return null;
}

/**
 * Signs in anonymously on the first save; the first save mints an id and
 * moves the URL to #/hex/editor/<id> so later saves update in place.
 */
export function HexSaveOnlineButton({ boardId }: { boardId?: string }) {
  const board = useHexEditorStore((s) => s.board);
  const validation = useHexEditorStore((s) => s.validation);
  const { isAuthenticated } = useConvexAuth();
  const { signIn } = useAuthActions();
  const save = useMutation(api.boards.save);
  const [busy, setBusy] = useState(false);
  /** Save requested but still waiting for the auth token to land. */
  const [pendingAuth, setPendingAuth] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const hasErrors = validation.errors.length > 0;

  async function doSave() {
    try {
      const { boardId: savedId } = await save({
        boardId: boardId as Id<'boards'> | undefined,
        board,
        gameKind: 'hex',
      });
      setNote({ ok: true, text: 'Saved ✓' });
      noteTimer.current = setTimeout(() => setNote(null), 2500);
      if (!boardId) {
        markHexBoardHydrated(savedId);
        navigate(`#/hex/editor/${savedId}`);
      }
    } catch (e) {
      setNote({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  // First-ever save: signIn() resolves before the client carries the token,
  // so wait for isAuthenticated to flip before actually saving.
  useEffect(() => {
    if (pendingAuth && isAuthenticated) {
      setPendingAuth(false);
      void doSave();
    }
    // doSave is recreated per render; the flags fully describe when to run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAuth, isAuthenticated]);

  async function onSave() {
    setBusy(true);
    setNote(null);
    clearTimeout(noteTimer.current);
    if (isAuthenticated) {
      await doSave();
      return;
    }
    try {
      setPendingAuth(true);
      await signIn('anonymous');
    } catch (e) {
      setPendingAuth(false);
      setNote({ ok: false, text: errorMessage(e) });
      setBusy(false);
    }
  }

  return (
    <>
      <ReasonButton
        onClick={() => void onSave()}
        disabledReason={
          hasErrors ? `Fix validation errors first: ${validation.errors[0]}` : busy ? 'Saving…' : null
        }
        reasonShown={hasErrors /* listed under "Fix before playing" */}
        title="Save this course to your account for online games"
        data-testid="hex-save-online"
      >
        {busy ? 'Saving…' : boardId ? 'Save' : 'Save online'}
      </ReasonButton>
      {note && (
        <span className={note.ok ? 'save-note' : 'error-note'} data-testid="hex-save-note">
          {note.text}
        </span>
      )}
    </>
  );
}
