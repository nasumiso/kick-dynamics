// 作業開始時の状態集計と STATUS.md の生成（Node 22/24 標準モジュールのみ・依存ゼロ）。
//
// 使い方：
//   node scripts/kickoff-status.mjs          # 読むだけ（標準出力へ出力。ファイルは変更しない）
//   node scripts/kickoff-status.mjs --write  # リポジトリ直下の STATUS.md を生成・上書きする
//
// 注意：独立検証のルール（AGENTS.md / docs/ai-workflow.md §1）に従い、
// verification/independent/ は一切読まない・走査しない。
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== '--write')) {
  console.error('使い方: node scripts/kickoff-status.mjs [--write]');
  process.exit(1);
}
const writeMode = args[0] === '--write';

function localTodayYmd() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffDays(targetYmd, baseYmd) {
  const toUtc = (ymd) => {
    const [y, m, d] = ymd.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(targetYmd) - toUtc(baseYmd)) / 86_400_000);
}

function readText(relPath) {
  const full = path.join(rootDir, relPath);
  return existsSync(full) ? readFileSync(full, 'utf8') : null;
}

function extractSection(md, headingPrefix) {
  const lines = md.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith(headingPrefix));
  if (start === -1) return '';
  const level = headingPrefix.match(/^#+/)?.[0].length ?? 2;
  const endRe = new RegExp(`^#{1,${level}}\\s`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (endRe.test(lines[i])) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join('\n');
}

function parseMarkdownTableRows(sectionText) {
  const rows = [];
  let inTable = false;
  let skippedSeparator = false;
  for (const raw of sectionText.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith('|')) {
      if (inTable && rows.length > 0) break;
      continue;
    }
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (!inTable) {
      inTable = true;
      skippedSeparator = false;
      continue;
    }
    if (!skippedSeparator && cells.every((c) => /^:?-{3,}:?$/.test(c))) {
      skippedSeparator = true;
      continue;
    }
    rows.push(cells);
  }
  return rows;
}

function stripBold(text) {
  return text.replace(/\*\*/g, '').trim();
}

/** docs/ 直下の文書（docs/03-roadmap.md 等）内の相対リンクをリポジトリルート基準へ直す。 */
function rewriteLinksFromDocs(mdText) {
  return mdText.replace(/\]\(([^)]+)\)/g, (full, href) => {
    if (/^(https?:|mailto:|#)/.test(href)) return full;
    const normalized = path.posix.normalize(path.posix.join('docs', href));
    return `](${normalized})`;
  });
}

function escapeCell(text) {
  return String(text).replace(/\|/g, '\\|');
}

function parseRoadmap() {
  const md = readText('docs/03-roadmap.md');
  if (!md) return { date: null, nowLine: '', stages: [], activeStageKey: null };
  const sec = extractSection(md, '## 0. 現在地');
  const date = sec.match(/>\s*(\d{4}-\d{2}-\d{2})\s*時点/)?.[1] ?? null;
  const rawNowLine = sec.match(/^\*\*いま：(.+)$/m)?.[0] ?? '';
  const nowLine = rewriteLinksFromDocs(rawNowLine);
  const rows = parseMarkdownTableRows(sec);
  const stages = rows.map((cells) => {
    const stage = stripBold(cells[0] ?? '');
    const status = stripBold(cells[1] ?? '');
    const completedAt = stripBold(cells[2] ?? '');
    const linkCell = cells[3] ?? '';
    const tasksRel = linkCell.match(/\(\.\.\/(specs\/[^)]+tasks\.md)\)/)?.[1] ?? null;
    return { stage, status, completedAt, tasksRel };
  });
  const active = stages.find((s) => s.status.includes('作業中'));
  const activeStageKey = active?.stage.match(/^((?:Phase\s+\d+)|(?:[A-Z]\d+))/)?.[1] ?? null;
  return { date, nowLine, stages, activeStageKey };
}

