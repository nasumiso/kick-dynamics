// 前回の軌道の重ね描き（FR-22 の最小版、P2-D1）。薄い破線 1 本で、表示だけ（物理の計算・Trajectory・結果の JSON には影響しない）。
// 有限時間の接触でも軌道（接触の終わり t_c 以降）だけを描く。接触中のボールの移動（数 cm）は描かない。
import type { Trajectory } from '@kick-dynamics/physics-core';
import * as THREE from 'three';

/** 重ね描きの色・不透明度（表示上の仮の値）。今の軌道（黄色）と見分けられる寒色の破線にする。 */
const OVERLAY_COLOR = 0x9775fa;
const OVERLAY_OPACITY = 0.6;

export interface PreviousTrajectoryView {
  readonly object: THREE.Line;
  /** どの軌道から作ったか（作り直しの判定に使う） */
  readonly trajectory: Trajectory;
  readonly dispose: () => void;
}

export function createPreviousTrajectoryView(trajectory: Trajectory): PreviousTrajectoryView {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(trajectory.position), 3));
  const material = new THREE.LineDashedMaterial({
    color: OVERLAY_COLOR, dashSize: 0.4, gapSize: 0.25, transparent: true, opacity: OVERLAY_OPACITY, depthWrite: false,
  });
  const line = new THREE.Line(geometry, material);
  line.computeLineDistances();
  line.name = 'previous-trajectory';
  return {
    object: line,
    trajectory,
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}
