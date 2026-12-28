# KickDynamics ステータス

> 自動生成（2026-12-28）。更新は `npm run status:write`（`node scripts/kickoff-status.mjs --write`）。
> 手書きの時期の約束・進行中メモは [docs/reminders.md](docs/reminders.md) に書き、このファイルは直接編集しないでください。

## 現在地

**いま：Phase 3（面接触・足形状）が完了（2026-12-28）。次に着手する作業は未決定**（[spec 007](specs/007-area-contact/spec.md)、[tasks](specs/007-area-contact/tasks.md)、[Phase 3 検証レポート](docs/reports/p3-validation-report.md)）。平らな面・丸い面の面接触の実装、独立検証の照合、文献との比較、Lab での選択と表示まで終わった。Lab の既定は面接触・平らな面 ＋ 脚にした（[ADR-0015](docs/decisions/0015-lab-default-after-area-contact.md)）。足の部位の選択（3c）は、形と当て方のデータが見つからないため保留のまま。Phase 2 は完了（2026-12-12、[spec 005](specs/005-finite-contact/spec.md)、[tasks](specs/005-finite-contact/tasks.md)、[Phase 2a](docs/reports/p2a-validation-report.md)・[Phase 2b 検証レポート](docs/reports/p2b-validation-report.md)）

| 段階 | 状態 | 完了日 | タスク進捗 |
|---|---|---|---|
| [Phase 1　点接触・瞬間衝突のブラウザ MVP](specs/001-kick-prototype/tasks.md) | 完了 | 2026-11-15 | 75/76（残 0・対象外 1） |
| [V1　文献による妥当性確認](specs/002-literature-validation/tasks.md) | 完了 | 2026-11-15 | 12/12（残 0） |
| [U1　キック入力 UI の改善](specs/003-input-ui/tasks.md) | 完了 | 2026-11-22 | 7/7（残 0） |
| [U2　操作モードの切り替え（W 打点・E 向き・Q 表示のみ）](specs/006-tool-modes/tasks.md) | 完了 | 2026-12-12 | 4/4（残 0） |
| [A1　空力の更新](specs/004-aero-update/tasks.md) | 完了 | 2026-11-25 | 9/9（残 0） |
| [Phase 2　点接触のばね・脚のモデル](specs/005-finite-contact/tasks.md) | 完了 | 2026-12-12 | 16/16（残 0） |
| [Phase 3　面接触・足形状](specs/007-area-contact/tasks.md) | 完了 | 2026-12-28 | 14/14（残 0） |
| [足の形とボールの硬さ（Phase 3 の 3c と、Phase 4 のボール構造の一部）](specs/008-foot-shape-ball-stiffness/tasks.md) | 仕様を承認済み、独立検証の前 | — | 4/11（残 7） |
| Phase 4　高精度化と実測検証 | 未着手 | — | — |
| Phase 5　ゲーム化 | 未着手 | — | — |

## 残タスク（進行中）

| ID | 概要 | 経過 | 担当 | 依存 | 残り・申し送り |
|---|---|---|---|---|---|
| FB-B1 | 独立導出（IV-12-D。IV-13-D もまとめて依頼する） | 未着手 | Codex（依頼文は人間が Codex のクラウドタスクに貼り付ける） | — | — |
| FB-B2 | 実装と VER-Q（8a） | 未着手 | Claude Code | FB-B1 | — |
| FB-B3 | 照合（IV-12-C）と差異の解決 | 未着手 | Codex、Claude Code | FB-B2 | — |
| FB-C1 | 空気の圧縮：実装、照合（IV-13。導出は FB-B1） | 未着手 | — | FB-B3 | — |
| FB-C2 | 皮の硬さ：データを探し、行うかを決める | 未着手 | — | — | — |
| FB-D1 | Lab の部位の選択と表示 | 未着手 | — | — | — |
| FB-D2 | VAL の記録と、既定の判断 | 未着手 | — | — | — |
| AS-03 | 独立導出（IV-14-D） | 未着手 | Codex（人間が依頼文を渡す） | AS-02 が main に入っていること。 | — |
| AS-04 | Core の実装と VER-R | 未着手 | Claude Code | AS-02。照合が終わるまで `verification/independent/` を読まない。 | — |
| AS-05 | 照合（IV-14-C）と差異の解決 | 未着手 | Codex、Claude Code | AS-03、AS-04 | — |
| AS-06 | Lab の入力と表示、感度の記録 | 未着手 | Claude Code | AS-04 | — |
| AS-07 | 画面の確認 | 未着手 | 人間 | AS-05、AS-06 | — |

## 判断待ち

- **FB-B1 独立導出（IV-12-D。IV-13-D もまとめて依頼する）**：担当: Codex（依頼文は人間が Codex のクラウドタスクに貼り付ける）
- **FB-D2 VAL の記録と、既定の判断**：タイトルに判断・承認を含む
- **AS-03 独立導出（IV-14-D）**：担当: Codex（人間が依頼文を渡す）
- **AS-07 画面の確認**：担当: 人間

## 時期の約束・進行中のメモ

- 該当なし（追加するときは [docs/reminders.md](docs/reminders.md) へ）。

## 棚卸し候補

- 該当なし。
