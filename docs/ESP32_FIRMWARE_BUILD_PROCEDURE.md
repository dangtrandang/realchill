# ESP32 Firmware Build Procedure — Realchill

> **Mục đích:** Trước mỗi đợt build/thay đổi firmware, đồng bộ implementation firmware với contract backend đã kiểm chứng. ESP32 là client hiển thị/gửi lệnh; backend là nguồn quyết định luật và kết quả gameplay.
>
> **Cảnh báo:** `VPS_SOURCE_OF_TRUTH.md` mô tả code trong repository, không chứng nhận production VPS. Nếu không thể truy cập/xác minh runtime VPS bằng quyền được cấp, báo rõ **“Runtime production chưa xác minh”**; không mô tả repo/fixture như bằng chứng production.

## Quy trình bắt buộc

### 1. Đọc nguồn chuẩn

Mỗi đợt đọc lại:
- Tài liệu này và [VPS_SOURCE_OF_TRUTH.md](VPS_SOURCE_OF_TRUTH.md).
- Các protocol/rollout/design docs có liên quan, nhưng chỉ dùng làm ngữ cảnh; không lấy ví dụ cũ trong `02-server-spec.md` hay tài liệu rollout làm API contract.
- Firmware hiện tại và cấu hình build liên quan.

### 2. Xác minh contract runtime an toàn

- Ghi timestamp UTC, hostname/environment (production/staging/local), server commit/version nếu xác định được, và cách xác minh.
- Chỉ đọc state production bằng GET được phép (`GET /api/v1/esp/state`) hoặc UI/monitoring read-only được phê duyệt. Không gửi sync command, reset, admin mutation, hay lệnh gameplay lên production để thử nghiệm nếu không có phê duyệt rõ ràng.
- Kiểm thử sync/commands, retry, timeout, error và các trạng thái gameplay trên staging/test world hoặc fixture. Không thay đổi gameplay production.
- Nếu thiếu token/quyền/kết nối hoặc không xác định được deployed version: dừng phần runtime check, nêu blocker; dùng implementation tests/fixtures tạm thời và ghi rằng production chưa xác minh.
- Không ghi token, cookie, session, hoặc thông tin nhận dạng riêng tư vào báo cáo/log. Redact trước khi lưu/chia sẻ.

### 3. So sánh JSON đầy đủ

Lưu/đọc toàn bộ response JSON (đã redaction), không chỉ `revision` hay delta. So sánh envelope và toàn bộ object/array theo path, bao gồm khi có/không có `null`, các trường tùy chọn, kiểu dữ liệu, cấu trúc, thứ tự/độ dài danh sách nếu có ý nghĩa, và ngữ nghĩa.

Kiểm tra tối thiểu:
- GET envelope: `protocol_version`, `world_id`, `revision`, `state`.
- State core: `world_id`, `revision`/alias nếu còn, `sync_hm`, `alert_priority`, `haptic`, `bulletin`, `base`, `scav`, `exp`, `pending_event`, `inbox`, `inbox_truncated`, `actions`, `cache.stacks`, `cache.gear`.
- Sync envelope, command fields/payloads, per-command ACK (`accepted`/`rejected`, reason/message), state sau xử lý và HTTP-level errors.
- Event pending/choices/pages, inventory, equipped gear, actions, inbox và dữ liệu ở các trạng thái khác nhau.

Không giả định payload có giới hạn byte cố định: đo kích thước thực tế trên toàn bộ fixture/state sample; đối chiếu với parser, buffer và giới hạn RAM firmware. Không cắt bỏ core fields ngầm để vừa buffer.

Dùng state có sẵn/read-only cho production. Để quan sát các trạng thái không hiện có, dùng staging/test database hoặc fixtures; không tạo chúng bằng command gameplay production.

### 4. Đánh giá Firmware Impact

Phân loại mỗi thay đổi: **None / Low / Medium / High / Breaking**. Ghi cụ thể ảnh hưởng tới parser/schema, storage/cache, outbox/idempotency, UI/action visibility, retry/error handling, buffer/RAM và tương thích ngược. Liệt kê module/file firmware cần sửa; không tự sửa firmware trong bước audit contract nếu chưa được yêu cầu.

### 5. Chốt tài liệu và build

Nếu contract/code đã đổi, cập nhật `VPS_SOURCE_OF_TRUTH.md` hoặc protocol spec đúng vai trò trước khi firmware dựa vào đó; ghi khác biệt, nguồn xác minh và trạng thái production. Nếu production chưa xác minh, giữ cảnh báo này trong báo cáo build. Sau đó chạy test/build firmware thích hợp, xem toàn bộ diff, và không coi build thành công là bằng chứng runtime contract đã khớp.

## Mẫu báo cáo cho mỗi đợt

- **Thời điểm (UTC):**
- **Environment/host:**
- **Server commit/version:** (hoặc `unknown`)
- **Runtime production:** verified / not verified — lý do:
- **Nguồn và mẫu state:** GET/fixture/staging; toàn bộ JSON đã redaction ở đâu:
- **Contract diff:**
  | JSON path / command | Trước | Sau | Loại thay đổi (added/removed/renamed/type/shape/meaning) | Nguồn xác minh |
  |---|---|---|---|---|
- **ACK/error/retry/deadline observations:**
- **Firmware Impact:** category + giải thích:
- **Firmware module/path chịu ảnh hưởng:**
- **Test/build đã chạy và kết quả:**
- **Open risks / production gaps:**

## Tiêu chí hoàn tất

- Đã đọc nguồn chuẩn và xác định đúng server/version/environment hoặc ghi rõ chưa xác minh.
- Đã so sánh toàn bộ JSON/envelope và command/ACK/error liên quan, không dựa trên field delta đơn lẻ.
- Không có production gameplay mutation trong quá trình kiểm chứng khi chưa được phê duyệt.
- Firmware Impact, paths, tests, và các rủi ro chưa đóng được ghi lại.
