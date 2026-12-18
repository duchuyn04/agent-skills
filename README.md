# agent-skills

Bộ quy trình làm việc (workflow) cho AI coding agent, hỗ trợ từ bước viết đặc tả đến khi phát hành. Bộ công cụ gồm 33 skill, 5 persona, 10 lệnh tắt, bộ quy tắc chung và các hook kiểm soát chất lượng.

## Tóm tắt

AI coding agent là trợ lý lập trình chạy trong terminal hoặc editor, ví dụ Claude Code, Codex, Cursor, GitHub Copilot. Agent đọc code, sửa file và chạy lệnh thay bạn.

Skill là file hướng dẫn quy trình mà agent đọc trước khi làm việc. Ví dụ, skill `test-driven-development` yêu cầu agent viết test trước rồi mới viết code. Giống bảng quy trình trong xưởng, mọi phiên làm việc đều đi theo cùng các bước.

Persona là vai chuyên gia độc lập, ví dụ người review code hoặc người kiểm bảo mật. Lệnh tắt là câu lệnh bắt đầu bằng dấu `/` như `/spec`, `/plan`, `/build` để gọi nhanh một chuỗi skill. Bạn cài một lần, sau đó agent tự nạp skill phù hợp với việc đang làm.

## Thành phần chính

Bộ công cụ được tổ chức thành năm lớp phối hợp với nhau:

| Thành phần | Vị trí | Vai trò |
|---|---|---|
| 33 skill | `skills/` | Hướng dẫn chi tiết theo từng giai đoạn phát triển phần mềm |
| 5 persona | `agents/` | Vai chuyên gia review code, bảo mật, test, khả năng tiếp cận và hiệu năng web |
| 10 lệnh tắt | `.claude/commands/` | Điểm vào nhanh cho từng bước trong quy trình |
| Quy tắc và tham chiếu | `references/` | Luật làm việc chung, quy trình frontend/backend song song và các checklist |
| Hook kiểm soát | `hooks/` | Script tự chặn lộ secret, xóa test, bỏ qua kiểm tra git và giữ chuẩn dự án |

### Danh mục skill theo giai đoạn

- Lên ý tưởng và đặc tả: `interview-me`, `idea-refine`, `spec-driven-development`, `domain-modeling`, `source-driven-development`.
- Lập kế hoạch và kiến trúc: `planning-and-task-breakdown`, `api-and-interface-design`, `codebase-design`, `improve-codebase-architecture`, `constraint-driven-development`.
- Triển khai và kiểm thử: `incremental-implementation`, `test-driven-development`, `debugging-and-error-recovery`, `doubt-driven-development`, `browser-testing-with-devtools`.
- Review và chất lượng: `code-review-and-quality`, `code-simplification`, `security-and-hardening`, `performance-optimization`, `accessibility-engineering`.
- Giao diện web và Android: `frontend-ui-engineering`, `android-kotlin-engineering`, `android-device-verification`.
- Vận hành và phát hành: `git-workflow-and-versioning`, `ci-cd-and-automation`, `observability-and-instrumentation`, `documentation-and-adrs`, `deprecation-and-migration`, `shipping-and-launch`.
- Điều phối và khung dự án: `using-agent-skills`, `context-engineering`, `builder-loop`, `harness-bootstrap`.

### Quy tắc chung và phối hợp

Thư mục `references/` chứa các quy ước áp dụng xuyên suốt mọi skill:

- `references/house-rules.md`: trả lời tiếng Việt, viết comment giải thích lý do của từng bước, giữ chuẩn viết tài liệu, chạy đủ bộ test chậm trước khi báo xong và không ghi công AI trong commit.
- `references/parallel-frontend-backend.md`: viết hợp đồng API và dữ liệu mẫu trước để frontend và backend làm song song, rồi ghép ở bước E2E.
- Các checklist chuyên sâu: `security-checklist.md`, `performance-checklist.md`, `accessibility-checklist.md`, `observability-checklist.md`, `testing-patterns.md` và `definition-of-done.md`.

Kế hoạch triển khai theo từng module được lưu tại `tasks/[module]/plan.md` và `tasks/[module]/todo.md`, với mục lục đặt ở `tasks/README.md`.

Khi dự án của bạn có `AGENTS.md` hoặc `CLAUDE.md` ghi quy định khác, quy định của dự án đó được ưu tiên.

## Lệnh tắt

