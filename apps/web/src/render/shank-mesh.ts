// 下腿の表示用メッシュ（P2-D1、表示だけ）。物理の下腿は慣性だけを使う剛体で、形を持たない（05 §6.15.2）。
// ここでは長さ l_S（P-35）の円柱を、物体座標の z_s（足首 → 膝）に沿って置く。原点は重心で、足首の点は z = −(1 − λ_S) l_S、
// 膝の点は z = λ_S l_S（P-36）。太さは表示上の仮の値で、物理には使わない。
import * as THREE from 'three';

/** 表示上の円柱の半径 m（仮の値、物理には使わない） */
const SHANK_DISPLAY_RADIUS = 0.04;

export function createShankMesh(length: number, centerOfMassFromKnee: number): THREE.Mesh {
  const geometry = new THREE.CylinderGeometry(SHANK_DISPLAY_RADIUS, SHANK_DISPLAY_RADIUS * 0.8, length, 24);
  // CylinderGeometry の軸は y。z_s に向け（+y → +z、膝の側が +z）、中心を膝と足首の中点へ移す。
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, 0, (centerOfMassFromKnee - (1 - centerOfMassFromKnee)) * length / 2);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: 0x8d6e63, roughness: 0.7, transparent: true, opacity: 0.55, depthWrite: false,
  }));
  mesh.name = 'shank';
  mesh.castShadow = true;
  return mesh;
}
