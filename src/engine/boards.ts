import type { BoardDef, Direction } from './types';
import { emptyBoard, setTile } from './board';
import { composeBoards, composeGrid } from './compose';
import { MAX_COMPOSED_SIZE } from './validate';
import { reactorCore, shakeNBake } from './authentic';
import { fromLayout, type LayoutSpec } from './layout';
import * as layouts from './layouts';

export { reactorCore, shakeNBake } from './authentic';

/**
 * Built-in 10×10 board exercising every element: 4 spawn docks, 3 checkpoints,
 * a pit, normal + express conveyors, both gear spins, walls, 2 board lasers.
 * Used by the engine test suite now and by hot-seat play in Phase 2.
 *
 * Layout sketch (x → E, y → S):
 *   y=1  checkpoint 3 at (8,1)
 *   y=2  checkpoint 2 at (1,2), wall S of (8,2)
 *   y=3  laser emitter at (0,3) firing E; express conveyor N at (6,3)
 *   y=4  gear CW (2,4), express conveyor N (6,4), gear CCW (7,4), wall N of (1,4)
 *   y=5  pit at (4,5)
 *   y=2  wrench at (3,2) on the approach to checkpoint 2
 *   y=6  checkpoint 1 at (8,6)
 *   y=7  conveyors E at (2..4,7), wall E of (5,7); wrench at (7,7)
 *   y=8  laser emitter at (9,8) firing W
 *   y=9  spawns 1–4 at x = 1,3,5,7
 */
export function provingGrounds(): BoardDef {
  const board = emptyBoard('Proving Grounds', 10, 10);

  setTile(board, 1, 9, { kind: 'spawn', n: 1 });
  setTile(board, 3, 9, { kind: 'spawn', n: 2 });
  setTile(board, 5, 9, { kind: 'spawn', n: 3 });
  setTile(board, 7, 9, { kind: 'spawn', n: 4 });

  setTile(board, 8, 6, { kind: 'checkpoint', n: 1 });
  setTile(board, 1, 2, { kind: 'checkpoint', n: 2 });
  setTile(board, 8, 1, { kind: 'checkpoint', n: 3 });

  setTile(board, 4, 5, { kind: 'pit' });

  // Repair sites, mid-route and clear of the spawn row: one on the way up to
  // checkpoint 2, one just short of checkpoint 1.
  setTile(board, 3, 2, { kind: 'wrench' });
  setTile(board, 7, 7, { kind: 'wrench' });

  setTile(board, 2, 7, { kind: 'conveyor', dir: 'E', express: false });
  setTile(board, 3, 7, { kind: 'conveyor', dir: 'E', express: false });
  setTile(board, 4, 7, { kind: 'conveyor', dir: 'E', express: false });
  setTile(board, 6, 4, { kind: 'conveyor', dir: 'N', express: true });
  setTile(board, 6, 3, { kind: 'conveyor', dir: 'N', express: true });

  setTile(board, 2, 4, { kind: 'gear', cw: true });
  setTile(board, 7, 4, { kind: 'gear', cw: false });

  board.walls = [
    { x: 1, y: 4, side: 'N' },
    { x: 5, y: 7, side: 'E' },
    { x: 8, y: 2, side: 'S' },
    // Mounts for the edge lasers (#8407): a laser always sits on a wall.
    { x: 0, y: 3, side: 'W' },
    { x: 9, y: 8, side: 'E' },
  ];

  board.lasers = [
    { pos: { x: 0, y: 3 }, facing: 'E', strength: 1 },
    { pos: { x: 9, y: 8 }, facing: 'W', strength: 1 },
  ];

  return board;
}

