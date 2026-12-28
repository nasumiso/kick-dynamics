// キック種別ごとの回転・球速を L-19（Kimachi ら 2022）の種別平均と比べる（VAL-02・VAL-09 の探索的な比較、spec 007 §6.3）。
//
// 使い方：node scripts/kick-type-validation.mjs [節の番号 ...]（省略時はすべて）
// - 依存を追加しないため、scripts/phase3-validation.mjs と同じ方法（Node の型の除去と registerHooks）で Lab と Core の .ts を読み込む。
// - パラメータは Lab の既定（05 §10.2 の写し）のまま変えない。接触のモデルは Lab の既定に頼らず、3 つを明示して計算する。
// - 文献の値は research §2.6 の L-19 の記録の写し。平均値だけなので、合否は付けない（TOL-D は未決定、06 §3）。
// - L-19 の回転の符号は仮定で、鉛直軸を +y（上から見て反時計回りが正）、左右軸を +z（バックスピンが正）とみなす（原典で未確認）。
// - 打ち出しの水平の向きがほぼ +x になるように、法線は鉛直面の中（d_z = 0）に置き、足の速度の方位角 ψ を振る。
//   鉛直軸まわりの対称性から、打点の左右のずれと ψ は、差（攻撃角の水平成分）だけが独立な入力になる。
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

const { DEFAULT_PARAMETER_SET: P } = await import(new URL('apps/web/src/params/default-parameter-set.ts', root).href);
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

/** L-19 の Table 1 の種別平均（research §2.6 の写し）。spinY：鉛直軸、spinZ：左右軸（rps）。 */
const KICKS = [
  { name: 'ストレート', footSpeed: 19.6, ballSpeed: 25.8, ratio: 1.32, spinY: -0.3, spinZ: 2.1 },
  { name: 'カーブ', footSpeed: 19.1, ballSpeed: 24.9, ratio: 1.31, spinY: 5.2, spinZ: -1.8 },
  { name: '無回転', footSpeed: 18.2, ballSpeed: 24.8, ratio: 1.38, spinY: -0.04, spinZ: 0.7 },
];

const CONTACT = { ...IMPULSE_SIMULATION_SETTINGS, contactMaxTime: 0.05, legModel: 'free-knee' };
const MODELS = [
  ['点接触', { ...CONTACT, contactModel: 'compliant' }],
  ['面・平ら', { ...CONTACT, contactModel: 'area', footSurface: 'flat' }],
  ['面・球面', { ...CONTACT, contactModel: 'area', footSurface: 'sphere' }],
];

/** ψ：足の速度の方位角（+z が正）、theta：仰角、phi：足の回転角（°）。height：打点のボール中心からの高さ（m）。 */
function kick(settings, { footSpeed, psi, theta, height, phi = -90 }) {
  const y = height / R;
  const state = {
    ...K0, footSpeed, contactDirection: [-Math.sqrt(1 - y * y), y, 0],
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
    frictionRatio: frictionImpulse / norm(c.impulse), warnings: r.value.warnings.map((x) => x.code),
  };
}

/** 回転の 2 成分が目標になる (ψ, 打点の高さ) を、差分のヤコビ行列を使うニュートン法で求める。 */
function matchSpin(settings, target, fixed) {
  let psi = 0;
  let height = 0;
  for (let i = 0; i < 20; i++) {
    const at = (p, h) => kick(settings, { ...fixed, footSpeed: target.footSpeed, psi: p, height: h });
    const o = at(psi, height);
    const ey = o.spinY - target.spinY;
    const ez = o.spinZ - target.spinZ;
    if (Math.hypot(ey, ez) < 1e-3) return { ...o, psi, height };
    const dp = 0.1;
    const dh = 1e-4;
    const a = at(psi + dp, height);
    const b = at(psi, height + dh);
    const m = [(a.spinY - o.spinY) / dp, (b.spinY - o.spinY) / dh, (a.spinZ - o.spinZ) / dp, (b.spinZ - o.spinZ) / dh];
    const det = m[0] * m[3] - m[1] * m[2];
    const stepPsi = (m[3] * ey - m[1] * ez) / det;
    const stepHeight = (m[0] * ez - m[2] * ey) / det;
    psi -= Math.max(-10, Math.min(10, stepPsi));
    height -= Math.max(-0.02, Math.min(0.02, stepHeight));
    if (!(Math.abs(psi) < 60 && Math.abs(height) < 0.08)) return null;
  }
  return null;
}

