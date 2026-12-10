#!/usr/bin/env node
// Hook kiểm soát cứng cho AI coding agent (chạy được trên Windows, macOS, Linux không cần jq).
// Hỗ trợ 3 chế độ: PostToolUse (Edit/Write), PreToolUse (Bash git commit), và CLI độc lập.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Danh sách phần mở rộng file văn bản cần kiểm tra dấu câu và secret.
const TEXT_EXTENSIONS = new Set([
  '.md', '.txt', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
  '.kt', '.kts', '.java', '.xml', '.json', '.yml', '.yaml', '.toml',
  '.sh', '.ps1', '.py', '.go', '.rs', '.rb', '.php', '.css', '.scss', '.html', '.sql', '.gradle'
]);

// Đường dẫn sinh tự động hoặc thư viện bên ngoài được bỏ qua để tránh báo nhầm.
const IGNORED_PATH_SEGMENTS = [
  'node_modules/',
  '.git/',
  'dist/',
  'build/',
  '.gradle/',
  'vendor/',
  'coverage/'
];

// Mẫu nhận diện secret cứng phổ biến; chỉ báo tên luật và vị trí, tuyệt đối không in giá trị khớp.
const SECRET_RULES = [
  { name: 'aws-access-key', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'github-token', pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/ },
  { name: 'private-key', pattern: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
  { name: 'anthropic-or-openai-key', pattern: /\bsk-(?:ant-)?[A-Za-z0-9_-]{24,}\b/ }
];

// Mẫu nhận diện file test của nhiều hệ sinh thái (JS/TS, Kotlin/Java, Python, Go).
const TEST_FILE_PATTERN = /(?:^|\/)(?:test_[^/]+|[^/]+(?:\.(?:test|spec)\.[^/]+|_test\.[^/]+|Test\.(?:kt|java)))$/;

// Mẫu chặn dòng ghi công AI trong lệnh git commit theo house rules.
const AI_ATTRIBUTION_PATTERN = /Co-Authored-By:\s*(?:Claude|.*noreply@anthropic\.com)|Generated with \[?Claude Code/i;

// Mẫu phát hiện cờ bỏ qua hook pre-commit.
const NO_VERIFY_PATTERN = /(?:^|\s)(?:--no-verify|-n)(?=\s|$)/;

// Mẫu kiểm tra dấu gạch dài U+2013 và U+2014.
const LONG_DASH_PATTERN = /[\u2013\u2014]/;

// Chuẩn hóa đường dẫn sang dấu gạch chéo xuôi để so khớp nhất quán trên Windows và POSIX.
export function normalizePath(filePath) {
  return String(filePath || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

// Xác định file có phải dạng văn bản cần kiểm tra hay không.
export function isCheckableTextFile(filePath) {
  const normalized = normalizePath(filePath);
  if (!normalized) return false;
  if (IGNORED_PATH_SEGMENTS.some((seg) => normalized.includes(seg))) return false;
  const ext = path.extname(normalized).toLowerCase();
  return TEXT_EXTENSIONS.has(ext);
}

// Kiểm tra xem file có phải là file test hay không để chặn xóa test âm thầm.
export function isTestFile(filePath) {
  return TEST_FILE_PATTERN.test(normalizePath(filePath));
}

// Kiểm tra nội dung văn bản (toàn file hoặc các dòng mới thêm) cho dấu gạch dài và secret.
export function scanLines(lines, filePath, options = {}) {
  const allowDashes = Boolean(options.allowDashes);
  const violations = [];
  const label = normalizePath(filePath);

  for (const item of lines) {
    const lineNo = item.line;
    const text = item.text;

    // Kiểm tra secret trước vì lộ khóa bảo mật là rủi ro nghiêm trọng nhất.
    for (const rule of SECRET_RULES) {
      if (rule.pattern.test(text)) {
        violations.push({
          rule: `hardcoded-secret:${rule.name}`,
          where: `${label}:${lineNo}`,
          message: `Phát hiện chuỗi giống secret (${rule.name}) tại ${label}:${lineNo}. Xóa khỏi mã nguồn và dùng biến môi trường hoặc Keystore.`
        });
      }
    }

    // Kiểm tra dấu gạch dài em dash / en dash trừ khi repo chủ động tắt bằng HARNESS_ALLOW_DASHES=1.
    if (!allowDashes && LONG_DASH_PATTERN.test(text)) {
      violations.push({
        rule: 'forbidden-long-dash',
        where: `${label}:${lineNo}`,
        message: `Phát hiện dấu gạch dài (U+2013 hoặc U+2014) tại ${label}:${lineNo}. Đổi sang dấu gạch nối ASCII (-), dấu phẩy hoặc dấu hai chấm.`
      });
    }
  }

  return violations;
}

// Quét trực tiếp một file trên ổ đĩa (dùng cho PostToolUse Edit/Write và cờ --check-file).
export function checkFileOnDisk(filePath, options = {}) {
  if (!isCheckableTextFile(filePath)) return [];
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  // Bỏ qua file chứa ký tự null vì đó là dữ liệu nhị phân.
  if (raw.includes('\u0000')) return [];
  const lines = raw.split(/\r?\n/).map((text, idx) => ({ line: idx + 1, text }));
  return scanLines(lines, filePath, options);
}

// Kiểm tra lệnh Bash trước khi chạy để chặn cờ --no-verify và dòng ghi công AI trong commit.
export function checkCommitCommand(command, options = {}) {
  const violations = [];
  const cmd = String(command || '');
  // Chỉ kiểm tra khi lệnh thực sự gọi git commit.
  if (!/\bgit(?:\.exe)?\s+commit\b/i.test(cmd)) return violations;

  // Chặn --no-verify để agent không tự vượt rào pre-commit hook.
  if (!options.allowNoVerify && NO_VERIFY_PATTERN.test(cmd)) {
    violations.push({
      rule: 'commit-no-verify',
      where: 'git commit',
      message: 'Không dùng --no-verify hoặc -n khi commit. Sửa lỗi hook thay vì bỏ qua kiểm tra.'
    });
  }

  // Chặn dòng ghi công AI trong thông điệp commit theo quy tắc chung.
  if (AI_ATTRIBUTION_PATTERN.test(cmd)) {
    violations.push({
      rule: 'ai-attribution-in-commit',
      where: 'git commit',
      message: 'Không thêm dòng ghi công AI (Co-Authored-By: Claude hoặc Generated with Claude Code) vào commit message.'
    });
  }

  // Chặn dấu gạch dài ngay trong câu lệnh git commit -m.
  if (!options.allowDashes && LONG_DASH_PATTERN.test(cmd)) {
    violations.push({
      rule: 'forbidden-long-dash-in-commit',
      where: 'git commit',
      message: 'Commit message chứa dấu gạch dài (U+2013 hoặc U+2014). Đổi sang dấu phẩy, dấu hai chấm hoặc dấu gạch nối ASCII (-).'
    });
  }

  return violations;
}

// Phân tích git diff --cached để tìm các dòng mới thêm và các file test bị xóa.
export function parseStagedDiff(diffText) {
  const addedByFile = new Map();
  const deletedFiles = [];
  let currentFile = '';
  let oldFile = '';
  let inHeader = false;
  let newLine = 0;

  for (const line of String(diffText || '').split(/\r?\n/)) {
    if (line.startsWith('diff --git ')) {
      inHeader = true;
      continue;
    }
    if (line.startsWith('@@')) {
      inHeader = false;
      const match = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(line);
      if (match) newLine = Number(match[1]);
      continue;
    }
    if (inHeader) {
      if (line.startsWith('--- ')) oldFile = line.slice(4).replace(/^a\//, '').trim();
      else if (line.startsWith('+++ ')) {
        const nextFile = line.slice(4).replace(/^b\//, '').trim();
        if (nextFile === '/dev/null') {
          deletedFiles.push(oldFile);
          currentFile = oldFile;
        } else {
          currentFile = nextFile;
        }
      }
      continue;
    }
    if (line.startsWith('+')) {
      if (!addedByFile.has(currentFile)) addedByFile.set(currentFile, []);
      addedByFile.get(currentFile).push({ line: newLine++, text: line.slice(1) });
    } else if (line.startsWith(' ')) {
      newLine++;
    }
  }

  return { addedByFile, deletedFiles };
}

// Chạy git một cách an toàn; trả null khi không nằm trong git repo hoặc lệnh lỗi.
function runGit(args, cwd) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch {
    return null;
  }
}

// Kiểm tra toàn bộ thay đổi đang staged trong git (dùng cho PreToolUse git commit và --check-staged).
export function checkStagedChanges(cwd, options = {}) {
  const diffText = runGit(['diff', '--cached', '--unified=0', '--'], cwd);
  if (diffText === null) return [];

  const { addedByFile, deletedFiles } = parseStagedDiff(diffText);
  const violations = [];

  // Chặn xóa file test mà không nêu lý do rõ ràng trong commit hoặc bật cờ cho phép.
  for (const deleted of deletedFiles) {
    if (isTestFile(deleted) && !options.allowDeleteTests) {
      violations.push({
        rule: 'deleted-test-file',
        where: deleted,
        message: `Phát hiện file test bị xóa trong staged diff: ${deleted}. Khôi phục test hoặc nêu lý do được duyệt trước khi xóa.`
      });
    }
  }

  // Quét từng dòng mới thêm của các file văn bản đang staged.
  for (const [filePath, lines] of addedByFile.entries()) {
    if (!isCheckableTextFile(filePath)) continue;
    violations.push(...scanLines(lines, filePath, options));
  }

  return violations;
}

// Xử lý payload JSON từ stdin của hook (Claude Code PreToolUse / PostToolUse).
export function evaluateHookPayload(payload, cwd, env = process.env) {
  const options = {
    allowDashes: env.HARNESS_ALLOW_DASHES === '1',
    allowNoVerify: env.HARNESS_ALLOW_NO_VERIFY === '1',
    allowDeleteTests: env.HARNESS_ALLOW_DELETE_TESTS === '1'
  };

  const toolName = String(payload?.tool_name || '');
  const toolInput = payload?.tool_input || {};

  // Kiểm tra file vừa tạo hoặc sửa trong PostToolUse của Edit/Write.
  if (toolName === 'Edit' || toolName === 'Write') {
    const filePath = toolInput.file_path || toolInput.path || '';
    if (!filePath) return [];
    const resolved = path.isAbsolute(filePath) ? filePath : path.resolve(cwd, filePath);
    return checkFileOnDisk(resolved, options);
  }

  // Kiểm tra lệnh git commit và nội dung đang staged trong PreToolUse của Bash.
  if (toolName === 'Bash') {
    const command = toolInput.command || '';
    const cmdViolations = checkCommitCommand(command, options);
    const stagedViolations = /\bgit(?:\.exe)?\s+commit\b/i.test(command)
      ? checkStagedChanges(cwd, options)
      : [];
    return [...cmdViolations, ...stagedViolations];
  }

  return [];
}

// Điểm vào CLI: chạy theo cờ --check-file, --check-staged, hoặc đọc JSON hook từ stdin.
function main() {
  const args = process.argv.slice(2);
  const cwd = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const options = {
    allowDashes: process.env.HARNESS_ALLOW_DASHES === '1',
    allowNoVerify: process.env.HARNESS_ALLOW_NO_VERIFY === '1',
    allowDeleteTests: process.env.HARNESS_ALLOW_DELETE_TESTS === '1'
  };

  let violations = [];

  if (args.includes('--check-staged')) {
    violations = checkStagedChanges(cwd, options);
  } else {
    const fileFlagIndex = args.indexOf('--check-file');
    if (fileFlagIndex > -1 && args[fileFlagIndex + 1]) {
      const target = path.resolve(cwd, args[fileFlagIndex + 1]);
      violations = checkFileOnDisk(target, options);
    } else {
      // Đọc payload JSON từ stdin; nếu stdin rỗng hoặc sai JSON thì cảnh báo và thoát 0 để tránh treo phiên.
      let raw = '';
      if (!process.stdin.isTTY) {
        raw = fs.readFileSync(0, 'utf8');
      }
      if (raw.trim()) {
        try {
          const payload = JSON.parse(raw);
          violations = evaluateHookPayload(payload, cwd, process.env);
        } catch {
          console.error('harness-guard: không đọc được JSON đầu vào, bỏ qua lượt này.');
          process.exit(0);
        }
      }
    }
  }

  if (violations.length > 0) {
    console.error('harness-guard phát hiện vi phạm cần sửa trước khi tiếp tục:');
    for (const v of violations) {
      console.error(`  - [${v.rule}] ${v.message}`);
    }
    // Mã thoát 2 báo cho Claude Code chặn hành động và trả phản hồi để agent tự sửa.
    process.exit(2);
  }

  process.exit(0);
}

// Chỉ chạy main() khi gọi trực tiếp bằng node, không chạy khi được import trong file test.
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  main();
}
