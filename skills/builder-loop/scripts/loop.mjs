#!/usr/bin/env node
// Script điều phối cho skill builder-loop.
//
// check-task.mjs kiểm code của builder. Script này lo phần việc lặp lại của reviewer:
// ảnh chụp review theo lượt, file trạng thái để làm tiếp sau khi mất phiên, cầu dao
// dừng vòng lặp xoay vòng, khung file giao việc, theo dõi builder và reviewer bị treo, thống kê
// và hàng đợi nhiều task. Cách dùng chi tiết ở references/loop.md.
//
// Trạng thái lưu trong <thư mục .git chung>/builder-loop/, ngoài thư mục làm việc,
// nên không lẫn vào Git và còn nguyên sau /clear hay khi mở phiên mới.
// Mã thoát: 0 bình thường, 1 cầu dao ngắt hoặc không tìm thấy thứ cần tìm, 2 sai cách dùng.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  UsageError,
  git,
  workingTree,
  changedFiles,
  loadProfile,
  matcher,
  prepareEvidenceDir,
  PICTURE_SUBDIR,
  VIDEO_SUBDIR,
  MODULE_NAME,
} from './check-task.mjs';

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TASK_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const STATUSES = ['chuan-bi', 'cho-builder', 'dang-review', 'cho-nguoi-dung', 'commit', 'xong', 'dung'];
const STATE_KEYS = ['status', 'builderPane', 'reviewerPane', 'module', 'exchangeDir', 'evidenceDir', 'handoff', 'report', 'after', 'breaker', 'note'];
const FLAGS = new Set(['force', 'list', 'next', 'stat', 'no-evidence', 'once']);
const ID_STREAK = 3; // cùng một mã lỗi còn mở ở 3 lượt liên tiếp thì ngắt
const FLAT_ROUNDS = 3; // số lỗi chặn không giảm qua 3 lượt (2 lần so) thì ngắt
const GRACE_MS = 2 * 60_000; // builder hoặc reviewer vừa dừng chưa tới 2 phút thì chưa nhắc
const DEFAULT_WATCH_EVERY_MINUTES = 2; // mặc định kiểm tra builder và reviewer mỗi 2 phút
const ENTER_CHECK_DELAY_MS = 1500; // chờ ngắn sau khi gửi prompt để kịp thấy chữ kẹt ở ô nhập
const ENTER_TAIL_LINES = 6; // chỉ quét vài dòng cuối màn hình, tránh khớp nhầm log cũ phía trên
const FOOTER_TAIL_LINES = 4; // chỉ quét vài dòng không rỗng cuối màn hình để bỏ chân trang trạng thái
const QUOTA_PATTERN = /quota reached|usage limit|rate limit|hết (?:quota|hạn mức)/i;

const USAGE = `Cách dùng (chạy ở gốc repo, hoặc thêm --repo <thư mục>):
  node loop.mjs snapshot --task <mã>                  tạo ảnh chụp lượt kế tiếp
  node loop.mjs diff --task <mã> [--round <N>] [--stat]
  node loop.mjs cleanup --task <mã>                   xóa mọi ảnh chụp của task
  node loop.mjs state --task <mã> [--set khóa=giá-trị ...]
  node loop.mjs state --list
  node loop.mjs round --task <mã> --blocking <số> [--open R1-02,R2-01] [--keys khoa-loi,...]
  node loop.mjs handoff --task <mã> --module <module> --out <file> [--no-evidence] [--force]
  node loop.mjs footer --task <mã>
  node loop.mjs watch --task <mã> [--every <phút>] [--once]
  node loop.mjs stats [--task <mã>]
  node loop.mjs queue [--set A,B,C] [--after "<việc sau khi đạt>"] [--next]`;

// ---------- tham số ----------

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const opts = { cmd, set: [] };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!a.startsWith('--')) throw new UsageError(`Tham số không hợp lệ: ${a}`);
    const key = a.slice(2);
    if (FLAGS.has(key)) {
      opts[key] = true;
      continue;
    }
    if (i + 1 >= rest.length) throw new UsageError(`Thiếu giá trị cho ${a}`);
    if (key === 'set') opts.set.push(rest[++i]);
    else opts[key] = rest[++i];
  }
  const cmds = ['snapshot', 'diff', 'cleanup', 'state', 'round', 'handoff', 'footer', 'watch', 'stats', 'queue'];
  if (!cmds.includes(cmd)) throw new UsageError(`Lệnh phải là một trong: ${cmds.join(', ')}.`);
  const needTask = !['stats', 'queue'].includes(cmd) && !(cmd === 'state' && opts.list);
  if (needTask && !opts.task) throw new UsageError('Thiếu --task.');
  if (opts.task && !TASK_NAME.test(opts.task)) {
    throw new UsageError('Mã task bắt đầu bằng chữ hoặc số, chỉ gồm chữ, số, dấu chấm, gạch dưới và gạch nối.');
  }
  if (opts.module && !MODULE_NAME.test(opts.module)) {
    throw new UsageError('Tên module viết thường, bắt đầu bằng chữ hoặc số, nối bằng gạch nối. Ví dụ: support-desk.');
  }
  return opts;
}

const csv = (s) => (s ? String(s).split(',').map((x) => x.trim()).filter(Boolean) : []);
const now = () => new Date().toISOString();
// Đường dẫn ghi dạng C:/... để dán được vào cả Git Bash lẫn PowerShell.
const slash = (p) => path.resolve(p).replace(/\\/g, '/');

// ---------- file trạng thái ----------

function stateDir(repo) {
  const common = git(repo, ['rev-parse', '--git-common-dir']).trim();
  return path.join(path.resolve(repo, common), 'builder-loop');
}

const statePath = (repo, task) => path.join(stateDir(repo), `${task}.json`);

