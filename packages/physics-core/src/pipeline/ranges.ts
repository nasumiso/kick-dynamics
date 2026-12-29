// simulateKick の入口で受け付ける入力・物性値・設定の範囲（docs/05-physics-model.md §10.3）。
// 範囲はすべて仮置き（2026-10-19、人間が承認）。目的は、極端な値による桁あふれと入力の誤りを入口でまとめて
// 防ぐことだけで（packages/physics-core/AGENTS.md）、現実のキックの値の範囲を表すものではない。
// 範囲外は補正・切り詰めをせずに SimResult のエラーで返す。
import { MAX_CONTACT_STEPS, MAX_OVERLAP_AZIMUTHS, MIN_OVERLAP_AZIMUTHS } from '../contact/compliant';

/** 閉区間 [min, max]。minExclusive なら (min, max]。 */
export interface AcceptedRange {
  readonly min: number;
  readonly max: number;
  readonly minExclusive?: boolean;
  readonly maxExclusive?: boolean;
}

export const ACCEPTED_RANGES = {
  /** |v_A^p| m/s */
  footContactPointSpeed: { min: 0, max: 60 },
  /** |ω_A| rad/s */
  footAngularSpeed: { min: 0, max: 200 },
  /** m_B kg（P-01） */
  ballMass: { min: 0.1, max: 2 },
  /** R m（P-02） */
  ballRadius: { min: 0.05, max: 0.3 },
  /** κ（P-03） */
  ballInertiaCoefficient: { min: 0, max: 1, minExclusive: true },
  /** m_A kg（P-04） */
  footMass: { min: 0.1, max: 50 },
  /** L_x, L_y, L_z m（P-06） */
  footDimension: { min: 0.01, max: 1 },
  /** e（P-07）、e_g（P-15） */
  restitution: { min: 0, max: 1 },
  /** μ（P-08）、μ_g（P-16） */
  friction: { min: 0, max: 2 },
  /** μ_r（P-17） */
  rollingResistance: { min: 0, max: 1 },
  /** C_D（P-12） */
  dragCoefficient: { min: 0, max: 2 },
  /** C_L（P-13）。負の C_L も受け付ける（05 §7.4） */
  liftCoefficient: { min: -2, max: 2 },
  /** C_M（P-22） */
  torqueCoefficient: { min: 0, max: 1 },
  /** c_ω kg·m²/s（P-14） */
  spinDecayLinear: { min: 0, max: 1 },
  /** g m/s²（P-09） */
  gravity: { min: 1, max: 30 },
  /** ρ kg/m³（P-10） */
  airDensity: { min: 0, max: 2 },
  /** |w| m/s（P-20） */
  windSpeed: { min: 0, max: 50 },
  /** Δt s（P-18） */
  timeStep: { min: 1e-5, max: 0.05 },
  /** 最大シミュレーション時間 s */
  maxTime: { min: 0, max: 120, minExclusive: true },
  /** ステップ数 maxTime / Δt */
  stepCount: { min: 0, max: 1e6 },
  /** ΔP Pa（P-30） */
  ballGaugePressure: { min: 1e4, max: 3e5 },
  /** c N·s/m（P-31） */
  ballDamping: { min: 0, max: 1e3 },
  /** v_s m/s（P-32） */
  frictionRegularizationSpeed: { min: 1e-4, max: 10 },
  /** Δt_c s（P-33） */
  contactTimeStep: { min: 1e-8, max: 1e-3 },
  /** m_S kg（P-34） */
  shankMass: { min: 0.1, max: 20 },
  /** l_S m（P-35） */
  shankLength: { min: 0.1, max: 1 },
  /** λ_S（P-36）。0 < λ_S < 1 */
  shankCenterOfMassRatio: { min: 0, max: 1, minExclusive: true, maxExclusive: true },
  /** ρ（P-37 の各成分） */
  shankGyrationRatio: { min: 0, max: 1, minExclusive: true },
  /** 足首の点の各成分 m（P-38）。|x| ≤ 1 */
  ankleInFootComponent: { min: -1, max: 1 },
  /** θ_p rad（P-39） */
  anklePlantarflexion: { min: 0, max: Math.PI },
  /** k_θ N·m/rad（P-40） */
  ankleRotationalStiffness: { min: 0, max: 1e5 },
  /** c_θ N·m·s/rad（P-41） */
  ankleRotationalDamping: { min: 0, max: 1e3 },
  /** k_J N/m（P-42） */
  jointPenaltyStiffness: { min: 0, max: 1e10 },
  /** c_J N·s/m（P-43） */
  jointPenaltyDamping: { min: 0, max: 1e6 },
  /** ε_J m（P-44）。正の有限値 */
  jointGapThreshold: { min: 0, max: Number.MAX_VALUE, minExclusive: true },
  /** 足の形の頂点の各成分 m（P-46）。|x| ≤ 1 */
  footShapeVertexComponent: { min: -1, max: 1 },
  /** r_0 m（P-47） */
  footShapeRounding: { min: 1e-3, max: 0.1 },
  /** t_s m（P-48） */
  bootThickness: { min: 0, max: 0.05 },
  /** N_ψ（P-51）。偶数に限る（solveAreaContact で確かめる） */
  overlapAzimuths: { min: MIN_OVERLAP_AZIMUTHS, max: MAX_OVERLAP_AZIMUTHS },
  /** β_0 rad（P-52）、β rad（入力） */
  footPartAngle: { min: -Math.PI, max: Math.PI },
  /** 接触の最大時間 T_c s */
  contactMaxTime: { min: 0, max: 1, minExclusive: true },
  /** 接触のステップ数 T_c / Δt_c */
  contactStepCount: { min: 0, max: MAX_CONTACT_STEPS },
} as const satisfies Record<string, AcceptedRange>;

/** 有限で、範囲に含まれるか。 */
export function inRange(value: number, range: AcceptedRange): boolean {
  if (!Number.isFinite(value)) return false;
  const aboveMin = range.minExclusive ? value > range.min : value >= range.min;
  const belowMax = range.maxExclusive ? value < range.max : value <= range.max;
  return aboveMin && belowMax;
}

export function describeRange(range: AcceptedRange): string {
  return `${range.minExclusive ? '(' : '['}${range.min}, ${range.max}${range.maxExclusive ? ')' : ']'}`;
}
