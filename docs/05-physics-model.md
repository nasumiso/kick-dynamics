# 05 物理モデル（正本）

> 状態：Phase 3 モデル（PM-3：有限時間の点接触 §6.14、最小の脚のモデル §6.15、面接触 §6.16。ボールの変形は扱わず、接近量で代用。圧力・せん断の分布は扱わない、§13）。初版 2026-10-18、Phase 1 の完了時点で更新（2026-11-15）、Phase 2 の完了時点で更新（2026-12-12）、Phase 3 の完了時点で更新（2026-12-28）。面接触の平らな面が Lab の既定（[ADR-0015](decisions/0015-lab-default-after-area-contact.md)）。瞬間衝突（§6）は選択肢として残る。**実装済み・実装検証済み**（[03 §2.3](03-roadmap.md)）。Core のモデルの版は `0.4.0`（[ADR-0008](decisions/0008-model-version.md)。2026-12-28 に面接触（§6.16）を加えた版として `0.4.0`（ADR-0015）。2026-12-12 に有限時間の接触（§6.14）と脚のモデル（§6.15）を加えた版として `0.3.0`（[ADR-0013](decisions/0013-lab-default-contact-model.md)）。2026-11-15 に P-03 を文献値へ置き換え（`0.1.1`、[ADR-0009](decisions/0009-plan-after-v1.md)）、2026-11-24 に空力係数を $(Re, S)$ の表へ置き換え（§7.9・§10.4、A1））。
> 検証の結果は [Phase 1 検証レポート](reports/phase1-verification-report.md) と、文献との比較（V1）の [V1 検証レポート](reports/v1-validation-report.md)（VAL-01・VAL-10 と VAL-04 の一部を文献と照合。合否は付けていない）。パラメータの大半は仮置き（§10.2）。
> 本書は物理モデルの数式・記号・座標系・単位系・仮定・適用限界・パラメータ表の正本です。他の文書は本書を参照し、数式を複製しません。
> 数式は GitHub の数式記法（`$...$`）で記述しています。

## 1. 単位系

- 内部計算と Core の入出力は SI 単位：m、kg、s、N、rad、rad/s、kg·m²、N·s（衝撃量）。
- 角度は rad。表示用の単位（km/h、rpm、度、cm）への変換は表示層（`apps/web/src/units/`）でのみ行う。
  - $1\ \mathrm{m/s} = 3.6\ \mathrm{km/h}$
  - $\mathrm{rpm} = |\boldsymbol\omega| \cdot 60 / (2\pi)$（$|\boldsymbol\omega|$ は rad/s）

## 2. 座標系（決定：[ADR-0005](decisions/0005-coordinate-and-quaternion-conventions.md)）

- **ワールド座標系 W**：右手系。
  - 原点：初期のボール中心の真下の地面上の点
  - $+y$：鉛直上向き
  - $+x$：基準となる蹴り出し方向（例：ゴール方向）
  - $+z = \hat{\mathbf x} \times \hat{\mathbf y}$：$+x$ を向いて立ったときの右手側
- **地面**：平面 $y = 0$（Phase 1 は水平・平坦）。
- **物体座標系**：ボール（B）と足（A）それぞれの重心を原点とし、剛体に固定。
- **姿勢**：単位四元数 $q$ で表し、物体座標 → ワールド座標の回転（能動回転）を表す：$\mathbf v_W = q\otimes\mathbf v_B\otimes q^{*}$。対応する回転行列を $\mathbf R(q)$ とする。
  - 積 $\otimes$ は Hamilton の定義に従う。
  - 成分の並びは $q = [x, y, z, w]$（ベクトル部が先、スカラー部 $w$ が最後。Three.js と同じ）。
- **角速度**：API 上はワールド座標で表す。
- **慣性テンソル**：物体座標で定義し、ワールド座標では $\mathbf I_W = \mathbf R \mathbf I_{\text{body}} \mathbf R^{\mathsf T}$。

y 軸を上向きとし、四元数の成分順を Three.js に合わせたのは、描画との変換の誤りを減らすため。物理の文献で多い z 上向きや $[w, x, y, z]$ の順の式を参照するときは、読み替えに注意する（ADR-0005）。

## 3. 記号

| 記号 | 意味 | 単位 |
|---|---|---|
| $m_B,\ R,\ \kappa$ | ボールの質量・半径・慣性係数 | kg, m, — |
| $\mathbf I_B$ | ボールの慣性テンソル | kg·m² |
| $m_A,\ \mathbf I_A$ | 足の質量・慣性テンソル | kg, kg·m² |
| $\mathbf x_i,\ \mathbf v_i,\ \boldsymbol\omega_i,\ q_i$ | 物体 $i \in \{A, B\}$ の重心位置・速度・角速度・姿勢 | m, m/s, rad/s, — |
| $\mathbf p$ | 接触点 | m |
| $\mathbf n$ | 接触法線（足 → ボールの向きの単位ベクトル） | — |
| $\mathbf d$ | ボール中心 → 接触点の単位ベクトル（$\mathbf d = -\mathbf n$） | — |
| $\mathbf r_A,\ \mathbf r_B$ | 各重心 → 接触点のベクトル | m |
| $\mathbf u,\ u_n,\ \mathbf u_t$ | 接触点での相対速度（ボール − 足）とその法線・接線成分 | m/s |
| $\mathbf v_A^{p}$ | 接触点での足の速度（キック入力の「足の速度」） | m/s |
| $L_x,\ L_y,\ L_z$ | 足（直方体）の寸法（物体座標の各軸方向の長さ） | m |
| $\phi$ | 接触法線まわりの足の回転角 | rad |
| $(s_x,\ s_y)$ | 足の接触面上の接触位置 | m |
| $\mathbf J,\ j_n,\ \mathbf J_t$ | ボールに加わる衝撃量とその法線・接線成分 | N·s |
| $\mathbf K$ | 衝撃量 → 相対速度変化の行列 | 1/kg |
| $e,\ \mu$ | 足–ボール間の反発係数・摩擦係数 | — |
| $e_g,\ \mu_g$ | 地面–ボール間の反発係数・摩擦係数 | — |
| $\mathbf E$ | 3×3 単位行列 | — |
| $[\mathbf a]_\times$ | 外積行列（$[\mathbf a]_\times \mathbf b = \mathbf a \times \mathbf b$） | $\mathbf a$ の単位 |
| 上付き $-$ / $+$ | 衝突直前 / 直後 | — |
| $g$ | 重力加速度の大きさ | m/s² |
| $\rho,\ \eta$ | 空気の密度・粘性係数 | kg/m³, Pa·s |
| $A = \pi R^2$ | ボールの投影面積 | m² |
| $C_D,\ C_L,\ C_M$ | 抗力係数・揚力（マグヌス）係数・空力トルク係数 | — |
| $c_\omega$ | 線形の回転減衰係数（§7.5 (b)） | kg·m²/s |
| $\varepsilon,\ \varepsilon_v,\ \varepsilon_\omega$ | 縮退判定の閾値（$\lvert\boldsymbol\omega\times\mathbf v_r\rvert$、$\lvert\mathbf v_r\rvert$、$\lvert\boldsymbol\omega\rvert$ に対するもの。§7.3〜7.5） | m/s², m/s, rad/s |
| $\varepsilon_t,\ \varepsilon_\phi$ | 接線速度がほぼ 0 とみなす閾値（§6.8）、$\phi$ の基準軸を切り替える閾値（§6.2） | m/s, — |
| $h$ | 地面イベントの判定量 $h = y - R$（§7.7） | m |
| $Re,\ S$ | レイノルズ数・スピンパラメータ | — |
| $\Delta t$ | 物理の時間刻み | s |

## 4. 計算の流れ

1. キック入力から、物理的に整合した衝突直前の状態を構築する（§6.2）。
2. 瞬間衝突として衝撃量 $\mathbf J$ を求め、足とボールの速度・角速度を更新する（§6）。
3. 衝突直後のボールの状態を初期値として飛翔を時間積分する（§7）。
4. 地面に達したらバウンドを処理し（§8.1）、必要に応じて転がり・停止へ移る（§8.2）。

手順 2 は、有限時間の点接触（§6.14、Phase 2a）を選ぶと、接触力の時間積分に置き換わる。その場合、手順 3 は接触の終わりの状態から始まる。

Phase 1 では、衝突前の足の運動（スイング）は計算せず、衝突直前の足の状態を入力として与える。衝突後の足は、有限質量モデルで更新された速度・角速度を診断値として出力するだけで、その後の足の運動や二度目の接触は計算しない。

ボールの初期状態は「地面上で静止」とする：$\mathbf x_B = (0, R, 0)$、$q_B$ = 単位四元数、$\mathbf v_B = \boldsymbol\omega_B = \mathbf 0$。浮いたボールや転がっているボールを扱うかは未決定（[OQ-23](research/references-and-open-questions.md)）。

## 5. 剛体

### 5.1 ボール

- Phase 1 では剛体球とし、質量分布を慣性係数 $\kappa$ で表す：$\mathbf I_B = \kappa\, m_B R^2\, \mathbf E$。
- $\kappa$ の参照値：一様な中実球なら $2/5$、薄肉の中空球なら $2/3$（いずれも数学的な結果）。実際のボールは中空の膜構造であり、どちらにも厳密には一致しない。採用値は 0.61（文献値、P-03。2026-11-15、[ADR-0009](decisions/0009-plan-after-v1.md)、[OQ-06](research/references-and-open-questions.md)）。「一様な剛体球」を字義どおりに採る場合は $\kappa = 2/5$ となるが、本書では $\kappa$ を独立したパラメータとして扱う。
- 球は等方的なので、ボールの慣性テンソルは姿勢によらない。ボールの姿勢 $q_B$ は回転の可視化のためにだけ積分する（§7.1）。

### 5.2 足

- 有限質量の 3D 剛体：質量 $m_A$、物体座標での慣性テンソル $\mathbf I_A^{\text{body}}$（3×3 対称正定値）、姿勢 $q_A$、重心位置 $\mathbf x_A$、速度 $\mathbf v_A$、角速度 $\boldsymbol\omega_A$。
- 幾何形状は**一様密度の直方体**とする（決定：[OQ-01](research/references-and-open-questions.md)、2026-10-18）。
  - 物体座標の原点は直方体の中心（＝重心）、軸 $x_b, y_b, z_b$ は直方体の辺に平行。寸法を $L_x, L_y, L_z$ とする。
  - 物体座標での慣性テンソル：
    $$
    \mathbf I_A^{\text{body}} = \frac{m_A}{12}\,\mathrm{diag}\!\left(L_y^2 + L_z^2,\ L_x^2 + L_z^2,\ L_x^2 + L_y^2\right)
    $$
  - **接触面は $+z_b$ 面に固定する**。どの面が足のどの部位（足甲・内側など）に当たるかは定めない（Phase 3 で扱う）。
  - **表示上の仮の対応**（2026-10-19、人間が承認。物理の計算には使わない）：$+z_b$（接触面）= 足の甲、$-z_b$ = 足の裏、$+x_b$ = つま先、$-x_b$ = かかと。$\pm y_b$（内側・外側）は右足・左足で入れ替わる。表示では右足とみなし、$+y_b$ = 内側、$-y_b$ = 外側とする（2026-11-14、人間が承認。右手系で $\hat{\mathbf y}_b = \hat{\mathbf z}_b\times\hat{\mathbf x}_b$ は、甲を上・つま先を前にしたとき左を向くため）。この対応で自然に表せるのはインステップキックだけで、インサイドキックなどの部位の使い分けは Phase 3 で扱う（§12）。
  - 接触は $+z_b$ 面の内部で起こるものとし、辺・角での接触は Phase 1 の対象外とする。
  - 質量・寸法の値（仮置き）は M1.3 開始前に決める（[OQ-02](research/references-and-open-questions.md)、tasks T0-08）。
- Phase 1 の接触計算に必要なのは、接触点での足表面の法線、接触点の位置（$\mathbf r_A$）、質量、慣性テンソルだけである。形状の詳細（曲率など）は Phase 3 で扱う。
- 足首・膝・股関節の拘束、筋力、関節剛性は扱わない（§11）。

## 6. 接触モデル（瞬間点接触）

### 6.1 仮定

1. **瞬間衝突**：衝突の間、位置と姿勢は変化しない。重力・空気力・地面反力など有限の力による衝撃は無視する。
2. **単一点接触**：足とボールは 1 点で接触する。
3. **剛体**：足もボールも変形しない。このモデルは接触時間・変形・圧力分布を**出力しない**。
4. 法線方向は **Newton の反発係数**（速度比）、接線方向は **Coulomb 摩擦**とする。
5. 足の表面は接触点の近傍で滑らかで、法線が一意に定まる。

### 6.2 接触幾何

- ボール表面上の接触点を、ボール中心から接触点への単位ベクトル $\mathbf d$ で表す：$\mathbf p = \mathbf x_B + R\,\mathbf d$。
- 球は滑らかなので、接触法線（足 → ボール）は $\mathbf n = -\mathbf d$。
- 接触点で、足の接触面の外向き法線は $\mathbf n$ と一致しなければならない。したがって、平面（または滑らかな凸面）の接触面を仮定する限り、**ボール上の接触点の指定と、足の接触面の向きの指定は同じ 2 自由度であり、独立には与えられない**。足の姿勢に残る自由度は、
  - 法線 $\mathbf n$ まわりの回転（1 自由度）
  - 足の表面上のどこで接触するか（2 自由度。$\mathbf r_A$ を決める）
- 足の重心位置は $\mathbf x_A = \mathbf p - \mathbf r_A$ で決まる。

**キック入力の自由度**（決定：[OQ-03](research/references-and-open-questions.md) のパラメータ化、2026-10-18。UI での表現は M1.4 の試作で決める）：

| 入力 | 自由度 | 定義 |
|---|---|---|
| 接触方向 $\mathbf d$ | 2 | ボール中心 → 接触点の単位ベクトル。$\mathbf n = -\mathbf d$ |
| 法線まわりの回転角 $\phi$ | 1 | 足の接触面（$+z_b$ 面）の外向き法線を $\mathbf n$ に合わせた上での、$\mathbf n$ まわりの回転。$\phi = 0$ は「$y_b$ が、ワールドの $+\hat{\mathbf y}$ を接触平面（$\mathbf n$ に垂直な平面）へ射影した向きと一致する」姿勢。$\mathbf n$ が $\hat{\mathbf y}$ とほぼ平行な場合は、$+\hat{\mathbf x}$ の射影を基準に使う。回転の正の向きは $\mathbf n$ まわりの右ねじの向き。基準の切り替え：$\hat{\mathbf y}$ の射影の長さ $\lvert\hat{\mathbf y} - (\hat{\mathbf y}\cdot\mathbf n)\mathbf n\rvert$ が閾値 $\varepsilon_\phi$ 以下なら $+\hat{\mathbf x}$ の射影を使う（$\varepsilon_\phi$ の値は未決定、P-26）。切り替えの境界の前後で、同じ $\phi$ に対する足の姿勢は不連続に変わる（基準軸が変わるため。物理的な不連続ではなく入力の座標の特異点） |
| 接触面上の接触位置 $(s_x, s_y)$ | 2 | $+z_b$ 面の中心を原点とした、$x_b$・$y_b$ 方向の位置。既定は $(0, 0)$。$\vert s_x\vert  < L_x/2$、$\vert s_y\vert  < L_y/2$。物体座標では $\mathbf r_A^{\text{body}} = (s_x,\ s_y,\ L_z/2)$ |
| 接触点での足の速度 $\mathbf v_A^{p}$ | 3 | 衝突直前に、足の接触点が動いている速度（ワールド座標） |
| 足の角速度 $\boldsymbol\omega_A$ | 3 | ワールド座標。既定は $\mathbf 0$ |

- 足の重心速度は $\mathbf v_A = \mathbf v_A^{p} - \boldsymbol\omega_A\times\mathbf r_A$ で求める（$\boldsymbol\omega_A = \mathbf 0$ なら $\mathbf v_A = \mathbf v_A^{p}$）。
- 足の姿勢 $q_A$ は、$\mathbf n$ と $\phi$ から回転として一意に決まる。四元数としては $q_A$ と $-q_A$ が同じ回転を表すため、符号は定めない（テストは回転行列、または変換したベクトルで比較する）。
- **接触の成立条件**：$u_n^- < 0$（接触点で互いに近づいている）。ボールが静止している Phase 1 の初期状態では、$\mathbf v_A^{p}\cdot\mathbf n > 0$ と同値。判定は閾値なしで行う（$u_n^-$ がわずかでも負なら、小さな衝撃量の衝突として解く）。
- **入力の検証**（`buildImpactSetup`）：次の場合は `SimResult` のエラーを返し、衝突直前状態を作らない。
  - 入力に有限でない値がある。
  - $\mathbf d$ の長さが 0。長さが 0 でなければ正規化して使う。
  - $(s_x, s_y)$ が接触面の外（$\lvert s_x\rvert \ge L_x/2$ または $\lvert s_y\rvert \ge L_y/2$）。
  - $u_n^- \ge 0$（離反または接線方向だけの運動。キックの入力としては誤り）。
- `solveImpact` を直接呼ぶ場合（テスト・地面との衝突）は、$u_n^- \ge 0$ を `separating` として扱い、衝撃量 $\mathbf 0$・状態の変化なしの結果を返す（§6.8 の手順 1）。
- 足とボール・地面との幾何学的な干渉（めり込み）は、Phase 1 では物理計算で扱わない（表示上の警告は候補）。

### 6.3 接触点の相対速度

$$
\mathbf v_A^{p} = \mathbf v_A + \boldsymbol\omega_A \times \mathbf r_A,\qquad
\mathbf v_B^{p} = \mathbf v_B + \boldsymbol\omega_B \times \mathbf r_B,\qquad
\mathbf r_B = \mathbf p - \mathbf x_B = -R\,\mathbf n
$$

$$
\mathbf u = \mathbf v_B^{p} - \mathbf v_A^{p},\qquad u_n = \mathbf u \cdot \mathbf n,\qquad \mathbf u_t = \mathbf u - u_n \mathbf n
$$

### 6.4 衝撃量による状態更新

ボールに $+\mathbf J$、足に $-\mathbf J$ が加わる（作用・反作用）。

$$
\Delta\mathbf v_B = \frac{\mathbf J}{m_B},\quad
\Delta\boldsymbol\omega_B = \mathbf I_B^{-1}(\mathbf r_B \times \mathbf J),\qquad
\Delta\mathbf v_A = -\frac{\mathbf J}{m_A},\quad
\Delta\boldsymbol\omega_A = -\mathbf I_A^{-1}(\mathbf r_A \times \mathbf J)
$$

慣性テンソルはワールド座標のもの（§2）を使う。

### 6.5 行列 K

接触点の相対速度の変化は $\Delta\mathbf u = \mathbf K \mathbf J$ と書ける。

$$
\mathbf K = \mathbf K_A + \mathbf K_B,\qquad
\mathbf K_A = \frac{1}{m_A}\mathbf E - [\mathbf r_A]_\times \mathbf I_A^{-1} [\mathbf r_A]_\times,\qquad
\mathbf K_B = \frac{1}{m_B}\mathbf E - [\mathbf r_B]_\times \mathbf I_B^{-1} [\mathbf r_B]_\times
$$

- $\mathbf K$ は対称で、少なくとも一方の物体が有限質量なら正定値。
- ボールについては $[\mathbf a]_\times[\mathbf a]_\times = \mathbf a\mathbf a^{\mathsf T} - |\mathbf a|^2\mathbf E$ と $\mathbf r_B = -R\mathbf n$ から、
  $$
  \mathbf K_B = \frac{1}{m_B}\mathbf E + \frac{1}{\kappa\, m_B}\left(\mathbf E - \mathbf n\mathbf n^{\mathsf T}\right)
  $$
  つまり法線方向の成分は $1/m_B$、接線方向の成分は $(1+\kappa)/(\kappa\, m_B)$ で、両者は連成しない。
- 足側の $\mathbf K_A$ は、$\mathbf r_A$ が $\mathbf n$ と平行でなければ一般に法線と接線を連成させる。

### 6.6 反発（法線方向）

$$
u_n^+ = -e\, u_n^-,\qquad 0 \le e \le 1
$$

Phase 1 では Newton の定義（速度比）を暫定採用する。他の定義（Poisson の定義、エネルギー的な定義）との比較は [OQ-04](research/references-and-open-questions.md)。

### 6.7 摩擦（接線方向）

$$
\mathbf J = j_n \mathbf n + \mathbf J_t,\qquad j_n \ge 0,\qquad |\mathbf J_t| \le \mu\, j_n
$$

- **固着（stick）**：衝突終了時に接線方向の相対速度が 0（$\mathbf u_t^+ = \mathbf 0$）。
- **滑り（slide）**：$\mathbf J_t = -\mu\, j_n \hat{\mathbf t}$。$\hat{\mathbf t}$ は滑り方向の単位ベクトル。
- 静止摩擦と動摩擦を区別しない（Phase 1 暫定）。

### 6.8 解法（Phase 1 の候補）

1. $u_n^- \ge 0$ なら $\mathbf J = \mathbf 0$（`separating`）として終了。状態は変化しない。
2. **固着を仮定した解**：$\mathbf u^+ = -e\,u_n^-\,\mathbf n$ を満たす衝撃量
   $$
   \mathbf J^{*} = \mathbf K^{-1}\left(-e\,u_n^-\,\mathbf n - \mathbf u^-\right)
   $$
3. $j_n^{*} = \mathbf J^{*}\cdot\mathbf n \ge 0$ かつ $|\mathbf J^{*}_t| \le \mu\, j_n^{*}$ なら固着を採用する（`stick`）。
4. そうでなければ滑りとする（`slide`）。滑り方向は $\hat{\mathbf t} = \mathbf u_t^-/|\mathbf u_t^-|$。$\mathbf J = j_n(\mathbf n - \mu\hat{\mathbf t})$ として法線方向の反発条件から
   $$
   j_n = \frac{-(1+e)\,u_n^-}{\mathbf n^{\mathsf T}\mathbf K(\mathbf n - \mu\hat{\mathbf t})}
   $$
   - $\lvert\mathbf u_t^-\rvert \le \varepsilon_t$（接線速度がほぼ 0。閾値 $\varepsilon_t$ の値は未決定、P-25）なのに固着解が摩擦円錐を外れる場合（$\mathbf K$ の連成による）は、$\hat{\mathbf t} = -\mathbf J^{*}_t/\lvert\mathbf J^{*}_t\rvert$ を近似として用い、警告を出す。$\mathbf J^{*}_t = \mathbf 0$ でこの近似も使えない場合は、解けないものとして扱う。
   - 分母が 0 以下になる場合や、上の近似が使えない場合は、解けないものとして `SimResult` のエラーを返す。このとき衝突後の状態は返さず（状態を更新しない）、エラーには $\mathbf u^-$、$\mathbf K$、固着解 $\mathbf J^{*}$ を診断値として含める。正常な入力でもこの場合は起こりうる（Newton ＋ Coulomb の代数解の限界、§6.13）。
