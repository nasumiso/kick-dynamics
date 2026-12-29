# 04 アーキテクチャ

> 状態：初版・草案（2026-10-18）。Phase 2（有限時間の接触・脚のモデル・Lab の接触の表示・結果の JSON 版 2）と、Phase 3 の面接触（Lab の選択・表示、結果の JSON 版 3）まで反映（2026-12-28）。本書はアーキテクチャ・パッケージ構成・依存ルール・Core API 草案の正本です。数式は [05-physics-model.md](05-physics-model.md) を参照し、ここには複製しません。

## 1. 原則

1. **Core の独立**：物理計算（KickDynamics Core）は描画・UI・ブラウザ API から独立した純粋な計算モジュールとする（[ADR-0002](decisions/0002-independent-physics-core.md)）。
2. **素のデータで受け渡す**：Core の入出力は、シリアライズ可能な素のデータ（数値・配列・プレーンオブジェクト）とする。
3. **事前計算と再生**：Phase 1 ではキック 1 回分の軌道を Core で事前計算し、Lab はそれを再生する。
4. **物理時間と描画時間の分離**：物理の時間刻みは固定で、描画 FPS や再生速度に依存しない。
5. **差し替え可能性**：接触ソルバー・空力モデル・積分法はインタフェース越しに差し替えられるようにし、将来の Phase の拡張や WASM 実装への置換を妨げない。

## 2. 構成要素と責務

| 構成要素 | 場所 | 責務 | 持たない責務 |
|---|---|---|---|
| KickDynamics Core（仮称） | `packages/physics-core/` | 剛体状態、接触ソルバー、飛翔・接地の時間積分、測定値計算、診断値、パラメータセットの型 | 描画、DOM、入力イベント、表示単位への変換、Three.js 型 |
| KickDynamics Lab（仮称） | `apps/web/` | 3D 描画（Three.js）、入力 UI、表示単位への変換、Core 型 ↔ Three.js 型の変換、再生（補間・再生速度）、結果の出力 | 物理計算、物理的な補正 |
| 検証ツール（候補） | `tools/validation/` | 検証シナリオの実行、パラメータスイープ、検証レポートの生成、（将来）実測データとの比較 | 描画、UI |

検証ツールを独立パッケージにするか、Core のテストと Node スクリプトで十分かは未決定（M1.5 で判断）。

## 3. パッケージ構造案

```text
apps/web/                     # KickDynamics Lab
  index.html
  src/
    main.ts                   # 起動
    render/                   # Three.js のシーン・メッシュ・カメラ
    ui/                       # 入力パネル、パラメータパネル、結果パネル
    adapters/                 # Core 型 ↔ Three.js 型の変換（座標系の対応を含む）
    units/                    # 表示単位への変換（km/h、rpm、度）
    playback/                 # 再生クロック、補間、再生速度、リプレイ
packages/physics-core/        # KickDynamics Core
  src/
    math/                     # Vec3、Mat3、Quat
    bodies/                   # 剛体状態、慣性テンソル、力学量（運動量・エネルギー）
    contact/                  # 衝撃ベースの接触ソルバー、接触幾何
    flight/                   # 力モデル（重力・抗力・マグヌス・回転減衰）、積分器
    ground/                   # 地面イベント、バウンド、転がり
    simulation/               # 接触 → 飛翔 → 接地のパイプライン
    metrics/                  # 測定値の計算
    params/                   # パラメータセット（値・出典・確からしさ）
    index.ts                  # 公開 API
  test/                       # VER 項目のテスト
tools/validation/             # 候補：検証スクリプトとレポート生成
```

- ワークスペースは **npm workspaces** で管理する（決定：[ADR-0004](decisions/0004-npm-workspaces-and-initial-dependencies.md)、OQ-16）。ルートの `package.json` に `"workspaces": ["apps/*", "packages/*"]` を置き、`package-lock.json` をコミットする。承認済みの依存パッケージも ADR-0004 を参照。
- 結果の出力（暫定、T1.5-06、`apps/web/src/export/result-json.ts`）：JSON 1 ファイル（OQ-19、[ADR-0006](decisions/0006-result-json-format.md)）。最上位は `schema`（`kickdynamics-result`）・`schemaVersion`（1）・`exportedAt`・`units`（`SI`）・`modelVersion`・`input`（`KickInput`）・`parameters`（`ParameterSet` をメタデータごと）・`settings`（`SimulationSettings`）・`result`（`impact`・`metrics`・`warnings`・`trajectory`）。`trajectory` は `Trajectory` の各 `Float64Array` を数値の配列にし、`sampleCount` を加えたもの。出力した `input`・`parameters`・`settings` で `simulateKick` を再実行すると同じ結果になる（AC-14）。形式を変えたら `schemaVersion` を上げる。
- `apps/web` の実装（暫定、M1.4）：上の構成に加え、`kick/`（キック入力の状態・表示単位 ↔ SI の変換・足の配置・入力の妥当性）と `params/`（Lab が Core を呼ぶための作業値と、表示用のパラメータセットのスタブ）を置いた。UI は素の DOM で組み、UI ライブラリは使わない（OQ-17）。足の配置と入力の妥当性は Core の `buildImpactSetup` で求め、Lab 側で物理の式を持たない。パッケージ名は `@kick-dynamics/web`（暫定）。
- パッケージ名：Core は `@kick-dynamics/physics-core`（暫定、T1.1-02）。Core の `exports` はビルドせずに `src/index.ts` を指す（Lab は Vite で、テストは Vitest で直接 TypeScript を読む）。

## 4. 依存ルール

```mermaid
flowchart TD
  web["apps/web (Lab)"] --> core["packages/physics-core (Core)"]
  web --> three["three"]
  val["tools/validation"] --> core
  core -.->|禁止| three
  core -.->|禁止| dom["DOM / WebGL / ブラウザ API / UI フレームワーク"]
```

