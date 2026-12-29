'use strict';

// Bộ kiểm thử cho cơ chế theo dõi builder và reviewer bị treo trong skills/builder-loop/scripts/loop.mjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const LOOP_MODULE_URL = pathToFileURL(
  path.resolve(__dirname, '..', 'skills', 'builder-loop', 'scripts', 'loop.mjs'),
).href;

let loopMod;

// Nạp module ESM một lần trước khi chạy các ca kiểm thử.
test.before(async () => {
  loopMod = await import(LOOP_MODULE_URL);
});

const FIVE_MIN_MS = 5 * 60_000;
const ONE_MIN_MS = 60_000;

// Tạo trạng thái task tối giản với mốc thời gian đổi status kiểm soát được.
function makeState(overrides = {}) {
  const at = overrides.statusAt ?? new Date(1_700_000_000_000).toISOString();
  const status = overrides.status ?? 'dang-review';
  return {
    task: 'CAT-05',
    status,
    builderPane: 'w1:p2',
    reviewerPane: 'w1:p1',
    exchangeDir: overrides.exchangeDir ?? '',
    report: overrides.report ?? '',
    events: [{ at, status }],
    history: [],
    ...overrides,
  };
}

// Tạo git repo tạm kèm file trạng thái .git/builder-loop/<task>.json để thử watchTick.
function makeTempRepoWithState(state) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'builder-loop-watch-test-'));
  execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
  const stateDir = path.join(dir, '.git', 'builder-loop');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(path.join(stateDir, `${state.task}.json`), JSON.stringify(state, null, 2));
  return dir;
}

// ---------- hasActiveSlowTest ----------

test('hasActiveSlowTest returns true when a *-start.txt has no matching *-exit.txt', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slow-test-check-'));
  fs.writeFileSync(path.join(dir, 'cat05-full-start.txt'), '2026-12-10 15:00:00\n');

  assert.equal(loopMod.hasActiveSlowTest(dir), true);
});

test('hasActiveSlowTest returns false when every *-start.txt has a matching *-exit.txt', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slow-test-done-'));
  fs.writeFileSync(path.join(dir, 'cat05-full-start.txt'), '2026-12-10 15:00:00\n');
  fs.writeFileSync(path.join(dir, 'cat05-full-exit.txt'), 'EXIT=0\n');

  assert.equal(loopMod.hasActiveSlowTest(dir), false);
  assert.equal(loopMod.hasActiveSlowTest(''), false);
  assert.equal(loopMod.hasActiveSlowTest(path.join(dir, 'missing-dir')), false);
});

// ---------- screenFingerprint ----------

test('screenFingerprint strips status footer even when it sits above a shortcut line (Codex layout)', () => {
  const tick1 = [
    'Done writing report at 9:40:52 AM.',
    'GPT-6.1 Terra (Medium)  $--  ctx 18%  5h 22% reset 4h12m  7d 9% reset 6d23h',
    '← for agents · ? for shortcuts',
    '',
  ].join('\n');
  const tick2 = [
    'Done writing report at 9:40:52 AM.',
    'GPT-6.1 Terra (Medium)  $--  ctx 18%  5h 22% reset 4h07m  7d 9% reset 6d23h',
    '← for agents · ? for shortcuts',
    '',
  ].join('\n');

  assert.equal(loopMod.screenFingerprint(tick1), loopMod.screenFingerprint(tick2));
  assert.doesNotMatch(loopMod.screenFingerprint(tick1), /reset 4h12m/);
});

