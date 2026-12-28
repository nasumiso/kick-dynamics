// Lab の既定のパラメータセット（T1.5-02）。05 §10.2（2026-10-20 時点）の値・確からしさ・出典を写したもので、
// Core の既定値ではない（Core は既定値を持たない）。05 §10.2 を変更したら、ここも同時に更新する。
// 値の多くは「仮置き」で、UI はそれと分かる表示をする（AC-13）。P-14・P-22 は未決定のため、回転減衰は使わない。
import { boxInertia, type ParameterEntry, type ParameterId, type ParameterSet, type Vec3 } from '@kick-dynamics/physics-core';
import { DRAG_TABLE, LIFT_TABLE } from './aero-tables';

function undetermined<T>(id: ParameterId, symbol: string, unit: string, source: string): ParameterEntry<T> {
  return { id, symbol, unit, value: null, confidence: 'undetermined', source };
}

const footDimensions: Vec3 = [0.26, 0.1, 0.08];
const NUMERICAL = '数値上の閾値。物理的な根拠はない';

export const DEFAULT_PARAMETER_SET: ParameterSet = {
  ballMass: {
    id: 'P-01', symbol: 'm_B', unit: 'kg', value: 0.43, candidateRange: { min: 0.41, max: 0.45 }, confidence: 'provisional',
    source: '規格の範囲（IFAB 競技規則 第 2 条 1 項、照合済み）410–450 g の中央を選んだ仮置き',
  },
  ballRadius: {
    id: 'P-02', symbol: 'R', unit: 'm', value: 0.69 / (2 * Math.PI),
    candidateRange: { min: 0.68 / (2 * Math.PI), max: 0.7 / (2 * Math.PI) }, confidence: 'provisional',
    source: '規格の外周の範囲（IFAB 競技規則 第 2 条 1 項、照合済み）68–70 cm の中央から換算した仮置き',
  },
  ballInertiaCoefficient: {
    id: 'P-03', symbol: 'κ', unit: '—', value: 0.61, confidence: 'literature',
    source: 'Barber & Carré (2010) Sports Eng. 13:47–55 の Table 1（4 種類のボールの慣性モーメントの実測）から 0.600–0.626。ADR-0009、OQ-06',
  },
  footMass: { id: 'P-04', symbol: 'm_A', unit: 'kg', value: 1.2, confidence: 'provisional', source: '出典なし（T0-08）。OQ-02' },
  footInertiaBody: {
    id: 'P-05', symbol: 'I_A^body', unit: 'kg·m²', value: boxInertia(1.2, footDimensions),
    confidence: 'provisional', source: 'P-04・P-06 から直方体の式（05 §5.2）で計算',
  },
  footDimensions: { id: 'P-06', symbol: 'L_x, L_y, L_z', unit: 'm', value: footDimensions, confidence: 'provisional', source: '出典なし（T0-08）。OQ-02' },
  restitution: { id: 'P-07', symbol: 'e', unit: '—', value: 0.5, confidence: 'provisional', source: '出典なし。OQ-04' },
  friction: { id: 'P-08', symbol: 'μ', unit: '—', value: 0.5, confidence: 'provisional', source: '出典なし。OQ-05' },
  gravity: { id: 'P-09', symbol: 'g', unit: 'm/s²', value: 9.80665, confidence: 'defined', source: '標準重力' },
  airDensity: {
    id: 'P-10', symbol: 'ρ', unit: 'kg/m³', value: 1.225, confidence: 'standard', source: '国際標準大気の海面値とされる値（一次情報未照合）',
  },
  airViscosity: {
    id: 'P-11', symbol: 'η', unit: 'Pa·s', value: 1.789e-5, confidence: 'standard', source: '国際標準大気の海面値とされる値（一次情報未照合）',
  },
  // P-12・P-13：(Re, S) の表（05 §7.9・§10.4、A1、2026-11-24 に置き換え。それまでは C_D 0.2 の定数と C_L の S の折れ線）。
  dragCoefficient: {
    id: 'P-12', symbol: 'C_D', unit: '—', value: DRAG_TABLE, confidence: 'literature',
    source: 'Asai ら, Sports Eng. 10, 101–110 (2007) の風洞：無回転は Fig. 4 の Roteiro（32 枚パネル）、回転による増加は Fig. 8（Teamgeist の模型、22〜30 m/s）。図の読み取り（±0.004）。仮置き：22〜30 m/s 以外の回転による増加（同じ増加量と仮定）、表の範囲外の端の値。OQ-07',
    applicability: '速さ約 8〜35 m/s、S 0〜0.5（範囲外は端の値）。回転軸が気流に垂直な測定だけ',
  },
  liftCoefficient: {
    id: 'P-13', symbol: 'C_L', unit: '—', value: LIFT_TABLE, confidence: 'literature',
    source: '22〜30 m/s は Asai ら (2007) Fig. 9 の横力係数（Teamgeist の模型、2 rev/s の点は除く）。約 10〜20 m/s は Carré ら, Proc. IMechE C 219, 657–666 (2005) の当てはめの式（縮尺模型）。ボールの種類が出典で異なる。仮置き：S = 0 の列を 0、表の範囲外の端の値。OQ-07',
    applicability: '速さ約 10〜30 m/s、S 0〜0.5（範囲外は端の値）。回転軸が気流に垂直な測定だけ',
  },
  spinDecayLinear: undetermined('P-14', 'c_ω', 'kg·m²/s', 'OQ-08'),
  groundRestitution: { id: 'P-15', symbol: 'e_g', unit: '—', value: 0.6, confidence: 'provisional', source: '出典なし。OQ-09' },
  groundFriction: { id: 'P-16', symbol: 'μ_g', unit: '—', value: 0.6, confidence: 'provisional', source: '出典なし。OQ-09' },
  rollingResistance: { id: 'P-17', symbol: 'μ_r', unit: '—', value: 0.15, confidence: 'provisional', source: 'FIFA の天然芝の評価（転がり距離 4–10 m）と Kolitzus（ISSS）の試験台の速さ 3.20 m/s からの間接の見積もり 0.09–0.22（05 §10.2）。OQ-09' },
  timeStep: { id: 'P-18', symbol: 'Δt', unit: 's', value: 0.005, confidence: 'provisional', source: '収束試験（VER-F02）に基づく暫定の候補。OQ-12' },
  restThresholds: {
    id: 'P-19', symbol: 'v_rest, v_stop, ω_stop', unit: 'm/s, rad/s', value: { rest: 0.1, stopSpeed: 0.05, stopSpin: 0.5 },
    confidence: 'provisional', source: `${NUMERICAL}。OQ-09`,
  },
  wind: { id: 'P-20', symbol: 'w', unit: 'm/s', value: [0, 0, 0], confidence: 'assumption', source: 'Phase 1 は無風' },
  magnusThreshold: { id: 'P-21', symbol: 'ε', unit: 'm/s²', value: 1e-9, confidence: 'provisional', source: `${NUMERICAL}（T1.2-05）` },
  torqueCoefficient: undetermined('P-22', 'C_M', '—', 'OQ-08'),
  zeroSpeedThreshold: { id: 'P-23', symbol: 'ε_v', unit: 'm/s', value: 1e-6, confidence: 'provisional', source: `${NUMERICAL}（T1.2-05）` },
  zeroSpinThreshold: { id: 'P-24', symbol: 'ε_ω', unit: 'rad/s', value: 1e-6, confidence: 'provisional', source: `${NUMERICAL}（T1.2-06）` },
  tangentialSpeedThreshold: { id: 'P-25', symbol: 'ε_t', unit: 'm/s', value: 1e-9, confidence: 'provisional', source: `${NUMERICAL}（T1.3-03）` },
  rollReferenceThreshold: { id: 'P-26', symbol: 'ε_φ', unit: '—', value: 1e-6, confidence: 'provisional', source: `${NUMERICAL}（T1.3-06）` },
  verticalLaunchThreshold: { id: 'P-27', symbol: 'ε_vert', unit: '—', value: 1e-6, confidence: 'provisional', source: `${NUMERICAL}（T1.2-09）` },
  diagnosticRelativeTolerance: { id: 'P-28', symbol: 'τ_diag', unit: '—', value: 1e-9, confidence: 'provisional', source: `${NUMERICAL}（T1.3-05）` },
  spinFrictionLength: {
    id: 'P-29', symbol: 'ℓ_s', unit: 'm', value: 0.01, confidence: 'provisional',
    source: '出典なし。接地面の半径 約 1.5 cm、圧力一様の (2/3)a の目安（05 §10.2）。OQ-09',
  },
  // 有限時間の点接触（05 §6.14）と面接触（05 §6.16、Lab の既定、ADR-0015）で使う。瞬間衝突では使わない。
  ballGaugePressure: {
    id: 'P-30', symbol: 'ΔP', unit: 'Pa', value: 88260, confidence: 'literature',
    source: 'Shinkai ら ISBS 2008（research の L-01）の試験のボールの内圧 900 g/cm² をゲージ圧とみなした値。k = 2πRΔP は L-11（係数は L-13 と食い違い、理論上未解決）（05 §10.2）',
    applicability: '5 号球。規則の範囲は 0.6〜1.1 bar（L-11 の表、規則そのものは未確認）',
  },
  ballDamping: {
    id: 'P-31', symbol: 'c', unit: 'N·s/m', value: 25.5, confidence: 'literature',
    source: 'L-11 の落下試験（硬い面、0〜10 m/s）の e = 0.79 から、05 §6.14.8 の 1 次元の式で換算（05 §10.2）',
    applicability: 'キックの速さで同じかは未確認',
  },
  frictionRegularizationSpeed: {
    id: 'P-32', symbol: 'v_s', unit: 'm/s', value: 0.1, confidence: 'provisional',
    source: '数値上の値で、物理的な根拠はない（05 §10.2）。VER-K10 の収束試験で見直す',
  },
  contactTimeStep: {
    id: 'P-33', symbol: 'Δt_c', unit: 's', value: 1e-6, confidence: 'provisional',
    source: '暫定の候補（05 §10.2）。VER-K10 の収束試験で決める（OQ-12）',
  },
  // 脚のモデル（05 §6.15）だけで使う（計算の設定で脚のモデルを選んだとき）。P-35・P-36 は下腿の表示にも使う。
  shankMass: {
    id: 'P-34', symbol: 'm_S', unit: 'kg', value: 3.16, confidence: 'literature',
    source: 'de Leva 1996（research の L-12）Table 4 の男性の質量比 4.33 % × 基準の体重 73.0 kg（05 §10.2）', applicability: '体格の選び方は仮置き',
  },
  shankLength: {
    id: 'P-35', symbol: 'l_S', unit: 'm', value: 0.434, confidence: 'literature',
    source: 'L-12 の男性の平均（膝関節中心 → 外果）（05 §10.2）', applicability: '体格の選び方は仮置き',
  },
  shankCenterOfMassRatio: { id: 'P-36', symbol: 'λ_S', unit: '—', value: 0.4459, confidence: 'literature', source: 'L-12 の男性（膝から 44.59 %）（05 §10.2）' },
  shankGyrationRatios: {
    id: 'P-37', symbol: '(ρ_x, ρ_y, ρ_z)', unit: '—', value: [0.249, 0.255, 0.103], confidence: 'literature',
    source: 'L-12 の男性。ρ_y は読み取りが一致、ρ_x・ρ_z は Codex の読み取りだけ。軸との対応は仮定（05 §6.15.2・§10.2）',
  },
  ankleInFoot: { id: 'P-38', symbol: 'r_AJ', unit: 'm', value: [-0.08, 0, 0.04], confidence: 'provisional', source: '出典なし（05 §10.2）' },
  anklePlantarflexion: { id: 'P-39', symbol: 'θ_p', unit: 'rad', value: Math.PI / 3, confidence: 'provisional', source: '出典なし。インステップキックで足を伸ばした姿勢の目安（05 §10.2）' },
  ankleRotationalStiffness: {
    id: 'P-40', symbol: 'k_θ', unit: 'N·m/rad', value: 200, confidence: 'provisional',
    source: '出典なし。L-01 の底屈の角変位には合わせない（05 §10.2）',
    applicability: '人の足首の測定値（約 24〜420、キックの測定ではない）の幅の中（research の L-20・L-22）。キック入力の「足首の固さ」で変えられる（ADR-0017）',
  },
  ankleRotationalDamping: { id: 'P-41', symbol: 'c_θ', unit: 'N·m·s/rad', value: 0, confidence: 'provisional', source: '出典なし（05 §10.2）' },
  jointPenaltyStiffness: { id: 'P-42', symbol: 'k_J', unit: 'N/m', value: 1e8, confidence: 'provisional', source: `${NUMERICAL}（05 §10.2）。VER-L08 で見直す` },
  jointPenaltyDamping: { id: 'P-43', symbol: 'c_J', unit: 'N·s/m', value: 2e4, confidence: 'provisional', source: `${NUMERICAL}（05 §10.2）` },
  jointGapThreshold: { id: 'P-44', symbol: 'ε_J', unit: 'm', value: 1e-3, confidence: 'provisional', source: `${NUMERICAL}（05 §10.2）` },
  footSurfaceRadius: { id: 'P-45', symbol: 'R_f', unit: 'm', value: 0.3, confidence: 'provisional', source: '出典なし（05 §10.2）。VAL で 0.2〜1.0 m を振って記録する' },
  footShapeVertices: {
    id: 'P-46', symbol: 'Q_i', unit: 'm',
    value: [[-0.025, 0.017, 0.022], [-0.011, 0.031, -0.017], [-0.011, -0.032, -0.017], [0.096, 0.028, 0.022], [0.096, -0.032, 0.022]],
    confidence: 'provisional', source: '公開の足のスキャン 50 件に合わせた値（05 §10.2、docs/research/foot-shape-and-ball-stiffness.md §2.4）',
  },
  footShapeRounding: { id: 'P-47', symbol: 'r_0', unit: 'm', value: 0.016, confidence: 'provisional', source: '同じスキャンから。12〜20 mm の間は決め手がない（05 §10.2）' },
  bootThickness: { id: 'P-48', symbol: 't_s', unit: 'm', value: 0.002, confidence: 'provisional', source: '3 足の甲の厚み 1.75〜2.59 mm から（L-25、05 §10.2）' },
  overlapAzimuths: { id: 'P-51', symbol: 'N_ψ', unit: '—', value: 32, confidence: 'provisional', source: `${NUMERICAL}（05 §10.2）` },
  footPartAngles: { id: 'P-52', symbol: 'β_0', unit: 'rad', value: { instep: 0, inside: (80 * Math.PI) / 180, outside: (-60 * Math.PI) / 180 }, confidence: 'provisional', source: 'スキャンの測定に使った向き（05 §6.17.5）' },
  footShapeTimeStep: { id: 'P-53', symbol: 'Δt_c（足の形）', unit: 's', value: 2e-5, confidence: 'provisional', source: `${NUMERICAL}（05 §6.17.7）` },
};

