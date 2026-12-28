// T1.5-04：測定値と衝突診断の表示行（AC-09 の表示単位の変換、AC-12 の診断の表示）。
// 期待値は換算の定義（1 m/s = 3.6 km/h、1 rad = 180/π°、1 rad/s = 60/2π rpm）から直接求める。値そのものは Core が計算する（VER-S03）。
import type { KickMetrics } from '@kick-dynamics/physics-core';
import { describe, expect, it } from 'vitest';
import { INITIAL_KICK_STATE } from '../../src/kick/kick-state';
import { DEFAULT_PARAMETER_SET } from '../../src/params/default-parameter-set';
import { contactRows, diagnosticsRows, metricsRows, WARNING_LABELS, type ResultRow } from '../../src/simulation/result-rows';
import { IMPULSE_SIMULATION_SETTINGS, describeKickError, runKick } from '../../src/simulation/run-kick';
import { withContactModel } from '../../src/ui/settings-panel';

const byKey = (rows: ResultRow[]) => new Map(rows.map((r) => [r.key, r]));

const metrics: KickMetrics = {
  launchSpeed: 25, launchAngle: Math.PI / 12, launchDirection: -Math.PI / 36, spinRate: 20 * Math.PI,
  spinComponents: { gyro: 0, back: 10 * Math.PI, side: -2 * Math.PI },
  maxHeight: 3.25, flightTime: 1.5, landingPoint: [30, -1.2], carry: 30.02, lateralDeviation: -1.2, totalDistance: null,
};

describe('metrics rows (AC-09)', () => {
  const rows = byKey(metricsRows(metrics));

  it('shows display units together with the SI values', () => {
    expect(rows.get('launchSpeed')).toMatchObject({ display: '90.0 km/h', si: '25.000 m/s' });
    expect(rows.get('launchAngle')).toMatchObject({ display: '15.0°', si: '0.2618 rad' });
    expect(rows.get('launchDirection')).toMatchObject({ display: '-5.0°' });
    expect(rows.get('spinRate')).toMatchObject({ display: '600 rpm', si: '62.83 rad/s' });
    expect(rows.get('spinBack')).toMatchObject({ display: '300 rpm' });
    expect(rows.get('spinSide')).toMatchObject({ display: '-60 rpm' });
    expect(rows.get('carry')).toMatchObject({ display: '30.02 m', si: '30.0200 m' });
    expect(rows.get('landingPoint')).toMatchObject({ display: '(30.00, -1.20) m' });
  });

  it('shows missing values as not available, with the reason', () => {
    expect(rows.get('totalDistance')!.display).toBe('なし（停止しなかった）');
    const none = byKey(metricsRows({ ...metrics, spinComponents: null, flightTime: null, landingPoint: null, carry: null, lateralDeviation: null }));
    expect(none.get('spinBack')!.display).toContain('定義不能');
    expect(none.get('flightTime')!.display).toBe('なし（接地なし）');
    expect(none.get('carry')!.display).toBe('なし（接地なし）');
  });
});

