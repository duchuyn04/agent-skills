'use strict';

// Bộ kiểm thử cho thư mục bằng chứng trong repo và cơ chế ẩn trong .gitignore của builder-loop.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const CHECK_TASK_PATH = path.resolve(__dirname, '..', 'skills', 'builder-loop', 'scripts', 'check-task.mjs');
const LOOP_PATH = path.resolve(__dirname, '..', 'skills', 'builder-loop', 'scripts', 'loop.mjs');
const CHECK_TASK_URL = pathToFileURL(CHECK_TASK_PATH).href;

let checkMod;

test.before(async () => {
  checkMod = await import(CHECK_TASK_URL);
});

function makeTempRepo(files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'builder-loop-evidence-test-'));
  execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir, stdio: 'ignore' });
  fs.writeFileSync(path.join(dir, 'README.md'), '# temp repo\n');
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  execFileSync('git', ['add', '-A'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir, stdio: 'ignore' });
  return dir;
}

function runScript(scriptPath, args, cwd) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

// ---------- đường dẫn mặc định ----------

test('evidenceDir defaults to .builder-loop-evidence inside the repo', () => {
  const repo = makeTempRepo();
  const dir = checkMod.evidenceDir({}, repo, 'catalog', 'CAT-05');
  assert.equal(
    path.resolve(dir),
    path.resolve(repo, '.builder-loop-evidence', 'catalog', 'CAT-05'),
  );
});

// ---------- lệnh evidence & tự động ghi .gitignore ----------

test('check-task evidence creates .builder-loop-evidence inside repo and adds it to .gitignore', () => {
  const repo = makeTempRepo();
  const res = runScript(CHECK_TASK_PATH, ['evidence', '--task', 'CAT-05', '--module', 'catalog'], repo);
  assert.equal(res.status, 0, res.stderr);

  const expectedDir = path.resolve(repo, '.builder-loop-evidence', 'catalog', 'CAT-05');
  assert.equal(path.resolve(res.stdout.trim()), expectedDir);
  assert.equal(fs.existsSync(path.join(expectedDir, 'picture')), true);
  assert.equal(fs.existsSync(path.join(expectedDir, 'video')), true);

  const gitignore = fs.readFileSync(path.join(repo, '.gitignore'), 'utf8');
  assert.match(gitignore, /(^|\r?\n)\.builder-loop-evidence\/(\r?\n|$)/);

  // Ảnh/video bỏ vào thư mục bằng chứng phải không xuất hiện trong git status.
  fs.writeFileSync(path.join(expectedDir, 'picture', '01-home.png'), 'png');
  const status = execFileSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' });
  assert.doesNotMatch(status, /\.builder-loop-evidence/);
});

test('check-task evidence is idempotent and preserves existing .gitignore without trailing newline', () => {
  const repo = makeTempRepo({ '.gitignore': 'node_modules/' });
  const first = runScript(CHECK_TASK_PATH, ['evidence', '--task', 'CAT-05', '--module', 'catalog'], repo);
  assert.equal(first.status, 0, first.stderr);

  const second = runScript(CHECK_TASK_PATH, ['evidence', '--task', 'CAT-06', '--module', 'catalog'], repo);
  assert.equal(second.status, 0, second.stderr);

  const gitignore = fs.readFileSync(path.join(repo, '.gitignore'), 'utf8');
  assert.equal(gitignore, 'node_modules/\n.builder-loop-evidence/\n');
});

test('check-task evidence does not edit .gitignore when evidence dir is already ignored', () => {
  const repo = makeTempRepo({ '.gitignore': 'node_modules/\n.builder-loop-evidence\n' });
  const res = runScript(CHECK_TASK_PATH, ['evidence', '--task', 'CAT-05', '--module', 'catalog'], repo);
  assert.equal(res.status, 0, res.stderr);

  const gitignore = fs.readFileSync(path.join(repo, '.gitignore'), 'utf8');
  assert.equal(gitignore, 'node_modules/\n.builder-loop-evidence\n');
});