function parseTasksFile(relPath) {
  const md = readText(relPath);
  if (!md) return null;
  const lines = md.split(/\r?\n/);
  const title = lines.find((l) => l.startsWith('# '))?.slice(2).trim() ?? relPath;
  const statusLine = lines.find((l) => l.startsWith('> 状態：'))?.replace(/^>\s*状態：/, '').trim() ?? '';

  let group = '';
  let current = null;
  const tasks = [];

  const flush = () => {
    if (current) tasks.push(current);
    current = null;
  };

  for (const line of lines) {
    const h2 = line.match(/^##\s+(.+)$/);
    if (h2) {
      flush();
      group = h2[1].trim();
      continue;
    }
    const h3 = line.match(/^###\s+\[([ x-])\]\s+(\S+)\s+(.+)$/);
    if (h3) {
      flush();
      const [, mark, id, rawTitle] = h3;
      const inlineDeps = rawTitle.match(/（依存：([^）]+)）/)?.[1] ?? '';
      const cleanTitle = rawTitle.replace(/（依存：[^）]+）/, '').trim();
      current = {
        mark,
        id,
        title: cleanTitle,
        group,
        owner: '',
        deps: inlineDeps,
        lastProgressDate: null,
        remaining: [],
        handoffs: [],
      };
      continue;
    }
    if (!current) continue;

    const owner = line.match(/^\s*-\s*担当：(.+)$/);
    if (owner) current.owner = owner[1].trim();

    const deps = line.match(/^\s*-\s*依存：(.+)$/);
    if (deps) current.deps = deps[1].trim();

    const progress = line.match(/^\s*-\s*経過（(\d{4}-\d{2}-\d{2})[^）]*）：/);
    if (progress) {
      if (!current.lastProgressDate || progress[1] > current.lastProgressDate) {
        current.lastProgressDate = progress[1];
      }
    }

    const remaining = line.match(/^\s*-\s*残り：(.+)$/);
    if (remaining) current.remaining.push(remaining[1].trim());

    const handoff = line.match(/^\s*-\s*([^：]*申し送り)：(.+)$/);
    if (handoff) current.handoffs.push(`${handoff[1].trim()}：${handoff[2].trim()}`);
  }
  flush();

  const counts = {
    done: tasks.filter((t) => t.mark === 'x').length,
    open: tasks.filter((t) => t.mark === ' ').length,
    skipped: tasks.filter((t) => t.mark === '-').length,
    total: tasks.length,
  };
  return { relPath, title, statusLine, tasks, counts };
}

function loadAllSpecs() {
  const specsDir = path.join(rootDir, 'specs');
  if (!existsSync(specsDir)) return [];
  const entries = readdirSync(specsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  const specs = [];
  for (const dir of entries) {
    const rel = `specs/${dir}/tasks.md`;
    const parsed = parseTasksFile(rel);
    if (parsed) specs.push(parsed);
  }
  return specs;
}

function detectWaitingOnHuman(openTasks) {
  const waiting = [];
  for (const t of openTasks) {
    const reasons = [];
    if (t.owner.includes('人間')) reasons.push(`担当: ${t.owner}`);
    for (const r of t.remaining) {
      if (/人間|目視|判断|承認|決定/.test(r)) reasons.push(`残り: ${r}`);
    }
    if (reasons.length === 0 && /判断|承認|決定/.test(t.title)) {
      reasons.push('タイトルに判断・承認を含む');
    }
    if (reasons.length > 0) waiting.push({ task: t, reasons });
  }
  return waiting;
}

function parseReminders(today) {
  const md = readText('docs/reminders.md');
  if (!md) return { items: [], notes: [] };

  const scheduleSec = extractSection(md, '## 時期の約束');
  const rows = parseMarkdownTableRows(scheduleSec);
  const items = [];
  for (const cells of rows) {
    const [date = '', content = '', source = '', state = 'open'] = cells;
    if (!date && !content) continue;
    if (state.toLowerCase() === 'done') continue;
    const isYmd = /^\d{4}-\d{2}-\d{2}$/.test(date);
    const diff = isYmd ? diffDays(date, today) : null;
    let urgency = '予定';
    if (diff !== null) {
      if (diff < 0) urgency = `期限切れ（${-diff}日超過）`;
      else if (diff === 0) urgency = '今日';
      else if (diff <= 7) urgency = `あと${diff}日`;
      else urgency = `${diff}日後`;
    }
    items.push({ date, content, source, state, diff, urgency });
  }
  items.sort((a, b) => (a.date || '9999-99-99').localeCompare(b.date || '9999-99-99'));

  const memoSec = extractSection(md, '## 進行中のメモ').replace(/<!--[\s\S]*?-->/g, '');
  const notes = memoSec
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith('- '))
    .map((l) => l.slice(2).trim())
    .filter(Boolean);

  return { items, notes };
}

function parseRelevantOqs(activeStageKey) {
  if (!activeStageKey) return [];
  const md = readText('docs/research/references-and-open-questions.md');
  if (!md) return [];
  const sec = extractSection(md, '## 7. 技術的未決事項');
  const rows = parseMarkdownTableRows(sec);
  const matched = [];
  for (const cells of rows) {
    const [id = '', summary = '', status = '', deadline = ''] = cells;
    if (!/^OQ-\d+$/.test(id)) continue;
    if (!deadline || deadline === '—') continue;
    if (deadline.includes(activeStageKey)) {
      matched.push({ id, summary, deadline, statusSnippet: status.slice(0, 60) });
    }
  }
  return matched;
}

function maxDateIn(text) {
  const dates = text.match(/\d{4}-\d{2}-\d{2}/g) ?? [];
  return dates.length > 0 ? dates.sort().at(-1) : null;
}

function detectDocSyncDrifts(roadmapDate) {
  if (!roadmapDate) return [];
  const drifts = [];
  const agents = readText('AGENTS.md');
  if (agents) {
    const sec = extractSection(agents, '## 現在の段階');
    const latest = maxDateIn(sec);
    if (latest && latest < roadmapDate) {
      drifts.push({ file: 'AGENTS.md', section: '現在の段階', date: latest, roadmapDate });
    }
  }
  const readme = readText('README.md');
  if (readme) {
    const sec = extractSection(readme, '## 現在の状態');
    const latest = maxDateIn(sec);
    if (latest && latest < roadmapDate) {
      drifts.push({ file: 'README.md', section: '現在の状態', date: latest, roadmapDate });
    }
  }
  return drifts;
}

function runCmd(bin, cmdArgs, timeout = 3000) {
  try {
    return {
      ok: true,
      out: execFileSync(bin, cmdArgs, {
        cwd: rootDir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout,
      }).trimEnd(),
    };
  } catch (err) {
    return { ok: false, out: '', error: err?.message ?? String(err) };
  }
}

function collectLocalGitAndPr() {
  const branch = runCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD']).out || '(不明)';
  const head = runCmd('git', ['log', '-1', '--format=%h %s']).out || '';

  const wtRaw = runCmd('git', ['worktree', 'list', '--porcelain']).out;
  const extraWorktrees = [];
  if (wtRaw) {
    const blocks = wtRaw.split(/\n\n+/);
    for (const block of blocks.slice(1)) {
      const wtPath = block.match(/^worktree (.+)$/m)?.[1] ?? '';
      const wtBranch = block.match(/^branch refs\/heads\/(.+)$/m)?.[1] ?? '(detached)';
      if (wtPath) extraWorktrees.push({ path: path.relative(rootDir, wtPath) || wtPath, branch: wtBranch });
    }
  }

  const statusRaw = runCmd('git', ['status', '--porcelain']).out;
  const dirtyFiles = statusRaw ? statusRaw.split(/\r?\n/).filter(Boolean) : [];

  const hasOriginMain = runCmd('git', ['rev-parse', '--verify', 'origin/main']).ok;
  const unmergedOnHead = hasOriginMain
    ? runCmd('git', ['log', 'origin/main..HEAD', '--oneline']).out.split(/\r?\n/).filter(Boolean)
    : [];

  const unpushed = runCmd('git', ['log', '--branches', '--not', '--remotes', '--oneline', '--decorate'])
    .out.split(/\r?\n/)
    .filter(Boolean);

  const aheadBranches = [];
  if (hasOriginMain) {
    const localBranches = runCmd('git', ['for-each-ref', '--format=%(refname:short)', 'refs/heads'])
      .out.split(/\r?\n/)
      .filter(Boolean);
    for (const b of localBranches) {
      if (b === 'main') continue;
      const ahead = Number(runCmd('git', ['rev-list', '--count', `origin/main..${b}`]).out || '0');
      if (ahead > 0) aheadBranches.push({ branch: b, ahead });
    }
  }

  const ghRes = runCmd(
    'gh',
    ['pr', 'list', '--state', 'open', '--json', 'number,title,headRefName,baseRefName,isDraft,reviewDecision'],
    3000,
  );
  let openPrs = null;
  if (ghRes.ok) {
    try {
      openPrs = JSON.parse(ghRes.out || '[]');
    } catch {
      openPrs = null;
    }
  }

  return { branch, head, extraWorktrees, dirtyFiles, hasOriginMain, unmergedOnHead, unpushed, aheadBranches, openPrs };
}

function formatStatusMd(data) {
  const { today, roadmap, specs, activeSpecs, waiting, reminders, oqs, drifts } = data;
  const specByRel = new Map(specs.map((s) => [s.relPath, s]));
  const lines = [];

  lines.push('# KickDynamics ステータス');
  lines.push('');
  lines.push(`> 自動生成（${today}）。更新は \`npm run status:write\`（\`node scripts/kickoff-status.mjs --write\`）。`);
  lines.push('> 手書きの時期の約束・進行中メモは [docs/reminders.md](docs/reminders.md) に書き、このファイルは直接編集しないでください。');
  lines.push('');

  lines.push('## 現在地');
  lines.push('');
  if (roadmap.nowLine) lines.push(roadmap.nowLine);
  lines.push('');
  lines.push('| 段階 | 状態 | 完了日 | タスク進捗 |');
  lines.push('|---|---|---|---|');
  for (const s of roadmap.stages) {
    const spec = s.tasksRel ? specByRel.get(s.tasksRel) : null;
    const prog = spec
      ? `${spec.counts.done}/${spec.counts.total}（残 ${spec.counts.open}${spec.counts.skipped ? `・対象外 ${spec.counts.skipped}` : ''}）`
      : '—';
    const stageCell = s.tasksRel ? `[${s.stage}](${s.tasksRel})` : s.stage;
    lines.push(`| ${stageCell} | ${s.status} | ${s.completedAt} | ${prog} |`);
  }
  lines.push('');

  lines.push('## 残タスク（進行中）');
  lines.push('');
  const allOpen = activeSpecs.flatMap((s) => s.tasks.filter((t) => t.mark === ' ').map((t) => ({ spec: s, task: t })));
  if (allOpen.length === 0) {
    lines.push('- 未完了のタスクはありません。');
  } else {
    lines.push('| ID | 概要 | 経過 | 担当 | 依存 | 残り・申し送り |');
    lines.push('|---|---|---|---|---|---|');
    for (const { task: t } of allOpen) {
      const progress = t.lastProgressDate ? `進行中（${t.lastProgressDate}）` : '未着手';
      const notes = [...t.remaining.map((r) => `残り: ${r}`), ...t.handoffs].join(' / ') || '—';
      lines.push(
        `| ${escapeCell(t.id)} | ${escapeCell(t.title)} | ${escapeCell(progress)} | ${escapeCell(t.owner || '—')} | ${escapeCell(t.deps || '—')} | ${escapeCell(notes)} |`,
      );
    }
  }
  lines.push('');

  lines.push('## 判断待ち');
  lines.push('');
  if (waiting.length === 0) {
    lines.push('- 該当なし。');
  } else {
    for (const w of waiting) {
      lines.push(`- **${w.task.id} ${w.task.title}**：${w.reasons.join(' / ')}`);
    }
  }
  lines.push('');

  lines.push('## 時期の約束・進行中のメモ');
  lines.push('');
  if (reminders.items.length === 0 && reminders.notes.length === 0) {
    lines.push('- 該当なし（追加するときは [docs/reminders.md](docs/reminders.md) へ）。');
  } else {
    if (reminders.items.length > 0) {
      lines.push('| 日付 | 状況 | 内容 | 出どころ |');
      lines.push('|---|---|---|---|');
      for (const it of reminders.items) {
        lines.push(
          `| ${escapeCell(it.date)} | ${escapeCell(it.urgency)} | ${escapeCell(it.content)} | ${escapeCell(it.source || '—')} |`,
        );
      }
      lines.push('');
    }
    for (const note of reminders.notes) {
      lines.push(`- ${note}`);
    }
  }
  lines.push('');

  lines.push('## 棚卸し候補');
  lines.push('');
  if (oqs.length === 0 && drifts.length === 0) {
    lines.push('- 該当なし。');
  } else {
    if (oqs.length > 0) {
      lines.push(`- **${roadmap.activeStageKey} が期限に含まれる OQ**（[一覧](docs/research/references-and-open-questions.md#7-%E6%8A%80%E8%A1%93%E7%9A%84%E6%9C%AA%E6%B1%BA%E4%BA%8B%E9%A0%85oq)）：${oqs.map((o) => `${o.id}（${o.summary.slice(0, 18)}${o.summary.length > 18 ? '…' : ''}）`).join('、')}`);
    }
    for (const d of drifts) {
      lines.push(`- **文書の日付ズレ**：\`${d.file}\`（${d.section}：${d.date}）が \`docs/03-roadmap.md\`（${d.roadmapDate}）より古い`);
    }
  }
  lines.push('');

  return `${lines.join('\n')}`;
}

function formatReadOnlyOutput(data, local) {
  const { today, roadmap, activeSpecs, waiting, reminders, oqs, drifts } = data;
  const lines = [];

  lines.push(`# Kickoff 集計（${today}・読むだけ）`);
  lines.push('');
  lines.push(`- 現在地：${roadmap.nowLine || '(取得できず)'}`);
  for (const s of activeSpecs) {
    lines.push(`- 進行中タスク（${s.relPath}）：完了 ${s.counts.done} / 未完了 ${s.counts.open} / 合計 ${s.counts.total}`);
  }
  lines.push('');

  lines.push('## 動いているもの（ローカル・進行中）');
  lines.push(`- 作業ブランチ：\`${local.branch}\`（${local.head}）`);
  if (local.extraWorktrees.length > 0) {
    lines.push(`- 追加 worktree：${local.extraWorktrees.map((w) => `\`${w.path}\` [${w.branch}]`).join('、')}`);
  }
  if (local.openPrs === null) {
    lines.push('- 開いている PR：取得せず（`gh` 未認証・オフラインまたは未導入）');
  } else if (local.openPrs.length === 0) {
    lines.push('- 開いている PR：なし');
  } else {
    for (const pr of local.openPrs) {
      const draft = pr.isDraft ? ' [Draft]' : '';
      const review = pr.reviewDecision ? ` (${pr.reviewDecision})` : '';
      lines.push(`- PR #${pr.number}${draft}：${pr.title}（\`${pr.headRefName}\` → \`${pr.baseRefName}\`${review}）`);
    }
  }
  const inProgressTasks = activeSpecs.flatMap((s) =>
    s.tasks.filter((t) => t.mark === ' ' && t.lastProgressDate),
  );
  for (const t of inProgressTasks) {
    lines.push(`- 経過あり未完了：${t.id} ${t.title}（最終経過 ${t.lastProgressDate}${t.remaining[0] ? `／残り: ${t.remaining[0]}` : ''}）`);
  }
  if (local.dirtyFiles.length > 0) {
    const shown = local.dirtyFiles.slice(0, 10).map((f) => `\`${f}\``).join(', ');
    const more = local.dirtyFiles.length > 10 ? ` ほか ${local.dirtyFiles.length - 10} 件` : '';
    lines.push(`- 未コミット／未追跡（${local.dirtyFiles.length} 件）：${shown}${more}`);
  }
  if (reminders.notes.length > 0) {
    for (const note of reminders.notes) lines.push(`- 進行中メモ（docs/reminders.md）：${note}`);
  }
  lines.push('');

  lines.push('## 反映待ち（origin/main 未マージ・未 push）');
  if (!local.hasOriginMain) {
    lines.push('- `origin/main` 参照なし（ローカルのみ）');
  } else {
    if (local.unmergedOnHead.length === 0) {
      lines.push('- 現ブランチの `origin/main` 未マージコミット：なし');
    } else {
      lines.push(`- 現ブランチの \`origin/main\` 未マージ（${local.unmergedOnHead.length} 件）：${local.unmergedOnHead.slice(0, 5).join(' / ')}`);
    }
    if (local.unpushed.length > 0) {
      lines.push(`- 未 push コミット（${local.unpushed.length} 件）：${local.unpushed.slice(0, 5).join(' / ')}`);
    } else {
      lines.push('- 未 push コミット：なし');
    }
    const otherAhead = local.aheadBranches.filter((b) => b.branch !== local.branch);
    if (otherAhead.length > 0) {
      lines.push(`- 他に \`origin/main\` より進むローカルブランチ：${otherAhead.map((b) => `\`${b.branch}\` (+${b.ahead})`).join('、')}`);
    }
  }
  lines.push('');

  lines.push('## 時期が来たもの・棚卸し');
  const dueSoon = reminders.items.filter((it) => it.diff === null || it.diff <= 7);
  const later = reminders.items.filter((it) => it.diff !== null && it.diff > 7);
  if (dueSoon.length === 0) {
    lines.push(`- docs/reminders.md：期限到来・7日以内の項目なし${later.length > 0 ? `（先の予定 ${later.length} 件）` : ''}`);
  } else {
    for (const it of dueSoon) {
      lines.push(`- [${it.urgency}] ${it.date} ${it.content}（出どころ: ${it.source || '—'}）`);
    }
    if (later.length > 0) lines.push(`- 先の予定：${later.length} 件（docs/reminders.md）`);
  }
  if (oqs.length > 0) {
    lines.push(`- ${roadmap.activeStageKey} 期限の OQ（${oqs.length} 件）：${oqs.map((o) => `${o.id}（${o.summary.slice(0, 16)}${o.summary.length > 16 ? '…' : ''}）`).join('、')}`);
  }
  for (const d of drifts) {
    lines.push(`- 文書の日付ズレ：\`${d.file}\`（${d.section} ${d.date} ＜ roadmap ${d.roadmapDate}）`);
  }
  lines.push('');

  lines.push('## 判断待ち');
  if (waiting.length === 0) {
    lines.push('- 該当なし');
  } else {
    for (const w of waiting) {
      lines.push(`- ${w.task.id} ${w.task.title}：${w.reasons.join(' / ')}`);
    }
  }
  lines.push('');

  lines.push('## 未完了タスク一覧（候補選定の材料）');
  const openTasks = activeSpecs.flatMap((s) => s.tasks.filter((t) => t.mark === ' '));
  if (openTasks.length === 0) {
    lines.push('- なし');
  } else {
    for (const t of openTasks) {
      const extras = [
        t.group ? `節:${t.group}` : '',
        t.owner ? `担当:${t.owner}` : '',
        t.deps ? `依存:${t.deps}` : '',
        t.lastProgressDate ? `経過:${t.lastProgressDate}` : '未着手',
      ].filter(Boolean);
      lines.push(`- ${t.id} ${t.title}（${extras.join('／')}）`);
      for (const r of t.remaining) lines.push(`  - 残り：${r}`);
      for (const h of t.handoffs) lines.push(`  - ${h}`);
    }
  }

  return `${lines.join('\n')}\n`;
}

const today = localTodayYmd();
const roadmap = parseRoadmap();
const specs = loadAllSpecs();
const activeSpecs = specs.filter((s) => s.counts.open > 0);
const openTasks = activeSpecs.flatMap((s) => s.tasks.filter((t) => t.mark === ' '));
const waiting = detectWaitingOnHuman(openTasks);
const reminders = parseReminders(today);
const oqs = parseRelevantOqs(roadmap.activeStageKey);
const drifts = detectDocSyncDrifts(roadmap.date);

const data = { today, roadmap, specs, activeSpecs, waiting, reminders, oqs, drifts };

if (writeMode) {
  const content = formatStatusMd(data);
  const outPath = path.join(rootDir, 'STATUS.md');
  writeFileSync(outPath, content, 'utf8');
  console.log(`Updated ${path.relative(rootDir, outPath)} (${today})`);
} else {
  const local = collectLocalGitAndPr();
  process.stdout.write(formatReadOnlyOutput(data, local));
}