test('screenFingerprint strips wrapped multi-line status footers and single-line status footers', () => {
  const wrapped1 = [
    'All checks passed.',
    'GPT-6.1 Terra (Medium)  $--  ctx ████░░ 42%',
    '5h 22% reset 4h12m  7d 9% reset 6d23h',
    '← for agents · ? for shortcuts',
  ].join('\n');
  const wrapped2 = [
    'All checks passed.',
    'GPT-6.1 Terra (Medium)  $--  ctx ████░░ 42%',
    '5h 22% reset 4h07m  7d 9% reset 6d23h',
    '← for agents · ? for shortcuts',
  ].join('\n');
  assert.equal(loopMod.screenFingerprint(wrapped1), loopMod.screenFingerprint(wrapped2));

  const single1 = 'Done.\nOpus 4.6 | ctx 42% | 5h 12% | 7d 5%\n';
  const single2 = 'Done.\nOpus 4.6 | ctx 43% | 5h 13% | 7d 5%\n';
  assert.equal(loopMod.screenFingerprint(single1), 'Done.');
  assert.equal(loopMod.screenFingerprint(single1), loopMod.screenFingerprint(single2));
});

test('screenFingerprint preserves real output mentioning ctx and preserves quota error lines', () => {
  const prose1 = 'Updated ctx handler for auth\n← for agents · ? for shortcuts\n';
  const prose2 = 'Updated ctx handler for billing\n← for agents · ? for shortcuts\n';
  assert.notEqual(loopMod.screenFingerprint(prose1), loopMod.screenFingerprint(prose2));

  const quotaScreen = [
    'Rate limit exceeded, resets in 5m',
    'GPT-6.1 Terra (Medium)  $--  ctx 18%  5h 100% reset 4h07m',
    '← for agents · ? for shortcuts',
  ].join('\n');
  assert.equal(loopMod.classifyScreen(quotaScreen).kind, 'quota');
});

// ---------- shouldPressEnter ----------

test('shouldPressEnter returns true only when the sent prefix sits at the bottom and agent is not busy', () => {
  const stuckScreen = 'Some output\n> NHẮC CAT-05: builder đã dừng\n';
  assert.equal(loopMod.shouldPressEnter(stuckScreen, 'NHẮC CAT-05:', 'idle'), true);

  // Vẫn nhận đúng tiền tố khi bên dưới ô nhập có 2 dòng chân trang Codex.
  const codexStuckScreen = [
    'Some output',
    '> NHẮC CAT-05: builder đã dừng',
    'GPT-6.1 Terra (Medium)  $--  ctx 18%  5h 22% reset 4h07m  7d 9% reset 6d23h',
    '← for agents · ? for shortcuts',
  ].join('\n');
  assert.equal(loopMod.shouldPressEnter(codexStuckScreen, 'NHẮC CAT-05:', 'idle'), true);

  // Không bấm Enter khi agent đang chạy hoặc màn hình có spinner.
  assert.equal(loopMod.shouldPressEnter(stuckScreen, 'NHẮC CAT-05:', 'working'), false);
  assert.equal(loopMod.shouldPressEnter('⠋ Working\n> NHẮC CAT-05: builder', 'NHẮC CAT-05:', 'idle'), false);

  // Không bấm Enter khi ô nhập chỉ có chữ gợi ý khác, không chứa tiền tố tin đã gửi.
  const ghostScreen = 'Done.\n> Try asking me to refactor tests\n';
  assert.equal(loopMod.shouldPressEnter(ghostScreen, 'NHẮC CAT-05:', 'idle'), false);
});

// ---------- reviewerStuckDecision ----------

test('reviewerStuckDecision ignores cho-nguoi-dung, xong, dung and grace period', () => {
  const baseMs = 1_700_000_000_000;
  const staticQuiet = { kind: 'quiet', changed: false };

  for (const status of ['cho-nguoi-dung', 'xong', 'dung']) {
    const state = makeState({ status, statusAt: new Date(baseMs).toISOString() });
    assert.equal(
      loopMod.reviewerStuckDecision(state, 'idle', { at: baseMs + FIVE_MIN_MS, screen: staticQuiet }),
      null,
    );
  }

  // Chưa quá GRACE_MS (2 phút) thì chưa báo treo.
  const fresh = makeState({ status: 'dang-review', statusAt: new Date(baseMs).toISOString() });
  assert.equal(
    loopMod.reviewerStuckDecision(fresh, 'idle', { at: baseMs + ONE_MIN_MS, screen: staticQuiet }),
    null,
  );
});

