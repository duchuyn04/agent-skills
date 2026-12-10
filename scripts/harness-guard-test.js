'use strict';

// Bộ kiểm thử cho hooks/harness-guard.mjs (chạy trên Linux, macOS, Windows).
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOOK_PATH = path.resolve(__dirname, '..', 'hooks', 'harness-guard.mjs');

// Tạo thư mục tạm sạch cho từng ca kiểm thử để tránh ảnh hưởng lẫn nhau.
function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'harness-guard-test-'));
}

// Chạy script hook với tham số, stdin và biến môi trường tùy chọn.
function runHook(args, { cwd, input = '', env = {} } = {}) {
  return spawnSync(process.execPath, [HOOK_PATH, ...args], {
    cwd,
    input,
    encoding: 'utf8',
    env: { ...process.env, ...env }
  });
}

// Khởi tạo git repo tạm để kiểm tra các ca staged diff và xóa file test.
function initGitRepo(dir) {
  execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: dir, stdio: 'ignore' });
}

test('passes on a clean edited file in PostToolUse mode', () => {
  const dir = makeTempDir();
  const file = path.join(dir, 'notes.md');
  fs.writeFileSync(file, '# Notes\n\nPlain ASCII hyphen - and colon: clean.\n', 'utf8');

  const payload = JSON.stringify({ tool_name: 'Write', tool_input: { file_path: file } });
  const res = runHook([], { cwd: dir, input: payload });

  assert.equal(res.status, 0, res.stderr);
});

test('blocks em dash and en dash on PostToolUse Edit/Write unless opted out', () => {
  const dir = makeTempDir();
  const file = path.join(dir, 'spec.md');
  fs.writeFileSync(file, 'Line with em dash \u2014 here.\n', 'utf8');

  const payload = JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: file } });
  const blocked = runHook([], { cwd: dir, input: payload });
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /forbidden-long-dash/);

  // Xác nhận cờ HARNESS_ALLOW_DASHES=1 cho phép tắt kiểm tra dấu gạch dài khi dự án cần.
  const allowed = runHook([], { cwd: dir, input: payload, env: { HARNESS_ALLOW_DASHES: '1' } });
  assert.equal(allowed.status, 0, allowed.stderr);
});

test('blocks hardcoded secret and never prints the secret value in stderr', () => {
  const dir = makeTempDir();
  const file = path.join(dir, 'config.kt');
  // Ghép động chuỗi giả lập khóa AWS để tránh bản thân file test chứa khóa thật.
  const fakeKey = 'AKIA' + '1234567890ABCDEF';
  fs.writeFileSync(file, `val awsKey = "${fakeKey}"\n`, 'utf8');

  const res = runHook(['--check-file', file], { cwd: dir });
  assert.equal(res.status, 2);
  assert.match(res.stderr, /hardcoded-secret:aws-access-key/);
  assert.doesNotMatch(res.stderr, new RegExp(fakeKey));
});

test('blocks git commit with --no-verify or AI attribution in PreToolUse Bash', () => {
  const dir = makeTempDir();

  const noVerifyPayload = JSON.stringify({
    tool_name: 'Bash',
    tool_input: { command: 'git commit --no-verify -m "fix: quick"' }
  });
  const res1 = runHook([], { cwd: dir, input: noVerifyPayload });
  assert.equal(res1.status, 2);
  assert.match(res1.stderr, /commit-no-verify/);

  const attributionPayload = JSON.stringify({
    tool_name: 'Bash',
    tool_input: { command: 'git commit -m "feat: add screen\n\nCo-Authored-By: Claude <noreply@anthropic.com>"' }
  });
  const res2 = runHook([], { cwd: dir, input: attributionPayload });
  assert.equal(res2.status, 2);
  assert.match(res2.stderr, /ai-attribution-in-commit/);
});

test('blocks staged deletion of Kotlin or JS test files', () => {
  const dir = makeTempDir();
  initGitRepo(dir);
  const testFile = path.join(dir, 'ProfileViewModelTest.kt');
  fs.writeFileSync(testFile, 'class ProfileViewModelTest {}\n', 'utf8');
  execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir, stdio: 'ignore' });

  // Xóa file test và stage thay đổi để kiểm tra hook chặn xóa test âm thầm.
  fs.unlinkSync(testFile);
  execFileSync('git', ['add', '-u'], { cwd: dir, stdio: 'ignore' });

  const blocked = runHook(['--check-staged'], { cwd: dir });
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /deleted-test-file/);
  assert.match(blocked.stderr, /ProfileViewModelTest\.kt/);

  // Xác nhận cờ HARNESS_ALLOW_DELETE_TESTS=1 cho phép khi có chủ đích xóa test.
  const allowed = runHook(['--check-staged'], { cwd: dir, env: { HARNESS_ALLOW_DELETE_TESTS: '1' } });
  assert.equal(allowed.status, 0, allowed.stderr);
});

test('handles malformed stdin JSON safely without blocking unrelated tools', () => {
  const dir = makeTempDir();
  const res = runHook([], { cwd: dir, input: '{not-valid-json' });
  assert.equal(res.status, 0);
});