5. 診断：固着／滑りの別、衝突前後の運動エネルギー・運動量・角運動量を出力する。`stick`・`slide` は**衝突終了時**の状態を表すラベルであり、衝突中ずっと固着（滑り）していたことを意味しない（代数解は衝突中の遷移を追わない、§6.13）。運動エネルギーの増加、滑り方向の反転（$\mathbf u_t^+\cdot\hat{\mathbf t} < 0$）を検出したら警告を出す（§6.11、§6.13）。

**連成がない場合の閉形式**（無限質量モデルで $\boldsymbol\omega_A = \mathbf 0$ のとき、および地面との衝突）：$\mathbf K = \mathbf K_B$ なので

$$
j_n = -(1+e)\,m_B\,u_n^-,\qquad
\mathbf J_t =
\begin{cases}
-\dfrac{\kappa\, m_B}{1+\kappa}\,\mathbf u_t^- & \left(|\mathbf u_t^-| \le \mu(1+e)\dfrac{1+\kappa}{\kappa}|u_n^-| \text{ のとき：固着}\right)\\[2ex]
-\mu\, j_n\, \hat{\mathbf t} & (\text{それ以外：滑り})
\end{cases}
$$

この場合は衝突中に滑り方向が変わらないため、上記の代数解は Newton 反発 ＋ Coulomb 摩擦の仮定のもとで厳密である。

### 6.9 無限質量の動く壁モデル（比較・検証用）

- $1/m_A \to 0$、$\mathbf I_A^{-1} \to \mathbf 0$ とし、$\mathbf K_A = \mathbf 0$。足の速度・角速度は衝突で変化しない。
- 足は外部から駆動される運動学的な境界であり、足とボールだけの閉じた系を表さない。この系では全運動量は保存されない（駆動側が衝撃を供給する）。
- 有限質量モデルの結果を解釈するための基準として、常に切り替えて比較できるようにする。

### 6.10 1 次元の参考式

次の前提をすべて満たすとき、§6.8 の解は 1 次元の式に帰着する：ボールは静止、足は並進のみ（$\boldsymbol\omega_A = \mathbf 0$）、足の速度 $\mathbf v_A$ が $\mathbf n$ と平行、$\mathbf r_A$ が $\mathbf n$ と平行（法線が両方の重心を通る）、接線方向の相対速度が 0。

- 無限質量の足：$v_{\text{ball}}^+ = (1+e)\,v_{\text{foot}}^-$
- 有限質量の足：$v_{\text{ball}}^+ = \dfrac{(1+e)\,m_A}{m_A + m_B}\,v_{\text{foot}}^-$

これらは正面衝突・摩擦なしを前提とする説明用の式であり、3D ソルバーの代わりにはならない。テスト（VER-C01、C02）の基準値として使う。

### 6.11 保存則と散逸

前提：瞬間衝突（§6.1）で、有限の外力の衝撃を無視する。

- **有限質量モデル**
  - 全運動量 $m_A\mathbf v_A + m_B\mathbf v_B$ は保存される。
  - 任意の固定点 $\mathbf o$ まわりの全角運動量 $\mathbf L = \sum_i \left[(\mathbf x_i - \mathbf o)\times m_i\mathbf v_i + \mathbf I_i\boldsymbol\omega_i\right]$ は保存される（作用・反作用の衝撃量が同じ点 $\mathbf p$ に働くため）。
- **運動エネルギーの変化**（有限質量モデルでは足とボールの並進・回転の運動エネルギーの合計の変化。無限質量モデルでの意味は下記）：
  $$
  \Delta T = \tfrac12\,\mathbf J\cdot\left(\mathbf u^- + \mathbf u^+\right)
  $$
  摩擦なしの場合は $\Delta T = -\tfrac12(1-e^2)\,(u_n^-)^2 / (\mathbf n^{\mathsf T}\mathbf K\mathbf n) \le 0$。$e = 1$ なら保存される。
- **摩擦あり**：連成がない場合（§6.8 の閉形式）は $\Delta T \le 0$ が成り立つ。$\mathbf K$ が法線と接線を連成する場合、Newton 反発 ＋ Coulomb 摩擦の代数解は $\Delta T \le 0$ を保証しない構成があることが知られている。Core はこれを診断で検出し警告する（VER-C14）。
- **無限質量モデル**：ボール単体の運動量・エネルギーは保存されない（駆動された壁が仕事をする）。
  - 診断の $\Delta T = \tfrac12\mathbf J\cdot(\mathbf u^- + \mathbf u^+)$ は、$\boldsymbol\omega_A = \mathbf 0$ のとき、足とともに並進する慣性系から見たボールの運動エネルギー（並進＋回転）の変化に等しい。この値が増加しないことを確かめる（VER-C16）。
  - 診断には、地上系でのボールの運動エネルギーの前後も別に出力する。その差と $\Delta T$ の差が、壁がボールにした仕事にあたる。警告の対象は $\Delta T > 0$ だけとし、地上系でのボールのエネルギー増加（キックでは当然起こる）は警告しない。
  - $\boldsymbol\omega_A \ne \mathbf 0$ の場合、足に固定した系は慣性系ではないため、$\Delta T$ にこの解釈は与えない（値は出力するが、警告の判定に使わない）。
- **エネルギーが増加した場合の扱い**：結果は返し、警告を付ける（補正・エラー化はしない）。検証は、エネルギーが増えないことが保証される条件での散逸の試験（VER-C14）と、増加を検出して警告することの試験（VER-C18）に分ける。

### 6.12 足の有効質量（本モデル内での定義）

$$
m_{\text{eff},n} = \frac{1}{\mathbf n^{\mathsf T}\mathbf K_A\,\mathbf n}
$$

$m_{\text{eff},n}$ は本モデルの中で、接触点・法線・足の慣性から決まる量である。研究で用いられる「有効衝突質量」は脚の関節拘束や筋の状態も含めた量であり、これとは一致しない（§11）。特定の数値を確定した物理定数として採用しない。

### 6.13 既知の限界

- 接触時間、変形、接触力の時間履歴は出力されない（Phase 2 で扱う）。
- 剛体点接触では、ボールの回転は摩擦による衝撃量からのみ生じる。実際のキックでは変形・面接触・接触中の足の回転が関与し、本モデルの回転量が実際と定量的に一致する保証はない。
- 接線方向の弾性的な反発（接触点で接線速度が反転する現象）を表現しない。候補：接線方向の反発係数の導入（[OQ-05](research/references-and-open-questions.md)）。
- 連成がある場合、代数解は衝突中の滑り方向の変化（滑りから固着への遷移など）を正確には扱えない。固着解と滑り解の切り替えの境界で、結果は一般に不連続になる（連続性の検証 VER-C11 は、非連成で接線方向に等方的な場合に限る）。代替候補：衝撃量を独立変数とした衝突過程の積分、エネルギー的な反発係数の定義（[OQ-04](research/references-and-open-questions.md)）。
- 足・ボール・地面の同時多点接触は扱わない（§8.3）。
- $e$ と $\mu$ は定数とし、衝突速度・内圧・表面状態・湿潤への依存を無視する。

### 6.14 有限時間の点接触（Phase 2a、[spec 005](../specs/005-finite-contact/spec.md)、2026-11-26）

> 状態：決定（2026-11-26、P2-A2 で人間が承認。実装は P2-B2）。§6.1〜§6.13 の瞬間衝突（`impulse`）に並ぶ、選んで使うモデル（`compliant`）。脚のモデル（2b）は含まない。設計判断は [ADR-0011](decisions/0011-compliant-point-contact.md)。

#### 6.14.1 仮定

1. 足とボールは**剛体のまま**動き、接触の変形は、ボールの中心と足の接触面の接近量 $\delta$ だけで表す（点接触のばね）。ボールの質量・慣性（$\kappa$）は変形で変えない。
2. 接触面は足の $+z_b$ 面（§5.2）で、無限に広い平面として扱い、作用点が面の外に出たらエラーにする（§6.14.6）。
3. 法線方向は線形のばねと減衰、接線方向は正則化した Coulomb 摩擦（§6.14.3）。$e$（P-07）は使わず、反発は結果として決まる（§6.14.7）。
4. 接触中は重力をボールと有限質量の足にかけ、空気力はかけない。地面との接触は計算しない（§6.14.6 の警告）。
5. 足は自由剛体（有限質量）か、一定の速度・角速度で動く運動学的な物体（無限質量、§6.9）。脚の拘束は 2b で加える。

#### 6.14.2 接触の幾何

各時刻で、足の状態 $(\mathbf x_A, q_A)$ とボールの中心 $\mathbf x_B$ から：

- 法線 $\mathbf n = q_A\,\hat{\mathbf z}_b\,q_A^{-1}$（足の接触面の外向き法線、足 → ボール）。
- 接触面の中心 $\mathbf c = \mathbf x_A + q_A\,(0,\ 0,\ L_z/2)\,q_A^{-1}$。
- 中心から面までの符号付き距離 $s = (\mathbf x_B - \mathbf c)\cdot\mathbf n$、接近量 $\delta = R - s$。
- 作用点 $\mathbf p = \mathbf x_B - s\,\mathbf n$（ボールの中心から面への垂線の足）。$\mathbf r_B = \mathbf p - \mathbf x_B = -s\,\mathbf n$、$\mathbf r_A = \mathbf p - \mathbf x_A$。
- 相対速度 $\mathbf u$・$u_n$・$\mathbf u_t$ は §6.3 の式に、この $\mathbf p$・$\mathbf r_A$・$\mathbf r_B$ を使う。このとき $\dot s = u_n$、$\dot\delta = -u_n$（面の回転の項は打ち消し合う）。
- 開始：§6.2 の衝突直前状態（`buildImpactSetup`）は $s = R$（$\delta = 0$）、$\mathbf p$ は §6.2 の接触点と一致する。$u_n^- \ge 0$ なら接触しない（§6.8 の手順 1、一括計算での扱いも瞬間衝突と同じ）。

#### 6.14.3 接触力

ボールに働く力 $\mathbf F = F_n\mathbf n + \mathbf F_t$、足には $-\mathbf F$。どちらも $\mathbf p$ に働く。

- **法線**：接触の間（$0 \le t \le t_c$）、$F_n^{\text{raw}} = k\,\delta - c\,u_n$、$F_n = \max(F_n^{\text{raw}}, 0)$。$\delta$ の符号は力の式に使わず、終わりの判定（§6.14.5）だけに使う。時刻 0 は $\delta = 0$ で、$F_n = -c\,u_n^- > 0$（減衰の力が開始の時点から働く）。**訂正（2026-11-28、P2-B2 の実装で見つけた）**：承認時は「$\delta \le 0$ なら $\mathbf F = \mathbf 0$」としていたが、これでは時刻 0 の減衰の力が 0 になり、RK4 の最初の段がずれて収束が 1 次に落ちる。$\delta \le 0$ で近づく（$u_n < 0$）のは時刻 0 だけなので、それ以外の結果は変わらない。
  - $k = 2\pi R\,\Delta P$（$\Delta P$ はボールの内圧のゲージ圧、P-30）。根拠は research の L-11（膨らませたボールで力 ≈ 圧力 × 接触面積、接触面積 ≈ $2\pi R\delta$、殻の弾性を無視）。L-13 のエネルギーのモデルでは係数が半分になり、理論上は未解決（限界、§6.14.8）。
  - $c$ はボールの減衰係数（P-31）。
- **接線**：$\mathbf F_t = -\mu F_n\,\mathbf u_t / \max(\lvert\mathbf u_t\rvert,\ v_s)$。$\lvert\mathbf u_t\rvert \ge v_s$ では Coulomb の滑り（$\lvert\mathbf F_t\rvert = \mu F_n$）、それより遅いと $\lvert\mathbf u_t\rvert$ に比例して小さくなる。$v_s$ は正則化の速さ（P-32、数値上の値）。
- **性質**：$\mathbf F_t\cdot\mathbf u_t \le 0$（摩擦は仕事を供給しない）。$F_n$ は $\mathbf n$ の向きで、$\mathbf r_B \parallel \mathbf n$ なので、ボールの回転は接線力だけから生じる（$\mu = 0$ ならボールの角速度は変わらない。§6.13 の 2 つめ）。

#### 6.14.4 運動方程式

- ボール：$m_B\dot{\mathbf v}_B = \mathbf F + m_B\mathbf g$、$\kappa m_B R^2\,\dot{\boldsymbol\omega}_B = \mathbf r_B\times\mathbf F$、$\dot{\mathbf x}_B = \mathbf v_B$、$\dot q_B$ は §7.1 と同じ。
- 有限質量の足：$m_A\dot{\mathbf v}_A = -\mathbf F + m_A\mathbf g$。回転は物体座標の Euler の式 $\mathbf I_A^{\text{body}}\dot{\boldsymbol\omega}_b + \boldsymbol\omega_b\times\mathbf I_A^{\text{body}}\boldsymbol\omega_b = q_A^{-1}(\mathbf r_A\times(-\mathbf F))\,q_A$（$\boldsymbol\omega_b = q_A^{-1}\boldsymbol\omega_A q_A$）。$\dot{\mathbf x}_A = \mathbf v_A$、$\dot q_A = \tfrac12\boldsymbol\omega_A q_A$（ワールド座標の角速度、§2）。
- 無限質量の足：$\mathbf v_A$・$\boldsymbol\omega_A$ は一定、$\mathbf x_A(t) = \mathbf x_A(0) + \mathbf v_A t$、$q_A(t)$ は一定の角速度 $\boldsymbol\omega_A$ で回る。重力はかけない。

#### 6.14.5 積分と接触の終わり

- 時刻 0 を接触の開始とし、固定刻み $\Delta t_c$（P-33、飛翔の $\Delta t$ とは別）の古典的 4 次ルンゲ＝クッタ法で積分する。各段の力は §6.14.3 で評価する（$\max$ による打ち切りを含む）。四元数は各ステップの後に正規化する。
- **終わり**：時刻 $t > 0$ で、$\delta \le 0$ または $F_n^{\text{raw}} \le 0$ になった最初の時刻 $t_c$。ステップの終わりでこの条件を判定し、満たしたら、そのステップの中を §7.7 と同じ二分法（打ち切り幅 $\delta_t$、区間の右端を採る）で求める。時刻 0 では判定しない（$u_n^- < 0$ なので $\delta = 0$ でも $F_n^{\text{raw}} = -c\,u_n^- \ge 0$）。
- **終わりの理由**：終わりの時刻で $\delta \le 0$ なら `separation`、そうでなければ（$F_n^{\text{raw}} \le 0$）`force-zero`（両方を満たす場合は `separation` を優先。2026-11-28、P2-B2 で明確化）。
- 減衰がある（$c > 0$）と、通常は $\delta > 0$ のまま $F_n^{\text{raw}} = 0$ で終わり、ばねに残ったエネルギー $\tfrac12 k\delta(t_c)^2$ は失われる（§6.14.7 の診断に入れる）。
- **上限**：$t_c$ が接触の最大時間 $T_c$（設定、仮置き）を超えたら `contact-did-not-end` のエラーを返す。最後の刻みは $T_c$ までに縮める（刻みの長さ $\min(\Delta t_c,\ T_c - t)$）。終わりの時刻 $t_c$ は $T_c$ を越えず、$T_c$ の直前に終わった接触を誤ってエラーにせず、$T_c$ より後の状態で面の判定をしない（2026-11-28、IV-08-C の D01 で明確化。2026-12-01、PR #34 のレビューで、$T_c$ を越えて積分してから比べる方法から改めた）。
- **発散の判定**（2026-12-05、PR #34 のレビュー）：結果を返す前（終わりの時刻、ステップの終わりで作用点が面の外に出たとき、$T_c$ を超えたとき）に、その時刻の状態で次の 2 つを確かめ、満たさなければ `contact-unstable` のエラーを返す。面の外・$T_c$ の超過より優先する（発散した結果、面の外に出ることが多い）。
  1. 状態（ボール・足・下腿の位置・姿勢・速度・角速度、積分した力積と仕事）が有限。
  2. 系のエネルギーが、外から入った仕事より増えていない：$\Delta E = K + \tfrac12 k\max(\delta, 0)^2 + E_J - K_0 - W_g - W_K \le \varepsilon_E K_0$。$K$・$K_0$ はその時刻と時刻 0 の運動エネルギー（§6.14.7 と同じ系）、$E_J$ は足首（と膝）のばねのエネルギー、$W_g$ は重力の仕事、$W_K$ は膝を動かす仕事（§6.15.7。脚なしでは $E_J = W_K = 0$）。減衰・摩擦は仕事を供給しない（§6.14.3）ので、正確な解では $\Delta E \le 0$。$\varepsilon_E = 10^{-6}$ は**仮置き**（減衰なしの安定な計算での超過は $10^{-10}K_0$ 程度、発散では $10^{3}K_0$ 程度。06 の VER-L12）。無限質量の足で $\boldsymbol\omega_A \ne \mathbf 0$（収支を出せない、§6.14.7）では 1 だけを確かめる。
  - この判定は明らかな発散だけを捕まえる。発散しない粗い刻みの不正確さ（たとえば摩擦の仕事の過大評価）は捕まえない。$\Delta t_c$ の制約を入口で確かめるかは未決定（OQ-12）。
- 終わりの時刻のボールの状態を、飛翔（§7）の初期状態にする。飛翔の時刻は $t_c$ から続ける。足の状態は診断値として出力し、その後の足の運動と再接触は計算しない（2a の限界）。

#### 6.14.6 範囲外とエラー・警告

- **面の外**：時刻 0、各ステップの終わり、終わりの時刻（サンプルの時刻）で、$\mathbf p$ を接触面の中心からの足の物体座標で表した $(p_x, p_y)$ が $\lvert p_x\rvert \le L_x/2$、$\lvert p_y\rvert \le L_y/2$（境界を含む）を満たさなければ `contact-off-face` のエラーを返す（補正しない）。サンプルの間（RK4 の段）では判定しない。
- **地面**：サンプルの時刻で、ボールに働く接触力が下向きの成分を持つ（$F_y < 0$）ことがあれば、警告 `ground-push` を付け、その最小値を記録する。地面の反力は計算しない。重力だけによる沈み込み（約 $\tfrac12 g t_c^2$）は警告しない。

#### 6.14.7 出力と診断

- 接触時間 $t_c$、終わりの理由（`force-zero` か `separation`）、最大の接近量 $\delta_{\max}$ とその時刻、法線力の最大値とその時刻（どちらも、時刻 0・各ステップの終わり・終わりの時刻のサンプルの最大値で、時刻の分解能は $\Delta t_c$。2026-11-28 に明確化。終わりのサンプルを含めることは IV-08-C の D02 で明確化）、力積 $\int\mathbf F\,dt$。
- 接触の終わりのボール・足の状態。
- 結果としての反発：$e^{*} = u_n(t_c)/(-u_n(0))$（終わりの時刻の $\mathbf n$ での値）。
- エネルギーの収支（足が有限質量のとき）：運動エネルギーの初めと終わり、減衰の仕事 $\int c\,u_n^2\,dt$（数値では $\int(-F_n u_n)\,dt - \tfrac12 k\delta(t_c)^2$ として状態と同じ RK4 で積分する。厳密には等しく、終わりの時刻で被積分関数が不連続にならない。2026-11-28、P2-B2 で明確化）、摩擦の仕事 $\int\lvert\mathbf F_t\cdot\mathbf u_t\rvert\,dt$、終わりに残ったばねのエネルギー $\tfrac12 k\delta(t_c)^2$、重力の仕事。無限質量の足では、足とともに並進する系のボールのエネルギーで同じ収支を出す（§6.11 と同じ解釈。$\boldsymbol\omega_A = \mathbf 0$ のときだけ）。
- 時間履歴（各ステップと終わりの時刻）：時刻、$F_n$、$\mathbf F_t$、$\delta$、$\mathbf p$、ボールと足の状態。
- $\delta$ は**接近量**で、ボールの形の変化（文献の「変形」）とは定義が違う（spec 005 §4.7）。

#### 6.14.8 1 次元の参考式と極限

- **1 次元**：§6.10 の前提（正面、接線の相対速度 0）、$\mu = 0$、$g = 0$、足が無限質量（$m = m_B$）または並進だけの有限質量（$m = m_A m_B/(m_A + m_B)$）とする。$\omega_0 = \sqrt{k/m}$、$\zeta = c/(2\sqrt{km}) < 1/\sqrt2$、$\omega_d = \omega_0\sqrt{1-\zeta^2}$、近づく速さ $v_0 = -u_n(0)$ で
  $$\delta(t) = \frac{v_0}{\omega_d}e^{-\zeta\omega_0 t}\sin\omega_d t,\qquad
  t_c = \frac{1}{\omega_d}\left(\pi - \arctan\frac{2\zeta\sqrt{1-\zeta^2}}{1-2\zeta^2}\right),$$
  $e^{*} = -\dot\delta(t_c)/v_0$。$\zeta = 0$ なら $t_c = \pi/\omega_0$、$e^{*} = 1$、$\delta_{\max} = v_0/\omega_0$。
- **剛体の極限**：$\mu = 0$ で、$c$ を $\zeta$ が一定になるように $k$ とともに変えて $k \to \infty$ とすると、衝突後の状態は、$e$ を 1 次元の $e^{*}(\zeta)$ とした §6.8 の解に近づく（連成のない構成。連成のある構成では $\mathbf n^{\mathsf T}\mathbf K\mathbf n$ で決まる $m$ を使う）。摩擦がある場合、全体が滑りで滑りの向きが変わらない構成では、$\int\mathbf F_t\,dt = -\mu\int F_n\,dt\,\hat{\mathbf t}$ が $k$ によらず成り立ち、§6.8 の滑りの解と同じ関係になる。固着の場合（§6.7 の $\mathbf u_t^+ = \mathbf 0$）とは、正則化と接触中の遷移のため一般に一致しない（差を記録する）。
- **限界**：$k$ の係数（L-11 の $2\pi$ と L-13 の $\pi$）は理論上未解決。$k$・$c$ は 0〜10 m/s の落下試験（L-11）にもとづき、キックの速さ（約 25 m/s）で同じかは未確認。足（靴・軟部組織）のやわらかさ、ボールの変形による慣性の変化、再接触、地面の反力は入れていない。

### 6.15 脚のモデル（Phase 2b、[spec 005](../specs/005-finite-contact/spec.md)、2026-11-28）

> 状態：決定（2026-11-28、P2-C1 で人間が承認。実装は P2-C3）。§6.14 の有限時間の点接触に、下腿と足首を加える。足は §6.14 の有限質量の足（§5.2）。設計判断は [ADR-0012](decisions/0012-minimal-leg-model.md)。

#### 6.15.1 仮定

