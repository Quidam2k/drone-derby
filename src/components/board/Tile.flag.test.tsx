import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Tile } from './Tile';
import { boardCellMaps } from './Board';
import { applyFlagPlacements, emptyBoard, setTile } from '../../engine';

describe('flag overlay rendering', () => {
  it('draws the belt AND a numbered flag badge on the same square', () => {
    const b = emptyBoard('t', 8, 8);
    setTile(b, 3, 3, { kind: 'conveyor', dir: 'E', express: false });
    const placed = applyFlagPlacements(b, [{ x: 3, y: 3 }]);
    expect(boardCellMaps(placed).flagsByCell.get('3,3')).toBe(1);
    const html = renderToStaticMarkup(
      <Tile def={placed.tiles[3][3]} walls={[]} emitterFacings={[]} flag={1} />,
    );
    expect(html).toContain('tile-conveyor');
    expect(html).toContain('flag-overlay');
    expect(html).toContain('data-flag="1"');
  });

  it('a plain tile draws no overlay', () => {
    const html = renderToStaticMarkup(
      <Tile def={{ kind: 'floor' }} walls={[]} emitterFacings={[]} />,
    );
    expect(html).not.toContain('flag-overlay');
  });
});