/**
 * Built-in 12×10 board about one thing: a clockwise conveyor loop circling
 * the middle. Riding the loop is the fast way between checkpoints; walking
 * around it is slow but dodges the crossfire lasers sweeping rows 4 and 5.
 * Express lanes feed the loop from the north and south, gears sit on the
 * loop's outside corners, a pit and checkpoint 3 wait inside the ring.
 *
 * Layout sketch (x → E, y → S):
 *   y=1..2 express feeder S at (6,1..2) into the loop; gears CW (2,2) / CCW (9,2)
 *   y=2    checkpoint 1 at (10,2), wall S of it
 *   y=3    loop top: belts E at (3..7,3), corner S at (8,3)
 *   y=4    loop sides N (3,4) / S (8,4); pit (6,4); laser (0,4) firing E
 *   y=5    loop sides N (3,5) / S (8,5); checkpoint 3 at (5,5) with wall S;
 *          laser (11,5) firing W
 *   y=6    loop bottom: corner N (3,6), belts W at (4..7,6), corner W (8,6)
 *   y=1    wrench at (8,1) between checkpoint 1 and the loop's feeder
 *   y=6    wrench at (2,6) beside the loop's SW corner, on the way to
 *          checkpoint 2 — both wrenches sit off the laser rows 4 and 5
 *   y=7    checkpoint 2 at (1,7) with wall E; gears CCW (2,7) / CW (9,7);
 *          express feeder N at (5,7..8) into the loop
 *   y=9    spawns 1–4 at x = 2,4,7,9
 */
export function spinCycle(): BoardDef {
  const board = emptyBoard('Spin Cycle', 12, 10);

  setTile(board, 2, 9, { kind: 'spawn', n: 1 });
  setTile(board, 4, 9, { kind: 'spawn', n: 2 });
  setTile(board, 7, 9, { kind: 'spawn', n: 3 });
  setTile(board, 9, 9, { kind: 'spawn', n: 4 });

  setTile(board, 10, 2, { kind: 'checkpoint', n: 1 });
  setTile(board, 1, 7, { kind: 'checkpoint', n: 2 });
  setTile(board, 5, 5, { kind: 'checkpoint', n: 3 });

  setTile(board, 6, 4, { kind: 'pit' });

  // The loop: a clockwise ring of normal belts around the 6×4 center block.
  // Corners are curved sections — riders carried around them turn with the
  // ring (1994 rule), so a lap keeps your Move cards aimed along the belt.
  const ring: [number, number, Direction, ('cw' | 'ccw')?][] = [
    [3, 3, 'E', 'cw'], [4, 3, 'E'], [5, 3, 'E'], [6, 3, 'E'], [7, 3, 'E'], [8, 3, 'S', 'cw'],
    [8, 4, 'S'], [8, 5, 'S'], [8, 6, 'W', 'cw'],
    [7, 6, 'W'], [6, 6, 'W'], [5, 6, 'W'], [4, 6, 'W'], [3, 6, 'N', 'cw'],
    [3, 5, 'N'], [3, 4, 'N'],
  ];
  for (const [x, y, dir, curve] of ring) {
    setTile(board, x, y, curve
      ? { kind: 'conveyor', dir, express: false, curve }
      : { kind: 'conveyor', dir, express: false });
  }

  // Express on-ramps into the loop from the north and south.
  setTile(board, 6, 1, { kind: 'conveyor', dir: 'S', express: true });
  setTile(board, 6, 2, { kind: 'conveyor', dir: 'S', express: true });
  setTile(board, 5, 7, { kind: 'conveyor', dir: 'N', express: true });
  setTile(board, 5, 8, { kind: 'conveyor', dir: 'N', express: true });

  setTile(board, 2, 2, { kind: 'gear', cw: true });
  setTile(board, 9, 2, { kind: 'gear', cw: false });
  setTile(board, 2, 7, { kind: 'gear', cw: false });
  setTile(board, 9, 7, { kind: 'gear', cw: true });

  // Repair sites off the crossfire rows: hopping off the loop to heal costs
  // tempo, not more damage.
  setTile(board, 8, 1, { kind: 'wrench' });
  setTile(board, 2, 6, { kind: 'wrench' });

  board.walls = [
    { x: 10, y: 2, side: 'S' },
    { x: 1, y: 7, side: 'E' },
    { x: 5, y: 5, side: 'S' },
    // Mounts for the edge lasers (#8407): a laser always sits on a wall.
    { x: 0, y: 4, side: 'W' },
    { x: 11, y: 5, side: 'E' },
  ];

  board.lasers = [
    { pos: { x: 0, y: 4 }, facing: 'E', strength: 1 },
    { pos: { x: 11, y: 5 }, facing: 'W', strength: 1 },
  ];

  return board;
}

