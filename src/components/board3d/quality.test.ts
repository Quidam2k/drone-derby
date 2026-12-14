import { describe, expect, it } from 'vitest';
import { chooseQuality, QUALITY } from './quality';

const base = { tvMode: false, coarsePointer: false, cores: 8 };

describe('render quality tier (#7970)', () => {
  it('a phone stays on the standard tier, exactly as before the glow-up', () => {
    expect(chooseQuality({ ...base, coarsePointer: true })).toBe('standard');
    expect(QUALITY.standard).toEqual({ shadowMapSize: 1024, shadowRadius: 1 });
  });

  it('the couch TV is high even on a touch-capable box', () => {
    expect(chooseQuality({ ...base, tvMode: true, coarsePointer: true, cores: 2 })).toBe('high');
  });

  it('a desktop with 4+ cores (or an unknown count) is high; a 2-core one is not', () => {
    expect(chooseQuality(base)).toBe('high');
    expect(chooseQuality({ ...base, cores: 0 })).toBe('high');
    expect(chooseQuality({ ...base, cores: 2 })).toBe('standard');
  });

  it('?quality= overrides everything, and junk is ignored', () => {
    expect(chooseQuality({ ...base, tvMode: true, override: 'standard' })).toBe('standard');
    expect(chooseQuality({ ...base, coarsePointer: true, override: 'high' })).toBe('high');
    expect(chooseQuality({ ...base, coarsePointer: true, override: 'ultra' })).toBe('standard');
  });
});
