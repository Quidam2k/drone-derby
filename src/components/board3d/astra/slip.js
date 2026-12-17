export const meta = {
  id: "slip",
  name: "Slip",
  tagline: "Catch me on the straight.",
  silhouette: "A forward-leaning speed skater stretches between two long staggered runners with swept arms and a streaming scarf.",
  parts: [
    "leg_L", "leg_R", "ski_L", "ski_R",
    "arm_L", "arm_R",
    "head", "scarf"
  ]
};

export function build(THREE, opts = {}) {
  const root = new THREE.Group();
  root.name = meta.id;

  const PI = Math.PI;
  const V = THREE.Vector3;
  const material = (color, metalness = 0.12, roughness = 0.36) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness });

  const paint = material(opts.color ?? 0x8956d8);
  const trim = material(opts.accent ?? 0xffedc4);
  const rubber = material(0x222735, 0.04, 0.76);
  const steel = material(0x91a5af, 0.68, 0.29);
  const glass = material(0x102536, 0.32, 0.19);
  // Named "eye" and self-lit so the game rig can blink it and darken it on
  // power-down (src/components/board3d/robots.ts).
  const light = material(0x91fff0, 0.08, 0.21);
  light.name = "eye";
  light.emissive.setHex(0x91fff0);
  light.emissiveIntensity = 0.9;

  function mesh(p, g, m, x, y, z) {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    p.add(o);
    return o;
  }

  function joint(p, name, x, y, z) {
    const o = new THREE.Group();
    o.name = name;
    o.position.set(x, y, z);
    p.add(o);
    return o;
  }

  function oval(p, m, x, y, z, a, b, c) {
    const o = mesh(p, new THREE.SphereGeometry(1, 24, 16), m, x, y, z);
    o.scale.set(a, b, c);
    return o;
  }

  function strut(p, m, a, b, r1, r2) {
    const d = b.clone().sub(a);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const g = new THREE.CylinderGeometry(r2, r1, d.length(), 12);
    const o = mesh(p, g, m, mid.x, mid.y, mid.z);
    o.quaternion.setFromUnitVectors(new V(0, 1, 0), d.normalize());
    return o;
  }

  function profile(shape, width, bevel) {
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: width,
      bevelEnabled: bevel > 0,
      bevelSize: bevel,
      bevelThickness: bevel,
      bevelSegments: 2,
      curveSegments: 12
    });

    // Draw in longitudinal Z and height Y, then extrude across X.
    return g.translate(0, 0, -width / 2).rotateY(-PI / 2);
  }

  // The display base and direction marker: a contact-sheet prop. The game
  // board passes base: false and draws its own headlight for "front".
  if (opts.base !== false) {
    mesh(root, new THREE.CylinderGeometry(0.5, 0.5, 0.06, 64),
      rubber, 0, 0.03, 0);

    const ring = new THREE.TorusGeometry(0.476, 0.006, 6, 64, 2 * PI - 0.4);
    ring.rotateZ(PI / 2 + 0.2).rotateX(PI / 2);
    mesh(root, ring, paint, 0, 0.06, 0);

    const arrow = new THREE.Shape();
    arrow.moveTo(0, -0.486);
    arrow.lineTo(0.061, -0.410);
    arrow.lineTo(0, -0.429);
    arrow.lineTo(-0.061, -0.410);
    arrow.closePath();

    const marker = new THREE.ExtrudeGeometry(arrow, {
      depth: 0.012, bevelEnabled: false
    });
    mesh(root, marker.rotateX(-PI / 2), trim, 0, 0.06, 0);
  }

  // Raised curling tips distinguish the front of each runner.
  const skiShape = new THREE.Shape();
  skiShape.moveTo(-0.332, -0.081);
  skiShape.lineTo(0.247, -0.081);
  skiShape.quadraticCurveTo(0.32, -0.075, 0.351, -0.005);
  skiShape.lineTo(0.329, 0.017);
  skiShape.quadraticCurveTo(0.292, -0.036, 0.234, -0.039);
  skiShape.lineTo(-0.305, -0.039);
  skiShape.lineTo(-0.332, -0.054);
  skiShape.closePath();

  const runner = profile(skiShape, 0.111, 0.007);

  const edgeShape = new THREE.Shape();
  edgeShape.moveTo(-0.292, -0.115);
  edgeShape.lineTo(0.231, -0.115);
  edgeShape.quadraticCurveTo(0.269, -0.113, 0.295, -0.071);
  edgeShape.lineTo(-0.278, -0.071);
  edgeShape.closePath();

  const edge = profile(edgeShape, 0.028, 0);

  for (const s of [-1, 1]) {
    const x = s * 0.162;
    const z = s * 0.034;
    // The whole leg (runner, shin, knee, thigh) is one group, so the game rig
    // can slide it for a skating stroke without opening a gap at the ankle.
    const leg = joint(root, s > 0 ? "leg_L" : "leg_R", 0, 0, 0);
    const ski = joint(leg, s > 0 ? "ski_L" : "ski_R", x, 0.175, z);

    ski.rotation.y = -s * 0.065;

    mesh(ski, runner, paint, 0, 0, 0);
    mesh(ski, edge, steel, 0, 0, 0);

    oval(ski, rubber, 0, -0.014, 0, 0.063, 0.041, 0.108);
    oval(ski, paint, 0, 0.013, 0.013, 0.067, 0.059, 0.104);

    const stripe = new THREE.BoxGeometry(0.098, 0.009, 0.028);
    mesh(ski, stripe, trim, 0, -0.027, 0.189);

    // Bent knees give the two feet a staggered racing stride.
    const ankle = new V(x, 0.203, z);
    const knee = new V(s * 0.138, 0.326, z + 0.081);
    const hip = new V(s * 0.079, 0.423, -0.092);

    strut(leg, steel, ankle, knee, 0.031, 0.04);
    strut(leg, paint, knee, hip, 0.055, 0.064);

    oval(leg, trim, knee.x, knee.y, knee.z, 0.052, 0.052, 0.052);
  }

  oval(root, rubber, 0, 0.416, -0.088, 0.133, 0.082, 0.109);

  const torso = oval(root, paint, 0, 0.525, -0.021,
    0.153, 0.188, 0.122);
  torso.rotation.x = 0.55;

  const chest = oval(root, trim, 0, 0.534, 0.072,
    0.086, 0.108, 0.033);
  chest.rotation.x = 0.55;

  // The arms sweep outward and back from shoulder pivots.
  for (const s of [-1, 1]) {
    const arm = joint(root, s > 0 ? "arm_L" : "arm_R",
      s * 0.128, 0.588, 0.016);

    const elbow = new V(s * 0.099, -0.072, -0.119);
    const hand = new V(s * 0.144, -0.121, -0.266);

    oval(arm, paint, 0, 0, 0, 0.062, 0.062, 0.062);
    strut(arm, paint, new V(), elbow, 0.048, 0.037);
    oval(arm, steel, elbow.x, elbow.y, elbow.z, 0.039, 0.039, 0.039);
    strut(arm, steel, elbow, hand, 0.025, 0.033);

    const mitten = oval(arm, paint, hand.x, hand.y, hand.z,
      0.052, 0.045, 0.071);
    mitten.rotation.y = -s * 0.29;
  }

  // A long folded ribbon occupies the gap between the arms.
  const scarf = joint(root, "scarf", 0, 0.634, 0.012);

  const ribbon = new THREE.Shape();
  ribbon.moveTo(0, 0.018);
  ribbon.bezierCurveTo(-0.106, 0.023, -0.164, 0.093, -0.258, 0.068);
  ribbon.lineTo(-0.407, 0.023);
  ribbon.lineTo(-0.362, -0.008);
  ribbon.lineTo(-0.405, -0.04);
  ribbon.bezierCurveTo(-0.282, -0.015, -0.176, 0.025, -0.091, -0.028);
  ribbon.lineTo(0, -0.033);
  ribbon.closePath();

  mesh(scarf, profile(ribbon, 0.087, 0.005), paint, 0, 0, 0);

  const scarfBand = mesh(scarf,
    new THREE.BoxGeometry(0.099, 0.077, 0.023),
    trim, 0, 0.023, -0.316);
  scarfBand.rotation.x = -0.27;

  scarf.rotation.y = 0.15;

  // An elongated speed helmet and tiny ear bearings.
  const head = joint(root, "head", 0, 0.651, 0.114);

  const helmet = oval(head, paint, 0, 0.061, -0.022,
    0.153, 0.134, 0.19);
  helmet.rotation.x = -0.11;

  oval(head, glass, 0, 0.047, 0.115, 0.142, 0.067, 0.069);

  for (const s of [-1, 1]) {
    oval(head, light, s * 0.056, 0.053, 0.177,
      0.027, 0.025, 0.013);

    const bearing = new THREE.CylinderGeometry(0.041, 0.041, 0.024, 20);
    mesh(head, bearing.rotateZ(PI / 2), trim,
      s * 0.145, 0.047, -0.017);
  }

  const crest = oval(head, trim, 0, 0.174, -0.053,
    0.023, 0.022, 0.126);
  crest.rotation.x = -0.11;

  return root;
}