test('reviewerStuckDecision notifies user immediately for blocked, mat, or quota in active states', () => {
  const baseMs = 1_700_000_000_000;
  const nowMs = baseMs + FIVE_MIN_MS;

  for (const status of ['chuan-bi', 'dang-review', 'commit', 'cho-builder']) {
    const state = makeState({ status, statusAt: new Date(baseMs).toISOString() });

    const blocked = loopMod.reviewerStuckDecision(state, 'blocked', {
      at: nowMs,
      screen: { kind: 'quiet', changed: false },
    });
    assert.equal(blocked?.action, 'notify');
    assert.match(blocked.message, /blocked/i);

    const missing = loopMod.reviewerStuckDecision(state, 'mat', {
      at: nowMs,
      screen: { kind: 'quiet', changed: false },
    });
    assert.equal(missing?.action, 'notify');
    assert.match(missing.message, /tiếp/);

    const quota = loopMod.reviewerStuckDecision(state, 'idle', {
      at: nowMs,
      screen: { kind: 'quota', changed: false, detail: 'usage limit reached' },
    });
    assert.equal(quota?.action, 'notify');
    assert.match(quota.message, /hạn mức|quota/i);
  }
});

test('reviewerStuckDecision returns null when reviewer is working, busy, or screen changed', () => {
  const baseMs = 1_700_000_000_000;
  const nowMs = baseMs + FIVE_MIN_MS;
  const state = makeState({ status: 'dang-review', statusAt: new Date(baseMs).toISOString() });

  assert.equal(
    loopMod.reviewerStuckDecision(state, 'working', { at: nowMs, screen: { kind: 'quiet', changed: false } }),
    null,
  );
  assert.equal(
    loopMod.reviewerStuckDecision(state, 'idle', { at: nowMs, screen: { kind: 'busy', changed: false } }),
    null,
  );
  assert.equal(
    loopMod.reviewerStuckDecision(state, 'idle', { at: nowMs, screen: { kind: 'quiet', changed: true } }),
    null,
  );
});

test('reviewerStuckDecision nudges once then notifies user in chuan-bi and dang-review', () => {
  const baseMs = 1_700_000_000_000;
  const nowMs = baseMs + FIVE_MIN_MS;
  const staticQuiet = { kind: 'quiet', changed: false };

  for (const status of ['chuan-bi', 'dang-review']) {
    const state = makeState({ status, statusAt: new Date(baseMs).toISOString() });

    const first = loopMod.reviewerStuckDecision(state, 'idle', {
      at: nowMs,
      screen: staticQuiet,
      alreadyNudged: false,
    });
    assert.equal(first?.action, 'nudge');
    assert.match(first.message, /^NHẮC REVIEWER CAT-05:/);

    const second = loopMod.reviewerStuckDecision(state, 'done', {
      at: nowMs,
      screen: staticQuiet,
      alreadyNudged: true,
    });
    assert.equal(second?.action, 'notify');
    assert.match(second.message, new RegExp(status));
  }
});

test('reviewerStuckDecision does not flag dang-review when slow test is active', () => {
  const baseMs = 1_700_000_000_000;
  const state = makeState({ status: 'dang-review', statusAt: new Date(baseMs).toISOString() });

  assert.equal(
    loopMod.reviewerStuckDecision(state, 'idle', {
      at: baseMs + FIVE_MIN_MS,
      screen: { kind: 'quiet', changed: false },
      slowTestActive: true,
    }),
    null,
  );
});

test('reviewerStuckDecision in commit waits while builder works and flags when builder is also idle', () => {
  const baseMs = 1_700_000_000_000;
  const nowMs = baseMs + FIVE_MIN_MS;
  const state = makeState({ status: 'commit', statusAt: new Date(baseMs).toISOString() });
  const staticQuiet = { kind: 'quiet', changed: false };

  // Builder đang làm commit nên reviewer chờ là bình thường.
  assert.equal(
    loopMod.reviewerStuckDecision(state, 'idle', {
      at: nowMs,
      screen: staticQuiet,
      builder: 'working',
      builderScreen: staticQuiet,
    }),
    null,
  );
  assert.equal(
    loopMod.reviewerStuckDecision(state, 'idle', {
      at: nowMs,
      screen: staticQuiet,
      builder: 'idle',
      builderScreen: { kind: 'busy', changed: false },
    }),
    null,
  );

  // Cả builder lẫn reviewer đều dừng tĩnh ở commit: nhắc reviewer trước.
  const stuck = loopMod.reviewerStuckDecision(state, 'idle', {
    at: nowMs,
    screen: staticQuiet,
    builder: 'idle',
    builderScreen: staticQuiet,
  });
  assert.equal(stuck?.action, 'nudge');
});