1. 足（§5.2 の直方体、P-04〜P-06）と下腿（剛体、§6.15.2）を、足首でつなぐ。足首は球関節（3 自由度の回転）で、並進の拘束はペナルティのばねと減衰（spec 005 §7 の 6）、回転には等方的な回転のばねと減衰を置く。筋の力（能動的なトルク）は入れない。
2. 膝は、自由（既定。下腿は自由剛体）か、膝の点を一定の速度で動かす（比較用。膝の点と下腿をペナルティでつなぐ）（spec 005 §7 の 4）。
3. ボールに触れるのは足の $+z_b$ 面だけ（§6.14）。下腿とボール・地面の幾何学的な干渉は計算しない。
4. 接触中は重力をボール・足・下腿にかける（飛翔の `forces.gravity` に従う、§6.14 と同じ）。空気力はかけない。
5. 無限質量の足（§6.9）とは組み合わせない。

#### 6.15.2 下腿

- 剛体：質量 $m_S$（P-34）、長さ $l_S$（P-35、膝関節中心 → 外果）、重心は膝から $\lambda_S l_S$（P-36）。
- 物体座標：原点は重心、$z_s$ は下腿の軸（足首 → 膝の向き）。足首の点は $\mathbf r_{SJ}^{\text{body}} = (0,\ 0,\ -(1-\lambda_S)\,l_S)$、膝の点は $\mathbf r_{SK}^{\text{body}} = (0,\ 0,\ \lambda_S l_S)$。文献の端点（外果）を足首の関節の位置とみなす（近似）。
- 慣性：$\mathbf I_S^{\text{body}} = m_S\,l_S^2\,\mathrm{diag}(\rho_x^2,\ \rho_y^2,\ \rho_z^2)$（$\rho$ は回転半径の比、P-37）。$y_s$ は既定の姿勢で足の $y_b$（内外の向き）に一致する（§6.15.3）。$\rho_y$ に L-12 の矢状面の値、$\rho_x$ に横断面の値、$\rho_z$ に長軸の値を当てる（軸の対応は仮定。下腿では $\rho_x$ と $\rho_y$ がほぼ等しく、影響は小さい）。慣性は対称正定値であること（足の §5.2 と同じ判定。段階の API に直接与える場合も入口で確かめ、そうでなければ `invalid-parameter`。2026-11-29、IV-09 の D02 で明記）。

#### 6.15.3 初期状態（下腿の入力は既定の姿勢で隠す、spec 005 §7 の 5）

- 足の状態は §6.2 の衝突直前状態（`buildImpactSetup`）のまま。
- 足首の点は、足の物体座標で $\mathbf r_{AJ}^{\text{body}}$（P-38）。
- 既定の姿勢：足から見た下腿の軸を、$+z_b$ から $-x_b$ の向きへ $\theta_p$（P-39、底屈の角度）だけ傾ける：$\hat{\mathbf z}_s = (-\sin\theta_p,\ 0,\ \cos\theta_p)$（足の物体座標）。四元数では $q_S(0) = q_A(0)\,q_y(-\theta_p)$（$q_y(\alpha)$ は $y$ 軸まわりの角 $\alpha$ の回転）。$\theta_p = 0$ は下腿が足の甲の垂直上に立つ姿勢、$\theta_p = \pi/2$ は下腿が足と一直線（つま先を伸ばしきった姿勢）。
- 位置：$\mathbf x_S(0) = \mathbf a_A(0) - R_S\,\mathbf r_{SJ}^{\text{body}}$（$\mathbf a_A = \mathbf x_A + R_A\mathbf r_{AJ}^{\text{body}}$ は足の側の足首の点）。
- 速度：足と一緒に剛体として動く：$\boldsymbol\omega_S(0) = \boldsymbol\omega_A(0)$、$\mathbf v_S(0) = \mathbf v_A(0) + \boldsymbol\omega_A(0)\times(\mathbf x_S(0) - \mathbf x_A(0))$。
- 時刻 0 で、足首の食い違い・相対速度・回転のばねのずれはすべて 0（筋の予圧はない）。
- 膝を動かす場合：膝の点 $\mathbf k(t) = \mathbf k(0) + \mathbf v_K t$。$\mathbf k(0) = \mathbf x_S(0) + R_S\mathbf r_{SK}^{\text{body}}$、$\mathbf v_K = \mathbf v_S(0) + \boldsymbol\omega_S(0)\times(\mathbf k(0) - \mathbf x_S(0))$（時刻 0 の下腿の膝の点の速度を保つ）。

#### 6.15.4 足首・膝の力

- **足首の並進（ペナルティ）**：食い違い $\mathbf g = \mathbf a_A - \mathbf a_S$（$\mathbf a_S = \mathbf x_S + R_S\mathbf r_{SJ}^{\text{body}}$）、その速度 $\dot{\mathbf g}$（2 点の速度の差）。足に $\mathbf F_J = -k_J\,\mathbf g - c_J\,\dot{\mathbf g}$ を $\mathbf a_A$ に、下腿に $-\mathbf F_J$ を $\mathbf a_S$ に働かせる（$k_J$・$c_J$ は P-42・P-43、数値上の値）。
- **角運動量**：ばねの項 $-k_J\mathbf g$ は 2 つの作用点を結ぶ向きなので、全角運動量を変えない。減衰の項 $-c_J\dot{\mathbf g}$ は $\mathbf g$ と平行でなく、距離 $\lvert\mathbf g\rvert$ だけ離れた 2 点に働くので、全角運動量を $\int\mathbf g\times\mathbf F_J\,dt$ だけ変える（既定の値で相対 約 $5\times10^{-7}$。2026-11-29、P2-C3 の実装で確かめて明記）。拘束の誤差と同じ大きさの、ペナルティの近似による差。
- **足首の回転**：足の相対姿勢 $q_{\text{rel}} = q_S^{-1}q_A$、既定の相対姿勢 $q_{\text{rel},0} = q_y(\theta_p)$、ずれ $q_e = q_{\text{rel}}\,q_{\text{rel},0}^{-1}$（下腿の物体座標の回転）。$q_e$ を $w \ge 0$ に符号をそろえ、回転ベクトル $\boldsymbol\theta_e$（$\lvert\boldsymbol\theta_e\rvert \le \pi$）にする。足にトルク $\boldsymbol\tau_J = -k_\theta\,R_S\boldsymbol\theta_e - c_\theta\,(\boldsymbol\omega_A - \boldsymbol\omega_S)$、下腿に $-\boldsymbol\tau_J$（$k_\theta$・$c_\theta$ は P-40・P-41）。回転のばねのエネルギーは $\tfrac12 k_\theta\lvert\boldsymbol\theta_e\rvert^2$（$\tfrac{d}{dt}\lvert\boldsymbol\theta_e\rvert = \hat{\boldsymbol\theta}_e\cdot R_S^{\mathsf T}(\boldsymbol\omega_A - \boldsymbol\omega_S)$ より、トルクはこのエネルギーの勾配）。$\boldsymbol\theta_e$ の $y_s$ 成分が底屈・背屈の向きのずれ。$\lvert\boldsymbol\theta_e\rvert = \pi$ ちょうど（$q_e$ の $w = 0$）では $q_e$ と $-q_e$ が同じ姿勢を表し、どちらを取るかで $\boldsymbol\theta_e$ とトルクの向きが反転する（エネルギーの勾配が一意でない）。実装は $w < 0$ のときだけ符号を反転し、$w = 0$ では計算した $q_e$ のまま使う。**この点での振る舞いは保証しない（2026-11-29、IV-09 の H01 で暫定として明記。2026-12-06、規則を決めずにこのままとすることを人間が決定）**。その手前の $\pi/2$ で警告 `ankle-large-rotation` を付ける（§6.15.6）。
- **膝（動かす場合）**：$\mathbf g_K = \mathbf x_S + R_S\mathbf r_{SK}^{\text{body}} - \mathbf k(t)$、下腿の膝の点に $\mathbf F_K = -k_J\,\mathbf g_K - c_J\,\dot{\mathbf g}_K$（足首と同じ $k_J$・$c_J$）。回転は拘束しない。

#### 6.15.5 運動方程式

- ボール：§6.14.4 のまま。
- 足：§6.14.4 の有限質量の足に、力 $\mathbf F_J$（作用点 $\mathbf a_A$）とトルク $\boldsymbol\tau_J$ を加える：$m_A\dot{\mathbf v}_A = -\mathbf F + \mathbf F_J + m_A\mathbf g$、トルク $\mathbf r_A\times(-\mathbf F) + (\mathbf a_A - \mathbf x_A)\times\mathbf F_J + \boldsymbol\tau_J$。
- 下腿：$m_S\dot{\mathbf v}_S = -\mathbf F_J + \mathbf F_K + m_S\mathbf g$、トルク $(\mathbf a_S - \mathbf x_S)\times(-\mathbf F_J) - \boldsymbol\tau_J + (\mathbf k_S - \mathbf x_S)\times\mathbf F_K$（$\mathbf k_S$ は下腿の膝の点、膝が自由なら $\mathbf F_K = \mathbf 0$）。回転は足と同じく物体座標の Euler の式。

#### 6.15.6 積分・終わり・エラーと警告

- 積分・接触の終わり・上限・面の外・地面の警告は §6.14.5・§6.14.6 のまま（同じ $\Delta t_c$、同じ RK4）。足首の振動の周期 $2\pi\sqrt{m_J/k_J}$（$m_J = m_A m_S/(m_A + m_S)$）も $\Delta t_c$ より十分長いことが要る（既定の値で約 0.6 ms、$\Delta t_c$ の約 600 倍）。範囲（§10.3）はこれを保証しない。足首のペナルティの減衰の時定数（$m_J/c_J$、既定の値で約 0.04 ms）も同様で、既定の値では、試した構成で $\Delta t_c \ge 4\times10^{-5}$ s で発散した（$3\times10^{-5}$ s では発散しない）。発散は §6.14.5 の判定で `contact-unstable` を返す（2026-12-05、PR #34 のレビュー）。
- 接触の終わりで、足・下腿の運動の計算をやめる（その後の脚の運動と再接触は計算しない、§6.14.5 と同じ）。
- 警告 `ankle-gap`：サンプルの時刻で $\lvert\mathbf g\rvert$（膝を動かす場合は $\lvert\mathbf g_K\rvert$ も）が $\varepsilon_J$（P-44）を超えたら付ける（拘束の誤差の監視）。
- 警告 `ankle-large-rotation`：サンプルの時刻で $\lvert\boldsymbol\theta_e\rvert > \pi/2$ になったら付ける（回転ベクトルの $\pi$ での不連続より手前。関節の可動域は入れていない）。閾値は**仮置き**。

#### 6.15.7 出力と診断

- §6.14.7 の出力に加え：接触の終わりの下腿の状態、足首の力 $\mathbf F_J$・トルク $\boldsymbol\tau_J$・ずれ $\boldsymbol\theta_e$（下腿の物体座標）・食い違い $\lvert\mathbf g\rvert$ の時間履歴、食い違いの最大値（膝を動かす場合は $\lvert\mathbf g_K\rvert$ も含めた最大。履歴の食い違いの列は足首の $\lvert\mathbf g\rvert$ だけなので、この列から復元できるのは膝が自由な場合だけ）と $\lvert\boldsymbol\theta_e\rvert$ の最大値（どちらもサンプルの最大値、§6.14.7 と同じ）、接触の終わりの $\boldsymbol\theta_e$（VAL-01 の底屈の角変位との比べに使う。合わせない）。膝を動かす場合は膝の力 $\mathbf F_K$ の履歴。
- エネルギーの収支：運動エネルギー（ボール・足・下腿）の変化 ＝ −ボールの減衰の仕事 − 摩擦の仕事 − 残ったばねのエネルギー（ボール・足首の回転・足首と膝の並進）− 足首の回転の減衰の仕事 − 足首・膝の並進の減衰の仕事 ＋ 重力の仕事 ＋ 膝を動かす仕事 $\int\mathbf F_K\cdot\mathbf v_K\,dt$（膝の点がばねを介して系に入れる仕事。ばねが膝の点を引く力は $-\mathbf F_K$）。各仕事は状態と同じ RK4 で積分する（§6.14.7 と同じ方法）。

#### 6.15.8 極限と参考式

- **下腿を外す**：$k_J = c_J = 0$、$k_\theta = c_\theta = 0$（膝は自由）なら、足とボールの運動は §6.14 と一致する（下腿は重力だけで動く）。
- **足首を剛にする**：$k_\theta$・$c_\theta$・$k_J$・$c_J$ を同じ比で大きくすると、足と下腿を 1 つの剛体（質量・重心・慣性を合成、接触面は足に固定）にした §6.14 の解に近づく。
- **1 次元の 3 質点**：足首を足の重心の真後ろ（$\mathbf r_{AJ}^{\text{body}} = (0, 0, -L_z/2)$）、$\theta_p = \pi$（下腿の軸が $-z_b$）、正面・$\mu = 0$・$g = 0$・$\boldsymbol\omega = \mathbf 0$ なら、ボール・足・下腿は $\mathbf n$ の上を並進するだけで、線形の 3 自由度の系（ばね $k$・$k_J$、減衰 $c$・$c_J$）になる。接触の終わりまで、モードの分解で閉形式に解ける。
- **足首の固さ**（[ADR-0017](decisions/0017-ankle-stiffness-input.md)）：「足首を固める」ことは $k_\theta$（P-40）の大きさで表す。筋の能動的なトルク・予圧ではない。
- **限界**：筋の力・関節の可動域・膝より上の体、キック中の足首の剛性の文献値（得られなかった）、足首の向きによる剛性の違い（測定では内反・外反の向きは底屈・背屈の向きの約 1/3、research の L-21。モデルは等方的）、足と靴のやわらかさは入れていない。下腿の値は男性の基準（L-12）の 1 例で、体格の選び方は仮置き。

#### 6.15.9 足首の止まり（spec 009、2026-12-28）

> 状態：方針・値・入力の仕方は決定（2026-12-28、人間）。式は独立導出（IV-14）の前。設計判断は [ADR-0019](decisions/0019-ankle-plantarflexion-stop.md)。設計の理由と範囲は [spec 009](../specs/009-ankle-stop/spec.md)。

- 底屈の端で、骨と靭帯が足首を止めることを、片側のばねで表す。§6.15.4 の回転のばね（筋で固める分）に足す。端までの間は働かない。
- 底屈の角度は、既定の姿勢の $\theta_p$（P-39）と、§6.15.4 のずれの $y_s$ 成分 $\theta_{e,y}$ の和とする。止まりの角度を $\theta_{\max}$（P-60）とし、超えた分 $\eta = \max(0,\ \theta_p + \theta_{e,y} - \theta_{\max})$、エネルギー $U = \tfrac12 k_{\text{stop}}\,\eta^2$（$k_{\text{stop}}$ は P-61）。
- 足に働くトルクはこのエネルギーの勾配：$\boldsymbol\tau_{\text{stop}} = -k_{\text{stop}}\,\eta\,R_S\mathbf g$、下腿に $-\boldsymbol\tau_{\text{stop}}$。$\mathbf g$ は $\dot\theta_{e,y} = \mathbf g\cdot R_S^{\mathsf T}(\boldsymbol\omega_A - \boldsymbol\omega_S)$ となるベクトルで、

  $$\mathbf g = \hat{\mathbf y} + \tfrac12\,\boldsymbol\theta_e\times\hat{\mathbf y} + b\,\boldsymbol\theta_e\times(\boldsymbol\theta_e\times\hat{\mathbf y}),\qquad b = \frac{1}{\vartheta^2}\left(1 - \frac{\vartheta}{2}\cot\frac{\vartheta}{2}\right),\quad \vartheta = \lvert\boldsymbol\theta_e\rvert$$

  （$\vartheta \to 0$ で $b \to 1/12$）。ずれが $y_s$ 軸まわりだけなら $\mathbf g = \hat{\mathbf y}$。
- 時刻 0 で止まりのトルクは 0。$\theta_p > \theta_{\max}$ は `invalid-parameter`。
- 出力：止まりを超えた角度 $\eta$ の最大値（サンプルの最大値）と、終わりのばねのエネルギー $U$。エネルギーの収支（§6.15.7）の「残ったばねのエネルギー」に $U$ を加える。
- 極限：$k_{\text{stop}} = 0$、または接触中に端へ届かなければ、§6.15.4 までの結果と一致する。$\theta_p = \theta_{\max}$ で、底屈の向きにだけ押され続ける対称な構成では、$k_{\text{stop}}$ を大きくすると、足と下腿を 1 つの剛体にした解に近づく。
- **限界**：止まりの減衰、背屈・内反・外反の端、底屈の端の手前で徐々に固くなること、足の中の関節の曲がりは入れていない。$k_{\text{stop}}$ の実測値は見つかっていない。

### 6.16 面接触（Phase 3、[spec 007](../specs/007-area-contact/spec.md)、2026-12-19）

> 状態：決定（2026-12-19、P3-A2 で人間が承認。実装は P3-B2・P3-C2）。§6.14（`compliant`）・§6.15（脚）に並ぶ、選んで使うモデル（`area`）。3a は平らな足の面、3b は球面の一部の足の面（spec 007 §3。3c は保留）。設計判断は [ADR-0014](decisions/0014-area-contact.md)。

#### 6.16.1 仮定

1. §6.14.1 の 1・3〜5 と同じ（足とボールは剛体のまま、接触中は重力だけ、無限質量の足とも組み合わせる）。脚のモデル（§6.15）とも組み合わせる（spec 007 §7 の 5）。
2. **法線の力**（spec 007 §7 の 1、(b)）：ボールの膜が足の面に沿ってつぶれ、つぶれた部分の圧力が内圧のゲージ圧 $\Delta P$（P-30）で一様、とみなす。内圧の上昇（体積の減少による）、膜の張力・曲げの弾性は入れない（research の L-11・L-15 と同じ仮定。圧力の分布の実測はない、research §2.6）。このとき弾性のエネルギーは $U = \Delta P\,V$（$V$ はボールの球と足の形の重なりの体積）、ボールに働く弾性の力は $-\partial U/\partial\mathbf x_B$。
3. **足の面の形**（spec 007 §7 の 2）：
   - `flat`（3a）：§6.14 と同じ、足の $+z_b$ 面を含む平面。
   - `sphere`（3b）：足の $+z_b$ 面の中心 $\mathbf c$ を頂点とし、曲率の中心が足の内側にある、半径 $R_f$（P-45）の球面。物体座標で曲率の中心は $\mathbf C_f^{\text{body}} = (0,\ 0,\ L_z/2 - R_f)$。
   - どちらも、力の計算では面を足の寸法で切らない（広い面とみなす）。接触域が面からはみ出したら警告にする（§6.16.6、spec 007 §7 の 11 を 2026-12-19 に人間が改めた）。
4. ボールは剛体の真球のままなので、$U$ はボールの姿勢によらず、**法線の力はボールの中心まわりのトルクを生まない**（調査メモ「回転対称性による候補の絞り込み」）。回転は摩擦だけから生じる（spec 007 §1）。
5. 摩擦は接触域の中心（§6.16.2 の $\mathbf p$）の 1 点に集める（spec 007 §7 の 4）。

#### 6.16.2 接触の幾何

- **`flat`**：法線 $\mathbf e = \mathbf n$、押し込み $h = \delta = R - s$、作用点 $\mathbf p = \mathbf x_B - s\,\mathbf n$（どれも §6.14.2 と同じ）。
- **`sphere`**：曲率の中心 $\mathbf C_f = \mathbf x_A + q_A\,\mathbf C_f^{\text{body}}\,q_A^{-1}$、中心の距離 $d = \lvert\mathbf x_B - \mathbf C_f\rvert$、法線 $\mathbf e = (\mathbf x_B - \mathbf C_f)/d$（足 → ボール）、押し込み $h = R + R_f - d$。作用点は 2 つの球の交わりの円の中心 $\mathbf p = \mathbf x_B - x_0\,\mathbf e$。
- 交わりの円の半径 $a$ と、ボールの中心から円までの距離 $x_0$（$R_f$ が大きいときの桁落ちを避ける形）：
  $$a^2 = \frac{h\,(2R - h)\,(2R_f - h)\,(2R + 2R_f - h)}{4d^2},\qquad x_0 = \frac{(R - h)(R + 2R_f - h) + R^2}{2d}.$$
  `flat` では $a^2 = h(2R - h)$、$x_0 = R - h$（$R_f \to \infty$ の極限）。
- 重なりの体積：`flat` は $V = \pi h^2(R - h/3)$、`sphere` は $V = \pi h^2\,(12 R R_f - 4(R + R_f)h + h^2)/(12d)$。どちらも $dV/dh = \pi a^2$（重なりの体積の変化は交わりの円の面積）。
- $\mathbf r_B = \mathbf p - \mathbf x_B = -x_0\,\mathbf e$、$\mathbf r_A = \mathbf p - \mathbf x_A$。相対速度は §6.3 の式にこの $\mathbf p$ を使い、$u_n = \mathbf u\cdot\mathbf e$、$\mathbf u_t = \mathbf u - u_n\mathbf e$。このとき $\dot h = -u_n$（$\mathbf p - \mathbf C_f \parallel \mathbf e$ なので、足の回転の項が打ち消し合う。`flat` は §6.14.2）。
- **適用の範囲**：$0 \le h < R$。$h \ge R$（有限でない $h$ を含む）になったら `contact-unstable` のエラーを返す（`flat` ではボールの中心が足の面に近づきすぎ、(b) の力が減り始める範囲。`sphere` で力が減り始める $h$ は $R_f$ によって変わり $R$ とは一致しないが、境界は両方で共通の $h < R$ とする。**仮置き**。IV-11-D の疑義）。判定する時刻は、時刻 0、各ステップの終わりの候補（終わりを含むステップの候補も、終わりの二分法の前に）、終わりの時刻。RK の段では判定しない（段の中で範囲外を通っても、サンプルの時刻で戻れば検出しない。2026-12-20、IV-10-C の H02 で明確化）。Phase 2 の基準ケースの最大は $h/R \approx 0.46$（P2-D3 の記録）。
- **負の $h$**（2026-12-20、IV-10-C の H01 で明確化）：RK の段と終わりの二分法の右端では $h$ がわずかに負になりうる。法線の力は $h$ の符号によらず $\Delta P\,\pi a^2$ の式（`flat` は $h(2R - h)$、`sphere` は上の 4 つの因子の式）をそのまま使う（§6.14.3 の $k\delta$ と同じ扱い、打ち切りは $\max(F_n^{\text{raw}}, 0)$ だけ）。出力の $a$ は $\sqrt{\max(a^2, 0)}$、ばねのエネルギー（発散の判定・エネルギーの収支）は $\Delta P\,V(\max(h, 0))$。`sphere` の $V$ の式の $d$ は $R + R_f - h$（2026-12-20、IV-11-D の疑義で `sphere` にも明記）。

#### 6.16.3 衝突直前の状態（3b の入力の解釈、2026-12-19 に人間が決定）