describe('impact diagnostics rows (AC-12)', () => {
  it('shows the impulse, stick/slide, energies, momenta, foot after the impact and warnings', () => {
    const outcome = runKick(INITIAL_KICK_STATE, DEFAULT_PARAMETER_SET, IMPULSE_SIMULATION_SETTINGS);
    if (!outcome.ok) throw new Error(outcome.reason);
    const { impact, warnings } = outcome.result;
    const rows = byKey(diagnosticsRows(impact!, warnings));
    expect(rows.get('impulse')!.display).toBe(`${Math.hypot(...impact!.impulse).toFixed(3)} N·s`);
    expect(['固着', '滑り', '離反（衝撃なし）']).toContain(rows.get('regime')!.display);
    expect(rows.get('regime')!.si).toBe(impact!.regime);
    expect(rows.get('ballEnergy')!.display).toContain('→');
    expect(rows.has('angularMomentum')).toBe(true); // 有限質量の足
    expect(rows.get('warnings')!.display).toBe(warnings.length === 0 ? 'なし' : warnings.map((w) => WARNING_LABELS[w.code]).join('／'));
  });

  it('does not show system momenta for the kinematic (infinite-mass) foot', () => {
    const outcome = runKick({ ...INITIAL_KICK_STATE, footModel: 'kinematic-wall' }, DEFAULT_PARAMETER_SET, IMPULSE_SIMULATION_SETTINGS);
    if (!outcome.ok) throw new Error(outcome.reason);
    const rows = byKey(diagnosticsRows(outcome.result.impact!, []));
    expect(rows.get('momentum')!.display).toBe('無限質量の足では定義しない');
    expect(rows.has('angularMomentum')).toBe(false);
  });

  it('labels ΔT by its meaning for each foot model (05 §6.11)', () => {
    const label = (state: typeof INITIAL_KICK_STATE): string => {
      const outcome = runKick(state, DEFAULT_PARAMETER_SET, IMPULSE_SIMULATION_SETTINGS);
      if (!outcome.ok) throw new Error(outcome.reason);
      return byKey(diagnosticsRows(outcome.result.impact!, [])).get('energyChange')!.label;
    };
    expect(label(INITIAL_KICK_STATE)).toContain('足とボールの合計');
    expect(label({ ...INITIAL_KICK_STATE, footModel: 'kinematic-wall' })).toContain('足とともに並進する系');
    expect(label({ ...INITIAL_KICK_STATE, footModel: 'kinematic-wall', footAngularVelocity: [0, 0, 5] })).toContain('解釈はない');
  });

  it('lists warnings by their labels', () => {
    const outcome = runKick(INITIAL_KICK_STATE, DEFAULT_PARAMETER_SET, IMPULSE_SIMULATION_SETTINGS);
    if (!outcome.ok) throw new Error(outcome.reason);
    const rows = byKey(diagnosticsRows(outcome.result.impact!, [{ stage: 'impact', code: 'energy-increase' }]));
    expect(rows.get('warnings')).toMatchObject({ display: WARNING_LABELS['energy-increase'], si: 'energy-increase' });
  });
});

describe('finite-time contact diagnostics rows (P2-D1)', () => {
  const run = (legModel: 'none' | 'free-knee', state = INITIAL_KICK_STATE) => {
    const outcome = runKick(state, DEFAULT_PARAMETER_SET, withContactModel(IMPULSE_SIMULATION_SETTINGS, 'compliant', legModel));
    if (!outcome.ok) throw new Error(outcome.reason);
    return outcome.result;
  };

  it('shows the contact time, the approach (not as deformation), the peak force, e* and the energy balance', () => {
    const result = run('none');
    const contact = result.contact!;
    const rows = byKey(contactRows(contact, result.warnings));
    expect(rows.get('contactDuration')!.display).toBe(`${(contact.duration * 1000).toFixed(2)} ms`);
    const approach = rows.get('maxApproach')!;
    expect(approach.label).toContain('接近量');
    expect(approach.label).toContain('変形ではない');
    expect(approach.display.startsWith(`${(contact.maxApproach * 1000).toFixed(1)} mm`)).toBe(true);
    expect(rows.get('peakNormalForce')!.si.startsWith(`${contact.peakNormalForce.toFixed(2)} N`)).toBe(true);
    expect(rows.get('effectiveRestitution')!.display).toBe(contact.effectiveRestitution.toFixed(3));
    expect(rows.get('kineticEnergy')!.display).toBe(`${contact.energy!.kineticBefore.toFixed(2)} → ${contact.energy!.kineticAfter.toFixed(2)} J`);
    expect(rows.has('maxAnkleRotation')).toBe(false);
    // 既定の入力では ground-push の警告が出る（P2-B4）。表示名で並べる。
    expect(rows.get('warnings')!.display).toContain(WARNING_LABELS['ground-push']);
  });

  it('adds the leg rows when the leg model is used', () => {
    const result = run('free-knee');
    const leg = result.contact!.leg!;
    const rows = byKey(contactRows(result.contact!, result.warnings));
    expect(rows.get('maxAnkleRotation')!.display).toBe(`${(leg.maxAnkleRotation * 180 / Math.PI).toFixed(1)}°`);
    expect(rows.get('kneeDriveWork')!.display).toBe('0.00 J'); // 膝は自由
    expect(rows.get('kineticEnergy')!.label).toContain('下腿を含む');
    // 膝を動かす場合の最大は膝の食い違いを含む（05 §6.15.7）。表示名がそれと矛盾しない。
    expect(rows.get('maxJointGap')!.label).toContain('膝を動かすときは膝を含む');
  });

  it('adds the area rows for the area contact, and says that the force is not cut at the foot face (P3-D1)', () => {
    expect(byKey(contactRows(run('none').contact!, [])).has('maxContactRadius')).toBe(false);
    for (const surface of ['flat', 'sphere'] as const) {
      const outcome = runKick(INITIAL_KICK_STATE, DEFAULT_PARAMETER_SET, withContactModel(IMPULSE_SIMULATION_SETTINGS, 'area', 'free-knee', surface));
      if (!outcome.ok) throw new Error(outcome.reason);
      const contact = outcome.result.contact!;
      const area = contact.area!;
      expect(area.surface).toBe(surface);
      const rows = byKey(contactRows(contact, outcome.result.warnings));
      expect(rows.get('footSurface')!.display).toContain(surface === 'flat' ? '平らな面' : '0.30 m');
      expect(rows.get('maxContactRadius')!.display.startsWith(`${(area.maxContactRadius! * 1000).toFixed(1)} mm`)).toBe(true);
      expect(rows.get('maxContactArea')!.si).toBe(`${(Math.PI * area.maxContactRadius! ** 2).toFixed(5)} m²`);
      expect(rows.get('maxFaceOverhang')!.display).toBe(`${(area.maxFaceOverhang! * 1000).toFixed(1)} mm`);
      expect(rows.get('maxFaceOverhang')!.label).toContain('面を切らずに');
      expect(rows.get('warnings')!.display).toContain(WARNING_LABELS['contact-area-exceeds-face']);
    }
  });

  it('says why the leg model cannot run with the impulse model or the infinite-mass foot', () => {
    const outcome = runKick({ ...INITIAL_KICK_STATE, footModel: 'kinematic-wall' }, DEFAULT_PARAMETER_SET,
      withContactModel(IMPULSE_SIMULATION_SETTINGS, 'compliant', 'free-knee'));
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.error.code).toBe('invalid-setting');
    expect(outcome.reason).toContain('有限質量の足');
    expect(describeKickError({ code: 'contact-off-face', message: 'm' })).toContain('接触面の外');
  });
});

