# KickDynamics ステータス

> 自動生成（2026-12-12）。更新は `npm run status:write`（`node scripts/kickoff-status.mjs --write`）。
> 手書きの時期の約束・進行中メモは [docs/reminders.md](docs/reminders.md) に書き、このファイルは直接編集しないでください。

## 現在地

**いま：Phase 2（点接触のばね・脚のモデル）の仕様の作成**（[spec 005](specs/005-finite-contact/spec.md)、[tasks](specs/005-finite-contact/tasks.md)。2a の仕様を確定（P2-A2）、次は IV-08 の独立導出と実装）。A1 の結果は [A1 検証レポート](docs/reports/a1-validation-report.md)

| 段階 | 状態 | 完了日 | タスク進捗 |
|---|---|---|---|
| [Phase 1　点接触・瞬間衝突のブラウザ MVP](specs/001-kick-prototype/tasks.md) | 完了 | 2026-11-15 | 75/76（残 0・対象外 1） |
| [V1　文献による妥当性確認](specs/002-literature-validation/tasks.md) | 完了 | 2026-11-15 | 12/12（残 0） |
| [U1　キック入力 UI の改善](specs/003-input-ui/tasks.md) | 完了 | 2026-11-22 | 5/5（残 0） |
| [A1　空力の更新](specs/004-aero-update/tasks.md) | 完了 | 2026-11-25 | 9/9（残 0） |
| [Phase 2　点接触のばね・脚のモデル](specs/005-finite-contact/tasks.md) | 作業中（2a の仕様を確定、P2-A2） | — | 13/16（残 3） |
| Phase 3　面接触・足形状 | 未着手 | — | — |
| Phase 4　高精度化と実測検証 | 未着手 | — | — |
| Phase 5　ゲーム化 | 未着手 | — | — |

## 残タスク（進行中）

| ID | 概要 | 経過 | 担当 | 依存 | 残り・申し送り |
|---|---|---|---|---|---|
| P2-D1 | Lab：接触モデルの切り替え、時間グラフ、スロー再生 | 未着手 | — | B2。照合の後に既定を決める | — |
| P2-D2 | 既定の接触モデルの判断と `MODEL_VERSION` | 未着手 | — | — | — |
| P2-D3 | 文書の更新と完了の確認（AC-P2-08） | 未着手 | — | — | — |

## 判断待ち

- **P2-D2 既定の接触モデルの判断と `MODEL_VERSION`**：タイトルに判断・承認を含む

## 時期の約束・進行中のメモ

- 該当なし（追加するときは [docs/reminders.md](docs/reminders.md) へ）。

## 棚卸し候補

- **Phase 2 が期限に含まれる OQ**（[一覧](docs/research/references-and-open-questions.md#7-%E6%8A%80%E8%A1%93%E7%9A%84%E6%9C%AA%E6%B1%BA%E4%BA%8B%E9%A0%85oq)）：OQ-02（足の質量・寸法の初期値（仮置き）とそ…）、OQ-04（反発係数の定義（Newton／Poi…）、OQ-10（キックの瞬間の、足・ボール・地面の同…）、OQ-12（数値積分法・時間刻み・軌道のサンプリ…）、OQ-13（テストの許容誤差の数値）、OQ-23（ボールの初期状態（地面上で静止以外：…）