function readState(repo, task) {
  const file = statePath(repo, task);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function allStates(repo) {
  const dir = stateDir(repo);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json') && f !== 'queue.json')
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}

function newState(task) {
  const at = now();
  return { task, status: 'chuan-bi', round: null, startedAt: at, events: [{ at, status: 'chuan-bi' }], history: [] };
}

function writeState(repo, state) {
  fs.mkdirSync(stateDir(repo), { recursive: true });
  state.updatedAt = now();
  fs.writeFileSync(statePath(repo, state.task), JSON.stringify(state, null, 2) + '\n');
}

function setStatus(state, status) {
  if (!STATUSES.includes(status)) throw new UsageError(`status phải là một trong: ${STATUSES.join(', ')}.`);
  if (state.status === status) return;
  state.status = status;
  state.events.push({ at: now(), status });
}

// ---------- ảnh chụp review ----------

function rounds(repo, task) {
  return git(repo, ['for-each-ref', '--format=%(refname)', `refs/review/${task}/`])
    .split('\n')
    .map((r) => r.trim().split('/').pop())
    .filter((n) => /^\d+$/.test(n))
    .map(Number)
    .sort((a, b) => a - b);
}

// Tree của ảnh chụp = HEAD cộng thay đổi trong phạm vi commit. File ngoài phạm vi giữ như HEAD.
// Dùng danh sách stage tạm, nên danh sách stage của repo không đổi.
function scopedTree(repo, cfg) {
  const full = workingTree(repo);
  const noStage = matcher(cfg.noStage);
  const scope = matcher(cfg.scope.length ? cfg.scope : ['.']);
  const exclude = matcher(cfg.scopeExclude);
  const inScope = (f) => scope(f) && !exclude(f) && !noStage(f);
  const changes = changedFiles(repo, 'HEAD', full).filter((c) => inScope(c.file));
  const index = path.join(os.tmpdir(), `loop-${process.pid}-${Date.now()}.index`);
  const env = { GIT_INDEX_FILE: index };
  try {
    git(repo, ['read-tree', 'HEAD'], { env });
    if (changes.length) {
      const lines = changes.map((c) => {
        if (c.status === 'D') return `0 ${'0'.repeat(40)}\t${c.file}`;
        const [meta] = git(repo, ['ls-tree', '-z', full, '--', c.file]).split('\0')[0].split('\t');
        const [mode, , sha] = meta.split(' ');
        return `${mode} ${sha}\t${c.file}`;
      });
      const r = spawnSync('git', ['update-index', '--index-info'], {
        cwd: repo,
        env: { ...process.env, ...env },
        input: lines.join('\n') + '\n',
        encoding: 'utf8',
      });
      if (r.status !== 0) throw new Error(`git update-index: ${r.stderr.trim()}`);
    }
    return git(repo, ['write-tree'], { env }).trim();
  } finally {
    fs.rmSync(index, { force: true });
  }
}

function cmdSnapshot(repo, opts) {
  const cfg = loadProfile(path.resolve(repo, opts.profile ?? '.claude/builder-loop.md')).config;
  const have = rounds(repo, opts.task);
  const round = have.length ? have[have.length - 1] + 1 : 0;
  const parent = round === 0 ? 'HEAD' : `refs/review/${opts.task}/${round - 1}`;
  const tree = scopedTree(repo, cfg);
  const snap = git(repo, ['commit-tree', tree, '-p', parent, '-m', `review snapshot ${opts.task} ${round}`]).trim();
  const ref = `refs/review/${opts.task}/${round}`;
  git(repo, ['update-ref', ref, snap]);
  const state = readState(repo, opts.task);
  if (state) {
    state.round = round;
    writeState(repo, state);
  }
  if (round === 0) {
    console.log(`Đã tạo ảnh chụp lượt 0: ${ref} = ${snap.slice(0, 10)} (mốc trước khi builder bắt đầu)`);
    return 0;
  }
  const changed = git(repo, ['diff', '--name-only', parent, ref]).split('\n').filter(Boolean).length;
  console.log(`Đã tạo ảnh chụp lượt ${round}: ${ref} = ${snap.slice(0, 10)} (${changed} file đổi so với lượt ${round - 1})`);
  if (changed === 0) console.log('[CẢNH BÁO] Lượt này không đổi file nào trong phạm vi commit. Kiểm tra builder đã thật sự sửa chưa.');
  return 0;
}

function cmdDiff(repo, opts) {
  const have = rounds(repo, opts.task);
  const round = opts.round !== undefined ? Number(opts.round) : have[have.length - 1];
  if (!have.includes(round) || !have.includes(round - 1)) {
    console.error(`Cần cả ảnh chụp lượt ${round - 1} và ${round}. Đang có: ${have.join(', ') || 'chưa có'}.`);
    return 1;
  }
  const from = `refs/review/${opts.task}/${round - 1}`;
  const to = `refs/review/${opts.task}/${round}`;
  const args = ['-c', 'core.quotepath=off', 'diff', ...(opts.stat ? ['--stat'] : []), from, to];
  return spawnSync('git', args, { cwd: repo, stdio: 'inherit' }).status ?? 2;
}

function cmdCleanup(repo, opts) {
  const refs = git(repo, ['for-each-ref', '--format=%(refname)', `refs/review/${opts.task}/`]).split('\n').filter(Boolean);
  for (const ref of refs) git(repo, ['update-ref', '-d', ref]);
  const state = readState(repo, opts.task);
  if (state) {
    setStatus(state, 'xong');
    writeState(repo, state);
  }
  const tail = state ? ' File trạng thái chuyển sang xong và được giữ lại cho thống kê.' : '';
  console.log(`Đã xóa ${refs.length} ảnh chụp của ${opts.task}.${tail}`);
  return 0;
}

// ---------- state ----------

function cmdState(repo, opts) {
  if (opts.list) {
    const open = allStates(repo)
      .filter((s) => !['xong', 'dung'].includes(s.status))
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    if (!open.length) {
      console.log('Không có task nào đang dở.');
      return 1;
    }
    for (const s of open) console.log(`${s.task}  status=${s.status}  lượt=${s.round ?? '-'}  cập nhật ${s.updatedAt}`);
    return 0;
  }
  let state = readState(repo, opts.task);
  if (!state && !opts.set.length) {
    console.error(`Chưa có file trạng thái của ${opts.task}.`);
    return 1;
  }
  state ??= newState(opts.task);
  for (const pair of opts.set) {
    const eq = pair.indexOf('=');
    if (eq < 1) throw new UsageError(`--set cần dạng khóa=giá-trị, nhận: ${pair}`);
    const key = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    if (!STATE_KEYS.includes(key)) throw new UsageError(`Khóa lạ: ${key}. Khóa hợp lệ: ${STATE_KEYS.join(', ')}.`);
    if (key === 'status') setStatus(state, value);
    else if (key === 'module' && value && !MODULE_NAME.test(value)) throw new UsageError('Tên module viết thường, nối bằng gạch nối.');
    else state[key] = value;
  }
  if (opts.set.length) writeState(repo, state);
  console.log(JSON.stringify({ ...state, events: state.events.slice(-5) }, null, 2));
  return 0;
}

// ---------- cầu dao ----------

function breaker(history) {
  const reasons = [];
  const last = history[history.length - 1];
  for (const id of last.open) {
    let streak = 0;
    for (let i = history.length - 1; i >= 0 && history[i].open.includes(id); i--) streak++;
    if (streak >= ID_STREAK) reasons.push(`Lỗi ${id} vẫn chưa sửa sau ${streak} lượt liên tiếp.`);
  }
  if (history.length >= FLAT_ROUNDS && last.blocking > 0) {
    const tail = history.slice(-FLAT_ROUNDS).map((h) => h.blocking);
    if (tail.every((b, i) => i === 0 || b >= tail[i - 1])) {
      reasons.push(`Số lỗi Critical và Bắt buộc không giảm qua ${FLAT_ROUNDS} lượt gần nhất: ${tail.join(' -> ')}.`);
    }
  }
  return reasons;
}

function cmdRound(repo, opts) {
  const blocking = Number(opts.blocking);
  if (opts.blocking === undefined || !Number.isInteger(blocking) || blocking < 0) {
    throw new UsageError('--blocking là số lỗi Critical cộng Bắt buộc của lượt, số nguyên từ 0.');
  }
  const state = readState(repo, opts.task) ?? newState(opts.task);
  const round = state.round ?? rounds(repo, opts.task).pop() ?? state.history.length + 1;
  const entry = { round, blocking, open: csv(opts.open), keys: csv(opts.keys), at: now() };
  const idx = state.history.findIndex((h) => h.round === round);
  if (idx >= 0) state.history[idx] = entry;
  else state.history.push(entry);
  writeState(repo, state);
  console.log(`Đã ghi lượt ${round}: ${blocking} lỗi Critical/Bắt buộc, còn mở: ${entry.open.join(', ') || 'không'}.`);
  if (state.breaker === 'off') {
    console.log('[THÔNG TIN] Người dùng đã tắt cầu dao cho task này (breaker=off).');
    return 0;
  }
  const reasons = breaker(state.history);
  if (!reasons.length) return 0;
  for (const r of reasons) console.log(`[DỪNG] ${r}`);
  console.log('Dừng vòng lặp và hỏi người dùng theo bước 12. Người dùng cho chạy tiếp mà không hỏi lại thì đặt --set breaker=off.');
  return 1;
}

// ---------- khung file giao việc ----------

const code = (s) => '`' + s + '`';

function footerText(reviewerPane, report) {
  const rp = reviewerPane || '<pane_id reviewer>';
  return [
    '## Bước cuối: báo xong cho reviewer',
    '',
    'Chạy lần lượt, không bỏ bước nào. Thiếu bước 2, reviewer có thể không nhận được tin và vòng lặp đứng yên.',
    '',
    `1. Chạy ${code(`herdr agent prompt ${rp} "XONG, báo cáo ở ${report}"`)}.`,
    `2. Chạy ${code(`herdr agent read ${rp}`)}. Tin còn nằm ở ô nhập thì chạy ${code(`herdr agent send-keys ${rp} Enter`)}.`,
    '3. Chữ mờ trong ô nhập có thể là gợi ý của agent, không phải tin đang chờ. Không gửi Enter cho gợi ý đó.',
    '',
    `Gửi theo pane id ${code(rp)}, không gửi theo tên: tên pane mất khi phiên agent đổi.`,
    '',
  ].join('\n');
}

function handoffText(repo, opts, state, cfg) {
  const task = opts.task;
  const report = state.report;
  const check = slash(path.join(SKILL_DIR, 'scripts', 'check-task.mjs'));
  const forbidden = [...new Set([...(cfg.noStage ?? []), ...(cfg.noEdit ?? [])])];
  const rules = ['CLAUDE.md', 'AGENTS.md'].map((f) => path.join(repo, f)).filter((f) => fs.existsSync(f));
  const out = [];
  const add = (...lines) => out.push(...lines);

  add(`# Giao việc ${task}`, '');
  add('<!-- Reviewer: thay mọi dòng có chữ ĐIỀN rồi xóa comment này. Phần còn lại do loop.mjs điền sẵn. -->', '');

  add('## Luật bắt buộc', '');
  if (rules.length) for (const f of rules) add(`- Đọc toàn bộ file luật của repo: ${code(slash(f))}.`);
  else add('- Repo không có file luật ở gốc.');
  add('- ĐIỀN: các luật trong mục "Luật bắt buộc" của hồ sơ mà chưa có kiểm tự động. Không có thì xóa dòng này.');
  add('- Không commit, không push.');
  add(`- Không chạy ${code('git add -A')}, ${code('git add .')} hay ${code('git add -u')}.`);
  add('- Không hoàn tác thay đổi chưa commit của task khác.', '');

  add('## Đường dẫn cấm', '');
  if (forbidden.length) for (const p of forbidden) add(`- ${code(p)}: không stage, không sửa, không xóa.`);
  else add('Không có.');
  add('');

  add('## Bối cảnh', '');
  add('- ĐIỀN: tiêu chí của task, chép nguyên văn kèm file và số dòng.');
  add('- ĐIỀN: file code và test liên quan, đường dẫn đầy đủ.');
  add('- ĐIỀN: điểm mơ hồ đã chốt. Task dựa trên task trước thì ghi quyết định và commit của task đó, vì builder bắt đầu với phiên trống.', '');

  add('## Pattern xấu không được sao chép', '');
  add(`- ĐIỀN: ${code('file:dòng')}: không sao chép. Cách làm đúng: ... Không có thì ghi "Không có."`, '');

  add('## Các bước', '');
  add('1. ĐIỀN: từng bước theo thứ tự, mỗi bước kèm kết quả kiểm tra được.', '');

  add('## Agent skills', '');
  add(`Có bộ ${code('agent-skills')} thì dùng skill cùng tên. Không có thì làm theo mô tả ở mỗi dòng.`, '');
  add(`1. ${code('incremental-implementation')} và ${code('test-driven-development')}: làm từng lát nhỏ, mỗi lát đi qua đỏ, xanh, refactor.`);
  add(`2. ${code('test-driven-development')}: refactor sau khi xanh (gom code lặp, đặt lại tên cho rõ). Logic thuần (không DB, không HTTP) có unit test. Test phụ thuộc thời gian hoặc chạy đồng thời phải cho kết quả ổn định, ghi cách đảm bảo vào báo cáo.`);
  add(`3. ${code('code-review-and-quality')}: tự review 5 trục (đúng đắn, dễ đọc, kiến trúc, bảo mật, hiệu năng) trước khi báo cáo. Báo cáo có mục "Tự review" liệt kê lỗi đã tự sửa.`);
  add(`4. ${code('debugging-and-error-recovery')}: build hỏng hoặc test đỏ chưa rõ lý do thì tìm nguyên nhân gốc trước khi sửa, ghi nguyên nhân vào báo cáo.`);
  add(`5. ${code('doubt-driven-development')}: việc không hoàn tác được bằng ${code('git revert')} (đổi quyền hoặc đăng nhập, migration xóa dữ liệu, thanh toán, deploy, secret) thì dừng, ghi việc đó và lý do vào báo cáo, rồi chờ reviewer đồng ý. Mỗi lỗi cho là có thật phải kèm lệnh đã chạy và kết quả in ra.`, '');
  add(`Luật của repo thắng luật của skill: không commit sau mỗi lát, không chạy chế độ tự làm hết plan (ví dụ ${code('/build auto')}), việc thấy ngoài phạm vi thì ghi vào mục "Ngoài phạm vi" của báo cáo, không tự sửa.`, '');

  add('## TDD và phép thử đột biến', '');
  add('- Viết test đỏ trước rồi mới viết code. Test xanh ngay lần đầu thì làm phép thử đột biến: sửa code cho sai, chạy test và thấy đỏ, rồi hoàn tác. Ghi kết quả vào báo cáo.');
  add('- ĐIỀN: gợi ý đột biến cụ thể cho từng tiêu chí.', '');

  add('## Lệnh kiểm tra', '');
  add('- ĐIỀN: lệnh nhanh theo thứ tự lint, typecheck, unit test, test module.');
  add('- ĐIỀN: bộ lọc lệnh chậm nếu task cần. Không cần thì ghi "Không chạy lệnh chậm."');
  add('- Ghi kết quả thật của lần chạy cuối vào báo cáo. Chạy từ nhanh đến chậm. Đã chạy toàn bộ bộ test thì không chạy lại bộ lọc con ngay trước đó.');
  add(`- Không tách lệnh test ra nền bằng ${code('&')}, ${code('nohup')} hay ${code('Start-Process')} rồi kết thúc lượt: reviewer không nhận được tin xong và vòng lặp đứng yên.`, '');

  if (!opts['no-evidence']) {
    const dir = state.evidenceDir;
    const guide = slash(path.join(SKILL_DIR, 'references', 'bang-chung.md'));
    const cursor = slash(path.join(SKILL_DIR, 'references', 'video-cursor.ts'));
    add('## Bằng chứng chạy thật', '');
    add('Áp dụng cho tiêu chí người dùng nhìn thấy được (giao diện, luồng thao tác). Cần cả ảnh và video, thiếu một loại là task chưa đạt.', '');
    add(`- Thư mục task: ${code(slash(dir))}`);
    add(`- Ảnh: ${code(slash(path.join(dir, PICTURE_SUBDIR)))}`);
    add(`- Video: ${code(slash(path.join(dir, VIDEO_SUBDIR)))}`);
    add(`- Đọc toàn bộ mục "Phần của builder" trong ${code(guide)} và làm theo: cách đặt tên file, luật chụp ảnh, luật quay video, helper con trỏ ${code(cursor)}.`, '');
  }

  add('## Báo tiến độ và báo cáo', '');
  add(`- KHÔNG tick ${code('[x]')} tiêu chí hay dòng tiến độ nào. Reviewer tick sau khi task pass review. Không sửa nội dung tiêu chí.`);
  add(`- Ghi báo cáo vào ${code(report)}.`);
  add('- Báo cáo có bảng "Tiêu chí": mỗi tiêu chí một dòng, ghi đạt hay chưa đạt và bằng chứng (tên test, đường dẫn đầy đủ của ảnh hoặc video trong backtick). Tiêu chí chưa kiểm được thì ghi lý do và task sẽ kiểm.');
  add('- Báo cáo có các mục "Tự review", "Ngoài phạm vi" và kết quả thật của lệnh kiểm tra.');
  add(`- Sau khi ghi báo cáo, chạy ${code(`node "${check}" check --task ${task} --module ${opts.module} --report "${report}"`)}. Sửa hết dòng ${code('[LỖI]')} rồi chạy lại đến khi không còn. Chép dòng ${code('Kết quả:')} của lần chạy cuối vào báo cáo.`, '');

  add(footerText(state.reviewerPane, report));
  return out.join('\n');
}

function cmdHandoff(repo, opts) {
  if (!opts.module) throw new UsageError('Lệnh handoff cần --module.');
  if (!opts.out) throw new UsageError('Lệnh handoff cần --out <đường dẫn file giao việc>.');
  const out = path.resolve(opts.out);
  if (fs.existsSync(out) && !opts.force) {
    console.error(`Đã có ${out}. Dùng --force để ghi đè.`);
    return 2;
  }
  const cfg = loadProfile(path.resolve(repo, opts.profile ?? '.claude/builder-loop.md')).config;
  const state = readState(repo, opts.task) ?? newState(opts.task);
  state.module = opts.module;
  state.exchangeDir = slash(path.dirname(out));
  state.handoff = slash(out);
  state.report = slash(path.join(path.dirname(out), `${opts.task}-builder-report.md`));
  state.reviewerPane ||= process.env.HERDR_PANE_ID || '';
  if (!opts['no-evidence']) {
    const reuseDir = !['xong', 'dung'].includes(state.status) ? state.evidenceDir : null;
    state.evidenceDir = slash(prepareEvidenceDir(cfg, repo, opts.module, opts.task, { reuseDir }));
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, handoffText(repo, opts, state, cfg));
  writeState(repo, state);
  const todo = fs.readFileSync(out, 'utf8').split('\n').filter((l) => l.includes('ĐIỀN')).length;
  console.log(`Đã viết khung ${slash(out)}. Còn ${todo} dòng có chữ ĐIỀN cần reviewer viết.`);
  if (!state.reviewerPane) console.log('[CẢNH BÁO] Chưa biết pane id của reviewer. Đặt bằng state --set reviewerPane=<id> rồi chạy lại với --force.');
  return 0;
}

function cmdFooter(repo, opts) {
  const state = readState(repo, opts.task);
  if (!state?.report) {
    console.error(`Chưa có đường dẫn báo cáo của ${opts.task}. Chạy handoff trước.`);
    return 1;
  }
  console.log(footerText(state.reviewerPane, state.report));
  return 0;
}

// ---------- theo dõi builder và reviewer ----------

function herdr(args) {
  const r = spawnSync('herdr', args, { encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
  return { ok: r.status === 0, out: r.stdout ?? '' };
}

// herdr agent get trả JSON. Tìm trường status ở mọi tầng để không phụ thuộc vỏ JSON.
function parseAgentStatus(raw) {
  try {
    const stack = [JSON.parse(raw)];
    while (stack.length) {
      const v = stack.pop();
      if (!v || typeof v !== 'object') continue;
      for (const [k, x] of Object.entries(v)) {
        if ((k === 'agent_status' || k === 'status' || k === 'state') && typeof x === 'string' && /^(idle|working|blocked|done|unknown)$/.test(x)) return x;
        if (x && typeof x === 'object') stack.push(x);
      }
    }
  } catch {
    // không phải JSON thì coi như unknown
  }
  return 'unknown';
}

function agentStatus(pane, runHerdr = herdr) {
  const r = runHerdr(['agent', 'get', pane]);
  if (!r.ok) return 'mat';
  return parseAgentStatus(r.out);
}

// Đọc màn hình đang hiện của pane. Herdr báo `idle` cả khi agent đang đợi một lệnh dài (pytest, build),
// nên phải nhìn màn hình để phân biệt đang chạy lệnh, hết quota hay dừng thật.
function readScreen(pane, runHerdr = herdr) {
  const r = runHerdr(['pane', 'read', pane, '--source', 'visible']);
  return r.ok ? r.out : null;
}

// Nhận dạng dòng chân trang trạng thái (ctx, hạn mức 5h/7d, đồng hồ reset) thường đổi theo phút.
// Không xóa dòng báo hết hạn mức để classifyScreen vẫn phát hiện được trạng thái quota.
function isStatusFooterLine(line) {
  if (QUOTA_PATTERN.test(line)) return false;
  return (
    /\bctx(?::|\s)\s*[\[\(]?(?:\d|--|\.{2,}|[\u2500-\u259F●○▪▫])/i.test(line) ||
    /\|\s*(?:ctx|5h|7d)\b/i.test(line) ||
    /\b(?:5h|7d)(?::|\s)\s*\d+%/i.test(line) ||
    /\bresets?\s+(?:in\s+)?(?:\d+[dhms])(?:\s*\d+[dhms])*\b/i.test(line)
  );
}

// Bỏ các dòng chân trang trạng thái ở đáy màn hình (ctx, quota, giờ reset đổi theo thời gian, kể cả khi
// nằm trên dòng phím tắt như ở Codex) và ký tự spinner braille; phần còn lại chỉ đổi khi agent thật sự in thêm
// hoặc đếm giờ lệnh đang chạy.
function screenFingerprint(text) {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/[\u2800-\u28FF]/g, '').trimEnd());
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  let seen = 0;
  for (let i = lines.length - 1; i >= 0 && seen < FOOTER_TAIL_LINES; i--) {
    if (!lines[i].trim()) continue;
    seen++;
    if (isStatusFooterLine(lines[i])) lines.splice(i, 1);
  }
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines.join('\n');
}

// busy: agent đang chạy lệnh hoặc đang nghĩ. quota: agent dừng vì hết hạn mức. quiet: không thấy dấu hiệu nào.
function classifyScreen(text) {
  const tail = screenFingerprint(text).split('\n').slice(-12).join('\n');
  const quota = tail.split('\n').find((line) => QUOTA_PATTERN.test(line));
  if (quota) return { kind: 'quota', detail: quota.trim() };
  if (/[\u2800-\u28FF]/.test(text.split(/\r?\n/).slice(-8).join('\n'))) return { kind: 'busy' };
  // Chỉ nhận dạng dòng trạng thái đang chạy của agy: "● Running (...)", "Running command...", "Loading...", "N/M steps".
  // Không nhận từ "Running" đứng riêng, vì lời agent đã in có thể chứa từ này khi nó đã dừng.
  if (/^\s*●\s+Running\b|Running command|Loading\.\.\.|\d+\/\d+ steps/m.test(tail)) return { kind: 'busy' };
  return { kind: 'quiet' };
}

// Nếu exchangeDir có file *-start.txt mà chưa có *-exit.txt tương ứng, pane test-runner đang chạy lệnh chậm.
function hasActiveSlowTest(exchangeDir) {
  if (!exchangeDir || !fs.existsSync(exchangeDir)) return false;
  const files = new Set(fs.readdirSync(exchangeDir));
  for (const name of files) {
    if (!name.endsWith('-start.txt')) continue;
    const exitName = name.slice(0, -'-start.txt'.length) + '-exit.txt';
    if (!files.has(exitName)) return true;
  }
  return false;
}

// Chỉ bấm Enter khi đúng tiền tố tin vừa gửi còn nằm ở cuối màn hình và agent chưa bắt đầu chạy.
// Kiểm tra tiền tố giúp tránh bấm Enter nhầm vào dòng chữ gợi ý mờ của giao diện agent.
function shouldPressEnter(screenText, prefix, agentState) {
  if (!screenText || !prefix) return false;
  if (agentState === 'working') return false;
  if (classifyScreen(screenText).kind === 'busy') return false;
  const nonEmpty = screenFingerprint(screenText)
    .split('\n')
    .filter((line) => line.trim().length > 0);
  return nonEmpty.slice(-ENTER_TAIL_LINES).some((line) => line.includes(prefix));
}

function lastStatusAt(state) {
  const e = [...state.events].reverse().find((x) => x.status === state.status);
  return e ? Date.parse(e.at) : 0;
}

// Câu nhắc cần gửi reviewer, hoặc null khi chưa có gì bất thường.
// screen (không bắt buộc): { kind: 'busy' | 'quota' | 'quiet', changed: boolean, detail?: string }.
// Builder `idle` mà màn hình đang chạy lệnh hoặc vừa đổi so với lần kiểm trước thì chưa phải treo.
function stuckMessage(state, builder, reportMtime, at = Date.now(), screen = {}) {
  if (state.status !== 'cho-builder') return null;
  const since = lastStatusAt(state);
  if (at - since < GRACE_MS) return null;
  const task = state.task;
  if (builder === 'blocked') return `NHẮC ${task}: builder ${state.builderPane} đang chờ duyệt hoặc đang hỏi (blocked). Đọc màn hình builder và hỏi người dùng trước khi trả lời thay.`;
  if (builder === 'mat') return `NHẮC ${task}: không thấy agent ở pane ${state.builderPane}. Builder có thể đã thoát.`;
  if (builder !== 'idle' && builder !== 'done') return null;
  // Herdr báo idle nhưng màn hình đang chạy lệnh dài hoặc vẫn đang đổi: builder còn làm việc, chưa nhắc.
  if (screen.kind === 'busy' || screen.changed) return null;
  if (reportMtime && reportMtime > since) return `NHẮC ${task}: builder đã dừng và báo cáo ${state.report} đã cập nhật nhưng chưa có tin XONG. Coi như XONG và review.`;
  if (screen.kind === 'quota') return `NHẮC ${task}: builder ${state.builderPane} dừng vì hết hạn mức (${screen.detail ?? 'quota'}). Chưa có báo cáo mới. Đọc màn hình builder, hỏi người dùng đổi agent hoặc chờ hết hạn mức, đừng nhắc builder làm tiếp.`;
  return `NHẮC ${task}: builder ${state.builderPane} đã dừng mà chưa có báo cáo mới. Màn hình builder không đổi và không có lệnh nào đang chạy. Đọc màn hình builder để xem nó kẹt ở đâu.`;
}

// Quyết định hành động khi reviewer bị treo, hoặc null nếu reviewer đang làm việc hoặc chờ hợp lệ.
function reviewerStuckDecision(state, reviewer, opts = {}) {
  if (['xong', 'dung', 'cho-nguoi-dung'].includes(state.status)) return null;
  const {
    at = Date.now(),
    screen = {},
    builder = 'unknown',
    builderScreen = {},
    slowTestActive = false,
    builderReminded = false,
    promptFailed = false,
    alreadyNudged = false,
  } = opts;
  const task = state.task;
  const pane = state.reviewerPane || '<chưa đặt>';
  const title = `builder-loop: ${task}`;

  // Gửi tin NHẮC thất bại là lỗi giao tiếp rõ ràng nên báo người dùng ngay, không chờ grace period.
  if (promptFailed) {
    return {
      action: 'notify',
      key: `prompt-failed:${state.status}`,
      title,
      message: `Không gửi được tin NHẮC vào reviewer ${pane} ở trạng thái ${state.status}. Kiểm tra pane reviewer hoặc chạy /builder-loop ${task} tiếp.`,
    };
  }

  const since = lastStatusAt(state);
  if (at - since < GRACE_MS) return null;

  // Ba tình huống cần người dùng can thiệp ngay ở mọi trạng thái hoạt động, tuyệt đối không gửi prompt tự động.
  if (reviewer === 'blocked') {
    return {
      action: 'notify',
      key: 'reviewer-blocked',
      title,
      message: `Reviewer ${pane} đang chờ duyệt hoặc đang hỏi (blocked) ở trạng thái ${state.status}. Mở pane reviewer để trả lời.`,
    };
  }
  if (reviewer === 'mat') {
    return {
      action: 'notify',
      key: 'reviewer-missing',
      title,
      message: `Không thấy agent reviewer ở pane ${pane}. Mở phiên mới và chạy /builder-loop ${task} tiếp.`,
    };
  }
  if ((reviewer === 'idle' || reviewer === 'done') && screen.kind === 'quota') {
    return {
      action: 'notify',
      key: 'reviewer-quota',
      title,
      message: `Reviewer ${pane} dừng vì hết hạn mức (${screen.detail ?? 'quota'}). Đổi agent hoặc chờ hết hạn mức, rồi chạy /builder-loop ${task} tiếp.`,
    };
  }

  if (reviewer !== 'idle' && reviewer !== 'done') return null;
  // Màn hình reviewer đang có lệnh chạy hoặc vừa đổi thì reviewer vẫn đang làm việc.
  if (screen.kind === 'busy' || screen.changed) return null;

  // Ở cho-builder, reviewer đứng yên là bình thường trừ khi đã nhận NHẮC ở chu kỳ trước mà vẫn không đổi trạng thái.
  if (state.status === 'cho-builder') {
    if (!builderReminded) return null;
    return {
      action: 'notify',
      key: 'reviewer-no-response',
      title,
      message: `Reviewer ${pane} không phản hồi sau tin NHẮC ở trạng thái cho-builder. Kiểm tra pane reviewer hoặc chạy /builder-loop ${task} tiếp.`,
    };
  }

  // Ở dang-review, reviewer dừng lượt để chờ pane test-runner chạy bộ test chậm là hợp lệ.
  if (state.status === 'dang-review' && slowTestActive) return null;

  // Ở commit, reviewer giao việc commit cho builder nên chờ khi builder còn chạy là hợp lệ.
  if (state.status === 'commit' && (builder === 'working' || builderScreen.kind === 'busy' || builderScreen.changed)) {
    return null;
  }

  // Thử nhắc nhẹ reviewer 1 lần khi nó dừng tĩnh vô hại; chu kỳ sau vẫn đứng yên mới báo người dùng.
  if (!alreadyNudged) {
    return {
      action: 'nudge',
      key: `nudge:${state.status}`,
      title,
      message: `NHẮC REVIEWER ${task}: trạng thái đang là ${state.status} nhưng màn hình reviewer không đổi. Tiếp tục bước hiện tại hoặc cập nhật state.`,
    };
  }
  return {
    action: 'notify',
    key: `stuck:${state.status}`,
    title,
    message: `Reviewer ${pane} vẫn đứng yên ở trạng thái ${state.status} sau khi đã nhắc. Kiểm tra pane reviewer hoặc chạy /builder-loop ${task} tiếp.`,
  };
}

// Tạo bộ nhớ giữa các lượt kiểm tra của watch để tách biệt dấu vân tay màn hình và chống lặp cảnh báo.
function createWatchContext() {
  return {
    lastStatus: null,
    prevBuilderFingerprint: null,
    prevReviewerFingerprint: null,
    lastBuilderSent: null,
    builderReminded: false,
    reviewerNudgedKey: null,
    lastUserAlert: null,
  };
}

function defaultWatchIo() {
  return {
    herdr,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => Date.now(),
    log: (line) => console.log(line),
    bell: () => process.stdout.write('\x07'),
  };
}

// So sánh màn hình hiện tại với lần kiểm trước của riêng một pane (builder hoặc reviewer).
function inspectPaneScreen(pane, prevFingerprint, once, runHerdr) {
  if (!pane) return { screen: {}, fingerprint: prevFingerprint };
  const text = readScreen(pane, runHerdr);
  if (text === null) return { screen: {}, fingerprint: prevFingerprint };
  const fingerprint = screenFingerprint(text);
  // Lần đầu chưa có mốc so sánh: coi là đang đổi, trừ khi chỉ kiểm một lần (--once).
  const changed = prevFingerprint === null ? !once : fingerprint !== prevFingerprint;
  return { screen: { ...classifyScreen(text), changed }, fingerprint };
}

// Gửi prompt vào pane đích và chỉ bấm Enter một lần nếu thấy đúng tiền tố tin nhắn nằm kẹt ở ô nhập.
// Trả kèm nội dung màn hình sau khi gửi để watch cập nhật mốc so sánh, tránh coi tin vừa gửi là hoạt động mới.
async function sendPromptWithSafeEnter(pane, message, prefix, io) {
  const r = io.herdr(['agent', 'prompt', pane, message]);
  if (!r.ok) return { ok: false, pressedEnter: false, postScreen: null };
  await io.sleep(ENTER_CHECK_DELAY_MS);
  const afterText = readScreen(pane, io.herdr);
  const afterStatus = agentStatus(pane, io.herdr);
  if (shouldPressEnter(afterText, prefix, afterStatus)) {
    io.herdr(['agent', 'send-keys', pane, 'Enter']);
    const afterEnterText = readScreen(pane, io.herdr);
    return { ok: true, pressedEnter: true, postScreen: afterEnterText ?? afterText };
  }
  return { ok: true, pressedEnter: false, postScreen: afterText };
}

// Gửi thông báo ra màn hình người dùng qua Herdr và phát chuông terminal dự phòng.
function notifyUser(title, message, io) {
  const r = io.herdr(['notification', 'show', title, '--body', message, '--sound', 'request']);
  io.bell();
  return r.ok;
}

// Chạy một chu kỳ kiểm tra cả builder và reviewer, trả mã 1 nếu có cảnh báo ở một trong hai bên.
async function watchTick(repo, task, opts, ctx, io = defaultWatchIo()) {
  const state = readState(repo, task);
  if (!state) {
    console.error(`Chưa có file trạng thái của ${task}.`);
    return { done: true, code: 1 };
  }
  if (['xong', 'dung'].includes(state.status)) {
    io.log(`${task} đã ở trạng thái ${state.status}. Dừng theo dõi.`);
    return { done: true, code: 0 };
  }

  // Đổi trạng thái nghĩa là vòng lặp đã tiến thêm một bước, nên xóa cờ nhắc và cảnh báo của trạng thái cũ.
  if (ctx.lastStatus !== null && ctx.lastStatus !== state.status) {
    ctx.lastBuilderSent = null;
    ctx.builderReminded = false;
    ctx.reviewerNudgedKey = null;
    ctx.lastUserAlert = null;
  }
  ctx.lastStatus = state.status;

  const at = io.now();
  const builder = state.builderPane ? agentStatus(state.builderPane, io.herdr) : 'mat';
  const reviewer = state.reviewerPane ? agentStatus(state.reviewerPane, io.herdr) : 'mat';
  const mtime = state.report && fs.existsSync(state.report) ? fs.statSync(state.report).mtimeMs : 0;

  const builderInspect = inspectPaneScreen(state.builderPane, ctx.prevBuilderFingerprint, opts.once, io.herdr);
  ctx.prevBuilderFingerprint = builderInspect.fingerprint;
  const builderScreen = builderInspect.screen;

  const reviewerInspect = inspectPaneScreen(state.reviewerPane, ctx.prevReviewerFingerprint, opts.once, io.herdr);
  ctx.prevReviewerFingerprint = reviewerInspect.fingerprint;
  const reviewerScreen = reviewerInspect.screen;

  // Khi reviewer hoạt động trở lại, xóa cờ đã nhắc và cảnh báo để lần treo sau vẫn phát hiện được.
  const reviewerActive = reviewer === 'working' || reviewerScreen.kind === 'busy' || reviewerScreen.changed;
  if (reviewerActive) {
    ctx.reviewerNudgedKey = null;
    ctx.lastUserAlert = null;
  }

  const stamp = new Date(at).toLocaleTimeString();
  const builderMsg = stuckMessage(state, builder, mtime, at, builderScreen);
  const wasRemindedBefore = ctx.builderReminded;
  const reviewerCannotPrompt = reviewer === 'blocked' || reviewer === 'mat' || reviewerScreen.kind === 'quota';

  let promptFailed = false;
  let builderAlerted = Boolean(builderMsg);
  let loggedAction = false;

  // Chỉ gửi tin NHẮC builder khi reviewer có thể nhận prompt; tránh gửi vào reviewer đang blocked hoặc hết quota.
  if (builderMsg && builderMsg !== ctx.lastBuilderSent && state.reviewerPane && !reviewerCannotPrompt) {
    const sent = await sendPromptWithSafeEnter(state.reviewerPane, builderMsg, `NHẮC ${task}:`, io);
    if (sent.ok) {
      ctx.lastBuilderSent = builderMsg;
      ctx.builderReminded = true;
      // Cập nhật mốc màn hình reviewer sau khi gửi tin, để lượt sau không nhầm chính tin NHẮC là hoạt động mới.
      if (sent.postScreen !== null) ctx.prevReviewerFingerprint = screenFingerprint(sent.postScreen);
      const enterNote = sent.pressedEnter ? ' (đã bấm Enter)' : '';
      io.log(`[${stamp}] Đã nhắc reviewer${enterNote}: ${builderMsg}`);
    } else {
      promptFailed = true;
      io.log(`[${stamp}] Không nhắc được reviewer: ${builderMsg}`);
    }
    loggedAction = true;
  } else if (!builderMsg) {
    ctx.lastBuilderSent = null;
    ctx.builderReminded = false;
  }

  const slowTestActive = state.status === 'dang-review' && hasActiveSlowTest(state.exchangeDir);
  const decision = reviewerStuckDecision(state, reviewer, {
    at,
    screen: reviewerScreen,
    builder,
    builderScreen,
    slowTestActive,
    builderReminded: wasRemindedBefore,
    promptFailed,
    alreadyNudged: ctx.reviewerNudgedKey !== null,
  });

  let reviewerAlerted = Boolean(decision);
  if (decision) {
    if (decision.action === 'nudge' && state.reviewerPane) {
      const sent = await sendPromptWithSafeEnter(state.reviewerPane, decision.message, `NHẮC REVIEWER ${task}:`, io);
      if (sent.ok) {
        ctx.reviewerNudgedKey = decision.key;
        // Ghi lại màn hình chứa tin NHẮC REVIEWER làm mốc mới, để lượt sau biết reviewer có thật sự in thêm hay không.
        if (sent.postScreen !== null) ctx.prevReviewerFingerprint = screenFingerprint(sent.postScreen);
        const enterNote = sent.pressedEnter ? ' (đã bấm Enter)' : '';
        io.log(`[${stamp}] Đã nhắc nhẹ reviewer${enterNote}: ${decision.message}`);
      } else {
        // Nhắc nhẹ thất bại thì nâng cấp lên báo người dùng ngay.
        const fallback = `Không gửi được tin nhắc nhẹ vào reviewer ${state.reviewerPane} ở trạng thái ${state.status}. Kiểm tra pane reviewer hoặc chạy /builder-loop ${task} tiếp.`;
        if (fallback !== ctx.lastUserAlert) {
          notifyUser(decision.title, fallback, io);
          ctx.lastUserAlert = fallback;
        }
        io.log(`[${stamp}] [CẢNH BÁO REVIEWER] ${fallback}`);
      }
      loggedAction = true;
    } else if (decision.message !== ctx.lastUserAlert) {
      notifyUser(decision.title, decision.message, io);
      ctx.lastUserAlert = decision.message;
      io.log(`[${stamp}] [CẢNH BÁO REVIEWER] ${decision.message}`);
      loggedAction = true;
    }
  } else if (!promptFailed) {
    ctx.lastUserAlert = null;
  }

  if (!loggedAction) {
    const bNote = builderScreen.kind ? `(${builderScreen.kind}${builderScreen.changed ? '+doi' : ''})` : '';
    const rNote = reviewerScreen.kind ? `(${reviewerScreen.kind}${reviewerScreen.changed ? '+doi' : ''})` : '';
    const tail = builderMsg || decision ? ' (đã cảnh báo, chờ phản hồi)' : '';
    io.log(`[${stamp}] status=${state.status}, builder=${builder}${bNote}, reviewer=${reviewer}${rNote}${tail}`);
  }

  return { done: false, code: builderAlerted || reviewerAlerted ? 1 : 0 };
}

function watchIntervalMs(every) {
  const minutes = every === undefined ? DEFAULT_WATCH_EVERY_MINUTES : Number(every);
  if (!Number.isFinite(minutes)) throw new UsageError('--every phải là số phút hợp lệ.');
  return Math.max(1, minutes) * 60_000;
}

async function cmdWatch(repo, opts, io = defaultWatchIo()) {
  const everyMs = watchIntervalMs(opts.every);
  const ctx = createWatchContext();
  for (;;) {
    const result = await watchTick(repo, opts.task, opts, ctx, io);
    if (result.done || opts.once) return result.code;
    await io.sleep(everyMs);
  }
}

// ---------- thống kê ----------

function spent(state, status) {
  let total = 0;
  state.events.forEach((e, i) => {
    if (e.status !== status) return;
    const end = state.events[i + 1] ? Date.parse(state.events[i + 1].at) : Date.now();
    total += end - Date.parse(e.at);
  });
  return total;
}

const minutes = (ms) => `${Math.round(ms / 60000)} phút`;

function cmdStats(repo, opts) {
  let states = allStates(repo);
  if (opts.task) states = states.filter((s) => s.task === opts.task);
  if (!states.length) {
    console.log('Chưa có dữ liệu thống kê.');
    return 1;
  }
  states.sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)));
  console.log('| Task | Trạng thái | Số lượt | Lỗi chặn theo lượt | Builder làm | Reviewer review |');
  console.log('|---|---|---|---|---|---|');
  const keys = new Map();
  let roundSum = 0;
  for (const s of states) {
    roundSum += s.history.length;
    for (const h of s.history) for (const k of h.keys) keys.set(k, (keys.get(k) ?? new Set()).add(s.task));
    const trend = s.history.map((h) => h.blocking).join(' -> ') || '-';
    console.log(`| ${s.task} | ${s.status} | ${s.history.length} | ${trend} | ${minutes(spent(s, 'cho-builder'))} | ${minutes(spent(s, 'dang-review'))} |`);
  }
  console.log(`\nSố task: ${states.length}. Trung bình ${(roundSum / states.length).toFixed(1)} lượt mỗi task.`);
  if (keys.size) {
    console.log('\nLoại lỗi gặp nhiều nhất (số task):');
    const top = [...keys.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, 10);
    for (const [k, t] of top) console.log(`  ${k}: ${t.size} (${[...t].join(', ')})`);
  }
  return 0;
}

