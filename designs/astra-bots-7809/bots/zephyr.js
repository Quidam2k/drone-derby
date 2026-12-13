export const meta = {
  id: "zephyr",
  name: "Zephyr",
  tagline: "Why take the corners?",
  silhouette: "Two oversized circular lift fans flank a narrow dart-shaped fuselage with a single swept tail fin.",
  parts: ["rotor_L", "rotor_R", "head"]
};

export function build(THREE, opts = {}) {
  const root = new THREE.Group();
  root.name = meta.id;

  const PI = Math.PI;
  const material = (color, metalness = 0.12, roughness = 0.36) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness });

  const paint = material(opts.color ?? 0x238dde);
  const trim = material(opts.accent ?? 0xffedc4);
  const rubber = material(0x222735, 0.04, 0.76);
  const steel = material(0x91a5af, 0.68, 0.29);
  const glass = material(0x102536, 0.32, 0.19);
  const light = material(0x91fff0, 0.08, 0.21);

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

  function drum(p, m, x, y, z, top, bottom, h) {
    return mesh(p, new THREE.CylinderGeometry(top, bottom, h, 32),
      m, x, y, z);
  }

  function horizontal(points, h, bevel = 0) {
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

    return g.rotateX(-PI / 2);
  }

  mesh(root, new THREE.CylinderGeometry(0.5, 0.5, 0.06, 64),
    rubber, 0, 0.03, 0);

  const ring = new THREE.TorusGeometry(0.476, 0.006, 6, 64, 2 * PI - 0.4);
  ring.rotateZ(PI / 2 + 0.2).rotateX(PI / 2);
  mesh(root, ring, paint, 0, 0.06, 0);

  mesh(root, horizontal([
    [0, 0.486], [0.061, 0.410],
    [0, 0.429], [-0.061, 0.410]
  ], 0.012), trim, 0, 0.06, 0);

  // A recessed display support gives the craft a hovering stance.
  drum(root, rubber, 0, 0.088, -0.023, 0.101, 0.139, 0.056);
  drum(root, steel, 0, 0.194, -0.023, 0.054, 0.07, 0.17);
  drum(root, light, 0, 0.258, -0.023, 0.078, 0.078, 0.019);

  const wing = horizontal([
    [-0.258, 0.013], [0.258, 0.013],
    [0.258, -0.082], [-0.258, -0.082]
  ], 0.038, 0.009);

  mesh(root, wing, steel, 0, 0.273, 0);

  // A closed lathed profile gives the ducts a molded rolled lip.
  const section = [
    [0.133, -0.057],
    [0.181, -0.057],
    [0.202, -0.031],
    [0.207, 0.016],
    [0.195, 0.054],
    [0.184, 0.064],
    [0.145, 0.064],
    [0.133, 0.047],
    [0.133, -0.057]
  ].map(([r, y]) => new THREE.Vector2(r, y));

  const duct = new THREE.LatheGeometry(section, 40);
  const lip = new THREE.TorusGeometry(0.174, 0.006, 6, 40);
  lip.rotateX(PI / 2);

  for (const s of [-1, 1]) {
    const x = s * 0.235;
    const z = -0.044;

    mesh(root, duct, paint, x, 0.348, z);
    mesh(root, lip, trim, x, 0.414, z);

    drum(root, rubber, x, 0.311, z, 0.048, 0.058, 0.071);

    const rotor = joint(root, s > 0 ? "rotor_L" : "rotor_R",
      x, 0.361, z);

    // Mirrored blade sweep suggests counter-rotating fans.
    const blade = horizontal([
      [s * 0.021, -0.016],
      [s * 0.096, -0.044],
      [s * 0.123, -0.017],
      [s * 0.115, 0.011],
      [s * 0.037, 0.021]
    ], 0.014, 0.002);

    for (let i = 0; i < 6; i++) {
      const b = mesh(rotor, blade, paint, 0, 0, 0);
      b.rotation.y = i * PI / 3;
    }

    drum(rotor, steel, 0, 0.016, 0, 0.042, 0.051, 0.035);
    oval(rotor, trim, 0, 0.036, 0, 0.035, 0.021, 0.035);
  }

  const hull = [
    [0, 0.38],
    [0.088, 0.222],
    [0.115, -0.064],
    [0.059, -0.25],
    [0.047, -0.349],
    [-0.047, -0.349],
    [-0.059, -0.25],
    [-0.115, -0.064],
    [-0.088, 0.222]
  ];

  mesh(root, horizontal(hull, 0.081, 0.014),
    paint, 0, 0.314, 0);

  oval(root, paint, 0, 0.399, 0.044, 0.109, 0.069, 0.223);

  // A narrow ivory nose flashes ahead of the fan circles.
  mesh(root, horizontal([
    [0, 0.373], [0.033, 0.289], [-0.033, 0.289]
  ], 0.009, 0.002), trim, 0, 0.404, 0);

  // Build the tail fin in the ZY plane.
  const finShape = new THREE.Shape();
  finShape.moveTo(-0.115, 0);
  finShape.lineTo(-0.301, 0.172);
  finShape.lineTo(-0.365, 0.172);
  finShape.lineTo(-0.323, 0);
  finShape.closePath();

  const fin = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.027,
    bevelEnabled: true,
    bevelSize: 0.006,
    bevelThickness: 0.006,
    bevelSegments: 2
  });

  fin.translate(0, 0, -0.0135).rotateY(-PI / 2);
  mesh(root, fin, paint, 0, 0.391, 0);

  const head = joint(root, "head", 0, 0.431, 0.133);

  oval(head, paint, 0, 0.042, 0, 0.123, 0.11, 0.135);
  oval(head, glass, 0, 0.036, 0.092, 0.111, 0.055, 0.056);

  for (const s of [-1, 1]) {
    oval(head, light, s * 0.046, 0.041, 0.143,
      0.021, 0.029, 0.011);
  }

  oval(head, trim, 0, 0.139, -0.012, 0.019, 0.015, 0.076);

  return root;
}
