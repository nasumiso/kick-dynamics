// KickDynamics Lab の起動（T1.4-01〜）。
import './style.css';
import * as THREE from 'three';
import { toThreeQuaternion, toThreeVector } from './adapters/three-adapter';
import { footPose, footSurfaceRadiusOf } from './kick/foot-placement';
import { inputStatus } from './kick/input-status';
import { applyFormValues, toFormValues } from './kick/kick-form';
import { INITIAL_KICK_STATE, toKickInput, type KickState } from './kick/kick-state';
import { WORKING_BALL, WORKING_FOOT, WORKING_GEOMETRY } from './params/working-values';
import { createBallMesh } from './render/ball-mesh';
import { createContactMarker, installContactPicker } from './render/contact-picker';
import { addField, followSun } from './render/field';
import { createFootGeometry, createFootMesh } from './render/foot-mesh';
import { contactAreaAt, createContactAreaView } from './render/contact-area';
import { createDisplayPanel, DEFAULT_DISPLAY_SETTINGS, type DisplaySettings } from './ui/display-panel';
import { createSceneView } from './render/scene-view';
import { createVelocityArrow, velocityArrowGeometry } from './render/velocity-arrow';
import { createDirectionHandles } from './render/direction-handles';
import { clampFaceLocation, createMoveHandles, footTravelRatio } from './render/move-handles';
import { behindView } from './render/camera-presets';
import { clampHitToRange, directionFromHit, directionTowardContact, hitOffset, limitDirection, onPadSide, padFrame, selectableHit } from './kick/contact-frame';
import { KICK_INPUT_RANGES } from './kick/kick-state';
import { createHitPad, createNotice } from './ui/hit-pad';
import { DEFAULT_TOOL_MODE, grabbableHandles, type ToolMode } from './kick/tool-mode';
import { createToolBar } from './ui/tool-bar';
import type { DirectionAngles } from './units/direction';
import { createContactPanel } from './ui/contact-panel';
import { createKickPanel } from './ui/kick-panel';
import { createParameterPanel } from './ui/parameter-panel';
import { createPlaybackPanel, DEFAULT_CONTACT_PLAYBACK_SPEED } from './ui/playback-panel';
import { applySampledPose, createTrajectoryView, type TrajectoryView } from './render/trajectory-view';
import { createShankMesh } from './render/shank-mesh';
import { createPreviousTrajectoryView, type PreviousTrajectoryView } from './render/previous-trajectory';
import { PreviousKickTracker } from './playback/previous-kick';
import { type ContactPlaybackSpeed, PLAYBACK_SPEEDS, PlaybackClock } from './playback/playback-clock';
import { ballSamplesAt, contactEndTime, contactFootSamples, contactShankSamples, playbackDuration } from './playback/kick-samples';
import { createContactChartPanel } from './ui/contact-chart-panel';
import { DEFAULT_PARAMETER_SET } from './params/default-parameter-set';
import { DEFAULT_SIMULATION_SETTINGS, runKick } from './simulation/run-kick';
import { createSettingsPanel } from './ui/settings-panel';
import type { KickSimulationResult, SimulationSettings } from '@kick-dynamics/physics-core';
import { downloadResult } from './export/result-json';
import { summarize } from './simulation/summary';
import { createResultPanel } from './ui/result-panel';

const viewport = document.querySelector<HTMLElement>('#viewport');
const panel = document.querySelector<HTMLElement>('#panel');
if (!viewport || !panel) throw new Error('#viewport or #panel element is missing');
const elevationRange = KICK_INPUT_RANGES.footElevation;
const footAngles = (state: KickState): DirectionAngles => ({ azimuth: state.footAzimuth, elevation: state.footElevation });
const view = createSceneView(viewport);
const sun = addField(view.scene);

const radius = WORKING_BALL.radius;
const ball = createBallMesh(radius);
ball.position.set(0, radius, 0);
view.scene.add(ball);