test('check-task evidence does not touch .gitignore when evidence.dir is outside the repo', () => {
  const externalRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'external-evidence-'));
  const profile = [
    '# Hồ sơ',
    '## Kiểm tự động',
    '```json',
    JSON.stringify({ evidence: { dir: externalRoot } }),
    '```',
  ].join('\n');
  const repo = makeTempRepo({ '.claude/builder-loop.md': profile });

  const res = runScript(CHECK_TASK_PATH, ['evidence', '--task', 'CAT-05', '--module', 'catalog'], repo);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(path.resolve(res.stdout.trim()), path.resolve(externalRoot, 'catalog', 'CAT-05'));
  assert.equal(fs.existsSync(path.join(repo, '.gitignore')), false);
});

test('check-task evidence adds custom repo-local evidence.dir to .gitignore', () => {
  const profile = [
    '# Hồ sơ',
    '## Kiểm tự động',
    '```json',
    JSON.stringify({ evidence: { dir: 'artifacts/evidence' } }),
    '```',
  ].join('\n');
  const repo = makeTempRepo({ '.claude/builder-loop.md': profile });

  const res = runScript(CHECK_TASK_PATH, ['evidence', '--task', 'CAT-05', '--module', 'catalog'], repo);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(
    path.resolve(res.stdout.trim()),
    path.resolve(repo, 'artifacts', 'evidence', 'catalog', 'CAT-05'),
  );
  const gitignore = fs.readFileSync(path.join(repo, '.gitignore'), 'utf8');
  assert.match(gitignore, /(^|\r?\n)artifacts\/evidence\/(\r?\n|$)/);
});

// ---------- check-task check bảo vệ không commit/push bằng chứng ----------

test('check-task check errors when repo-local evidence dir exists but is not ignored in .gitignore', () => {
  const repo = makeTempRepo();
  assert.equal(runScript(CHECK_TASK_PATH, ['start', '--task', 'CAT-05'], repo).status, 0);

  const picDir = path.join(repo, '.builder-loop-evidence', 'catalog', 'CAT-05', 'picture');
  fs.mkdirSync(picDir, { recursive: true });
  fs.writeFileSync(path.join(picDir, '01-home.png'), 'png');

  const res = runScript(CHECK_TASK_PATH, ['check', '--task', 'CAT-05', '--module', 'catalog'], repo);
  assert.equal(res.status, 1);
  assert.match(res.stdout, /\[LỖI\].*\.gitignore/);
});

test('check-task check errors when an evidence file is force-staged', () => {
  const repo = makeTempRepo({ '.gitignore': '.builder-loop-evidence/\n' });
  assert.equal(runScript(CHECK_TASK_PATH, ['start', '--task', 'CAT-05'], repo).status, 0);

  const picPath = path.join(repo, '.builder-loop-evidence', 'catalog', 'CAT-05', 'picture', '01-home.png');
  fs.mkdirSync(path.dirname(picPath), { recursive: true });
  fs.writeFileSync(picPath, 'png');
  execFileSync('git', ['add', '-f', picPath], { cwd: repo, stdio: 'ignore' });

  const res = runScript(CHECK_TASK_PATH, ['check', '--task', 'CAT-05', '--module', 'catalog'], repo);
  assert.equal(res.status, 1);
  assert.match(res.stdout, /\[LỖI\].*bằng chứng.*stage/i);
});

test('check-task check passes when repo-local evidence dir is ignored and not staged', () => {
  const repo = makeTempRepo({ '.gitignore': '.builder-loop-evidence/\n' });
  assert.equal(runScript(CHECK_TASK_PATH, ['start', '--task', 'CAT-05'], repo).status, 0);

  const taskDir = path.join(repo, '.builder-loop-evidence', 'catalog', 'CAT-05');
  fs.mkdirSync(path.join(taskDir, 'picture'), { recursive: true });
  fs.mkdirSync(path.join(taskDir, 'video'), { recursive: true });
  const pic = path.join(taskDir, 'picture', '01-home.png');
  const vid = path.join(taskDir, 'video', '01-flow.webm');
  fs.writeFileSync(pic, 'png');
  fs.writeFileSync(vid, 'webm');

  const report = path.join(os.tmpdir(), `report-${Date.now()}.md`);
  fs.writeFileSync(report, `Ảnh: \`${pic}\`\nVideo: \`${vid}\`\n`);

  const res = runScript(
    CHECK_TASK_PATH,
    ['check', '--task', 'CAT-05', '--module', 'catalog', '--report', report],
    repo,
  );
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /Kết quả: 0 LỖI/);
});

