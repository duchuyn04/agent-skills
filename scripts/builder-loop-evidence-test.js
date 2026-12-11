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
