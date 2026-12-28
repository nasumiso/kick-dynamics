// 足の接触面の移動ハンドル（spec 006 §4、打点のモード。表示と操作だけ）。3D ツールの移動ツールにならう：
// - 足の接触面（+z_b 面）の中心に、x_b（赤、つま先）・y_b（緑、内側）の矢印と、面の中を動かす四角（青、法線 z_b）を置く。
//   画面上で一定の大きさ。足の接触面の輪郭を細い線で描く（足の表示を OFF にしても面の向きがわかるように）。
// - ドラッグで動かすのは足（spec 006 §7 の 1 の (a)）：足を Δ だけ動かすと、ボールとの接触点は動かないので、
//   足の上の接触位置は s → s − Δ になる。ハンドルは面の中心にあるので、足と一緒にマウスに付いてくる。
// - 矢印：マウスの動きの、画面上の矢印の向きの成分を m に直す。四角：マウスの光線と接触面の交点の動き。
// 求めた (s_x, s_y) は onDrag で知らせる（範囲の制限とまるめは clampFaceLocation、呼び出し側で使う）。
import type { Quat, Vec3 } from '@kick-dynamics/physics-core';
import * as THREE from 'three';
import { OVERLAY_RENDER_ORDER } from './velocity-arrow';

export type MoveHandleKind = 'x' | 'y' | 'plane';

export interface MoveHandleState {
  /** 足の接触面（平面）の上の (s_x, s_y) の点（ワールド座標 m）。平らな面ではボールとの接触点と同じ */
  readonly contact: Vec3;
  /** 足の移動量と (s_x, s_y) の変化量の比（footTravelRatio） */
  readonly travelRatio: number;
  /** 足の姿勢（物体座標 → ワールド） */
  readonly orientation: Quat;
  /** 今の (s_x, s_y) m */
  readonly faceLocation: readonly [number, number];
  /** 足の直方体の寸法 (L_x, L_y, L_z) m */
  readonly dimensions: Vec3;
}

/**
 * 矢印のドラッグの移動量 m：マウスの移動 delta（px）を、画面上での矢印の向きの微分 pxPerMeter（px/m、2 成分）で
 * 最小二乗で直す（delta · J / |J|²）。矢印が視線の向きに重なって |J| が小さいときは 0（値が飛ばないように）。
 */
export function axisDragDistance(delta: readonly [number, number], pxPerMeter: readonly [number, number], minPxPerMeter = 50): number {
  const j2 = pxPerMeter[0] * pxPerMeter[0] + pxPerMeter[1] * pxPerMeter[1];
  if (j2 < minPxPerMeter * minPxPerMeter) return 0;
  return (delta[0] * pxPerMeter[0] + delta[1] * pxPerMeter[1]) / j2;
}

/**
 * (s_x, s_y) を 1 だけ変えたときに、足が接触面に沿って動く量。平らな面では 1（ボールとの接触点は動かない）。
 * 丸い面（05 §6.16.3）では、ボールに当たる点も動くため、x_A = x_B − (P + R e) の面内の成分から 1 + R/R_f になる。
 */
export function footTravelRatio(ballRadius: number, footSurfaceRadius: number | null): number {
  return footSurfaceRadius === null ? 1 : 1 + ballRadius / footSurfaceRadius;
}

/** 足を接触面に沿って (dx, dy) m 動かしたときの (s_x, s_y)：s − (dx, dy)/travelRatio（spec 006 §4 の (a)）。 */
export function moveFoot(start: readonly [number, number], dx: number, dy: number, travelRatio = 1): [number, number] {
  return [start[0] - dx / travelRatio, start[1] - dy / travelRatio];
}

/**
 * (s_x, s_y) を数値入力と同じ範囲（|s_x| ≤ L_x/2 − 1 mm、|s_y| ≤ L_y/2 − 1 mm、05 §6.2 の |s| < L/2 の内側）に収め、
 * 1 mm にまるめる（スライダーの刻みと同じ。ハンドルと数値入力の表示を一致させる、AC-U2-04）。
 */
export function clampFaceLocation(s: readonly [number, number], dimensions: Vec3): [number, number] {
  const limit = (x: number, half: number): number => {
    const max = Math.round(half * 1000) - 1;
    return Math.min(max, Math.max(-max, Math.round(x * 1000))) / 1000 + 0;
  };
  return [limit(s[0], dimensions[0] / 2), limit(s[1], dimensions[1] / 2)];
}

/** 面のハンドルを受け付けない、面の法線と視線のなす角の下限（表示の値・仮、spec 006 §4）。cos 80°。 */
const MIN_PLANE_FACING = Math.cos(THREE.MathUtils.degToRad(80));
const ARROW_PX = 70;
const SHAFT_PX = 2.2;
const CONE_PX = 7;
const PICK_PX = 9;
const PLANE_PX = 22;
const COLORS: Readonly<Record<MoveHandleKind, number>> = { x: 0xe03131, y: 0x2f9e44, plane: 0x4dabf7 };
const ACTIVE_COLOR = 0xffd43b;

