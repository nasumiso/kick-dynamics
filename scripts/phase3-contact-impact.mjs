// Phase 3 の先行調査（docs/research/phase3-contact-feasibility.md）の表を再現する。依存なし：node scripts/phase3-contact-impact.mjs
// 足の移動座標系。足は +z に等速で進み、球はワールドで静止して開始する。
const radius = 0.11;
const stiffness = 1e6;
const ballMass = 0.43;
const footSpeed = 8;
const halfWidth = 0.17;
const curvedRadius = 0.12;

function surface(divisions, curvature) {
  const points = [];
  const step = 2 * halfWidth / divisions;
  for (let i = 0; i < divisions; i++) {
    const x = -halfWidth + (i + 0.5) * step;
    for (let j = 0; j < divisions; j++) {
      const y = -halfWidth + (j + 0.5) * step;
      const z = -curvature * (x * x + y * y) / 2;
      points.push([x, y, z, step ** 2 * Math.hypot(1, curvature * x, curvature * y)]);
    }
  }
  return points;
}

function load(points, [x, y, z]) {
  let fx = 0, fy = 0, fz = 0, energy = 0;
  for (const [px, py, pz, area] of points) {
    const dx = x - px, dy = y - py, dz = z - pz;
    const squared = dx * dx + dy * dy + dz * dz;
    if (squared >= radius ** 2) continue;
    const distance = Math.sqrt(squared);
    const overlap = radius - distance;
    const scale = stiffness * area * overlap / distance;
    fx += scale * dx;
    fy += scale * dy;
    fz += scale * dz;
    energy += stiffness * area * overlap ** 2 / 2;
  }
  return { force: [fx, fy, fz], energy };
}

function add(state, slope, step) {
  return state.map((value, i) => value + step * slope[i]);
}

function impact(points, offset, dt) {
  let state = [offset, 0, radius + 0.002, 0, 0, -footSpeed];
  let touched = false;
  const initialEnergy = ballMass * footSpeed ** 2 / 2;
  let maxEnergyError = 0;
  const slope = (s, force = load(points, s).force) => [
    ...s.slice(3), ...force.map(value => value / ballMass),
  ];
  for (let step = 0; step * dt <= 0.1; step++) {
    const contact = load(points, state);
    const [vx, vy, vz] = state.slice(3);
    const energy = ballMass * (vx * vx + vy * vy + vz * vz) / 2 + contact.energy;
    maxEnergyError = Math.max(maxEnergyError, Math.abs(energy - initialEnergy) / initialEnergy);
    if (contact.energy > 0) touched = true;
    if (touched && contact.energy === 0 && vz > 0) {
      const worldVz = vz + footSpeed;
      return {
        impulse: ballMass * vx,
        vx, vz: worldVz,
        angle: Math.atan2(vx, worldVz) * 180 / Math.PI,
        maxEnergyError,
      };
    }
    const a = slope(state, contact.force);
    const b = slope(add(state, a, dt / 2));
    const c = slope(add(state, b, dt / 2));
    const d = slope(add(state, c, dt));
    state = state.map((value, i) => value + dt * (a[i] + 2 * b[i] + 2 * c[i] + d[i]) / 6);
  }
  throw new Error('計算時間内に接触が終了しませんでした');
}

function print(shape, points, offset, divisions, dt) {
  const result = impact(points, offset, dt);
  const values = [result.impulse, result.vx, result.vz, result.angle, result.maxEnergyError];
  console.log(shape, offset * 1000, divisions, dt, ...values.map(value => value.toExponential(6)));
}

console.log('shape offset[mm] N dt[s] Jx[N·s] vx[m/s] vz[m/s] angle[deg] max-relative-energy-error');
for (const [shape, curvature] of [['flat', 0], ['curved', 1 / curvedRadius]]) {
  for (const divisions of [48, 96, 192]) {
    const points = surface(divisions, curvature);
    if (divisions === 192) {
      for (const offset of [-0.04, -0.02, 0, 0.02, 0.04]) {
        print(shape, points, offset, divisions, 1e-4);
      }
      for (const dt of [2e-4, 5e-5]) print(shape, points, 0.04, divisions, dt);
    } else {
      print(shape, points, 0.04, divisions, 1e-4);
    }
  }
}
