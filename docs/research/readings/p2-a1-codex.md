# P2-A1 文献の独立読取（Codex）

## 要約

- de Leva Table 4（誌面 p.1228）の対象4行を、PDF 本体の画像から全列読取した。Shank の質量比は F 4.81%、M 4.33%、Foot は F 1.29%、M 1.37%。端点ごとに長さ・重心位置・回転半径の基準が異なる。
- Tadrist & Darbois Texier Table 2 の Football は接触時間 8 ms、反発係数 0.79、規則上の圧力差 0.6–1.1 bar。実験で実際に設定した単一の圧力値は記載されていない。Table 3 に football の数値行はない。
- 式 (2.12) への直接代入は 0.6、0.8、1.1、1.8 bar の順に 10.128、8.771、7.480、5.847 ms。候補中では 1.1 bar が 8 ms に最も近いが、厳密一致はない。
- 原文の P0 は絶対圧と明記されている。一方、外気中のボールに働く圧力由来の正味接触力には圧力差を使うべきであり、原文の絶対圧と力の式には整合上の問題がある。

## 方法・独立性

2026-11-25 に、指定 scratchpad 内の `deleva1996.pdf`、`deleva_p1228.png`、`tadrist2017.pdf` だけを文献入力とした。外部検索、既存のリポジトリ文献メモ、spec、独立検証資料、git diff/log は参照していない。PDF スキルに従って画像を目視確認し、macOS 標準 PDFKit の文字抽出を補助に使った。抽出結果だけでは数式の根号・指数・表の対応が落ちるため、対象表・数式をレンダリング画像と照合した。追加パッケージは導入していない。補助ファイルは指定 scratchpad 内のみ。以下の「原文」「読取」と「独自計算・考察」を区別する。

## 1. de Leva (1996)

出典：Paolo de Leva, “Adjustments to Zatsiorsky-Seluyanov’s segment inertia parameters”, J. Biomechanics 29(9), 1223–1230。Table 4 は PDF 第6ページ、誌面 p.1228（スキャンのページ番号左端は欠けて「228」と見える）。

### キャプションと基準

キャプション冒頭の原文：

> Table 4. Adjusted parameters for females (F; body mass = 61.9 kg, stature = 173.5 m) and males (M; 73.0 kg, 1.741 m).

女性の身長はスキャン上で **173.5 m** と印字されている。単位または小数点の誤植と考えられるが、原文読取値を修正しない。男性は 73.0 kg、1.741 m、女性の体重は 61.9 kg。

続く説明では、質量は体重比、CM は proximal または cranial endpoint（Origin）からの距離、回転半径 r は各行の segment length に対する比である。以下の各セルは **F / M** の順。CM は Shank では KJC、Foot では HEEL を起点とする。

| Segment・端点（Origin → Other） | Longitudinal length (mm) F / M | Mass (%) F / M | Longitudinal CM position (%) F / M | Sagittal r (%) F / M | Transverse r (%) F / M | Longitudinal r (%) F / M |
|---|---:|---:|---:|---:|---:|---:|
| Shank：KJC → LMAL | 432.3 / 434.0 | 4.81 / 4.33 | 44.16 / 44.59 | 27.1 / 25.5 | 26.7 / 24.9 | 9.3 / 10.3 |
| Shank：KJC → AJC | 438.6 / 440.3 | 4.81 / 4.33 | 43.52 / 43.95 | 26.7 / 25.1 | 26.3 / 24.6 | 9.2 / 10.2 |
| Shank：KJC → SPHY | 426.0 / 427.7 | 4.81 / 4.33 | 44.81 / 45.24 | 27.5 / 25.8 | 27.1 / 25.3 | 9.4 / 10.5 |
| Foot：HEEL → TTIP | 228.3 / 258.1 | 1.29 / 1.37 | 40.14 / 44.15 | 29.9 / 25.7 | 27.9 / 24.5 | 13.9 / 12.4 |

端点の定義（p.1223）：KJC は膝関節中心、AJC は足関節中心、LMAL は外果の最外側点、HEEL は踵の最後方点、TTIP は最長の趾（第1または第2）の先端。SPHY は sphyrion（tibial sphyrion）で、脛骨の遠位端。端点略号は Table 4 の印字に従って転記した。

表の注記：`* Not adjusted values.`（Foot に付く）、`† Normal projection on the segment longitudinal axis.`、`‡ Assumed to lay on the segment longitudinal axis.`。質量列の F§ は Zatsiorsky et al. (1990a)、M¶ は Zatsiorsky et al. (1990b, 1993) に対応する。対象の Shank 端点には ‡、Foot の HEEL・TTIP には † が付く。

