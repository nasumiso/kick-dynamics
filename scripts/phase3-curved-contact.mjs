// Phase 3 の先行調査（docs/research/phase3-contact-feasibility.md）の表を再現する。依存なし：node scripts/phase3-curved-contact.mjs
// 独立した静的ベンチマーク。仮想の形状・係数を SI で指定する。
const radius = 0.11;
const stiffness = 1e6;
const halfWidth = 0.09;
const curvatureRadius = 0.12;
const center = [0.025, -0.014, 0.092];
const zero = [0, 0, 0];

function cross([x, y, z], [a, b, c]) {
  return [y * c - z * b, z * a - x * c, x * b - y * a];
}

function rotate(point, axis, angle) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const tangent = cross(axis, point);
  return point.map((value, i) => axis[i] ? value : cos * value + sin * tangent[i]);
}

function integrate(divisions, ballCenter, axis = zero, angle = 0) {
  const step = 2 * halfWidth / divisions;
  const force = [...zero];
  const footTorque = [...zero];
  const ballTorque = [...zero];
  let energy = 0;
  for (let i = 0; i < divisions; i++) {
    const u = -halfWidth + (i + 0.5) * step;
    for (let j = 0; j < divisions; j++) {
      const v = -halfWidth + (j + 0.5) * step;
      const point = rotate([u, v, -(u * u + v * v) / (2 * curvatureRadius)], axis, angle);
      const arm = point.map((value, k) => value - ballCenter[k]);
      const distance = Math.hypot(...arm);
      const overlap = radius - distance;
      if (overlap <= 0) continue;

      const area = step * step * Math.hypot(1, u / curvatureRadius, v / curvatureRadius);
      energy += stiffness * area * overlap ** 2 / 2;
      const ballForce = arm.map(value => -stiffness * area * overlap * value / distance);
      const onFoot = cross(point, ballForce);
      const onBall = cross(arm, ballForce);
      for (let k = 0; k < 3; k++) {
        force[k] += ballForce[k];
        footTorque[k] -= onFoot[k];
        ballTorque[k] += onBall[k];
      }
    }
  }
  return { energy, force, footTorque, ballTorque };
}

function finiteDifference(divisions, step) {
  const force = [];
  const footTorque = [];
  for (let axis = 0; axis < 3; axis++) {
    const direction = zero.map((_, i) => Number(i === axis));
    const positive = center.map((value, i) => value + step * direction[i]);
    const negative = center.map((value, i) => value - step * direction[i]);
    force.push((integrate(divisions, negative).energy - integrate(divisions, positive).energy) / (2 * step));
    const before = integrate(divisions, center, direction, -step).energy;
    const after = integrate(divisions, center, direction, step).energy;
    footTorque.push((before - after) / (2 * step));
  }
  return { force, footTorque };
}

const norm = vector => Math.hypot(...vector);
const difference = (a, b) => norm(a.map((value, i) => value - b[i]));
const format = value => value.toExponential(4);
let previous;
console.log('N  |F| [N]  |M_foot| [N m]  |M_ball| [N m]  balance [N m]  delta F [N]  delta M [N m]');
for (const divisions of [32, 64, 128, 256]) {
  const result = integrate(divisions, center);
  const momentFromForce = cross(center, result.force);
  const balance = norm(momentFromForce.map((value, i) => value + result.footTorque[i] + result.ballTorque[i]));
  console.log(divisions, ...[
    norm(result.force), norm(result.footTorque), norm(result.ballTorque), balance,
    previous ? difference(result.force, previous.force) : NaN,
    previous ? difference(result.footTorque, previous.footTorque) : NaN,
  ].map(format));
  previous = result;
}

console.log('h [m] and [rad]  |F - F_energy| [N]  |M_foot - M_energy| [N m]');
for (const step of [1e-3, 1e-4, 1e-5, 1e-6, 1e-7]) {
  const fromEnergy = finiteDifference(256, step);
  console.log(...[
    step, difference(previous.force, fromEnergy.force),
    difference(previous.footTorque, fromEnergy.footTorque),
  ].map(format));
}
console.log('F [N]:', previous.force);
console.log('M_foot [N m]:', previous.footTorque);
