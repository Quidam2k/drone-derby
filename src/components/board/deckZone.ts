/**
 * The second floor tone (#16456): the deck is laid in 4×4 panel blocks that
 * alternate between two steel tones, so a classic board reads as a factory
 * floor rather than one flat sheet. Pure and shared, so the DOM board and the
 * 3D deck shade the same squares.
 */
export const DECK_ZONE = 4;

/** True for the squares in the darker of the two deck tones. */
export function isAltDeckZone(x: number, y: number): boolean {
  return (Math.floor(x / DECK_ZONE) + Math.floor(y / DECK_ZONE)) % 2 === 1;
}