- Core は他のワークスペースパッケージにも外部パッケージにも依存しない（ランタイム依存ゼロが原則。開発依存は TypeScript とテストランナーのみを想定）。
- 強制方法（候補）：
  - Core の `tsconfig` の `lib` に `DOM` を含めない（DOM の型を使うと型検査で失敗する）。
  - Core の `package.json` に `dependencies` を持たない。
  - import 文の検査（lint ルール、または簡単なスクリプト）。lint ツールの導入は依存の追加にあたるため、採否はユーザーの承認後に決める。
- 採用した強制方法（T1.1-03）：上記の `lib`・`dependencies` に加え、依存を追加しないスクリプト `packages/physics-core/scripts/check-boundary.mjs`（`npm run check:boundary`）で、`src/` の import 指定子が相対パスだけであることを検査する（`three`、`node:` 組み込みモジュールなど外部への参照をすべて禁止）。

## 5. データフロー

```mermaid
flowchart LR
  ui["UI 入力（表示単位）"] -->|"SI へ変換"| input["KickInput"]
  params["ParameterSet（値・出典・確からしさ）"] --> sim
  input --> sim["simulateKick"]
  subgraph core ["Core"]
    sim --> setup["buildImpactSetup：接触幾何"]
    setup --> impact["solveImpact：瞬間衝突"]
    impact --> flight["simulateFlight：飛翔・接地"]
    flight --> metrics["computeMetrics"]
  end
  metrics --> result["KickSimulationResult"]
  result --> playback["再生コントローラ：補間・再生速度"]
  playback --> render["Three.js 描画"]
  result --> hud["測定値・診断の表示（表示単位へ変換）"]
  result --> export["ファイル出力"]
  result --> report["検証ツール"]
```

## 6. Core 公開 API 草案

> **草案**。名前と細部は M1.1 で確定する。以下は方針を示すための型スケッチであり、実装ではない。
> データ表現は決定済み（OQ-15、2026-10-18）：API の `Vec3`・`Quat`・`Mat3` は readonly のタプル、時系列の `Trajectory` は `Float64Array`。積分ループ内部の表現は、計測で必要と分かった場合に限って最適化する（API の形は変えない）。

```ts
type Vec3 = readonly [number, number, number];
type Quat = readonly [number, number, number, number]; // [x, y, z, w]（ADR-0005）
type Mat3 = readonly [number, number, number, number, number, number, number, number, number]; // 行優先：要素 (i, j) は m[3 * i + j]（決定、T1.1-05）

interface RigidBodyState {
  position: Vec3;        // m（ワールド座標、重心）
  orientation: Quat;     // 物体座標 → ワールド座標の回転
  linearVelocity: Vec3;  // m/s
  angularVelocity: Vec3; // rad/s（ワールド座標で表す）
}

interface BallParams { mass: number; radius: number; inertiaCoefficient: number } // 05 §5.1
interface FootParams { mass: number; inertiaBody: Mat3; shape: FootShape }       // 05 §5.2
type FootShape = { kind: 'box'; dimensions: Vec3 }; // [L_x, L_y, L_z] m。接触面は +z_b 面（05 §5.2）

type FootModel = 'finite-mass' | 'kinematic-wall';

// UI の入力を物理的に整合した衝突直前状態へ変換する前の入力。各項目の定義は 05 §6.2 の表。
interface KickInput {
  contactDirection: Vec3;              // d：ボール中心 → 接触点の単位ベクトル
  footRollAboutNormal: number;         // φ：接触法線まわりの足の回転角 rad
  footContactLocation: readonly [number, number]; // (s_x, s_y)：接触面上の接触位置 m
  footContactPointVelocity: Vec3;      // v_A^p：接触点での足の速度 m/s
  footAngularVelocity: Vec3;           // ω_A：rad/s（既定 0）
  footModel: FootModel;
}

interface ImpactSetup {        // 物理的に整合した衝突直前状態（05 §6.2）
  ball: RigidBodyState;
  foot: RigidBodyState;
  contactPoint: Vec3;
  contactNormal: Vec3;         // 足 → ボール
}

interface ImpactResult {
  impulse: Vec3;               // ボールに加わる衝撃量 N·s
  regime: 'separating' | 'stick' | 'slide';
  ballAfter: RigidBodyState;
  footAfter: RigidBodyState;
  diagnostics: ImpactDiagnostics; // 運動エネルギー・運動量・角運動量の前後、警告
}

interface Trajectory {         // 構造体の配列ではなく、配列の構造体（WASM・Worker 転送向き）
  time: Float64Array;          // s。単調非減少。同じ時刻が続くのは接地の処理の前後だけ（決定、2026-10-18、T1.2-08）
  position: Float64Array;      // 3N
  linearVelocity: Float64Array;   // 3N
  orientation: Float64Array;   // 4N
  angularVelocity: Float64Array;  // 3N
  events: SimEvent[];          // impact / ground-contact / roll-start / stop / max-time など。各イベントはその時刻のサンプルの添字 sampleIndex を持つ
}

interface KickSimulationResult {
  modelVersion: string;
  input: KickInput;
  parameters: ParameterSet;    // 値・単位・出典・確からしさ（05 §10）
  settings: SimulationSettings; // 最大時間・接地時刻の打ち切り幅・力項の ON/OFF・接地の扱い（Δt は ParameterSet の P-18。T1.5-01）
  impact: ImpactResult;
  trajectory: Trajectory;
  metrics: KickMetrics;        // 05 §9
  warnings: SimWarning[];
}

// 一括 API（Lab が使う）
declare function simulateKick(
  input: KickInput, parameters: ParameterSet, settings: SimulationSettings,
): SimResult<KickSimulationResult>;

// 段階 API（テスト・検証ツールが使う）
declare function buildImpactSetup(input: KickInput, parameters: ParameterSet): SimResult<ImpactSetup>; // 実装は ImpactGeometryParameters を受け取る（T1.3-06）
declare function solveImpact(setup: ImpactSetup, parameters: ParameterSet, model: FootModel): SimResult<ImpactResult>;
declare function simulateFlight(ball: RigidBodyState, parameters: ParameterSet, settings: SimulationSettings): SimResult<Trajectory>;
declare function computeMetrics(impact: ImpactResult, trajectory: Trajectory, parameters: ParameterSet): KickMetrics;

type SimResult<T> = { ok: true; value: T } | { ok: false; error: SimError };
```