/**
 * Built-in 12×12 board about one thing: walls and lasers — pick a route
 * north and pay its price. Three ways from the south spawns to the top:
 * the west lane is walled and hazard-free but long; the center gauntlet is
 * a two-lane walled corridor swept end-to-end by one laser per lane —
 * fastest walk, paid in damage; the east express belts skirt a pit column —
 * fast and free if the program is exact. Each lane of the gauntlet is
 * sealed at one end, and that lane's laser is mounted on the seal, firing
 * out through the open end (#8407: every emitter sits on a wall), so a full
 * transit must switch lanes mid-corridor. Checkpoint 2 sits
 * southwest so no single route wins all three legs.
 *
 * Layout sketch (x → E, y → S):
 *   y=1    checkpoint 1 at (4,1), just off the corridor's north exit (lane
 *          5's beam leaves through (5,1)); gear CCW (6,1) in the pocket
 *          behind lane 6's sealed exit; wrench at (3,1) pays out the
 *          gauntlet's toll for whoever survives it
 *   y=2    checkpoint 3 at (10,2); wall N of (6,2) seals lane 6's exit and
 *          carries its laser, firing S down lane 6
 *   y=2..9 the gauntlet: lanes x=5,6, walled W of 5 and E of 6
 *   y=3..6 walls E of (1,3..6) commit the west safe lane mid-board
 *   y=4..6 pit column at (9,4..6); express belts N at (10,4..7) beside it
 *   y=7    express belt E at (9,7) bends the on-ramp around the pits
 *   y=8..9 express on-ramp N at (9,8..9)
 *   y=9    wall S of (5,9) seals lane 5's mouth and carries its laser,
 *          firing N up lane 5
 *   y=9    wrench at (10,9) at the foot of the east on-ramp
 *   y=10   checkpoint 2 at (1,10); gear CW (5,10) in the pocket at lane
 *          5's sealed mouth
 *   y=11   spawns 1–4 at x = 2,4,7,9; 5 and 6 on the corners (0,11) and
 *          (11,11) for 5–6 player games (#7127)
 */
