// Backs the renderer off when frames run slow (#8417, "phone 3D fps"). Pure.
//
// The tier (./quality) is a guess from the core count; this is the measurement.
// It watches the gap between consecutive frames and, when a whole window of
// them is slow, drops one step: first the finishing pass, then resolution,
// then shadows. It never climbs back: stepping up and down is itself a flicker,
// and a device that was slow once this game will be slow again.

export interface RenderStep {
  /** Cap on the canvas pixel ratio. */
  maxPixelRatio: number;
  shadows: boolean;
  /** The finishing pass, on the tiers that have one. */
  post: boolean;
}

export const STEPS: readonly RenderStep[] = [
  { maxPixelRatio: 2, shadows: true, post: true },
  { maxPixelRatio: 1.5, shadows: true, post: false },
  { maxPixelRatio: 1, shadows: true, post: false },
  { maxPixelRatio: 1, shadows: false, post: false },
];

/**
 * Slower than ~28 fps is a slow frame. Above 33.3 on purpose: a phone in
 * low-power mode or a 4K TV on old HDMI runs at a steady 30 whatever we draw,
 * and stepping down would cost the looks and win nothing.
 */
export const SLOW_MS = 36;
/** A gap this long is a stall (tab switch, shader compile), not a frame rate. */
export const STALL_MS = 250;
/** Frames per verdict, and the share of them that must be slow to step down. */
export const WINDOW = 45;
const SLOW_SHARE = 0.6;
/** Frames ignored at the start and after each step: shaders compile there. */
export const WARM_UP = 30;

export class FrameGovernor {
  private at = 0;
  private skip = WARM_UP;
  private frames = 0;
  private slow = 0;

  get step(): RenderStep {
    return STEPS[this.at];
  }

  get level(): number {
    return this.at;
  }

  /** One gap between consecutive frames. True when it just stepped down. */
  sample(ms: number): boolean {
    if (this.at === STEPS.length - 1 || ms >= STALL_MS) return false;
    if (this.skip > 0) {
      this.skip--;
      return false;
    }
    this.frames++;
    if (ms > SLOW_MS) this.slow++;
    if (this.frames < WINDOW) return false;
    const drop = this.slow >= WINDOW * SLOW_SHARE;
    this.frames = this.slow = 0;
    if (!drop) return false;
    this.at++;
    this.skip = WARM_UP;
    return true;
  }
}
