import { describe, expect, it } from 'vitest';
import { emptyBoard, setTile } from '../../engine/board';
import { likeNeighbours } from './Board';

describe('likeNeighbours (pits and oil draw as one pool)', () => {
  const b = emptyBoard('pool', 6, 6);
  setTile(b, 2, 2, { kind: 'pit' });
  setTile(b, 3, 2, { kind: 'pit' });
  setTile(b, 3, 3, { kind: 'pit' });
  setTile(b, 0, 0, { kind: 'oil' });
  setTile(b, 1, 0, { kind: 'oil' });
  setTile(b, 5, 5, { kind: 'pit' });
  setTile(b, 4, 5, { kind: 'pit', style: 'drain' });

  it('names the joined sides of a pit', () => {
    expect(likeNeighbours(b, 2, 2)).toBe('E');
    expect(likeNeighbours(b, 3, 2)).toBe('SW');
    expect(likeNeighbours(b, 3, 3)).toBe('N');
  });
  it('joins oil to oil', () => {
    expect(likeNeighbours(b, 0, 0)).toBe('E');
    expect(likeNeighbours(b, 1, 0)).toBe('W');
  });
  it('leaves a lone pit, a drain, and other tiles alone', () => {
    expect(likeNeighbours(b, 5, 5)).toBe('');
    expect(likeNeighbours(b, 4, 5)).toBe('');
    expect(likeNeighbours(b, 1, 1)).toBe('');
  });
});
