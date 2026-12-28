// 足首の止まり（05 §6.15.9、spec 009）の効きと感度の記録（AS-06）。
//
// 使い方：node scripts/ankle-stop-validation.mjs
// - 依存を追加しないため、scripts/phase3-validation.mjs と同じ方法（Node の型の除去と registerHooks）で Lab と Core の .ts を読み込む。
// - パラメータ・設定・入力は Lab の現在の既定（面接触・平らな面、脚は膝が自由、足首の止まりあり）。変えた値だけを表に書く。
//   ただし、ボールの打点は打点パッドの真ん中（蹴る方向の真後ろ）にする。初期の入力の打点は、そこから少し上にずれている。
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
const { DEFAULT_SIMULATION_SETTINGS: SETTINGS } = await import(new URL('apps/web/src/simulation/run-kick.ts', root).href);
const { INITIAL_KICK_STATE: K0, toKickInput } = await import(new URL('apps/web/src/kick/kick-state.ts', root).href);
const { directionFromHit, footFrame } = await import(new URL('apps/web/src/kick/contact-frame.ts', root).href);
const { simulateKick, MODEL_VERSION } = await import(coreEntry);

const rad = (x) => (x * Math.PI) / 180;
const deg = (x) => (x * 180) / Math.PI;
const NO_STOP = { ...SETTINGS, ankleStop: false };
const CENTER = directionFromHit(0, 0, footFrame({ azimuth: K0.footAzimuth, elevation: K0.footElevation }));
const CONTACTS = [-0.02, 0, 0.02, 0.04]; // s_x m（足の面の真ん中から、つま先寄りが正）

function kick({ sx = 0, angle = deg(P.anklePlantarflexion.value), footSpeed = K0.footSpeed, kStop = P.ankleStopStiffness.value }, settings = SETTINGS) {
  const params = {
    ...P,
    anklePlantarflexion: { ...P.anklePlantarflexion, value: rad(angle) },
    ankleStopStiffness: { ...P.ankleStopStiffness, value: kStop },
  };
  const r = simulateKick(toKickInput({ ...K0, contactDirection: CENTER, footSpeed, footContactLocation: [sx, 0] }), params, settings);
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  const { contact, metrics } = r.value;
  return {
    ratio: metrics.launchSpeed / footSpeed, elevation: deg(metrics.launchAngle), duration: contact.duration * 1e3,
    stop: contact.leg.maxStopRotation === null ? null : deg(contact.leg.maxStopRotation), bend: deg(contact.leg.ankleRotationAfter[1]),
  };
}
const cell = (r) => `${r.ratio.toFixed(3)} / ${r.elevation.toFixed(1)}° / ${r.stop === null ? '—' : `${r.stop.toFixed(1)}°`}`;
const table = (head, rows) => {
  console.log(`| ${head.join(' | ')} |\n|${'---|'.repeat(head.length)}`);
  for (const row of rows) console.log(`| ${row.join(' | ')} |`);
};
const places = CONTACTS.map((sx) => (sx === 0 ? '真ん中' : `${sx > 0 ? 'つま先' : '足首'}寄り ${Math.abs(sx) * 100} cm`));

console.log(`MODEL_VERSION ${MODEL_VERSION}、足 ${K0.footSpeed} m/s、θ_max ${P.ankleStopAngle.value} rad、k_stop ${P.ankleStopStiffness.value} N·m/rad、k_θ ${P.ankleRotationalStiffness.value} N·m/rad`);
console.log('\n欄は「球速 / 足速」「打ち出しの仰角」「止まりを超えた角度の最大」。');

console.log('\n### 1. 伸ばし具合と止まりの有無\n');
table(['伸ばし具合', '止まり', ...places], [30, 42, 50, 55].flatMap((angle) => [[`${angle}°`, 'あり', SETTINGS], [`${angle}°`, 'なし', NO_STOP]]
  .map(([a, s, settings]) => [a, s, ...CONTACTS.map((sx) => cell(kick({ sx, angle }, settings)))])));

console.log('\n### 2. 止まりのばね k_stop の感度\n');
table(['k_stop N·m/rad', '伸ばし具合', ...places], [1000, 3000, 10000].flatMap((kStop) => [42, 50, 55]
  .map((angle) => [kStop, `${angle}°`, ...CONTACTS.map((sx) => cell(kick({ sx, angle, kStop })))])));

console.log('\n### 3. 接触の終わりの底屈の向きのずれ（L-01 の足の速さ、真ん中）\n');
table(['足の速さ m/s', ...[42, 50, 55].map((a) => `伸ばし具合 ${a}°`)], [21.9, 24.3]
  .map((footSpeed) => [footSpeed, ...[42, 50, 55].map((angle) => { const r = kick({ angle, footSpeed }); return `${r.bend.toFixed(1)}°（接触 ${r.duration.toFixed(2)} ms）`; })]));
