// The Hedgerow Hustle art contract: every racer has its model and portrait on
// disk, every surface its texture, and every tile kind a surface. The art is
// optional at runtime (a missing file falls back), so without this test a
// renamed species or a forgotten export would ship silently as a robot.

import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RACER_IDS, type HexTileDef } from '../engine';
import {
  EARTH_TEXTURE,
  HEX_SURFACES,
  hexTextureUrl,
  racerModelUrl,
  racerPortraitUrl,
  tileLook,
  tileSurface,
} from './hexBoardShared';

const publicFile = (url: string) => path.join(__dirname, '../../../public', url);

describe('hex art files', () => {
  it.each(RACER_IDS)('%s has a 3D model and a portrait', (id) => {
    expect(existsSync(publicFile(racerModelUrl(id)))).toBe(true);
    expect(existsSync(publicFile(racerPortraitUrl(id)))).toBe(true);
  });

  it.each([...HEX_SURFACES, EARTH_TEXTURE])('texture %s exists', (name) => {
    expect(existsSync(publicFile(hexTextureUrl(name)))).toBe(true);
  });
});

describe('tileSurface', () => {
  const at = { q: 0, r: 0 };
  const every: HexTileDef[] = [
    { kind: 'floor' },
    { kind: 'pit' },
    { kind: 'trapdoor', registers: [1] },
    { kind: 'radiation' },
    { kind: 'waste' },
    { kind: 'portal', color: 'red' },
    { kind: 'teleporter' },
    { kind: 'repulsor' },
    { kind: 'conveyor', dir: 0, express: false },
    { kind: 'oil' },
    { kind: 'water', current: 1 },
    { kind: 'whirlpool', cw: true },
    { kind: 'gear', cw: false },
    { kind: 'checkpoint', n: 1 },
    { kind: 'spawn', n: 1 },
    { kind: 'wrench' },
  ];

  it('gives every tile kind a surface with a texture, except the pit', () => {
    for (const tile of every) {
      const s = tileSurface(tile);
      if (tile.kind === 'pit') expect(s).toBe('none');
      else expect(HEX_SURFACES).toContain(s);
    }
  });

  it('keeps the rule colour: the texture never replaces tileLook', () => {
    // The surface is chosen beside the colour, never instead of it.
    for (const tile of every) expect(tileLook(tile, at).color).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('puts the hazards on the surfaces that say what they are', () => {
    expect(tileSurface({ kind: 'conveyor', dir: 0, express: true })).toBe('dirt');
    expect(tileSurface({ kind: 'water' })).toBe('water');
    expect(tileSurface({ kind: 'gear', cw: true })).toBe('stone');
    expect(tileSurface({ kind: 'floor' })).toBe('grass');
  });
});
