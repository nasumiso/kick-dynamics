// T1.5-01：simulateKick パイプライン。VER-S01（決定性）、VER-S02（段階間の受け渡し）と、入口の検証（05 §10.3）。
// 未決定のパラメータには、テスト用の任意の値を与える（Core の既定値でも 05 §10.2 の採用値でもない）。
import { describe, expect, it } from 'vitest';
import { boxInertia } from '../../src/bodies/dynamics';
import { buildImpactSetup } from '../../src/contact/setup';
import { solveImpact } from '../../src/contact/solver';
import type { FootSide, KickInput } from '../../src/contact/types';
import { stateAt, type Trajectory } from '../../src/flight/trajectory';
import type { Vec3 } from '../../src/math/vec3';
import type { ParameterEntry, ParameterId, ParameterSet } from '../../src/params/parameter-set';
import { ACCEPTED_RANGES } from '../../src/pipeline/ranges';
import { simulateKick, type SimulationSettings } from '../../src/pipeline/simulate-kick';

function entry<T>(id: ParameterId, value: T | null): ParameterEntry<T> {
  return { id, symbol: id, unit: '—', value, confidence: value === null ? 'undetermined' : 'provisional', source: 'テスト用の任意の値' };
}

const FOOT_DIMENSIONS: Vec3 = [0.26, 0.1, 0.08];

/** 足の形の頂点（05 §10.2 の P-46） */
const FOOT_VERTICES: readonly Vec3[] = [[-0.025, 0.017, 0.022], [-0.011, 0.031, -0.017], [-0.011, -0.032, -0.017], [0.096, 0.028, 0.022], [0.096, -0.032, 0.022]];

const parameters: ParameterSet = {
  ballMass: entry('P-01', 0.43),
  ballRadius: entry('P-02', 0.11),
  ballInertiaCoefficient: entry('P-03', 2 / 3),
  footMass: entry('P-04', 1.2),
  footInertiaBody: entry('P-05', boxInertia(1.2, FOOT_DIMENSIONS)),
  footDimensions: entry('P-06', FOOT_DIMENSIONS),
  restitution: entry('P-07', 0.5),
  friction: entry('P-08', 0.5),
  gravity: entry('P-09', 9.80665),
  airDensity: entry('P-10', 1.225),
  airViscosity: entry<number>('P-11', null),
  dragCoefficient: entry('P-12', 0.25),
  liftCoefficient: entry('P-13', 0.2),
  spinDecayLinear: entry('P-14', 1e-4),
  groundRestitution: entry('P-15', 0.6),
  groundFriction: entry('P-16', 0.6),
  rollingResistance: entry('P-17', 0.02),
  timeStep: entry('P-18', 0.005),
  restThresholds: entry('P-19', { rest: 0.2, stopSpeed: 0.05, stopSpin: 0.5 }),
  wind: entry<Vec3>('P-20', [0, 0, 0]),
  magnusThreshold: entry('P-21', 1e-9),
  torqueCoefficient: entry('P-22', 0.01),
  zeroSpeedThreshold: entry('P-23', 1e-6),
  zeroSpinThreshold: entry('P-24', 1e-6),
  tangentialSpeedThreshold: entry('P-25', 1e-9),
  rollReferenceThreshold: entry('P-26', 1e-6),
  verticalLaunchThreshold: entry('P-27', 1e-6),
  diagnosticRelativeTolerance: entry('P-28', 1e-9),
  spinFrictionLength: entry('P-29', 0.01),
  ballGaugePressure: entry('P-30', 88260),
  ballDamping: entry('P-31', 25.5),
  frictionRegularizationSpeed: entry('P-32', 0.1),
  contactTimeStep: entry('P-33', 1e-6),
  shankMass: entry('P-34', 3.16),
  shankLength: entry('P-35', 0.434),
  shankCenterOfMassRatio: entry('P-36', 0.4459),
  shankGyrationRatios: entry<Vec3>('P-37', [0.249, 0.255, 0.103]),
  ankleInFoot: entry<Vec3>('P-38', [-0.08, 0, 0.04]),
  anklePlantarflexion: entry('P-39', Math.PI / 3),
  ankleRotationalStiffness: entry('P-40', 200),
  ankleRotationalDamping: entry('P-41', 0),
  jointPenaltyStiffness: entry('P-42', 1e8),
  jointPenaltyDamping: entry('P-43', 2e4),
  jointGapThreshold: entry('P-44', 1e-3),
  footSurfaceRadius: entry('P-45', 0.3),
  footShapeVertices: entry<readonly Vec3[]>('P-46', FOOT_VERTICES),
  footShapeRounding: entry('P-47', 0.016),
  bootThickness: entry('P-48', 0.002),
  overlapAzimuths: entry('P-51', 32),
  footPartAngles: entry('P-52', { instep: 0, inside: (80 * Math.PI) / 180, outside: -Math.PI / 3 }),
  footShapeTimeStep: entry('P-53', 2e-5),
};

