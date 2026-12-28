// キック種別ごとの回転・球速を L-19（Kimachi ら 2022）の種別平均と比べる（VAL-02・VAL-09 の探索的な比較、spec 007 §6.3）。
//
// 使い方：node scripts/kick-type-validation.mjs [節の番号 ...]（省略時はすべて）
// - 依存を追加しないため、scripts/phase3-validation.mjs と同じ方法（Node の型の除去と registerHooks）で Lab と Core の .ts を読み込む。
// - パラメータは Lab の既定（05 §10.2 の写し）のまま変えない。接触のモデルは Lab の既定に頼らず、3 つを明示して計算する。
// - 文献の値は原典の Table 1 の種別平均（2026-12-28 に照合）。平均値だけなので、合否は付けない（TOL-D は未決定、06 §3）。
// - 座標：原典の X（右）・Y（前）・Z（上）は、本モデルの +z・+x・+y。回転は AVA（鉛直軸、反時計回りが正）が +y、
//   ALA（左右軸、バックスピンが正）が +z。足の速度の方位角 ψ は右向きが正、仰角 θ は上向きが正。
// - スイング角の矢状成分 α は矢状面（前後・上下の面）への投影角で、仰角 θ（水平面からの角度）とは違う。tan α = tan θ / cos ψ で換算する。
// - 打点は原典の初接触の値を入れる。スイング角は衝突中の平均で、衝突直前の速度の向きではない（節 3 では比べる相手、
//   節 4 では仮の入力としてだけ使う）。
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const coreEntry = new URL('packages/physics-core/src/index.ts', root).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@kick-dynamics/physics-core') return nextResolve(coreEntry, context);
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && !/\.[cm]?[jt]s$/.test(specifier) && context.parentURL) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});

const { DEFAULT_PARAMETER_SET: LAB_DEFAULTS } = await import(new URL('apps/web/src/params/default-parameter-set.ts', root).href);
// 記録したレポートの値を再現するため、当時の既定の底屈の角度 60° を使う（P-39 は spec 009 で 42° に変えた）。足首の止まり（ankleStop）も入れない。
const P = { ...LAB_DEFAULTS, anklePlantarflexion: { ...LAB_DEFAULTS.anklePlantarflexion, value: Math.PI / 3, source: '記録した時点の仮置き（spec 009 の前）' } };
const { IMPULSE_SIMULATION_SETTINGS } = await import(new URL('apps/web/src/simulation/run-kick.ts', root).href);
const { INITIAL_KICK_STATE: K0, toKickInput } = await import(new URL('apps/web/src/kick/kick-state.ts', root).href);
const { simulateKick, MODEL_VERSION } = await import(coreEntry);

const R = P.ballRadius.value;
const rad = (x) => (x * Math.PI) / 180;
const toDeg = (x) => (x * 180) / Math.PI;
const rps = (w) => w / (2 * Math.PI);
const f = (x, n = 2) => (Number.isFinite(x) ? (Math.abs(x) < 0.5 * 10 ** -n ? 0 : x).toFixed(n) : '—');
const signed = (x, n = 2) => (x > 0 && f(x, n) !== f(0, n) ? `+${f(x, n)}` : f(x, n));
const norm = (v) => Math.hypot(v[0], v[1], v[2]);

/** L-19 の Table 1 の種別平均。spinY：AVA、spinZ：ALA（rps）。pob：ボール側の打点 [左右, 前後, 上下]（mm）。swing：スイング角 [水平, 矢状]（°）。 */
const KICKS = [
  { name: 'ストレート', footSpeed: 19.6, ballSpeed: 25.8, ratio: 1.32, spinY: -0.3, spinZ: 2.1, pob: [1.5, -107.7, -20.0], swing: [-0.3, 0.0] },
  { name: 'カーブ', footSpeed: 19.1, ballSpeed: 24.9, ratio: 1.31, spinY: 5.2, spinZ: -1.8, pob: [-3.8, -105.3, -29.4], swing: [21.3, 16.0] },
  { name: '無回転', footSpeed: 18.2, ballSpeed: 24.8, ratio: 1.38, spinY: -0.04, spinZ: 0.7, pob: [5.9, -105.1, -28.9], swing: [2.0, 5.5] },
];
/** 原典の打点から接触方向 d（ボール中心 → 接触点）。平均の成分から作るので、長さは Core で 1 に正規化される。 */
const directionOf = ({ pob: [x, y, z] }) => [y, z, x];
/** 矢状面への投影角 α と仰角 θ の換算（°）。ψ は水平の角度。 */
const elevationOf = (psi, alpha) => toDeg(Math.atan(Math.cos(rad(psi)) * Math.tan(rad(alpha))));
const sagittalOf = (psi, theta) => toDeg(Math.atan(Math.tan(rad(theta)) / Math.cos(rad(psi))));
const BEHIND = [-1, 0, 0];

