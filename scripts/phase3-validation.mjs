// Phase 3 の VAL-06〜08 と VAL-01 の記録（specs/007-area-contact、P3-C4）。面接触（05 §6.16）を Phase 2 の点接触と並べる。
//
// 使い方：node scripts/phase3-validation.mjs [節の番号 ...]（省略時はすべて）
// - 依存を追加しないため、scripts/phase2-validation.mjs と同じ方法（Node の型の除去と registerHooks）で Lab と Core の .ts を読み込む。
// - パラメータは Lab の現在の既定（05 §10.2 の写し。P-30〜P-33・P-45 を含む）。設定は Lab の既定の計算設定（瞬間衝突）に、
//   接触のモデル（'compliant'・'area'）、足の面の形（'flat'・'sphere'）、接触の最大時間 T_c = 0.05 s、脚のモデルを加えたもの。
// - 足の速さは、比べる文献の衝突前の足の速度（L-01・L-02・L-03）を接触点の足の速さとして入れる（Phase 2 と同じ対応づけの仮定。
//   docs/reports/p2a-validation-report.md §2）。その他の入力は Lab の初期状態（ボールの真後ろ、足の仰角 10°、打点は面の中心）。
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

const { DEFAULT_PARAMETER_SET: LAB_DEFAULTS } = await import(new URL('apps/web/src/params/default-parameter-set.ts', root).href);
// 記録したレポートの値を再現するため、当時の既定の底屈の角度 60° を使う（P-39 は spec 009 で 42° に変えた）。足首の止まり（ankleStop）も入れない。
const P = { ...LAB_DEFAULTS, anklePlantarflexion: { ...LAB_DEFAULTS.anklePlantarflexion, value: Math.PI / 3, source: '記録した時点の仮置き（spec 009 の前）' } };
const { IMPULSE_SIMULATION_SETTINGS } = await import(new URL('apps/web/src/simulation/run-kick.ts', root).href);
const { INITIAL_KICK_STATE: K0, toKickInput } = await import(new URL('apps/web/src/kick/kick-state.ts', root).href);
const { simulateKick, MODEL_VERSION } = await import(coreEntry);
const IMPULSE_SETTINGS = IMPULSE_SIMULATION_SETTINGS;

