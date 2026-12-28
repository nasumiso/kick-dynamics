// 足の移動方向の回転ギズモ（spec 003 §4、表示と操作だけ）。3D ツールの回転ギズモにならう：
// - 接触点を中心とする 2 つの大円（画面上で一定の大きさ）。水平の円（緑）は鉛直軸まわりの回転 = 方位角 ψ、
//   矢印を含む鉛直の円（赤）は矢印の右向きの水平軸まわりの回転 = 仰角 θ。
// - 円を掴んでドラッグすると、マウスの動きのうち掴んだ点での円の接線方向（画面上）の成分だけ回る（斜めから見ても値が飛ばない）。
// - 矢印の先端の球を掴むと、先端がマウスに付いてくるように ψ・θ を同時に変える。
// 求めた向きは onDrag で知らせ、範囲の制限（打点の上限）は呼び出し側で contact-frame の関数を使って行う。
// 仰角の円は、回すとその位置へ来る向きが範囲外の部分を灰色で描く。方位の円に範囲外はない（接触点も一緒に回る）。掴んだ・指している円は黄色にする。
// 2026-12-08 の改訂（spec 003 §4）：
// - 照準線：接触点から足の移動方向へ、ボールを貫いて長く伸ばした線。どちらのリングを回しても、この線が左右・上下に振れる。
//   足の移動方向であって、ボールの飛ぶ向きではない（AGENTS.md のルール 3。打点がずれると飛ぶ向きは変わる）。
// - 回した角度の扇形：リングを掴んでいる間、掴んだときの角度から今の角度までをリングの面に塗る（3D ツールの回転ギズモと同じ）。
import type { Vec3 } from '@kick-dynamics/physics-core';
import * as THREE from 'three';
import { rotateAboutVertical, withinHitLimit, type ElevationRange } from '../kick/contact-frame';
import { anglesToDirection, type DirectionAngles } from '../units/direction';
import { ARROW_LENGTH, OVERLAY_RENDER_ORDER } from './velocity-arrow';

function wrapToPi(x: number): number {
  return Math.atan2(Math.sin(x), Math.cos(x));
}

export type HandleKind = 'tip' | 'azimuth' | 'elevation';

export interface HandleState {
  /** 接触点（ワールド座標 m）= リングの中心。ボールの中心は鉛直軸 x = z = 0 の上にある（入力時のボールは原点で静止） */
  readonly contact: Vec3;
  /** 接触点の向き d（範囲の描き分けに使う） */
  readonly d: Vec3;
  readonly angles: DirectionAngles;
}

/**
 * 円のドラッグの回転量 rad：マウスの移動 delta（px）の、画面上の接線方向 tangent（単位ベクトル）の成分を、
 * 円の画面上の半径 radiusPx で割る（円に沿って半径の長さだけ動かすと 1 rad）。
 */
export function ringDragAngle(delta: readonly [number, number], tangent: readonly [number, number], radiusPx: number): number {
  return (delta[0] * tangent[0] + delta[1] * tangent[1]) / radiusPx;
}

/**
 * 先端のドラッグの角度の変化 [dψ, dθ]：画面上の先端の微分 jPsi・jTheta（px/rad）で、マウスの移動 delta を
 * 減衰付き最小二乗で解く（(JᵀJ + λI) x = Jᵀ delta）。先端が視線方向に重なって J が退化しても値が飛ばない。
 */
export function tipDragAngles(delta: readonly [number, number], jPsi: readonly [number, number], jTheta: readonly [number, number], damping = 400): readonly [number, number] {
  const a = jPsi[0] * jPsi[0] + jPsi[1] * jPsi[1] + damping;
  const b = jPsi[0] * jTheta[0] + jPsi[1] * jTheta[1];
  const c = jTheta[0] * jTheta[0] + jTheta[1] * jTheta[1] + damping;
  const u = jPsi[0] * delta[0] + jPsi[1] * delta[1];
  const v = jTheta[0] * delta[0] + jTheta[1] * delta[1];
  const det = a * c - b * b;
  return [(c * u - b * v) / det, (a * v - b * u) / det];
}