// ---------- loop.mjs handoff ----------

test('loop.mjs handoff creates repo-local evidence dir and ensures .gitignore entry', () => {
  const repo = makeTempRepo();
  const out = path.join(os.tmpdir(), `handoff-${Date.now()}.md`);
  const res = runScript(
    LOOP_PATH,
    ['handoff', '--task', 'CAT-05', '--module', 'catalog', '--out', out],
    repo,
  );
  assert.equal(res.status, 0, res.stdout + res.stderr);

  const gitignore = fs.readFileSync(path.join(repo, '.gitignore'), 'utf8');
  assert.match(gitignore, /(^|\r?\n)\.builder-loop-evidence\/(\r?\n|$)/);

  const handoff = fs.readFileSync(out, 'utf8');
  assert.match(handoff, /\.builder-loop-evidence\/catalog\/CAT-05/);
});

// ---------- phiên bản hóa thư mục bằng chứng (-v2, -v3...) ----------

test('check-task evidence reuses v1 folder when empty and allocates -v2, -v3 once media exists', () => {
  const repo = makeTempRepo();

  // Lần đầu: tạo CAT-05 (v1).
  const r1 = runScript(CHECK_TASK_PATH, ['evidence', '--task', 'CAT-05', '--module', 'catalog'], repo);
  assert.equal(r1.status, 0, r1.stderr);
  const v1Dir = path.resolve(repo, '.builder-loop-evidence', 'catalog', 'CAT-05');
  assert.equal(path.resolve(r1.stdout.trim()), v1Dir);

  // Thư mục v1 còn rỗng -> gọi lại vẫn dùng v1, không nhảy lên v2.
  const r1Again = runScript(CHECK_TASK_PATH, ['evidence', '--task', 'CAT-05', '--module', 'catalog'], repo);
  assert.equal(r1Again.status, 0, r1Again.stderr);
  assert.equal(path.resolve(r1Again.stdout.trim()), v1Dir);

  // Thêm file media vào v1 -> gọi evidence sẽ cấp CAT-05-v2 và giữ nguyên v1.
  fs.writeFileSync(path.join(v1Dir, 'picture', '01-home.png'), 'png-v1');
  const r2 = runScript(CHECK_TASK_PATH, ['evidence', '--task', 'CAT-05', '--module', 'catalog'], repo);
  assert.equal(r2.status, 0, r2.stderr);
  const v2Dir = path.resolve(repo, '.builder-loop-evidence', 'catalog', 'CAT-05-v2');
  assert.equal(path.resolve(r2.stdout.trim()), v2Dir);
  assert.equal(fs.existsSync(path.join(v2Dir, 'picture')), true);
  assert.equal(fs.existsSync(path.join(v2Dir, 'video')), true);
  assert.equal(fs.readFileSync(path.join(v1Dir, 'picture', '01-home.png'), 'utf8'), 'png-v1');

  // v2 còn rỗng -> gọi lại vẫn giữ v2.
  const r2Again = runScript(CHECK_TASK_PATH, ['evidence', '--task', 'CAT-05', '--module', 'catalog'], repo);
  assert.equal(r2Again.status, 0, r2Again.stderr);
  assert.equal(path.resolve(r2Again.stdout.trim()), v2Dir);

  // Thêm media vào v2 -> gọi evidence sẽ cấp CAT-05-v3.
  fs.writeFileSync(path.join(v2Dir, 'video', '01-flow.webm'), 'webm-v2');
  const r3 = runScript(CHECK_TASK_PATH, ['evidence', '--task', 'CAT-05', '--module', 'catalog'], repo);
  assert.equal(r3.status, 0, r3.stderr);
  const v3Dir = path.resolve(repo, '.builder-loop-evidence', 'catalog', 'CAT-05-v3');
  assert.equal(path.resolve(r3.stdout.trim()), v3Dir);
});