// ---------- hàng đợi ----------

function cmdQueue(repo, opts) {
  const file = path.join(stateDir(repo), 'queue.json');
  let q = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { tasks: [], after: 'chỉ báo cáo' };
  const changed = opts.set.length > 0 || opts.after !== undefined || opts.next;
  if (opts.set.length) {
    const tasks = opts.set.flatMap(csv);
    const bad = tasks.find((t) => !TASK_NAME.test(t));
    if (bad) throw new UsageError(`Mã task không hợp lệ: ${bad}`);
    q = { tasks, after: opts.after ?? q.after, createdAt: now() };
  } else if (opts.after !== undefined) q.after = opts.after;
  const next = opts.next ? (q.tasks.shift() ?? null) : null;
  if (changed) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(q, null, 2) + '\n');
  }
  if (opts.next) {
    console.log(next ?? 'Hàng đợi trống.');
    return next ? 0 : 1;
  }
  console.log(`Hàng đợi: ${q.tasks.join(', ') || 'trống'}. Việc sau khi đạt: ${q.after}.`);
  return 0;
}

// ---------- main ----------

const COMMANDS = {
  snapshot: cmdSnapshot,
  diff: cmdDiff,
  cleanup: cmdCleanup,
  state: cmdState,
  round: cmdRound,
  handoff: cmdHandoff,
  footer: cmdFooter,
  watch: cmdWatch,
  stats: cmdStats,
  queue: cmdQueue,
};

async function main() {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const repo = git(path.resolve(opts.repo ?? '.'), ['rev-parse', '--show-toplevel']).trim();
    return await COMMANDS[opts.cmd](repo, opts);
  } catch (e) {
    console.error(e.message);
    if (e instanceof UsageError) console.error(USAGE);
    return 2;
  }
}

function isMain() {
  if (!process.argv[1]) return false;
  const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
  return real(process.argv[1]) === real(fileURLToPath(import.meta.url));
}

if (isMain()) process.exitCode = await main();

export {
  breaker,
  classifyScreen,
  cmdWatch,
  createWatchContext,
  hasActiveSlowTest,
  parseAgentStatus,
  reviewerStuckDecision,
  screenFingerprint,
  shouldPressEnter,
  stuckMessage,
  watchIntervalMs,
  watchTick,
};
