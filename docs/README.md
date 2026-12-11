# Realchill — Tài liệu dự án

## Thẩm quyền tài liệu

- **Contract backend/API hiện được triển khai trong repo:** [VPS_SOURCE_OF_TRUTH.md](VPS_SOURCE_OF_TRUTH.md). Đây là nguồn chuẩn cho firmware integration; không chứng nhận VPS production/deployed image nếu chưa xác minh riêng.
- **Quy trình trước mỗi firmware build:** [ESP32_FIRMWARE_BUILD_PROCEDURE.md](ESP32_FIRMWARE_BUILD_PROCEDURE.md).
- Tài liệu thiết kế, checklist và rollout bên dưới giữ giá trị lịch sử/định hướng; không thay thế contract runtime.

## Inventory và phân loại

| Tài liệu | Phân loại | Vai trò / lưu ý |
|---|---|---|
| [VPS_SOURCE_OF_TRUTH.md](VPS_SOURCE_OF_TRUTH.md) | **KEEP** | Contract backend/API hiện tại theo code trong repo; route-scope revision, identity, sync, payload, timeout, live/dormant. Production chưa được xác minh. |
| [ESP32_FIRMWARE_BUILD_PROCEDURE.md](ESP32_FIRMWARE_BUILD_PROCEDURE.md) | **KEEP — mới** | Checklist đồng bộ contract VPS ↔ firmware trước mỗi đợt build; yêu cầu ghi rõ runtime chưa xác minh nếu không truy cập được. |
| [01-world-design.md](01-world-design.md) | **UPDATE** | Tầm nhìn và thiết kế gameplay. Không phải luật đang live hay contract API; nội dung dự kiến có thể khác backend. |
| [02-server-spec.md](02-server-spec.md) | **UPDATE** | Đặc tả server lịch sử/rationale. Ví dụ API/schema và assertion cũ không được dùng làm contract; runtime được supersede bởi VPS source of truth. |
| [03-phase2-tech-design.md](03-phase2-tech-design.md) | **UPDATE** | Thiết kế Phase 2. Migration/schema nền không đồng nghĩa gameplay Phase 2 đang live; xem TODO và VPS spec. |
| [phase2-todo.md](phase2-todo.md) | **UPDATE** | Checklist backlog. Các trạng thái triển khai là ghi chú repo; trạng thái production cần xác minh độc lập. |
| [ESP_PROTOCOL_V1_ROLLOUT.md](ESP_PROTOCOL_V1_ROLLOUT.md) | **UPDATE** | Kế hoạch rollout/migration, không phải mô tả runtime hiện tại hoặc quy trình build firmware. Các bước triển khai chỉ thực hiện khi có phê duyệt riêng. |
| [archive/01-world-design-v1.md](archive/01-world-design-v1.md) | **KEEP** | Bản thiết kế gốc lưu trữ, chỉ tham khảo lịch sử. |
| [archive/01-world-design-chatgpt.md](archive/01-world-design-chatgpt.md) | **KEEP** | Bản mở rộng thiết kế lưu trữ, chỉ tham khảo lịch sử. |

**MERGE:** Không hợp nhất/xóa nội dung thiết kế; phần tuyên bố API/runtime cũ trong `02-server-spec.md` được đánh dấu superseded về mặt thẩm quyền bởi `VPS_SOURCE_OF_TRUTH.md`.

**REMOVE:** Không có. Giữ lại tài liệu lịch sử/backlog để tránh mất quyết định và ngữ cảnh; chưa có bằng chứng đủ để xóa.

## Quy tắc sử dụng

1. Firmware/API: theo [VPS_SOURCE_OF_TRUTH.md](VPS_SOURCE_OF_TRUTH.md) và xác minh runtime theo [quy trình build](ESP32_FIRMWARE_BUILD_PROCEDURE.md).
2. Thiết kế tương lai: tham khảo `01-world-design.md`, `03-phase2-tech-design.md` và `phase2-todo.md`, nhưng xác minh trạng thái code trước khi coi là tính năng live.
3. Rollout production: `ESP_PROTOCOL_V1_ROLLOUT.md` là tài liệu vận hành riêng; không chạy các lệnh/mutations chỉ vì chúng xuất hiện trong tài liệu.
4. Tham chiếu phần cứng/firmware hiện có: [READMEesp32.md](../READMEesp32.md). Tài liệu này ngoài `docs/` và không được cập nhật trong đợt dọn docs này.