const marker = createContactMarker(radius);
ball.add(marker);
const foot = createFootMesh(WORKING_FOOT);
view.scene.add(foot);
const footAxes = foot.getObjectByName('foot-axes')!;
/** いま描いている足の面の曲率半径（平らな面は null）。面接触の丸い足の面では、足の形も描き分ける（P3-D1、表示だけ）。 */
let drawnSurfaceRadius: number | null = null;
function showFootSurface(footSurfaceRadius: number | null): void {
  if (footSurfaceRadius === drawnSurfaceRadius) return;
  drawnSurfaceRadius = footSurfaceRadius;
  foot.geometry.dispose();
  foot.geometry = createFootGeometry(WORKING_FOOT.shape.dimensions, footSurfaceRadius);
}
// 面接触の接触域（表示だけ、P3-D1）：接触の再生中だけ、接触の履歴の円を描く。
const contactArea = createContactAreaView();
view.scene.add(contactArea.object);
// 下腿（表示だけ、P2-D1）：脚のモデルの接触の再生中だけ、接触の履歴の姿勢で描く。
const shank = createShankMesh(DEFAULT_PARAMETER_SET.shankLength.value!, DEFAULT_PARAMETER_SET.shankCenterOfMassRatio.value!);
shank.visible = false;
view.scene.add(shank);
const velocityArrow = createVelocityArrow();
view.scene.add(velocityArrow.object);
// 方向のハンドル（spec 003 §4）。接触点のピッキングより先に登録し、掴んだときはクリックとカメラ操作に渡さない。
const directionHandles = createDirectionHandles({
  dom: view.renderer.domElement, camera: view.camera, elevationRange, onDrag: (requested) => setDirection(requested),
});
view.scene.add(directionHandles.object);
view.onFrame(() => directionHandles.fitToScreen()); // 画面上で一定の大きさに保つ
// 足の接触面の移動ハンドル（spec 006 §4、打点のモード）。ドラッグで足を動かし、(s_x, s_y) を変える。
const moveHandles = createMoveHandles({
  dom: view.renderer.domElement, camera: view.camera, onDrag: (requested) => {
    kick = { ...kick, footContactLocation: clampFaceLocation(requested, WORKING_FOOT.shape.dimensions) };
    kickPanel.setValues(toFormValues(kick));
    render();
  },
});
view.scene.add(moveHandles.object);
view.onFrame(() => moveHandles.fitToScreen());
// 打点パッドと知らせ（3D ビューの右下・上に重ねる）
const notice = createNotice();
/** 打点パッドの視点の水平の向き（カメラから注視点への向きの方位角）。カメラが真上にあるときは前の値を使う。 */
let padAzimuth = 0;
function cameraAzimuth(): number {
  const x = view.controls.target.x - view.camera.position.x;
  const z = view.controls.target.z - view.camera.position.z;
  return Math.hypot(x, z) > 1e-6 ? Math.atan2(z, x) : padAzimuth;
}
const hitPad = createHitPad(radius, ([a, b]) => {
  if (clock !== null) return;
  const angles = footAngles(kick);
  const front = onPadSide(kick.contactDirection, padAzimuth);
  const from = front ? hitOffset(kick.contactDirection, padFrame(padAzimuth)) : null;
  const hit = clampHitToRange(a, b, padAzimuth, angles, from);
  if (!hit) return;
  kick = { ...kick, contactDirection: directionFromHit(hit[0], hit[1], padFrame(padAzimuth)) };
  render();
});
/** 打点パッドの表示：カメラの水平の向きから見た今の接触点と、今の足の移動方向で選べる範囲。 */
function showHitPad(enabled: boolean): void {
  const angles = footAngles(kick);
  const az = padAzimuth;
  hitPad.show(hitOffset(kick.contactDirection, padFrame(az)), onPadSide(kick.contactDirection, az), enabled,
    (a, b) => selectableHit(a, b, az, angles));
}
// カメラを回したら、打点パッドの視点も合わせる。
view.onFrame(() => {
  const az = cameraAzimuth();
  if (Math.abs(az - padAzimuth) < 1e-4) return;
  padAzimuth = az;
  showHitPad(clock === null);
});
padAzimuth = cameraAzimuth();
// 操作モード（spec 006 §3）：3D ビューのハンドルをモードで切り替える。モードはキックとリセットで変わらない。
let toolMode: ToolMode = DEFAULT_TOOL_MODE;
const toolBar = createToolBar(toolMode, (mode) => {
  toolMode = mode;
  toolBar.show(mode);
  render();
});
viewport.append(notice.root, hitPad.root, toolBar.root);

const contactPanel = createContactPanel();
panel.append(contactPanel.root);