- `flat`：§6.2 のまま（`buildImpactSetup`）。
- `sphere`：§6.2 の入力のうち、接触方向 $\mathbf d$ と $\phi$ は**足の姿勢** $q_A$ を決める（$q_A\hat{\mathbf z}_bq_A^{-1} = -\mathbf d$、つまり足の面の中心の向き）。接触位置 $(s_x, s_y)$ は、球面の上の当たる場所を、面への射影の座標で決める：
  - 当たる点 $\mathbf P^{\text{body}} = (s_x,\ s_y,\ L_z/2 - \sigma)$、$\sigma = R_f - \sqrt{R_f^2 - s_x^2 - s_y^2} = (s_x^2 + s_y^2)/(R_f + \sqrt{R_f^2 - s_x^2 - s_y^2})$（計算は後者の形。大きい $R_f$ で桁落ちしない、IV-11-C の H03）。その点の法線 $\mathbf e^{\text{body}} = (\mathbf P^{\text{body}} - \mathbf C_f^{\text{body}})/R_f$。
  - ボールはその点で球面に接するように置く：$\mathbf x_A = \mathbf x_B - q_A(\mathbf P^{\text{body}} + R\,\mathbf e^{\text{body}})q_A^{-1}$（$\mathbf x_B$ は §6.2 と同じ）。時刻 0 で $h = 0$。
  - $\mathbf r_A = q_A\mathbf P^{\text{body}}q_A^{-1}$ とし、足の重心の速度は §6.2 と同じく $\mathbf v_A = \mathbf v_A^{p} - \boldsymbol\omega_A\times\mathbf r_A$。
  - 接触の成立条件は $\mathbf e$（時刻 0 の法線、$-\mathbf d$ と角 約 $\lvert\mathbf s\rvert/R_f$ だけ違う）で判定する：$u_n^- = (\mathbf v_B - \mathbf v_A^{p})\cdot\mathbf e < 0$。満たさなければ §6.2 と同じエラー。
  - $(s_x, s_y) = (0, 0)$ なら $\mathbf e = -\mathbf d$ で、`flat` の衝突直前の状態と一致する。
- この解釈では、$\mathbf d$ は「ボールの中心から当たる点への向き」ではなくなる（$(s_x, s_y) \ne (0, 0)$ のとき）。同じ構え・同じ足の振りで足の面の端で当てると、法線が傾いて打ち出しの向きが変わる（spec 007 §1 の 3）。

#### 6.16.4 接触力

- **法線**：$F_n^{\text{raw}} = \Delta P\,\pi a^2 - c\,u_n$、$F_n = \max(F_n^{\text{raw}}, 0)$。$c$ は §6.14.3 と同じ P-31（値を変えない）。小さい押し込みでは $\Delta P\,\pi a^2 \approx 2\pi R_*\Delta P\,h$（$R_* = RR_f/(R + R_f)$、`flat` では $R_* = R$ で §6.14.3 の $k\delta$）なので、`flat` の小さい押し込みでは $e^{*}$ が §6.14 と一致する。`sphere` では小さい押し込みの硬さが $R_*/R$ 倍（$R_f$ = 0.3 m で約 0.73 倍）になり、同じ $c$ では減衰の比が変わって、小さい押し込みでも $e^{*}$ は §6.14 と一致しない。$c$ を変えないのは、$c$ をボールの性質（硬い面への落下試験の値、P-31）として扱い、足の形で変えないため（2026-12-20、IV-11-D の疑義で明確化。ADR-0014 の決定 5）。キックの押し込み（$h/R$ が約 0.4）では、`flat` の弾性の力は $k\delta$ の $1 - h/(2R) \approx 0.8$ 倍。
- **接線**：§6.14.3 と同じ正則化した Coulomb 摩擦を $\mathbf p$ に働かせる（$\mathbf u_t$ は上の定義）。
- ボールに $\mathbf F = F_n\mathbf e + \mathbf F_t$、足に $-\mathbf F$、どちらも $\mathbf p$ に働く。$\mathbf r_B \parallel \mathbf e$ なので、法線の力はボールを回転させない（$\mu = 0$ ならボールの角速度は変わらない）。

#### 6.16.5 運動方程式・積分・終わり

- §6.14.4・§6.14.5（脚ありは §6.15.5・§6.15.6）の $\delta$ を $h$、$\mathbf n$ を $\mathbf e$、§6.14.3 の力を §6.16.4 の力に置き換える。終わりは $h \le 0$（`separation`）または $F_n^{\text{raw}} \le 0$（`force-zero`）。刻み・二分法・上限 $T_c$・発散の判定も同じで、発散の判定のばねのエネルギー $\tfrac12 k\max(\delta, 0)^2$ を $\Delta P\,V(\max(h, 0))$ に置き換える。

#### 6.16.6 範囲外とエラー・警告

- **判定の順序**（2026-12-20、IV-10-D の疑義 5 で明確化）：各ステップの終わりの候補で、(1) 適用の範囲（$h \ge R$ または有限でない、`contact-unstable`）、(2) 終わりの判定、(3) 発散の判定（§6.14.5）、(4) 面の外、の順に確かめる。
- **面の外**（エラー、§6.14.6 と同じ）：$\mathbf p$ を接触面の中心からの足の物体座標で表した $(p_x, p_y)$ が $\lvert p_x\rvert \le L_x/2$、$\lvert p_y\rvert \le L_y/2$ を満たさなければ `contact-off-face`。`sphere` でも $(p_x, p_y)$ は物体座標の $x_b$・$y_b$ 成分（足の面への射影。$\mathbf p$ は交わりの円の中心で、球面の上の点ではない）。
- **接触域のはみ出し**（警告）：サンプルの時刻で $\lvert p_x\rvert + a > L_x/2$ または $\lvert p_y\rvert + a > L_y/2$ なら `contact-area-exceeds-face` を付け、はみ出しの最大 $\max(\lvert p_x\rvert + a - L_x/2,\ \lvert p_y\rvert + a - L_y/2)$ を記録する。力は面を切らずに計算したまま（§6.16.1 の 3）。P-06 の足の幅（0.10 m、仮置き）では、`flat` で $h$ が約 12 mm を超えるとはみ出す（ふつうのキックでは付く見込み）。`sphere` では交わりの円は $\mathbf e$ に垂直な面にあり、足の面への射影は短い半径が $a\cos\theta$（$\theta$ は $\mathbf e$ と面の中心の法線の角）の楕円になる。判定は半径 $a$ の円で行う近似（はみ出しを多めに見積もる向き。$\theta$ は $\lvert\mathbf s\rvert/R_f$ 程度で、$R_f$ = 0.3 m・$\lvert\mathbf s\rvert$ = 5 cm で $\cos\theta \approx 0.99$。2026-12-20、IV-11-D の疑義）。
- 地面の警告（`ground-push`）は §6.14.6 と同じ。

#### 6.16.7 出力と診断

- §6.14.7（脚ありは §6.15.7）の出力。接近量は $h$（ボールの形の変化ではない）。法線は $\mathbf e$。
- 加える：足の面の形（`flat` / `sphere`）と $R_f$、交わりの円の半径 $a$ の最大とその時刻（サンプルの最大）、はみ出しの最大（§6.16.6）、時間履歴の $a$ と $\mathbf e$。接触面積は $\pi a^2$（交わりの円の面積。`sphere` では、ボールの膜が足の面に沿う曲面の面積ではなく、それを $\mathbf e$ に垂直な面へ射影した面積）。
- エネルギーの収支：§6.14.7 の残ったばねのエネルギー $\tfrac12 k\delta(t_c)^2$ を $\Delta P\,V(\max(h(t_c), 0))$ に置き換える。減衰の仕事は $\int(-F_n u_n)\,dt - \Delta P\,V(\max(h(t_c), 0))$（連続の解では $\int c\,u_n^2\,dt \ge 0$ だが、終わりの時刻の誤差のため、$c = 0$ では丸めの大きさ（$10^{-12}$ J 程度）の負の値になりうる。IV-10-C の H01）。

#### 6.16.8 極限と参考式

- **Phase 2 との極限**：`flat` で $h \ll R$ の範囲では §6.14 に一致する（力の差は相対 $h/(2R)$）。
- **曲率 0 の極限**：`sphere` で $R_f \to \infty$ にすると `flat` に一致する（$a^2$・$x_0$・$V$ の式の極限、§6.16.2）。
- **1 次元**：§6.14.8 の前提（正面、$\mu = 0$、$g = 0$、$c = 0$）では、エネルギーの保存 $\tfrac12 m v_0^2 = \tfrac12 m\dot h^2 + \Delta P\,V(h)$ から、最大の押し込み $h_{\max}$ は $\Delta P\,V(h_{\max}) = \tfrac12 m v_0^2$ の根、接触時間は $t_c = 2\int_0^{h_{\max}} dh/\sqrt{v_0^2 - 2\Delta P\,V(h)/m}$（数値の積分で参照値を作る）。$c > 0$ の閉形式はない。
- **限界**：圧力が一様という近似（膜の張力・内圧の上昇・殻の曲げを入れない）、L-13 の係数の食い違い（膜の張力のエネルギーを入れると小さい押し込みの係数が半分）、足の面を切らないこと（はみ出しを力に入れない）、$R_f$ の値に文献がないこと（P-45、仮置き）、足の面が縦と横で同じ曲率であること（足の甲の内側の横の丸み（research の L-16）は表せない）、足の形を球面の一部にしたときの足の直方体（P-06）との食い違い（描画だけの問題）。$c$ は落下試験（小さい押し込み）からの値のまま。

### 6.17 実測にもとづく足の形と空気の圧縮（[spec 008](../specs/008-foot-shape-ball-stiffness/spec.md)、2026-12-28）

> 状態：足の形（8a）は**実装済み・照合前**（FB-B2、2026-12-28）、空気の圧縮（8b）は**未実装**。範囲と方針（spec 008 §7）は 2026-12-28 に人間が承認した。独立導出（IV-12-D・IV-13-D）は終わり、その疑義の要約（導出の内容は読んでいない）を本節に反映した。照合（IV-12-C・IV-13-C）はこれから。設計判断は [ADR-0018](decisions/0018-measured-foot-shape.md)。§6.16 の `flat`・`sphere` は変えない。

#### 6.17.1 仮定

1. §6.16.1 の 1・2・4・5 と同じ。違いは、足の形を力に反映すること（足のない部分は押し返さない）と、内圧の上昇を選べること。
2. **足の形 $G$**：5 つの頂点 $\mathbf Q_i$（P-46、足の物体座標）の凸包 $\Pi$ から距離 $r_f$ 以内の点の集まり。$r_f = r_0 + t_s$（P-47 の丸み ＋ P-48 のスパイクの厚み）。
   $$G = \{\mathbf x : \operatorname{dist}(\mathbf x, \Pi) \le r_f\}$$
   凸なので、外の点から最も近い点は 1 つに決まる。頂点 1・4・5 の面は $+z_b$ を向き、$z_b = L_z/2$ にある（§5.2 の接触面と同じ高さ）。質量・慣性（P-04・P-05）は変えない。
3. **内圧**：`constant`（$\Delta P$ のまま）または `adiabatic`。後者は、重なりの体積 $V$ だけ気体が縮み、断熱変化するとみなす。皮が足の縁で折れ曲がりにくいことによる硬さは入れない（spec 008 §4.3）。

#### 6.17.2 接触の幾何

- 足の物体座標で、ボールの中心から $\Pi$ の最も近い点までの距離を $d_\Pi$ とする。押し込みは $h = R + r_f - d_\Pi$。
- **適用の範囲**：$0 \le h < R$、かつ $h > 0$ なら $A > 0$。外れたら `contact-unstable`（判定の時刻と順序は §6.16.2・§6.16.6 と同じ）。前者は $d_\Pi = 0$（ボールの中心が $\Pi$ の中）を含む。後者は、足が丸ごとボールの球の中に入り、球面と交わらなくなった場合（完全包含。P-46 の寸法では、$h$ が $R$ に近いときにしか起こりえない）。$h \le 0$（非接触）では $A = 0$ とし、RK の段では $F_n^{\text{raw}} = -c\,u_n$ になる。
- **重なり**：ボールの球面のうち足の中にある向きの集まりを $\Sigma = \{\boldsymbol\omega : \lvert\boldsymbol\omega\rvert = 1,\ \mathbf x_B + R\boldsymbol\omega \in G\}$ とする。重なりの体積 $V = \lvert B\cap G\rvert$（$B$ はボールの球）の、ボールの中心についての勾配は
  $$\nabla_{\mathbf x_B}V = R^2\int_\Sigma \boldsymbol\omega\,d\Omega \equiv -A\,\mathbf e,\qquad A \ge 0,\ \lvert\mathbf e\rvert = 1.$$
  $A$ は重なりを $\mathbf e$ に垂直な面へ符号付きで射影した面積、$\mathbf e$ は法線（足 → ボール）。平らな面では $A = \pi h(2R - h)$ で §6.16.2 に一致する。
- $A = 0$ のとき（接した瞬間と、$h \le 0$ の RK の段）は、$\mathbf e$ を、$\Pi$ の最も近い点からボールの中心への向きとする。
- **作用点**：$\mathbf p = \mathbf x_B - x_p\,\mathbf e$。$x_p$ は、ボールの中心から $-\mathbf e$ の向きに進んで初めて足の表面に当たる距離。当たらなければ `contact-off-face`。平らな面では $x_p = R - h$ で §6.16.2 と同じ。`sphere` は交わりの円の中心を使うので、定義が違う（足が球の極限でも、作用点は $\mathbf e$ に沿ってずれる。§6.17.6）。
- $\mathbf r_B \parallel \mathbf e$ なので、法線の力はボールを回転させない。$u_n = \mathbf u\cdot\mathbf e$ は §6.16.2 と同じ定義で、
  $$\dot V = -A\,u_n$$
  - 足から見たボールの中心の速度は $\mathbf v_B - \mathbf v_A - \boldsymbol\omega_A\times(\mathbf x_B - \mathbf x_A)$ で、$\dot V$ はこれと $-A\mathbf e$ の内積。足の回転の項 $\boldsymbol\omega_A\times(\mathbf x_B - \mathbf x_A)$ は残る。消えるのは、これを作用点の相対速度 $\mathbf u$ に置き換えたときの差 $\boldsymbol\omega_A\times(\mathbf x_B - \mathbf p)$ とボールの回転の項 $\boldsymbol\omega_B\times\mathbf r_B$ だけで、$\mathbf p$ が $\mathbf x_B$ を通り $\mathbf e$ に平行な直線の上にあることによる。$\mathbf p$ をこの直線の外に置くと、この式は成り立たない。
  - $V$ は、この式を運動方程式と一緒に積分して求める（$V(0) = 0$、範囲は $0 \le V < V_0$、$V_0 = \tfrac43\pi R^3$）。数値誤差でわずかに負になっても切り詰めない（`constant` では力に $V$ を使わない）。
  - **終わりの点検**：接触の終わりの配置から $V$ を直接求め（ボールを最も近い点から遠ざかる向きへまっすぐ離しながら、$A\,\mathbf e\cdot$（離れる向き）を距離で積分）、積分した $V$ との差を結果に出す。差が大きければ $N_\psi$ か $\Delta t_c$ が粗い。

#### 6.17.3 $\Sigma$ の積分（数値計算）

- 最も近い点への向き $\mathbf a$ を極とする球座標 $(\theta, \psi)$ を使う。$\psi$ を $N_\psi$（P-51）等分し、各 $\psi$ で $\operatorname{dist}(\mathbf x_B + R\boldsymbol\omega, \Pi) - r_f$ の符号が変わる $\theta$ をすべて求める。足の中にある区間 $[\theta_1, \theta_2]$ ごとに、次を足す。
  $$\int_{\theta_1}^{\theta_2}\cos\theta\sin\theta\,d\theta = \Bigl[\tfrac12\sin^2\theta\Bigr],\qquad \int_{\theta_1}^{\theta_2}\sin^2\theta\,d\theta = \Bigl[\tfrac{\theta}{2} - \tfrac14\sin 2\theta\Bigr]$$
  前者は $\mathbf a$ の成分、後者は $\psi$ の向きの成分。$\psi$ について平均し $2\pi R^2$ を掛ける。
- 境目が 2 つ以上あること（ボールが足の反対側へ出る場合など）も含める。
- **範囲**：足は凸で、最も近い点を通り $\mathbf a$ に垂直な平面の向こう側にあるので、$\theta \le \theta_{\max} = \arccos(1 - h/R)$ だけを調べる。$\theta_{\max}$ で足の中にあれば（平らな面での丸め）、そこを境目とする。
- **境目の分離**：$[0, \theta_{\max}]$ を 4 等分する。両端の符号が違う区間は、境目を 1 つとして、はさみうちの中の Newton 法で求める。両端の符号が同じ区間は、表面からの距離の $\theta$ についての変化率が $R$ 以下なので、両端の距離の絶対値の和が $R\,\Delta\theta$ 以上なら境目はない。そうでなければ半分に分けて繰り返し、幅が $\theta_{\max}/1024$ 以下になったら境目なしとする。
  - 見落としうるのは、4 等分した区間の中に境目が 3 つある場合と、幅 $\theta_{\max}/1024$ 以下で出入りする場合。どちらも確率は低いとみているが、起こらないことは証明していない。影響は終わりの点検とエネルギーの収支に現れる。

#### 6.17.4 力

- **内圧**（$V_0 = \tfrac43\pi R^3$、$P_a$ は P-50、$\gamma$ は P-49）：
  $$P_g(V) = (P_a + \Delta P)\left(\frac{V_0}{V_0 - V}\right)^{\gamma} - P_a\quad(\texttt{adiabatic}),\qquad P_g = \Delta P\quad(\texttt{constant})$$
- **`adiabatic` の適用**：$0 \le V < V_0$、$\gamma > 1$（8b の実装で、$V$ がわずかに負のとき $V = 0$ とみなす扱いと、小さい $V$ で桁落ちしない形を決める）。
- **弾性のエネルギー** $U(V) = \int_0^V P_g\,dV'$：
  $$U = \frac{(P_a + \Delta P)V_0}{\gamma - 1}\left[\left(\frac{V_0}{V_0 - V}\right)^{\gamma - 1} - 1\right] - P_a V\quad(\texttt{adiabatic}),\qquad U = \Delta P\,V\quad(\texttt{constant})$$
- **法線の力**：$F_n^{\text{raw}} = P_g(V)\,A - c\,u_n$、$F_n = \max(F_n^{\text{raw}}, 0)$。弾性の部分は $-\partial U/\partial\mathbf x_B$ に等しい。$c$ は P-31 のまま。
- **摩擦**・運動方程式・終わりの判定・脚との組み合わせは §6.16.4・§6.16.5 と同じ。$\Delta t_c$ は P-33 ではなく P-53（§6.17.7）。
- **収支**：エネルギーは §6.16.7 の $\Delta P\,V(\max(h, 0))$ を $U(V)$（積分した $V$）に置き換える。角運動量は、脚なし・重力なしなら保存する。脚ありでは、重力・動かす膝の力のモーメントと、足首のペナルティの減衰（§6.15.4 の $\int\mathbf g\times\mathbf F_J\,dt$）の分だけ変わる。

#### 6.17.5 衝突直前の状態（部位の入力）

- **部位の角度** $\beta_0$：甲 0°、内側 80°、外側 −60°（P-52。spec 008 の測定に使った向き。**仮置き**）。部位の基準の向きを $\mathbf m_0 = (0, \sin\beta_0, \cos\beta_0)$ とする。
- **足の姿勢**：§6.2 の $\mathbf d$・$\phi$ から決まる姿勢を $q(\mathbf d, \phi)$ とし、$q_A = q(\mathbf d, \phi)\,q_x(\beta_0)$（$q_x$ は $x_b$ 軸まわりの回転）。このとき $q_A\mathbf m_0q_A^{-1} = -\mathbf d$。$\beta_0 = 0$ では §6.16.3 と同じ。
- **当たる場所** $(\xi, \beta)$：後ろの頂点 1〜3 の平均と前の頂点 4・5 の平均を結ぶ線の上で、$x_b = \xi$ の点から、向き $(0, \sin(\beta_0 + \beta), \cos(\beta_0 + \beta))$ へ進んで足の表面に出る点 $\mathbf P$。その点の外向きの法線 $\mathbf N$ は、$\Pi$ の最も近い点から $\mathbf P$ への向き。$\xi$ が線の範囲の外なら `invalid-input`。$(\xi, \beta) = (0, 0)$ でも、$\mathbf N$ は一般に $\mathbf m_0$ と少しずれる（足の表面が傾いているため）。
- ボールを接するように置く：$\mathbf x_A = \mathbf x_B - q_A(\mathbf P + R\,\mathbf N)q_A^{-1}$。足の速度と成立条件は §6.16.3 の `sphere` と同じ（法線は $q_A\mathbf Nq_A^{-1}$）。
- $(\xi, \beta)$ を動かしても足の姿勢は変わらない。
- **左足**：API は右足だけを扱う（P-46 は右足）。左足の結果は、右足の結果を左右（ワールドの $z$）に鏡映したもの。同じことを左足の計算として書くと、頂点の $y_b$ を反転し、$\beta_0$・$\beta$ の符号を変え、$\mathbf d$・$\mathbf v_A^{p}$・$\mathbf w$ の $z$ を反転し、$\boldsymbol\omega_A$ は軸性ベクトルとして $x$・$y$ を反転し、$\phi \to \pi - \phi$ とする（$y_b$ を反転して右手系に戻すため。$\phi$ の基準が $\hat{\mathbf y}$ の射影のとき。$\hat{\mathbf x}$ の射影でも同じ）。$\xi$ は変えない。

#### 6.17.6 極限と参考式

- $\Pi$ を十分広く厚い板にし、`constant` にすると、`flat`（§6.16）に一致する。
- $\Pi$ を 1 点にすると半径 $r_f$ の球になり、$A$・$V$・$\mathbf e$ は §6.16.2 の球と球の重なりの式（$R_f = r_f$）に一致する。作用点の定義が違うので、$\mathbf r_A$・$\mathbf u_t$ が変わる場合（摩擦がある、足が回る）の結果は一致しない。
- $V \ll V_0$ では $P_g \approx \Delta P + \gamma(P_a + \Delta P)V/V_0$。
- 接触の終わりで $h \to 0$ なら $V \to 0$ に戻る。$V$ の残りは数値誤差の目安になる。

#### 6.17.7 試作での確認と限界

- **試作**（使い捨てのコード、脚なし・重力なし、2026-12-28。独立検証ではない）：$\int A\,dh$ と、乱数の点で数えた $V$ が 0.4 % 以内で一致（3 部位、$h$ = 6 cm）。$N_\psi$ = 32・64・128 で球速の差は $2\times10^{-3}$ m/s 以内。$\Delta t_c = 5\times10^{-5}$ s で、エネルギーの収支の誤差は初めの運動エネルギーの $2\times10^{-6}$、刻みを半分にしても球速は 0.1 mm/s まで同じ。
- 足の速さ 20 m/s、$\xi = 0$（自由な足 1.2 kg、脚なし）での値：