test('reviewerStuckDecision in cho-builder only flags idle reviewer after NHẮC was sent or failed', () => {
  const baseMs = 1_700_000_000_000;
  const nowMs = baseMs + FIVE_MIN_MS;
  const state = makeState({ status: 'cho-builder', statusAt: new Date(baseMs).toISOString() });
  const staticQuiet = { kind: 'quiet', changed: false };

  // Chưa từng nhắc reviewer thì reviewer ngồi chờ builder là bình thường.
  assert.equal(
    loopMod.reviewerStuckDecision(state, 'idle', {
      at: nowMs,
      screen: staticQuiet,
      builderReminded: false,
    }),
    null,
  );

  // Đã gửi NHẮC ở chu kỳ trước mà reviewer vẫn tĩnh ở cho-builder: báo người dùng.
  const ignored = loopMod.reviewerStuckDecision(state, 'idle', {
    at: nowMs,
    screen: staticQuiet,
    builderReminded: true,
  });
  assert.equal(ignored?.action, 'notify');
  assert.match(ignored.message, /NHẮC/);

  // Gửi NHẮC thất bại: báo người dùng ngay cả trong grace period.
  const failed = loopMod.reviewerStuckDecision(state, 'idle', {
    at: baseMs + 10_000,
    screen: staticQuiet,
    promptFailed: true,
  });
  assert.equal(failed?.action, 'notify');
});

// ---------- watchTick integration (fake herdr) ----------

test('watchTick nudges static reviewer on tick 2, presses Enter when stuck in input, and notifies user on tick 3', async () => {
  const baseMs = 1_700_000_000_000;
  const state = makeState({ status: 'dang-review', statusAt: new Date(baseMs).toISOString() });
  const repo = makeTempRepoWithState(state);

  const calls = [];
  let promptSent = false;
  let bellCount = 0;

  // Giả lập herdr: reviewer đứng yên ở trạng thái idle, và sau khi nhận prompt thì dòng NHẮC REVIEWER nằm kẹt ở ô nhập.
  const io = {
    now: () => baseMs + FIVE_MIN_MS,
    sleep: async () => {},
    log: () => {},
    bell: () => {
      bellCount++;
    },
    herdr: (args) => {
      calls.push(args);
      if (args[0] === 'agent' && args[1] === 'get') {
        return { ok: true, out: JSON.stringify({ agent_status: 'idle' }) };
      }
      if (args[0] === 'pane' && args[1] === 'read') {
        if (args[2] === 'w1:p1' && promptSent) {
          promptSent = false;
          return { ok: true, out: 'Reviewing...\n> NHẮC REVIEWER CAT-05: trạng thái đang là dang-review\n' };
        }
        return { ok: true, out: 'Idle screen unchanged\n' };
      }
      if (args[0] === 'agent' && args[1] === 'prompt') {
        promptSent = true;
        return { ok: true, out: '' };
      }
      return { ok: true, out: '' };
    },
  };

  const ctx = loopMod.createWatchContext();

  // Lượt 1: chưa có mốc màn hình cũ nên coi là đang đổi, không nhắc.
  const r1 = await loopMod.watchTick(repo, 'CAT-05', { once: false }, ctx, io);
  assert.equal(r1.code, 0);
  assert.equal(calls.filter((c) => c[0] === 'agent' && c[1] === 'prompt').length, 0);

  // Lượt 2: màn hình reviewer không đổi -> gửi NHẮC REVIEWER và tự bấm Enter vì thấy tiền tố ở ô nhập.
  const r2 = await loopMod.watchTick(repo, 'CAT-05', { once: false }, ctx, io);
  assert.equal(r2.code, 1);
  assert.equal(calls.filter((c) => c[0] === 'agent' && c[1] === 'prompt' && c[2] === 'w1:p1').length, 1);
  assert.equal(calls.filter((c) => c[0] === 'agent' && c[1] === 'send-keys' && c[3] === 'Enter').length, 1);
  assert.equal(calls.filter((c) => c[0] === 'notification' && c[1] === 'show').length, 0);

  // Lượt 3: đã nhắc 1 lần nhưng reviewer vẫn đứng yên -> báo người dùng qua herdr notification show.
  const r3 = await loopMod.watchTick(repo, 'CAT-05', { once: false }, ctx, io);
  assert.equal(r3.code, 1);
  assert.equal(calls.filter((c) => c[0] === 'notification' && c[1] === 'show').length, 1);
  assert.equal(bellCount, 1);

  // Lượt 4: tình huống không đổi -> không bắn lặp notification.
  const r4 = await loopMod.watchTick(repo, 'CAT-05', { once: false }, ctx, io);
  assert.equal(r4.code, 1);
  assert.equal(calls.filter((c) => c[0] === 'notification' && c[1] === 'show').length, 1);
});

