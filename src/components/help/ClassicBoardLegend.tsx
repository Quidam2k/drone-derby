// Drone Derby's "What's on this board?" legend: the shared rows, each drawn
// with the same sprite the DOM board uses for that piece.

import { useMemo, type ReactNode } from 'react';
import type { BoardDef } from '../../engine';
import { CARD_GLYPH, CARD_HELP, CARD_LABEL } from '../cards';
import {
  CheckpointSprite,
  ConveyorSprite,
  CrusherSprite,
  DrainSprite,
  EmitterSprite,
  FlamerSprite,
  GearSprite,
  OilSprite,
  PitSprite,
  PortalSprite,
  PusherSprite,
  RadiationSprite,
  RepulsorSprite,
  SpawnSprite,
  TeleporterSprite,
  TrapdoorSprite,
  WasteSprite,
  WaterSprite,
  WhirlpoolSprite,
  WrenchSprite,
} from '../board/sprites';
import { BoardLegend } from './HelpPanels';
import { piecesOn, type PieceKey } from './pieces';

const SPRITE: Record<PieceKey, () => ReactNode> = {
  checkpoint: () => <CheckpointSprite n={1} />,
  wrench: () => <WrenchSprite />,
  spawn: () => <SpawnSprite n={1} />,
  conveyor: () => <ConveyorSprite dir="N" express={false} />,
  express: () => <ConveyorSprite dir="N" express />,
  gear: () => <GearSprite cw />,
  pit: () => <PitSprite />,
  drain: () => <DrainSprite />,
  trapdoor: () => <TrapdoorSprite registers={[1, 3, 5]} />,
  laser: () => <EmitterSprite facing="E" />,
  pusher: () => <PusherSprite facing="N" registers={[1, 3, 5]} />,
  crusher: () => <CrusherSprite registers={[2, 4]} />,
  flamer: () => <FlamerSprite registers={[1, 3, 5]} />,
  radiation: () => <RadiationSprite />,
  waste: () => <WasteSprite />,
  portal: () => <PortalSprite color="red" />,
  teleporter: () => <TeleporterSprite />,
  repulsor: () => <RepulsorSprite />,
  oil: () => <OilSprite />,
  water: () => <WaterSprite current="N" />,
  whirlpool: () => <WhirlpoolSprite cw />,
  wall: () => <span className="legend-wall" />,
  oneWay: () => <span className="legend-wall oneway" />,
};

const TILE_CLASS: Partial<Record<PieceKey, string>> = {
  pit: 'rules-tile-pit',
  drain: 'rules-tile-pit',
  conveyor: 'rules-tile-conveyor',
  express: 'rules-tile-conveyor',
};

const CARDS = (Object.keys(CARD_LABEL) as (keyof typeof CARD_LABEL)[]).map((t) => ({
  glyph: CARD_GLYPH[t],
  label: CARD_LABEL[t],
  help: CARD_HELP[t],
}));

export function ClassicBoardLegend({ board, open }: { board: BoardDef; open?: boolean }) {
  const pieces = useMemo(() => piecesOn({ ...board, tiles: board.tiles.flat() }), [board]);
  return (
    <BoardLegend
      open={open}
      pieces={pieces}
      cards={CARDS}
      edge="a drop, not a wall. Go over it and your robot is destroyed."
      icon={(key) => <span className={`rules-tile ${TILE_CLASS[key] ?? ''}`}>{SPRITE[key]()}</span>}
    />
  );
}