export function theGauntlet(): BoardDef {
  const board = emptyBoard('The Gauntlet', 12, 12);

  setTile(board, 2, 11, { kind: 'spawn', n: 1 });
  setTile(board, 4, 11, { kind: 'spawn', n: 2 });
  setTile(board, 7, 11, { kind: 'spawn', n: 3 });
  setTile(board, 9, 11, { kind: 'spawn', n: 4 });
  setTile(board, 0, 11, { kind: 'spawn', n: 5 });
  setTile(board, 11, 11, { kind: 'spawn', n: 6 });

  setTile(board, 4, 1, { kind: 'checkpoint', n: 1 });
  setTile(board, 1, 10, { kind: 'checkpoint', n: 2 });
  setTile(board, 10, 2, { kind: 'checkpoint', n: 3 });

  // Pit column the east belt line skirts.
  setTile(board, 9, 4, { kind: 'pit' });
  setTile(board, 9, 5, { kind: 'pit' });
  setTile(board, 9, 6, { kind: 'pit' });

  // East shortcut: express on-ramp north, one bend east around the pits,
  // then express north past them toward checkpoint 3. The two bends are
  // curved sections: (9,7) is entered moving N and exits E (cw), (10,7) is
  // entered moving E and exits N (ccw) — riders stay aimed along the belt.
  const belts: [number, number, Direction, ('cw' | 'ccw')?][] = [
    [9, 9, 'N'], [9, 8, 'N'], [9, 7, 'E', 'cw'],
    [10, 7, 'N', 'ccw'], [10, 6, 'N'], [10, 5, 'N'], [10, 4, 'N'],
  ];
  for (const [x, y, dir, curve] of belts) {
    setTile(board, x, y, curve
      ? { kind: 'conveyor', dir, express: true, curve }
      : { kind: 'conveyor', dir, express: true });
  }

  // Rescue gears in the pockets at the sealed corridor mouths.
  setTile(board, 5, 10, { kind: 'gear', cw: true });
  setTile(board, 6, 1, { kind: 'gear', cw: false });

  // Repair sites: one past the gauntlet's north exit (the lane toll is
  // refundable if you live), one at the foot of the east on-ramp.
  setTile(board, 3, 1, { kind: 'wrench' });
  setTile(board, 10, 9, { kind: 'wrench' });

  board.walls = [
    // Gauntlet corridor sides, lanes x=5,6, rows y=2..9.
    ...Array.from({ length: 8 }, (_, i) => ({ x: 5, y: 2 + i, side: 'W' as Direction })),
    ...Array.from({ length: 8 }, (_, i) => ({ x: 6, y: 2 + i, side: 'E' as Direction })),
    // Mouth caps: seal one end of each lane; each carries that lane's laser.
    { x: 5, y: 9, side: 'S' },
    { x: 6, y: 2, side: 'N' },
    // West safe lane, committed mid-board.
    { x: 1, y: 3, side: 'E' },
    { x: 1, y: 4, side: 'E' },
    { x: 1, y: 5, side: 'E' },
    { x: 1, y: 6, side: 'E' },
  ];

  board.lasers = [
    { pos: { x: 5, y: 9 }, facing: 'N', strength: 1 },
    { pos: { x: 6, y: 2 }, facing: 'S', strength: 1 },
  ];

  // Pushers on the corridor walls force the mid-corridor lane switch on a
  // clock: lane 5 is shoved into lane 6 on odd registers, lane 6 shoved
  // back on even — camping a lane means eating the other lane's beam. A
  // third pusher on the west lane's wall squeezes the "safe" route too.
  board.pushers = [
    { pos: { x: 5, y: 5 }, facing: 'E', registers: [1, 3, 5] },
    { pos: { x: 6, y: 6 }, facing: 'W', registers: [2, 4] },
    { pos: { x: 1, y: 4 }, facing: 'W', registers: [2, 4] },
  ];

  return board;
}

/**
 * Built-in 11×11 board about one thing: speed — an express-belt whirlpool
 * circling a pit-guarded core. Riding the ring covers 2 cells per register
 * (10 a turn); express on-ramps at all four cardinal points feed it. The
 * core holds checkpoint 3 behind four corner pits, entered through gear
 * gates on the cardinals that spin whoever passes. The outer floor is
 * belt-free but lasers sweep rows 1 and 9, grazing the N/S ramp mouths —
 * walking is slow and taxed, riding is fast and lethal to sloppy timing.
 * CCW rescue gears sit just off the ring's NE and SW corners, turning
 * hop-offs toward checkpoints 1 and 2.
 *
 * Layout sketch (x → E, y → S):
 *   y=1    laser (0,1) firing E along row 1; N on-ramp S at (5,1..2)
 *   y=2    checkpoint 1 at (9,2)
 *   y=3    ring top: belts E at (3..6,3), corner S at (7,3); rescue gear
 *          CCW (8,3)
 *   y=4    wrench at (9,4) between checkpoint 1 and the E on-ramp
 *   y=6    wrench at (1,6) on the walk down to checkpoint 2
 *   y=4    ring sides N (3,4) / S (7,4); core pits (4,4), (6,4); gear
 *          gate CW (5,4)
 *   y=5    W on-ramp E at (1..2,5); ring N (3,5) / S (7,5); gear gates
 *          CCW (4,5), (6,5); checkpoint 3 at (5,5); E on-ramp W at (8..9,5)
 *   y=6    ring sides N (3,6) / S (7,6); core pits (4,6), (6,6); gear
 *          gate CW (5,6)
 *   y=7    ring bottom: corner N (3,7), belts W at (4..7,7); rescue gear
 *          CCW (2,7)
 *   y=8    checkpoint 2 at (1,8); S on-ramp N at (5,8..9)
 *   y=9    laser (10,9) firing W along row 9
 *   y=10   spawns 1–4 at x = 2,4,6,8
 */
