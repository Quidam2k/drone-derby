// Hex editor palette structure + keyboard map, free of JSX so the dispatch is
// unit-testable in node (the classic editorHotkeys.ts pattern).

import type { HexToolId } from '../../store/hexEditorStore';

export interface HexToolEntry {
  id: HexToolId;
  /** Single-key hotkey (lowercase), unique across all tools. */
  key: string;
  label: string;
}

export const HEX_TOOL_SECTIONS: { title: string; tools: HexToolEntry[] }[] = [
  {
    title: 'Terrain',
    tools: [
      { id: 'floor', key: 'f', label: 'Floor' },
      { id: 'pit', key: 'p', label: 'Pit' },
      { id: 'trapdoor', key: 't', label: 'Trap-door pit' },
      { id: 'eraseHex', key: 'x', label: 'Remove hex' },
    ],
  },
  {
    title: 'Hazards',
    tools: [
      { id: 'radiation', key: 'r', label: 'Radiation floor' },
      { id: 'waste', key: 'a', label: 'Radioactive waste' },
      { id: 'oil', key: 'i', label: 'Oil slick' },
      { id: 'crusher', key: 'u', label: 'Crusher' },
      { id: 'flamer', key: 'm', label: 'Flamer' },
    ],
  },
  {
    title: 'Movers',
    tools: [
      { id: 'conveyor', key: 'c', label: 'Belt' },
      { id: 'water', key: 'v', label: 'Water' },
      { id: 'whirlpool', key: 'y', label: 'Whirlpool' },
      { id: 'gear', key: 'g', label: 'Gear' },
      { id: 'portal', key: 'o', label: 'Portal (paired)' },
      { id: 'teleporter', key: 'j', label: 'Teleporter' },
      { id: 'repulsor', key: 'q', label: 'Repulsor field' },
    ],
  },
  {
    title: 'Course',
    tools: [
      { id: 'checkpoint', key: 'k', label: 'Flag' },
      { id: 'flag', key: 'b', label: 'Flag on a tile' },
      { id: 'spawn', key: 's', label: 'Spawn' },
      { id: 'wrench', key: 'n', label: 'Repair (wrench)' },
    ],
  },
  {
    title: 'Devices',
    tools: [
      { id: 'wall', key: 'w', label: 'Wall' },
      { id: 'laser', key: 'l', label: 'Laser' },
      { id: 'pusher', key: 'h', label: 'Pusher' },
    ],
  },
];

export const HEX_TOOL_HOTKEYS: Record<string, HexToolId> = Object.fromEntries(
  HEX_TOOL_SECTIONS.flatMap((s) => s.tools.map((t) => [t.key, t.id])),
);

export type HexEditorKeyCommand =
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'tool'; tool: HexToolId }
  | { type: 'rotate'; sixths: 1 | -1 }
  | null;

/**
 * Map a keydown to an editor command, or null to leave it alone. Form fields
 * keep every key; `[` / `]` turn the facing option a sixth either way.
 */
export function hexEditorKeyCommand(e: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  targetTag: string | undefined;
}): HexEditorKeyCommand {
  if (e.targetTag === 'INPUT' || e.targetTag === 'TEXTAREA' || e.targetTag === 'SELECT') {
    return null;
  }
  const key = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    if (key === 'z') return e.shiftKey ? { type: 'redo' } : { type: 'undo' };
    if (key === 'y') return { type: 'redo' };
    return null;
  }
  if (e.altKey || e.shiftKey) return null;
  if (key === '[') return { type: 'rotate', sixths: -1 };
  if (key === ']') return { type: 'rotate', sixths: 1 };
  const tool = HEX_TOOL_HOTKEYS[key];
  return tool ? { type: 'tool', tool } : null;
}
