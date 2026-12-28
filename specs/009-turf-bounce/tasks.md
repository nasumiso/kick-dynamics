# 009 芝でのバウンドの減速 タスク（案）

> 状態：TB-S00 完了（2026-12-28）。TB-A0 の承認待ち。受入条件は [spec.md](spec.md) §8。
> 使い方は [001 の tasks.md](../001-kick-prototype/tasks.md) の「使い方」と同じ。

## TB-A 着手前の決定と仕様

### [x] TB-S00 先行調査と仕様案の作成
- 担当：Claude Code
- 結果（2026-12-28）：原因と実測を調べ、減速の式の 4 つの形を比べた（[調査メモ](../../docs/research/ground-bounce-and-roll.md)）。独立検証は行っていない。

### [ ] TB-A0 式の形・値・既定の承認
- 担当：人間
- 内容：spec §2・§3 と §6 の 1〜3 を決める。

### [ ] TB-A1 文献の値を原典と照合し、式・VER・値を正本に書く
- 担当：Claude Code
- 依存：TB-A0

## TB-B 実装と確認

### [ ] TB-B1 独立導出
- 担当：Codex
- 依存：TB-A1

### [ ] TB-B2 Core の実装と VER
- 担当：Claude Code
- 依存：TB-B1

### [ ] TB-B3 照合
- 担当：Codex
- 依存：TB-B2

### [ ] TB-B4 Lab への反映と、人間の確認
- 担当：Claude Code、人間
- 依存：TB-B3