export function vortexArena(): BoardDef {
  const board = emptyBoard('Vortex Arena', 11, 11);

  setTile(board, 2, 10, { kind: 'spawn', n: 1 });
  setTile(board, 4, 10, { kind: 'spawn', n: 2 });
  setTile(board, 6, 10, { kind: 'spawn', n: 3 });
  setTile(board, 8, 10, { kind: 'spawn', n: 4 });

  setTile(board, 9, 2, { kind: 'checkpoint', n: 1 });
  setTile(board, 1, 8, { kind: 'checkpoint', n: 2 });
  setTile(board, 5, 5, { kind: 'checkpoint', n: 3 });

  // The whirlpool: a clockwise ring of express belts around the 3×3 core.
  // Curved corners: the ring turns its riders with it (1994 rule).
  const ring: [number, number, Direction, ('cw' | 'ccw')?][] = [
    [3, 3, 'E', 'cw'], [4, 3, 'E'], [5, 3, 'E'], [6, 3, 'E'], [7, 3, 'S', 'cw'],
    [7, 4, 'S'], [7, 5, 'S'], [7, 6, 'S'], [7, 7, 'W', 'cw'],
    [6, 7, 'W'], [5, 7, 'W'], [4, 7, 'W'], [3, 7, 'N', 'cw'],
    [3, 6, 'N'], [3, 5, 'N'], [3, 4, 'N'],
  ];
  for (const [x, y, dir, curve] of ring) {
    setTile(board, x, y, curve
      ? { kind: 'conveyor', dir, express: true, curve }
      : { kind: 'conveyor', dir, express: true });
  }

  // Express on-ramps feeding the ring from all four cardinal points.
  const ramps: [number, number, Direction][] = [
    [5, 1, 'S'], [5, 2, 'S'],
    [8, 5, 'W'], [9, 5, 'W'],
    [5, 9, 'N'], [5, 8, 'N'],
    [1, 5, 'E'], [2, 5, 'E'],
  ];
  for (const [x, y, dir] of ramps) {
    setTile(board, x, y, { kind: 'conveyor', dir, express: true });
  }

  // The core: checkpoint 3 behind corner pits, entered via gear gates.
  setTile(board, 4, 4, { kind: 'pit' });
  setTile(board, 6, 4, { kind: 'pit' });
  setTile(board, 4, 6, { kind: 'pit' });
  setTile(board, 6, 6, { kind: 'pit' });
  setTile(board, 5, 4, { kind: 'gear', cw: true });
  setTile(board, 5, 6, { kind: 'gear', cw: true });
  setTile(board, 4, 5, { kind: 'gear', cw: false });
  setTile(board, 6, 5, { kind: 'gear', cw: false });

  // Rescue gears off the ring's NE and SW corners: a robot hopping off
  // toward a checkpoint gets turned its way for free.
  setTile(board, 8, 3, { kind: 'gear', cw: false });
  setTile(board, 2, 7, { kind: 'gear', cw: false });

  // Repair sites on the outer floor, clear of the laser rows 1 and 9:
  // walking the slow lane at least lets you patch up on the way.
  setTile(board, 9, 4, { kind: 'wrench' });
  setTile(board, 1, 6, { kind: 'wrench' });

  // Mounts for the edge lasers (#8407): a laser always sits on a wall.
  board.walls = [
    { x: 0, y: 1, side: 'W' },
    { x: 10, y: 9, side: 'E' },
  ];

  board.lasers = [
    { pos: { x: 0, y: 1 }, facing: 'E', strength: 1 },
    { pos: { x: 10, y: 9 }, facing: 'W', strength: 1 },
  ];

  return board;
}