test('watchTick never prompts a quota-exhausted reviewer when builder is stuck, notifies user directly', async () => {
  const baseMs = 1_700_000_000_000;
  const state = makeState({ status: 'cho-builder', statusAt: new Date(baseMs).toISOString() });
  const repo = makeTempRepoWithState(state);

  const calls = [];
  const io = {
    now: () => baseMs + FIVE_MIN_MS,
    sleep: async () => {},
    log: () => {},
    bell: () => {},
    herdr: (args) => {
      calls.push(args);
      if (args[0] === 'agent' && args[1] === 'get') {
        return { ok: true, out: JSON.stringify({ agent_status: 'idle' }) };
      }
      if (args[0] === 'pane' && args[1] === 'read' && args[2] === 'w1:p1') {
        return { ok: true, out: 'Error: quota reached for this account\n' };
      }
      if (args[0] === 'pane' && args[1] === 'read' && args[2] === 'w1:p2') {
        return { ok: true, out: 'Builder idle\n' };
      }
      return { ok: true, out: '' };
    },
  };

  const ctx = loopMod.createWatchContext();
  const r = await loopMod.watchTick(repo, 'CAT-05', { once: true }, ctx, io);
  assert.equal(r.code, 1);
  // Tuyệt đối không gửi prompt vào reviewer khi reviewer đã hết quota.
  assert.equal(calls.filter((c) => c[0] === 'agent' && c[1] === 'prompt').length, 0);
  assert.equal(calls.filter((c) => c[0] === 'notification' && c[1] === 'show').length, 1);
});

test('watchTick escalates to user when reviewer ignores NHẮC in cho-builder', async () => {
  const baseMs = 1_700_000_000_000;
  const state = makeState({ status: 'cho-builder', statusAt: new Date(baseMs).toISOString() });
  const repo = makeTempRepoWithState(state);

  const calls = [];
  const io = {
    now: () => baseMs + FIVE_MIN_MS,
    sleep: async () => {},
    log: () => {},
    bell: () => {},
    herdr: (args) => {
      calls.push(args);
      if (args[0] === 'agent' && args[1] === 'get') {
        return { ok: true, out: JSON.stringify({ agent_status: 'idle' }) };
      }
      if (args[0] === 'pane' && args[1] === 'read') {
        return { ok: true, out: 'Static screen\n' };
      }
      return { ok: true, out: '' };
    },
  };

  const ctx = loopMod.createWatchContext();

  // Lượt 1: thiết lập mốc màn hình.
  await loopMod.watchTick(repo, 'CAT-05', { once: false }, ctx, io);

  // Lượt 2: builder tĩnh -> gửi NHẮC sang reviewer, chưa bắn notification người dùng.
  const r2 = await loopMod.watchTick(repo, 'CAT-05', { once: false }, ctx, io);
  assert.equal(r2.code, 1);
  assert.equal(calls.filter((c) => c[0] === 'agent' && c[1] === 'prompt').length, 1);
  assert.equal(calls.filter((c) => c[0] === 'notification' && c[1] === 'show').length, 0);

  // Lượt 3: status vẫn là cho-builder và reviewer vẫn đứng yên -> báo người dùng.
  const r3 = await loopMod.watchTick(repo, 'CAT-05', { once: false }, ctx, io);
  assert.equal(r3.code, 1);
  assert.equal(calls.filter((c) => c[0] === 'notification' && c[1] === 'show').length, 1);
});

