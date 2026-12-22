// Render quality tier (glow-up 2, #7970). Pure: the caller reads the browser.
//
// Two tiers, and the phone one is exactly what shipped before this module
// existed — the glow-up must not cost a phone a frame. 'high' is for a TV or a
// desktop: a 2048 shadow map with a blurred PCF edge (PCFSoftShadowMap is
// deprecated in three r185 and silently falls back, so softness here is
// `shadow.radius`, which PCF honours).
//
// The couch TV (#/tv/<code>) is always 'high' unless the URL says otherwise:
// it is the screen being shown off, it is usually a laptop or PC on HDMI, and
// it has no other job. `?quality=standard|high` overrides everything, so a
// weak TV box can be told to back off from the address bar.

export type Quality = 'high' | 'standard';

export interface QualityInputs {
  /** `?quality=` from the URL, if any. */
  override?: string | null;
  /** The couch TV view is mounted (`html.tv-mode`). */
  tvMode: boolean;
  /** `(pointer: coarse)` — a finger, i.e. a phone or tablet. */
  coarsePointer: boolean;
  /** navigator.hardwareConcurrency, 0 when unknown. */
  cores: number;
}

export function chooseQuality(q: QualityInputs): Quality {
  if (q.override === 'high' || q.override === 'standard') return q.override;
  if (q.tvMode) return 'high';
  if (q.coarsePointer) return 'standard';
  // An unknown core count is treated as capable: desktops that hide it are
  // rarely the weak ones, and the fallback is only a softer shadow.
  return q.cores === 0 || q.cores >= 4 ? 'high' : 'standard';
}

export interface QualitySettings {
  shadowMapSize: number;
  /** PCF blur radius in shadow-map texels; 1 is three's hard default. */
  shadowRadius: number;
}

export const QUALITY: Record<Quality, QualitySettings> = {
  standard: { shadowMapSize: 1024, shadowRadius: 1 },
  high: { shadowMapSize: 2048, shadowRadius: 3 },
};

/** The browser read, kept out of the pure function above. */
export function detectQuality(): Quality {
  if (typeof window === 'undefined') return 'standard';
  const params = new URLSearchParams(window.location.search);
  return chooseQuality({
    override: params.get('quality'),
    tvMode: document.documentElement.classList.contains('tv-mode'),
    coarsePointer: window.matchMedia?.('(pointer: coarse)').matches ?? false,
    cores: navigator.hardwareConcurrency || 0,
  });
}

/** `?quality=` was set by hand: keep it, whatever the frame rate says. */
export function qualityPinned(): boolean {
  return new URLSearchParams(window.location.search).has('quality');
}
