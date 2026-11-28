// Phase 2a の VAL-06〜08 と VAL-01 の記録（specs/005-finite-contact、P2-B4）。
//
// 使い方：node scripts/phase2-validation.mjs [節の番号 ...]（省略時はすべて）
// - 依存を追加しないため、scripts/literature-validation.mjs と同じ方法（Node の型の除去と registerHooks）で Lab と Core の .ts を読み込む。
// - パラメータは Lab の現在の既定（05 §10.2 の写し。P-30〜P-33 を含む）、設定は Lab の既定の計算設定に、有限時間の接触
//   （contactModel 'compliant'）と接触の最大時間 T_c = 0.05 s（任意。接触 約 8 ms より十分長い）を加えたもの。
// - 足の速さは、比べる文献の衝突前の足の速度（L-01・L-02・L-03）を接触点の足の速さとして入れる（対応づけの仮定。
//   docs/reports/p2a-validation-report.md §2）。その他の入力は Lab の初期状態（ボールの真後ろ、足の仰角 10°）。
// - 結果は Markdown の表で標準出力に書く。合否は付けない（TOL-D は未決定、06 §3）。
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
const { DEFAULT_SIMULATION_SETTINGS } = await import(new URL('apps/web/src/simulation/run-kick.ts', root).href);
const { INITIAL_KICK_STATE: K0, toKickInput } = await import(new URL('apps/web/src/kick/kick-state.ts', root).href);
const { simulateKick, MODEL_VERSION } = await import(coreEntry);

const COMPLIANT = { ...DEFAULT_SIMULATION_SETTINGS, contactModel: 'compliant', contactMaxTime: 0.05 };
const IMPULSE = DEFAULT_SIMULATION_SETTINGS;