test('watchTick still escalates on tick 3 when reviewer screen retains the sent NHẮC REVIEWER text', async () => {
  const baseMs = 1_700_000_000_000;
  const state = makeState({ status: 'dang-review', statusAt: new Date(baseMs).toISOString() });
  const repo = makeTempRepoWithState(state);

  const calls = [];
  let reviewerScreenText = 'Waiting for diff...\n';

  // Giả lập pane thật: nội dung tin NHẮC REVIEWER vẫn còn trên màn hình sau khi gửi nếu reviewer không phản hồi.
  const io = {
    now: () => baseMs + FIVE_MIN_MS,
    sleep: async () => {},
    log: () => {},
    bell: () => {},
    herdr: (args) => {
      calls.push(args);
      if (args[0] === 'agent' && args[1] === 'get') {
        return { ok: true, out: JSON.stringify({ agent_status: 'idle' }) };
      }
      if (args[0] === 'pane' && args[1] === 'read') {
        return { ok: true, out: args[2] === 'w1:p1' ? reviewerScreenText : 'Builder idle\n' };
      }
      if (args[0] === 'agent' && args[1] === 'prompt' && args[2] === 'w1:p1') {
        reviewerScreenText += `> ${args[3]}\n`;
        return { ok: true, out: '' };
      }
      return { ok: true, out: '' };
    },
  };

  const ctx = loopMod.createWatchContext();

  // Lượt 1: lấy mốc màn hình.
  await loopMod.watchTick(repo, 'CAT-05', { once: false }, ctx, io);
  // Lượt 2: nhắc nhẹ 1 lần (tin nhắn xuất hiện trên màn hình reviewer).
  await loopMod.watchTick(repo, 'CAT-05', { once: false }, ctx, io);
  assert.equal(calls.filter((c) => c[0] === 'agent' && c[1] === 'prompt').length, 1);
  assert.equal(calls.filter((c) => c[0] === 'notification' && c[1] === 'show').length, 0);

  // Lượt 3: reviewer không in thêm gì ngoài tin nhắc của lượt 2 -> phải báo người dùng, không nhắc lặp.
  const r3 = await loopMod.watchTick(repo, 'CAT-05', { once: false }, ctx, io);
  assert.equal(r3.code, 1);
  assert.equal(calls.filter((c) => c[0] === 'agent' && c[1] === 'prompt').length, 1);
  assert.equal(calls.filter((c) => c[0] === 'notification' && c[1] === 'show').length, 1);
});

test('watchTick notifies user immediately when sending prompt to reviewer fails', async () => {
  const baseMs = 1_700_000_000_000;
  const state = makeState({ status: 'dang-review', statusAt: new Date(baseMs).toISOString() });
  const repo = makeTempRepoWithState(state);

  const calls = [];
  const io = {
    now: () => baseMs + FIVE_MIN_MS,
    sleep: async () => {},
    log: () => {},
    bell: () => {},
    herdr: (args) => {
      calls.push(args);
      if (args[0] === 'agent' && args[1] === 'get') {
        return { ok: true, out: JSON.stringify({ agent_status: 'idle' }) };
      }
      if (args[0] === 'pane' && args[1] === 'read') {
        return { ok: true, out: 'Static screen\n' };
      }
      if (args[0] === 'agent' && args[1] === 'prompt') {
        return { ok: false, out: 'agent_blocked' };
      }
      return { ok: true, out: '' };
    },
  };

  const ctx = loopMod.createWatchContext();
  const r = await loopMod.watchTick(repo, 'CAT-05', { once: true }, ctx, io);
  assert.equal(r.code, 1);
  assert.equal(calls.filter((c) => c[0] === 'notification' && c[1] === 'show').length, 1);
});