| 部位 | 内圧 | 接触時間 ms | 押し込みの最大 mm | 法線力の最大 N | 球速 m/s |
|---|---|---|---|---|---|
| 甲 | `constant` | 11.9 | 60 | 1231 | 22.6 |
| 甲 | `adiabatic` | 10.8 | 57 | 1406 | 22.9 |
| 内側 | `constant` | 16.8 | 69 | 992 | 21.4 |
| 内側 | `adiabatic` | 14.9 | 65 | 1040 | 21.8 |
| 外側 | `adiabatic` | 11.3 | 51 | 1154 | 19.7 |

- 力は文献（L-07 の 2926 ± 509 N）より大幅に小さく、接触時間は長い。皮の硬さを入れていないためとみているが、確かめていない。**この差を埋めるために値を合わせない**。
- 刻みと分割数（実装での確認、2026-12-28、足の速さ 20 m/s、3 部位、脚なし・脚あり、参照は $N_\psi$ = 256・$\Delta t_c = 10^{-5}$ s）：$N_\psi$ = 32 で球速の差は 0.011 m/s 以下・回転の差は 0.08 rad/s 以下、64 で 0.003 m/s 以下・0.023 rad/s 以下。$\Delta t_c$ = 1・2・3 ×$10^{-5}$ s の間の差は、分割数の差より小さい。脚ありでは $4\times10^{-5}$ s で発散する（足首のペナルティの減衰、§6.15.6）。これから $N_\psi$ = 32（P-51）、$\Delta t_c = 2\times10^{-5}$ s（P-53）とした（**仮置き**）。
- 計算時間（クラウドのコンテナの Node、1 回だけの計測）：$N_\psi$ = 32・$\Delta t_c = 2\times10^{-5}$ s で 1 回 約 150〜240 ms。NFR-08 の環境（Apple M1、Chrome）では測っていない。Lab で選べるようにするとき（FB-D1）に測って判断する。
- 形の限界：裸足の測定に厚みを足したもの。足首より後ろ（足長の約 35 % より後ろ）とすね、つま先の先はない。足は変形しない。外側は、接触面積が実測より 2〜5 割大きい（調査メモ §2.4）。Codex による寸法の測り直し（IV-12-D）は、P-46・P-47 と接触面積を完全には再現しなかった（差の大きさは確認中。調査メモ §2.5）。

## 7. 飛翔モデル

### 7.1 運動方程式

状態 $(\mathbf x, \mathbf v, q, \boldsymbol\omega)$（ボール。添字 $B$ を省略）について

$$
\dot{\mathbf x} = \mathbf v,\qquad
m\,\dot{\mathbf v} = m\mathbf g + \mathbf F_D + \mathbf F_M,\qquad
\mathbf I\,\dot{\boldsymbol\omega} = \boldsymbol\tau_{\text{aero}},\qquad
\dot q = \tfrac12\,(0, \boldsymbol\omega)\otimes q
$$

$\otimes$ は Hamilton の四元数積、$(0, \boldsymbol\omega)$ は純虚四元数で、成分順 $[x, y, z, w]$ では $\hat{\boldsymbol\omega} = [\omega_x, \omega_y, \omega_z, 0]$ と書く（$\boldsymbol\omega$ はワールド座標、§2）。

### 7.2 重力

$\mathbf g = (0, -g, 0)$。地域による $g$ の違いは無視する。

### 7.3 空気抗力

$$
\mathbf F_D = -\tfrac12\,\rho\,A\,C_D\,|\mathbf v_r|\,\mathbf v_r,\qquad \mathbf v_r = \mathbf v - \mathbf w
$$

$\mathbf w$ は風速（Phase 1 は $\mathbf w = \mathbf 0$）。$C_D$ は定数または $Re$ などの関数として差し替え可能にする。$(Re, S)$ の表で与える形は §7.9（A1）。サッカーボールでは、$C_D$ が $Re$ に強く依存する領域（いわゆる抗力危機）がキックの速度域と重なる可能性が指摘されており、定数 $C_D$ の適用範囲は調査課題とする（[OQ-07](research/references-and-open-questions.md)、R-04）。

- 係数は $C_D \ge 0$ とする（負の値はエネルギーを供給するため、入力の検証で拒否する）。
- **ゼロ速度**：$\lvert\mathbf v_r\rvert \le \varepsilon_v$ のときは、抗力・マグヌス力・§7.5 (c) のトルクをすべて $\mathbf 0$ とし、$Re$・$S$ と係数を評価しない（$S$ はこのとき定義されない）。$\varepsilon_v > 0$、値は M1.2 で決める（P-23）。

### 7.4 マグヌス力

$$
\mathbf F_M = \tfrac12\,\rho\,A\,C_L\,|\mathbf v_r|^2\,\frac{\boldsymbol\omega\times\mathbf v_r}{|\boldsymbol\omega\times\mathbf v_r|}
\qquad(|\boldsymbol\omega\times\mathbf v_r| > \varepsilon\ \text{のとき。それ以外は}\ \mathbf F_M = \mathbf 0)
$$

- $C_L$ のモデル候補：定数、$S$ の関数、測定表の補間（[OQ-07](research/references-and-open-questions.md)）。$(Re, S)$ の表の形は §7.9（A1）。
- この形では $\boldsymbol\omega$ の $\mathbf v_r$ に平行な成分は力の向きに寄与しない。$C_L$ を $|\boldsymbol\omega|$ と $|\boldsymbol\omega_\perp|$（$\mathbf v_r$ に垂直な成分）のどちらで評価するかは未決定。実装は暫定で、§7.6 の $S$（$|\boldsymbol\omega|$ による定義）を係数の関数に渡す（T1.2-05。係数データの出典が決まったら、その定義に合わせる、OQ-07）。
- $\varepsilon$ はゼロ除算を避けるための閾値で、$\varepsilon > 0$（値は M1.2 で決める、P-21）。$\lvert\mathbf v_r\rvert \le \varepsilon_v$ の場合は §7.3 の規則が先に適用される。
- **定数 $C_L$ の制約**：$C_L$ を定数（$\neq 0$）とすると、$\lvert\boldsymbol\omega\rvert$ が小さくても力の大きさは $\tfrac12\rho A C_L\lvert\mathbf v_r\rvert^2$ のままで、$\boldsymbol\omega \to \mathbf 0$ や $\boldsymbol\omega \parallel \mathbf v_r$ に近づいても小さくならず、閾値 $\varepsilon$ の境界で不連続に 0 へ跳ぶ。このため、定数 $C_L$ は検証用（VER-F05、F10 など）と位置づけ、キックの計算には $\boldsymbol\omega \to \mathbf 0$ で $C_L \to 0$ となるモデル（例：$S$ に比例する形。係数の値と適用範囲は未決定、OQ-07）を候補とする。
- **$S$ の折れ線のモデル**（決定、2026-10-19、人間が承認）：$C_L$ を点 $(S_i, C_i)$ の列で与える。
  - 点は $S$ の昇順（狭義単調増加）に並べ、最初の点は $S = 0$ とする。
  - 点の間は線形補間する。最後の点より大きい $S$ では最後の値を使う。
  - 表が空、値が有限でない、最初の $S$ が 0 でない、$S$ が増加しない場合は `invalid-coefficient` を返す。
  - $C_L(0) = 0$ とすれば、$\boldsymbol\omega \to \mathbf 0$ で力が連続に 0 へ近づき、上の定数 $C_L$ の制約を避けられる。
  - 関数を含まない素のデータなので、一括計算（`simulateKick`）でも使える（[04 §9](04-architecture.md)）。
  - 値は §10.2 の P-13 を参照。根拠のある文献（Goff & Carré 2009）の測定は、$\boldsymbol\omega \perp \mathbf v$ のトップスピンの例である。この例では $\lvert\boldsymbol\omega\rvert = \lvert\boldsymbol\omega_\perp\rvert$ なので、$S$ の定義の違い（§7.6）は区別されない。
- 係数の符号：通常向きの揚力を $C_L > 0$ と定義する。負の $C_L$ を許すかは未決定。実装は暫定で、有限であれば符号を制限しない（マグヌス力は符号によらず仕事をしないため、エネルギーを供給しない。T1.2-05）。
- 符号の確認：$+x$ 方向に飛ぶボールのバックスピンは $\boldsymbol\omega \parallel +\hat{\mathbf z}$ で、$\hat{\mathbf z}\times\hat{\mathbf x} = +\hat{\mathbf y}$ より上向きの力になる（VER-F10）。

### 7.5 回転減衰

候補（[OQ-08](research/references-and-open-questions.md)）：

- (a) なし：$\boldsymbol\tau_{\text{aero}} = \mathbf 0$。実装検証の基準として必ず用意する。
- (b) 線形：$\boldsymbol\tau_{\text{aero}} = -c_\omega\,\boldsymbol\omega$。$c_\omega$ は有次元（kg·m²/s）で、$c_\omega \ge 0$。
- (c) 無次元トルク係数：$\boldsymbol\tau_{\text{aero}} = -\tfrac12\,\rho\,A\,R\,C_M\,|\mathbf v_r|^2\,\hat{\boldsymbol\omega}$（$C_M \ge 0$、無次元。$S$、$Re$ の関数の候補）。$\hat{\boldsymbol\omega} = \boldsymbol\omega/\lvert\boldsymbol\omega\rvert$ は $\lvert\boldsymbol\omega\rvert > \varepsilon_\omega$ のときだけ評価し、$\lvert\boldsymbol\omega\rvert \le \varepsilon_\omega$ または $\lvert\mathbf v_r\rvert \le \varepsilon_v$ のときは $\boldsymbol\tau_{\text{aero}} = \mathbf 0$ とする。$\varepsilon_\omega > 0$、値は M1.2 で決める（P-24）
  - **既知の限界**（定数 $C_M$、2026-10-18）：トルクの大きさが $\lvert\boldsymbol\omega\rvert$ によらないため、1 ステップでの減速量 $\sim \Delta t\,\lvert\boldsymbol\tau\rvert/I_B$ と同程度まで $\lvert\boldsymbol\omega\rvert$ が小さくなると、RK4 の中間段で $\hat{\boldsymbol\omega}$ の向きが反転し、更新後の $\boldsymbol\omega$ がわずかに逆向きになりうる（連続系では回転軸は反転しない）。逆向きの残りは、その減速量の程度以下。例えば $C_M = 0.01$、$\lvert\mathbf v_r\rvert = 30$ m/s、$\Delta t = 0.005$ s では約 0.03 rad/s 以下（見積もり）。補正はせず、定数 $C_M$ は §7.4 の定数 $C_L$ と同じく検証用と位置づける。$C_M$ が $S$ に比例する場合は、$\lvert\mathbf v_r\rvert$ が一定ならトルクが $\boldsymbol\omega$ に比例し（§7.5 (b) と同じ形）、RK4 の 1 ステップの増幅率 $1 - z + z^2/2 - z^3/6 + z^4/24$（$z$ は減衰率 × Δt）は実数の $z$ で常に正なので反転しない。一般の $C_M(S)$ では、$\lvert\boldsymbol\omega\rvert \to 0$ で $C_M \to 0$ となるだけでは反転しないとは限らず（反例：$C_M = S^{0.1}$ で刻みが大きい場合、IV-03-C の F-D01）、刻みが十分小さいことが必要である（Codex のレビュー指摘、人間の判断により既知の限界として記録。記述は IV-03-R で修正、2026-10-18）

### 7.6 無次元数

$$
Re = \frac{\rho\,|\mathbf v_r|\,(2R)}{\eta},\qquad S = \frac{R\,|\boldsymbol\omega|}{|\mathbf v_r|}
$$

$S$ の定義に $|\boldsymbol\omega_\perp|$ を用いる流儀もあり、採用する定義は未決定（係数データの出典の定義に合わせる）。$\lvert\mathbf v_r\rvert \le \varepsilon_v$ のときは $Re$・$S$ を評価しない（§7.3）。

### 7.7 数値積分

- 固定刻み $\Delta t$。候補：古典的 4 次ルンゲ＝クッタ法（主）、半陰的オイラー法（比較用）（[OQ-12](research/references-and-open-questions.md)）。
- 四元数は各ステップの後に正規化する。
- **地面イベント**（暫定、M1.2 で確定）：判定量を $h = y - R$ とする。
  - 検出：ステップの開始で $h > 0$、終了で $h \le 0$ のとき、そのステップ内に接地があったとみなす。終了でちょうど $h = 0$ の場合も含む（このときはステップの終了時刻を接地時刻とする）。
  - 接地時刻：**二分法**で求める。ステップの開始状態から部分刻み $\tau$ だけ同じ積分法で積分し直した $h(\tau)$ を評価し、区間幅が打ち切り幅 $\delta_t$ 以下になったら終了する。接地時刻には区間の右端（$h \le 0$ 側）を採る。$\delta_t$ の値は TOL-C とともに決める。線形補間は比較用とする（時刻の精度は通常 2 次にとどまり、積分法の次数を引き継がない）。
  - 二分法の反復回数の上限は $\lceil\log_2(\Delta t/\delta_t)\rceil$ とし、区間幅の条件を満たさなくても上限で終了する（浮動小数点の精度で区間が縮まなくなる場合への備え）。$\delta_t$ は、時刻の浮動小数点の分解能より十分大きく取る。
  - その時刻の状態で §8.1 の処理を行う。区間の右端を採るため、ボールは最大で $\lvert v_y\rvert\,\delta_t$ 程度地面に食い込む。バウンドの計算の前に、位置の $y$ 成分だけを $R$ に戻す（$x$・$z$、速度、姿勢、角速度は変えない）。この射影による位置エネルギーの変化 $m g (R - y)$（$\le m g \lvert v_y\rvert\,\delta_t$）は診断値として記録する。射影により、バウンド後の状態は $h = 0$ から始まる。
  - 残り時間：ステップの開始時刻を $t_k = k\Delta t$、接地時刻を $t^{*}$ とすると、バウンド処理の後に残り時間 $t_{k+1} - t^{*}$ を 1 回積分して $t_{k+1}$ に戻り、以降は元の刻み $t_k = k\Delta t$ に従う（結果の再現性と収束試験のため、時刻の格子をずらさない）。
  - 初期状態：飛翔の開始時に $h \le 0$ の場合（衝突直後の地面上のボールなど）は、開始時刻を接地イベントとして扱わない。$v_y < 0$ なら §8.3、$v_y = 0$ なら §8.2 の処理になる。
  - 重複の防止：バウンド処理後の状態は $h \le 0$ から始まるため、次のステップの開始で $h > 0$ という条件を満たさず、同じ接地を二重に検出しない。
  - 制約：判定はステップの両端だけで行うため、最初の接触を捉えられると保証できるのは、ステップ内で $h$ の符号が 1 回だけ変わる場合に限る。1 ステップの間に $h$ が負になって正に戻る（地面をかすめる）場合や、複数回交差する場合は検出できないか、最初の接触にならないことがある。$\Delta t$ を決める際に、この見落としが起こりうる速度域を確認する。
  - 離地と再接地が同じステップ内で起きる場合（ごく小さなバウンド）の見落としを避けるため、転がりへの移行の閾値 $v_{\text{rest}}$（§8.1）に $e_g\,v_{\text{rest}} \ge g\,\Delta t/2$ という条件を課す（$e_g > 0$ の場合）。これにより、転がりへ移らずにバウンドしたボールの滞空時間は、重力だけの近似で $\Delta t$ 以上になる。
- 終了条件：停止（§8.2）、最大シミュレーション時間、領域外（領域の定義は未決定、[OQ-25](research/references-and-open-questions.md)。決まるまでは実装しない）。
- $\Delta t$ は描画 FPS と独立に、収束試験（VER-F02）の結果から決める。

### 7.8 適用限界

- 空力は剛体球としての合力（抗力・揚力）とトルクのみで表す。パネル形状・縫い目・表面性状の影響は係数に集約する。
- 大気は一様で無風。気温・気圧・高度による密度の変化は扱わない。
- 無回転に近いボールの不規則な挙動（いわゆる無回転シュート）は再現対象外（Phase 4）。
- 空力係数は未同定であり、軌道の定量的な妥当性は保証しない。

### 7.9 係数の $(Re, S)$ の表（A1、2026-11-22、[spec 004](../specs/004-aero-update/spec.md)）

$C_D$（§7.3）と $C_L$（§7.4）は、定数・$S$ の折れ線・関数に加えて、$Re$ と $S$ の格子の上の値の表で与えられる。力の式（§7.3・§7.4）と縮退の規則は変えない。

- **表**：$Re$ の格子 $Re_0 < Re_1 < \dots < Re_{J-1}$（$J \ge 1$）、$S$ の格子 $0 = S_0 < S_1 < \dots < S_{K-1}$（$K \ge 1$）、値 $C_{jk}$（$J$ 行 × $K$ 列）。
- **評価**：$\hat{Re} = \min(\max(Re, Re_0), Re_{J-1})$、$\hat S = \min(S, S_{K-1})$ とし（範囲の外は端の値。外挿しない）、$\hat{Re}$ を含む区間 $[Re_j, Re_{j+1}]$ と $\hat S$ を含む区間 $[S_k, S_{k+1}]$ で双線形補間する：
  $$C = (1-t)(1-u)\,C_{jk} + t(1-u)\,C_{j+1,k} + (1-t)u\,C_{j,k+1} + tu\,C_{j+1,k+1},\quad t = \frac{\hat{Re}-Re_j}{Re_{j+1}-Re_j},\ u = \frac{\hat S - S_k}{S_{k+1}-S_k}$$
  $\hat{Re}$ がちょうど格子点のときは、その点の行の値になる（$t$ = 0 または 1）。$J = 1$（または $K = 1$）なら、その方向には一定とする。
- **入力**：$Re$・$S$ は §7.6 の定義（$S$ は暫定で $\lvert\boldsymbol\omega\rvert$ による）。$\lvert\mathbf v_r\rvert \le \varepsilon_v$ のときは評価しない（§7.3）。評価のときは $Re \ge 0$（$\rho = 0$ なら $Re = 0$ で、表の最初の行の値を使う。抗力・マグヌス力は $\rho$ に比例するので 0 になる。IV-07-C の D02）。$Re$ の計算に $\eta$（P-11）を使う。
- **検証**（積分の前、表ごとに 1 回）：格子・値がすべて有限、$Re$ の格子が狭義単調増加で正、$S$ の格子が $S_0 = 0$ から狭義単調増加、値の行数・列数が格子と一致。$C_D$ の表は値が非負（§7.3）。満たさなければ `invalid-coefficient` を返す。$C_L$ の表の値の符号は §7.4 と同じく制限しない。
- **連続性**：双線形補間なので、係数は $(Re, S)$ について連続で、格子線の上（範囲の端の線を含む）で 1 階微分が不連続になりうる（隣り合うセルが同じ 1 次式になる場合や、$J = K = 1$ では連続。IV-07-C の H04）。時間刻みの収束（VER-F02 の方法）で、格子線をまたぐ軌道の次数への影響を確かめて記録する（06 §4.2 の VER-F18）。
- **$C_L(Re, 0)$**：$S = 0$ の列を 0 にすれば、$\boldsymbol\omega \to \mathbf 0$ で力が連続に 0 へ近づく（§7.4 の定数 $C_L$ の制約を避ける）。表の検証では要求しない（§7.4 の $S$ の折れ線と同じ）。既定の表（§10.4）は 0。
- **回転による $C_D$ の変化**：$C_D$ の表は $S$ に依存してよい。$C_D \ge 0$ なので、抗力はエネルギーを供給しない（§7.3）。
- 関数を含まない素のデータなので、一括計算（`simulateKick`）でも使える（[04 §9](04-architecture.md)）。

## 8. 接地モデル

### 8.1 バウンド

- 地面を、無限質量で静止した剛体として §6 のソルバーを適用する：$\mathbf n = +\hat{\mathbf y}$、$\mathbf r_B = -R\,\hat{\mathbf y}$、地面の速度 $\mathbf 0$、係数は $e_g$、$\mu_g$。
- 連成がないため §6.8 の閉形式が使える。回転するボールのバウンドで、摩擦によってスピンと並進速度が変化する。
- 微小なバウンドが無限に続く問題を避けるため、衝突直前の法線速度 $|u_n^-|$ が閾値 $v_{\text{rest}}$ 以下になったら転がりへ移る（§8.2）。移行の瞬間は、$e_g = 0$ とした地面との衝突として同じソルバーで解き（接線方向の摩擦の衝撃を含む）、その後 $y = R$、$v_y = 0$ として転がりの状態に入る。$e_g = 0$ の場合は、バウンドの結果が移行と同じ（$v_y^+ = 0$）になるため、$|u_n^-|$ によらず常に転がりへ移る（T1.3-08、2026-10-19）。地面は静止し $\mathbf n = \hat{\mathbf y}$、$\mathbf r_B \parallel \mathbf n$ なので、$u_n^- = v_y$ である。

### 8.2 転がりと停止（暫定・優先度は調整可、[OQ-09](research/references-and-open-questions.md)）

- 拘束：$y = R$、$v_y = 0$。
- **働く力**（2026-11-14 に改定、それ以前は空力を無視していた）：転がりの間（滑り・純転がりとも）、水平方向に次の力が働く。
  - 接触点の摩擦：滑りの間は動摩擦、純転がりの間は拘束を保つ静止摩擦。
  - 転がり抵抗：重心に働く大きさ $\mu_r m g$ の力で、水平速度 $\mathbf v$ と逆向き（$\hat{\mathbf v} = \mathbf v/\lvert\mathbf v\rvert$）。$\lvert\mathbf v\rvert \le \varepsilon_v$（P-23）のときは 0 とする（向きが定まらないため）。
  - 空気抗力：§7.3 の $\mathbf F_D$（重心に働く。抗力の ON/OFF の設定に従う）。$\mathbf v$ は水平なので $\mathbf F_D$ も水平。以下、$\mathbf F_D = -m\,k\,\lvert\mathbf v\rvert\,\mathbf v$、$k = \rho A C_D/(2m)$ と書く（$C_D$ は §7.3 と同じモデルを、そのときの $\mathbf v$・$\boldsymbol\omega$ で評価する）。
  - 接地面のねじり摩擦：鉛直軸まわりのトルク（下の「ねじり摩擦」、2026-11-14 に追加）。
  - 無視するもの：マグヌス力（§7.4）と回転減衰（§7.5）。純転がりで $\omega_y = 0$ ならマグヌス力は鉛直で、地面の反力に吸収される。$\omega_y \ne 0$ のときの水平成分（転がりながら曲がる効果）と、鉛直成分による垂直抗力の変化は扱わない（適用限界）。