test('check-task check validates the latest versioned folder (-v2) without flagging v1 files as orphans', () => {
  const repo = makeTempRepo({ '.gitignore': '.builder-loop-evidence/\n' });
  const v1Dir = path.join(repo, '.builder-loop-evidence', 'catalog', 'CAT-05');
  fs.mkdirSync(path.join(v1Dir, 'picture'), { recursive: true });
  fs.mkdirSync(path.join(v1Dir, 'video'), { recursive: true });
  fs.writeFileSync(path.join(v1Dir, 'picture', '01-old.png'), 'old-png');
  fs.writeFileSync(path.join(v1Dir, 'video', '01-old.webm'), 'old-webm');

  assert.equal(runScript(CHECK_TASK_PATH, ['start', '--task', 'CAT-05'], repo).status, 0);

  // Tạo CAT-05-v2 và bỏ ảnh + video mới vào đó.
  const ev = runScript(CHECK_TASK_PATH, ['evidence', '--task', 'CAT-05', '--module', 'catalog'], repo);
  assert.equal(ev.status, 0, ev.stderr);
  const v2Dir = ev.stdout.trim();
  assert.match(v2Dir, /CAT-05-v2$/);

  const pic2 = path.join(v2Dir, 'picture', '01-fixed.png');
  const vid2 = path.join(v2Dir, 'video', '01-fixed.webm');
  fs.writeFileSync(pic2, 'new-png');
  fs.writeFileSync(vid2, 'new-webm');

  const report = path.join(os.tmpdir(), `report-v2-${Date.now()}.md`);
  fs.writeFileSync(report, `Ảnh: \`${pic2}\`\nVideo: \`${vid2}\`\n`);

  const res = runScript(
    CHECK_TASK_PATH,
    ['check', '--task', 'CAT-05', '--module', 'catalog', '--report', report],
    repo,
  );
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /Kết quả: 0 LỖI/);
  assert.doesNotMatch(res.stdout, /nằm ngoài thư mục/);
  assert.doesNotMatch(res.stdout, /01-old\.png/);
});

test('loop.mjs handoff reuses active evidenceDir on --force and allocates -v2 after task is xong', () => {
  const repo = makeTempRepo();
  const out = path.join(os.tmpdir(), `handoff-ver-${Date.now()}.md`);

  // Lần chạy 1: tạo v1 và lưu evidenceDir vào state.
  const h1 = runScript(LOOP_PATH, ['handoff', '--task', 'CAT-05', '--module', 'catalog', '--out', out], repo);
  assert.equal(h1.status, 0, h1.stderr);
  assert.match(fs.readFileSync(out, 'utf8'), /\.builder-loop-evidence\/catalog\/CAT-05`/);

  const v1Dir = path.join(repo, '.builder-loop-evidence', 'catalog', 'CAT-05');
  fs.writeFileSync(path.join(v1Dir, 'picture', '01-home.png'), 'png-v1');

  // Chạy lại handoff --force khi task vẫn đang mở (chuan-bi) -> giữ nguyên v1.
  const h1Force = runScript(
    LOOP_PATH,
    ['handoff', '--task', 'CAT-05', '--module', 'catalog', '--out', out, '--force'],
    repo,
  );
  assert.equal(h1Force.status, 0, h1Force.stderr);
  assert.match(fs.readFileSync(out, 'utf8'), /\.builder-loop-evidence\/catalog\/CAT-05`/);
  assert.doesNotMatch(fs.readFileSync(out, 'utf8'), /CAT-05-v2/);

  // Chốt task sang xong rồi mở lại handoff --force -> tự tăng lên CAT-05-v2.
  const doneRes = runScript(LOOP_PATH, ['state', '--task', 'CAT-05', '--set', 'status=xong'], repo);
  assert.equal(doneRes.status, 0, doneRes.stderr);

  const h2 = runScript(
    LOOP_PATH,
    ['handoff', '--task', 'CAT-05', '--module', 'catalog', '--out', out, '--force'],
    repo,
  );
  assert.equal(h2.status, 0, h2.stderr);
  assert.match(fs.readFileSync(out, 'utf8'), /\.builder-loop-evidence\/catalog\/CAT-05-v2`/);

  // State của task đã cập nhật evidenceDir sang CAT-05-v2.
  const st = runScript(LOOP_PATH, ['state', '--task', 'CAT-05'], repo);
  assert.equal(st.status, 0, st.stderr);
  const parsed = JSON.parse(st.stdout);
  assert.match(parsed.evidenceDir, /CAT-05-v2$/);
});