const deg = (x) => (x * Math.PI) / 180;
const toDeg = (x) => (x * 180) / Math.PI;
const f = (x, n = 2) => (x === null || x === undefined || Number.isNaN(x) ? '—' : Number(x).toFixed(n));
const norm = (v) => Math.hypot(v[0], v[1], v[2]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

function withParam(id, value, base = P) {
  return { ...base, [id]: { ...base[id], value } };
}

const CONTACT = { ...IMPULSE_SETTINGS, contactMaxTime: 0.05 };
const MODELS = [
  ['点接触（Phase 2）', { ...CONTACT, contactModel: 'compliant' }],
  ['面接触・平ら（3a）', { ...CONTACT, contactModel: 'area', footSurface: 'flat' }],
  ['面接触・球面（3b）', { ...CONTACT, contactModel: 'area', footSurface: 'sphere' }],
];
const withLeg = (settings, legModel = 'free-knee') => ({ ...settings, legModel });

/** 文献の足の速度（衝突前）。phase2-validation.mjs と同じ。 */
const KICKS = [
  ['L-01 A（21.9 m/s）', 21.9],
  ['L-01 B（24.3 m/s）', 24.3],
  ['L-02 Fig. 5（20.5 m/s）', 20.5],
  ['L-03（23.12 m/s）', 23.12],
];

function run(state, params, settings) {
  const r = simulateKick(toKickInput(state), params, settings);
  if (!r.ok) return { ok: false, code: r.error.code };
  return { ok: true, value: r.value, input: toKickInput(state) };
}

function footPointSpeedAfter(c) {
  const n = c.history.time.length - 1;
  const p = [c.history.contactPoint[3 * n], c.history.contactPoint[3 * n + 1], c.history.contactPoint[3 * n + 2]];
  const foot = c.footAfter;
  return norm(add(foot.linearVelocity, cross(foot.angularVelocity, sub(p, foot.position))));
}

const HEADER = '| 接触時間 ms | 法線力の最大 N | 力積 N·s | 最大の接近量 cm | 接触域の半径の最大 cm | はみ出しの最大 cm | 球速 m/s | 球速 / 足速 | 足の速度の減少率 %（重心・接触点） | e* | 回転 rad/s |';
const RULE = '|---|---|---|---|---|---|---|---|---|---|---|';

function cells(o, footSpeed) {
  if (!o.ok) return `| エラー：${o.code} |||||||||||`;
  const c = o.value.contact;
  const ballSpeed = o.value.metrics.launchSpeed;
  const footBefore = norm(o.value.input.footContactPointVelocity);
  const reduction = (after) => 100 * (1 - after / footBefore);
  const area = c.area;
  return `| ${f(c.duration * 1e3)} | ${f(c.peakNormalForce, 0)} | ${f(norm(c.impulse))} | ${f(c.maxApproach * 1e2)} | ${area ? f(area.maxContactRadius * 1e2) : '—'} | ${area ? f(area.maxFaceOverhang * 1e2) : '—'} | ${f(ballSpeed)} | ${f(ballSpeed / footSpeed, 3)} | ${f(reduction(norm(c.footAfter.linearVelocity)), 1)}・${f(reduction(footPointSpeedAfter(c)), 1)} | ${f(c.effectiveRestitution, 3)} | ${f(norm(c.ballAfter.angularVelocity), 1)} |`;
}

function table(title, label, rows) {
  console.log(`\n### ${title}\n`);
  console.log(`| ${label} ${HEADER}`);
  console.log(`|---${RULE}`);
  const warnings = new Set();
  for (const [name, state, params, settings] of rows) {
    const o = run(state, params, settings);
    if (o.ok) for (const w of o.value.warnings) warnings.add(w.code);
    console.log(`| ${name} ${cells(o, state.footSpeed)}`);
  }
  console.log(`\n警告：${warnings.size > 0 ? [...warnings].join('、') : 'なし'}`);
}

/** 打ち出しの向き（ワールド座標の方位角・仰角、05 §9 の定義とは別の簡易な表し方）と回転の成分。 */
function launchCells(o) {
  if (!o.ok) return `| エラー：${o.code} ||||`;
  const v = o.value.contact.ballAfter.linearVelocity;
  const w = o.value.contact.ballAfter.angularVelocity;
  return `| ${f(toDeg(Math.atan2(v[2], v[0])), 2)} | ${f(toDeg(Math.atan2(v[1], Math.hypot(v[0], v[2]))), 2)} | ${f(norm(v))} | (${w.map((x) => f(x, 1)).join(', ')}) |`;
}

const sections = {
  1: () => {
    const rows = [];
    for (const [name, v] of KICKS) for (const [model, settings] of MODELS) rows.push([`${name}・${model}`, { ...K0, footSpeed: v }, P, withLeg(settings)]);
    table('1. 文献の足の速さ、脚あり（膝は自由、Lab の既定）', '条件', rows);
  },
  2: () => {
    const rows = [];
    for (const [name, v] of KICKS) for (const [model, settings] of MODELS) rows.push([`${name}・${model}`, { ...K0, footSpeed: v }, P, settings]);
    table('2. 同、脚なし（有限質量の足）', '条件', rows);
  },
  3: () => {
    const L01B = { ...K0, footSpeed: 24.3 };
    const sphere = withLeg(MODELS[2][1]);
    table('3. 感度：足の面の曲率半径 R_f（P-45、仮置き）。L-01 B、脚あり', 'R_f m', [
      ['平ら（∞）', L01B, P, withLeg(MODELS[1][1])],
      ...[1.0, 0.5, 0.3, 0.2].map((rf) => [f(rf, 1), L01B, withParam('footSurfaceRadius', rf), sphere]),
    ]);
  },
  4: () => {
    console.log('\n### 4. 打点を面の中心からずらしたときの打ち出しの向き（L-01 B、脚あり。s_y は足の y_b の向き）\n');
    console.log('| 足の面 | s_y cm | 方位角 °（+z が正） | 仰角 ° | 球速 m/s | 角速度 rad/s |');
    console.log('|---|---|---|---|---|---|');
    for (const [model, settings] of MODELS.slice(1)) {
      for (const sy of [-0.03, 0, 0.03]) {
        const o = run({ ...K0, footSpeed: 24.3, footContactLocation: [0, sy] }, P, withLeg(settings));
        console.log(`| ${model} | ${f(sy * 100, 0)} ${launchCells(o)}`);
      }
    }
  },
  5: () => {
    // L-19（Kimachi ら 2022）の Table 1 の種別平均の足速で、球速 / 足速を比べる（探索的、spec 007 §6.3）。
    // 足の姿勢・打点は L-19 から入力に移せないので、Lab の初期状態のまま（ストレートキックの代わりとみなすだけ）
    console.log('\n### 5. 探索：L-19 のストレートの足速（19.6 m/s）での球速 / 足速（L-19 の平均 1.32）。脚あり\n');
    console.log('| モデル | 球速 / 足速 | 回転 rad/s |');
    console.log('|---|---|---|');
    for (const [model, settings] of MODELS) {
      const o = run({ ...K0, footSpeed: 19.6 }, P, withLeg(settings));
      console.log(`| ${model} | ${o.ok ? f(o.value.metrics.launchSpeed / 19.6, 3) : o.code} | ${o.ok ? f(norm(o.value.contact.ballAfter.angularVelocity), 1) : '—'} |`);
    }
  },
  6: () => {
    console.log('\n### 6. 計算時間（接触を含む一括計算、L-01 B、Node）\n');
    const state = { ...K0, footSpeed: 24.3 };
    console.log('| モデル | 脚なし ms | 脚あり ms |');
    console.log('|---|---|---|');
    for (const [model, settings] of MODELS) {
      const time = (s) => {
        for (let i = 0; i < 3; i++) run(state, P, s);
        const n = 10;
        const t0 = performance.now();
        for (let i = 0; i < n; i++) run(state, P, s);
        return (performance.now() - t0) / n;
      };
      console.log(`| ${model} | ${f(time(settings), 1)} | ${f(time(withLeg(settings)), 1)} |`);
    }
  },
};

const requested = process.argv.slice(2);
console.log(`MODEL_VERSION ${MODEL_VERSION}、ΔP ${P.ballGaugePressure.value} Pa、c ${P.ballDamping.value} N·s/m、v_s ${P.frictionRegularizationSpeed.value} m/s、Δt_c ${P.contactTimeStep.value} s、T_c ${CONTACT.contactMaxTime} s、R_f ${P.footSurfaceRadius.value} m`);
for (const key of requested.length > 0 ? requested : Object.keys(sections)) {
  if (!sections[key]) throw new Error(`unknown section ${key}`);
  sections[key]();
}