- **滑りを伴う転がり**：接触点の速度 $\mathbf u_t = \mathbf v_t + \boldsymbol\omega\times(-R\hat{\mathbf y}) \ne \mathbf 0$ の間、大きさ $\mu_g m g$ の動摩擦力が $\hat{\mathbf u}_t$ と逆向きに働く。
  $$
  \dot{\mathbf v} = -\mu_g g\,\hat{\mathbf u}_t - \mu_r g\,\hat{\mathbf v} - k\lvert\mathbf v\rvert\mathbf v,\qquad
  \dot{\boldsymbol\omega}_h = \frac{\mu_g g}{\kappa R}\,(\hat{\mathbf y}\times\hat{\mathbf u}_t),\qquad
  \dot{\mathbf u}_t = -\mu_g g\Bigl(1 + \frac1\kappa\Bigr)\hat{\mathbf u}_t - \mu_r g\,\hat{\mathbf v} - k\lvert\mathbf v\rvert\mathbf v
  $$
  （$\boldsymbol\omega_h$ は水平成分。転がり抵抗と抗力は重心に働くので回転を変えない。）$\mathbf u_t$ の向きは、$\hat{\mathbf v} \parallel \hat{\mathbf u}_t$ で $k = 0$ の場合を除いて変わりうる。
- **純転がり**：$\mathbf u_t = \mathbf 0$ を保つ。必要な静止摩擦力は $\mathbf F_s = \dfrac{\kappa}{1+\kappa}\,m\,(\mu_r g + k\lvert\mathbf v\rvert^2)\,\hat{\mathbf v}$ で、並進と回転は同時に減速する。
  $$
  \dot{\mathbf v} = -\frac{\mu_r g + k\lvert\mathbf v\rvert^2}{1+\kappa}\,\hat{\mathbf v}
  $$
  速度の向きは変わらない。$k$ が定数（$C_D$ が定数）で、下の維持条件が区間の初めに成り立てば（$v$ は減るので区間全体で成り立つ）、閉形式で解ける。$a = \mu_r g/(1+\kappa)$、$c = k/(1+\kappa)$、初速 $v_0$ として（VER-G07 の参照式。IV-05-D3 の I-07 を受けて場合分けを明記、2026-11-14）：
  - $a > 0$、$c > 0$：$\theta_0 = \arctan(v_0\sqrt{c/a})$、$v(t) = \sqrt{a/c}\,\tan(\theta_0 - \sqrt{ac}\,t)$。速さが 0 になる時刻 $\theta_0/\sqrt{ac}$、それまでの距離 $\ln(1 + c v_0^2/a)/(2c)$。
  - $a > 0$、$c = 0$：$v(t) = v_0 - a t$。速さが 0 になる時刻 $v_0/a$、距離 $v_0^2/(2a)$。
  - $a = 0$、$c > 0$：$v(t) = v_0/(1 + c v_0 t)$、距離 $\ln(1 + c v_0 t)/c$。速さは有限の時刻で 0 にならない（終了は停止の閾値か最大時間による）。
  - $a = 0$、$c = 0$（転がり抵抗 0 かつ抗力 OFF）：$v(t) = v_0$（減速しない。終了は最大時間による）。
  - 閉形式は、低速で力を 0 にする域（$\lvert\mathbf v\rvert \le \varepsilon_v$、§7.3）を除いた理想化したモデルの解で、$v > \varepsilon_v$ の範囲でだけ数値の結果と比べる（IV-05-D3b の S-09）。
  - ここでの「速さが 0 になる時刻」は運動方程式の解の性質で、下の積分での静止への切り替えや、停止イベント（閾値による終了）とは別のもの。
- **純転がりと滑りの境目**：純転がりを保てるのは $\lvert\mathbf F_s\rvert \le \mu_g m g$、すなわち
  $$
  \frac{\kappa\,(\mu_r g + k\lvert\mathbf v\rvert^2)}{1+\kappa} \le \mu_g g
  $$
  の間（等号では純転がり）。この不等式は、**すでに $\mathbf u_t = \mathbf 0$ の状態**で純転がりを保てるかの条件（以下、維持条件）で、滑っている状態の滑りを消す条件ではない。滑りが消えるのは、動摩擦によって $\mathbf u_t$ が 0 に達したときで、純転がりへ移るにはそのとき維持条件も成り立つ必要がある（IV-05-D3 の I-04、2026-11-14）。維持条件を満たさないときは滑りとして扱う。純転がりから滑りへ移るときの $\hat{\mathbf u}_t$ は $-\hat{\mathbf v}$（動摩擦が $\hat{\mathbf v}$ の向きに働き、回転が並進より速くなる）。上の滑りの式で $\hat{\mathbf u}_t = -\hat{\mathbf v}$ とすると、$\dot{\mathbf u}_t\cdot\hat{\mathbf v} = \mu_g g(1+1/\kappa) - \mu_r g - k\lvert\mathbf v\rvert^2$ で、これが負（$\mathbf u_t$ が $-\hat{\mathbf v}$ の向きに育つ）になる条件は上の不等式の否定と一致する。滑りの間にも転がり抵抗をかけることで、境目が 1 つに揃う（2026-11-14 に決定。それ以前は滑りの間は動摩擦だけだった）。
- **純転がりを保てない係数**：$\kappa\,\mu_r/(1+\kappa) > \mu_g$ の構成（速さによらず純転がりを保てない）は扱わず、パラメータの範囲外（`invalid-parameter`）とする（決定、2026-10-19）。
- **ねじり摩擦**（2026-11-14 に追加、人間が承認。それ以前は $\omega_y$ を減衰させなかった。Lab で、曲がるキックの後に静止してもその場で回り続けたため）：点接触の摩擦力は接触点（重心の真下）に働くので鉛直軸まわりのトルクを持たず、転がり抵抗と抗力は重心に働くのでトルクを持たない。実際の接地は面で、面の中で回転方向にこすれる摩擦が $\omega_y$ を減らす。これを、有効長さ $\ell_s$（P-29）を使った一定の大きさのトルクで表す：
  $$
  \tau_y = -\operatorname{sign}(\omega_y)\,\mu_g\,m\,g\,\ell_s,\qquad
  \dot\omega_y = -\alpha_s\operatorname{sign}(\omega_y),\quad \alpha_s = \frac{\mu_g\,g\,\ell_s}{\kappa R^2}
  $$
  - $\omega_y = 0$ に達したら 0 のまま止める（Coulomb 摩擦の静止。向きは反転しない）。$\ell_s = 0$ なら $\omega_y$ は変わらない（改定前の挙動）。
  - $\ell_s$ の意味：接地面を半径 $a$ の円とすると、圧力が一様なら $\ell_s = \tfrac23 a$、Hertz の圧力分布なら $\ell_s = \tfrac{3\pi}{16} a$（接地面の上で $\mu_g p\,r$ を積分した値）。値は P-29 の仮置き。
  - 滑り・純転がり・静止のどの状態でも働く。$\omega_y$ は接触点の滑り $\mathbf u_t$ に入らない（$\hat{\mathbf y}\times(-R\hat{\mathbf y}) = \mathbf 0$）。$C_D$ は §7.3 どおり $\omega_y$ を含む $\boldsymbol\omega$ で評価するので、$C_D$ が $S$ に依存するモデル（スピン表・関数）では、$\omega_y$ が抗力と維持条件を通して水平の運動に影響する。$C_D$ が $S$ に依存しない場合（定数など）と抗力 OFF の場合に限り、水平の運動（$\mathbf v$、$\boldsymbol\omega_h$、位置）と状態の切り替えは $\omega_y$ によらない（IV-05-D4 の T-01、2026-11-14）。
  - 扱わないもの（適用限界）：滑りの摩擦とねじりの摩擦の連成（両者で摩擦の上限を分け合う効果、Contensou 効果）。それぞれ独立に Coulomb の上限をかける。バウンドの衝突（§6.8 の点接触の力積）でのねじり摩擦。空中の $\omega_y$ の減衰は §7.5 による。
- **停止**（終了）：各ステップの終了時に $|\mathbf v| < v_{\text{stop}}$ かつ $|\boldsymbol\omega| < \omega_{\text{stop}}$ を判定し、最初に満たしたステップの終了時刻を停止イベントの時刻とする（ステップ内の時刻は求めない。閾値は P-19 の仮置き）。力学の「静止」との区別は下の「静止と終了の区別」。
- **停止の保証はしない**：$\alpha_s = 0$（$\ell_s = 0$ または $\mu_g = 0$）で $\lvert\omega_y\rvert \ge \omega_{\text{stop}}$ が残る場合や、$\mu_r = 0$ かつ抗力 OFF の場合は、停止条件を満たさないことがある（抗力があれば $\mu_r = 0$ でも閾値までは減速する。2026-11-14）。その場合は最大シミュレーション時間で終了し、`max-time` イベントとして記録する。
- **積分**（暫定、2026-11-14。それ以前は閉形式）：抗力が速さに依存するため、一般には閉形式で解けない。滑り・純転がり・静止の切り替えは、**ステップごとに判定**し、切り替えの時刻は求めない（決定、2026-11-14。IV-05-D3 の I-01・I-02・I-08 を受けて、二分法で時刻を求める案から変更）。切り替えのあるステップは 1 次精度で、時刻は最大で Δt 程度ずれる。切り替えのないステップは RK4 で進める。ステップの開始時刻を $t_k$、外力（重心に働く転がり抵抗と抗力の和）を $\mathbf F_e$ とし、各ステップを次の順で進める。
  - **$\omega_y$ の更新**（下の手順 1〜3 に共通、2026-11-14 に追加）：$\omega_y$ の変化は水平の状態によらないので、RK4 の状態に含めず、各ステップの終わりに閉形式で更新する：$\omega_{y,k+1} = \operatorname{sign}(\omega_{y,k})\max(\lvert\omega_{y,k}\rvert - \alpha_s\Delta t,\ 0)$。ステップの途中の時刻 $t_k + s$ の値も同じ式（$\Delta t$ を $s$ に置き換える）で求め、水平の RK4 の各段（$C_D$ の評価）、移行の候補（候補の状態の $\omega_y$ は $\omega_{y,k+1}$）、姿勢の積分の各段で使う（IV-05-D4 の T-01・T-02）。転がりに入った接地のステップでは、転がりに入った時刻からステップの終わりまでの残り時間で 1 回更新し、その後は元の格子に戻る（§7.7。T-05）。
  1. **静止**（水平の速度と回転が 0）：位置と水平の状態は変えず、姿勢だけ $\omega_y\hat{\mathbf y}$ で回す（$\omega_y$ は上の更新で減る）。$\lvert\mathbf v\rvert = 0$ では転がり抵抗も抗力も 0 なので、静止から動き出すことはない。
  2. **純転がり**（$\mathbf u_t = \mathbf 0$）で、$t_k$ の状態で維持条件が成り立つ場合：
     - 静止の判定（数値上の規則）：$\lvert\mathbf v_k\rvert \le \varepsilon_v$、または $\lvert\mathbf v_k\rvert \le a_k\,\Delta t$ なら、$t_{k+1}$ で静止とする（水平の速度と回転を 0、$\omega_y$ は上の更新に従う。位置は $\mathbf x_k + \tfrac12\mathbf v_k\Delta t$）。$a_k = (\mu_r g + k_k\lvert\mathbf v_k\rvert^2)/(1+\kappa)$ は $t_k$ で実際に働く減速度で、$\lvert\mathbf v_k\rvert \le \varepsilon_v$ のときは $C_D$ を評価しない（前者の条件で静止になるため）。前者の条件は、力を 0 にする域（§7.3、P-23）に入った純転がりが減速しないまま残ることを防ぐ（IV-05-D3 の I-03、IV-05-D3b の S-01）。
     - この規則は、ステップの間の減速度を $a_k$ で一定とみなす近似で、連続系で速さが 0 になる時刻と同じではない。抗力で減速度が下がっていく間は、連続系より早く静止になりうる（ずれの大きさは保証しない）。一方、減速度が時間とともに増えない場合（$C_D$ が定数など）は、連続系で速さが 0 になる時刻を含むステップより遅くはならない（IV-05-D3b の S-02）。静止のステップの位置は近似で、連続系の停止位置とは一致しない。
     - それ以外：純転がりの運動方程式を RK4 で 1 ステップ進め、終わりに拘束（$\omega_x = v_z/R$、$\omega_z = -v_x/R$）を課し直す（丸め誤差の除去）。
  3. **滑り**、または純転がりで維持条件が成り立たない場合：摩擦がないとしたときの試行の滑り $\mathbf u^{*} = \mathbf u_{t,k} + (\mathbf F_e/m)\,\Delta t$ と、ステップの終わりに滑りを 0 にするのに必要な摩擦の力積 $\mathbf P = -m\,\mathbf u^{*}/(1 + 1/\kappa)$ を求める（$\mathbf F_e$ は $t_k$ の値）。
     - $\lvert\mathbf P\rvert \le \mu_g m g\,\Delta t$ で、$\mathbf P$ を加えた後の状態（移行の候補。維持条件の $C_D$ はこの状態で評価する）で維持条件が成り立つなら、このステップの間に滑りが消えるとみなす（移行のステップ、1 次精度）：$\mathbf v_{k+1} = \mathbf v_k + (\mathbf F_e\Delta t + \mathbf P)/m$、水平の角速度は拘束から決め、位置は $\mathbf x_k + \tfrac12(\mathbf v_k + \mathbf v_{k+1})\Delta t$、以降は純転がり。
     - それ以外：移行の候補は捨て、$t_k$ の状態から滑りの運動方程式を RK4 で 1 ステップ進める。RK4 の段で $\mathbf u_t = \mathbf 0$ になった場合（純転がりから滑りへ入る最初のステップなど）は、$\hat{\mathbf u}_t$ の代わりに $\hat{\mathbf u}^{*}$ を使う（純転がりから入るときは $\hat{\mathbf u}^{*} = -\hat{\mathbf v}$ で、上の境目の向きと一致する）。
  - 維持条件を確かめるのは 2 か所：純転がりを続けるか（手順 2、$t_k$ の状態で評価）と、滑りから移る候補を受け入れるか（手順 3、候補の状態で評価）。ステップの途中だけで維持条件が破れる場合は捉えない（適用限界、IV-05-D3 の I-02、IV-05-D3b の S-03）。$C_D$ が速さに依存すると、純転がりに戻った後に別の速度域で再び維持条件が破れることがある。これは物理の条件の変化で、数値上の行き来ではない（S-06）。
  - 滑りの間に $\lvert\mathbf v\rvert$ が 0 を通る場合（強いバックスピンなど）は、転がり抵抗の向きがステップの途中で反転する。この不連続は RK4 のまま積分する（精度は落ちる。適用限界）。
  - 姿勢は力学に影響しない。RK4 で進めるステップでは、姿勢を状態に含めて同じ RK4 で積分する（各段の $\boldsymbol\omega$ はその段の値。$\omega_y$ は上の閉形式の値）。静止・移行のステップ（1 次精度）では、$\boldsymbol\omega$ の水平成分を $\boldsymbol\omega_k$ から $\boldsymbol\omega_{k+1}$ へ時間の 1 次式で補間し（$\omega_y$ は閉形式の値。T-02）、姿勢だけを RK4 で積分する。どちらも積分後に正規化する。検証で比べる状態に姿勢は含めない（IV-05-D3b の S-10）。
- **静止と終了の区別**（IV-05-D3 の I-06）：上の「静止」は水平の運動が止まった力学の状態で、$\omega_y$ は残りうる。シミュレーションの終了（`stop` イベント）は、上の「停止」の判定（$\boldsymbol\omega$ は $\omega_y$ を含む全成分、厳密な不等号）で決める。$\lvert\omega_y\rvert \ge \omega_{\text{stop}}$ が残る間は、静止しても終了しない（IV-05-D3b の S-07）。$\alpha_s > 0$（$\mu_g > 0$ かつ $\ell_s > 0$）なら $\omega_y$ は有限の時刻 $\lvert\omega_y\rvert/\alpha_s$ で 0 になるので、水平が静止した後に停止の判定を満たす（最大時間がそれより長ければ）。$\alpha_s = 0$ でも、残った $\lvert\omega_y\rvert$ が $\omega_{\text{stop}}$ 未満なら停止できる。停止の判定が最大時間まで一度も成り立たなければ `max-time` で終わる（IV-05-D4 の T-04）。
- 芝の変形・芝目・人工芝の挙動は扱わない。

### 8.3 キックの瞬間の地面

- ボールは初期に地面の上で静止している。キックの衝突中に地面から受ける反力の衝撃は無視する（§6.1 の単一点接触の仮定）。
- 衝突後の速度が地面へ向かう成分を持つ場合（$v_y^+ < 0$）は、飛翔の開始直後に §8.1 のバウンドとして処理する。
- 実際には足・ボール・地面が同時に接触しうる。この扱いは Phase 2 以降で再検討する（[OQ-10](research/references-and-open-questions.md)）。

## 9. 測定値の定義

| 測定値 | 定義 |
|---|---|
| 初速 | 足との衝突直後のボール速度 $\mathbf v^+$ の大きさ。有限時間の接触（§6.14）では、接触の終わり（時刻 $t_c$）の速度を $\mathbf v^+$ とし、以下の「衝突直後」も同じ |
| 打ち出し角（垂直） | $\theta = \operatorname{atan2}\!\left(v_y^+, \sqrt{(v_x^+)^2 + (v_z^+)^2}\right)$ |
| 打ち出し方向（水平） | $\psi = \operatorname{atan2}(v_z^+, v_x^+)$（右が正） |
| スピン量 | 衝突直後の $\vert \boldsymbol\omega^+\vert $。表示は rpm |
| スピン成分 | 衝突直後の速度方向に基づく正規直交基底 $\mathbf e_1 = \hat{\mathbf v}$、$\mathbf e_2 = (\hat{\mathbf v}\times\hat{\mathbf y})/\vert \hat{\mathbf v}\times\hat{\mathbf y}\vert $、$\mathbf e_3 = \mathbf e_2\times\mathbf e_1$ への射影。$\omega_{\text{gyro}} = \boldsymbol\omega\cdot\mathbf e_1$（進行方向軸まわり）、$\omega_{\text{back}} = \boldsymbol\omega\cdot\mathbf e_2$（正がバックスピン）、$\omega_{\text{side}} = \boldsymbol\omega\cdot\mathbf e_3$（正のとき、マグヌス力は進行方向に対して左向き）。$\hat{\mathbf v}$ が鉛直に近い場合は定義できないため「定義不能」とする（判定：$\lvert\hat{\mathbf v}\times\hat{\mathbf y}\rvert \le \varepsilon_{\text{vert}}$、または $\mathbf v^+ = \mathbf 0$。$\varepsilon_{\text{vert}}$ は P-27、仮置き、T1.2-09） |
| 最高到達点 | 最初の接地までのボール中心の高さ $y$ の最大値 |
| キャリー | 初期のボール中心と、最初の接地時のボール中心との水平距離 |
| 着地点 | 最初の接地時のボール中心の $(x, z)$ |
| 横ずれ | 着地点の $z$ |
| 飛行時間 | 足との衝突から最初の接地までの時間（有限時間の接触では、接触の終わり $t_c$ から） |
| 総距離 | 初期のボール中心と、停止イベントの時刻のボール中心との水平距離（キャリーと同じ基準）。停止イベントがない場合（最大シミュレーション時間で終了した場合を含む）は定義しない（T1.3-08、2026-10-19） |

実装（暫定、T1.2-09、`packages/physics-core/src/metrics/flight-metrics.ts`）：衝突直後の状態は軌道の最初のサンプルとする（VER-S02）。最高到達点は、サンプルの最大値に加えて、$v_y$ が正から 0 以下に変わる区間を位置と速度の 3 次エルミート補間で補って求める（誤差は $O(\Delta t^4)$、真空中の放物運動では厳密）。「最初の接地」には飛翔の開始時刻の地面上の処理（§7.7 の「初期状態」。イベント種別は `start-on-ground`）を含めない（決定、2026-10-18）。接地がない場合（最大時間で終了）は、飛行時間・着地点・キャリー・横ずれを「なし」とし、最高到達点は軌道の終わりまでの最大値とする。

表示名（「左回転」など）や表示単位は UI で決める。定義そのものは本表を正本とする。

## 10. パラメータ表

### 10.1 確からしさの区分

| 区分 | 意味 |
|---|---|
| 定義値 | 定義によって決まる値 |
| 規格値 | 規格・規則で定められた値や範囲。本表では一次情報との照合状況を併記する |
| 文献値 | 一次情報を確認した文献の値。適用条件を併記する |
| 実測同定 | 本プロジェクトの実測から同定した値 |
| 仮置き | 動作確認のための暫定値。物理的根拠がないか弱い |
| 仮定 | 対象範囲の決定として置く値（例：Phase 1 は無風）。測定や文献の値ではない |
| 未決定 | 値もモデルも決まっていない |

### 10.2 パラメータ一覧（初版）