/** 表示用のパラメータの意味（05 §10.2 の「意味」列）。 */
export const PARAMETER_MEANINGS: Record<ParameterId, string> = {
  'P-01': 'ボール質量', 'P-02': 'ボール半径', 'P-03': 'ボール慣性係数', 'P-04': '足の質量', 'P-05': '足の慣性テンソル',
  'P-06': '足（直方体）の寸法', 'P-07': '足–ボールの反発係数', 'P-08': '足–ボールの摩擦係数', 'P-09': '重力加速度',
  'P-10': '空気の密度', 'P-11': '空気の粘性係数', 'P-12': '抗力係数', 'P-13': '揚力（マグヌス）係数', 'P-14': '線形の回転減衰係数',
  'P-15': '地面の反発係数', 'P-16': '地面の摩擦係数', 'P-17': '転がり抵抗係数', 'P-18': '物理の時間刻み',
  'P-19': '転がり移行・停止の閾値', 'P-20': '風速', 'P-21': 'マグヌス力の縮退判定の閾値', 'P-22': '空力トルク係数',
  'P-23': 'ゼロ速度の判定閾値', 'P-24': '無回転の判定閾値', 'P-25': '接線速度がほぼ 0 とみなす閾値',
  'P-26': 'φ の基準軸を切り替える閾値', 'P-27': 'スピン成分を定義不能とする閾値', 'P-28': '衝突診断の警告の判定幅', 'P-29': '接地面のねじり摩擦の有効長さ',
  'P-30': 'ボールの内圧（ゲージ圧）', 'P-31': 'ボールの減衰係数', 'P-32': '摩擦の正則化の速さ', 'P-33': '接触の時間刻み',
  'P-34': '下腿の質量', 'P-35': '下腿の長さ', 'P-36': '下腿の重心の位置', 'P-37': '下腿の回転半径の比', 'P-38': '足首の点（足の物体座標）',
  'P-39': '既定の姿勢の底屈の角度', 'P-40': '足首の回転のばね', 'P-41': '足首の回転の減衰', 'P-42': '足首・膝の並進のペナルティのばね',
  'P-43': '足首・膝の並進のペナルティの減衰', 'P-44': '足首の食い違いの警告の閾値', 'P-45': '足の面の曲率半径',
  'P-46': '足の形の頂点', 'P-47': '足の形の丸み', 'P-48': 'スパイクの甲の厚み', 'P-51': '足の形との重なりの積分の分割数',
  'P-52': '足の部位の角度', 'P-53': '足の形での接触の時間刻み',
};