方針：

- 想定内の入力エラー（離反方向の足速度、範囲外のパラメータなど）は例外ではなく `SimResult` のエラー値で返す。プログラムの誤りは例外でよい。
- `ParameterSet` は値とメタデータ（単位・出典・確からしさ・適用条件）を持つ。Core の計算は値のみを使い、メタデータはそのまま結果に含めて UI と出力へ渡す。
- 各力項の ON/OFF とモデル選択（定数 `C_D` か関数かなど）は `SimulationSettings` 側（`FlightForceSettings`）に置き、物理定数（$g$、$\rho$、$\eta$、風速）は `FlightEnvironment` として渡す。どちらもパイプライン（T1.5-01）で `ParameterSet` の値から組み立てる（暫定、T1.2-01、`packages/physics-core/src/flight/types.ts`）。
- 飛翔と地面イベント（T1.2-07。接地の処理を関数で渡す設計は決定、2026-10-18。`packages/physics-core/src/flight/ground-events.ts`）：`simulateFlightRun(ball, …, settings, onGroundContact)` が 05 §7.7 の地面イベントを扱う。設定は `FlightSimulationSettings`（Δt、最大時間 `maxTime`、二分法の打ち切り幅 `eventTimeTolerance` = $\delta_t$）。接地の処理（05 §8 のバウンドなど）は `GroundContactHandler`（接地時刻と $y$ を $R$ に射影した状態を受け取り、終了か処理後の状態を返す）として渡し、既定は最初の接地で終了する。バウンドは T1.3-07 でこの形の処理として実装する。処理の関数は Core の内部（パイプライン）で組み立てるもので、§9 の「境界にコールバックを置かない」方針の対象である `simulateKick` の引数には出さない。飛翔の開始時に $h \le 0$ かつ $v_y \le 0$ の場合は、開始時刻に地面上の処理を行い、`ground-contact` ではなく `start-on-ground` のイベントとして記録する（05 §7.7 の「初期状態」。Codex のレビュー指摘により修正、2026-10-18）。終了条件のうち「領域外」は、領域の定義が未決定のため実装していない（OQ-25）。
- 軌道データ（暫定、T1.2-08、`packages/physics-core/src/flight/trajectory.ts`）：サンプルは時刻の格子 $k\Delta t$ の全ステップと、イベントの時刻の状態（接地では処理の前と後の 2 つ、同じ時刻）。サンプリング間隔を Δt より粗くする設定は持たない（OQ-12）。現在の実装の `simulateFlight` は `ParameterSet` ではなく、ボールの物性・`FlightEnvironment`・`FlightSimulationSettings`・接地の処理を受け取る段階 API で、`ParameterSet` からの組み立てはパイプライン（T1.5-01）で行う。係数の評価などのエラーがありうるため、戻り値は `SimResult<Trajectory>` とした。現時点のイベントは `ground-contact`・`start-on-ground`・`roll-start`・`stop`・`max-time`（`impact` は M1.5）。
- 接触ソルバー（暫定、T1.3-02、`packages/physics-core/src/contact/`）：`solveImpact` は `ParameterSet` ではなく、ボール・足の物性と $e$、$\mu$、$\varepsilon_t$ をまとめた `ContactParameters` を受け取る段階 API とし、`ParameterSet` からの組み立てはパイプライン（T1.5-01）で行う。解けない構成（05 §6.8）や係数の範囲外があるため、戻り値は `SimResult<ImpactResult>` とした。`SimError` は診断値を入れる任意の `details` を持つ（解けない衝突の $\mathbf u^-$、$\mathbf K$、$\mathbf J^{*}$ など）。運動学的な物体（無限質量の足・地面）は、$1/m$ と $\mathbf I^{-1}$ を 0 とした慣性で同じ計算に通す。有限質量の足の姿勢 $q$ は、$q\,\mathbf v\,q^{-1}$ が $|q|$ に依存しないため $q/|q|$ として慣性テンソルの回転に使い、$|q|$ が 0 または有限でない場合は `invalid-input` を返す（ボールの姿勢も同様に、零・非有限のノルムは `invalid-input`）。慣性テンソルの対称性は許容幅を置かずに厳密に判定し、`inertiaWorld` は丸め誤差による非対称を除くため対称部分 $\tfrac12(\mathbf A+\mathbf A^{\mathsf T})$ を返す。
- 地面バウンド（暫定、T1.3-07、`packages/physics-core/src/ground/bounce.ts`）：地面は無限質量で静止した物体として、足–ボールと共通の `solveContact` で解く（05 §8.1）。`groundBounceHandler` は飛翔の `GroundContactHandler` で、飛翔中の接地と、開始時に地面へ向かう速度を持つ場合（05 §8.3、`start-on-ground`）の両方を処理する。転がりを含む通常の計算には `groundHandler` を使い、`groundBounceHandler` はバウンドだけの処理として残す。
- 転がりと停止（暫定、T1.3-08、`packages/physics-core/src/ground/rolling.ts`）：`groundHandler(ball, GroundParameters)` は係数・閾値を検証して `SimResult<GroundContactHandler>` を返す（値は未決定で、Core は既定値を持たない）。処理は、$|u_n^-| \le v_{\text{rest}}$（または $e_g = 0$）なら $e_g = 0$ の衝突の後に $y = R$、$v_y = 0$ とした状態と、転がりのモデル `GroundRolling`（`advance`・`isStopped`）を `{ kind: 'roll' }` で返す。飛翔はそれ以降、`advance` で各ステップを進め（転がりの間は抗力だけを使い、マグヌス力・回転減衰は使わない。抗力の ON/OFF は計算の設定に従う。鉛直軸まわりの回転は、接地面のねじり摩擦（P-29、`RollingParameters` の `spinFrictionLength`）で減らす。05 §8.2、2026-11-14 に改定）、ステップの終了時に `isStopped` が真なら `stop` イベントで終える。転がりに移る接地では、接地のイベント（`response: 'roll'`）の後に、転がりに入った状態のサンプルを指す `roll-start` が同じ時刻で続く。条件 $e_g v_{\text{rest}} \ge g\Delta t/2$ は、`GroundContact` に渡す飛翔の `timeStep` で接地のたびに確認する（Δt の食い違いを避けるため）。測定値の `totalDistance` は `stop` イベントの位置から求める（05 §9）。
- 一括計算（暫定、T1.5-01、`packages/physics-core/src/pipeline/`）：`simulateKick(input, parameters, settings)` は次の順に処理する。
  1. `ParameterSet` から各段階のパラメータ（`ImpactGeometryParameters`、`ContactParameters`、`FlightEnvironment`、`FlightSimulationSettings`、`GroundParameters`）を組み立てる。
  2. 計算に使うパラメータの値が未決定（`null`）なら、その ID の一覧を `details.missing` に入れて `invalid-parameter` で返す。
  3. 05 §10.3 の範囲（仮置き）を入口で検証する。
  4. `buildImpactSetup` → `solveImpact` → `simulateFlight` → `computeMetrics` の順に呼ぶ。

  補足：
  - **時刻の基準**：時刻 0 が衝突の瞬間で、軌道のサンプル 0 は `impact.ballAfter`（VER-S02）。衝突を軌道のイベント（`impact`）としては記録しない。
  - **`SimulationSettings`**：`maxTime`、`eventTimeTolerance`（$\delta_t$）、`forces`（`gravity`・`drag`・`magnus` の ON/OFF と、回転減衰 `spinDecay` の `'none' | 'linear' | 'torque-coefficient'`）、`ground`。Δt は P-18 を使う。
  - **`ground` の値**：`'stop-at-first-contact'` か `'bounce-and-roll'`。地面の係数が未決定の間も計算できるよう、設定で切り替える（決定、2026-10-19）。
  - **空力係数**：P-22 は定数を使う。P-12 は定数か $(Re, S)$ の表、P-13 は定数・$S$ の折れ線の表（`SpinCoefficientTable`、05 §7.4）・$(Re, S)$ の表（05 §7.9、A1 で追加。型の名前は A3-01 で決める、案は `ReynoldsSpinCoefficientTable`、`kind: 'reynolds-spin-table'`）のいずれか。表は素のデータなので境界を越えて渡せる。関数の係数は、§9 の「境界にコールバックを置かない」方針により、この API では扱わない。$\eta$（P-11）は、$(Re, S)$ の表を使う力項が有効なときだけ使い、正の有限値であることを確かめる（05 §10.3）。
  - **閾値の要求と検証**（PR #12 のレビュー、2026-10-20）：
    - 縮退判定の閾値は、対応する力項が ON のときだけ要求する。P-21 はマグヌス力、P-23 は空力のいずれか、P-24 は §7.5 (c) の回転減衰のとき。OFF の閾値には、結果に影響しない正の有限値を渡す。
    - 飛翔の入口では、閾値が正の有限値であることを確かめる（段階 API でも同じ）。
    - P-27 は要求しない。未決定ならスピン成分を `null` とし、値があれば正の有限値に限る。
    - P-28 は衝突の係数 `diagnosticRelativeTolerance` として必須で渡す。ソルバーは固定値を持たない。
    - 足の質量・慣性（P-04・P-05）は、有限質量の足のときだけ要求する。無限質量の足（`kinematic-wall`）では、接触幾何の入力検証を通すためだけの値を渡す。
    - 飛翔の入口では、有効な力項の係数表だけを検証する。無効にした力項の係数は評価されないため。
  - **P-13 の表の検証**：マグヌス力が ON のとき、P-13 の表の構造（05 §7.4）を各点の範囲より先に確かめ、無効なら `invalid-coefficient` を返す（IV-03-C2 の D01）。$(Re, S)$ の表（P-12・P-13）も同じ順序で、構造（05 §7.9）を先に、各値の範囲（05 §10.3）を後に確かめる（A1）。
  - **警告**：`warnings` は衝突の警告（`ImpactWarning`）を `{ stage: 'impact', code }` として並べたもの。
  - **`computeMetrics`**：軌道のサンプル 0 から打ち出しの値を求める。P-27 が未決定ならスピン成分を `null` とする。
