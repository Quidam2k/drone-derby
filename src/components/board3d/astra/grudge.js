export const meta = {
  id: "grudge",
  name: "Grudge",
  tagline: "I was here first.",
  silhouette: "A squat rectangular crawler carries two broad tracks, a chevron-shaped front plow and a scowling armored cab.",
  parts: ["axle_front", "axle_rear", "plow", "head"]
};

export function build(THREE, opts = {}) {
  const root = new THREE.Group();
  root.name = meta.id;

  const PI = Math.PI;
  const material = (color, metalness = 0.12, roughness = 0.36) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness });

  const paint = material(opts.color ?? 0xf5a919);
  const trim = material(opts.accent ?? 0xffedc4);
  const rubber = material(0x222735, 0.04, 0.76);
  const tread = material(0x39414f, 0.08, 0.58);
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

  function box(p, m, x, y, z, w, h, d) {
    return mesh(p, new THREE.BoxGeometry(w, h, d), m, x, y, z);
  }

  function axle(p, m, x, y, z, r, length) {
    const g = new THREE.CylinderGeometry(r, r, length, 24);
    return mesh(p, g.rotateZ(PI / 2), m, x, y, z);
  }

  function plate(p, m, points, x, y, z, h, b = 0) {
    const shape = new THREE.Shape(
      points.map(([u, v]) => new THREE.Vector2(u, -v))
    );

    const g = new THREE.ExtrudeGeometry(shape, {
      depth: h,
      bevelEnabled: b > 0,
      bevelSize: b,
      bevelThickness: b,
      bevelSegments: 2
    });

    return mesh(p, g.rotateX(-PI / 2), m, x, y, z);
  }

  function armor(p, m, x, y, z, w, h, d, cut) {
    const a = w / 2;
    const b = d / 2;

    return plate(p, m, [
      [-a + cut, b], [a - cut, b],
      [a, b - cut], [a, -b + cut],
      [a - cut, -b], [-a + cut, -b],
      [-a, -b + cut], [-a, b - cut]
    ], x, y, z, h, 0.008);
  }

  // The display base and direction marker: a contact-sheet prop. The game
  // board passes base: false and draws its own headlight for "front".
  if (opts.base !== false) {
    mesh(root, new THREE.CylinderGeometry(0.5, 0.5, 0.06, 64),
      rubber, 0, 0.03, 0);

    const ring = new THREE.TorusGeometry(0.476, 0.006, 6, 64, 2 * PI - 0.4);
    ring.rotateZ(PI / 2 + 0.2).rotateX(PI / 2);
    mesh(root, ring, paint, 0, 0.06, 0);

    plate(root, trim, [
      [0, 0.486], [0.061, 0.410],
      [0, 0.429], [-0.061, 0.410]
    ], 0, 0.06, 0, 0.012);
  }

  const front = joint(root, "axle_front", 0, 0.17, 0.142);
  const rear = joint(root, "axle_rear", 0, 0.17, -0.158);

  // Rounded belt ends and exposed outer wheel bosses.
  for (const s of [-1, 1]) {
    const x = s * 0.239;

    box(root, rubber, x, 0.17, -0.008, 0.15, 0.22, 0.3);

    for (const a of [front, rear]) {
      axle(a, rubber, x, 0, 0, 0.11, 0.15);
      axle(a, steel, s * 0.317, 0, 0, 0.078, 0.014);
      axle(a, paint, s * 0.328, 0, 0, 0.051, 0.015);

      // A rectangular key makes wheel rotation visible.
      box(a, trim, s * 0.337, 0, 0.021, 0.008, 0.018, 0.036);
    }

    for (let i = 0; i < 5; i++) {
      box(root, tread, x, 0.281, -0.156 + i * 0.074,
        0.159, 0.019, 0.041);
    }

    armor(root, paint, x, 0.294, -0.012,
      0.128, 0.059, 0.348, 0.029);

    box(root, trim, x, 0.363, 0.119, 0.104, 0.009, 0.027);
  }

  armor(root, rubber, 0, 0.182, -0.008,
    0.378, 0.133, 0.378, 0.044);

  armor(root, paint, 0, 0.308, -0.019,
    0.389, 0.132, 0.398, 0.047);

  // Twin exhausts sit behind the cab.
  for (const s of [-1, 1]) {
    const x = s * 0.126;
    const z = -0.221;

    mesh(root, new THREE.CylinderGeometry(0.036, 0.044, 0.173, 12),
      steel, x, 0.432, z);

    mesh(root, new THREE.CylinderGeometry(0.047, 0.047, 0.029, 12),
      rubber, x, 0.519, z);

    mesh(root, new THREE.CylinderGeometry(0.031, 0.031, 0.008, 12),
      glass, x, 0.536, z);
  }

  // The plow lifts about a transverse hinge behind the blade.
  const plow = joint(root, "plow", 0, 0.19, 0.153);

  for (const s of [-1, 1]) {
    box(plow, steel, s * 0.118, 0, 0.079, 0.034, 0.041, 0.165);
  }

  const blade = [
    [-0.287, 0.102],
    [0, 0.177],
    [0.287, 0.102],
    [0.287, 0.165],
    [0, 0.235],
    [-0.287, 0.165]
  ];

  plate(plow, paint, blade, 0, -0.074, 0, 0.15, 0.009);
  plate(plow, steel, blade, 0, -0.089, 0, 0.022, 0.004);

  for (const s of [-1, 1]) {
    const stripe = box(plow, trim, s * 0.188, 0.087, 0.154,
      0.046, 0.012, 0.068);
    stripe.rotation.y = s * 0.24;
  }

  // A squared-off helmet with a deliberately cranky expression.
  const head = joint(root, "head", 0, 0.429, 0.026);

  armor(head, paint, 0, 0, 0, 0.316, 0.153, 0.243, 0.044);
  armor(head, glass, 0, 0.034, 0.097, 0.282, 0.083, 0.086, 0.024);
  armor(head, paint, 0, 0.144, -0.008, 0.331, 0.035, 0.256, 0.047);

  for (const s of [-1, 1]) {
    const eye = box(head, light, s * 0.065, 0.078, 0.149,
      0.067, 0.024, 0.014);
    eye.rotation.z = s * 0.19;
  }

  plate(head, trim, [
    [0, 0.091], [0.049, 0.026],
    [0.023, 0.026], [0.023, -0.06],
    [-0.023, -0.06], [-0.023, 0.026], [-0.049, 0.026]
  ], 0, 0.187, 0, 0.008);

  return root;
}