/**
 * Built-in 12×11 board about one thing: pits — floor islands split by
 * 1-wide pit channels. Every crossing is a choice: narrow floor causeways
 * are free and direct but 1-wide (a push or a sloppy program is a life),
 * while conveyor bridges carry you across hands-free — the south one under
 * a laser that taxes every rider. The middle band is two islands split by
 * a pit gate; one laser sweeps that row into the gate. Checkpoints sit one
 * per island so every leg forces a crossing; spawns line a south mainland
 * clear of both beams.
 *
 * Layout sketch (x → E, y → S):
 *   y=0..3 north island; checkpoint 3 at (5,1); gear CCW (9,3) above the
 *          east causeway's landing; wrench at (8,2) past that landing
 *   y=4    north channel: pits x=0..11 except belt bridge N at (2,4) and
 *          floor causeway at (9,4)
 *   y=5..7 middle band: west island x=0..5 with checkpoint 1 at (1,5),
 *          a wrench at (4,5) and the north bridge on-ramp N at (2,5);
 *          pit gate column x=6 (pits
 *          (6,5),(6,7), floor gate (6,6)); east island x=7..11 with
 *          checkpoint 2 at (10,6); laser (0,6) firing E along row 6 into
 *          the gate, stopped by a wall E of (7,6); gear CW (3,7) above the
 *          west causeway's landing
 *   y=8    south channel: pits x=0..11 except floor causeway at (3,8) and
 *          belt bridge N at (8,8)
 *   y=9..10 mainland; south bridge on-ramp N at (8,9); laser (8,10) firing
 *          N up the bridge, stopped by a wall N of (8,7) — riders take the
 *          beam both bridge registers; spawns 1–4 at x = 2,4,7,9 on y=10
 */
export function pitArchipelago(): BoardDef {
  const board = emptyBoard('Pit Archipelago', 12, 11);

  setTile(board, 2, 10, { kind: 'spawn', n: 1 });
  setTile(board, 4, 10, { kind: 'spawn', n: 2 });
  setTile(board, 7, 10, { kind: 'spawn', n: 3 });
  setTile(board, 9, 10, { kind: 'spawn', n: 4 });

  setTile(board, 1, 5, { kind: 'checkpoint', n: 1 });
  setTile(board, 10, 6, { kind: 'checkpoint', n: 2 });
  setTile(board, 5, 1, { kind: 'checkpoint', n: 3 });

  // South channel (y=8) and north channel (y=4): full-width pit moats,
  // each pierced by one floor causeway and one belt bridge.
  for (let x = 0; x < 12; x++) {
    if (x !== 3 && x !== 8) setTile(board, x, 8, { kind: 'pit' });
    if (x !== 2 && x !== 9) setTile(board, x, 4, { kind: 'pit' });
  }
  // Middle divider: pit gate column between the west and east islands.
  setTile(board, 6, 5, { kind: 'pit' });
  setTile(board, 6, 7, { kind: 'pit' });

  // Belt bridges: a mainland/island on-ramp feeding the cell that spans
  // the channel, dumping onto the far shore.
  setTile(board, 8, 9, { kind: 'conveyor', dir: 'N', express: false });
  setTile(board, 8, 8, { kind: 'conveyor', dir: 'N', express: false });
  setTile(board, 2, 5, { kind: 'conveyor', dir: 'N', express: false });
  setTile(board, 2, 4, { kind: 'conveyor', dir: 'N', express: false });

  // Spinners on the causeway landings: crossing on foot costs a facing.
  setTile(board, 3, 7, { kind: 'gear', cw: true });
  setTile(board, 9, 3, { kind: 'gear', cw: false });

  // Repair sites, one island each side of the crossings, off both beams: a
  // botched crossing costs a life, a survived one can at least be patched.
  setTile(board, 4, 5, { kind: 'wrench' });
  setTile(board, 8, 2, { kind: 'wrench' });

  board.walls = [
    { x: 7, y: 6, side: 'E' }, // stops the row-6 beam at the east island's shore
    { x: 8, y: 7, side: 'N' }, // stops the bridge beam; the landing sidesteps
    // Mounts for the edge lasers (#8407): a laser always sits on a wall.
    { x: 0, y: 6, side: 'W' },
    { x: 8, y: 10, side: 'S' },
  ];

  board.lasers = [
    { pos: { x: 0, y: 6 }, facing: 'E', strength: 1 },
    { pos: { x: 8, y: 10 }, facing: 'N', strength: 1 },
  ];

  return board;
}