- 有限時間の点接触（Phase 2a、05 §6.14、P2-A2 で決定、2026-11-26。名前と細部は P2-B2 で決める）：
  - **選び方**：`SimulationSettings` に `contactModel?: 'impulse' | 'compliant'`（省略は `impulse`）と、`compliant` のときの接触の最大時間 `contactMaxTime`（$T_c$、05 §10.3）を加える。足のモデル（`KickInput.footModel`）はそのまま使う。Lab の既定は、P2-D2（2026-12-12、ADR-0013）で `compliant` ＋ 脚のモデル `free-knee`（$T_c$ = 0.05 s、仮置き）にした（今の既定は下の面接触、ADR-0015）。Core の API の既定（省略は `impulse`）は変えていない。
  - **パラメータ**：`ParameterSet` に P-30（$\Delta P$）・P-31（$c$）・P-32（$v_s$）・P-33（$\Delta t_c$）を加える。`compliant` では P-07（$e$）を要求しない。範囲は 05 §10.3。
  - **段階 API**：`solveCompliantContact(setup: ImpactSetup, params: CompliantContactParameters, model: FootModel): SimResult<ContactResult>`（`packages/physics-core/src/contact/compliant.ts`。案の名前 `solveContact` は瞬間衝突の共通ソルバーと重なるため変えた、P2-B2）。入力は瞬間衝突と同じ衝突直前状態（`buildImpactSetup`）。入力の検証は `solveImpact` と同じく、ボール・足の姿勢のノルムが 0 または有限でなければ `invalid-input`。ステップ数 $T_c/\Delta t_c$ の上限（05 §10.3）は、パイプラインを通さない段階の API でも確かめて `invalid-setting` を返す（どちらも 2026-12-05、PR #34 のレビュー）。
  - **`ContactResult`**：`duration`（$t_c$）、`endReason`（`'force-zero' | 'separation'`）、`maxApproach` と時刻、`peakNormalForce` と時刻、`impulse`、`effectiveRestitution`（$e^{*}$）、`ballAfter`・`footAfter`、`energy`（05 §6.14.7 のエネルギーの収支。無限質量の足で $\boldsymbol\omega_A \ne \mathbf 0$ なら null）、`minVerticalForce`、`warnings`（`ground-push`）、`history`。
  - **`ContactHistory`**（配列の構造体、`Float64Array`。`Trajectory` と同じ考え方）：`time`、`normalForce`、`tangentialForce`（3N）、`approach`（$\delta$）、`contactPoint`（3N）、ボールと足の位置・速度・姿勢・角速度。サンプルは各 $\Delta t_c$ と終わりの時刻。
  - **`KickSimulationResult`**：`contactModel` と `contact: ContactResult | null` を加え、`impact` は `ImpactResult | null` にする（`compliant` では null）。`trajectory` の時刻は $t_c$ から始まる（VER-K14）。測定値は接触の終わりの状態から求める（05 §9）。
  - **エラー**：`SimErrorCode` に `contact-off-face`・`contact-did-not-end`・`contact-unstable`（計算の発散。2026-12-05、PR #34 のレビューで追加）を加える（05 §6.14.5・§6.14.6）。
  - **結果の JSON**（ADR-0006、版 2。P2-D1 で実装、2026-12-06）：`result` に `contactModel` と `contact` を加え、`schemaVersion` を 2 に上げた。瞬間衝突では `impact` が値で `contact` が null、有限時間の接触では `impact` が null で `contact` が値（`contactModel` でも見分けられる）。`contact` は `ContactResult` の `history` 以外をそのまま書き、`history` は `ContactHistory` の各列（`Float64Array`）を同じ名前の数値の配列にして `sampleCount` を加えたもの（並び・単位は `ContactHistory` と同じ。間引かない）。版 1 は瞬間衝突の結果だけを表し、有限時間の接触の結果は受け付けなかった（同じ版で `impact` が null になると利用側が見分けられないため。2026-12-05、PR #34 のレビュー）。
  - **接触中の重力**：飛翔の重力の ON/OFF（`forces.gravity`）に従う。
  - **計算量**：$\Delta t_c = 10^{-6}$ s で接触 約 8 ms は約 8000 ステップ。P2-B2 の計測（2026-11-28、開発機の Node、vitest の中）で、偏心・摩擦ありの接触 1 回が約 40 ms。飛翔と合わせて NFR-08（100 ms）の中だが余裕は小さい。ブラウザでの計測は P2-D1 で行った（§7 の計測、OQ-18）。
