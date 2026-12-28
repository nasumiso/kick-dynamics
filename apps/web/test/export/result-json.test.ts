// T1.5-06：結果の出力（AC-14）。出力した JSON を読み戻し、その入力・パラメータ・設定で Core を再実行すると、
// 同じ結果（軌道の全配列がビット単位で一致、衝突・測定値・警告も一致）になること（往復テスト、VER-S01）。
// 版 2（P2-D1）：有限時間の接触（脚なし・脚あり）でも、接触の結果と時間履歴の全列が一致すること。
// 版 3（P3-D1）：面接触（平らな面・丸い面）でも、面接触の列を含めて一致すること。
import { simulateKick, type KickInput, type ParameterSet, type SimulationSettings } from '@kick-dynamics/physics-core';
import { describe, expect, it } from 'vitest';
import { RESULT_SCHEMA, RESULT_SCHEMA_VERSION, resultFileName, toResultJson, type ResultFile } from '../../src/export/result-json';
import { INITIAL_KICK_STATE } from '../../src/kick/kick-state';
import { DEFAULT_PARAMETER_SET } from '../../src/params/default-parameter-set';
import { degToRad } from '../../src/units/units';
import { IMPULSE_SIMULATION_SETTINGS, runKick } from '../../src/simulation/run-kick';
import { withContactModel } from '../../src/ui/settings-panel';

const states = [
  INITIAL_KICK_STATE,
  { ...INITIAL_KICK_STATE, contactDirection: [-0.9, -0.3, 0.3] as const, footElevation: degToRad(25), footAngularVelocity: [0, 3, 0] as const },
  { ...INITIAL_KICK_STATE, footModel: 'kinematic-wall' as const },
  // 数値欄に "-0" を入力した場合（PR #18 のレビュー）：Core に渡す前に −0 を +0 にするので、JSON で往復しても同じ計算になる。
  {
    ...INITIAL_KICK_STATE, footAzimuth: -0, footElevation: -0, footRoll: -0,
    footContactLocation: [-0, -0] as const, footAngularVelocity: [-0, -0, -0] as const, contactDirection: [-1, -0, -0] as const,
  },
];

const COMPLIANT = withContactModel(IMPULSE_SIMULATION_SETTINGS, 'compliant', 'none');
const cases: Array<[string, (typeof states)[number], SimulationSettings]> = [
  ...states.map((state, i): [string, (typeof states)[number], SimulationSettings] => [`impulse, case ${i + 1}`, state, IMPULSE_SIMULATION_SETTINGS]),
  ['compliant, no leg', states[1]!, COMPLIANT],
  ['compliant, kinematic wall', states[2]!, COMPLIANT],
  ['compliant, free knee', INITIAL_KICK_STATE, withContactModel(IMPULSE_SIMULATION_SETTINGS, 'compliant', 'free-knee')],
  ['compliant, driven knee', INITIAL_KICK_STATE, withContactModel(IMPULSE_SIMULATION_SETTINGS, 'compliant', 'driven-knee')],
  ['area, flat, no leg', states[1]!, withContactModel(IMPULSE_SIMULATION_SETTINGS, 'area', 'none')],
  ['area, sphere, free knee', { ...INITIAL_KICK_STATE, footContactLocation: [0.02, -0.01] as const }, withContactModel(IMPULSE_SIMULATION_SETTINGS, 'area', 'free-knee', 'sphere')],
];

