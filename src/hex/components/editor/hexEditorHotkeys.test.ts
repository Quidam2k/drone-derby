import { describe, expect, it } from 'vitest';
import { HEX_TOOL_SECTIONS, hexEditorKeyCommand } from './hexEditorHotkeys';

function key(overrides: Partial<Parameters<typeof hexEditorKeyCommand>[0]> & { key: string }) {
  return hexEditorKeyCommand({
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    targetTag: 'BODY',
    ...overrides,
  });
}

describe('hexEditorHotkeys', () => {
  it('lists the 16 tile tools, 5 fixtures, the wall and remove-hex, each with one unique letter', () => {
    const entries = HEX_TOOL_SECTIONS.flatMap((s) => s.tools);
    expect(entries).toHaveLength(23);
    const keys = entries.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(k).toMatch(/^[a-z]$/);
    expect(new Set(entries.map((t) => t.id)).size).toBe(entries.length);
  });

  it('maps plain keys to tools, case-insensitive', () => {
    expect(key({ key: 'w' })).toEqual({ type: 'tool', tool: 'wall' });
    expect(key({ key: 'X' })).toEqual({ type: 'tool', tool: 'eraseHex' });
    expect(key({ key: 'b' })).toEqual({ type: 'tool', tool: 'flag' });
    expect(key({ key: 'z' })).toBeNull();
  });

  it('turns the facing with [ and ]', () => {
    expect(key({ key: '[' })).toEqual({ type: 'rotate', sixths: -1 });
    expect(key({ key: ']' })).toEqual({ type: 'rotate', sixths: 1 });
  });

  it('maps the undo / redo chords', () => {
    expect(key({ key: 'z', ctrlKey: true })).toEqual({ type: 'undo' });
    expect(key({ key: 'Z', ctrlKey: true, shiftKey: true })).toEqual({ type: 'redo' });
    expect(key({ key: 'y', metaKey: true })).toEqual({ type: 'redo' });
    expect(key({ key: 'w', ctrlKey: true })).toBeNull();
  });

  it('leaves form fields and modified keys alone', () => {
    expect(key({ key: 'w', targetTag: 'INPUT' })).toBeNull();
    expect(key({ key: 'z', ctrlKey: true, targetTag: 'TEXTAREA' })).toBeNull();
    expect(key({ key: 'w', shiftKey: true })).toBeNull();
    expect(key({ key: ']', altKey: true })).toBeNull();
  });
});