let kick: KickState = INITIAL_KICK_STATE;
/** 計算の設定（力項の ON/OFF、AC-11）。変更は次のキックから反映する。 */
let settings: SimulationSettings = DEFAULT_SIMULATION_SETTINGS;
/** 軌道の再生クロック。null 以外の間（再生後も「初期位置に戻す」まで）は、ボールが入力時の位置にない。 */
let clock: PlaybackClock | null = null;
let speed: number = PLAYBACK_SPEEDS[0];
/** 前回の軌道の重ね描き（FR-22 の最小版、表示だけ）。どの軌道を重ねるかは PreviousKickTracker の規則による。 */
const previousKicks = new PreviousKickTracker();
let previousView: PreviousTrajectoryView | null = null;
/** 重ね描きを今の状態（再生中か、表示の設定）に合わせる。重ねる軌道が変わったら、前のジオメトリとマテリアルを解放して作り直す。 */
function updatePreviousTrajectory(): void {
  const target = display.previousTrajectory ? previousKicks.overlay(clock !== null) : null;
  if ((previousView?.trajectory ?? null) === target) return;
  if (previousView) {
    view.scene.remove(previousView.object);
    previousView.dispose();
    previousView = null;
  }
  if (target) {
    previousView = createPreviousTrajectoryView(target);
    view.scene.add(previousView.object);
  }
}
/** 足の移動方向を変える（spec 003 §4）。接触点は動かさず、打点が上限を超える向きへは範囲の端で止める。 */
function setDirection(requested: DirectionAngles): void {
  const limited = limitDirection(footAngles(kick), requested, kick.contactDirection, elevationRange);
  kick = { ...kick, footAzimuth: limited.azimuth, footElevation: limited.elevation };
  kickPanel.setValues(toFormValues(kick));
  render();
}
const kickPanel = createKickPanel(toFormValues(kick), (values) => {
  const next = applyFormValues(kick, values);
  const requested = footAngles(next);
  kick = { ...next, footAzimuth: kick.footAzimuth, footElevation: kick.footElevation };
  setDirection(requested);
});
panel.append(kickPanel.root);
/** 表示の設定（表示専用）。変更はすぐに反映する。 */
let display: DisplaySettings = DEFAULT_DISPLAY_SETTINGS;
// 足の移動方向の水平成分の真後ろから見る視点（V キー、spec 003 §4）。ボールが動いた後は、今のボールの位置を基準にする。
function viewBehindFoot(): void {
  const { position, target } = behindView([ball.position.x, ball.position.y, ball.position.z], kick.footAzimuth);
  view.camera.position.set(...position);
  view.controls.target.set(...target);
  view.controls.update();
}
panel.append(createDisplayPanel(display, (next) => { display = next; render(); }, viewBehindFoot));
panel.append(createSettingsPanel(settings, DEFAULT_PARAMETER_SET, (next) => {
  settings = next;
  render(); // 足の面の形で、足の置き方と入力の妥当性が変わる（05 §6.16.3）
}));
panel.append(createParameterPanel(DEFAULT_PARAMETER_SET));

/** 入力の状態を 3D ビューとパネルに反映する。 */
function render(): void {
  // 足の配置（AC-03）：接触面の法線が接触法線と一致するように置く（丸い足の面では 05 §6.16.3 の置き方）。
  const input = toKickInput(kick);
  const surfaceRadius = footSurfaceRadiusOf(settings, DEFAULT_PARAMETER_SET);
  const status = inputStatus(input, WORKING_GEOMETRY, surfaceRadius);
  const pose = footPose(input, WORKING_GEOMETRY, surfaceRadius);
  // ボールに実際に当たる向き。丸い足の面で打点が面の中心にないときだけ、入力の d と違う。
  const offCenter = surfaceRadius !== null && Math.hypot(...kick.footContactLocation) > 0;
  const hit = offCenter && pose.ok ? pose.value.hitDirection : kick.contactDirection;
  contactPanel.show(kick.contactDirection, offCenter ? hit : null);
  kickPanel.showStatus(status.message, status.ok);
  // 再生中・再生後は、接触点と足を入力時のボール（原点で静止）を前提に置けないため表示しない。
  const atRest = clock === null;
  toThreeVector(hit, marker.position).multiplyScalar(radius);
  marker.visible = atRest;
  // 足の速度 v_A^p の矢印（入力の確認用）。ボールは原点で静止している前提で接触点を求める。
  const arrow = atRest ? velocityArrowGeometry([0, radius, 0], radius, hit, input.footContactPointVelocity) : null;
  velocityArrow.update(arrow);
  directionHandles.setInteractive(grabbableHandles(toolMode).rotateGizmo);
  directionHandles.update(arrow ? { contact: arrow.origin, d: kick.contactDirection, angles: footAngles(kick) } : null);
  showHitPad(atRest);
  foot.visible = display.foot && atRest && pose.ok;
  shank.visible = false;
  contactArea.update(null);
  if (atRest) showFootSurface(surfaceRadius);
  if (atRest && pose.ok) {
    toThreeVector(pose.value.position, foot.position);
    toThreeQuaternion(pose.value.orientation, foot.quaternion);
  }
  // 打点のモードでは、足の物体座標の軸（同じ色の矢印）を隠し、移動ハンドルと見分けやすくする（表示だけ）。
  footAxes.visible = !grabbableHandles(toolMode).moveHandle;
  moveHandles.update(atRest && pose.ok && grabbableHandles(toolMode).moveHandle
    ? { contact: pose.value.facePoint, travelRatio: footTravelRatio(radius, surfaceRadius), orientation: pose.value.orientation, faceLocation: kick.footContactLocation, dimensions: WORKING_FOOT.shape.dimensions }
    : null);
  if (clock !== null) showContactBodies(clock.t);
  updatePreviousTrajectory();
}