const CONTACT = { ...IMPULSE_SIMULATION_SETTINGS, contactMaxTime: 0.05, legModel: 'free-knee' };
const MODELS = [
  ['点接触', { ...CONTACT, contactModel: 'compliant' }],
  ['面・平ら', { ...CONTACT, contactModel: 'area', footSurface: 'flat' }],
  ['面・球面', { ...CONTACT, contactModel: 'area', footSurface: 'sphere' }],
];

/** d：接触方向。psi・theta：足の速度の方位角（右が正）・仰角、phi：足の回転角（°）。 */
function kick(settings, { footSpeed, direction, psi, theta, phi = -90 }) {
  const state = {
    ...K0, footSpeed, contactDirection: direction,
    footAzimuth: rad(psi), footElevation: rad(theta), footRoll: rad(phi),
  };
  const r = simulateKick(toKickInput(state), P, settings);
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  const c = r.value.contact;
  const v = c.ballAfter.linearVelocity;
  const w = c.ballAfter.angularVelocity;
  // 法線力はボールの中心を通るので、回転は摩擦だけから生じる：正味の摩擦の力積の大きさ = κ m_B R |ω|。
  // 全体の力積に対する比が μ（P-08）より十分小さければ、滑りは接触の途中で止まっている。
  const frictionImpulse = P.ballInertiaCoefficient.value * P.ballMass.value * R * norm(w);
  return {
    speed: norm(v), ratio: norm(v) / footSpeed, spinX: rps(w[0]), spinY: rps(w[1]), spinZ: rps(w[2]),
    azimuth: toDeg(Math.atan2(v[2], v[0])), elevation: toDeg(Math.asin(v[1] / norm(v))),
    frictionRatio: frictionImpulse / norm(c.impulse), duration: c.duration * 1e3, warnings: r.value.warnings.map((x) => x.code),
  };
}

/** 回転の 2 成分が文献の平均になる足の速度の向き (ψ, θ) を、差分のヤコビ行列を使うニュートン法で求める。 */
function matchSpin(settings, target, phi) {
  let psi = 0;
  let theta = 10;
  const at = (p, t) => kick(settings, { footSpeed: target.footSpeed, direction: directionOf(target), psi: p, theta: t, phi });
  const clamp = (x) => Math.max(-10, Math.min(10, x));
  for (let i = 0; i < 20; i++) {
    const o = at(psi, theta);
    const ey = o.spinY - target.spinY;
    const ez = o.spinZ - target.spinZ;
    if (Math.hypot(ey, ez) < 1e-3) return { ...o, psi, theta };
    const h = 0.1;
    const a = at(psi + h, theta);
    const b = at(psi, theta + h);
    const m = [(a.spinY - o.spinY) / h, (b.spinY - o.spinY) / h, (a.spinZ - o.spinZ) / h, (b.spinZ - o.spinZ) / h];
    const det = m[0] * m[3] - m[1] * m[2];
    psi -= clamp((m[3] * ey - m[1] * ez) / det);
    theta -= clamp((m[0] * ez - m[2] * ey) / det);
    if (!(Math.abs(psi) < 60 && Math.abs(theta) < 60)) return null;
  }
  return null;
}