export interface MoveHandles {
  readonly object: THREE.Object3D;
  /** null なら非表示にし、操作も受け付けない */
  readonly update: (state: MoveHandleState | null) => void;
  /** 毎フレーム呼ぶ：画面上の大きさを一定に保つ */
  readonly fitToScreen: () => void;
}

export interface MoveHandleOptions {
  readonly dom: HTMLElement;
  readonly camera: THREE.PerspectiveCamera;
  /** ドラッグで求めた (s_x, s_y)（範囲の制限の前） */
  readonly onDrag: (requested: [number, number]) => void;
}

export function createMoveHandles({ dom, camera, onDrag }: MoveHandleOptions): MoveHandles {
  const root = new THREE.Group();
  root.name = 'move-handles';
  root.visible = false;
  // 面の中心に置き、足の姿勢で回し、画面上で一定の大きさにする組。局所の x・y・z が x_b・y_b・z_b、長さ 1 が ARROW_PX。
  const handles = new THREE.Group();
  const outlineGeometry = new THREE.BufferGeometry();
  outlineGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(5 * 3), 3));
  const outline = new THREE.Line(outlineGeometry, new THREE.LineBasicMaterial({ color: 0x1c7ed6, depthTest: false, transparent: true, opacity: 0.8 }));
  outline.renderOrder = OVERLAY_RENDER_ORDER;
  root.add(handles, outline);

  const material = (color: number): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95, side: THREE.DoubleSide });
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  const visuals = new Map<MoveHandleKind, THREE.Mesh[]>();
  const picks = new Map<THREE.Object3D, MoveHandleKind>();
  const arrow = (kind: 'x' | 'y', direction: THREE.Vector3): void => {
    const group = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(SHAFT_PX / ARROW_PX, SHAFT_PX / ARROW_PX, 1, 8), material(COLORS[kind]));
    shaft.position.y = 0.5;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(CONE_PX / ARROW_PX, (2.4 * CONE_PX) / ARROW_PX, 12), material(COLORS[kind]));
    cone.position.y = 1;
    const pick = new THREE.Mesh(new THREE.CylinderGeometry(PICK_PX / ARROW_PX, PICK_PX / ARROW_PX, 1.15, 8), hidden);
    pick.position.y = 0.575;
    group.add(shaft, cone, pick);
    group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
    handles.add(group);
    visuals.set(kind, [shaft, cone]);
    picks.set(pick, kind);
  };
  arrow('x', new THREE.Vector3(1, 0, 0));
  arrow('y', new THREE.Vector3(0, 1, 0));
  const square = new THREE.Mesh(new THREE.PlaneGeometry(PLANE_PX / ARROW_PX, PLANE_PX / ARROW_PX), material(COLORS.plane));
  square.position.set((PLANE_PX * 0.9) / ARROW_PX, (PLANE_PX * 0.9) / ARROW_PX, 0); // 局所の xy 面 = 接触面
  (square.material as THREE.MeshBasicMaterial).opacity = 0.75;
  handles.add(square);
  visuals.set('plane', [square]);
  picks.set(square, 'plane');
  for (const meshes of visuals.values()) for (const mesh of meshes) mesh.renderOrder = OVERLAY_RENDER_ORDER + 1;

  let state: MoveHandleState | null = null;
  let hovered: MoveHandleKind | null = null;
  let drag: {
    readonly kind: MoveHandleKind;
    readonly start: readonly [number, number];
    readonly startX: number;
    readonly startY: number;
    /** 矢印：画面上の微分 px/m。四角：掴んだ点（ワールド） */
    readonly pxPerMeter: readonly [number, number];
    readonly grabPoint: THREE.Vector3 | null;
  } | null = null;

  const axes = (s: MoveHandleState): { x: THREE.Vector3; y: THREE.Vector3; z: THREE.Vector3 } => {
    const q = new THREE.Quaternion(s.orientation[0], s.orientation[1], s.orientation[2], s.orientation[3]).normalize();
    return {
      x: new THREE.Vector3(1, 0, 0).applyQuaternion(q),
      y: new THREE.Vector3(0, 1, 0).applyQuaternion(q),
      z: new THREE.Vector3(0, 0, 1).applyQuaternion(q),
    };
  };
  /** 接触面の中心（s = 0 の点）= 接触点 − s_x x_b − s_y y_b。 */
  const faceCenter = (s: MoveHandleState): THREE.Vector3 => {
    const { x, y } = axes(s);
    return new THREE.Vector3(...s.contact).addScaledVector(x, -s.faceLocation[0]).addScaledVector(y, -s.faceLocation[1]);
  };

  const repaint = (): void => {
    const active = drag?.kind ?? hovered;
    for (const [kind, meshes] of visuals) {
      for (const mesh of meshes) {
        const m = mesh.material as THREE.MeshBasicMaterial;
        m.color.setHex(kind === active ? ACTIVE_COLOR : COLORS[kind]);
        const base = kind === 'plane' ? 0.75 : 0.95;
        m.opacity = drag && drag.kind !== kind ? 0.2 : base;
      }
    }
  };

  const metersPerPixel = (p: THREE.Vector3): number => {
    const distance = camera.position.distanceTo(p);
    return (2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(dom.clientHeight, 1);
  };
  function fitToScreen(): void {
    if (state) handles.scale.setScalar(ARROW_PX * metersPerPixel(handles.position));
  }

  const update = (next: MoveHandleState | null): void => {
    state = next;
    root.visible = next !== null;
    if (!next) {
      drag = null;
      return;
    }
    const { x, y, z } = axes(next);
    const center = faceCenter(next);
    handles.position.copy(center);
    handles.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    // 接触面の輪郭（ワールドの大きさ）
    const [lx, ly] = next.dimensions;
    const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1], [1, 1]] as const;
    const position = outlineGeometry.getAttribute('position') as THREE.BufferAttribute;
    corners.forEach(([a, b], i) => {
      const p = center.clone().addScaledVector(x, (a * lx) / 2).addScaledVector(y, (b * ly) / 2);
      position.setXYZ(i, p.x, p.y, p.z);
    });
    position.needsUpdate = true;
    outlineGeometry.computeBoundingSphere();
    repaint();
    fitToScreen();
  };

  const toScreen = (p: THREE.Vector3): [number, number] => {
    const v = p.clone().project(camera);
    return [((v.x + 1) / 2) * dom.clientWidth, ((1 - v.y) / 2) * dom.clientHeight];
  };
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const setRay = (event: PointerEvent): void => {
    const rect = dom.getBoundingClientRect();
    pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
  };
  /** 光線と接触面（法線 z_b、面の中心を通る）の交点。面を真横に近い角度から見ているときは null。 */
  const planePoint = (s: MoveHandleState): THREE.Vector3 | null => {
    const { z } = axes(s);
    if (Math.abs(raycaster.ray.direction.dot(z)) < MIN_PLANE_FACING) return null;
    return raycaster.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(z, faceCenter(s)), new THREE.Vector3());
  };
  const pick = (event: PointerEvent): { kind: MoveHandleKind; point: THREE.Vector3 } | null => {
    if (!state) return null;
    setRay(event);
    const hit = raycaster.intersectObjects([...picks.keys()], false)[0];
    return hit ? { kind: picks.get(hit.object)!, point: hit.point } : null;
  };

  dom.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !state) return;
    const hit = pick(event);
    if (!hit) return;
    let pxPerMeter: [number, number] = [0, 0];
    let grabPoint: THREE.Vector3 | null = null;
    if (hit.kind === 'plane') {
      grabPoint = planePoint(state);
      if (!grabPoint) return; // 真横から見ているときは掴まない（カメラ操作に渡す）
    } else {
      const { x, y } = axes(state);
      const axis = hit.kind === 'x' ? x : y;
      const e = 1e-3;
      const a = toScreen(handles.position);
      const b = toScreen(handles.position.clone().addScaledVector(axis, e));
      pxPerMeter = [(b[0] - a[0]) / e, (b[1] - a[1]) / e];
    }
    event.stopImmediatePropagation();
    event.preventDefault();
    drag = { kind: hit.kind, start: state.faceLocation, startX: event.clientX, startY: event.clientY, pxPerMeter, grabPoint };
    dom.setPointerCapture(event.pointerId);
    dom.style.cursor = 'grabbing';
    repaint();
  }, { capture: true });

  dom.addEventListener('pointermove', (event) => {
    if (drag && state) {
      event.stopImmediatePropagation();
      if (drag.kind === 'plane') {
        setRay(event);
        const p = planePoint(state);
        if (!p || !drag.grabPoint) return;
        const { x, y } = axes(state);
        const move = p.sub(drag.grabPoint);
        onDrag(moveFoot(drag.start, move.dot(x), move.dot(y), state.travelRatio));
        return;
      }
      const distance = axisDragDistance([event.clientX - drag.startX, event.clientY - drag.startY], drag.pxPerMeter);
      onDrag(drag.kind === 'x' ? moveFoot(drag.start, distance, 0, state.travelRatio) : moveFoot(drag.start, 0, distance, state.travelRatio));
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

  return { object: root, update, fitToScreen };
}