describe('result file (AC-14)', () => {
  for (const [name, state, settings] of cases) {
    it(`reproduces the same result when Core is run again from the exported input, parameters and settings (${name})`, () => {
      const outcome = runKick(state, DEFAULT_PARAMETER_SET, settings);
      if (!outcome.ok) throw new Error(outcome.reason);
      const original = outcome.result;
      const file = JSON.parse(toResultJson(original, new Date('2026-10-20T04:35:12Z'))) as ResultFile;
      expect(file.schema).toBe(RESULT_SCHEMA);
      expect(file.schemaVersion).toBe(RESULT_SCHEMA_VERSION);
      expect(file.units).toBe('SI');
      expect(file.modelVersion).toBe(original.modelVersion);
      // 入力は −0 を含まないため、JSON で往復しても元の入力と同一になる。
      expect(file.input).toEqual(original.input);
      expect([...original.input.contactDirection, ...original.input.footAngularVelocity, ...original.input.footContactLocation,
        ...original.input.footContactPointVelocity, original.input.footRollAboutNormal].some((x) => Object.is(x, -0))).toBe(false);
      expect(file.parameters.ballRadius.confidence).toBe('provisional'); // 確からしさ・出典も出力される
      expect(file.parameters.dragCoefficient.source).toContain('Asai'); // メタデータ（出典）が出力に含まれる（P-12 の出典は A1 で置き換え）

      const rerun = simulateKick(file.input as KickInput, file.parameters as ParameterSet, file.settings as SimulationSettings);
      if (!rerun.ok) throw new Error(rerun.error.message);
      const t = rerun.value.trajectory;
      expect(file.result.trajectory.sampleCount).toBe(t.time.length);
      expect(Float64Array.from(file.result.trajectory.time)).toEqual(t.time);
      expect(Float64Array.from(file.result.trajectory.position)).toEqual(t.position);
      expect(Float64Array.from(file.result.trajectory.linearVelocity)).toEqual(t.linearVelocity);
      expect(Float64Array.from(file.result.trajectory.orientation)).toEqual(t.orientation);
      expect(Float64Array.from(file.result.trajectory.angularVelocity)).toEqual(t.angularVelocity);
      expect(file.result.trajectory.events).toEqual(t.events);
      expect(file.result.impact).toEqual(JSON.parse(JSON.stringify(rerun.value.impact)));
      expect(file.result.metrics).toEqual(JSON.parse(JSON.stringify(rerun.value.metrics)));
      expect(file.result.warnings).toEqual(rerun.value.warnings);
      expect(file.result.contactModel).toBe(rerun.value.contactModel);
      // 版 2：瞬間衝突なら contact が null、有限時間の接触なら impact が null（利用側が見分けられる）。
      const contact = rerun.value.contact;
      if (contact === null) {
        expect(file.result.contact).toBeNull();
        expect(file.result.impact).not.toBeNull();
        return;
      }
      expect(file.result.impact).toBeNull();
      const json = file.result.contact!;
      const { history, ...scalars } = contact;
      const { history: jsonHistory, ...jsonScalars } = json;
      expect(jsonScalars).toEqual(JSON.parse(JSON.stringify(scalars)));
      expect(jsonHistory.sampleCount).toBe(history.time.length);
      // 履歴には −0 が出うる（接線力の成分など）。JSON は −0 を 0 として書くため（ADR-0006）、−0 を +0 にして比べる。
      // それ以外はビット単位で一致する。
      const plusZero = (column: Float64Array): Float64Array => column.map((x) => x + 0);
      const { leg, area, ...columns } = history;
      for (const [key, column] of Object.entries(columns)) {
        expect(Float64Array.from((jsonHistory as unknown as Record<string, number[]>)[key]!), key).toEqual(plusZero(column));
      }
      expect(jsonHistory.leg === null).toBe(leg === null);
      expect(jsonHistory.area === null).toBe(area === null);
      if (leg && jsonHistory.leg) {
        for (const [key, column] of Object.entries(leg)) {
          expect(Float64Array.from((jsonHistory.leg as unknown as Record<string, number[]>)[key]!), `leg.${key}`).toEqual(plusZero(column));
        }
      }
      if (area && jsonHistory.area) {
        for (const [key, column] of Object.entries(area)) {
          expect(Float64Array.from((jsonHistory.area as unknown as Record<string, number[]>)[key]!), `area.${key}`).toEqual(plusZero(column));
        }
      }
    });
  }

  it('writes every column of the contact history, including the leg and area columns (schema version 3)', () => {
    const outcome = runKick(INITIAL_KICK_STATE, DEFAULT_PARAMETER_SET, withContactModel(IMPULSE_SIMULATION_SETTINGS, 'area', 'free-knee'));
    if (!outcome.ok) throw new Error(outcome.reason);
    const file = JSON.parse(toResultJson(outcome.result, new Date(0))) as ResultFile;
    expect(file.schemaVersion).toBe(4);
    const history = outcome.result.contact!.history;
    expect(Object.keys(file.result.contact!.history).sort()).toEqual([...Object.keys(history), 'sampleCount'].sort());
    expect(Object.keys(file.result.contact!.history.leg!).sort()).toEqual(Object.keys(history.leg!).sort());
    expect(Object.keys(file.result.contact!.history.area!).sort()).toEqual(Object.keys(history.area!).sort());
  });

  it('writes the columns that do not exist for the measured foot shape as null, and reruns to the same contact (schema version 4)', () => {
    const settings: SimulationSettings = { ...withContactModel(IMPULSE_SIMULATION_SETTINGS, 'area', 'none'), footSurface: 'foot' };
    const base = runKick(INITIAL_KICK_STATE, DEFAULT_PARAMETER_SET, IMPULSE_SIMULATION_SETTINGS);
    if (!base.ok) throw new Error(base.reason);
    // Lab ではまだ部位を選べないので（FB-D1）、Core を直接呼ぶ
    const outcome = simulateKick({ ...base.result.input, footPart: { side: 'instep', along: 0, around: 0 } }, DEFAULT_PARAMETER_SET, settings);
    if (!outcome.ok) throw new Error(outcome.error.message);
    const file = JSON.parse(toResultJson(outcome.value, new Date(0))) as ResultFile;
    const area = outcome.value.contact!.history.area!;
    const json = file.result.contact!.history.area!;
    expect(Object.keys(json).sort()).toEqual(Object.keys(area).sort());
    expect(json.contactRadius).toBeNull();
    expect(json.projectedArea).toEqual(Array.from(area.projectedArea));
    expect(file.result.contact!.area!.maxContactRadius).toBeNull();
    const rerun = simulateKick(file.input, file.parameters, file.settings);
    if (!rerun.ok) throw new Error(rerun.error.message);
    expect(rerun.value.contact).toEqual(outcome.value.contact);
  });

  it('names the file after the export time', () => {
    expect(resultFileName(new Date(2026, 9, 20, 4, 35, 12))).toBe('kick-20261020-043512.json');
  });
});