const allWarnings = new Set();
const note = (o) => { for (const w of o.warnings) allWarnings.add(w); return o; };
const MATCHED = '必要な ψ °（スイング角・水平） | 必要な α °（スイング角・矢状） | 球速 m/s（差） | 球速 / 足速（比の差 %） | 打ち出しの仰角 ° | 摩擦の力積 / 全力積 | 接触時間 ms |';
const MATCHED_RULE = '---|---|---|---|---|---|---|';
function matchedRow(label, settings, k, phi) {
  const o = matchSpin(settings, k, phi);
  if (o === null) { console.log(`| ${label} | 解なし（探索範囲の外） |||||||`); return; }
  note(o);
  console.log(`| ${label} | ${signed(o.psi, 1)}（${signed(k.swing[0], 1)}） | ${signed(sagittalOf(o.psi, o.theta), 1)}（${signed(k.swing[1], 1)}） | ${f(o.speed, 1)}（${signed(o.speed - k.ballSpeed, 1)}） | ${f(o.ratio)}（${signed(100 * (o.ratio / k.ratio - 1), 0)}） | ${f(o.elevation, 1)} | ${f(o.frictionRatio)} | ${f(o.duration)} |`);
}
const COMPARED = '球速 m/s（文献、差） | 球速 / 足速（文献、差） | 鉛直軸 rps（文献、差） | 左右軸 rps（文献、差） |';
function comparedRow(label, o, k) {
  note(o);
  const cell = (x, ref, n) => `${f(x, n)}（${ref}、${signed(x - ref, n)}）`;
  console.log(`| ${label} | ${cell(o.speed, k.ballSpeed, 1)} | ${cell(o.ratio, k.ratio, 2)} | ${cell(o.spinY, k.spinY, 2)} | ${cell(o.spinZ, k.spinZ, 2)} |`);
}

const sections = {
  1: () => {
    console.log('\n### 1. 足の速さだけを種別の平均に合わせた計算（姿勢・打点は Lab の初期状態、θ = 10°）\n');
    console.log(`| 種別・モデル | ${COMPARED}\n|---|---|---|---|---|`);
    for (const k of KICKS) for (const [model, settings] of MODELS) {
      comparedRow(`${k.name}・${model}`, kick(settings, { footSpeed: k.footSpeed, direction: BEHIND, psi: 0, theta: 10 }), k);
    }
  },
  2: () => {
    console.log('\n### 2. 感度：足の速度の方位角 ψ と仰角 θ（足速 19.1 m/s、打点はボールの真後ろ）\n');
    console.log('| ψ ° | θ ° | モデル | 鉛直軸 rps | 左右軸 rps | 球速 / 足速 |\n|---|---|---|---|---|---|');
    for (const [psi, theta] of [[0, 0], [10, 0], [20, 0], [30, 0], [0, 10], [0, 20]]) for (const [model, settings] of MODELS) {
      const o = kick(settings, { footSpeed: 19.1, direction: BEHIND, psi, theta });
      console.log(`| ${psi} | ${theta} | ${model} | ${signed(o.spinY)} | ${signed(o.spinZ)} | ${f(o.ratio)} |`);
    }
  },
  3: () => {
    console.log('\n### 3. 原典の打点で、回転の 2 成分を文献の平均に合わせたときの足の速度の向きと球速（φ = −90°）\n');
    console.log(`| 種別・モデル | ${MATCHED}\n|---|${MATCHED_RULE}`);
    for (const k of KICKS) for (const [model, settings] of MODELS) matchedRow(`${k.name}・${model}`, settings, k, -90);
  },
  4: () => {
    console.log('\n### 4. 参考：衝突中の平均のスイング角を、衝突直前の足の速度の向きとみなした計算（原典の打点、φ = −90°）\n');
    console.log(`| 種別・モデル | ${COMPARED}\n|---|---|---|---|---|`);
    for (const k of KICKS) for (const [model, settings] of MODELS) {
      comparedRow(`${k.name}・${model}`, kick(settings, { footSpeed: k.footSpeed, direction: directionOf(k), psi: k.swing[0], theta: elevationOf(...k.swing) }), k);
    }
  },
  5: () => {
    console.log('\n### 5. 不明な姿勢の影響：φ を変えて 3 をやり直す（面・平ら）\n');
    console.log(`| 種別・φ | ${MATCHED}\n|---|${MATCHED_RULE}`);
    for (const k of KICKS) for (const phi of [-60, -90, -130, -175]) matchedRow(`${k.name}・${phi}°`, MODELS[1][1], k, phi);
  },
};

const requested = process.argv.slice(2);
console.log(`MODEL_VERSION ${MODEL_VERSION}、μ ${P.friction.value}、ΔP ${P.ballGaugePressure.value} Pa、R_f ${P.footSurfaceRadius.value} m、脚 free-knee、T_c ${CONTACT.contactMaxTime} s`);
for (const key of requested.length > 0 ? requested : Object.keys(sections)) {
  if (!sections[key]) throw new Error(`unknown section ${key}`);
  sections[key]();
}
console.log(`\n警告（2 を除く）：${allWarnings.size > 0 ? [...allWarnings].join('、') : 'なし'}`);