| Lệnh | Việc làm |
|---|---|
| `/spec` | Viết đặc tả (spec) trước khi code |
| `/plan` | Chia việc thành task nhỏ, lưu vào `tasks/[module]/` |
| `/build` | Làm task kế tiếp. `/build auto` làm hết kế hoạch sau một lần duyệt. `/build <module>` chọn module |
| `/test` | Viết test trước, sửa lỗi bằng test tái hiện lỗi |
| `/review` | Review code theo 5 mặt: đúng, dễ đọc, kiến trúc, bảo mật, hiệu năng |
| `/code-simplify` | Làm code gọn hơn mà không đổi hành vi |
| `/ship` | Chạy checklist trước khi phát hành cùng các persona kiểm tra song song |
| `/constraints` | Ghi lại ngưỡng chất lượng tối thiểu của dự án vào `CONSTRAINTS.md` |
| `/webperf` | Kiểm hiệu năng web (Core Web Vitals) |
| `/a11y` | Kiểm khả năng tiếp cận (accessibility theo WCAG 2.2 AA) |

Xem chi tiết skill nào tự nạp và skill nào cần gọi tay tại [docs/skill-usage-guide.md](docs/skill-usage-guide.md).

## Trước khi cài

Kiểm tra máy đã cài đủ các công cụ sau:

