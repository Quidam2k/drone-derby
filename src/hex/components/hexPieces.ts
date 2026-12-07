// The Hedgerow Hustle 3D tile pieces: `npm run art:hex-pieces` ->
// scripts/blender/hex_pieces.py -> public/models/hex-pieces.glb.
//
// Loaded through the classic board's kit loader (board3d/tileKit.ts loadKit):
// one fetch, one merged geometry per named node, null for a piece the file
// lacks -- and hexScene.ts draws what it drew before that piece existed.

import { loadKit, type Kit } from '../../components/board3d/tileKit';

/** Node names in hex-pieces.glb. Kept in step with `PIECES` in hex_pieces.py. */
export const HEX_PIECE_NAMES = [
  'ant',
  'missile_plinth',
  'missile_crystal',
  'trapdoor_rim',
  'trapdoor_lid',
  'spider',
] as const;

export type HexPieceName = (typeof HEX_PIECE_NAMES)[number];
export type HexPieces = Kit<HexPieceName>;

export const HEX_PIECES_URL = '/models/hex-pieces.glb';

export function loadHexPieces(): Promise<HexPieces | null> {
  return loadKit(HEX_PIECES_URL, HEX_PIECE_NAMES, 'hex3d');
}