| ID | 記号 | 意味 | 単位 | 値 | 確からしさ | 出典・備考 |
|---|---|---|---|---|---|---|
| P-01 | $m_B$ | ボール質量 | kg | 0.43（規格の範囲 0.41–0.45 の中央） | 仮置き（範囲は規格値・照合済み） | 範囲は IFAB 競技規則 第 2 条 1 項（theifab.com の最新版、2026-10-19 照合）：試合開始時に 410–450 g。中央の値を選んだのは仮置き（2026-10-19、人間が承認） |
| P-02 | $R$ | ボール半径 | m | $0.69/2\pi \approx 0.1098$（外周の範囲 0.68–0.70 m の中央から換算、$R = C/2\pi$） | 仮置き（範囲は規格値・照合済み） | 範囲は IFAB 競技規則 第 2 条 1 項（theifab.com の最新版、2026-10-19 照合）：外周 68–70 cm。中央の値を選んだのは仮置き（2026-10-19、人間が承認） |
| P-03 | $\kappa$ | ボール慣性係数 | — | 0.61 | 文献値 | S. Barber & M. J. Carré, "The effect of surface geometry on soccer ball trajectories", Sports Engineering 13(1), 47–55 (2010), doi:10.1007/s12283-010-0048-x（受理版で確認、research §2.2 の L-09）の Table 1：4 種類のボール（空気圧 0.9 bar）の質量・直径・慣性モーメント（二本吊り法、誤差 ±5 %）から $\kappa = I/(mr^2)$ = 0.600–0.626（平均 0.613）。適用条件：5 号球の通常の空気圧。2026-11-15、人間が決定（ADR-0009。それ以前は 2/3、仮置き・出典なし）。OQ-06 |
| P-04 | $m_A$ | 足の質量 | kg | 1.2 | 仮置き | 出典なし（2026-10-18、T0-08、人間が承認）。成人の足と靴を合わせたおおよその質量として置いた動作確認用の値。一次情報で確認した文献値ではない。脚の関節拘束を含む「有効衝突質量」（§11）とは別の量。OQ-02 |
| P-05 | $\mathbf I_A^{\text{body}}$ | 足の慣性テンソル | kg·m² | P-04・P-06 から §5.2 の直方体の式で計算：$\mathrm{diag}(0.00164,\ 0.0074,\ 0.00776)$ | 仮置き | 一様密度の仮定。P-04・P-06 が仮置きのため仮置き。OQ-02 |
| P-06 | $L_x,\ L_y,\ L_z$ | 足（直方体）の寸法 | m | $(0.26,\ 0.10,\ 0.08)$ | 仮置き | 出典なし（2026-10-18、T0-08、人間が承認）。$L_x$ を足の長さ、$L_y$ を幅、$L_z$ を厚さとみなした、靴を含むおおよその大きさ。接触面（$+z_b$ 面）は $L_x \times L_y$。一次情報で確認した値ではない。OQ-02 |
| P-07 | $e$ | 足–ボールの反発係数 | — | 0.5 | 仮置き | 出典なし（2026-10-19、人間が承認）。二次情報に蹴りの反発係数 0.46–0.68 の記載があるが、一次情報は未照合。また、その値は足の「有効質量」を使う定義で、本モデルの自由剛体どうしの $e$ とは別の量（§11）。衝突速度・内圧に依存する可能性。OQ-04 |
| P-08 | $\mu$ | 足–ボールの摩擦係数 | — | 0.5 | 仮置き | 出典なし（2026-10-19、人間が承認）。靴の材質・湿潤に依存する可能性。OQ-05 |
| P-09 | $g$ | 重力加速度 | m/s² | 9.80665 | 定義値 | 標準重力。地域差は無視 |
| P-10 | $\rho$ | 空気の密度 | kg/m³ | 1.225 | 規格値（一次情報未照合） | 国際標準大気の海面値（15 °C、101 325 Pa）とされる値。二次情報（大学の教材の表）で確認。実際の気象条件では変わる |
| P-11 | $\eta$ | 空気の粘性係数 | Pa·s | $1.789\times10^{-5}$ | 規格値（一次情報未照合） | 国際標準大気の海面値とされる値。二次情報で、P-10 との比が動粘性係数 $1.460\times10^{-5}$ m²/s と整合することを確認。$Re$ を使う係数モデルでだけ使う（一括計算では使わない、04 §6） |
| P-12 | $C_D$ | 抗力係数 | — | $(Re, S)$ の表（§7.9、値は §10.4） | 文献値（図の読み取り）・一部仮置き | **2026-11-22 決定（A2-01、人間が承認）。2026-11-24 に Lab の既定へ反映（A3-03、`MODEL_VERSION` `0.2.0`）**。無回転の $C_D(Re)$ は T. Asai, K. Seo, O. Kobayashi, R. Sakashita, "Fundamental aerodynamics of the soccer ball", Sports Engineering 10, 101–110 (2007), doi:10.1007/BF02844207（research の L-10）の Fig. 4 の Roteiro（32 枚パネルの実物の 5 号球、風洞、無回転、7〜35 m/s）。回転による増加は同じ論文の Fig. 8（Teamgeist（14 枚パネル）の実物大の模型、22〜30 m/s、$S_p$ 約 0.1〜0.3）。22〜30 m/s 以外の回転による増加は、22〜30 m/s の平均の増加量が速さによらないと仮定した**仮置き**。範囲の外は端の値（**仮置き**）。読み取りの不確かさ ±0.004（Claude Code と Codex の独立の読み取り）。論文は測定の不確かさを示していない。それまでの値：0.2（定数、Goff & Carré 2009）。OQ-07 |
| P-13 | $C_L$ | 揚力（マグヌス）係数 | — | $(Re, S)$ の表（§7.9、値は §10.4） | 文献値（図の読み取り・当てはめの式）・一部仮置き | **2026-11-22 決定（A2-01、人間が承認）。2026-11-24 に Lab の既定へ反映（A3-03、`MODEL_VERSION` `0.2.0`）**。22〜30 m/s は L-10（Asai ら 2007）の Fig. 9 の横力係数 $C_s$（Teamgeist の実物大の模型、風洞、$S_p$ 約 0.1〜0.3。2 rev/s の点は角速度が不安定とされるため使わない）。約 10〜20 m/s は M. J. Carré, S. R. Goodwill, S. J. Haake, Proc. IMechE C 219(7), 657–666 (2005), doi:10.1243/095440605X31463（research の L-04、縮尺模型の風洞）の当てはめの式（Table 2）を $Re$ 1.5・2.0・2.5・2.9×10⁵ で評価した値。$S = 0$ の列は 0（仮定）。範囲の外は端の値（**仮置き**）。ボールの種類が出典で異なる（限界）。それまでの値：$S$ の折れ線 $(0, 0)$、$(0.25, 0.3)$、$(1, 0.3)$（仮置き、水準は Goff & Carré 2009）。OQ-07 |
| P-14 | $c_\omega$ | 線形の回転減衰係数（§7.5 (b)） | kg·m²/s | 未決定 | 未決定 | $c_\omega \ge 0$。OQ-08 |
| P-15 | $e_g$ | 地面の反発係数 | — | 0.6 | 仮置き | 出典なし（2026-10-19、人間が承認）。FIFA の人工芝の品質基準に垂直反発 60–100 cm の範囲がある（試験法 FIFA 01）が、落下の高さを一次情報で確認していないため換算していない。地面の種類に依存。OQ-09 |
| P-16 | $\mu_g$ | 地面の摩擦係数 | — | 0.6 | 仮置き | 出典なし（2026-10-19、人間が承認）。OQ-09 |
| P-17 | $\mu_r$ | 転がり抵抗係数 | — | 0.15 | 仮置き（文献からの間接の見積もり） | 2026-11-14、人間が承認（それ以前は 0.05、出典なし）。見積もり：FIFA の天然芝の評価（FIFA natural pitch rating system、https://digitalhub.fifa.com/m/58aa765dd3e85f26/original/FIFA-natural-pitch-rating-system_EN.pdf）の最上位の区分の転がり距離 4.0–10.0 m と、H. J. Kolitzus, "Ball Roll Behavior"（ISSS、https://www.isss-sportsurfacescience.org/downloads/documents/ZPKPAJJUWY_Ball_Roll_BehaviorKS.pdf）の試験台を出たボールの速さ 3.20 m/s（FIFA 承認球での実測とされる値）から、平均減速度 $v^2/2s$ = 0.51–1.28 m/s²、$\mu_r = a(1+\kappa)/g$ = 0.09–0.22（見積もりの時点の P-03 の $\kappa = 2/3$。$\kappa$ = 0.61 では 0.08–0.21 で、値 0.15 は変えない。抗力は約 0.07 m/s² 以下で無視）。**訂正（2026-11-22）**：以前は同じ資料の「約 2.5 m/s で 0.8–1.0 m/s²」との整合も根拠に挙げていたが、取り下げる。これは実測値ではなく UEFA の計時ゲート試験の基準（速度差 0.7 m/s）を換算した値で、同資料はこの基準が、転がり距離の基準に必要な減速度より厳しいと指摘している（同資料 p. 3）。値 0.15 は変えない。2 つの資料を組み合わせた見積もりで、両者の試験条件が同じかは確認していない。実際の減速度は速さに依存する（Kolitzus は $a + b\,v$ の形を示す。例の測定点は約 1.0–2.6 m/s の 3 点、同資料 p. 4 の図の読み取り）が、モデルは一定の $\mu_r$ と抗力だけで表す。$\kappa\,\mu_r/(1+\kappa) \le \mu_g$ の条件あり（§8.2。P-03・P-16 の値では 0.06 ≤ 0.6）。OQ-09 |
| P-18 | $\Delta t$ | 物理の時間刻み | s | 候補 0.005 | 仮置き | 収束試験（VER-F02、06 §4.2 の記録）で精度は制約にならないことを確認し、他の制約に余裕を持たせた暫定の候補（T1.2-04）。確定は OQ-12 |
| P-19 | $v_{\text{rest}},\ v_{\text{stop}},\ \omega_{\text{stop}}$ | 転がり移行・停止の閾値 | m/s, rad/s | 0.1、0.05、0.5 | 仮置き | 数値上の閾値で、出典なし（2026-10-19、人間が承認）。$e_g v_{\text{rest}} \ge g\Delta t/2$ の条件あり（§7.7、接地のたびに確認し、満たさなければ `invalid-parameter`。P-15・P-18 の仮置きでは 0.06 ≥ 0.0245）。$v_{\text{stop}},\ \omega_{\text{stop}} > 0$（停止の判定が厳密な不等号のため、0 では静止しても停止しない）。OQ-09 |
| P-20 | $\mathbf w$ | 風速 | m/s | $\mathbf 0$ | 仮定 | Phase 1 は無風 |
| P-21 | $\varepsilon$ | マグヌス力の縮退判定の閾値（$\lvert\boldsymbol\omega\times\mathbf v_r\rvert$ に対する） | m/s² 相当 | $10^{-9}$ | 仮置き | 数値上の閾値、$\varepsilon > 0$（T1.2-05）。根拠：$\boldsymbol\omega \parallel \mathbf v_r$ のときの外積の丸め誤差は $\lvert\boldsymbol\omega\rvert\lvert\mathbf v_r\rvert$ の機械イプシロン（約 $2.2\times10^{-16}$）倍の数倍で、$\lvert\boldsymbol\omega\rvert \le 10^3$ rad/s・$\lvert\mathbf v_r\rvert \le 10^2$ m/s の範囲では $10^{-10}$ 未満。これより大きく、力の向きの計算に意味がある最小の大きさとして選んだ。物理的な根拠はない |
| P-22 | $C_M$ | 空力トルク係数（§7.5 (c)） | — | 未決定 | 未決定 | $C_M \ge 0$。OQ-08 |
| P-23 | $\varepsilon_v$ | ゼロ速度の判定閾値（$\lvert\mathbf v_r\rvert$ に対する） | m/s | $10^{-6}$ | 仮置き | 数値上の閾値、$\varepsilon_v > 0$（T1.2-05）。根拠：抗力は $\lvert\mathbf v_r\rvert^2$ に比例し 0 で連続なので、閾値以下で 0 とすることによる力の差は $\tfrac12\rho A C_D\varepsilon_v^2$（$C_D \le 1$ で約 $2\times10^{-14}$ N）で無視できる。$S$ の分母が 0 に近づくことを避ける目的だけの値。物理的な根拠はない |
| P-25 | $\varepsilon_t$ | 接線速度がほぼ 0 とみなす閾値（$\lvert\mathbf u_t^-\rvert$ に対する、§6.8） | m/s | $10^{-9}$ | 仮置き | 数値上の閾値（T1.3-03）。根拠：$\mathbf u_t^-$ の計算に残る丸め誤差は $\lvert\mathbf u^-\rvert$ の機械イプシロン倍の数倍で、$\lvert\mathbf u^-\rvert \le 100$ m/s では $10^{-13}$ 程度。これより十分大きく、滑り方向 $\mathbf u_t^-/\lvert\mathbf u_t^-\rvert$ が丸め誤差で決まる状況を避ける目的だけの値。物理的な根拠はない |
| P-26 | $\varepsilon_\phi$ | $\phi$ の基準軸を切り替える閾値（$\hat{\mathbf y}$ の射影の長さに対する、§6.2） | — | $10^{-6}$ | 仮置き | 数値上の閾値（T1.3-06）。根拠：射影の長さ $\ell$ で正規化した基準軸の相対誤差は機械イプシロン $/\ell$ 程度で、$\ell = 10^{-6}$ でも約 $2\times10^{-10}$。$\mathbf n$ と $\hat{\mathbf y}$ のなす角が約 $6\times10^{-5}$ 度以内のときだけ切り替わる。物理的な根拠はない |
| P-24 | $\varepsilon_\omega$ | 無回転の判定閾値（$\lvert\boldsymbol\omega\rvert$ に対する、§7.5 (c)） | rad/s | $10^{-6}$ | 仮置き | 数値上の閾値、$\varepsilon_\omega > 0$（T1.2-06）。根拠：$\hat{\boldsymbol\omega}$ の正規化でのゼロ除算を避ける目的だけの値。$10^{-6}$ rad/s は約 $10^{-5}$ rpm で、表示・測定値に影響しない。定数 $C_M$ では閾値の境界でトルクが不連続に 0 になる（§7.4 の定数 $C_L$ と同じ性質）。物理的な根拠はない |
| P-27 | $\varepsilon_{\text{vert}}$ | スピン成分を定義不能とする閾値（$\lvert\hat{\mathbf v}\times\hat{\mathbf y}\rvert$ に対する、§9） | — | $10^{-6}$ | 仮置き | 数値上の閾値（T1.2-09）。根拠：$\lvert\hat{\mathbf v}\times\hat{\mathbf y}\rvert = \cos\theta$ で、$10^{-6}$ は打ち出し角が鉛直から約 $6\times10^{-5}$ 度以内。基底 $\mathbf e_2$ の正規化の分母が丸め誤差の水準まで小さくなることを避ける目的だけの値。物理的な根拠はない。§9 に閾値の記載がなかったため追加した（追加と値の仮置きを承認、2026-10-18） |
| P-28 | $\tau_{\text{diag}}$ | 衝突診断の警告の相対的な判定幅（§6.8 の手順 5、§6.11） | — | $10^{-9}$ | 仮置き | 数値上の閾値（T1.3-05）。衝突の係数 `diagnosticRelativeTolerance` として渡す（Core は既定値を持たない。PR #12 のレビューで、ソルバーの固定値から変更、2026-10-20）。エネルギー増加は $\Delta T > \tau_{\text{diag}} \cdot \tfrac12\lvert\mathbf J\rvert(\lvert\mathbf u^-\rvert + \lvert\mathbf u^+\rvert)$、滑り方向の反転は $\mathbf u_t^+\cdot\hat{\mathbf t} < -\tau_{\text{diag}}\lvert\mathbf u^-\rvert$ のとき警告する。根拠：$\Delta T$ の各項の大きさに対する丸め誤差は機械イプシロンの数十倍程度で、それより十分大きく、物理的に意味のある増加（探索で見つかった例は $10^{-2}$ J 以上）より十分小さい。物理的な根拠はない |
| P-29 | $\ell_s$ | 接地面のねじり摩擦の有効長さ（§8.2） | m | 0.01 | 仮置き | 出典なし（2026-11-14、人間が承認）。接地面の半径 $a \approx 1.5$ cm（ボールが芝に少し沈んで接する大きさ）で圧力を一様とした $\tfrac23 a$ の目安。サッカーボールと芝のねじり摩擦の実測は見つかっていない。P-16・P-03・P-02 の値で $\alpha_s \approx 8.0$ rad/s²（$\omega_y = 50$ rad/s が約 6 s で 0。$\kappa = 2/3$ のときは 7.3 rad/s²）。$\ell_s \ge 0$。OQ-09 |
| P-30 | $\Delta P$ | ボールの内圧（ゲージ圧）。有限時間の接触（§6.14）の $k = 2\pi R\,\Delta P$ と、面接触（§6.16）の法線の力 $\Delta P\,\pi a^2$ に使う | Pa | 88 260（900 g/cm²） | 文献値（試験の条件の値） | **2026-11-26 決定（P2-A2、人間が承認）**。H. Shinkai ら ISBS 2008（research の L-01）の試験のボールの内圧 900 g/cm² をゲージ圧とみなした値（ゲージ圧かは書かれていない）。規則の範囲は 0.6〜1.1 bar（research の L-11 の Table 2 の † 印、FIFA の規則からとされる。規則そのものは確認していない）。$k = 2\pi R\,\Delta P$ の式は L-11（係数は L-13 と食い違い、理論上未解決）。この値で $k \approx 6.09\times10^4$ N/m |
| P-31 | $c$ | ボールの減衰係数（§6.14.3） | N·s/m | 25.5 | 文献値からの換算（仮置きを含む） | **2026-11-26 決定（P2-A2、人間が承認）**。research の L-11 の Table 2：サッカーボールを硬い面に 0〜10 m/s で落としたときの平均の $e$ = 0.79。§6.14.8 の 1 次元の式で、無限質量の壁・$m = m_B$（P-01）・$k$（P-02・P-30）のとき $e^{*} = 0.79$ となる $\zeta \approx 0.0788$ から $c = 2\zeta\sqrt{k m_B}$。キックの速さで同じかは未確認（L-11 は小さい押し込みでは速さにあまり依存しないとする）。P-01・P-02・P-30 を変えても $c$ は自動では変わらない |
| P-32 | $v_s$ | 摩擦の正則化の速さ（§6.14.3） | m/s | 0.1 | 仮置き | **2026-11-26 決定（P2-A2、人間が承認）**。数値上の値で、物理的な根拠はない。小さいほど Coulomb 摩擦に近いが、接線方向の時定数が約 $m_t v_s/(\mu F_n)$（$m_t$ は接線方向の有効質量。ボールでは $\kappa m_B/(1+\kappa)$ 程度）に縮み、$\Delta t_c$（P-33）を小さくする必要がある（RK4 の安定性）。値は VER-K の収束試験で見直す |
| P-33 | $\Delta t_c$ | 接触の時間刻み（§6.14.5） | s | 候補 $10^{-6}$ | 仮置き | **2026-11-26 決定（P2-A2、人間が承認）**。接触 約 8 ms を約 8000 刻み。$k$ の振動の周期（約 17 ms）と、P-32 の接線の時定数（$F_n$ が 3000 N のとき約 $10^{-5}$ s）より十分短くした暫定の候補。収束試験（VER-K）で決める（OQ-12） |
| P-34 | $m_S$ | 下腿の質量（§6.15.2） | kg | 3.16 | 文献値（体格は仮置き） | **2026-11-28 決定（P2-C1、人間が承認）**。research の L-12（de Leva 1996、Table 4）の男性の質量比 4.33 % × 基準の体重 73.0 kg。体重・体格の選び方は仮置き（キックの文献の被験者の体重は使っていない） |
| P-35 | $l_S$ | 下腿の長さ（膝関節中心 → 外果、§6.15.2） | m | 0.434 | 文献値（体格は仮置き） | **2026-11-28 決定（P2-C1）**。L-12 の男性の平均（434.0 mm）。外果を足首の関節の位置とみなす |
| P-36 | $\lambda_S$ | 下腿の重心の位置（膝からの長さの比、§6.15.2） | — | 0.4459 | 文献値 | **2026-11-28 決定（P2-C1）**。L-12 の男性（44.59 %） |
| P-37 | $(\rho_x, \rho_y, \rho_z)$ | 下腿の回転半径の比（$l_S$ に対する、§6.15.2） | — | (0.249, 0.255, 0.103) | 文献値（一部は読み取り 1 件） | **2026-11-28 決定（P2-C1）**。L-12 の男性。$\rho_y$（矢状面、0.255）は Claude Code と Codex の読み取りが一致。$\rho_x$（横断面、0.249）・$\rho_z$（長軸、0.103）は Codex の読み取りだけ（research §2.4）。軸との対応は §6.15.2 の仮定。慣性モーメントは $(0.0369,\ 0.0387,\ 0.0063)$ kg·m² |
| P-38 | $\mathbf r_{AJ}^{\text{body}}$ | 足首の点（足の物体座標、§6.15.3） | m | (−0.08, 0, 0.04) | 仮置き | **2026-11-28 決定（P2-C1）**。出典なし。足の直方体（P-06）の甲の面（$+z_b$）の上で、かかと（$-x_b$ の端 −0.13 m）から 5 cm つま先寄り。足首の位置の文献は確認していない |
| P-39 | $\theta_p$ | 既定の姿勢の底屈の角度（§6.15.3） | rad | 1.047（60°） | 仮置き | **2026-11-28 決定（P2-C1）**。出典なし。インステップキックで足を伸ばした姿勢の目安。接触の瞬間の足首の角度の文献は確認していない。感度を VAL（P2-C5）で記録する。**2026-12-28 決定（spec 009、止まりの実装と同時に適用）**：0.733 rad（42°）に変える。出典は L-28 の当たる瞬間の底屈 41.6 ± 10.8°。Lab のキック入力「足首の伸ばし具合」で選べるようにする |
| P-40 | $k_\theta$ | 足首の回転のばね（§6.15.4） | N·m/rad | 200 | 仮置き | **2026-11-28 決定（P2-C1）**。出典なし。人の足首の測定値（キックの測定ではない）は約 24〜420（research §2.7）で、200 はその中にある。**Lab のキック入力「足首の固さ」で 20〜420 を選べる**（[ADR-0017](decisions/0017-ankle-stiffness-input.md)）。L-01 の底屈の角変位（7.0°・10.1°）には合わせない（spec 005 §5）。足の足首まわりの慣性（約 0.02 kg·m²）では固有の周期が約 60 ms で接触（約 7 ms）より長く、接触中の動きへの効きは小さい見込み。0〜$10^4$ の感度を記録する |
| P-41 | $c_\theta$ | 足首の回転の減衰（§6.15.4） | N·m·s/rad | 0 | 仮置き | **2026-11-28 決定（P2-C1）**。出典なし。0 にして、エネルギーの収支を見やすくする |
| P-42 | $k_J$ | 足首（と動かす膝）の並進のペナルティのばね（§6.15.4） | N/m | $10^8$ | 仮置き | **2026-11-28 決定（P2-C1）**。数値上の値で、物理的な根拠はない。法線力 3000 N で食い違い 約 0.03 mm。振動の周期 約 0.6 ms（$\Delta t_c$ の約 600 倍）。VER-L08 で、大きくしたときの収束を記録する |
| P-43 | $c_J$ | 同、ペナルティの減衰（§6.15.4） | N·s/m | $2\times10^4$ | 仮置き | **2026-11-28 決定（P2-C1）**。数値上の値。$m_J \approx 0.87$ kg で減衰の比 約 1.1（振動を抑える）。散逸はエネルギーの収支に出す |
| P-44 | $\varepsilon_J$ | 足首の食い違いの警告の閾値（§6.15.6） | m | $10^{-3}$ | 仮置き | **2026-11-28 決定（P2-C1）**。数値上の値。$k_J$ の既定で予想される食い違い（約 0.03 mm）の約 30 倍 |
| P-45 | $R_f$ | 足の面の曲率半径（`sphere`、§6.16.1 の 3） | m | 0.3 | 仮置き | **2026-12-19 決定（P3-A2、人間が承認）**。出典なし（足・靴の面の曲率の数値は文献に見つからなかった、research §2.6）。VAL では 0.2・0.3・0.5・1.0 m と `flat`（$R_f = \infty$）を並べて記録し、打ち出しや回転の実測に合わせて決めない（spec 007 §7 の 12、06 §5） |
| P-46 | $\mathbf Q_1\dots\mathbf Q_5$ | 足の形の頂点（足の物体座標、右足、§6.17） | m | $(-0.025, 0.017, 0.022)$、$(-0.011, 0.031, -0.017)$、$(-0.011, -0.032, -0.017)$、$(0.096, 0.028, 0.022)$、$(0.096, -0.032, 0.022)$ | 文献値からの換算（仮置きを含む） | **2026-12-28（spec 008、FB-A1）**。公開の足のスキャン 50 件（research の[調査メモ](research/foot-shape-and-ball-stiffness.md) D-foot-1、対象者の説明なし）に合わせた Claude Code の測定。独立の測り直し（IV-12-D）は完全には再現せず、差を確認中。物体座標の原点の位置（足長の 44.15 %、L-12 の足の重心）は、高さと横の位置が仮置き |
| P-47 | $r_0$ | 足の形の丸み（裸足） | m | 0.016 | 文献値からの換算（仮置きを含む） | 同上。12・16・20 mm を比べ、表面のずれと接触面積の折り合いで選んだ（調査メモ §2.4）。20 mm との差は決め手がなく、仮置き |
| P-48 | $t_s$ | スパイクの甲の厚み | m | 0.002 | 仮置き | 2026-12-28。L-25 の 3 足の実測 1.75〜2.59 mm から。紐・ベロは含まない |
| P-49 | $\gamma$ | 空気の比熱比 | — | 1.4 | 仮定 | 二原子の理想気体の断熱変化とみなす |
| P-50 | $P_a$ | 大気圧 | Pa | 101 325 | 定義値 | 標準大気圧。標高・天候の差は無視 |
| P-51 | $N_\psi$ | $\Sigma$ の積分の分割数（§6.17.3） | — | 32 | 仮置き | 数値上の値。16〜256 を比べて決めた（§6.17.7） |
| P-52 | $\beta_0$ | 足の部位の角度（甲・内側・外側、§6.17.5） | rad | 0、1.396（80°）、−1.047（−60°） | 仮置き | スキャンの測定に使った向き |
| P-53 | $\Delta t_c$ | 足の形での接触の時間刻み（P-33 の代わり、§6.17.7） | s | $2\times10^{-5}$ | 仮置き | 数値上の値。脚ありでは $4\times10^{-5}$ s で発散する |
| P-60 | $\theta_{\max}$ | 足首の止まりの角度（底屈、§6.15.9） | rad | 0.960（55°） | 文献値（モデルへの対応は近似） | **2026-12-28 決定（spec 009）**。research の L-28 の受け身の底屈の可動域 55.3 ± 3.2°（男子大学サッカー選手 11 名）。足を直方体で表すので、測定の角度との対応は近似。番号 P-46〜P-59 は spec 008 が使う |
| P-61 | $k_{\text{stop}}$ | 足首の止まりのばね（§6.15.9） | N·m/rad | 3000 | 仮置き | **2026-12-28 決定（spec 009）**。出典なし（測定値は見つからなかった、research §2.7）。1000〜10000 の感度を記録する |

