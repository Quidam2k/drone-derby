export const meta = {
  id: "zephyr",
  name: "Zephyr",
  tagline: "Why take the corners?",
  silhouette: "A low racing dart with four exposed slicks, a luminous nose, a tiny pilot helmet and a swept shark fin.",
  parts: ["wheel_FL", "wheel_FR", "wheel_RL", "wheel_RR", "head"]
};

export function build(THREE, opts = {}) {
  const root = new THREE.Group();
  root.name = meta.id;

  const PI = Math.PI;
  const V = THREE.Vector3;
  const material = (color, metalness = 0.12, roughness = 0.36) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness });

  const paint = material(opts.color ?? 0x00b8c8, 0.28, 0.26);
  const trim = material(opts.accent ?? 0xeaff54, 0.16, 0.28);
  const rubber = material(0x191f2b, 0.04, 0.78);
  const carbon = material(0x303a49, 0.22, 0.48);
  const steel = material(0xa3b6c5, 0.72, 0.25);
  const glass = material(0x0b2036, 0.38, 0.14);
  const light = material(0xd4ffff, 0.08, 0.18);
  light.emissive.setHex(0x80faff);
  light.emissiveIntensity = 1.65;
  light.name = "eye"; // blinks and powers down with the game rig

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

  function axle(p, m, x, y, z, r, length) {
    const g = new THREE.CylinderGeometry(r, r, length, 32);
    return mesh(p, g.rotateZ(PI / 2), m, x, y, z);
  }

  function plate(points, depth, bevel = 0) {
    const shape = new THREE.Shape();
    points.forEach(([x, y], i) => {
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    });
    shape.closePath();

    const g = new THREE.ExtrudeGeometry(shape, {
      depth, bevelEnabled: bevel > 0,
      bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3
    });
    return g.translate(0, 0, -depth / 2);
  }

  function deck(m, points, y, depth, bevel, rake = 0) {
    const g = plate(points, depth, bevel);
    return mesh(root, g.rotateX(PI / 2 - rake), m, 0, y, 0);
  }

  function rod(m, a, b, r) {
    const start = new V(...a);
    const end = new V(...b);
    const mid = start.clone().lerp(end, 0.5);
    const g = new THREE.CylinderGeometry(r, r, start.distanceTo(end), 12);
    const o = mesh(root, g, m, mid.x, mid.y, mid.z);
    o.quaternion.setFromUnitVectors(new V(0, 1, 0), end.sub(start).normalize());
  }

  // Rounded racing slicks with recessed rims and five rotating spokes.
  function wheel(name, s, x, z, r, w) {
    const hub = joint(root, name, s * x, r, z);
    const profile = [
      [0, -1], [0.76, -1], [0.89, -0.96], [0.97, -0.81],
      [1, -0.61], [1, -0.31], [0.975, -0.27], [0.975, -0.22],
      [1, -0.18], [1, 0.18], [0.975, 0.22], [0.975, 0.27],
      [1, 0.31], [1, 0.61], [0.97, 0.81], [0.89, 0.96],
      [0.76, 1], [0, 1]
    ].map(([a, b]) => new THREE.Vector2(a * r, b * w));

    const tire = new THREE.LatheGeometry(profile, 48);
    mesh(hub, tire.rotateZ(-PI / 2), rubber, 0, 0, 0);

    axle(hub, steel, s * w, 0, 0, r * 0.68, 0.009);
    axle(hub, glass, s * (w + 0.005), 0, 0, r * 0.57, 0.006);

    const rim = new THREE.TorusGeometry(r * 0.73, 0.004, 8, 40);
    mesh(hub, rim.rotateY(PI / 2), trim, s * w, 0, 0);

    const spoke = new THREE.BoxGeometry(0.008, r * 0.49, r * 0.115);
    for (let i = 0; i < 5; i++) {
      const a = i * 2 * PI / 5;
      const o = mesh(hub, spoke, paint, s * (w + 0.009),
        r * 0.34 * Math.cos(a), r * 0.34 * Math.sin(a));
      o.rotation.x = a + s * 0.23;
    }

    axle(hub, trim, s * (w + 0.012), 0, 0, r * 0.19, 0.009);
    axle(hub, steel, s * (w + 0.017), 0, 0, r * 0.095, 0.005);
  }

  for (const s of [-1, 1]) {
    const side = s < 0 ? "L" : "R";
    wheel("wheel_F" + side, s, 0.307, -0.285, 0.118, 0.054);
    wheel("wheel_R" + side, s, 0.317, 0.287, 0.146, 0.064);

    // Exposed triangular suspension arms.
    for (const z of [-0.365, -0.155]) {
      rod(steel, [s * 0.095, 0.121, z], [s * 0.277, 0.118, -0.285], 0.012);
    }
    for (const z of [0.145, 0.365]) {
      rod(carbon, [s * 0.135, 0.142, z], [s * 0.278, 0.146, 0.287], 0.018);
    }
  }

  // A narrow, forward-raked monocoque over a dark undertray.
  const hull = [
    [-0.067, -0.444], [0.067, -0.444], [0.122, -0.296],
    [0.195, -0.055], [0.199, 0.139], [0.139, 0.338],
    [0.062, 0.421], [-0.062, 0.421], [-0.139, 0.338],
    [-0.199, 0.139], [-0.195, -0.055], [-0.122, -0.296]
  ];

  deck(carbon, hull, 0.109, 0.055, 0.009, 0.055);
  deck(paint, hull, 0.170, 0.106, 0.016, 0.105);

  // Low front splitter and swept side fairings.
  deck(carbon, [
    [-0.215, -0.386], [-0.102, -0.468], [0.102, -0.468],
    [0.215, -0.386], [0.205, -0.354], [-0.205, -0.354]
  ], 0.079, 0.018, 0.005);

  for (const s of [-1, 1]) {
    deck(trim, [
      [s * 0.091, -0.461], [s * 0.211, -0.388],
      [s * 0.205, -0.366], [s * 0.087, -0.435]
    ], 0.094, 0.008, 0.003);

    deck(paint, [
      [s * 0.136, -0.168], [s * 0.298, 0.071],
      [s * 0.282, 0.112], [s * 0.157, 0.127]
    ], 0.151, 0.071, 0.012, 0.09);

    deck(trim, [
      [s * 0.177, -0.096], [s * 0.286, 0.076],
      [s * 0.266, 0.092], [s * 0.193, 0.014]
    ], 0.202, 0.005, 0.002, 0.09);
  }

  // A bold forward-pointing chevron follows the slope of the hood.
  deck(trim, [
    [0, -0.421], [0.083, -0.214], [0.062, -0.157],
    [0, -0.294], [-0.062, -0.157], [-0.083, -0.214]
  ], 0.241, 0.005, 0.002, 0.105);

  // The headlight sits in a raised, upward-tilted nose housing.
  const lamp = joint(root, "headlight", 0, 0.153, -0.449);
  lamp.rotation.x = 0.36;
  const bezel = [
    [-0.095, 0.023], [-0.071, -0.032], [0.071, -0.032],
    [0.095, 0.023], [0.067, 0.036], [-0.067, 0.036]
  ];
  mesh(lamp, plate(bezel, 0.049, 0.009), carbon, 0, 0, 0);
  mesh(lamp, plate(bezel, 0.009, 0.003), steel, 0, 0, -0.033)
    .scale.set(0.87, 0.80, 1);
  mesh(lamp, plate(bezel, 0.008, 0.003), light, 0, 0, -0.041)
    .scale.set(0.76, 0.61, 1);

  // A swept vertical tail carries a contrasting leading edge.
  const fin = plate([
    [0.133, 0.244], [0.394, 0.458], [0.470, 0.473],
    [0.397, 0.274], [0.329, 0.239]
  ], 0.032, 0.007);
  mesh(root, fin.rotateY(-PI / 2), paint, 0, 0, 0);

  const flash = plate([
    [0.238, 0.329], [0.396, 0.461], [0.468, 0.476],
    [0.453, 0.436], [0.385, 0.426]
  ], 0.048, 0.002);
  mesh(root, flash.rotateY(-PI / 2), trim, 0, 0, 0);

  // The pilot swivels around local Y independently of the chassis.
  oval(root, carbon, 0, 0.241, 0.009, 0.153, 0.046, 0.163);
  const head = joint(root, "head", 0, 0.267, 0.003);

  oval(head, paint, 0, 0.048, 0, 0.127, 0.107, 0.121);
  oval(head, glass, 0, 0.044, -0.073, 0.119, 0.063, 0.069);
  oval(head, trim, 0, 0.147, 0.008, 0.023, 0.015, 0.071);

  for (const s of [-1, 1]) {
    oval(head, light, s * 0.047, 0.045, -0.135, 0.021, 0.027, 0.009);
    axle(head, carbon, s * 0.121, 0.044, 0.004, 0.041, 0.014);
    axle(head, trim, s * 0.131, 0.044, 0.004, 0.027, 0.009);
  }

  return root;
}
