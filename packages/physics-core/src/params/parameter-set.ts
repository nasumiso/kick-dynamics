// パラメータセット：値とメタデータ（単位・出典・確からしさ・適用条件）。
// 一覧と確からしさの区分の正本は docs/05-physics-model.md §10。
// Core の計算は value だけを使い、メタデータは結果にそのまま含めて UI と出力へ渡す（04 §6）。
import type { ReynoldsSpinCoefficientTable, SpinCoefficientTable } from '../flight/types';
import type { Mat3 } from '../math/mat3';
import type { Vec3 } from '../math/vec3';

/**
 * 確からしさの区分（05 §10.1）。
 * defined：定義値、standard：規格値、literature：文献値、measured：実測同定、
 * provisional：仮置き、assumption：仮定、undetermined：未決定
 */
export type Confidence =
  | 'defined'
  | 'standard'
  | 'literature'
  | 'measured'
  | 'provisional'
  | 'undetermined'
  | 'assumption';

export type ParameterId =
  | 'P-01' | 'P-02' | 'P-03' | 'P-04' | 'P-05' | 'P-06' | 'P-07' | 'P-08'
  | 'P-09' | 'P-10' | 'P-11' | 'P-12' | 'P-13' | 'P-14' | 'P-15' | 'P-16'
  | 'P-17' | 'P-18' | 'P-19' | 'P-20' | 'P-21' | 'P-22' | 'P-23' | 'P-24'
  | 'P-25' | 'P-26' | 'P-27' | 'P-28' | 'P-29'
  | 'P-30' | 'P-31' | 'P-32' | 'P-33'
  | 'P-34' | 'P-35' | 'P-36' | 'P-37' | 'P-38' | 'P-39' | 'P-40' | 'P-41' | 'P-42' | 'P-43' | 'P-44' | 'P-45'
  | 'P-46' | 'P-47' | 'P-48' | 'P-51' | 'P-52' | 'P-53';

export interface ParameterEntry<T> {
  readonly id: ParameterId;
  /** 記号（05 §3 の表記） */
  readonly symbol: string;
  /** SI 単位。無次元は '—' */
  readonly unit: string;
  /** 値。未決定なら null */
  readonly value: T | null;
  /** 候補範囲（規格の範囲などで単一の値が決まっていない場合） */
  readonly candidateRange?: { readonly min: number; readonly max: number };
  readonly confidence: Confidence;
  /** 出典・備考（一次情報との照合状況を含む） */
  readonly source: string;
  /** 適用条件 */
  readonly applicability?: string;
}

/** 転がり移行・停止の閾値（P-19）。 */
export interface RestThresholds {
  /** v_rest m/s */
  readonly rest: number;
  /** v_stop m/s */
  readonly stopSpeed: number;
  /** ω_stop rad/s */
  readonly stopSpin: number;
}

/** 部位の角度 β_0 rad（P-52、05 §6.17.5）。+z_b（甲）から +y_b（内側）へ。 */
export interface FootPartAngles {
  readonly instep: number;
  readonly inside: number;
  readonly outside: number;
}

/** 05 §10.2 のパラメータ一覧。キーは用途、id は表の ID。 */
export interface ParameterSet {
  readonly ballMass: ParameterEntry<number>; // P-01
  readonly ballRadius: ParameterEntry<number>; // P-02
  readonly ballInertiaCoefficient: ParameterEntry<number>; // P-03
  readonly footMass: ParameterEntry<number>; // P-04
  readonly footInertiaBody: ParameterEntry<Mat3>; // P-05（P-04・P-06 から計算）
  readonly footDimensions: ParameterEntry<Vec3>; // P-06
  readonly restitution: ParameterEntry<number>; // P-07
  readonly friction: ParameterEntry<number>; // P-08
  readonly gravity: ParameterEntry<number>; // P-09
  readonly airDensity: ParameterEntry<number>; // P-10
  readonly airViscosity: ParameterEntry<number>; // P-11
  readonly dragCoefficient: ParameterEntry<number | ReynoldsSpinCoefficientTable>; // P-12（定数、または (Re, S) の表、05 §7.9）
  readonly liftCoefficient: ParameterEntry<number | SpinCoefficientTable | ReynoldsSpinCoefficientTable>; // P-13（定数、S の折れ線（05 §7.4）、または (Re, S) の表（05 §7.9））
  readonly spinDecayLinear: ParameterEntry<number>; // P-14
  readonly groundRestitution: ParameterEntry<number>; // P-15
  readonly groundFriction: ParameterEntry<number>; // P-16
  readonly rollingResistance: ParameterEntry<number>; // P-17
  readonly timeStep: ParameterEntry<number>; // P-18
  readonly restThresholds: ParameterEntry<RestThresholds>; // P-19
  readonly wind: ParameterEntry<Vec3>; // P-20
  readonly magnusThreshold: ParameterEntry<number>; // P-21
  readonly torqueCoefficient: ParameterEntry<number>; // P-22
  readonly zeroSpeedThreshold: ParameterEntry<number>; // P-23
  readonly zeroSpinThreshold: ParameterEntry<number>; // P-24
  readonly tangentialSpeedThreshold: ParameterEntry<number>; // P-25
  readonly rollReferenceThreshold: ParameterEntry<number>; // P-26
  readonly verticalLaunchThreshold: ParameterEntry<number>; // P-27
  readonly diagnosticRelativeTolerance: ParameterEntry<number>; // P-28
  readonly spinFrictionLength: ParameterEntry<number>; // P-29
  // 有限時間の点接触（05 §6.14）だけで使う
  readonly ballGaugePressure: ParameterEntry<number>; // P-30
  readonly ballDamping: ParameterEntry<number>; // P-31
  readonly frictionRegularizationSpeed: ParameterEntry<number>; // P-32
  readonly contactTimeStep: ParameterEntry<number>; // P-33
  // 脚のモデル（05 §6.15）だけで使う
  readonly shankMass: ParameterEntry<number>; // P-34
  readonly shankLength: ParameterEntry<number>; // P-35
  readonly shankCenterOfMassRatio: ParameterEntry<number>; // P-36
  readonly shankGyrationRatios: ParameterEntry<Vec3>; // P-37 (ρ_x, ρ_y, ρ_z)
  readonly ankleInFoot: ParameterEntry<Vec3>; // P-38
  readonly anklePlantarflexion: ParameterEntry<number>; // P-39
  readonly ankleRotationalStiffness: ParameterEntry<number>; // P-40
  readonly ankleRotationalDamping: ParameterEntry<number>; // P-41
  readonly jointPenaltyStiffness: ParameterEntry<number>; // P-42
  readonly jointPenaltyDamping: ParameterEntry<number>; // P-43
  readonly jointGapThreshold: ParameterEntry<number>; // P-44
  readonly footSurfaceRadius: ParameterEntry<number>; // P-45（面接触の足の面 'sphere' の R_f、05 §6.16）
  // 実測にもとづく足の形（面接触の足の面 'foot'、05 §6.17）だけで使う
  readonly footShapeVertices: ParameterEntry<readonly Vec3[]>; // P-46
  readonly footShapeRounding: ParameterEntry<number>; // P-47
  readonly bootThickness: ParameterEntry<number>; // P-48
  readonly overlapAzimuths: ParameterEntry<number>; // P-51
  readonly footPartAngles: ParameterEntry<FootPartAngles>; // P-52
  readonly footShapeTimeStep: ParameterEntry<number>; // P-53（P-33 の代わりに使う Δt_c）
}