- Phase 1 は、本表の値で完了した（2026-11-15、T1.5-10）。Lab の既定のパラメータセットは本表の写し（[検証レポート](reports/phase1-verification-report.md) §5）。
- 値を変更したら、確からしさ・出典・適用条件を同時に更新する。
- UI のデフォルト値として「仮置き」の値を使う場合も、本表に値と「仮置き」の区分を記録する。

### 10.3 一括計算の入口で受け付ける範囲（仮置き）

`simulateKick`（[04 §6](04-architecture.md)）は、入力・物性値・設定が次の範囲にあることを入口でまとめて確かめ、範囲外なら補正や切り詰めをせずにエラーを返す（`packages/physics-core/src/pipeline/ranges.ts`）。

- **区分：仮置き**（2026-10-19、人間が承認）。
- **目的**：極端な値による桁あふれと、入力の誤りを防ぐことだけ。範囲は現実のキックで想定される値に数倍から 1 桁の余裕を持たせた。
- **意味しないこと**：現実の値の範囲でも、モデルの適用範囲でもない。
- 個々の関数は極端な値の組み合わせを扱わない（`packages/physics-core/AGENTS.md`）。

| 対象 | 範囲 | エラーの種別 |
|---|---|---|
| 接触点での足の速さ $\lvert\mathbf v_A^p\rvert$ | $\le 60$ m/s | `invalid-input` |
| 足の角速度の大きさ $\lvert\boldsymbol\omega_A\rvert$ | $\le 200$ rad/s | `invalid-input` |
| $m_B$（P-01） | 0.1–2 kg | `invalid-parameter` |
| $R$（P-02） | 0.05–0.3 m | 同上 |
| $\kappa$（P-03） | $0 < \kappa \le 1$ | 同上 |
| $m_A$（P-04） | 0.1–50 kg | 同上 |
| $L_x,\ L_y,\ L_z$（P-06） | 各 0.01–1 m | 同上 |
| $e$（P-07）、$e_g$（P-15） | 0–1 | 同上 |
| $\mu$（P-08）、$\mu_g$（P-16） | 0–2 | 同上 |
| $\mu_r$（P-17） | 0–1 | 同上 |
| $C_D$（P-12） | 0–2（表では各値） | 同上 |
| $C_L$（P-13） | $-2$–2（表では各値） | 同上 |
| $C_M$（P-22） | 0–1 | 同上 |
| $c_\omega$（P-14） | 0–1 kg·m²/s | 同上 |
| $g$（P-09） | 1–30 m/s² | 同上 |
| $\rho$（P-10） | 0–2 kg/m³ | 同上 |
| $\lvert\mathbf w\rvert$（P-20） | $\le 50$ m/s | 同上 |
| $\Delta t$（P-18） | $10^{-5}$–0.05 s | 同上 |
| $\Delta P$（P-30） | $10^4$–$3\times10^5$ Pa | 同上（有限時間の接触のときだけ） |
| $c$（P-31） | 0–$10^3$ N·s/m | 同上（同上） |
| $v_s$（P-32） | $10^{-4}$–10 m/s | 同上（同上） |
| $\Delta t_c$（P-33） | $10^{-8}$–$10^{-3}$ s | 同上（同上） |
| $m_S$（P-34） | 0.1–20 kg | `invalid-parameter`（脚のモデルのときだけ） |
| $l_S$（P-35） | 0.1–1 m | 同上 |
| $\lambda_S$（P-36） | $0 < \lambda_S < 1$ | 同上 |
| $\rho_x,\ \rho_y,\ \rho_z$（P-37） | 各 $0 < \rho \le 1$ | 同上 |
| $\mathbf r_{AJ}^{\text{body}}$（P-38） | 各成分 $-1$–$1$ m | 同上 |
| $\theta_p$（P-39） | $0$–$\pi$ rad | 同上 |
| $k_\theta$（P-40） | 0–$10^5$ N·m/rad | 同上 |
| $c_\theta$（P-41） | 0–$10^3$ N·m·s/rad | 同上 |
| $k_J$（P-42） | $0$–$10^{10}$ N/m | 同上 |
| $c_J$（P-43） | 0–$10^6$ N·s/m | 同上 |
| $\varepsilon_J$（P-44） | 正の有限値 | 同上 |
| $\theta_{\max}$（P-60） | $0$–$\pi$ rad、かつ $\theta_p \le \theta_{\max}$ | `invalid-parameter`（足首の止まりを使うときだけ） |
| $k_{\text{stop}}$（P-61） | 0–$10^5$ N·m/rad | 同上 |
| 接触の最大時間 $T_c$ | $0 < T_c \le 1$ s | `invalid-setting`（同上） |
| 接触のステップ数 $T_c/\Delta t_c$ | $\le 10^7$ | 同上（同上）。段階の API（`solveCompliantContact`）でも確かめる（2026-12-05、PR #34 のレビュー） |
| 足の面の曲率半径 $R_f$（P-45） | $R_f > R$ かつ $R_f \ge (h_d^2 + L_z^2)/(2L_z)$（$h_d = \tfrac12\sqrt{L_x^2 + L_y^2}$、球面が足の面の角で厚さ $L_z$ より下がらない十分条件。P-06 で約 0.161 m。寸法によっては幾何上必要な条件より厳しい（IV-11-D の疑義）。上限は設けないが、押し込み $h = R + R_f - d$ は $R_f$ が大きいと桁落ちし、確かめたのは $R_f \le 10^4$ m まで（VER-P05。IV-11-C の H03）。平らな面を使うなら `flat` を選ぶ。**仮置き**） | `invalid-parameter`（面接触の `sphere` のときだけ。2026-12-19 決定） |
| 足の形の頂点（P-46） | 1〜32 点、各成分 $-1$–$1$ m、同一平面にないこと（1 点なら球。検証用） | `invalid-parameter`（`foot` のときだけ） |
| $r_0$（P-47）、$t_s$（P-48） | $10^{-3}$–0.1 m、0–0.05 m | 同上 |
| $N_\psi$（P-51） | 8–4096 の偶数 | 同上 |
| $\beta_0$（P-52） | $-\pi$–$\pi$ rad | 同上 |
| $\Delta t_c$（P-53） | P-33 と同じ | 同上 |
| $\beta$（入力） | $-\pi$–$\pi$ rad | `invalid-input`（同上） |
| 最大シミュレーション時間 | $0 <$ maxTime $\le 120$ s | `invalid-setting` |
| ステップ数 maxTime / $\Delta t$ | $\le 10^6$ | 同上 |

- P-30〜P-33 の範囲は、数値の安定性を保証しない（2026-11-28、IV-08-D の疑義を受けて明記）。RK4 の安定には、$\Delta t_c$ が法線の振動の周期 $2\pi\sqrt{m/k}$ と、摩擦の正則化の時定数（約 $m_t v_s/(\mu F_n)$、P-32）より十分短いことが要る。既定の値での収束は VER-K10 に記録した。範囲の中で発散した計算は、§6.14.5 の判定で `contact-unstable` として返す（安定性を保証するものではない。2026-12-05、PR #34 のレビュー）。
- 範囲は、計算に使うパラメータだけに適用する。有限時間の接触（§6.14）では $e$（P-07）を確かめず、P-30〜P-33 と $T_c$ を確かめる。瞬間衝突では P-30〜P-33 を確かめない。面接触（§6.16）は有限時間の接触と同じに扱い、`sphere` のときだけ P-45 も確かめる（2026-12-19 決定）。たとえば抗力が OFF なら $C_D$ は確かめず、最初の接地で終了する設定なら地面の係数は確かめず、無限質量の足なら $m_A$ は確かめない（足の寸法 P-06 は接触点と面の判定に使うので、無限質量の足でも正の有限値であることを確かめる。有限時間の接触の段階の API でも同じ。2026-12-01、PR #34 のレビュー）。
- 閾値（P-19、P-21、P-23〜P-28）には範囲を設けず、各段階の検証（正の有限値など）だけを行う。P-25・P-28 は瞬間衝突（足とボールの衝突、または地面のバウンド `bounce-and-roll`）のときだけ要求する（有限時間の接触で最初の接地で終わる設定では使わない。2026-12-01、PR #34 のレビュー）。縮退判定の閾値（P-21・P-23・P-24）は、対応する力項を使うときだけ要求する。ただし P-23 は、転がり（`bounce-and-roll`）でも要求する（転がりの間の力の打ち切りと静止の判定に使う、§8.2、2026-11-14）。P-29 は係数で、転がり（`bounce-and-roll`）のときに要求し、$\ell_s \ge 0$ の有限値であることを確かめる（2026-11-14）。P-27 は未決定でもよい（スピン成分を定義不能とする）。
- P-11（$\eta$）は、係数（$C_D$・$C_L$・$C_M$）を $Re$ の関数または $(Re, S)$ の表（§7.9）で与え、その力項を使うときだけ正の有限値であることを確かめ、満たさなければ `invalid-parameter` とする（飛翔と転がりの間の抗力の両方。2026-11-14、PR #23 のレビューを受けて）。定数・$S$ の折れ線の係数では使わないので確かめない。
- 計算に使うパラメータの値が未決定（値なし）なら、該当する ID をまとめて `invalid-parameter` で返す。Core は既定値を持たない。

### 10.4 空力係数の表の値（2026-11-22、A2-01 で人間が承認）

P-12・P-13 の $(Re, S)$ の表（§7.9）の値。Lab の既定（`apps/web/src/params/aero-tables.ts`）は 2026-11-24 にこの表へ置き換えた（A3-03。それまでの既定は §10.2 の「それまでの値」）。Lab の表とスクリプトの出力が一致することは自動テスト（`apps/web/test/params/aero-tables.test.mjs`）で確かめる。表は `scripts/aero-tables.mjs` で、research の L-04・L-10 の値から作る（同じ出力になること）。

- **$Re$ の換算**：文献の $Re$ は速さに直してから、モデルの $Re$（§7.6、P-02・P-10・P-11 の値で 1 m/s あたり 15 037）にした。L-10 は 1 m/s あたり 15 172.4（図の凡例と速さ 22〜30 m/s から）、L-04 は 14 754（本文の「$Re$ 90 000 = 6.1 m/s」）。速さの列は参考。
- **出典の組み合わせと限界**：ボールの種類が混ざる（無回転の $C_D$ は 32 枚パネルの実物、回転の値は 14 枚パネルの模型、低い速さの $C_L$ は縮尺模型）。どの出典も、回転軸が気流に垂直な条件だけ（§7.6 の $S$ の定義の違いは区別されない）。
- **同定と検証**：VAL-04 の比較に使う L-06 の軌道は、この表に使っていない（[06 §5](06-validation.md)、spec 004 §4）。

**$C_L(Re, S)$**（P-13）

| 速さ m/s | モデルの Re | S=0 | S=0.05 | S=0.1 | S=0.15 | S=0.2 | S=0.25 | S=0.3 | S=0.4 | S=0.5 | 出典 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 10.2 | 152875 | 0.000 | 0.056 | 0.101 | 0.138 | 0.169 | 0.194 | 0.215 | 0.245 | 0.265 | L-04 の式（Re 1.5e5） |
| 13.6 | 203833 | 0.000 | 0.074 | 0.133 | 0.179 | 0.215 | 0.244 | 0.266 | 0.298 | 0.317 | L-04 の式（Re 2e5） |
| 16.9 | 254792 | 0.000 | 0.090 | 0.157 | 0.207 | 0.244 | 0.271 | 0.292 | 0.318 | 0.332 | L-04 の式（Re 2.5e5） |
| 19.7 | 295558 | 0.000 | 0.103 | 0.175 | 0.226 | 0.262 | 0.288 | 0.306 | 0.328 | 0.339 | L-04 の式（Re 2.9e5） |
| 22.0 | 330812 | 0.000 | 0.100 | 0.201 | 0.267 | 0.295 | 0.308 | 0.329 | 0.333 | 0.333 | L-10 Fig. 9 |
| 24.0 | 360885 | 0.000 | 0.119 | 0.239 | 0.245 | 0.269 | 0.297 | 0.295 | 0.295 | 0.295 | L-10 Fig. 9 |
| 26.0 | 390959 | 0.000 | 0.097 | 0.194 | 0.236 | 0.275 | 0.288 | 0.289 | 0.289 | 0.289 | L-10 Fig. 9 |
| 28.0 | 421033 | 0.000 | 0.117 | 0.222 | 0.241 | 0.270 | 0.280 | 0.280 | 0.280 | 0.280 | L-10 Fig. 9 |
| 30.0 | 451107 | 0.000 | 0.097 | 0.181 | 0.212 | 0.233 | 0.240 | 0.240 | 0.240 | 0.240 | L-10 Fig. 9 |

**$C_D(Re, S)$**（P-12）

| 速さ m/s | モデルの Re | S=0 | S=0.05 | S=0.1 | S=0.15 | S=0.2 | S=0.25 | S=0.3 | S=0.4 | S=0.5 | 出典 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 8.0 | 120295 | 0.427 | 0.454 | 0.480 | 0.502 | 0.531 | 0.545 | 0.551 | 0.552 | 0.552 | L-10 Fig. 4 ＋ ΔC_D(S)（仮置き） |
| 10.0 | 150369 | 0.430 | 0.457 | 0.483 | 0.505 | 0.534 | 0.548 | 0.553 | 0.555 | 0.555 | L-10 Fig. 4 ＋ ΔC_D(S)（仮置き） |
| 11.0 | 165406 | 0.430 | 0.457 | 0.483 | 0.505 | 0.534 | 0.548 | 0.553 | 0.555 | 0.555 | L-10 Fig. 4 ＋ ΔC_D(S)（仮置き） |
| 12.0 | 180443 | 0.396 | 0.422 | 0.449 | 0.470 | 0.500 | 0.514 | 0.519 | 0.521 | 0.521 | L-10 Fig. 4 ＋ ΔC_D(S)（仮置き） |
| 13.0 | 195480 | 0.349 | 0.376 | 0.402 | 0.424 | 0.453 | 0.467 | 0.472 | 0.474 | 0.474 | L-10 Fig. 4 ＋ ΔC_D(S)（仮置き） |
| 14.0 | 210516 | 0.286 | 0.312 | 0.339 | 0.360 | 0.390 | 0.404 | 0.409 | 0.411 | 0.411 | L-10 Fig. 4 ＋ ΔC_D(S)（仮置き） |
| 15.0 | 225553 | 0.201 | 0.228 | 0.254 | 0.276 | 0.305 | 0.319 | 0.324 | 0.326 | 0.326 | L-10 Fig. 4 ＋ ΔC_D(S)（仮置き） |
| 16.0 | 240590 | 0.138 | 0.164 | 0.191 | 0.212 | 0.242 | 0.256 | 0.261 | 0.263 | 0.263 | L-10 Fig. 4 ＋ ΔC_D(S)（仮置き） |
| 18.0 | 270664 | 0.132 | 0.158 | 0.185 | 0.206 | 0.236 | 0.250 | 0.255 | 0.257 | 0.257 | L-10 Fig. 4 ＋ ΔC_D(S)（仮置き） |
| 20.0 | 300738 | 0.145 | 0.171 | 0.198 | 0.219 | 0.249 | 0.263 | 0.268 | 0.270 | 0.270 | L-10 Fig. 4 ＋ ΔC_D(S)（仮置き） |
| 22.0 | 330812 | 0.153 | 0.180 | 0.207 | 0.238 | 0.264 | 0.257 | 0.285 | 0.294 | 0.294 | L-10 Fig. 4（S = 0）・Fig. 8 |
| 24.0 | 360885 | 0.162 | 0.195 | 0.228 | 0.228 | 0.254 | 0.288 | 0.285 | 0.285 | 0.285 | L-10 Fig. 4（S = 0）・Fig. 8 |
| 26.0 | 390959 | 0.151 | 0.173 | 0.194 | 0.228 | 0.264 | 0.275 | 0.275 | 0.275 | 0.275 | L-10 Fig. 4（S = 0）・Fig. 8 |
| 28.0 | 421033 | 0.151 | 0.184 | 0.216 | 0.231 | 0.258 | 0.281 | 0.281 | 0.281 | 0.281 | L-10 Fig. 4（S = 0）・Fig. 8 |
| 30.0 | 451107 | 0.150 | 0.168 | 0.187 | 0.214 | 0.246 | 0.256 | 0.256 | 0.256 | 0.256 | L-10 Fig. 4（S = 0）・Fig. 8 |
| 35.0 | 526291 | 0.150 | 0.176 | 0.203 | 0.224 | 0.254 | 0.268 | 0.273 | 0.275 | 0.275 | L-10 Fig. 4 ＋ ΔC_D(S)（仮置き） |

- ΔC_D(S)（22〜30 m/s の平均）：0.000、0.026、0.053、0.074、0.104、0.118、0.123、0.125、0.125。22〜30 m/s 以外の行の $S > 0$ は、無回転の値にこの増加量を足した**仮置き**。

## 11. 理論上の注意

- **有限質量の自由剛体の足は、実際の蹴り脚の完全なモデルではない。** 実際の足は足首・膝・股関節の拘束、筋力、関節剛性の影響を受ける。
- 研究で用いられる「有効衝突質量」は足単体の質量と同じではなく、接触位置・方向・姿勢・関節拘束に依存する。任意の数値を確定した物理定数として採用しない。
- 無限質量の動く壁は、外部から駆動される運動学的境界としての近似であり、足とボールだけの閉じた系を表さない。
- **接触時間は瞬間衝突モデルの出力ではない。** Phase 1 のモデルで接触時間・変形・圧力分布を再現できるかのように記述・表示しない。有限時間の点接触（§6.14）の接触時間・力の履歴・接近量は、点接触のばねのモデルの出力で、圧力分布は出力しない。接近量を変形と呼ばない。
- 保存則を検証するときは、外力、反発係数、摩擦、非弾性による散逸、拘束条件などの前提を明記する（[06](06-validation.md)）。

## 12. キック種別の扱い

- Phase 1 では、キック種別は**入力条件の組**（接触点、足の移動方向、足の姿勢、足上の接触位置）として近似的に表現するに留まる。
- キック種別ごとの出力補正（「インサイドなら一定のスピンを付与する」など）は行わない。
- 足の部位による形状・硬さ・曲率の違いは Phase 3 で、足形状と面接触として扱う。

## 13. 将来モデルへの拡張方針

| Phase | 拡張 | 候補手法 | Phase 1 との整合 |
|---|---|---|---|
| 2 | 有限時間接触・簡易変形 | 2a：§6.14（内圧から決めた線形ばね＋減衰、正則化した Coulomb 摩擦）。2b：§6.15（足首でつないだ下腿） | 剛体極限で瞬間衝突モデルと一致する条件を §6.14.8 に限定して書いた（VER-K） |
| 3 | 面接触・足形状 | §6.16：内圧 × 重なり体積の法線の力（圧力一様）、平らな面と球面の一部の足の面、摩擦は接触域の中心に集める。圧力・せん断の分布、局所的な滑り／固着、足の部位（3c、保留）は入れない | 小さい押し込みで §6.14 と、曲率 0 で平らな面と一致すること（§6.16.8、VER-P） |
| 4 | 関節拘束・高精度化 | 関節拘束付き多剛体の脚、関節剛性・筋力、FEM などの変形モデル、速度・回転・表面性状に依存する空力 | 拘束を外した極限で自由剛体の足と一致すること |

- 接触ソルバーは「衝突直前状態 → 衝突直後状態（＋将来は時系列）」のインタフェースで差し替える（[04 §1](04-architecture.md)）。
- 研究・実験データとの照合を通じてモデルを改良する（[06](06-validation.md)、[research](research/references-and-open-questions.md)）。

## 14. 未決定事項

本書に関係する未決定事項：OQ-02、OQ-03（UI での表現）、OQ-04、OQ-05、OQ-07〜OQ-10、OQ-12、OQ-23、OQ-25。§6.14 の $k$ の係数（research の L-11・L-13）。§6.15 の足首の位置・姿勢・剛性（P-38〜P-41、仮置き）。§6.16 の圧力一様の近似と $R_f$（P-45、仮置き）、$h < R$ の境界（仮置き）。OQ-01（足の形状）、OQ-06（$\kappa$）、OQ-11（座標系）は決定済み。一覧は [research/references-and-open-questions.md](research/references-and-open-questions.md) を正本とする。