const deg = (x) => (x * Math.PI) / 180;
const f = (x, n = 2) => (x === null || x === undefined || Number.isNaN(x) ? '—' : Number(x).toFixed(n));
const norm = (v) => Math.hypot(v[0], v[1], v[2]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

function withParam(id, value, base = P) {
  return { ...base, [id]: { ...base[id], value } };
}

/** 文献の足の速度（衝突前）。L-01 は Table 1、L-02 は Fig. 5 の読み取り（代表例 1 本）、L-03 は Table 1。 */
const KICKS = [
  ['L-01 A（21.9 m/s）', 21.9],
  ['L-01 B（24.3 m/s）', 24.3],
  ['L-02 Fig. 5（20.5 m/s）', 20.5],
  ['L-03（23.12 m/s）', 23.12],
];

function run(state, params = P, settings = COMPLIANT) {
  const r = simulateKick(toKickInput(state), params, settings);
  if (!r.ok) return { ok: false, code: r.error.code, message: r.error.message };
  return { ok: true, value: r.value, input: toKickInput(state) };
}

/** 接触の終わりの、接触点（終わりの作用点）での足の速さ。 */
function footPointSpeedAfter(c) {
  const n = c.history.time.length - 1;
  const p = [c.history.contactPoint[3 * n], c.history.contactPoint[3 * n + 1], c.history.contactPoint[3 * n + 2]];
  const foot = c.footAfter;
  return norm(add(foot.linearVelocity, cross(foot.angularVelocity, sub(p, foot.position))));
}

/** 有限時間の接触の結果の行。 */
function contactCells(o, footSpeed) {
  if (!o.ok) return `| エラー：${o.code} |||||||||||`;
  const c = o.value.contact;
  const ballSpeed = o.value.metrics.launchSpeed;
  const footBefore = norm(o.value.input.footContactPointVelocity);
  const centerAfter = norm(c.footAfter.linearVelocity);
  const meanForce = norm(c.impulse) / c.duration;
  const reduction = (after) => (100 * (1 - after / footBefore));
  return `| ${f(c.duration * 1e3)} | ${f(c.peakNormalForce, 0)} | ${f(c.peakNormalForceTime * 1e3)} | ${f(norm(c.impulse))} | ${f(meanForce, 0)} | ${f(c.maxApproach * 1e2)} | ${f(c.maxApproachTime * 1e3)} | ${f(ballSpeed)} | ${f(ballSpeed / footSpeed)} | ${f(reduction(centerAfter), 1)}・${f(reduction(footPointSpeedAfter(c)), 1)} | ${f(c.effectiveRestitution, 3)} |`;
}

const HEADER = '| 接触時間 ms | 法線力の最大 N | その時刻 ms | 力積 N·s | 平均の力 N | 最大の接近量 cm | その時刻 ms | 球速 m/s | 球速 / 足速 | 足の速度の減少率 %（重心・接触点） | e* |';
const RULE = '|---|---|---|---|---|---|---|---|---|---|---|';

function table(title, label, rows) {
  console.log(`\n### ${title}\n`);
  console.log(`| ${label} ${HEADER}`);
  console.log(`|---${RULE}`);
  const warnings = new Set();
  for (const [name, state, params, settings] of rows) {
    const o = run(state, params, settings);
    if (o.ok) for (const w of o.value.warnings) warnings.add(w.code ?? JSON.stringify(w));
    console.log(`| ${name} ${contactCells(o, state.footSpeed)}`);
  }
  console.log(`\n警告：${warnings.size > 0 ? [...warnings].join('、') : 'なし'}`);
}

const kPressure = P.ballGaugePressure.value;

const sections = {
  1: () => {
    table('1. 文献の足の速さでの有限時間の接触（既定のパラメータ、有限質量の足）', '条件', KICKS.map(([name, v]) => [name, { ...K0, footSpeed: v }]));
    table('1b. 同、無限質量の足（kinematic-wall）', '条件', KICKS.map(([name, v]) => [name, { ...K0, footSpeed: v, footModel: 'kinematic-wall' }]));
  },
  2: () => {
    console.log('\n### 2. 瞬間衝突（Phase 1、e = P-07）との比べ（有限質量の足）\n');
    console.log('| 条件 | 瞬間衝突の球速 / 足速 | 有限時間の接触の球速 / 足速 | 有限時間の接触の e* |');
    console.log('|---|---|---|---|');
    for (const [name, v] of KICKS) {
      const a = run({ ...K0, footSpeed: v }, P, IMPULSE);
      const b = run({ ...K0, footSpeed: v });
      console.log(`| ${name} | ${a.ok ? f(a.value.metrics.launchSpeed / v) : a.code} | ${b.ok ? f(b.value.metrics.launchSpeed / v) : b.code} | ${b.ok ? f(b.value.contact.effectiveRestitution, 3) : '—'} |`);
    }
  },
  3: () => {
    const L01B = { ...K0, footSpeed: 24.3 };
    table('3a. 感度：内圧 ΔP（P-30。規則のゲージ圧の範囲 0.6〜1.1 bar、L-11 Table 2）。L-01 B の足の速さ', 'ΔP kPa',
      [60, 70, 80, kPressure / 1e3, 100, 110].map((p) => [f(p, 1), L01B, withParam('ballGaugePressure', p * 1e3)]));
    // k = πRΔP（L-13）は、k = 2πRΔP の ΔP を半分にしたのと同じ
    table('3b. 感度：k の係数（2πRΔP の既定と、L-13 の πRΔP）', 'k', [
      ['2πRΔP（既定）', L01B, P],
      ['πRΔP（L-13）', L01B, withParam('ballGaugePressure', kPressure / 2)],
    ]);
    table('3c. 感度：減衰 c（P-31）', 'c N·s/m', [0, 12.75, 25.5, 51].map((c) => [f(c, 2), L01B, withParam('ballDamping', c)]));
    table('3d. 感度：足の質量 m_A（P-04。慣性は寸法から同じ比で変える）', 'm_A kg', [1.2, 1.5, 1.8, 2.4].map((m) => {
      const base = P.footMass.value;
      const inertia = P.footInertiaBody.value.map((x) => (x * m) / base);
      return [f(m, 1), L01B, withParam('footInertiaBody', inertia, withParam('footMass', m))];
    }));
    table('3e. 感度：足の仰角（L-01 は矢状面内の速度。既定は 10°）', '仰角 °', [0, 10, 20].map((e) => [`${e}`, { ...L01B, footElevation: deg(e) }]));
  },
  4: () => {
    console.log('\n### 4. 計算時間（接触を含む一括計算、L-01 B、有限質量の足、Node）\n');
    const state = { ...K0, footSpeed: 24.3 };
    for (let i = 0; i < 3; i++) run(state);
    const n = 10;
    const t0 = performance.now();
    for (let i = 0; i < n; i++) run(state);
    const t1 = performance.now();
    const t2 = performance.now();
    for (let i = 0; i < n; i++) run(state, P, IMPULSE);
    const t3 = performance.now();
    console.log('| 接触モデル | 1 回の平均 ms |');
    console.log('|---|---|');
    console.log(`| compliant | ${f((t1 - t0) / n, 1)} |`);
    console.log(`| impulse | ${f((t3 - t2) / n, 1)} |`);
  },
};

const requested = process.argv.slice(2);
console.log(`MODEL_VERSION ${MODEL_VERSION}、ΔP ${kPressure} Pa、c ${P.ballDamping.value} N·s/m、v_s ${P.frictionRegularizationSpeed.value} m/s、Δt_c ${P.contactTimeStep.value} s、T_c ${COMPLIANT.contactMaxTime} s`);
for (const key of requested.length > 0 ? requested : Object.keys(sections)) {
  if (!sections[key]) throw new Error(`unknown section ${key}`);
  sections[key]();
}