test('watchTick resets nudge state when reviewer recovers and nudges again on a later hang', async () => {
  const baseMs = 1_700_000_000_000;
  const state = makeState({ status: 'dang-review', statusAt: new Date(baseMs).toISOString() });
  const repo = makeTempRepoWithState(state);

  const calls = [];
  let reviewerState = 'idle';
  let reviewerScreenText = 'Static A\n';

  const io = {
    now: () => baseMs + FIVE_MIN_MS,
    sleep: async () => {},
    log: () => {},
    bell: () => {},
    herdr: (args) => {
      calls.push(args);
      if (args[0] === 'agent' && args[1] === 'get') {
        return { ok: true, out: JSON.stringify({ agent_status: args[2] === 'w1:p1' ? reviewerState : 'idle' }) };
      }
      if (args[0] === 'pane' && args[1] === 'read') {
        return { ok: true, out: args[2] === 'w1:p1' ? reviewerScreenText : 'Builder idle\n' };
      }
      if (args[0] === 'agent' && args[1] === 'prompt' && args[2] === 'w1:p1') {
        reviewerScreenText += `> ${args[3]}\n`;
        return { ok: true, out: '' };
      }
      return { ok: true, out: '' };
    },
  };

  const ctx = loopMod.createWatchContext();
  await loopMod.watchTick(repo, 'CAT-05', { once: false }, ctx, io);
  // Lần treo thứ nhất -> nhắc nhẹ.
  await loopMod.watchTick(repo, 'CAT-05', { once: false }, ctx, io);
  assert.equal(calls.filter((c) => c[0] === 'agent' && c[1] === 'prompt').length, 1);

  // Reviewer tỉnh dậy làm việc rồi sau đó lại dừng tĩnh.
  reviewerState = 'working';
  reviewerScreenText += 'Running check-task...\n';
  const recovered = await loopMod.watchTick(repo, 'CAT-05', { once: false }, ctx, io);
  assert.equal(recovered.code, 0);

  reviewerState = 'idle';
  // Lượt ngay sau khi dừng: màn hình không đổi so với lúc vừa in 'Running check-task...' -> nhắc nhẹ lại (không báo người dùng ngay).
  await loopMod.watchTick(repo, 'CAT-05', { once: false }, ctx, io);
  assert.equal(calls.filter((c) => c[0] === 'agent' && c[1] === 'prompt').length, 2);
  assert.equal(calls.filter((c) => c[0] === 'notification' && c[1] === 'show').length, 0);
});

