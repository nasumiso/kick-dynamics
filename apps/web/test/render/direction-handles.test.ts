// 回転ギズモのドラッグ量の計算（spec 003 §4、AC-U04 の自動部分）。
import { describe, expect, it } from 'vitest';
import { AIM_LINE_LENGTH, aimLineEnds, ringDragAngle, sectorPositions, tipDragAngles } from '../../src/render/direction-handles';

describe('rotation gizmo drag', () => {
  it('turns a ring by the mouse motion along its screen tangent, one radius = 1 rad', () => {
    expect(ringDragAngle([85, 0], [1, 0], 85)).toBeCloseTo(1, 12);
    expect(ringDragAngle([0, 85], [1, 0], 85)).toBeCloseTo(0, 12); // 接線に垂直な動きは回さない
    expect(ringDragAngle([-30, 40], [0.6, 0.8], 50)).toBeCloseTo((-18 + 32) / 50, 12);
  });

  it('moves the tip with the mouse when the screen derivatives are well conditioned', () => {
    // ψ は右へ 100 px/rad、θ は上（画面の −y）へ 100 px/rad
    const [dPsi, dTheta] = tipDragAngles([10, -20], [100, 0], [0, -100], 0);
    expect(dPsi).toBeCloseTo(0.1, 12);
    expect(dTheta).toBeCloseTo(0.2, 12);
  });

  it('stays bounded when the tip points at the camera (degenerate derivatives)', () => {
    const [dPsi, dTheta] = tipDragAngles([10, 10], [0.01, 0], [0, 0.01]);
    expect(Math.abs(dPsi)).toBeLessThan(1e-3);
    expect(Math.abs(dTheta)).toBeLessThan(1e-3);
  });
});

describe('aim line and swept-angle sector (spec 003 §4, 2026-12-08)', () => {
  it('draws the aim line from the contact point along the foot direction, beyond the ball', () => {
    const [a, b] = aimLineEnds([-0.11, 0.11, 0], [Math.cos(0.3), 0, Math.sin(0.3)]);
    expect(a).toEqual([-0.11, 0.11, 0]);
    expect(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])).toBeCloseTo(AIM_LINE_LENGTH, 12);
    expect(AIM_LINE_LENGTH).toBeGreaterThan(0.22 * 2); // ボールの直径より十分長い
    expect(b[2]).toBeGreaterThan(0); // ψ > 0 は +z の向き（局所の xz 面の角と同じ向き）
  });

  it('fills the sector from the grabbed angle to the current angle on the unit circle of the ring plane', () => {
    const p = sectorPositions(0, Math.PI / 2);
    expect(p.length % 9).toBe(0);
    const n = p.length / 9;
    // 最初の三角形は中心と φ = 0 の点から、最後の三角形は φ = π/2 の点で終わる。
    expect(Array.from(p.slice(0, 6))).toEqual([0, 0, 0, 1, 0, 0]);
    expect(p[(n - 1) * 9 + 6]).toBeCloseTo(0, 6);
    expect(p[(n - 1) * 9 + 8]).toBeCloseTo(1, 6);
    // すべての点は単位円の上か中心で、y = 0（リングの面の中）。
    for (let i = 0; i < p.length; i += 3) {
      expect(p[i + 1]).toBe(0);
      const r = Math.hypot(p[i]!, p[i + 2]!);
      expect(r === 0 || Math.abs(r - 1) < 1e-6).toBe(true);
    }
    // 負の向きの回転でも同じように塗る。
    const q = sectorPositions(0.2, -0.4);
    expect(q[q.length - 1]).toBeCloseTo(Math.sin(-0.4), 6);
  });
});