/**
 * 扇形の頂点（局所の xz 面の単位円、中心と弧の点の三角形の並び）。角 from → to（rad）の弧を segments 個以上に分ける。
 * φ の点は (cos φ, 0, sin φ)：水平のリングでは ψ、仰角のリングの枠（x = 水平の向き、z = 上）では θ と同じ向き。
 */
export function sectorPositions(from: number, to: number, minSegments = 4): Float32Array {
  const segments = Math.max(minSegments, Math.ceil(Math.abs(to - from) / (Math.PI / 64)));
  const out = new Float32Array(segments * 9);
  for (let k = 0; k < segments; k++) {
    const a = from + ((to - from) * k) / segments;
    const b = from + ((to - from) * (k + 1)) / segments;
    out.set([0, 0, 0, Math.cos(a), 0, Math.sin(a), Math.cos(b), 0, Math.sin(b)], k * 9);
  }
  return out;
}

/** 照準線の長さ m（表示専用の値、仮）。ボールの直径（約 0.22 m）より十分長く、既定の視点で画面の奥まで届く長さ。 */
export const AIM_LINE_LENGTH = 4;

/** 照準線の両端：接触点から、足の移動方向 f（単位ベクトル）へ AIM_LINE_LENGTH。 */
export function aimLineEnds(contact: Vec3, f: Vec3, length = AIM_LINE_LENGTH): [Vec3, Vec3] {
  return [contact, [contact[0] + length * f[0], contact[1] + length * f[1], contact[2] + length * f[2]]];
}

/** 表示の値（画面上の px。ギズモはカメラからの距離に合わせて大きさを変え、画面上で一定に見せる）。 */
const RING_PX = 85;
const TUBE_PX = 2.2;
const PICK_PX = 9;
const TIP_PX = 7;
/** リングの上の、今の角度の目印（回すとリングに沿って動く）。 */
const KNOB_PX = 5.5;
const TIP_PICK_PX = 14;
const SEGMENTS = 128;
/** 方位のリングの 1 回のドラッグで回せる最大の角 rad（π の少し手前）。 */
const MAX_AZIMUTH_DRAG = Math.PI - 1e-3;
const AZIMUTH_COLOR = new THREE.Color(0x40c057);
const ELEVATION_COLOR = new THREE.Color(0xfa5252);
const OUT_OF_RANGE_COLOR = new THREE.Color(0x6b7580);
const ACTIVE_COLOR = new THREE.Color(0xffd43b);
const TIP_COLOR = new THREE.Color(0xf1f3f5);
/** 扇形の不透明度・照準線の色と不透明度（表示の値） */
const SECTOR_OPACITY = 0.38;
const AIM_LINE_COLOR = 0xffffff;
const AIM_LINE_OPACITY = 0.75;

/** 単位円（局所座標の xz 面）の管。頂点の色は後で塗る。 */
function ringGeometry(tubeRadius: number): THREE.TorusGeometry {
  const geometry = new THREE.TorusGeometry(1, tubeRadius, 8, SEGMENTS);
  geometry.rotateX(Math.PI / 2); // xy 面 → xz 面
  return geometry;
}

export interface DirectionHandles {
  readonly object: THREE.Object3D;
  /** null なら非表示にし、操作も受け付けない */
  readonly update: (state: HandleState | null) => void;
  /** 毎フレーム呼ぶ：画面上の大きさを一定に保つ */
  readonly fitToScreen: () => void;
  /**
   * リングと先端の球を掴めるか（操作モード、spec 006 §3）。false の間はリング・先端を隠して掴めなくし、照準線だけを表示する。
   */
  readonly setInteractive: (interactive: boolean) => void;
}

export interface DirectionHandleOptions {
  readonly dom: HTMLElement;
  readonly camera: THREE.PerspectiveCamera;
  readonly elevationRange: ElevationRange;
  /** ドラッグで求めた向き（範囲の制限の前） */
  readonly onDrag: (requested: DirectionAngles) => void;
}

