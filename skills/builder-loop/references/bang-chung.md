# Bằng chứng chạy thật

## Tóm tắt

Tiêu chí người dùng nhìn thấy được (giao diện, luồng thao tác) cần bằng chứng chạy thật: ảnh chụp và video quay app đang chạy. Ảnh để reviewer xem nhanh từng trạng thái, video để thấy thứ tự thao tác và trạng thái loading. Task có tiêu chí như vậy phải có cả hai loại, thiếu một loại thì task chưa đạt.

File này có hai phần. Reviewer đọc "Phần của reviewer". File giao việc trỏ builder tới "Phần của builder" bằng đường dẫn đầy đủ, nên reviewer không phải chép lại từng luật.

## Phần của reviewer

1. Xác định module của task ở bước 4.
   - Hồ sơ ghi cách xác định ở mục `Bằng chứng chạy thật` thì làm theo hồ sơ.
   - Hồ sơ không ghi: lấy tên thư mục `tasks/<module>/` chứa tiêu chí, hoặc tên module trong spec của task. Không xác định được thì dùng `chung`.
   - Tên module viết thường, không dấu, nối bằng gạch nối, ví dụ `support-desk`, `calculator-ui`.
2. Lấy thư mục bằng chứng bằng `node "<thư mục skill>/scripts/check-task.mjs" evidence --task <task> --module <module>`.
   - Lần đầu, lệnh in đường dẫn `<gốc bằng chứng>/<module>/<task>/` và tạo sẵn hai thư mục con `picture/` (ảnh) và `video/` (video). Nếu thư mục phiên bản mới nhất của task đã có sẵn file ảnh hoặc video từ lần chạy trước, lệnh tự tạo thư mục phiên bản kế tiếp `<task>-v2/`, `<task>-v3/`... và giữ nguyên toàn bộ bản cũ để đối chiếu.
   - Gốc mặc định là `.builder-loop-evidence/` ngay trong gốc repo. Khi thư mục gốc bằng chứng nằm trong repo, lệnh tự thêm đường dẫn của nó vào `.gitignore` (nếu Git chưa bỏ qua) để ảnh và video không bị commit hay push lên Git. Hồ sơ đổi gốc bằng khóa `evidence.dir` trong mục `Kiểm tự động`.
   - Lệnh `loop.mjs handoff` tự gọi bước này, lưu `evidenceDir` vào state của task và ghi đường dẫn đầy đủ của thư mục task, của `picture/` và của `video/` vào file giao việc. Chỉ chạy `evidence` bằng tay khi cần lấy lại đường dẫn, ví dụ ở task sửa lỗi giao diện.

`check-task` báo lỗi khi thư mục bằng chứng nằm trong repo nhưng chưa được ẩn trong `.gitignore`, khi có file bằng chứng bị stage, khi báo cáo nhắc tới ảnh hoặc video không tồn tại, và khi diff chạm giao diện mà báo cáo thiếu ảnh hoặc thiếu video. Nó cảnh báo khi bằng chứng nằm ngoài thư mục của module và task, khi ảnh không ở `picture/` hoặc video không ở `video/`, khi thư mục có file báo cáo không nhắc tới, và khi báo cáo chỉ có một loại bằng chứng mà diff không chạm giao diện.

## Phần của builder

Thư mục task, `picture/` và `video/` đã được tạo sẵn. Đường dẫn đầy đủ nằm trong file giao việc.