test('watchTick detects idle Codex builder whose only screen change is the reset countdown above shortcuts', async () => {
  const baseMs = 1_700_000_000_000;
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'builder-loop-codex-watch-'));
  execFileSync('git', ['init'], { cwd: repo, stdio: 'ignore' });

  const report = path.join(repo, 'SFX-01-builder-report.md');
  fs.writeFileSync(report, '# Report\n');
  const reportTime = new Date(baseMs + ONE_MIN_MS);
  fs.utimesSync(report, reportTime, reportTime);

  const state = makeState({
    task: 'SFX-01',
    status: 'cho-builder',
    statusAt: new Date(baseMs).toISOString(),
    report,
  });
  const stateDir = path.join(repo, '.git', 'builder-loop');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(path.join(stateDir, 'SFX-01.json'), JSON.stringify(state, null, 2));

  const calls = [];
  let builderReadCount = 0;
  const io = {
    now: () => baseMs + FIVE_MIN_MS,
    sleep: async () => {},
    log: () => {},
    bell: () => {},
    herdr: (args) => {
      calls.push(args);
      if (args[0] === 'agent' && args[1] === 'get') {
        return { ok: true, out: JSON.stringify({ agent_status: 'idle' }) };
      }
      if (args[0] === 'pane' && args[1] === 'read' && args[2] === 'w1:p2') {
        builderReadCount++;
        const resetTimer = builderReadCount === 1 ? '4h12m' : '4h07m';
        return {
          ok: true,
          out: [
            'Wrote report to SFX-01-builder-report.md',
            `GPT-6.1 Terra (Medium)  $--  ctx 18%  5h 22% reset ${resetTimer}  7d 9% reset 6d23h`,
            '← for agents · ? for shortcuts',
          ].join('\n'),
        };
      }
      if (args[0] === 'pane' && args[1] === 'read') {
        return { ok: true, out: 'Reviewer waiting\n' };
      }
      return { ok: true, out: '' };
    },
  };

  const ctx = loopMod.createWatchContext();

  // Lượt 1: lấy mốc màn hình builder.
  const r1 = await loopMod.watchTick(repo, 'SFX-01', { once: false }, ctx, io);
  assert.equal(r1.code, 0);
  assert.equal(calls.filter((c) => c[0] === 'agent' && c[1] === 'prompt').length, 0);

  // Lượt 2: chỉ đồng hồ reset ở dòng áp chót đổi -> phải phát hiện builder đã dừng và gửi NHẮC sang reviewer.
  const r2 = await loopMod.watchTick(repo, 'SFX-01', { once: false }, ctx, io);
  assert.equal(r2.code, 1);
  const prompts = calls.filter((c) => c[0] === 'agent' && c[1] === 'prompt' && c[2] === 'w1:p1');
  assert.equal(prompts.length, 1);
  assert.match(prompts[0][3], /NHẮC SFX-01:.*Coi như XONG và review/);
});

// ---------- watchIntervalMs & cmdWatch ----------

test('watchIntervalMs defaults to 2 minutes, respects --every, clamps below 1 minute, and rejects non-numbers', () => {
  assert.equal(loopMod.watchIntervalMs(undefined), 2 * ONE_MIN_MS);
  assert.equal(loopMod.watchIntervalMs('5'), FIVE_MIN_MS);
  assert.equal(loopMod.watchIntervalMs(3), 3 * ONE_MIN_MS);
  assert.equal(loopMod.watchIntervalMs('0'), ONE_MIN_MS);
  assert.equal(loopMod.watchIntervalMs('-2'), ONE_MIN_MS);
  assert.throws(() => loopMod.watchIntervalMs('abc'), /--every/);
});

test('cmdWatch sleeps 2 minutes between ticks by default and honors explicit --every', async () => {
  const baseMs = 1_700_000_000_000;
  const state = makeState({ status: 'cho-builder', statusAt: new Date(baseMs).toISOString() });
  const repo = makeTempRepoWithState(state);
  const stateFile = path.join(repo, '.git', 'builder-loop', 'CAT-05.json');

  const runWithOpts = async (opts) => {
    fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
    const sleeps = [];
    const io = {
      now: () => baseMs + ONE_MIN_MS,
      sleep: async (ms) => {
        sleeps.push(ms);
        // Đổi trạng thái sang xong sau lần ngủ đầu tiên để vòng lặp kết thúc gọn.
        fs.writeFileSync(stateFile, JSON.stringify({ ...state, status: 'xong' }, null, 2));
      },
      log: () => {},
      bell: () => {},
      herdr: (args) => {
        if (args[0] === 'agent' && args[1] === 'get') {
          return { ok: true, out: JSON.stringify({ agent_status: 'working' }) };
        }
        if (args[0] === 'pane' && args[1] === 'read') {
          return { ok: true, out: 'Working...\n' };
        }
        return { ok: true, out: '' };
      },
    };
    const code = await loopMod.cmdWatch(repo, { task: 'CAT-05', ...opts }, io);
    assert.equal(code, 0);
    return sleeps;
  };

  assert.deepEqual(await runWithOpts({}), [2 * ONE_MIN_MS]);
  assert.deepEqual(await runWithOpts({ every: '5' }), [FIVE_MIN_MS]);
});