describe('contact model settings (P2-D1)', () => {
  it('keeps the default settings unchanged for the impulse model, and adds T_c and the leg model for the compliant model', () => {
    expect(withContactModel(IMPULSE_SIMULATION_SETTINGS, 'impulse', 'free-knee')).toEqual(IMPULSE_SIMULATION_SETTINGS);
    expect(IMPULSE_SIMULATION_SETTINGS.contactModel).toBeUndefined(); // 瞬間衝突の設定は contactModel を持たない（Core の既定）
    const compliant = withContactModel(IMPULSE_SIMULATION_SETTINGS, 'compliant', 'none');
    expect(compliant).toEqual({ ...IMPULSE_SIMULATION_SETTINGS, contactModel: 'compliant', contactMaxTime: 0.05 });
    const leg = withContactModel(compliant, 'compliant', 'driven-knee');
    expect(leg.legModel).toBe('driven-knee');
    expect(withContactModel(leg, 'impulse', 'none')).toEqual(IMPULSE_SIMULATION_SETTINGS);
  });

  it('adds the foot surface only for the area contact, and removes it when another model is chosen (P3-D1)', () => {
    const area = withContactModel(IMPULSE_SIMULATION_SETTINGS, 'area', 'free-knee', 'sphere');
    expect(area).toEqual({ ...IMPULSE_SIMULATION_SETTINGS, contactModel: 'area', contactMaxTime: 0.05, legModel: 'free-knee', footSurface: 'sphere' });
    expect(withContactModel(area, 'area', 'free-knee').footSurface).toBe('flat');
    // 足の面の形の選択が残っていても、面接触以外の設定には入れない（Core が invalid-setting にするため）。
    expect(withContactModel(area, 'compliant', 'none', 'sphere')).toEqual({ ...IMPULSE_SIMULATION_SETTINGS, contactModel: 'compliant', contactMaxTime: 0.05 });
    expect(withContactModel(area, 'impulse', 'none', 'sphere')).toEqual(IMPULSE_SIMULATION_SETTINGS);
  });
});