const allWarnings = new Set();
function matchedRow(label, settings, target, fixed) {
  const o = matchSpin(settings, target, fixed);
  if (o === null) { console.log(`| ${label} | 解なし（探索範囲の外） |||||||||`); return; }
  for (const w of o.warnings) allWarnings.add(w);
  console.log(`| ${label} | ${signed(o.psi, 1)} | ${signed(o.height * 100, 1)} | ${signed(o.spinY)} | ${signed(o.spinZ)} | ${f(o.speed, 1)} | ${signed(o.speed - target.ballSpeed, 1)} | ${f(o.ratio)} | ${signed(100 * (o.ratio / target.ratio - 1), 0)} | ${f(o.elevation, 1)} | ${f(o.frictionRatio)} |`);
}
const MATCHED = '必要な ψ ° | 必要な打点の高さ cm | 鉛直軸 rps | 左右軸 rps | 球速 m/s | 球速の差 m/s | 球速 / 足速 | 比の差 % | 打ち出しの仰角 ° | 摩擦の力積 / 全力積 |';
const MATCHED_RULE = '---|---|---|---|---|---|---|---|---|---|';

const sections = {
  1: () => {
    console.log('\n### 1. 足の速さだけを種別の平均に合わせた計算（姿勢・打点は Lab の初期状態、仰角 10°）\n');
    console.log('| 種別・モデル | 球速 m/s（文献、差） | 球速 / 足速（文献、差） | 鉛直軸 rps（文献、差） | 左右軸 rps（文献、差） |');
    console.log('|---|---|---|---|---|');
    for (const k of KICKS) for (const [model, settings] of MODELS) {
      const o = kick(settings, { footSpeed: k.footSpeed, psi: 0, theta: 10, height: 0 });
      for (const w of o.warnings) allWarnings.add(w);
      const cell = (x, ref, n) => `${f(x, n)}（${ref}、${signed(x - ref, n)}）`;
      console.log(`| ${k.name}・${model} | ${cell(o.speed, k.ballSpeed, 1)} | ${cell(o.ratio, k.ratio, 2)} | ${cell(o.spinY, k.spinY, 2)} | ${cell(o.spinZ, k.spinZ, 2)} |`);
    }
  },
  2: () => {
    console.log('\n### 2. 感度：足の速度の方位角 ψ と打点の高さ（足速 19.1 m/s、仰角 10°）\n');
    console.log('| ψ ° | 打点の高さ cm | モデル | 鉛直軸 rps | 左右軸 rps | 球速 / 足速 | 打ち出しの方位角 ° | 打ち出しの仰角 ° |');
    console.log('|---|---|---|---|---|---|---|---|');
    for (const [psi, h] of [[0, 0], [10, 0], [20, 0], [30, 0], [0, -0.02], [0, -0.04]]) for (const [model, settings] of MODELS) {
      const o = kick(settings, { footSpeed: 19.1, psi, theta: 10, height: h });
      console.log(`| ${psi} | ${f(h * 100, 0)} | ${model} | ${signed(o.spinY)} | ${signed(o.spinZ)} | ${f(o.ratio)} | ${signed(o.azimuth, 1)} | ${signed(o.elevation, 1)} |`);
    }
  },
  3: () => {
    console.log('\n### 3. 回転の 2 成分を種別の平均に合わせたときの球速（仰角 10°、φ = −90°）\n');
    console.log(`| 種別・モデル | ${MATCHED}`);
    console.log(`|---|${MATCHED_RULE}`);
    for (const k of KICKS) for (const [model, settings] of MODELS) matchedRow(`${k.name}・${model}`, settings, k, { theta: 10 });
  },
  4: () => {
    console.log('\n### 4. 不明な姿勢の影響：足の速度の仰角と φ を変えて 3 をやり直す（面・平ら）\n');
    console.log(`| 種別・仰角・φ | ${MATCHED}`);
    console.log(`|---|${MATCHED_RULE}`);
    for (const k of KICKS) for (const [theta, phi] of [[0, -90], [10, -90], [20, -90], [10, -60], [10, -120]]) {
      matchedRow(`${k.name}・${theta}°・${phi}°`, MODELS[1][1], k, { theta, phi });
    }
  },
};

const requested = process.argv.slice(2);
console.log(`MODEL_VERSION ${MODEL_VERSION}、μ ${P.friction.value}、ΔP ${P.ballGaugePressure.value} Pa、R_f ${P.footSurfaceRadius.value} m、脚 free-knee、T_c ${CONTACT.contactMaxTime} s`);
for (const key of requested.length > 0 ? requested : Object.keys(sections)) {
  if (!sections[key]) throw new Error(`unknown section ${key}`);
  sections[key]();
}
console.log(`\n警告（1・3・4）：${allWarnings.size > 0 ? [...allWarnings].join('、') : 'なし'}`);