/**
 * 有限時間の接触の再生中（0 ≤ t < t_c）は、足と下腿を接触の履歴の姿勢で描く（P2-D1）。接触の後（t ≥ t_c）の足・下腿は計算していないため描かない。
 * 境界は kick-samples.ts（t < t_c は接触の履歴）・再生時刻の表示と同じ。瞬間衝突では、再生中に足を描かない（Phase 1 と同じ）。
 */
function showContactBodies(t: number): void {
  const contact = lastResult?.contact ?? null;
  const inContact = contact !== null && t < contact.duration;
  foot.visible = display.foot && inContact;
  // 足の面の形は、いまの設定ではなく、再生している結果に合わせる（設定の変更は次のキックから）。
  if (contact !== null) showFootSurface(contact.area?.footSurfaceRadius ?? null);
  if (inContact) applySampledPose(foot, contactFootSamples(contact.history), t);
  contactArea.update(inContact ? contactAreaAt(contact.history, t) : null);
  const shankSamples = inContact ? contactShankSamples(contact.history) : null;
  shank.visible = display.foot && shankSamples !== null;
  if (shankSamples) applySampledPose(shank, shankSamples, t);
}

installContactPicker(view.renderer.domElement, view.camera, ball, (d) => {
  // 接触点はボールが初期位置で静止しているときだけ指定できる（再生後は「初期位置に戻す」で戻る）。
  if (clock !== null) return;
  // 接触点を優先し、打点が上限を超える向きなら方向を範囲内へ寄せる（spec 003 §4）。
  const angles = directionTowardContact(d, footAngles(kick), elevationRange);
  if (angles.azimuth !== kick.footAzimuth || angles.elevation !== kick.footElevation) {
    notice.show('この接触点では今の足の向きが範囲外のため、足の移動方向を範囲の端へ寄せました。');
  }
  kick = { ...kick, contactDirection: d, footAzimuth: angles.azimuth, footElevation: angles.elevation };
  kickPanel.setValues(toFormValues(kick));
  render();
});
render();

// キックの実行と軌道の再生（T1.5-02）。再生時刻は描画の時計（performance.now）で進め、物理の時間刻みとは独立。
/** 直前のキックの結果（再生と保存に使う、T1.5-06） */
let lastResult: KickSimulationResult | null = null;
/** 接触中の再生速度（表示だけ、P2-D1） */
let contactSpeed: ContactPlaybackSpeed = DEFAULT_CONTACT_PLAYBACK_SPEED;
/** 接触の終わりの時刻 t_c（瞬間衝突では null） */
let contactEnd: number | null = null;
/** 直前の描画フレームの時刻 ms。再生・再開・リプレイのときは現在時刻に戻し、操作前の経過時間（計算時間を含む）を再生時刻に加えない。 */
let lastFrame = performance.now();
let duration = 0;
let trajectoryView: TrajectoryView | null = null;
// ボールを動かすときは、カメラも同じだけ平行移動する（視点の向きと距離はユーザーの操作のまま）。
const previous = new THREE.Vector3();
function followBall(move: () => void): void {
  previous.copy(ball.position);
  move();
  followSun(sun, ball.position);
  const delta = ball.position.clone().sub(previous);
  view.camera.position.add(delta);
  view.controls.target.add(delta);
}
/**
 * キックが失敗したとき、前回の再生の状態をすべて片付けて初期位置に戻す。結果パネル・グラフを消したのに前回の軌道・足・下腿が
 * 再生され続けたり、一時停止・リプレイを押せたりしないように、再生クロック・結果・軌道の表示（GPU の資源を含む）を捨てる。
 */