/** ボールの後ろ下から、前方やや上へ蹴る入力。 */
const input: KickInput = {
  contactDirection: [-1, -0.3, 0.1],
  footRollAboutNormal: -Math.PI / 2,
  footContactLocation: [0.02, 0.01],
  footContactPointVelocity: [20, 4, -1],
  footAngularVelocity: [0, 0, 5],
  footModel: 'finite-mass',
};

const EVENT_TIME_TOLERANCE = 1e-9; // δ_t（仮置き、06 §3 の TOL-C）

const settings: SimulationSettings = {
  maxTime: 10,
  eventTimeTolerance: EVENT_TIME_TOLERANCE,
  forces: { gravity: true, drag: true, magnus: true, spinDecay: 'linear' },
  ground: 'bounce-and-roll',
};

function withValue<K extends keyof ParameterSet>(key: K, value: ParameterSet[K]['value']): ParameterSet {
  return { ...parameters, [key]: { ...parameters[key], value } };
}

function run(i: KickInput = input, p: ParameterSet = parameters, s: SimulationSettings = settings) {
  const result = simulateKick(i, p, s);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function expectSameArray(a: Float64Array, b: Float64Array): void {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) expect.fail(`element ${i} differs: ${a[i]} vs ${b[i]}`);
  }
}

function expectSameTrajectory(a: Trajectory, b: Trajectory): void {
  expectSameArray(a.time, b.time);
  expectSameArray(a.position, b.position);
  expectSameArray(a.linearVelocity, b.linearVelocity);
  expectSameArray(a.orientation, b.orientation);
  expectSameArray(a.angularVelocity, b.angularVelocity);
  expect(a.events).toEqual(b.events);
}