/**
 * 12×7 staging yard meant to sit UNDER a factory floor via `composeBoards`:
 * 6 spawn docks behind baffle walls, no checkpoints. Deliberately not a
 * playable board on its own — it only exists as the docks half of a
 * composed board (see Grand Circuit).
 *
 * Layout sketch (x → E, y → S):
 *   y=2   baffle walls N of x=3,4 and x=7,8 — the outer docks launch
 *         straight, the inner docks sidestep through the center gap
 *   y=6   spawns 1–4 at x = 2,4,7,9; bay-divider walls E of (3,6) and
 *         W of (8,6) split the pairs; spawns 5 and 6 on the flanks at
 *         x = 0 and 11, used only by 5–6 player games (#7127)
 */
export function dockyard(): BoardDef {
  const board = emptyBoard('Dockyard', 12, 7);

  setTile(board, 2, 6, { kind: 'spawn', n: 1 });
  setTile(board, 4, 6, { kind: 'spawn', n: 2 });
  setTile(board, 7, 6, { kind: 'spawn', n: 3 });
  setTile(board, 9, 6, { kind: 'spawn', n: 4 });
  setTile(board, 0, 6, { kind: 'spawn', n: 5 });
  setTile(board, 11, 6, { kind: 'spawn', n: 6 });

  board.walls = [
    { x: 3, y: 6, side: 'E' },
    { x: 8, y: 6, side: 'W' },
    { x: 3, y: 2, side: 'N' },
    { x: 4, y: 2, side: 'N' },
    { x: 7, y: 2, side: 'N' },
    { x: 8, y: 2, side: 'N' },
  ];

  // Pushers on two baffles bounce dawdlers back toward the docks: a launch
  // that stalls in front of a baffle gets shoved south on the piston's beat.
  board.pushers = [
    { pos: { x: 3, y: 2 }, facing: 'S', registers: [1, 3, 5] },
    { pos: { x: 8, y: 2 }, facing: 'S', registers: [2, 4] },
  ];

  return board;
}

const layoutSpecs = Object.values(layouts) as LayoutSpec[];
const layoutKey = (spec: LayoutSpec) => spec.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/**
 * Every built-in board, keyed by a stable id shared between the client
 * (pickers) and Convex (createGame's `builtin` arg). Entry order is the
 * display order in pickers.
 *
 * Grand Circuit is the composed one: Spin Cycle stacked on the Dockyard
 * staging yard (12×17) — Spin Cycle's own spawns are stripped, the race
 * launches from the docks.
 */
