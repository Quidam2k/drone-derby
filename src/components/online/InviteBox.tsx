// The game lobby's invite: the whole join link first, one obvious Copy button,
// the code second (#16315 — at the Salon a player pasted the code where the
// link belonged; the link is what people should be handing round).

import { useRef, useState } from 'react';
import { inviteUrl, isLocalHost, PUBLIC_SITE } from '../../services/route';

export function InviteBox({ code }: { code: string }) {
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const linkRef = useRef<HTMLElement>(null);
  const link = inviteUrl(code);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const local = typeof location !== 'undefined' && isLocalHost(location.hostname);

  return (
    <div className="invite-box" data-testid="invite-box">
      {local && (
        // 12/15 playtest: a localhost link reached nobody. This copy's games
        // live on this PC's backend, so the link can't just be swapped.
        <p className="invite-local-warning" data-testid="invite-local-warning">
          ⚠️ This is the copy running on this computer, so this link only works here.
          To play with friends on other devices, start the game at{' '}
          <a href={PUBLIC_SITE}>{PUBLIC_SITE.replace(/^https:\/\/|\/$/g, '')}</a> instead.
        </p>
      )}
      <span className="invite-label">Send this link to the other players:</span>
      <code className="invite-link" ref={linkRef} data-testid="invite-link">
        {link}
      </code>
      <div className="invite-actions">
        <button
          className="primary"
          onClick={() => {
            // Only say "copied" when it was: no clipboard API (plain http) or a
            // refusal selects the link instead, ready for the long-press copy.
            const done = (ok: boolean) => {
              if (!ok && linkRef.current) window.getSelection()?.selectAllChildren(linkRef.current);
              setCopied(ok ? 'yes' : 'no');
              setTimeout(() => setCopied(null), 2500);
            };
            if (!navigator.clipboard) return done(false);
            navigator.clipboard.writeText(link).then(
              () => done(true),
              () => done(false),
            );
          }}
          data-testid="copy-invite-link"
        >
          {copied === 'yes' ? '✓ Link copied' : copied === 'no' ? 'Link selected — copy it' : '📋 Copy join link'}
        </button>
        {canShare && (
          <button
            onClick={() => void navigator.share({ title: 'Join my game', url: link }).catch(() => {})}
            data-testid="share-invite-link"
          >
            Share…
          </button>
        )}
      </div>
      <span className="invite-code-line">
        or join with code <strong data-testid="invite-code">{code}</strong>
      </span>
    </div>
  );
}
