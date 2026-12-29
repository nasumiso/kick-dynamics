// 面接触の接触域の表示（P3-D1、AC-P3-06、表示だけ）。接触の履歴の作用点 p・法線 e・交わりの円の半径 a（05 §6.16.7）の円を描く。
// 円は足の面で切らない（力の計算と同じ、05 §6.16.6）。ボールと足に隠れないよう、深度を無視して描く。
import type { ContactHistory } from '@kick-dynamics/physics-core';
import * as THREE from 'three';
import { intervalAt } from '../playback/interpolate';
import { OVERLAY_RENDER_ORDER } from './velocity-arrow';

export interface ContactAreaSample {
  /** 円の中心 = 作用点 p（ワールド座標 m） */
  readonly center: THREE.Vector3;
  /** 法線 e（足 → ボール、単位ベクトル） */
  readonly normal: THREE.Vector3;
  /** 円の半径 a m */
  readonly radius: number;
}

/** 再生時刻 t での接触域（サンプルの間は線形補間）。面接触の履歴がなければ null。 */
export function contactAreaAt(history: ContactHistory, t: number): ContactAreaSample | null {
  const area = history.area;
  const radius = area?.contactRadius;
  if (!area || !radius) return null; // 'foot' の接触域は円にならない（05 §6.17.2）
  const { index, alpha } = intervalAt(history.time, t);
  const next = Math.min(index + 1, history.time.length - 1);
  const vector = (values: Float64Array): THREE.Vector3 =>
    new THREE.Vector3().fromArray(values, 3 * index).lerp(new THREE.Vector3().fromArray(values, 3 * next), alpha);
  return {
    center: vector(history.contactPoint),
    normal: vector(area.normal).normalize(),
    radius: radius[index]! * (1 - alpha) + radius[next]! * alpha,
  };
}

export interface ContactAreaView {
  readonly object: THREE.Object3D;
  /** null か半径 0 なら非表示にする */
  readonly update: (sample: ContactAreaSample | null) => void;
}

/** 接触域の色と、輪郭の太さ（半径に対する比）。表示の値。 */
const COLOR = 0xe8590c;
const RIM_WIDTH = 0.04;

export function createContactAreaView(): ContactAreaView {
  const material = (opacity: number): THREE.MeshBasicMaterial =>
    new THREE.MeshBasicMaterial({ color: COLOR, transparent: true, opacity, depthTest: false, side: THREE.DoubleSide });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 64), material(0.3));
  const rim = new THREE.Mesh(new THREE.RingGeometry(1 - RIM_WIDTH, 1, 64), material(0.95));
  disc.renderOrder = OVERLAY_RENDER_ORDER;
  rim.renderOrder = OVERLAY_RENDER_ORDER + 1;
  const group = new THREE.Group();
  group.name = 'contact-area';
  group.visible = false;
  group.add(disc, rim);
  const axis = new THREE.Vector3(0, 0, 1);
  return {
    object: group,
    update: (sample) => {
      group.visible = sample !== null && sample.radius > 0;
      if (!sample || !group.visible) return;
      group.position.copy(sample.center);
      group.quaternion.setFromUnitVectors(axis, sample.normal);
      group.scale.set(sample.radius, sample.radius, 1);
    },
  };
}
