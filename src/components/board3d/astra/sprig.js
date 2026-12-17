export const meta = {
  id: "sprig",
  name: "Sprig",
  tagline: "Every landing is a launch.",
  silhouette: "A five-petaled mechanical flower balances above a single spring-loaded jumping foot.",
  parts: ["foot", "spring", "crown", "head"]
};

export function build(THREE, opts = {}) {
  const root = new THREE.Group();
  root.name = meta.id;

  const PI = Math.PI;
  const V = THREE.Vector3;
  const material = (color, metalness = 0.12, roughness = 0.36) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness });

  const paint = material(opts.color ?? 0xe35ca3);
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

  function drum(p, m, y, top, bottom, h) {
    return mesh(p, new THREE.CylinderGeometry(top, bottom, h, 32),
      m, 0, y, 0);
  }

  function tube(p, m, points, radius, segments = 24) {
    const curve = new THREE.CatmullRomCurve3(points);
    const g = new THREE.TubeGeometry(curve, segments, radius, 8, false);
    return mesh(p, g, m, 0, 0, 0);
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

  // A flared suction boot with a compliant rubber sole.
  const foot = joint(root, "foot", 0, 0.06, 0);

  drum(foot, rubber, 0.019, 0.192, 0.201, 0.038);
  drum(foot, paint, 0.064, 0.124, 0.187, 0.065);
  drum(foot, trim, 0.103, 0.129, 0.129, 0.018);
  drum(foot, rubber, 0.127, 0.112, 0.118, 0.034);

  // Scale this group along Y to compress the coil from its seat.
  const spring = joint(root, "spring", 0, 0.195, 0);

  drum(spring, rubber, 0.172, 0.049, 0.049, 0.344);

  const coil = [];
  for (let i = 0; i <= 96; i++) {
    const t = i / 96;
    const a = t * PI * 5.5;
    coil.push(new V(
      0.087 * Math.cos(a),
      0.341 * t,
      0.087 * Math.sin(a)
    ));
  }

  tube(spring, steel, coil, 0.027, 128);

  // The crown travels vertically with the upper spring seat.
  const crown = joint(root, "crown", 0, 0.536, 0);

  drum(crown, rubber, 0.007, 0.132, 0.111, 0.045);
  drum(crown, trim, 0.035, 0.148, 0.142, 0.022);
  drum(crown, paint, 0.066, 0.173, 0.153, 0.051);

  // Five radial paddles leave a clear gap ahead of the face.
  const petalShape = new THREE.Shape();
  petalShape.moveTo(-0.05, -0.086);
  petalShape.bezierCurveTo(
    -0.108, -0.153, -0.132, -0.27, -0.087, -0.348
  );
  petalShape.bezierCurveTo(
    -0.052, -0.411, 0.052, -0.411, 0.087, -0.348
  );
  petalShape.bezierCurveTo(
    0.132, -0.27, 0.108, -0.153, 0.05, -0.086
  );
  petalShape.closePath();

  const petal = new THREE.ExtrudeGeometry(petalShape, {
    depth: 0.051,
    bevelEnabled: true,
    bevelSize: 0.014,
    bevelThickness: 0.014,
    bevelSegments: 3,
    curveSegments: 12
  });
  petal.rotateX(-PI / 2);

  for (let i = 0; i < 5; i++) {
    const a = PI + i * 2 * PI / 5;
    const paddle = mesh(crown, petal, paint, 0, 0.058, 0);

    paddle.rotation.order = "YXZ";
    paddle.rotation.y = a;
    paddle.rotation.x = -0.13;

    const x = Math.sin(a);
    const z = Math.cos(a);

    // Rounded ridges catch the light along each petal.
    const ridge = oval(crown, paint,
      x * 0.248, 0.136, z * 0.248,
      0.071, 0.032, 0.131);

    ridge.rotation.order = "YXZ";
    ridge.rotation.y = a;
    ridge.rotation.x = -0.13;

    oval(crown, trim, x * 0.339, 0.167, z * 0.339,
      0.026, 0.012, 0.026);
  }

  // A round, cheerful face rises above the petal plane.
  const head = joint(crown, "head", 0, 0.112, 0.021);

  oval(head, paint, 0, 0.074, 0, 0.171, 0.157, 0.163);
  oval(head, glass, 0, 0.066, 0.119, 0.147, 0.077, 0.063);

  for (const s of [-1, 1]) {
    const cx = s * 0.058;

    tube(head, light, [
      new V(cx - 0.022, 0.062, 0.174),
      new V(cx, 0.085, 0.181),
      new V(cx + 0.022, 0.062, 0.174)
    ], 0.009, 12);

    oval(head, trim, s * 0.153, 0.063, 0.019,
      0.027, 0.042, 0.042);
  }

  // The two-leaf sprout leans toward the rear.
  tube(head, steel, [
    new V(0, 0.209, 0),
    new V(0, 0.267, -0.01),
    new V(0.012, 0.299, -0.034)
  ], 0.013, 12);

  const leafA = oval(head, paint, 0.051, 0.305, -0.042,
    0.065, 0.021, 0.033);
  leafA.rotation.z = 0.33;

  const leafB = oval(head, paint, -0.037, 0.293, -0.029,
    0.055, 0.019, 0.031);
  leafB.rotation.z = -0.28;

  oval(head, trim, 0.009, 0.3, -0.034, 0.022, 0.022, 0.022);

  return root;
}
