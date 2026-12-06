// Baseline UI rule (#16235): a greyed-out button always says why —
// as hover text AND as visible words, because phones can't hover. Every
// button that can be disabled is a ReasonButton; disabledReasons.test.ts
// fails the build on a raw <button disabled=…>.

import { useId } from 'react';
import type { ButtonHTMLAttributes } from 'react';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'> & {
  /** Why the button is off, in words a player understands; null = it is on. */
  disabledReason: string | null;
  /**
   * The reason is already on screen next to it (a 🔒 on a locked register,
   * a taken racer's colour, the editor's "Fix before playing" list), so only
   * the hover text is added.
   */
  reasonShown?: boolean;
};

export function ReasonButton({ disabledReason, reasonShown, title, children, ...rest }: Props) {
  const id = useId();
  const off = disabledReason !== null;
  if (off && disabledReason.trim() === '') {
    throw new Error('ReasonButton: a disabled button needs a reason in words');
  }
  const inline = off && !reasonShown;
  return (
    <>
      <button
        {...rest}
        disabled={off}
        title={off ? disabledReason : title}
        aria-describedby={inline ? id : rest['aria-describedby']}
      >
        {children}
      </button>
      {inline && (
        <span className="disabled-reason" id={id}>
          {disabledReason}
        </span>
      )}
    </>
  );
}