- 脚のモデル（Phase 2b、05 §6.15。P2-C1 で決定、2026-11-28。名前は P2-C3 で確定、2026-11-29）：
  - **選び方**：`SimulationSettings` に `legModel?: 'none' | 'free-knee' | 'driven-knee'`（省略は `none`）を加える。`none` 以外は `contactModel: 'compliant'` と有限質量の足（`footModel: 'finite-mass'`）のときだけ受け付け、それ以外は `invalid-setting`。下腿の入力は `KickInput` に加えない（既定の姿勢、05 §6.15.3、spec 005 §7 の 5）。
  - **パラメータ**：`ParameterSet` に P-34〜P-44 を加える。`legModel` が `none` なら要求しない。範囲は 05 §10.3。
  - **段階 API**：`CompliantContactParameters` に `leg?: LegParameters`（`shank: ShankParams`、`ankleInFoot`、`plantarflexion`、回転と並進のばね・減衰、`gapThreshold`、`knee: 'free' | 'driven'`）を加えた。下腿の慣性は一括計算で P-34・P-35・P-37 から $m_S l_S^2\,\mathrm{diag}(\rho^2)$ として作る。脚なしの計算は変えない（VER-L13）。
  - **`ContactResult`**：`leg: LegContactResult | null` を加える（脚なしでは null）。`LegContactResult`：`shankAfter`、`maxJointGap`、`maxAnkleRotation`、`ankleRotationAfter`（$\boldsymbol\theta_e$、下腿の物体座標）、`energy`（`LegEnergyBalance`：足首の回転・並進のばねのエネルギー、足首の回転・並進の減衰の仕事、膝を動かす仕事）。`ContactEnergyBalance` の運動エネルギーと重力の仕事は、脚があるとき下腿を含む。
  - **`ContactHistory`**：`leg: LegHistory | null`（脚なしでは null）。`LegHistory`：`ankleForce`（3N）、`ankleTorque`（3N）、`ankleRotation`（3N）、`jointGap`（N）、`kneeForce`（3N、膝が自由なら 0）、下腿の位置・速度・姿勢・角速度。
  - **警告**：`ContactWarning` に `ankle-gap`・`ankle-large-rotation` を加える（05 §6.15.6）。
  - **足首の止まり（案、spec 009、ADR-0019。IV-14 の後に実装）**：`SimulationSettings` に `ankleStop?: boolean`（省略は `false`）を加え、`legModel` が `none` 以外のときだけ受け付ける（それ以外は `invalid-setting`）。`ParameterSet` に P-60・P-61 を加え、使うときだけ要求する。段階 API の `LegParameters` に `plantarflexionStop?: { angle, stiffness }`、`LegContactResult` に `maxStopRotation`（$\eta$ の最大）、`LegEnergyBalance` に `ankleStopEnergy` を加える。結果の JSON の版を上げる。Lab では常に入れ、比較のために外せるようにする。
  - **結果の JSON**：`contact.leg`（`LegContactResult`）と、履歴の脚の列 `contact.history.leg`（`LegHistory` の各列を数値の配列にしたもの、脚なしでは null）を、`schemaVersion` 2 の中に含めた（P2-D1）。