export function createDirectionHandles({ dom, camera, elevationRange, onDrag }: DirectionHandleOptions): DirectionHandles {
  const root = new THREE.Group();
  root.name = 'direction-gizmo';
  const material = (): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.9 });
  const hidden = new THREE.MeshBasicMaterial({ visible: false });

  // 回転の中心（接触点）に置き、画面上の大きさを一定にする組。局所座標の半径 1 が RING_PX になる。
  const rings = new THREE.Group();
  const azimuthMesh = new THREE.Mesh(ringGeometry(TUBE_PX / RING_PX), material());
  const azimuthPick = new THREE.Mesh(ringGeometry(PICK_PX / RING_PX), hidden);
  // 仰角の円は、矢印を含む鉛直の面に置く（局所の xz 面の円を、x → 水平の向き h、z → 上 に回す）。
  const elevationFrame = new THREE.Group();
  const elevationMesh = new THREE.Mesh(ringGeometry(TUBE_PX / RING_PX), material());
  const elevationPick = new THREE.Mesh(ringGeometry(PICK_PX / RING_PX), hidden);
  elevationFrame.add(elevationMesh, elevationPick);
  // 今の角度の目印。リングは動かさず、回すとこの目印がリングに沿って動く。
  const knob = (): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(KNOB_PX / RING_PX, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
    mesh.renderOrder = OVERLAY_RENDER_ORDER + 2;
    return mesh;
  };
  const azimuthKnob = knob();
  const elevationKnob = knob();
  elevationFrame.add(elevationKnob);
  rings.add(azimuthMesh, azimuthPick, azimuthKnob, elevationFrame);
  // 矢印の先端の球（位置は先端、大きさは画面上で一定）
  const tip = new THREE.Group();
  const tipMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: TIP_COLOR, depthTest: false, transparent: true, opacity: 0.95 }));
  const tipPick = new THREE.Mesh(new THREE.SphereGeometry(TIP_PICK_PX / TIP_PX, 12, 8), hidden);
  tip.add(tipMesh, tipPick);
  for (const mesh of [azimuthMesh, elevationMesh, tipMesh]) mesh.renderOrder = OVERLAY_RENDER_ORDER + 1;
  // 回した角度の扇形（掴んでいる間だけ）。水平のリングでは rings の直下、仰角のリングでは elevationFrame の下に置く。
  const sectorMaterial = new THREE.MeshBasicMaterial({
    color: ACTIVE_COLOR, transparent: true, opacity: SECTOR_OPACITY, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
  });
  const sector = new THREE.Mesh(new THREE.BufferGeometry(), sectorMaterial);
  sector.renderOrder = OVERLAY_RENDER_ORDER;
  sector.visible = false;
  // 照準線（ワールド座標で引く。画面上の大きさは変えない）
  const aimGeometry = new THREE.BufferGeometry();
  aimGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const aimLine = new THREE.Line(aimGeometry, new THREE.LineDashedMaterial({
    color: AIM_LINE_COLOR, dashSize: 0.08, gapSize: 0.05, transparent: true, opacity: AIM_LINE_OPACITY, depthTest: false, depthWrite: false,
  }));
  aimLine.name = 'aim-line';
  aimLine.renderOrder = OVERLAY_RENDER_ORDER;
  aimLine.frustumCulled = false;
  root.add(rings, tip, aimLine);
  const kinds = new Map<THREE.Object3D, HandleKind>([[tipPick, 'tip'], [azimuthPick, 'azimuth'], [elevationPick, 'elevation']]);

  let state: HandleState | null = null;
  let interactive = true;
  let hovered: HandleKind | null = null;
  let drag: {
    readonly kind: HandleKind;
    readonly start: DirectionAngles;
    readonly startX: number;
    readonly startY: number;
    readonly tangent: readonly [number, number];
    lastX: number;
    lastY: number;
  } | null = null;

  /** 円の頂点を塗る。angleOf(局所の xz 面の角 φ) が、その位置へ回したときの向き（範囲外なら灰色）。 */
  const paint = (mesh: THREE.Mesh, color: THREE.Color, angleOf: ((phi: number) => DirectionAngles | null) | null): void => {
    const position = mesh.geometry.attributes.position!;
    let colors = mesh.geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (!colors) {
      colors = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
      mesh.geometry.setAttribute('color', colors);
    }
    const c = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
      if (!angleOf || !state) c.copy(color);
      else {
        const angles = angleOf(Math.atan2(position.getZ(i), position.getX(i)));
        c.copy(angles && withinHitLimit(state.d, anglesToDirection(angles)) ? color : OUT_OF_RANGE_COLOR);
      }
      colors.setXYZ(i, c.r, c.g, c.b);
    }
    colors.needsUpdate = true;
  };

  const repaint = (): void => {
    if (!state) return;
    const active = drag?.kind ?? hovered;
    const { angles } = state;
    // 方位を回すと接触点も一緒に回り、打点は変わらないので、水平の円に範囲外の部分はない（spec 003 §3）。
    paint(azimuthMesh, active === 'azimuth' ? ACTIVE_COLOR : AZIMUTH_COLOR, null);
    // 鉛直の円の位置 φ（局所の x = 水平の向き h から z = 上 へ）へ回すと θ = φ。θ の範囲外と背面（|φ| > 90°）は灰色。
    paint(elevationMesh, active === 'elevation' ? ACTIVE_COLOR : ELEVATION_COLOR,
      active === 'elevation' ? null : (phi) => (phi >= elevationRange.min && phi <= elevationRange.max ? { azimuth: angles.azimuth, elevation: phi } : null));
    (tipMesh.material as THREE.MeshBasicMaterial).color.copy(active === 'tip' ? ACTIVE_COLOR : TIP_COLOR);
    // ドラッグ中は、掴んでいないリングを薄くする（方位を回すと仰角のリングは軸ごと回るため）。
    const opacity = (kind: HandleKind): number => (drag && drag.kind !== kind ? 0.2 : 0.9);
    (azimuthMesh.material as THREE.MeshBasicMaterial).opacity = opacity('azimuth');
    (azimuthKnob.material as THREE.MeshBasicMaterial).opacity = opacity('azimuth');
    (elevationMesh.material as THREE.MeshBasicMaterial).opacity = opacity('elevation');
    (elevationKnob.material as THREE.MeshBasicMaterial).opacity = opacity('elevation');
    updateSector();
  };

  /** 掴んだリングの、掴んだときの角度から今の角度までの扇形。リング以外（先端）を掴んでいる・掴んでいないときは隠す。 */
  function updateSector(): void {
    if (!drag || drag.kind === 'tip' || !state) {
      sector.visible = false;
      return;
    }
    const from = drag.kind === 'azimuth' ? drag.start.azimuth : drag.start.elevation;
    // 方位は ±π をまたぎうるので、掴んだときの角度からの短い向きの差で塗る（1 回のドラッグは ±π の手前までに制限している）。
    const to = drag.kind === 'azimuth' ? from + wrapToPi(state.angles.azimuth - from) : state.angles.elevation;
    const parent = drag.kind === 'azimuth' ? rings : elevationFrame;
    if (sector.parent !== parent) parent.add(sector);
    sector.geometry.dispose();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(sectorPositions(from, to), 3));
    sector.geometry = geometry;
    sector.visible = to !== from;
  }

  const update = (next: HandleState | null): void => {
    state = next;
    root.visible = next !== null;
    if (!next) {
      drag = null;
      return;
    }
    const { contact, angles } = next;
    rings.position.set(contact[0], contact[1], contact[2]);
    // 局所の x → h = (cos ψ, 0, sin ψ)、y → h × 上 の逆向き（右手系を保つ）、z → 上
    const h = new THREE.Vector3(Math.cos(angles.azimuth), 0, Math.sin(angles.azimuth));
    const up = new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(up, h); // z 軸 × x 軸 = y 軸 になる向き
    elevationFrame.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(h, side, up));
    azimuthKnob.position.set(Math.cos(angles.azimuth), 0, Math.sin(angles.azimuth));
    elevationKnob.position.set(Math.cos(angles.elevation), 0, Math.sin(angles.elevation));
    const f = anglesToDirection(angles);
    const [a, b] = aimLineEnds(contact, f);
    const aim = aimGeometry.getAttribute('position') as THREE.BufferAttribute;
    aim.setXYZ(0, a[0], a[1], a[2]);
    aim.setXYZ(1, b[0], b[1], b[2]);
    aim.needsUpdate = true;
    aimLine.computeLineDistances();
    tip.position.set(contact[0] + ARROW_LENGTH * f[0], contact[1] + ARROW_LENGTH * f[1], contact[2] + ARROW_LENGTH * f[2]);
    repaint();
    fitToScreen();
  };

  /** 位置 p での 1 px あたりの長さ m。 */
  const metersPerPixel = (p: THREE.Vector3): number => {
    const distance = camera.position.distanceTo(p);
    return (2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(dom.clientHeight, 1);
  };
  function fitToScreen(): void {
    if (!state) return;
    rings.scale.setScalar(RING_PX * metersPerPixel(rings.position));
    tip.scale.setScalar(TIP_PX * metersPerPixel(tip.position));
  }

  const toScreen = (p: THREE.Vector3): [number, number] => {
    const v = p.clone().project(camera);
    return [((v.x + 1) / 2) * dom.clientWidth, ((1 - v.y) / 2) * dom.clientHeight];
  };
  /** ワールドの点 p を向き dp へ少し動かしたときの、画面上の動き（px / 動かした量）。 */
  const screenDerivative = (p: THREE.Vector3, dp: THREE.Vector3): [number, number] => {
    const e = 1e-3;
    const a = toScreen(p);
    const b = toScreen(p.clone().addScaledVector(dp, e));
    return [(b[0] - a[0]) / e, (b[1] - a[1]) / e];
  };
  const unit = (v: readonly [number, number]): [number, number] => {
    const l = Math.hypot(v[0], v[1]);
    return l > 1e-9 ? [v[0] / l, v[1] / l] : [1, 0];
  };

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const pick = (event: PointerEvent): { kind: HandleKind; point: THREE.Vector3 } | null => {
    if (!state || !interactive) return null;
    const rect = dom.getBoundingClientRect();
    pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects([tipPick, azimuthPick, elevationPick], false);
    const tipHit = hits.find((hit) => hit.object === tipPick);
    const hit = tipHit ?? hits[0];
    return hit ? { kind: kinds.get(hit.object)!, point: hit.point } : null;
  };

  /** 掴んだ点での、角度を増やす向きの画面上の接線（単位ベクトル）。 */
  const grabTangent = (kind: HandleKind, point: THREE.Vector3, current: HandleState): [number, number] => {
    const center = rings.position;
    const r = point.clone().sub(center);
    if (kind === 'azimuth') {
      // ψ を増やすと、水平の円の上の点は鉛直軸まわりに +x → +z の向きに回る：dQ/dψ = (−r_z, 0, r_x)
      return unit(screenDerivative(point, new THREE.Vector3(-r.z, 0, r.x)));
    }
    // θ を増やすと、鉛直の円の上の点は h → 上 の向きに回る：dQ/dθ = (上 · r) h の逆向き + (h · r) 上
    const h = new THREE.Vector3(Math.cos(current.angles.azimuth), 0, Math.sin(current.angles.azimuth));
    const along = r.dot(h);
    const height = r.y;
    return unit(screenDerivative(point, h.clone().multiplyScalar(-height).add(new THREE.Vector3(0, along, 0))));
  };

  // キャプチャ段階で受け、掴んだときは他の処理（カメラ操作・接触点のクリック）に渡さない。
  dom.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !state) return;
    const hit = pick(event);
    if (!hit) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    drag = {
      kind: hit.kind, start: state.angles, startX: event.clientX, startY: event.clientY,
      tangent: hit.kind === 'tip' ? [0, 0] : grabTangent(hit.kind, hit.point, state),
      lastX: event.clientX, lastY: event.clientY,
    };
    dom.setPointerCapture(event.pointerId);
    dom.style.cursor = 'grabbing';
    repaint();
  }, { capture: true });

  dom.addEventListener('pointermove', (event) => {
    if (drag && state) {
      event.stopImmediatePropagation();
      if (drag.kind === 'tip') {
        // 先端：今の向きでの画面上の微分を使い、前回からのマウスの動きを角度の変化に直す。
        // 方位を変えると接触点もボールの鉛直軸まわりに回るので、根元の動きも含めて微分する。
        const { angles, contact } = state;
        const tipAt = (a: DirectionAngles): THREE.Vector3 => {
          const c = rotateAboutVertical(contact, a.azimuth - angles.azimuth);
          const f = anglesToDirection(a);
          return new THREE.Vector3(c[0] + ARROW_LENGTH * f[0], c[1] + ARROW_LENGTH * f[1], c[2] + ARROW_LENGTH * f[2]);
        };
        const e = 1e-3;
        const p0 = toScreen(tipAt(angles));
        const pPsi = toScreen(tipAt({ azimuth: angles.azimuth + e, elevation: angles.elevation }));
        const pTheta = toScreen(tipAt({ azimuth: angles.azimuth, elevation: angles.elevation + e }));
        const [dPsi, dTheta] = tipDragAngles(
          [event.clientX - drag.lastX, event.clientY - drag.lastY],
          [(pPsi[0] - p0[0]) / e, (pPsi[1] - p0[1]) / e],
          [(pTheta[0] - p0[0]) / e, (pTheta[1] - p0[1]) / e],
        );
        drag.lastX = event.clientX;
        drag.lastY = event.clientY;
        onDrag({ azimuth: angles.azimuth + dPsi, elevation: angles.elevation + dTheta });
        return;
      }
      // 円：掴んだときからのマウスの動きの、接線方向の成分だけ回す（掴んだときの向きからの累計）。
      const angle = ringDragAngle([event.clientX - drag.startX, event.clientY - drag.startY], drag.tangent, RING_PX);
      // 方位の累積角は ±π の手前で止める。向きの変更は今の向きから短い向きに回すので、累積が π を超えると
      // 扇形の向きが逆になるため（Codex のレビュー、PR #32）。
      const azimuthAngle = Math.max(-MAX_AZIMUTH_DRAG, Math.min(MAX_AZIMUTH_DRAG, angle));
      onDrag(drag.kind === 'azimuth'
        ? { azimuth: drag.start.azimuth + azimuthAngle, elevation: state.angles.elevation }
        : { azimuth: state.angles.azimuth, elevation: drag.start.elevation + angle });
      return;
    }
    const kind = pick(event)?.kind ?? null;
    if (kind !== hovered) {
      hovered = kind;
      dom.style.cursor = kind ? 'grab' : '';
      repaint();
    }
  }, { capture: true });

  const release = (event: PointerEvent): void => {
    if (!drag) return;
    event.stopImmediatePropagation();
    drag = null;
    if (dom.hasPointerCapture(event.pointerId)) dom.releasePointerCapture(event.pointerId);
    dom.style.cursor = hovered ? 'grab' : '';
    repaint();
  };
  dom.addEventListener('pointerup', release, { capture: true });
  dom.addEventListener('pointercancel', release, { capture: true });

  const setInteractive = (next: boolean): void => {
    if (next === interactive) return;
    interactive = next;
    rings.visible = next;
    tip.visible = next;
    if (!next) {
      drag = null;
      hovered = null;
      dom.style.cursor = '';
    }
    repaint();
  };

  return { object: root, update, fitToScreen, setInteractive };
}
