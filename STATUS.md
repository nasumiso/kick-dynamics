# KickDynamics ステータス

> 自動生成（2026-12-28）。更新は `npm run status:write`（`node scripts/kickoff-status.mjs --write`）。
> 手書きの時期の約束・進行中メモは [docs/reminders.md](docs/reminders.md) に書き、このファイルは直接編集しないでください。

## 現在地

**いま：Phase 3（面接触・足形状）の締め**（[spec 007](specs/007-area-contact/spec.md)、[tasks](specs/007-area-contact/tasks.md)、[Phase 3 検証レポート](docs/reports/p3-validation-report.md)）。平らな面・丸い面の面接触の実装、独立検証の照合、文献との比較、Lab での選択と表示まで終わった。残りは、既定の接触モデルの判断（P3-D2、[ADR-0015](docs/decisions/0015-lab-default-after-area-contact.md) の案）と完了の確認（P3-D3）。足の部位の選択（3c）は保留。Phase 2 は完了（2026-12-12、[spec 005](specs/005-finite-contact/spec.md)、[tasks](specs/005-finite-contact/tasks.md)、[Phase 2a](docs/reports/p2a-validation-report.md)・[Phase 2b 検証レポート](docs/reports/p2b-validation-report.md)）。Lab の既定は有限時間の点接触 ＋ 脚（ADR-0013）のまま

| 段階 | 状態 | 完了日 | タスク進捗 |
|---|---|---|---|
| [Phase 1　点接触・瞬間衝突のブラウザ MVP](specs/001-kick-prototype/tasks.md) | 完了 | 2026-11-15 | 75/76（残 0・対象外 1） |
| [V1　文献による妥当性確認](specs/002-literature-validation/tasks.md) | 完了 | 2026-11-15 | 12/12（残 0） |
| [U1　キック入力 UI の改善](specs/003-input-ui/tasks.md) | 完了 | 2026-11-22 | 6/6（残 0） |
| [U2　操作モードの切り替え（W 打点・E 向き・Q 表示のみ）](specs/006-tool-modes/tasks.md) | 完了 | 2026-12-12 | 4/4（残 0） |
| [A1　空力の更新](specs/004-aero-update/tasks.md) | 完了 | 2026-11-25 | 9/9（残 0） |
| [Phase 2　点接触のばね・脚のモデル](specs/005-finite-contact/tasks.md) | 完了 | 2026-12-12 | 16/16（残 0） |
| [Phase 3　面接触・足形状](specs/007-area-contact/tasks.md) | 進行中（P3-D2 の判断待ち） | — | 11/14（残 3） |
| Phase 4　高精度化と実測検証 | 未着手 | — | — |
| Phase 5　ゲーム化 | 未着手 | — | — |

## 残タスク（進行中）

| ID | 概要 | 経過 | 担当 | 依存 | 残り・申し送り |
|---|---|---|---|---|---|
| P3-D1 | Lab：面接触・足の形の選択、接触域の表示 | 進行中（2026-12-28） | Claude Code（AC-P3-06 の目視は人間） | — | 残り: 人間の目視（AC-P3-06） |
| P3-D2 | 既定の接触モデルの判断と `MODEL_VERSION` | 進行中（2026-12-28） | 人間（判断）、Claude Code（材料と実装） | P3-D1 | 残り: 人間の判断（ADR-0015 の案） |
| P3-D3 | 文書の更新と完了の確認 | 進行中（2026-12-28） | Claude Code（Phase 3 の完了の確認は人間） | P3-D2 | 残り: P3-D2 の決定の反映と、人間による完了・成熟度（PM-3 とするか）の確認 |

## 判断待ち

- **P3-D1 Lab：面接触・足の形の選択、接触域の表示**：担当: Claude Code（AC-P3-06 の目視は人間） / 残り: 人間の目視（AC-P3-06）
- **P3-D2 既定の接触モデルの判断と `MODEL_VERSION`**：担当: 人間（判断）、Claude Code（材料と実装） / 残り: 人間の判断（ADR-0015 の案）
- **P3-D3 文書の更新と完了の確認**：担当: Claude Code（Phase 3 の完了の確認は人間） / 残り: P3-D2 の決定の反映と、人間による完了・成熟度（PM-3 とするか）の確認

## 時期の約束・進行中のメモ

- 該当なし（追加するときは [docs/reminders.md](docs/reminders.md) へ）。

## 棚卸し候補

- 該当なし。