- 面接触（Phase 3、05 §6.16。P3-A2 で決定、2026-12-19。名前と細部は P3-B2・P3-C2 で決める）：
  - **選び方**：`contactModel` に `'area'` を加える。`SimulationSettings` に `footSurface?: 'flat' | 'sphere'`（省略は `flat`）を加え、`sphere` は `area` のときだけ受け付ける（それ以外は `invalid-setting`）。`contactMaxTime` は `compliant` と同じ。`legModel` の `none` 以外は `compliant` または `area` と有限質量の足のときだけ受け付ける。Lab の既定は、P3-D2（2026-12-28、ADR-0015）で `area`・`flat` ＋ `free-knee` にした。
  - **パラメータ**：`area` は `compliant` と同じ P-30〜P-33 を使い、P-07（$e$）を要求しない。`sphere` のときだけ P-45（$R_f$、`ParameterSet.footSurfaceRadius`）を要求する。範囲は 05 §10.3。
  - **段階 API**：衝突直前の状態は、`flat` では `buildImpactSetup` のまま。`sphere` では 05 §6.16.3 の置き方をする `buildCurvedImpactSetup(input, params, footSurfaceRadius)`（`contact/setup.ts`、P3-C2 で実装、2026-12-20）。$R_f$ の範囲は `footSurfaceRadiusLowerBounds`（`contact/compliant.ts`）で、一括計算と `solveAreaContact` の両方で確かめる。接触の積分は `solveAreaContact(setup, params: AreaContactParameters, model)`（`contact/compliant.ts`。P3-B2 で 3a を実装、2026-12-19）。`AreaContactParameters` は `CompliantContactParameters` に `surface` と `footSurfaceRadius`（`sphere` のとき）を加えたもの。`solveCompliantContact` と同じ積分の関数を使い、幾何と法線の力だけを入れ替える。`compliant` の結果を変えない（VER-P16）。
  - **`ContactResult`**：`area: AreaContactResult | null` を加える（`compliant` では null）。`AreaContactResult`：`surface`（`'flat' | 'sphere'`）、`footSurfaceRadius`（`flat` では null）、`maxContactRadius` と時刻、`maxFaceOverhang`（はみ出しがなければ 0）。`maxApproach` は $h$、`energy` の残ったばねのエネルギーは $\Delta P\,V(h(t_c))$（05 §6.16.7）。
  - **`ContactHistory`**：`area: AreaHistory | null`。`AreaHistory`：`contactRadius`（N、$a$）、`normal`（3N、$\mathbf e$）。`approach` は $h$、`contactPoint` は $\mathbf p$。
  - **警告**：`ContactWarning` に `contact-area-exceeds-face` を加える（05 §6.16.6）。エラーの種類は増やさない（$h \ge R$ は `contact-unstable`）。
  - **結果の JSON**：`contact.area` と `contact.history.area`（`AreaHistory` の各列を数値の配列にしたもの）を加えた（P3-B2、2026-12-19。`compliant` では両方 null）。P3-D1（2026-12-28）で `schemaVersion` を 3 に上げた（ADR-0006 の改定）。
  - **`MODEL_VERSION`**：`impulse`・`compliant` の結果は変わらないので、`area` を加えた P3-B2 では上げず、Lab の既定にした P3-D2（2026-12-28）で `0.4.0` に上げた（ADR-0008・ADR-0015）。
  - **計算量**：閉じた式（平方根と四則演算が数回増えるだけ）なので、`compliant` と同じ程度の見込み。P3-B2 で計測する（spec 007 §7 の 9、OQ-18）。
- 実測にもとづく足の形（05 §6.17、[spec 008](../specs/008-foot-shape-ball-stiffness/spec.md)）。足の形（8a）は実装済み・照合前（FB-B2、2026-12-28）、空気の圧縮（8b）は未実装：
  - **選び方**：`footSurface: 'foot'`（`area` のときだけ。それ以外は `invalid-setting`）。Lab ではまだ選べない（FB-D1）。
  - **入力**：`KickInput.footPart?: { side: 'instep' | 'inside' | 'outside'; along; around }`（$\beta_0$ の選択、$\xi$ m、$\beta$ rad）。`'foot'` のときだけ必須（なければ `invalid-input`）で、`footContactLocation` は使わない。右足だけを扱う（左足は 05 §6.17.5 の鏡映）。
  - **段階の API**：`buildFootPartImpactSetup(input, geometry, footShape, { partAngle, along, around })`、`solveAreaContact` の `footShape`・`overlapAzimuths`。足の形の計算は `contact/foot-shape.ts`（`prepareFootShape`・`footOverlap`・`footShapeDistance`）。
  - **パラメータ**：P-46〜P-48・P-51〜P-53 を `ParameterSet` に加えた。`'foot'` のときだけ要求する。接触の時間刻みは P-33 の代わりに P-53 を使う。
  - **結果**：`AreaHistory` に `projectedArea`（$A$）・`overlapVolume`（$V$）、`AreaContactResult` に `maxProjectedArea`・`maxProjectedAreaTime`・`volumeDrift` を加えた。`foot` では円にならないので、`contactRadius`・`maxContactRadius`・`maxFaceOverhang` は null。
  - **結果の JSON**：列が増え、null になる列があるので、`schemaVersion` を 4 に上げた（[ADR-0006](decisions/0006-result-json-format.md)）。
  - **`MODEL_VERSION`**：既存の設定の結果は変わらないので、加えた時点では上げない（`area` のときと同じ）。Lab で選べるようにするとき（FB-D1）に上げる。
  - **空気の圧縮（8b、案）**：`SimulationSettings` に `ballPressure?: 'constant' | 'adiabatic'`（省略は `constant`、`area` のときだけ）を加える。P-49・P-50 を使う。
  - **計算量**：05 §6.17.7。`flat` より重い。NFR-08 の環境での計測は FB-D1 で行い、超えたら OQ-18 で判断する。
