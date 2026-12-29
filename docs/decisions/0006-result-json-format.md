# ADR-0006: 結果の出力形式（JSON 1 ファイル）

- Status: Accepted
- Date: 2026-10-20
- 関連：[04-architecture.md](../04-architecture.md) §6、[spec 005](../../specs/005-finite-contact/spec.md)（版 2）、[02-requirements.md](../02-requirements.md) FR-20・NFR-05・NFR-06、spec AC-14、[OQ-19](../research/references-and-open-questions.md)、tasks T1.5-06

## Context

- FR-20 は、入力・パラメータ・結果をファイルとして出力することを求める。形式は OQ-19 で未決定だった。
- AC-14 は、出力した入力・パラメータ・設定で Core を再実行すると同じ結果が得られることを求める（NFR-05 の決定性、NFR-06 の再現性）。
- パラメータは値だけでなく、単位・確からしさ・出典を持つ（05 §10）。多くが「仮置き」で、結果の解釈にはこの情報が欠かせない。
- 軌道は全ステップのサンプル（初期の入力で数千サンプル）を持つ。

## Decision

- **JSON 1 ファイル**で出力する（2026-10-20、人間が決定）。CSV は出力しない。
- 中身は、入力（`KickInput`）・パラメータ（`ParameterSet` をメタデータごと）・設定（`SimulationSettings`）・モデルの版・結果（衝突・測定値・警告・軌道の全サンプル）。単位は Core の内部単位（SI）のままで、`units: "SI"` を明記する。
- 最上位にスキーマ名 `kickdynamics-result` と版 `schemaVersion`（初版 1）を置く。形式を変えたら版を上げる（**暫定**：互換性の扱いと、古い版の読み込みは、読み込み機能を作るときに決める）。
- 軌道は `Trajectory` の各 `Float64Array` を数値の配列にし、`sampleCount` を加える。
- JSON は −0 を 0 として書くため、Lab は Core に渡す入力から −0 を除く（+0 にする）。出力した入力で再実行したときに、元と同じ計算になる。
- 実装は Lab（`apps/web/src/export/result-json.ts`）に置く。Core は出力形式に依存しない。

## 改定：版 2（2026-12-06、Phase 2 の P2-D1）

- 有限時間の接触（05 §6.14）と脚のモデル（05 §6.15）の結果を出力するため、`schemaVersion` を 2 に上げた。方針は P2-A2（2026-11-26、人間が承認）で 04 §6 に決めたもの。形の詳細は 04 §6 の「結果の JSON」。
- `result` に `contactModel` と `contact`（`ContactResult`、時間履歴 `history` は各列を同じ名前の数値の配列にして `sampleCount` を加えたもの。脚の列は `history.leg`）を加えた。`impact` は瞬間衝突のときだけ値を持ち、有限時間の接触では null。版 1 では `impact` は常に値で、有限時間の接触の結果は出力しなかった（同じ版で `impact` が null になると利用側が見分けられないため、2026-12-05、PR #34 のレビュー）。
- 接触の履歴は間引かない（Δt_c ごとの全サンプル）。再実行には入力・パラメータ・設定だけで足り、履歴は結果の確認用。
- 往復テスト（AC-14）は、有限時間の接触（脚なし・脚あり、膝は自由・膝を動かす、無限質量の足）にも広げた。履歴には −0 が出うる（接線力の成分など）。JSON は −0 を 0 として書くため、その要素は +0 として読み戻る（同じ物理量。それ以外はビット単位で一致）。
- **大きさ**：Lab の既定の入力で、瞬間衝突 約 0.5 MB、有限時間の接触 約 8.2 MB、脚あり 約 14.3 MB（整形あり）。履歴の列が全サンプルで、整形の改行・字下げも大きい。小さくする方法（整形をやめる、履歴を間引く、別ファイルにする）は**未決定**で、読み込み機能を作るとき、または大きさが問題になったときに決める。

## 改定：版 3（2026-12-28、Phase 3 の P3-D1）

- 面接触（05 §6.16）の結果を出力するため、`schemaVersion` を 3 に上げた。`contactModel` に `'area'`、`contact` に `area`（`AreaContactResult`）、`contact.history` に `area`（`AreaHistory` の各列）を加えた。面接触でなければ `area` はどちらも null。他の項目は版 2 と同じ。
- 列と `contactModel` の値が増えたので、「形式を変えたら版を上げる」に従った。P3-B2（2026-12-19）から P3-D1 までの開発中の出力には、版 2 のまま `area` の項目を持つものがある。
- 大きさ：Lab の既定の入力（脚あり）で、点接触 約 14.3 MB、面接触の平らな面 約 16.6 MB、丸い面 約 18.6 MB。小さくする方法は未決定のまま。

## 改訂 版 4（2026-12-28、spec 008 の FB-B2）

- 実測にもとづく足の形（05 §6.17）の結果を出力するため、`schemaVersion` を 4 に上げた。`contact.area` に `maxProjectedArea`・`maxProjectedAreaTime`・`volumeDrift`、`contact.history.area` に `projectedArea`・`overlapVolume` を加えた。足の形では接触域が円にならないので、`contactRadius`・`maxContactRadius`・`maxContactRadiusTime`・`maxFaceOverhang` は null になる。他の項目は版 3 と同じ。

## Consequences

- 1 ファイルで再実行に必要なものがすべてそろい、AC-14 を往復テストで確かめられる。
- パラメータの確からしさ・出典が結果と一緒に残る。
- 数値は JavaScript の `JSON.stringify` の最短表現で書くため、倍精度の値は読み戻すと同じ値になる（−0 を除く。上記のとおり入力から除いている）。
- ファイルは大きめになる（初期の入力で約 1 MB、整形あり）。表計算ソフトでそのまま開けない。

## Alternatives

| 案 | 評価 |
|---|---|
| JSON ＋ 軌道の CSV | 表計算ソフトで軌道を見やすいが、ファイルが 2 つになり、整合の管理が増える。必要になってから追加する |
| CSV だけ | パラメータのメタデータや衝突の結果のような入れ子の構造を表しにくい。再実行に必要な情報を 1 つにまとめにくい |
| バイナリ形式 | 小さく速いが、人が読めず、依存の追加が必要になりうる（ADR-0004） |