1. Bắt buộc có cả ảnh và video:
   - Ảnh: chụp cho từng tiêu chí mới hoặc màn hình bị ảnh hưởng (không chụp lại thừa các màn hình không đổi đã có ở task trước, trừ khi task yêu cầu tổng hợp), gồm trạng thái trước và sau thao tác chính. Luồng nhiều bước thì mỗi bước một ảnh. Ảnh để reviewer xem nhanh và so giữa các lượt.
     - Trước mọi ảnh `fullPage: true`, cuộn về đầu trang (`window.scrollTo(0, 0)`) và chờ font tải xong (`document.fonts.ready`) để thanh đầu trang cố định (`position: sticky` hoặc `fixed`) không cắt ngang giữa ảnh.
     - Ảnh đang mở hộp thoại, modal hay bottom sheet (`position: fixed`) bắt buộc chụp khung nhìn hiện tại (`fullPage: false`), không chụp `fullPage: true`.
   - Video: quay trọn luồng chính của task trên app chạy thật, từ trạng thái đầu tới trạng thái cuối. Task có nhiều luồng độc lập thì mỗi luồng một video. Video để thấy chuyển động, thứ tự thao tác và trạng thái loading mà ảnh không thể hiện.
   - Chỉ có ảnh hoặc chỉ có video đều là lỗi `Bắt buộc`, kể cả khi tiêu chí không nói về chuyển động.
   - Mọi tiêu chí nhìn thấy được phải xuất hiện trong ít nhất một ảnh và một video, và báo cáo ghi rõ ảnh và video nào chứng minh tiêu chí nào.
   - Video quay bằng Playwright thì bật con trỏ và nhãn thao tác, để người xem biết agent đang làm gì. Đặt `showActions: { cursor: 'pointer', position: 'top-right', duration: 800 }` trong `recordVideo` của `browser.newContext` (một số bản Playwright mới không nhận khóa `cursor` ở `recordVideo` mà bật qua `page.screencast.showActions({ cursor: 'pointer' })`; kiểm tra và ghi rõ bản đã dùng trong báo cáo). Con trỏ di chuyển từ thao tác này sang thao tác kế tiếp, phần tử vừa tác động được tô sáng và tên thao tác hiện ở góc.
   - Trước mỗi bước chính, gọi `page.screencast.showChapter('<tên bước>', { duration: 1500 })` để hiện thẻ tiêu đề giữa màn hình. Bản Playwright không có hai tùy chọn này thì ghi rõ trong báo cáo, và tự vẽ con trỏ bằng một phần tử gắn vào trang.
   - Giữ `showActions` và gắn thêm vòng tròn đỏ quanh con trỏ cùng vòng gợn sóng khi bấm, giống phần mềm quay màn hình. Dùng helper có sẵn `<thư mục skill>/references/video-cursor.ts`: chép nguyên file vào thư mục helper E2E của repo (ví dụ `e2e/video-cursor.ts`), rồi gọi `await installClickHighlight(context)` ngay sau `browser.newContext` của context quay video. Chỉ gọi cho context quay video, vì lớp phủ là một phần tử `aria-hidden` trong trang và có thể làm sai assert đếm phần tử.
   - Bấm liên kết `target="_blank"` mở tab mới thì video của context chỉ ghi tab chính, và cảnh bấm nút không có kết quả. Lưu thêm video của tab mới (`popup.video()`, đọc đường dẫn sau khi đóng context) thành file thứ hai trong `video/`, hoặc quay luồng trong một tab. Không dựng lại cảnh kết quả bằng `goto` rồi để người xem tưởng nút đã điều hướng.
2. Lưu ảnh vào `<thư mục task>/picture/` và video vào `<thư mục task>/video/`. Không để file ở gốc thư mục task.
3. Đặt tên file dạng `<số thứ tự 2 chữ số>-<tên ngắn của màn hình hoặc bước>.<đuôi>`, viết thường, không dấu, nối bằng gạch nối. Mỗi thư mục con đánh số riêng, bắt đầu từ `01`. Ví dụ: `picture/01-form-trong.png`, `picture/02-bao-loi-email.png`, `video/01-luong-dang-nhap.webm`.
4. Trong cùng một lần chạy task, lượt sửa sau chụp lại thì ghi đè file cùng tên trong đúng thư mục phiên bản của lần chạy đó, để mỗi thư mục con chỉ còn bản mới nhất của lượt. Xóa ảnh và video thừa trong thư mục phiên bản hiện tại, không xóa hay sửa các thư mục phiên bản cũ (`<task>/`, `<task>-v2/`...).
5. Sửa lỗi giao diện hoặc chạy lại cho màn hình của task đã có bằng chứng thì không ghi đè bản cũ và không tạo thư mục tên lạ (ví dụ `FIX-xxx`).
   - Tìm task gốc của màn hình đó bằng `rg --files --no-ignore --hidden` trong gốc bằng chứng (vì thư mục này ẩn trong `.gitignore`), rồi chạy `node "<thư mục skill>/scripts/check-task.mjs" evidence --task <task gốc> --module <module>` để tự tạo thư mục phiên bản kế tiếp (`<task gốc>-v2/`, `<task gốc>-v3/`...). Giữ nguyên toàn bộ ảnh và video của bản cũ để đối chiếu trước/sau.
   - Trong thư mục phiên bản mới (`-v2`, `-v3`...), chỉ cần chụp ảnh và quay video cho các màn hình/tiêu chí bị ảnh hưởng bởi lần sửa này (vẫn bắt buộc đủ cả ảnh và video), không chụp lại thừa các màn hình không đổi đã có ở bản cũ.
   - Chạy `check-task` với mã và module của task gốc; script tự kiểm tra theo thư mục phiên bản mới nhất mà không báo thừa file ở các bản cũ. Báo cáo ghi rõ phiên bản mới (`-v2`, `-v3`...) và đối chiếu với bản cũ nào.
6. Báo cáo ghi đường dẫn đầy đủ của từng file, trong backtick, cạnh tiêu chí tương ứng.