export const BUILTIN_BOARDS: Record<string, { name: string; factory: () => BoardDef }> = {
  'proving-grounds': { name: 'Proving Grounds', factory: provingGrounds },
  'spin-cycle': { name: 'Spin Cycle', factory: spinCycle },
  'the-gauntlet': { name: 'The Gauntlet', factory: theGauntlet },
  'vortex-arena': { name: 'Vortex Arena', factory: vortexArena },
  'pit-archipelago': { name: 'Pit Archipelago', factory: pitArchipelago },
  'grand-circuit': {
    name: 'Grand Circuit',
    factory: () => composeBoards([spinCycle(), dockyard()], 'Grand Circuit'),
  },
  // Authentic boards, transcribed from printed originals (authentic.ts from
  // photographs, layouts.ts from reference sheets). Composed over the
  // dockyard: the printed boards carry no docks of their own. Names are ours.
  'hot-zone': {
    name: 'Hot Zone',
    factory: () => composeBoards([reactorCore(), dockyard()], 'Hot Zone'),
  },
  'rattle-oven': {
    name: 'Rattle Oven',
    factory: () => composeBoards([shakeNBake(), dockyard()], 'Rattle Oven'),
  },
  ...Object.fromEntries(
    layoutSpecs.map((spec) => [
      layoutKey(spec),
      { name: spec.name, factory: () => composeBoards([fromLayout(spec), dockyard()], spec.name) },
    ]),
  ),
};

/**
 * Boards usable as one part of a multi-board course ({@link buildGridBoard}),
 * keyed like BUILTIN_BOARDS. The printed boards appear bare — no docks —
 * because the course gets one set of docks, not one per part. Grand Circuit is
 * omitted: its bare part is Spin Cycle.
 */
export const PART_BOARDS: Record<string, { name: string; factory: () => BoardDef }> = {
  'proving-grounds': BUILTIN_BOARDS['proving-grounds'],
  'spin-cycle': BUILTIN_BOARDS['spin-cycle'],
  'the-gauntlet': BUILTIN_BOARDS['the-gauntlet'],
  'vortex-arena': BUILTIN_BOARDS['vortex-arena'],
  'pit-archipelago': BUILTIN_BOARDS['pit-archipelago'],
  'hot-zone': { name: 'Hot Zone', factory: reactorCore },
  'rattle-oven': { name: 'Rattle Oven', factory: shakeNBake },
  ...Object.fromEntries(
    layoutSpecs.map((spec) => [layoutKey(spec), { name: spec.name, factory: () => fromLayout(spec) }]),
  ),
};

export const MAX_GRID_ROWS = 3;
export const MAX_GRID_COLUMNS = 3;

/**
 * Build one course from several boards laid out in `rows` of PART_BOARDS keys
 * (`rows[0]` is the northmost row, each row runs left to right). The shared
 * entry point for the setup screen (preview, hot-seat) and Convex createGame
 * (authoritative rebuild from the same keys). Parts with no spawn docks of
 * their own get the Dockyard laid under the whole course; side sizes may
 * reach MAX_COMPOSED_SIZE. Throws on an unknown key, an oversized layout, or a
 * course that fails validation.
 */
export function buildGridBoard(rows: string[][]): BoardDef {
  if (rows.length === 0 || rows.length > MAX_GRID_ROWS) {
    throw new Error(`a course needs 1–${MAX_GRID_ROWS} rows of boards`);
  }
  const parts = rows.map((row) => {
    if (row.length === 0 || row.length > MAX_GRID_COLUMNS) {
      throw new Error(`each row needs 1–${MAX_GRID_COLUMNS} boards`);
    }
    return row.map((key) => {
      const entry = Object.hasOwn(PART_BOARDS, key) ? PART_BOARDS[key] : undefined;
      if (!entry) throw new Error(`Unknown board "${key}"`);
      return entry.factory();
    });
  });
  const hasDocks = parts.some((row) =>
    row.some((p) => p.tiles.some((r) => r.some((t) => t.kind === 'spawn'))),
  );
  if (!hasDocks) parts.push([dockyard()]);
  const name = rows.map((row) => row.map((k) => PART_BOARDS[k].name).join(' + ')).join(' / ');
  return composeGrid(parts, name, MAX_COMPOSED_SIZE);
}
