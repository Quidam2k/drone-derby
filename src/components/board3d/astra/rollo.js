export const meta = {
  id: "rollo",
  name: "Rollo",
  tagline: "Brakes are a state of mind.",
  silhouette: "A single enormous tire wears a curved racing fender, twin side pods and a little pilot helmet.",
  parts: ["wheel", "head"]
};

export function build(THREE, opts = {}) {
  const root = new THREE.Group();
  root.name = meta.id;

  const PI = Math.PI;
  const V = THREE.Vector3;
  const material = (color, metalness = 0.12, roughness = 0.36) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness });

  const paint = material(opts.color ?? 0xe74736);
  const trim = material(opts.accent ?? 0xffedc4);
  const rubber = material(0x222735, 0.04, 0.76);
  const tread = material(0x343b49, 0.06, 0.62);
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

  function axle(p, m, x, y, z, r, length) {
    const g = new THREE.CylinderGeometry(r, r, length, 24);
    return mesh(p, g.rotateZ(PI / 2), m, x, y, z);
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

  // A broad, rounded tire revolving around the local X axis.
  const wheel = joint(root, "wheel", 0, 0.4, 0);

  const profile = [
    [0, -0.115],
    [0.247, -0.115],
    [0.298, -0.106],
    [0.325, -0.08],
    [0.329, -0.052],
    [0.329, 0.052],
    [0.325, 0.08],
    [0.298, 0.106],
    [0.247, 0.115],
    [0, 0.115]
  ].map(([r, y]) => new THREE.Vector2(r, y));

  const tire = new THREE.LatheGeometry(profile, 48);
  mesh(wheel, tire.rotateZ(-PI / 2), rubber, 0, 0, 0);

  const lug = new THREE.BoxGeometry(0.169, 0.018, 0.052);
  for (let i = 0; i < 16; i++) {
    const a = i * PI / 8;
    const o = mesh(wheel, lug, tread,
      0, 0.33 * Math.cos(a), 0.33 * Math.sin(a));
    o.rotation.x = a;
  }

  for (const s of [-1, 1]) {
    axle(wheel, steel, s * 0.119, 0, 0, 0.205, 0.014);
    axle(wheel, paint, s * 0.129, 0, 0, 0.17, 0.014);
  }

  // Extruded annular sectors wrap over the moving tire.
  function arch(m, inner, outer, start, end, width) {
    const shape = new THREE.Shape();
    shape.moveTo(outer * Math.cos(start), outer * Math.sin(start));
    shape.absarc(0, 0, outer, start, end, false);
    shape.lineTo(inner * Math.cos(end), inner * Math.sin(end));
    shape.absarc(0, 0, inner, end, start, true);
    shape.closePath();

    const g = new THREE.ExtrudeGeometry(shape, {
      depth: width,
      curveSegments: 24,
      bevelEnabled: false
    });

    g.translate(0, 0, -width / 2).rotateY(-PI / 2);
    return mesh(root, g, m, 0, 0.4, 0);
  }

  arch(paint, 0.35, 0.385, 0.33, PI - 0.24, 0.305);
  arch(trim, 0.385, 0.391, 0.38, 0.48, 0.287);
  arch(trim, 0.385, 0.391, PI - 0.55, PI - 0.45, 0.287);

  // Fixed forks protect the wheel bearings.
  for (const s of [-1, 1]) {
    oval(root, paint, s * 0.155, 0.554, -0.015,
      0.049, 0.209, 0.128);

    oval(root, paint, s * 0.207, 0.529, -0.054,
      0.093, 0.119, 0.244);

    axle(root, rubber, s * 0.188, 0.4, 0, 0.113, 0.056);
    axle(root, trim, s * 0.221, 0.4, 0, 0.087, 0.018);
    axle(root, steel, s * 0.235, 0.4, 0, 0.048, 0.018);

    const pipe = new THREE.CylinderGeometry(0.046, 0.055, 0.074, 16);
    mesh(root, pipe.rotateX(PI / 2), steel,
      s * 0.205, 0.532, -0.279);

    const outlet = new THREE.CylinderGeometry(0.033, 0.033, 0.008, 16);
    mesh(root, outlet.rotateX(PI / 2), rubber,
      s * 0.205, 0.532, -0.318);
  }

  // The helmet swivels independently of the wheel.
  const head = joint(root, "head", 0, 0.75, 0.073);

  oval(head, paint, 0, 0.032, 0, 0.175, 0.138, 0.166);
  oval(head, glass, 0, 0.022, 0.116, 0.151, 0.071, 0.066);

  for (const s of [-1, 1]) {
    oval(head, light, s * 0.058, 0.03, 0.176,
      0.024, 0.035, 0.013);
    axle(head, trim, s * 0.167, 0.022, 0, 0.046, 0.019);
  }

  oval(head, trim, 0, 0.151, -0.022, 0.028, 0.022, 0.103);

  return root;
}