function clearPlayback(): void {
  clock = null;
  lastResult = null;
  contactEnd = null;
  duration = 0;
  if (trajectoryView) {
    view.scene.remove(trajectoryView.object);
    trajectoryView.dispose();
    trajectoryView = null;
  }
  playback.showPlaying(null);
  followBall(() => ball.position.set(0, radius, 0));
  ball.quaternion.identity();
  playback.showTime(0, duration, contactEnd);
  contactCharts.setTime(0);
  render();
}
function resetBall(): void {
  clock = null;
  playback.showPlaying(null);
  if (trajectoryView) trajectoryView.object.visible = false;
  followBall(() => ball.position.set(0, radius, 0));
  ball.quaternion.identity();
  playback.showTime(0, duration, contactEnd);
  contactCharts.setTime(0);
  render();
}
const playback = createPlaybackPanel(
  () => {
    // 入力はボールが原点で静止した状態を前提にするため、再生後のキックも初期位置から計算する（入力の状態は変えない）。
    const outcome = runKick(kick, DEFAULT_PARAMETER_SET, settings);
    if (!outcome.ok) {
      playback.showMessage(outcome.reason, false);
      resultPanel.show(null);
      contactCharts.show(null);
      playback.showSavable(false);
      clearPlayback();
      return;
    }
    const result = outcome.result;
    previousKicks.recordSuccess(result.trajectory);
    resultPanel.show(result);
    contactCharts.show(result.contact?.history ?? null);
    lastResult = result;
    playback.showSavable(true);
    const trajectory = result.trajectory;
    duration = playbackDuration(result);
    contactEnd = contactEndTime(result);
    if (trajectoryView) {
      view.scene.remove(trajectoryView.object);
      trajectoryView.dispose(); // createTrajectoryView はキックごとに新しいジオメトリとマテリアルを作る
    }
    trajectoryView = createTrajectoryView(trajectory);
    view.scene.add(trajectoryView.object);
    playback.showMessage(summarize(outcome.result), true);
    // 前回の再生の着地点などから開始位置へ移るときも、カメラを同じだけ動かす。
    followBall(() => applySampledPose(ball, ballSamplesAt(result, 0), 0));
    trajectoryView.update(0, ball.position);
    clock = new PlaybackClock(duration, contactEnd);
    clock.setSpeed(speed);
    clock.setSlowRate(contactSpeed);
    clock.play();
    lastFrame = performance.now();
    playback.showPlaying(true);
    playback.showTime(0, duration, contactEnd);
    contactCharts.setTime(0);
    // 入力の表示（接触点・矢印・ハンドル・打点パッド）を隠し、足は接触の履歴で描く（瞬間衝突では隠す）。
    render();
  },
  resetBall,
  {
    // 一時停止・再開（終わりまで再生した後の「再開」は最初から）
    togglePause: () => {
      if (!clock) return;
      if (clock.playing) clock.pause();
      else {
        clock.play();
        lastFrame = performance.now();
      }
      playback.showPlaying(clock.playing);
    },
    // リプレイ：同じ軌道を最初から再生する（計算し直さない、AC-08）
    replay: () => {
      if (!clock) return;
      clock.replay();
      lastFrame = performance.now();
      playback.showPlaying(true);
    },
    // 再生速度：再生時刻の進め方だけを変える（計算結果は変わらない、AC-07）
    save: () => {
      if (lastResult) downloadResult(lastResult);
    },
    setSpeed: (value) => {
      speed = value;
      clock?.setSpeed(value);
    },
    setContactSpeed: (value) => {
      contactSpeed = value;
      clock?.setSlowRate(value);
    },
  },
);
panel.insertBefore(playback.root, panel.lastElementChild);
const resultPanel = createResultPanel();
panel.insertBefore(resultPanel.root, panel.lastElementChild);
const contactCharts = createContactChartPanel();
panel.insertBefore(contactCharts.root, resultPanel.root);
playback.showTime(0, duration, contactEnd);
view.onFrame(() => {
  const now = performance.now();
  const frameSeconds = (now - lastFrame) / 1000;
  lastFrame = now;
  if (clock === null || lastResult === null) return;
  const wasPlaying = clock.playing;
  clock.tick(frameSeconds);
  if (wasPlaying && !clock.playing) playback.showPlaying(false);
  const result = lastResult;
  const t = clock.t;
  followBall(() => applySampledPose(ball, ballSamplesAt(result, t), t));
  trajectoryView?.update(t, ball.position);
  showContactBodies(t);
  contactCharts.setTime(t);
  playback.showTime(t, duration, contactEnd);
});
