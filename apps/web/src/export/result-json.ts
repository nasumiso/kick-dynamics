// 結果の出力（T1.5-06、FR-20・AC-14）。形式は JSON 1 ファイル（OQ-19 の決定、2026-10-20）。
// 入力・パラメータ（値・単位・確からしさ・出典）・設定・モデルの版・結果（衝突・測定値・警告・軌道の全サンプル）を
// Core の内部単位（SI）のまま出力する。出力した入力・パラメータ・設定で Core を再実行すると同じ結果が得られる（NFR-05・NFR-06）。
// 版 2（P2-D1、04 §6、ADR-0006）：接触モデル contactModel と、有限時間の接触の結果 contact（時間履歴を含む）を加えた。
// 瞬間衝突では contact が null、有限時間の接触では impact が null。
// 版 3（P3-D1、04 §6、ADR-0006）：contactModel の値 'area' と、面接触の結果 contact.area・時間履歴 contact.history.area を加えた。
// 版 4（FB-B2、04 §6、ADR-0006）：面接触の履歴に projectedArea・overlapVolume、結果に最大の射影面積などを加えた。足の形（'foot'）では contactRadius が null。
import type {
  AreaHistory, ContactHistory, ContactModel, ContactResult, FlightEvent, ImpactResult, KickInput, KickMetrics, KickSimulationResult,
  KickWarning, LegHistory, ParameterSet, SimulationSettings,
} from '@kick-dynamics/physics-core';

/** 出力の形式の名前と版（暫定）。形式を変えたら版を上げる。 */
export const RESULT_SCHEMA = 'kickdynamics-result';
export const RESULT_SCHEMA_VERSION = 4;

/** 型付き配列の列を数値の配列にした形（JSON の中の時間履歴）。 */
type NumberColumns<T> = { readonly [K in keyof T]: T[K] extends Float64Array ? number[] : T[K] extends Float64Array | null ? number[] | null : never };

/** 脚の時間履歴（LegHistory の各列を数値の配列にしたもの）。 */
export type LegHistoryJson = NumberColumns<LegHistory>;

/** 接触の時間履歴（ContactHistory の各列を数値の配列にし、サンプル数を加えたもの）。単位・並びは ContactHistory と同じ。 */
export type ContactHistoryJson = NumberColumns<Omit<ContactHistory, 'leg' | 'area'>> & {
  /** サンプル数 N */
  readonly sampleCount: number;
  readonly leg: LegHistoryJson | null;
  /** 面接触の列（05 §6.16.7、'compliant' では null） */
  readonly area: NumberColumns<AreaHistory> | null;
};

export type ContactResultJson = Omit<ContactResult, 'history'> & { readonly history: ContactHistoryJson };

export interface ResultFile {
  readonly schema: typeof RESULT_SCHEMA;
  readonly schemaVersion: typeof RESULT_SCHEMA_VERSION;
  /** 出力した日時（ISO 8601）。計算には使わない */
  readonly exportedAt: string;
  readonly units: 'SI';
  readonly modelVersion: string;
  readonly input: KickInput;
  readonly parameters: ParameterSet;
  readonly settings: SimulationSettings;
  readonly result: {
    readonly contactModel: ContactModel;
    /** 瞬間衝突の結果（有限時間の接触では null） */
    readonly impact: ImpactResult | null;
    /** 有限時間の接触の結果と時間履歴（瞬間衝突では null） */
    readonly contact: ContactResultJson | null;
    readonly metrics: KickMetrics;
    readonly warnings: readonly KickWarning[];
    readonly trajectory: {
      /** サンプル数 N */
      readonly sampleCount: number;
      /** s、N */
      readonly time: number[];
      /** m、3N（x, y, z の順に並べる） */
      readonly position: number[];
      /** m/s、3N */
      readonly linearVelocity: number[];
      /** 4N、[x, y, z, w] */
      readonly orientation: number[];
      /** rad/s、3N */
      readonly angularVelocity: number[];
      readonly events: readonly FlightEvent[];
    };
  };
}

/** 型付き配列の列をすべて数値の配列にする（列の名前は変えない）。その計算にない列（null）は null のまま残す。 */
function columns<T extends object>(source: T): NumberColumns<T> {
  const out: Record<string, number[] | null> = {};
  for (const [key, value] of Object.entries(source)) {
    if (value instanceof Float64Array) out[key] = Array.from(value);
    else if (value === null) out[key] = null;
  }
  return out as NumberColumns<T>;
}

function contactToJson(contact: ContactResult): ContactResultJson {
  const { history, ...rest } = contact;
  const { leg, area, ...main } = history;
  return {
    ...rest,
    history: { sampleCount: history.time.length, ...columns(main), leg: leg ? columns(leg) : null, area: area ? columns(area) : null },
  };
}

/** 結果をファイルの形にする。 */
export function toResultFile(result: KickSimulationResult, exportedAt: Date): ResultFile {
  const t = result.trajectory;
  return {
    schema: RESULT_SCHEMA,
    schemaVersion: RESULT_SCHEMA_VERSION,
    exportedAt: exportedAt.toISOString(),
    units: 'SI',
    modelVersion: result.modelVersion,
    input: result.input,
    parameters: result.parameters,
    settings: result.settings,
    result: {
      contactModel: result.contactModel,
      impact: result.impact,
      contact: result.contact ? contactToJson(result.contact) : null,
      metrics: result.metrics,
      warnings: result.warnings,
      trajectory: {
        sampleCount: t.time.length,
        time: Array.from(t.time),
        position: Array.from(t.position),
        linearVelocity: Array.from(t.linearVelocity),
        orientation: Array.from(t.orientation),
        angularVelocity: Array.from(t.angularVelocity),
        events: t.events,
      },
    },
  };
}

export function toResultJson(result: KickSimulationResult, exportedAt: Date): string {
  return JSON.stringify(toResultFile(result, exportedAt), null, 2);
}

/** 出力のファイル名（例：kick-20261020-043512.json、ローカル時刻）。 */
export function resultFileName(exportedAt: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  const d = exportedAt;
  return `kick-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.json`;
}

/** ブラウザでファイルとして保存する。 */
export function downloadResult(result: KickSimulationResult): void {
  const now = new Date();
  const blob = new Blob([toResultJson(result, now)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = resultFileName(now);
  link.click();
  URL.revokeObjectURL(url);
}