### 慣性モーメントの式（p.1229、右段末尾）

原文：

> The moment of inertia of a given segment about a given principal axis is

\[
I=(M\cdot\bar m)\cdot(l\cdot\bar r)^2.
\]

M は対象者の体重、m̄ は平均相対 segment mass、l は対象者の segment length、r̄ は当該軸の平均相対回転半径。表の百分率は計算時に 100 で割る（この換算説明は本読取の補足）。式は主軸まわりのもので、端点まわりにそのまま流用する式ではない。

### 判読の限界

提供 PNG は右端で切れ、**Transverse r の F/M、Longitudinal r の F/M は同 PNG からは読取不能**。キャプション右端も欠けている。しかし PDF 本体の第6ページにはこれらが残り、上表の対象セルはすべて目視判読できた。したがって最終的に数値不明として残る対象列はない。欠けた PNG に対して既知値を推測して埋めたものではない。

## 2. Tadrist & Darbois Texier (2017), arXiv:1708.01282v1

以下のページ番号は PDF の印字ページ番号。

### Table 2：Football（p.3）

| 原文ヘッダー | 単位 | Football の読取値 |
|---|---|---:|
| 2R0† | cm | 21.95 ± 0.3 |
| m† | g | 430 ± 20 |
| ΔP† | bar | 0.6–1.1 |
| t_contact | ms | 8 |
| e | 無次元（表では「-」） | 0.79 |
| U_max | m/s | 51 |
| E_kin（原文は筆記体 E） | J | 559 |
| E_d（同上） | J | 210 |

t_contact と e = U_out/U0 は実験の平均値。U_max は試合条件での最大速度、E_kin と E_d は試合条件での推定値で、実験の衝突速度ではない。キャプションの散逸エネルギー式は E_d = m U_max²(1−e²)/2。

- †：脚注原文 “Data from official rules.”。Football の出典は p.4 に続き “Laws of the game 2011-2012, FIFA.”。この規則自体は今回読んでいない。
- NR：“Not regulated.”。
- (*)：“Coefficient of Restitution is regulated by the rules of the sport.”。他競技の印で、Football 行には付かない。規則値は Basketball 0.816–0.882、Futsal 0.5–0.57、Squash 0.346、Tennis 0.729–0.76。
- ± は表記された幅を転記したもの。† の規則データなので、実験標本の標準偏差だとは解釈しない。Handball の括弧内圧力の意味はキャプションに明示されていない。

### §2.1.1 の実験条件（p.3）

- 実験速度：0–10 m/s。実際のスポーツ条件は 0–50 m/s と併記。
- 衝突面：rigid marble（硬い大理石）。
- 撮影：4000 frames per second、高出力 LED による照明。
- 圧力に関する原文：“Those balls were inflated at pressures prescribed by the game.”。**Football を実際に何 bar に設定したかという単一値は、この節には書かれていない**。Table 2 の規則範囲を実験設定値と同一視できない。
- 小さい押込みでは接触時間・反発係数は衝突速度に有意には依存しないとの観察。半径増大は観察されず、大きな押込み x > 2R0/3 では球冠形状からの逸脱が観察された。

### 接触面積・力・接触時間

p.4、式 (2.1) の接触面積：

\[
A(x)=2\pi R_0x\left(1-\frac{x}{2R_0}\right)=\pi(2R_0x-x^2).
\]

ここで x は押込み長さ、R0 は初期半径。原文の力の説明（p.5、§2.2.1）：

> The force exerted by the ball onto the ground is the pressure inside the ball, P times the surface of contact, A.

\[
F_{\rm ext}=P(x,t)A(x),\qquad m\ddot x_g=P(x,t)A(x).\tag{2.5}
\]

p.6、式 (2.12)：

\[
t_{\rm contact}=\sqrt{\frac{\pi m}{2R_0P_0}}.
\]

非散逸・小押込み近似で、最初に再び x(t)=0 になる t>0 として定義され、初速に依存しない。

p.7、§2.3 の原文：

> In this limit one finds that the force is 2πP0R0x similarly to Eq. (2.9).

これは**力** F ≈ 2πP0R0x の記述であり、線形ばね定数として読むなら k = 2πP0R0（独自整理）。

### P0 の定義：原文と解釈の区別

Table 1（p.2）の P, P0 欄：

> Inner pressure of the ball, resp. initial inner pressure

同表の Football 典型値は約 1.8 bar。さらに p.7、§2.3、バレーボール例では P0 = 1.32 × 10⁵ Pa に続いて、明確に

> (absolute pressure inside the ball)

