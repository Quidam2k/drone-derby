// Ghost marks for the programming preview, shared by both board renderers:
// the engine's per-register poses folded into one mark per square, so two
// registers ending on the same square read as one ghost badged "2·3".

import type { Direction, GhostPose, Position } from '../../engine';

export interface GhostMark {
  pos: Position;
  /** Facing of the latest register that ends here. */
  facing: Direction;
  /** Register numbers ending on this square, e.g. "1" or "2·3". */
  label: string;
  /** False for the death square: drawn as a wreck marker, not a robot. */
  alive: boolean;
}

/**
 * True when one of this seat's live ghosts stands on `pos` (#8403). The robot's
 * own headlight is then hidden: the ghost's beam is the one that says which way
 * the robot will end up facing, and two beams on one square read as a mistake.
 * Several ghosts on a square are already one mark (ghostMarks), so only the
 * latest facing shows.
 */
export function ghostCoversRobot(
  ghosts: { marks: GhostMark[]; seat: number } | undefined,
  seat: number,
  pos: Position,
): boolean {
  return !!ghosts && ghosts.seat === seat && ghosts.marks.some((m) => m.alive && m.pos.x === pos.x && m.pos.y === pos.y);
}

export function ghostMarks(poses: GhostPose[]): GhostMark[] {
  const marks: GhostMark[] = [];
  for (const p of poses) {
    const same = marks.find(
      (m) => m.alive === p.alive && m.pos.x === p.pos.x && m.pos.y === p.pos.y,
    );
    if (same) {
      same.label += `·${p.register}`;
      same.facing = p.facing;
    } else {
      marks.push({ pos: p.pos, facing: p.facing, label: String(p.register), alive: p.alive });
    }
  }
  return marks;
}
