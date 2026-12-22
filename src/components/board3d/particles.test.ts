import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CHUNKS, ParticleField, SPECKS } from './particles';
import { dressRobot, oneCoat, ROBOT_SCALE, sootLevel } from './robotDress';
import { loadChassis, RobotRig, SEAT_COLORS } from './robots';

const at = new THREE.Vector3(1.5, 0, 1.5);
function run(field: ParticleField, seconds: number): boolean {
  let live = false;
  for (let t = 0; t < seconds; t += 1 / 30) live = field.step(1 / 30);
  return live;
}

describe('particles', () => {
  it('an explosion is in the air, then the air clears and the loop can sleep', () => {
    const field = new ParticleField();
    field.explode(at, 0xff0000);
    expect(field.step(1 / 60)).toBe(true);
    expect(run(field, 3)).toBe(false);
    expect(field.group.children.every((c) => !c.visible)).toBe(true);
  });

  it('every burst ends, including the longest', () => {
    const field = new ParticleField();
    field.celebrate(12, 16);
    field.confetti(at, 0xffffff);
    field.embers(at);
    field.strike(at, { x: 1, z: 0 });
    field.wound(at, true);
    expect(run(field, 5)).toBe(false);
  });

  it('reduced motion throws nothing', () => {
    const field = new ParticleField();
    field.still = true;
    field.explode(at, 0xff0000);
    field.celebrate(12, 16);
    expect(field.step(1 / 60)).toBe(false);
  });

  it('six wrecks at once reuse old specks instead of growing', () => {
    const field = new ParticleField();
    for (let i = 0; i < 6; i++) field.explode(at, 0xff0000);
    expect(field.step(1 / 60)).toBe(true);
    const [soft, chunks] = field.group.children as [THREE.Mesh, THREE.InstancedMesh];
    expect((soft.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(SPECKS);
    expect(chunks.count).toBe(CHUNKS);
  });
});

describe('robot dress', () => {
  it('draws each moving part once, and keeps every part and triangle', async () => {
    const meshes = (o: THREE.Object3D) => {
      const found: THREE.Mesh[] = [];
      o.traverse((m) => (m as THREE.Mesh).isMesh && found.push(m as THREE.Mesh));
      return found;
    };
    const size = (o: THREE.Object3D) => meshes(o).reduce((n, m) => n + (m.geometry.index ?? m.geometry.getAttribute('position')).count, 0);
    (await loadChassis()).forEach((plain, look) => {
      const coat = oneCoat(plain!, look);
      expect(size(coat)).toBe(size(plain!));
      expect(meshes(coat).length).toBeLessThanOrEqual(8);
      const [before, after] = [new RobotRig(plain, look), new RobotRig(coat, look)];
      expect(after.animParts().map((p) => p.name)).toEqual(before.animParts().map((p) => p.name));
      expect(after.headlightStart).toBeCloseTo(before.headlightStart, 5);
    });
  });

  it('soot builds with damage and comes off again with repairs', () => {
    expect(sootLevel(0)).toBe(0);
    expect(sootLevel(9)).toBe(1);
    const paint = new THREE.MeshStandardMaterial({ color: SEAT_COLORS[0] });
    const robot = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(), paint));
    const dress = dressRobot(robot, 0);
    const clean = paint.color.getHex();
    dress.update({ damage: 6, lit: true, facing: true });
    expect(paint.color.getHex()).not.toBe(clean);
    dress.update({ damage: 0, lit: true, facing: true });
    expect(paint.color.getHex()).toBe(clean);
    expect(robot.scale.x).toBe(ROBOT_SCALE);
  });

  it('a sleeping robot loses its pool of light', () => {
    const robot = new THREE.Group();
    const dress = dressRobot(robot, 1);
    dress.update({ damage: 0, lit: false, facing: true });
    expect(robot.children[0].visible).toBe(false);
  });
});
