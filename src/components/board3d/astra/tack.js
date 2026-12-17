export const meta = {
  id: "tack",
  name: "Tack",
  tagline: "Six feet. No hesitation.",
  silhouette: "A low hexagonal beetle shell spreads into six articulated legs and a pair of cheeky feelers.",
  parts: [
    "leg_LF", "leg_LM", "leg_LR",
    "leg_RF", "leg_RM", "leg_RR",
    "head", "antenna_L", "antenna_R"
  ]
};

export function build(THREE, opts = {}) {
  const root = new THREE.Group();
  root.name = meta.id;

  const PI = Math.PI;
  const V = THREE.Vector3;
  const material = (color, metalness = 0.12, roughness = 0.36) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness });

  const paint = material(opts.color ?? 0x69b93e);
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
    const o = mesh(p, new THREE.SphereGeometry(1, 20, 12), m, x, y, z);
    o.scale.set(a, b, c);
    return o;
  }

  function strut(p, m, a, b, r1, r2) {
    const d = b.clone().sub(a);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const g = new THREE.CylinderGeometry(r2, r1, d.length(), 10);
    const o = mesh(p, g, m, mid.x, mid.y, mid.z);
    o.quaternion.setFromUnitVectors(new V(0, 1, 0), d.normalize());
    return o;
  }

  function plate(p, m, points, y, h, bevel) {
    const shape = new THREE.Shape(
      points.map(([x, z]) => new THREE.Vector2(x, -z))
    );
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: h,
      bevelEnabled: bevel > 0,
      bevelSize: bevel,
      bevelThickness: bevel,
      bevelSegments: 2
    });
    g.rotateX(-PI / 2);
    return mesh(p, g, m, 0, y, 0);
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
    ], 0.06, 0.012, 0);
  }

  // Three distinct leg stations on either side.
  const stations = [
    { id: "F", hx: 0.134, hz: 0.105, kx: 0.291, kz: 0.207,
      fx: 0.244, fz: 0.307, ky: 0.343 },
    { id: "M", hx: 0.163, hz: 0, kx: 0.358, kz: 0,
      fx: 0.403, fz: 0, ky: 0.309 },
    { id: "R", hx: 0.134, hz: -0.105, kx: 0.291, kz: -0.207,
      fx: 0.244, fz: -0.307, ky: 0.343 }
  ];

  for (const s of [-1, 1]) {
    const side = s > 0 ? "L" : "R";

    for (const t of stations) {
      const hip = new V(s * t.hx, 0.322, t.hz);
      const knee = new V(s * t.kx, t.ky, t.kz).sub(hip);
      const foot = new V(s * t.fx, 0.103, t.fz).sub(hip);

      const leg = joint(root, "leg_" + side + t.id,
        hip.x, hip.y, hip.z);

      strut(leg, paint, new V(), knee, 0.049, 0.038);

      oval(leg, trim, knee.x, knee.y, knee.z,
        0.051, 0.051, 0.051);

      strut(leg, steel, knee, foot, 0.028, 0.036);

      const boot = oval(leg, paint, foot.x, foot.y, foot.z,
        0.06, 0.043, 0.068);
      boot.rotation.y = Math.atan2(s * t.fx, t.fz);

      oval(leg, rubber, foot.x, foot.y - 0.029, foot.z,
        0.051, 0.014, 0.054);
    }
  }

  // A bright armored carapace with an exposed waist gasket.
  oval(root, rubber, 0, 0.324, -0.012, 0.215, 0.104, 0.231);

  const shell = [
    [0, 0.235],
    [0.183, 0.157],
    [0.218, -0.099],
    [0, -0.265],
    [-0.218, -0.099],
    [-0.183, 0.157]
  ];

  plate(root, paint, shell, 0.348, 0.083, 0.023);

  oval(root, paint, 0, 0.434, -0.041, 0.198, 0.103, 0.207);

  // The three ivory spots make a forward-pointing formation.
  for (const [x, z] of [[0, 0.055], [-0.086, -0.103], [0.086, -0.103]]) {
    oval(root, trim, x, 0.524, z, 0.033, 0.012, 0.033);
  }

  const head = joint(root, "head", 0, 0.447, 0.168);

  oval(head, paint, 0, 0.036, 0, 0.144, 0.114, 0.121);
  oval(head, glass, 0, 0.027, 0.082, 0.13, 0.065, 0.059);

  for (const s of [-1, 1]) {
    oval(head, light, s * 0.057, 0.032, 0.135,
      0.03, 0.033, 0.015);

    const antenna = joint(head, s > 0 ? "antenna_L" : "antenna_R",
      s * 0.067, 0.109, -0.019);

    const tip = new V(s * 0.081, 0.122, -0.059);

    strut(antenna, steel, new V(), tip, 0.012, 0.009);
    oval(antenna, trim, tip.x, tip.y, tip.z, 0.029, 0.029, 0.029);
  }

  return root;
}