1. Cài [Git](https://git-scm.com/downloads) và chạy `git --version` để kiểm tra.
2. Cài [Node.js](https://nodejs.org/) bản 18 trở lên nếu bạn dùng lệnh `npx`, rồi chạy `node --version` để kiểm tra.
3. Cài AI coding agent bạn muốn dùng theo hướng dẫn của hãng.

Kết quả mong đợi: mỗi lệnh in ra số phiên bản. Lỗi `command not found` nghĩa là công cụ chưa cài hoặc chưa nằm trong `PATH`.

## Chọn cách cài

| Agent | Cách cài | Có đủ thư mục `references/` không |
|---|---|---|
| Claude Code | Plugin | Có |
| Codex CLI | Plugin | Có |
| GitHub Copilot CLI | Plugin | Có |
| Antigravity CLI | Plugin | Có |
| Gemini CLI | Lệnh `gemini skills install` | Không, cần chép thêm |
| Cursor | Chép thư mục | Có, nếu chép đủ hai thư mục |
| VS Code với GitHub Copilot | Chép thư mục | Có, nếu chép đủ hai thư mục |
| OpenCode | `npx skills` hoặc chép thư mục | Có, nếu chép đủ hai thư mục |
| Command Code | Lệnh `cmd skills add` | Không, cần chép thêm |
| Windsurf | Dán vào file rules | Dán thêm luật chung |
| Agent khác | `npx skills` | Không, cần chép thêm |

Các skill trỏ tới thư mục `references/` bằng đường dẫn tương đối `../../references/`. Cách cài chỉ chép `skills/` sẽ thiếu luật chung. Làm thêm mục "Chép thêm thư mục references" bên dưới nếu bạn dùng các cách cài đó.

## Cài cho Claude Code

Claude Code cài trọn bộ dưới dạng plugin, gồm skill, persona và lệnh tắt.

1. Thêm marketplace:

   ```
   /plugin marketplace add duchuyn04/agent-skills
   ```

2. Cài plugin:

   ```
   /plugin install duchuyn04-agent-skills@duchuyn04-agent-skills
   ```

3. Thoát Claude Code rồi mở lại.

Kết quả mong đợi: gõ `/` thấy các lệnh `/spec`, `/plan`, `/build`. Skill hiện với tên dạng `duchuyn04-agent-skills:spec-driven-development`.

Lỗi thường gặp:

- Lỗi `Permission denied (publickey)`: máy chưa có SSH key cho GitHub. Thêm marketplace bằng URL HTTPS:

  ```
  /plugin marketplace add https://github.com/duchuyn04/agent-skills.git
  ```

  Nếu vẫn lỗi, chạy lệnh sau trong terminal rồi cài lại:

  ```
  git config --global url."https://github.com/".insteadOf git@github.com:
  ```

- Lệnh `/review` gọi lệnh mặc định của Claude Code: gõ `/duchuyn04-agent-skills:review`.

Cập nhật plugin lên bản mới nhất:

```
/plugin marketplace update duchuyn04-agent-skills
```

Chạy trực tiếp từ thư mục trên máy (khi chỉnh sửa skill):

```bash
git clone https://github.com/duchuyn04/agent-skills.git
claude --plugin-dir ./agent-skills
```

## Cài cho Codex CLI

Yêu cầu Codex CLI bản 0.122 trở lên.

1. Thêm marketplace:

   ```
   codex plugin marketplace add duchuyn04/agent-skills
   ```

2. Cài plugin:

   ```
   codex plugin add duchuyn04-agent-skills@duchuyn04-agent-skills
   ```

3. Mở phiên Codex mới.

Kết quả mong đợi: gõ `@spec-driven-development` trong khung chat thì Codex gợi ý skill đó.

Lỗi thường gặp: lệnh `plugin marketplace` không tồn tại vì Codex quá cũ. Cập nhật Codex, hoặc dùng lệnh `codex marketplace add`.

Không dán nội dung `using-agent-skills/SKILL.md` vào `AGENTS.md` của dự án. Codex tự chọn skill theo mô tả nên dán thêm sẽ gây chọn trùng.

## Cài cho GitHub Copilot CLI

1. Thêm marketplace:

   ```
   copilot plugin marketplace add duchuyn04/agent-skills
   ```

2. Cài plugin:

   ```
   copilot plugin install duchuyn04-agent-skills@duchuyn04-agent-skills
   ```

3. Kiểm tra danh sách đã cài:

   ```
   copilot plugin list
   copilot skill list
   ```

Kết quả mong đợi: `copilot plugin list` có `duchuyn04-agent-skills@duchuyn04-agent-skills`, và `copilot skill list` liệt kê các skill như `spec-driven-development`.

Lỗi thường gặp:

- Lệnh cài báo không tìm thấy plugin: chạy bước 1 trước để đăng ký marketplace.
- Gõ `/spec` hoặc `/build` không có phản hồi: Copilot CLI không nhận lệnh tắt của plugin. Gọi skill bằng tên, ví dụ "dùng skill spec-driven-development".

## Cài cho Antigravity CLI

1. Cài plugin từ GitHub:

   ```
   agy plugin install https://github.com/duchuyn04/agent-skills.git
   ```

2. Mở phiên mới.

Kết quả mong đợi: agent gọi được skill theo tên có tiền tố, ví dụ `duchuyn04-agent-skills:spec-driven-development`.

Khi một số phiên bản không hiện lệnh tắt, gọi thẳng skill theo tên trong câu yêu cầu.

## Cài cho Gemini CLI

1. Cài các skill:

   ```
   gemini skills install https://github.com/duchuyn04/agent-skills.git --path skills
   ```

2. Mở Gemini CLI và gõ `/skills list`.

Kết quả mong đợi: danh sách hiển thị 33 skill như `spec-driven-development`, `test-driven-development`.

Lệnh này chỉ chép thư mục `skills/`. Làm thêm mục "Chép thêm thư mục references" với đường dẫn mà lệnh vừa in ra.

Cài riêng cho một dự án:

```bash
git clone https://github.com/duchuyn04/agent-skills.git
gemini skills install ./agent-skills/skills/ --scope workspace
```

## Cài cho Cursor

Cursor đọc skill trong thư mục `.cursor/skills/` của dự án.

1. Tải repo về một chỗ cố định trên máy:

   ```
   git clone https://github.com/duchuyn04/agent-skills.git ~/agent-skills
   ```

2. Mở terminal ở thư mục gốc của dự án.
3. Chép các skill:

   ```
   mkdir -p .cursor/skills
   cp -r ~/agent-skills/skills/. .cursor/skills/
   ```

4. Chép thư mục `references/` nằm cạnh thư mục `skills/`:

   ```
   cp -r ~/agent-skills/references .cursor/references
   ```

5. Mở lại dự án trong Cursor.

Kết quả mong đợi: dự án có `.cursor/skills/spec-driven-development/SKILL.md` và `.cursor/references/house-rules.md`. Khi nhờ "thêm tính năng, viết test trước", agent mở skill `test-driven-development`.

Trên Windows PowerShell, thay bước 3 và 4 bằng:

```powershell
New-Item -ItemType Directory -Force .cursor/skills
Copy-Item -Recurse -Force $HOME/agent-skills/skills/* .cursor/skills/
Copy-Item -Recurse -Force $HOME/agent-skills/references .cursor/references
```

Không dán toàn bộ skill vào `.cursor/rules/`. Rules luôn được nạp nên sẽ làm tốn ngữ cảnh ở mọi lượt chat.

## Cài cho VS Code với GitHub Copilot

Copilot Chat đọc skill trong thư mục `.github/skills/` của dự án.

1. Tải repo về máy như bước 1 của Cursor.
2. Mở terminal ở thư mục gốc của dự án.
3. Chép các skill và thư mục `references/`:

   ```
   mkdir -p .github/skills
   cp -r ~/agent-skills/skills/. .github/skills/
   cp -r ~/agent-skills/references .github/references
   ```

4. Chép thêm persona nếu muốn dùng vai review và kiểm thử:

   ```
   mkdir -p .github/agents
   cp ~/agent-skills/agents/code-reviewer.md .github/agents/code-reviewer.agent.md
   cp ~/agent-skills/agents/test-engineer.md .github/agents/test-engineer.agent.md
   cp ~/agent-skills/agents/security-auditor.md .github/agents/security-auditor.agent.md
   ```

5. Gõ `/skills` trong Copilot Chat để mở menu Configure Skills.

Kết quả mong đợi: menu liệt kê các skill vừa chép.

Lỗi thường gặp: skill không hiện. Kiểm tra mỗi skill nằm đúng tại `.github/skills/<tên-skill>/SKILL.md`, không lồng thêm một cấp thư mục.

## Cài cho OpenCode

Cách nhanh nhất là dùng `npx skills`:

```bash
npx skills add duchuyn04/agent-skills
```

Lệnh hỏi bạn chọn skill và chọn agent. Sau đó làm thêm mục "Chép thêm thư mục references" với thư mục mà lệnh in ra.

Hoặc chép tay ở thư mục gốc của dự án:

```bash
mkdir -p .opencode/skills
cp -r ~/agent-skills/skills/. .opencode/skills/
cp -r ~/agent-skills/references .opencode/references
```

Kết quả mong đợi: OpenCode nhận diện skill trong `.opencode/skills/`. OpenCode cũng đọc `.claude/skills/` và `.agents/skills/`.

## Cài cho Command Code

1. Cài cho dự án hiện tại (thêm `--global` nếu muốn cài cho mọi dự án):

   ```
   cmd skills add duchuyn04/agent-skills
   ```

2. Làm thêm mục "Chép thêm thư mục references" với thư mục `.commandcode/skills/` (hoặc `~/.commandcode/skills/` khi cài `--global`).

Kết quả mong đợi: menu lệnh trong Command Code hiển thị `/spec-driven-development`.

## Cài cho Windsurf

Windsurf đọc luật trong file `.windsurfrules` ở gốc dự án. File này luôn được nạp nên chỉ ghép luật chung và vài skill hay dùng.

1. Mở terminal ở thư mục gốc của dự án.
2. Ghép luật chung và hai skill cốt lõi vào `.windsurfrules`:

   ```
   cat ~/agent-skills/references/house-rules.md > .windsurfrules
   printf '\n---\n\n' >> .windsurfrules
   cat ~/agent-skills/skills/test-driven-development/SKILL.md >> .windsurfrules
   printf '\n---\n\n' >> .windsurfrules
   cat ~/agent-skills/skills/code-review-and-quality/SKILL.md >> .windsurfrules
   ```

Kết quả mong đợi: agent của Windsurf trả lời tiếng Việt và viết test trước khi viết code.

## Cài cho agent khác

Công cụ `npx skills` hỗ trợ hơn 70 agent, bao gồm Cline:

```bash
npx skills add duchuyn04/agent-skills
npx skills add duchuyn04/agent-skills --list
npx skills add duchuyn04/agent-skills --skill spec-driven-development
```

Lệnh thứ hai liệt kê danh sách skill mà không cài. Lệnh thứ ba chỉ cài một skill cụ thể.

Sau khi cài, làm thêm mục "Chép thêm thư mục references".

## Chép thêm thư mục references

Skill tìm luật chung ở `../../references/` tính từ file `SKILL.md`. Do đó thư mục `references/` cần nằm ngang cấp với thư mục chứa các skill.

Ví dụ: nếu skill nằm ở `.claude/skills/spec-driven-development/SKILL.md`, thư mục `references/` phải nằm ở `.claude/references/`.

1. Xác định đường dẫn thư mục chứa các skill mà lệnh cài đã in ra.
2. Tải repo về máy nếu chưa có:

   ```
   git clone https://github.com/duchuyn04/agent-skills.git ~/agent-skills
   ```

3. Chép `references/` vào thư mục cha của thư mục skill (thay `<thư-mục-skill>` bằng đường dẫn ở bước 1):

   ```
   cp -r ~/agent-skills/references "<thư-mục-skill>/../references"
   ```

Kết quả mong đợi: file `<thư-mục-skill>/../references/house-rules.md` tồn tại.

## Cách dùng nhanh

### Quy trình chuẩn cho một tính năng

1. Gõ `/spec` rồi mô tả tính năng. Agent hỏi làm rõ yêu cầu và viết spec có mục `Tóm tắt` ở đầu.
2. Duyệt spec, rồi gõ `/plan`. Agent tạo `tasks/<tên-module>/plan.md`, `tasks/<tên-module>/todo.md` và cập nhật `tasks/README.md`.
3. Gõ `/build`. Agent thực hiện task đầu tiên: viết test trước, rồi viết code kèm comment tiếng Việt.

Với agent không hỗ trợ lệnh tắt, gọi skill bằng lời. Ví dụ: "dùng skill planning-and-task-breakdown để lập kế hoạch cho module thanh toán".

### Giao task qua builder-loop

Skill `builder-loop` tách một task cho hai agent phối hợp trong Herdr (terminal chia nhiều pane). Agent ở pane phụ đóng vai builder viết code, còn phiên bạn đang chat làm reviewer kiểm tra từng lượt đến khi đạt.

1. Mở phiên agent bên trong Herdr và mở sẵn một pane rảnh làm builder (hoặc để skill tự mở).
2. Tạo file hồ sơ `.claude/builder-loop.md` ở gốc repo ghi lệnh test, đường dẫn cấm và phạm vi commit. Nếu chưa có, skill tự dò ở lần chạy đầu và hỏi phần còn thiếu.
3. Gõ `/duchuyn04-agent-skills:builder-loop <mã task>`, hoặc nói "giao task <mã task> cho builder".

Kết quả mong đợi: builder bắt đầu làm ở pane bên cạnh và reviewer gửi danh sách lỗi sau mỗi lượt. Khi task đạt, reviewer dừng chờ bạn báo "ok". Thêm `commit` hoặc `commit và push` sau mã task để reviewer thực hiện sau khi bạn xác nhận.

Các cách chạy khác:

- Giao nhiều task nối tiếp: `/duchuyn04-agent-skills:builder-loop CAT-05 CAT-06 CAT-07 commit`.
- Tiếp tục task đang dở ở phiên mới: `/duchuyn04-agent-skills:builder-loop CAT-05 tiếp`.
- Xem thống kê các task đã chạy: `node skills/builder-loop/scripts/loop.mjs stats`.

Lỗi thường gặp:

- Reviewer báo phiên không chạy trong Herdr: mở lại agent từ bên trong Herdr.
- Reviewer dừng và báo cầu dao đã ngắt: cùng một lỗi lặp qua 3 lượt hoặc số lỗi không giảm. Đọc lý do rồi chọn hướng sửa, hoặc nói "chạy tiếp, tắt cầu dao".
- Script `check-task` thoát với mã 2: khối JSON trong mục `## Kiểm tự động` của hồ sơ sai cú pháp. Xem mẫu tại `skills/builder-loop/references/kiem-tu-dong.md`.

### Khởi tạo khung làm việc cho dự án mới

Gọi skill `harness-bootstrap` để tạo bộ file chuẩn `AGENTS.md`, `CONSTRAINTS.md`, `PROGRESS.md` cùng hook bảo vệ `hooks/harness-guard.mjs` cho dự án Kotlin Android, TypeScript, Python hoặc Go.

### Áp dụng luật chung ở mọi lượt chat

Agent chỉ nạp skill khi yêu cầu khớp với mô tả của skill. Câu hỏi ngắn có thể không kích hoạt skill nào nên agent chưa đọc luật chung.

1. Chép file luật vào dự án:

   ```
   mkdir -p docs
   cp ~/agent-skills/references/house-rules.md docs/agent-house-rules.md
   ```

2. Thêm dòng sau vào `AGENTS.md` hoặc `CLAUDE.md` ở gốc dự án:

   ```markdown
   Tuân theo mọi luật trong `docs/agent-house-rules.md` ở mọi task.
   ```

3. Mở phiên agent mới.

Kết quả mong đợi: agent trả lời tiếng Việt ngay từ lượt đầu, kể cả khi chưa gọi skill nào.

Để áp dụng cho mọi dự án trên máy, thêm dòng ở bước 2 vào file luật toàn cục của agent (ví dụ `~/.claude/CLAUDE.md` với Claude Code) kèm đường dẫn tuyệt đối tới file luật.

## Kiểm tra trước khi đẩy thay đổi

Chạy toàn bộ validator ở thư mục gốc của repo:

```bash
node scripts/validate-skills.js
node scripts/validate-commands.js
node scripts/validate-artifact-paths.js
node scripts/validate-reference-links.js
node scripts/validate-versions.js
node scripts/run-evals.js --min-rank1 95
```

Kết quả mong đợi: mỗi lệnh kết thúc với `PASSED`.

Lỗi thường gặp: nếu gặp `require is not defined in ES module scope`, một thư mục cha đang có `package.json` khai báo `"type": "module"`. Tạo tạm file `package.json` ở gốc repo chứa `{"type":"commonjs"}`, chạy lại lệnh rồi xóa file tạm đó.

## Giấy phép

MIT. Xem [LICENSE](LICENSE).