と書かれている。よって「原文では P0 はゲージ圧」とは報告できない。Table 2 の圧力列は P0 でなく **ΔP**。これを内外圧差と読むことは記号および絶対圧の例との整合からの解釈であり、§2.1.1 が実験の絶対圧を直接報告したものではない。p.5 の理想気体式 PV = Nk_B T および断熱関係 PV^γ = P0 V0^γ で使う圧力も絶対圧でなければならない。

### Table 3：football の storage number（p.8）

**Football の行も固有の数値もない。** 表の行は Basketball、Tennis、Squash、Table-tennis の4つ。Basketball の値 1.0 × 10⁻² を football の読取値として転用しない。

キャプションは次の定性的記述：

> For large inflated balls similar to basket ball (football, volleyball and handball), Storage number is always much smaller than 1.

p.7 の本文も football を含む大きな inflated balls で St ≪ 1 と述べる。

## 3. 独自計算と物理解釈

### 式 (2.12) の再計算

入力は依頼値 m = 0.43 kg、R0 = 0.10975 m。1 bar = 100000 Pa として、原式の P0 に指定値をそのまま代入した。Python 標準ライブラリ math の平方根を用いた。

| P0 (bar) | P0 (Pa) | t_contact (ms) |
|---:|---:|---:|
| 0.6 | 60000 | 10.127827 |
| 0.8 | 80000 | 8.770956 |
| 1.1 | 110000 | 7.479896 |
| 1.8 | 180000 | 5.847304 |

**どれも Table 2 の 8 ms に厳密一致しない。最も近いのは 1.1 bar（約 7.48 ms）**。8 ms を正確に与える原式の圧力は約 0.961621 bar で、Table 2 の ΔP 範囲内にある。0.8 bar でも約 8.77 ms で同程度のオーダーだが、1.8 bar の約 5.85 ms はより短い。実験の圧力設定・分散が不明なので、この近さから実験圧力や圧力定義を逆認定しない。

### 外気中で力に使うのは圧力差（独自考察）

ボール＋内部気体を一つの系にすると、内部の絶対圧は内力である。接触部分を除いた外表面に一様な外気圧 P_atm が作用するため、鉛直方向の合力を取れば、接触反力の圧力由来成分は概ね **[P_abs(x) − P_atm] A(x)** となる（重力・殻の弾性寄与等を別扱いにした球冠膜モデル）。内外圧が等しいときに有限の「空気圧ばね」が残る PA という解釈は妥当でない。

同じことはエネルギーからも分かる。圧縮時に内部気体が蓄える仕事から外気がする仕事を差し引くと、正味の蓄積仕事は ∫(P_abs − P_atm)(−dV)。球冠では −dV/dx = A(x) なので、上記の力になる。

したがって小押込みの線形係数は **k ≈ 2πR0 ΔP0**。一方、断熱圧縮は絶対圧で計算し、P_abs(x)=P_abs,0[V0/V(x)]^γ としてから P_atm を差し引く。非線形圧縮式の P0 まで一律にゲージ圧へ置き換えるのは誤り。今回の数値比較は原式への代入であり、この修正版モデルの実験検証ではない。

## 4. 不一致・誤植候補と残る不確かさ

1. de Leva キャプションの女性身長 **173.5 m** は誤植候補。今回、別文献の値で修正していない。
2. Tadrist は P0 を絶対圧と明記する一方、接触力 PA に外気圧の差引きがない。原文の主張と、上の独自の力学的評価を分離した。Table 2 の 8 ms との一致も原式の正しさを保証しない。
3. Table 1（p.2）の Football の散逸エネルギーは **146 J**、Table 2 は **210 J** で一致しない。Table 2 の m=0.43、U_max=51、e=0.79 をキャプション式に入れる独自計算は約 210.21 J となり、Table 2 側と整合する。
4. p.6 の非散逸解直後に e = ẋ(t_contact)/ẋ(0) = 1 と印字されているが、式 (2.11) の正弦解ではこの符号付き比は −1。反発係数の正値には負号または速度の大きさを取る操作が必要（独自照合）。
5. p.5、式 (2.6) の温度式は T/T0 = (V0/V)^γ と印字され、本文の温度例もそれに沿う。一方、PV^γ=const と PV=Nk_B T の両方から導く指数は γ−1 であるため、温度式の指数に誤植・導出ミスの疑いがある（独自照合）。
6. football の実験圧力の単一値、接触時間のばらつき、football 固有の Table 3 数値は得られない。読めない数字を推定して補完していない。

本作業は文献読取の Markdown 1ファイルのみを変更した。リポジトリの検証スクリプトは入力範囲制限を優先して実行せず、物理実装・モデルの検証完了を意味しない。