- 飛翔の初期状態（段階 API の `simulateFlight`・`simulateFlightRun`）：位置・姿勢・速度・角速度の成分がすべて有限でなければ `invalid-input` を返す（決定、2026-10-20、IV-03-C2 の H01）。積分の途中で極端な値により有限でなくなる場合は、これまでどおり対象外とする（`packages/physics-core/AGENTS.md`）。
- 空力係数を関数で与える場合、関数は $(Re, S)$ を受け取り、有限の値を返す。$C_D$・$C_M$ は非負、$C_L$ の符号は [05 §7.4](05-physics-model.md) の規約に従う（負の $C_L$ も拒否しない。暫定、T1.2-05）。関数が範囲外の値・NaN・無限大を返した場合や、入力が係数の定義域外の場合は、値を補正・切り詰めせずに `SimResult` のエラーとして返す。

## 7. 物理時間と描画時間

| 項目 | 物理（Core） | 描画（Lab） |
|---|---|---|
| 時間刻み | 固定 `Δt`（値は収束試験で決める、[OQ-12](research/references-and-open-questions.md)） | `requestAnimationFrame` の可変フレーム間隔 |
| 実行 | キック実行時に終了条件まで一括計算 | 計算結果を再生 |
| 再生速度 | 影響しない | 再生クロック `t_play += Δt_frame × 再生速度` |
| 補間 | — | 位置：線形補間、または速度を使うエルミート補間（候補）。姿勢：球面線形補間 |

- スローモーション・リプレイは再生クロックの操作だけで実現し、再計算しない。
- Phase 1 の衝突は瞬間的なため、衝突の瞬間に「接触している時間」は存在しない。衝突前の足の接近アニメーションを表示する場合、それは**演出であり物理計算に影響しない**ことを UI で区別する（表示方法は未決定）。
- **有限時間の接触の再生**（P2-D1、2026-12-06）：再生の時間軸は時刻 0（接触の開始）から軌道の最後まで。$0 \le t < t_c$ はボール・足・下腿を接触の履歴（`ContactHistory`）から、$t \ge t_c$ はボールを軌道から補間する（$t_c$ で両者は同じ状態）。接触中（約 7 ms）は、通常の再生速度とは別の「接触中の再生速度」（1/100・1/300・1/1000 倍、または通常と同じ。既定 1/300 倍で約 2 s）で再生クロックを進める。表示だけの値で、計算結果は変わらない（VER-S04 と同じ考え方）。接触の後の足・下腿は計算していないため描かない。下腿は長さ $l_S$（P-35）の円柱で描くが、太さは表示上の仮の値（物理の下腿は形を持たない、05 §6.15.2）。
- **接触の時間グラフ**（P2-D1）：法線力 $F_n$、接線力の大きさ、脚があれば足首の力の大きさ（N）と、接近量 $\delta$（mm）を SVG の折れ線で描き、再生時刻に縦線を出す。描画は最大 600 点に間引くが、最初・最後と $F_n$・$\delta$ の最大のサンプルは残す。接近量はボールの変形として表示しない（spec 005 §4.7、AC-P2-06）。
- **面接触の表示**（P3-D1、2026-12-28）：接触の再生中（$0 \le t < t_c$）だけ、作用点 $\mathbf p$ を中心とし法線 $\mathbf e$ に垂直な半径 $a$ の円を、接触の履歴から補間して描く。円は足の面で切らない（05 §6.16.6 の計算と同じ）。時間グラフに $a$（mm）を加える。丸い足の面（`sphere`）では、足の $+z_b$ 面を球面で描き、足の配置と入力の妥当性を `buildCurvedImpactSetup` で求める。打点が面の中心にないとき、接触点の印と矢印は実際に当たる点に置く（打点パッドと $\mathbf d$ の表示は入力のまま、05 §6.16.3）。
- **前回の軌道の重ね描き**（FR-22 の最小版、P2-D1、2026-12-06）：いま再生している結果ではない、最も新しい成功したキックの軌道 1 本を、薄い紫の破線で重ねる（再生中は 1 つ前の成功、初期位置に戻した後・キックが失敗した後は最も新しい成功）。表示の設定で ON/OFF（既定 ON）。表示だけで、`Trajectory` と結果の JSON には影響しない。軌道（$t_c$ 以降）だけを描き、接触中のボールの移動は描かない。重ねる軌道が変わるたびに、前の線のジオメトリとマテリアルを解放する。
- **キックが失敗したとき**（P2-D1）：前回の再生の状態（再生クロック・結果・軌道の表示とその GPU の資源）を捨て、ボールを初期位置に戻す。結果パネル・グラフを消したのに前回の軌道が再生され続けないようにする。
- 実行スレッド：Phase 1 はメインスレッドで計算する（決定、2026-10-21、[OQ-18](research/references-and-open-questions.md)、[ADR-0007](decisions/0007-main-thread-simulation.md)。下の計測にもとづく）。`Trajectory` を型付き配列にしておくと Worker からの転送が容易になる。
- **計測**（T1.5-07、2026-10-21）：キック 1 回の計算時間を計測した。
  - 計測方法：`node scripts/measure-kick.mjs`。Lab の既定のパラメータセットと計算設定を使い、Δt = 0.005 s（条件 H だけ Δt を変える）。
  - 環境：Apple M1、Node 24.6。ヘッドレス Chrome 151 でも同じ計算を測った。
  - 結果：通常の条件（最大時間 20 s、約 4000 サンプル）では、中央値 3〜6 ms、最初の 1 回（JIT の最適化前）でも 20 ms 以下だった。
  - Δt = 0.005 s で最も長い条件：05 §10.3 の上限の最大時間 120 s で、横回転のため停止しない入力（24 015 サンプル）。Node で中央値 19 ms・最大 22 ms、Chrome で中央値 17 ms・最大 25 ms。
  - 05 §10.3 のステップ数の上限（maxTime / Δt = 10⁶、Δt = 1.2×10⁻⁴ s、1 000 015 サンプル）：Node で中央値 0.84 s・最大 1.08 s（PR #20 のレビューで追加）。NFR-08 の仮置きの目標（100 ms）を満たさない。NFR-08 の対象は Lab の既定の設定（Δt = P-18 の値、最大時間 120 s 以下）に限り、この条件は対象外とした（2026-10-21、人間が決定）（ADR-0007）。
  - 条件ごとの表は tasks T1.5-07 にある。
  - 測っていないもの（T1.5-07）：描画、DOM の更新、結果の JSON への変換。
  - **有限時間の接触**（P2-D1、2026-12-06）：Lab の既定の入力・パラメータで、一括計算 1 回を計測した。ヘッドレス Chrome 158（Apple M1、Vite の開発サーバーのページ、ウォームアップ 1 回の後 30 回）で、中央値／最大は、瞬間衝突 3.7／10.3 ms、有限時間の接触（脚なし）23.9／34.0 ms、脚あり・膝は自由 53.0／57.7 ms、膝を動かす 54.8／59.6 ms。最初の 1 回は 13〜61 ms。いずれも NFR-08 の仮置きの目標（100 ms）の中で、メインスレッドのまま（ADR-0007）。結果の JSON への変換は、別に 23〜48 ms かかる（保存の操作のときだけ）。計測は使い捨てのスクリプト（Playwright は npx のキャッシュのもので、プロジェクトの依存には加えていない）。描画・DOM の更新は測っていない。
  - **面接触**（P3-D1、2026-12-28）：同じ方法（ウォームアップ 1 回の後 30 回）を、クラウドのコンテナのヘッドレス Chromium 159（Intel Xeon 2.1 GHz）で計測した。中央値／最大は、脚なしで点接触 43／64 ms、平らな面 43／61 ms、丸い面 60／76 ms。脚あり（膝は自由）で点接触 98／158 ms、平らな面 107／130 ms、丸い面 120／131 ms。NFR-08 の参照の環境（Apple M1、Chrome）ではないので、100 ms との比較には使わない。点接触に対する比は、脚ありで平らな面 約 1.1 倍、丸い面 約 1.2 倍。参照の環境のブラウザでは未計測（Node の値は [Phase 3 検証レポート](reports/p3-validation-report.md) §6）。