describe('simulateKick', () => {
  it('VER-S01: returns bit-identical results for the same input in the same environment', () => {
    for (const ground of ['stop-at-first-contact', 'bounce-and-roll'] as const) {
      const a = run(input, parameters, { ...settings, ground });
      const b = run(input, parameters, { ...settings, ground });
      expectSameTrajectory(a.trajectory, b.trajectory);
      expect(a.impact).toEqual(b.impact);
      expect(a.metrics).toEqual(b.metrics);
      expect(a.warnings).toEqual(b.warnings);
    }
  });

  it('VER-S02: the first trajectory sample is exactly the ballAfter of the stage API solveImpact', () => {
    const result = run();
    const setup = buildImpactSetup(input, {
      ball: { mass: 0.43, radius: 0.11, inertiaCoefficient: 2 / 3 },
      foot: { mass: 1.2, inertiaBody: boxInertia(1.2, FOOT_DIMENSIONS), shape: { kind: 'box', dimensions: FOOT_DIMENSIONS } },
      rollReferenceThreshold: 1e-6,
    });
    if (!setup.ok) throw new Error(setup.error.message);
    const impact = solveImpact(setup.value, {
      ball: { mass: 0.43, radius: 0.11, inertiaCoefficient: 2 / 3 },
      foot: { mass: 1.2, inertiaBody: boxInertia(1.2, FOOT_DIMENSIONS), shape: { kind: 'box', dimensions: FOOT_DIMENSIONS } },
      restitution: 0.5, friction: 0.5, tangentialSpeedThreshold: 1e-9, diagnosticRelativeTolerance: 1e-9,
    }, 'finite-mass');
    if (!impact.ok) throw new Error(impact.error.message);
    expect(result.impact!).toEqual(impact.value);
    expect(result.trajectory.time[0]).toBe(0);
    expect(stateAt(result.trajectory, 0)).toEqual(result.impact!.ballAfter);
    // 測定値の打ち出しの値も ballAfter から求まる。
    const v = result.impact!.ballAfter.linearVelocity;
    expect(result.metrics.launchSpeed).toBe(Math.hypot(...v));
  });

  it('keeps the input, parameter set (with metadata) and settings in the result', () => {
    const result = run();
    expect(result.input).toBe(input);
    expect(result.parameters).toBe(parameters);
    expect(result.settings).toBe(settings);
    expect(result.modelVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('lands at t = 2 v_y⁺ / g in vacuum when only gravity is on (TOL-C)', () => {
    const vacuum: SimulationSettings = {
      ...settings, forces: { gravity: true, drag: false, magnus: false, spinDecay: 'none' }, ground: 'stop-at-first-contact',
    };
    const result = run(input, parameters, vacuum);
    const vy = result.impact!.ballAfter.linearVelocity[1];
    expect(vy).toBeGreaterThan(0);
    const expected = (2 * vy) / 9.80665;
    const landing = result.metrics.flightTime!;
    expect(landing).toBeGreaterThanOrEqual(expected - 1e-12);
    expect(landing).toBeLessThanOrEqual(expected + EVENT_TIME_TOLERANCE + 1e-12);
    expect(result.trajectory.events.at(-1)?.type).toBe('ground-contact');
  });

  it('bounces, rolls and stops with the ground model', () => {
    // 鉛直軸まわりの回転 ω_y は転がりで減衰しない（05 §8.2）ため、停止を確かめるには x–y 平面内のキックを使う。
    const planar: KickInput = {
      ...input, contactDirection: [-1, -0.3, 0], footContactLocation: [0, 0], footContactPointVelocity: [20, 4, 0], footAngularVelocity: [0, 0, 0],
    };
    const result = run(planar, parameters, { ...settings, maxTime: 120 });
    const types = result.trajectory.events.map((e) => e.type);
    expect(types).toContain('ground-contact');
    expect(types).toContain('roll-start');
    expect(types.at(-1)).toBe('stop');
    expect(result.metrics.totalDistance).not.toBeNull();
  });

  it('passes the impact warnings through without correcting the result', () => {
    const result = run();
    expect(result.warnings).toEqual(result.impact!.diagnostics.warnings.map((code) => ({ stage: 'impact', code })));
  });

  describe('undetermined parameters', () => {
    it('lists every undetermined parameter that the run would use', () => {
      const p = { ...withValue('restitution', null), dragCoefficient: { ...parameters.dragCoefficient, value: null } };
      const result = simulateKick(input, p, settings);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe('invalid-parameter');
      expect(result.error.details?.['missing']).toEqual(['P-07', 'P-12']);
    });

    it('does not require the values of disabled force terms or of the ground model when stopping at the first contact', () => {
      const p: ParameterSet = {
        ...parameters,
        airDensity: { ...parameters.airDensity, value: null },
        dragCoefficient: { ...parameters.dragCoefficient, value: null },
        liftCoefficient: { ...parameters.liftCoefficient, value: null },
        spinDecayLinear: { ...parameters.spinDecayLinear, value: null },
        torqueCoefficient: { ...parameters.torqueCoefficient, value: null },
        groundRestitution: { ...parameters.groundRestitution, value: null },
        groundFriction: { ...parameters.groundFriction, value: null },
        rollingResistance: { ...parameters.rollingResistance, value: null },
        restThresholds: { ...parameters.restThresholds, value: null },
        magnusThreshold: { ...parameters.magnusThreshold, value: null },
        zeroSpeedThreshold: { ...parameters.zeroSpeedThreshold, value: null },
        zeroSpinThreshold: { ...parameters.zeroSpinThreshold, value: null },
      };
      const s: SimulationSettings = {
        ...settings, forces: { gravity: true, drag: false, magnus: false, spinDecay: 'none' }, ground: 'stop-at-first-contact',
      };
      expect(simulateKick(input, p, s).ok).toBe(true);
    });

    it('requires each degeneracy threshold only with its force term (PR #12 review)', () => {
      const cases: Array<[keyof ParameterSet, SimulationSettings['forces'], ParameterId]> = [
        ['magnusThreshold', { gravity: true, drag: false, magnus: true, spinDecay: 'none' }, 'P-21'],
        ['zeroSpeedThreshold', { gravity: true, drag: true, magnus: false, spinDecay: 'none' }, 'P-23'],
        ['zeroSpinThreshold', { gravity: true, drag: false, magnus: false, spinDecay: 'torque-coefficient' }, 'P-24'],
      ];
      for (const [key, forces, id] of cases) {
        const result = simulateKick(input, withValue(key, null), { ...settings, forces });
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.details?.['missing']).toEqual([id]);
      }
    });

    it('treats an undetermined P-27 as undefined spin components instead of an error', () => {
      const result = simulateKick(input, withValue('verticalLaunchThreshold', null), settings);
      if (!result.ok) throw new Error(result.error.message);
      expect(result.value.metrics.spinComponents).toBeNull();
      expect(result.value.metrics.launchSpeed).toBeGreaterThan(0);
    });

    it('requires P-28 and passes it to the impact diagnostics', () => {
      const missing = simulateKick(input, withValue('diagnosticRelativeTolerance', null), settings);
      expect(missing.ok).toBe(false);
      if (!missing.ok) expect(missing.error.details?.['missing']).toEqual(['P-28']);
      const invalid = simulateKick(input, withValue('diagnosticRelativeTolerance', Number.NaN), settings);
      expect(invalid.ok).toBe(false);
      if (!invalid.ok) expect(invalid.error.code).toBe('invalid-parameter');
    });

    it.each<[keyof ParameterSet, number]>([
      ['magnusThreshold', Number.NaN], ['zeroSpeedThreshold', -1e-6], ['zeroSpinThreshold', Number.POSITIVE_INFINITY],
      ['verticalLaunchThreshold', Number.NaN],
    ])('rejects %s = %s as invalid-parameter (PR #12 review)', (key, value) => {
      const s: SimulationSettings = { ...settings, forces: { ...settings.forces, spinDecay: 'torque-coefficient' } };
      const result = simulateKick(input, withValue(key, value), s);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('invalid-parameter');
    });

    it('does not require the foot mass and inertia for the kinematic wall (PR #12 review)', () => {
      const p: ParameterSet = {
        ...parameters,
        footMass: { ...parameters.footMass, value: null },
        footInertiaBody: { ...parameters.footInertiaBody, value: null },
      };
      const wall = simulateKick({ ...input, footModel: 'kinematic-wall' }, p, settings);
      if (!wall.ok) throw new Error(wall.error.message);
      // 足の質量・慣性を使わないので、値があってもなくても結果は同じ。
      const withMass = simulateKick({ ...input, footModel: 'kinematic-wall' }, parameters, settings);
      if (!withMass.ok) throw new Error(withMass.error.message);
      expect(wall.value.impact).toEqual(withMass.value.impact);
      const finite = simulateKick(input, p, settings);
      expect(finite.ok).toBe(false);
      if (!finite.ok) expect(finite.error.details?.['missing']).toEqual(['P-04', 'P-05']);
    });

    it('requires ε_v (P-23) for bounce-and-roll even without aerodynamic terms (05 §8.2, 2026-11-14)', () => {
      const forces: SimulationSettings['forces'] = { gravity: true, drag: false, magnus: false, spinDecay: 'none' };
      const rolling = simulateKick(input, withValue('zeroSpeedThreshold', null), { ...settings, forces, ground: 'bounce-and-roll' });
      expect(rolling.ok).toBe(false);
      if (!rolling.ok) expect(rolling.error.details?.['missing']).toEqual(['P-23']);
      expect(simulateKick(input, withValue('zeroSpeedThreshold', null), { ...settings, forces, ground: 'stop-at-first-contact' }).ok).toBe(true);
    });

    it('requires the ground parameters for bounce-and-roll', () => {
      const result = simulateKick(input, withValue('restThresholds', null), settings);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.details?.['missing']).toEqual(['P-19']);
    });
  });

  describe('accepted ranges (05 §10.3, provisional)', () => {
    const r = ACCEPTED_RANGES;

    it('accepts values on the closed boundaries', () => {
      const speed = r.footContactPointSpeed.max;
      const atMax: KickInput = { ...input, footContactPointVelocity: [speed, 0, 0], contactDirection: [-1, 0, 0] };
      expect(simulateKick(atMax, parameters, settings).ok).toBe(true);
      expect(simulateKick(input, withValue('ballInertiaCoefficient', 1), settings).ok).toBe(true);
      expect(simulateKick(input, withValue('restitution', 1), settings).ok).toBe(true);
    });

    it.each<[string, KickInput]>([
      ['foot contact point speed', { ...input, footContactPointVelocity: [60.001, 0, 0], contactDirection: [-1, 0, 0] }],
      ['foot angular speed', { ...input, footAngularVelocity: [0, 0, 200.001] }],
    ])('rejects a %s above the range as invalid-input', (_, i) => {
      const result = simulateKick(i, parameters, settings);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('invalid-input');
    });

    it.each<[string, ParameterSet]>([
      ['κ above 1', withValue('ballInertiaCoefficient', 1.01)],
      ['ball mass below 0.1 kg', withValue('ballMass', 0.09)],
      ['ball radius above 0.3 m', withValue('ballRadius', 0.31)],
      ['foot mass above 50 kg', withValue('footMass', 51)],
      ['foot dimension below 0.01 m', withValue('footDimensions', [0.26, 0.009, 0.08])],
      ['friction above 2', withValue('friction', 2.1)],
      ['C_D above 2', withValue('dragCoefficient', 2.1)],
      ['C_L below −2', withValue('liftCoefficient', -2.1)],
      ['c_ω above 1', withValue('spinDecayLinear', 1.1)],
      ['μ_r above 1', withValue('rollingResistance', 1.1)],
      ['air density above 2', withValue('airDensity', 2.1)],
      ['gravity below 1', withValue('gravity', 0.9)],
      ['wind above 50 m/s', withValue('wind', [40, 0, 40])],
      ['Δt above 0.05 s', withValue('timeStep', 0.051)],
      ['a non-finite value', withValue('restitution', Number.NaN)],
    ])('rejects %s as invalid-parameter', (_, p) => {
      const result = simulateKick(input, p, settings);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('invalid-parameter');
    });

    it('accepts a C_L table of S and checks every coefficient value in it', () => {
      const lift = (points: [number, number][]) => withValue('liftCoefficient', { kind: 'spin-table', points });
      expect(simulateKick(input, lift([[0, 0], [0.25, 0.3], [1, 0.3]]), settings).ok).toBe(true);
      const result = simulateKick(input, lift([[0, 0], [0.25, 2.1]]), settings);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('invalid-parameter');
    });

    it.each<[string, [number, number][]]>([
      ['a NaN coefficient', [[0, Number.NaN]]],
      ['an infinite coefficient', [[0, 0], [0.25, Number.POSITIVE_INFINITY]]],
      ['a first spin parameter other than 0', [[0.1, 0]]],
    ])('rejects a C_L table with %s as invalid-coefficient (05 §7.4, IV-03-C2 D01)', (_, points) => {
      const result = simulateKick(input, withValue('liftCoefficient', { kind: 'spin-table', points }), settings);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('invalid-coefficient');
    });

    it('checks C_M only when the torque coefficient model is selected', () => {
      const p = withValue('torqueCoefficient', 1.1);
      expect(simulateKick(input, p, settings).ok).toBe(true);
      const result = simulateKick(input, p, { ...settings, forces: { ...settings.forces, spinDecay: 'torque-coefficient' } });
      expect(result.ok).toBe(false);
    });

    it.each<[string, SimulationSettings, ParameterSet]>([
      ['maxTime above 120 s', { ...settings, maxTime: 121 }, parameters],
      ['maxTime of 0', { ...settings, maxTime: 0 }, parameters],
      ['more than 1e6 steps', { ...settings, maxTime: 100 }, withValue('timeStep', 9e-5)],
    ])('rejects %s as invalid-setting', (_, s, p) => {
      const result = simulateKick(input, p, s);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('invalid-setting');
    });
  });

  it('returns the errors of the stages as they are (separating input)', () => {
    const result = simulateKick({ ...input, footContactPointVelocity: [-5, 0, 0] }, parameters, settings);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('separating-input');
  });
});

// A1：P-12・P-13 を (Re, S) の表で与える（05 §7.9、§10.3、04 §6）。表の値はテスト用の任意の値。
describe('simulateKick with (Re, S) coefficient tables (A1)', () => {
  const dragTable = { kind: 'reynolds-spin-table', reynolds: [1e5, 4e5], spin: [0, 0.5], values: [[0.4, 0.5], [0.15, 0.3]] } as const;
  const liftTable = { kind: 'reynolds-spin-table', reynolds: [1e5, 4e5], spin: [0, 0.5], values: [[0, 0.3], [0, 0.35]] } as const;
  const withTables = (eta: number | null): ParameterSet => ({
    ...parameters,
    airViscosity: { ...parameters.airViscosity, value: eta },
    dragCoefficient: { ...parameters.dragCoefficient, value: dragTable },
    liftCoefficient: { ...parameters.liftCoefficient, value: liftTable },
  });
  const flightOnly: SimulationSettings = { ...settings, ground: 'stop-at-first-contact' };

  it('accepts the tables and is deterministic', () => {
    const a = run(input, withTables(1.789e-5), flightOnly);
    const b = run(input, withTables(1.789e-5), flightOnly);
    expect(a.trajectory.position).toEqual(b.trajectory.position);
    expect(a.trajectory.time.length).toBeGreaterThan(10);
  });

  it('requires η (P-11) only when a table is used by an enabled force', () => {
    const missing = simulateKick(input, withTables(null), flightOnly);
    expect(missing.ok ? null : missing.error.details).toEqual({ missing: ['P-11'] });
    // 抗力・マグヌス力を OFF にすれば、表があっても η は要らない
    const off = simulateKick(input, withTables(null), { ...flightOnly, forces: { ...flightOnly.forces, drag: false, magnus: false } });
    expect(off.ok).toBe(true);
    // 定数の係数では η は要らない（これまでどおり）
    expect(simulateKick(input, parameters, flightOnly).ok).toBe(true);
  });

  it('checks the table structure before the value ranges (invalid-coefficient first)', () => {
    const bad = { ...dragTable, values: [[0.4, Number.NaN], [0.15, 0.3]] };
    const r = simulateKick(input, { ...withTables(1.789e-5), dragCoefficient: { ...parameters.dragCoefficient, value: bad } }, flightOnly);
    expect(r.ok ? null : r.error.code).toBe('invalid-coefficient');
    const negative = { ...dragTable, values: [[0.4, -0.1], [0.15, 0.3]] };
    const n = simulateKick(input, { ...withTables(1.789e-5), dragCoefficient: { ...parameters.dragCoefficient, value: negative } }, flightOnly);
    expect(n.ok ? null : n.error.code).toBe('invalid-coefficient');
  });

  it('applies the 05 §10.3 range to every table value', () => {
    const tooLarge = { ...liftTable, values: [[0, 0.3], [0, 3]] };
    const r = simulateKick(input, { ...withTables(1.789e-5), liftCoefficient: { ...parameters.liftCoefficient, value: tooLarge } }, flightOnly);
    expect(r.ok ? null : r.error.code).toBe('invalid-parameter');
  });
});

describe('simulateKick with the compliant contact (Phase 2a, 05 §6.14)', () => {
  const compliant: SimulationSettings = { ...settings, contactModel: 'compliant', contactMaxTime: 0.05 };

  it('VER-K13: omitting contactModel or choosing impulse gives the Phase 1 result exactly', () => {
    const omitted = run();
    const impulse = run(input, parameters, { ...settings, contactModel: 'impulse' });
    expect(impulse.impact).toEqual(omitted.impact);
    expectSameTrajectory(impulse.trajectory, omitted.trajectory);
    expect(omitted.contactModel).toBe('impulse');
    expect(omitted.contact).toBeNull();
  });

  it('P-25 and P-28 are required only by the impulse impacts (foot or ground) (05 §10.3, PR #34 review)', () => {
    const p = { ...withValue('tangentialSpeedThreshold', null), diagnosticRelativeTolerance: { ...parameters.diagnosticRelativeTolerance, value: null } };
    const stopAtGround: SimulationSettings = { ...compliant, ground: 'stop-at-first-contact' };
    expect(simulateKick(input, p, stopAtGround).ok).toBe(true);
    for (const s of [compliant, { ...settings, ground: 'stop-at-first-contact' } as SimulationSettings]) {
      const r = simulateKick(input, p, s);
      expect(r.ok ? null : r.error.code).toBe('invalid-parameter');
    }
  });

  it('VER-K14: the trajectory starts at t_c with the ball state at the end of the contact', () => {
    const result = run(input, parameters, compliant);
    expect(result.contactModel).toBe('compliant');
    expect(result.impact).toBeNull();
    const contact = result.contact!;
    expect(contact.duration).toBeGreaterThan(0);
    expect(result.trajectory.time[0]).toBe(contact.duration);
    expect(stateAt(result.trajectory, 0)).toEqual(contact.ballAfter);
    for (const e of result.trajectory.events) expect(e.time).toBe(result.trajectory.time[e.sampleIndex]);
    // 飛行時間は接触の終わりから（05 §9）
    const landing = result.trajectory.events.find((e) => e.type === 'ground-contact')!;
    expect(result.metrics.flightTime).toBe(landing.time - contact.duration);
    expect(result.metrics.launchSpeed).toBe(Math.hypot(...contact.ballAfter.linearVelocity));
  });

  it('does not require e (P-07) but requires P-30 to P-33 and T_c', () => {
    const noE = simulateKick(input, withValue('restitution', null), compliant);
    expect(noE.ok).toBe(true);
    const noPressure = simulateKick(input, withValue('ballGaugePressure', null), compliant);
    expect(noPressure.ok ? null : noPressure.error.details).toEqual({ missing: ['P-30'] });
    const { contactMaxTime: _omitted, ...withoutMaxTime } = compliant;
    const noMaxTime = simulateKick(input, parameters, withoutMaxTime);
    expect(noMaxTime.ok ? null : noMaxTime.error.code).toBe('invalid-setting');
    // 瞬間衝突では P-30〜P-33 を要求しない
    expect(simulateKick(input, withValue('ballGaugePressure', null), settings).ok).toBe(true);
  });

  it('applies the 05 §10.3 ranges of P-30 to P-33 only to the compliant contact', () => {
    const r = ACCEPTED_RANGES;
    const tooSmall = simulateKick(input, withValue('ballGaugePressure', r.ballGaugePressure.min / 2), compliant);
    expect(tooSmall.ok ? null : tooSmall.error.code).toBe('invalid-parameter');
    const tooManySteps = simulateKick(input, withValue('contactTimeStep', 1e-8), { ...compliant, contactMaxTime: 0.5 });
    expect(tooManySteps.ok ? null : tooManySteps.error.code).toBe('invalid-setting');
    expect(simulateKick(input, withValue('ballGaugePressure', r.ballGaugePressure.min / 2), settings).ok).toBe(true);
  });
});

describe('simulateKick with the leg model (Phase 2b, 05 §6.15)', () => {
  const compliant: SimulationSettings = { ...settings, contactModel: 'compliant', contactMaxTime: 0.05 };
  const withLeg: SimulationSettings = { ...compliant, legModel: 'free-knee' };

  it('VER-L13: omitting legModel or choosing none gives the 2a result exactly', () => {
    const omitted = run(input, parameters, compliant);
    const none = run(input, parameters, { ...compliant, legModel: 'none' });
    expect(none.contact).toEqual(omitted.contact);
    expect(omitted.contact!.leg).toBeNull();
    expect(omitted.contact!.history.leg).toBeNull();
    expectSameTrajectory(none.trajectory, omitted.trajectory);
  });

  it('VER-L12 (a): the leg model needs the compliant contact and the finite-mass foot', () => {
    const impulse = simulateKick(input, parameters, { ...settings, legModel: 'free-knee' });
    expect(impulse.ok ? null : impulse.error.code).toBe('invalid-setting');
    const wall = simulateKick({ ...input, footModel: 'kinematic-wall' }, parameters, withLeg);
    expect(wall.ok ? null : wall.error.code).toBe('invalid-setting');
  });

  it('runs with the free and the driven knee and reports the shank', () => {
    for (const legModel of ['free-knee', 'driven-knee'] as const) {
      const result = run(input, parameters, { ...compliant, legModel });
      const leg = result.contact!.leg!;
      expect(leg.maxJointGap).toBeLessThan(1e-3);
      expect(result.trajectory.time[0]).toBe(result.contact!.duration);
      expect(stateAt(result.trajectory, 0)).toEqual(result.contact!.ballAfter);
      if (legModel === 'free-knee') expect(leg.energy.kneeDriveWork).toBe(0);
    }
  });

  it('requires P-34 to P-44 only with the leg model', () => {
    const missing = simulateKick(input, withValue('ankleRotationalStiffness', null), withLeg);
    expect(missing.ok ? null : missing.error.details).toEqual({ missing: ['P-40'] });
    expect(simulateKick(input, withValue('ankleRotationalStiffness', null), compliant).ok).toBe(true);
  });

  it('applies the 05 §10.3 ranges of P-34 to P-44 only with the leg model', () => {
    const r = ACCEPTED_RANGES;
    const heavy = simulateKick(input, withValue('shankMass', r.shankMass.max * 2), withLeg);
    expect(heavy.ok ? null : heavy.error.code).toBe('invalid-parameter');
    const ratio = simulateKick(input, withValue('shankCenterOfMassRatio', 1), withLeg);
    expect(ratio.ok ? null : ratio.error.code).toBe('invalid-parameter');
    const gyration = simulateKick(input, withValue('shankGyrationRatios', [0.25, 0, 0.1]), withLeg);
    expect(gyration.ok ? null : gyration.error.code).toBe('invalid-parameter');
    expect(simulateKick(input, withValue('shankMass', r.shankMass.max * 2), compliant).ok).toBe(true);
  });
});

describe('simulateKick with the area contact (Phase 3a, 05 §6.16)', () => {
  const area: SimulationSettings = { ...settings, contactModel: 'area', contactMaxTime: 0.05 };

  it('VER-P17: the trajectory starts at t_c with the ball state at the end of the contact', () => {
    const result = run(input, parameters, area);
    expect(result.contactModel).toBe('area');
    expect(result.impact).toBeNull();
    const contact = result.contact!;
    expect(contact.area).toMatchObject({ surface: 'flat', footSurfaceRadius: null });
    expect(result.trajectory.time[0]).toBe(contact.duration);
    expect(stateAt(result.trajectory, 0)).toEqual(contact.ballAfter);
    expect(result.metrics.launchSpeed).toBe(Math.hypot(...contact.ballAfter.linearVelocity));
    // 面接触の警告は結果の警告にも並ぶ（05 §6.16.6）
    for (const code of contact.warnings) expect(result.warnings).toContainEqual({ stage: 'contact', code });
  });

  it('VER-Q12, Q13: the measured foot shape needs the area contact, the foot part input and its own parameters', () => {
    const area: SimulationSettings = { ...settings, contactModel: 'area', contactMaxTime: 0.05 };
    const shaped: SimulationSettings = { ...area, footSurface: 'foot' };
    const withPart = (side: FootSide): KickInput => ({ ...input, footPart: { side, along: 0.01, around: 0 } });
    const code = (r: ReturnType<typeof simulateKick>): string => (r.ok ? 'ok' : r.error.code);
    for (const side of ['instep', 'inside', 'outside'] as const) {
      const r = simulateKick(withPart(side), parameters, shaped);
      if (!r.ok) throw new Error(`${side}: ${r.error.message}`);
      const contact = r.value.contact!;
      expect(contact.area).toMatchObject({ surface: 'foot', footSurfaceRadius: null, maxContactRadius: null, maxFaceOverhang: null });
      expect(contact.history.area!.contactRadius).toBeNull();
      expect(contact.warnings).not.toContain('contact-area-exceeds-face');
      // 飛翔は接触の終わりの状態から始まる（VER-P17 と同じ）
      expect(r.value.trajectory.time[0]).toBe(contact.duration);
    }
    expect(code(simulateKick(input, parameters, shaped))).toBe('invalid-input');
    expect(code(simulateKick(withPart('toe' as FootSide), parameters, shaped))).toBe('invalid-input');
    expect(code(simulateKick(withPart('instep'), parameters, { ...shaped, contactModel: 'compliant' }))).toBe('invalid-setting');
    for (const key of ['footShapeVertices', 'footShapeRounding', 'bootThickness', 'overlapAzimuths', 'footPartAngles', 'footShapeTimeStep'] as const) {
      const missing = simulateKick(withPart('instep'), withValue(key, null), shaped);
      expect(missing.ok ? null : missing.error.details).toEqual({ missing: [parameters[key].id] });
      // 平らな面では要求せず、部位の入力があっても結果は変わらない
      expect(simulateKick(withPart('instep'), withValue(key, null), area).ok).toBe(true);
    }
    const flat = simulateKick(input, parameters, area);
    const ignored = simulateKick(withPart('inside'), parameters, area);
    if (!flat.ok || !ignored.ok) throw new Error('flat surface failed');
    expect(ignored.value.contact).toEqual(flat.value.contact);
    expect(code(simulateKick(withPart('instep'), withValue('bootThickness', 0.06), shaped))).toBe('invalid-parameter');
    expect(code(simulateKick(withPart('instep'), withValue('overlapAzimuths', 33), shaped))).toBe('invalid-parameter');
  });

  it('VER-P14 (a)(b): the sphere surface needs the area contact and P-45 in range', () => {
    const compliant = simulateKick(input, parameters, { ...settings, contactModel: 'compliant', contactMaxTime: 0.05, footSurface: 'sphere' });
    expect(compliant.ok ? null : compliant.error.code).toBe('invalid-setting');
    expect(simulateKick(input, parameters, { ...area, footSurface: 'flat' }).ok).toBe(true);
    const sphere = run(input, parameters, { ...area, footSurface: 'sphere' });
    expect(sphere.contact!.area).toMatchObject({ surface: 'sphere', footSurfaceRadius: 0.3 });
    // R_f は sphere のときだけ要求する
    expect(simulateKick(input, withValue('footSurfaceRadius', null), area).ok).toBe(true);
    const missing = simulateKick(input, withValue('footSurfaceRadius', null), { ...area, footSurface: 'sphere' });
    expect(missing.ok ? null : missing.error.code).toBe('invalid-parameter');
    // 範囲（05 §10.3）：P-06 の足では R_f ≥ 約 0.161 m、R_f > R
    for (const rf of [0.15, 0.1]) {
      const out = simulateKick(input, withValue('footSurfaceRadius', rf), { ...area, footSurface: 'sphere' });
      expect(out.ok ? null : out.error.code).toBe('invalid-parameter');
    }
    expect(simulateKick(input, withValue('footSurfaceRadius', 0.17), { ...area, footSurface: 'sphere' }).ok).toBe(true);
  });

  it('combines with the leg model and does not require e (P-07)', () => {
    const result = run(input, withValue('restitution', null), { ...area, legModel: 'free-knee' });
    expect(result.contact!.leg).not.toBeNull();
    expect(result.contact!.area).not.toBeNull();
  });
});