- 将来のゲームでリアルタイムに逐次計算する場合は、固定刻みのアキュムレータ方式（描画フレームごとに必要な数だけ固定刻みで進める）を候補とする。

## 8. 座標系と単位の境界

- Core の座標系・単位系は [05 §1–2](05-physics-model.md) を正本とする。
- Core と Three.js の座標系が一致する場合でも、変換は必ず `apps/web/src/adapters/` を通す。座標系の変更や符号の誤りを 1 か所で扱うため。
- 表示単位への変換は `apps/web/src/units/` に限定し、Core には持ち込まない。

## 9. WASM 等への置換を妨げないための方針

1. 公開 API は素のデータのみを受け渡し、メソッドを持つクラスのインスタンスを境界に出さない。
2. 呼び出しは粗い粒度にする（1 キックにつき 1 回。ステップごとの呼び出しや、Core から JS へのコールバックを境界に置かない）。
3. 数値はすべて倍精度浮動小数点数（f64）とし、大きな時系列は型付き配列で返す。
4. Core は純粋関数を基本とし、グローバルな可変状態を持たない。
5. 入力とその期待出力の組（ゴールデンデータ、JSON）を保存し、別実装（WASM 等）を同じデータで検証できるようにする。
6. TypeScript 特有の機能（`Map` などの JS 固有オブジェクト）を API の型に使わない。

Rust/WASM への移行は決定していない。移行するかどうかは、性能計測の結果をもとに ADR で判断する。

## 10. 決定性と再現性

- Core では `Math.random`、現在時刻、環境依存の状態を使わない。
- 同一環境・同一入力では同一結果を返す（NFR-05）。`Math.sin` などの初等関数は JS エンジン間で末尾の桁が異なりうるため、異なるブラウザ間のビット単位の一致は保証しない。テストは許容誤差付きで比較する（[06](06-validation.md)）。
- 結果に `modelVersion`、パラメータ一式、設定を含め、出力ファイルから再計算できるようにする（NFR-06）。`modelVersion` の付け方は [ADR-0008](decisions/0008-model-version.md)（`MAJOR.MINOR.PATCH`。Phase 1 の完了時点を `0.1.0` とし、結果が変わりうる変更では MINOR を上げる）。

## 11. 開発ワークフローとの関係

- 開発は Claude Code（主担当）と Codex（独立検証担当）が分担し、人間が最終判断を行う（役割は [AGENTS.md](../AGENTS.md)、手順は [06 §9](06-validation.md)）。
- 独立検証の記録は `verification/independent/`（予定）に置き、Core のテスト（`packages/physics-core/test/`）とは分ける。独立検証のために Core の構造を変える必要はないが、§6 の段階 API（`buildImpactSetup`、`solveImpact`、`simulateFlight`、`computeMetrics`）を公開しておくことで、機能ごとの照合がしやすくなる。

```text
verification/                 # 予定（未作成）
  independent/
    IV-01/                    # 導出資料・照合結果・差異の解決記録（形式は未決定）
    ...
```

## 12. 未決定事項

OQ-12（積分法・刻み）。OQ-11（座標系）、OQ-15（データ表現）、OQ-16（ワークスペース）、OQ-17（UI ライブラリ、Phase 1 は使わない）、OQ-18（実行スレッド、Phase 1 はメインスレッド）、OQ-19（出力形式）は決定済み。詳細は [research/references-and-open-questions.md](research/references-and-open-questions.md)。
