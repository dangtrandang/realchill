# Tài liệu Đặc tả Dự án **Tần Số Cuối — Trạm 09 (`Realchill`)**

Bộ tài liệu đặc tả kiến trúc và triển khai theo từng khu vực cho tựa game sinh tồn hậu tận thế RTS bất đồng bộ, vận hành song song giữa **Server (VPS / Dockge)**, **Web Companion**, và thiết bị cầm tay **ESP32-S3 (`especc`)**.

---

## Mục lục Đặc tả

| STT | Tài liệu | Phạm vi | Trạng thái |
| :--- | :--- | :--- | :--- |
| **01** | [01-world-design.md](01-world-design.md) | **Kịch bản Thế giới & Luật chơi (Bản hợp nhất v2.1):** Tầm nhìn, `Realchill` + `CRISIS_PENDING`, bối cảnh Trạm 09, 4 giai đoạn triển khai, 3 hệ đe dọa (Thú / Thực vật / Phiến quân), `Foreshadowing Chain`, xã hội & tư pháp, và danh sách đầu việc bàn giao sang Backend | **Đã chốt Nhóm A — Sẵn sàng sang 02** |
| **02** | [02-server-spec.md](02-server-spec.md) | **Đặc tả Server xử lý:** Kiến trúc API độc lập thiết bị (ESP32 / Web / Android tương lai), Owner Auth + Device Token, RTS Timeline, `Daily Heartbeat` + phục hồi ngủ đông, Transaction & Idempotency, World Bootstrap, SQLite (`node:sqlite`) + Event Ledger, YAML + Zod, `Combat Resolver` I/O, Dockge | **Đã chốt v1.1 — Triển khai Phase 1** |
| **03** | `03-web-admin-spec.md` | **Đặc tả Web Companion & Admin:** Bản đồ Point-and-Click, kho đồ Random Stat, quản lý xã hội/điều tra (GĐ3–4), ESP32 Simulator `240×135`, cấu hình RSS/tốc độ, Blind Vault chống spoil | *Chờ chốt 02* |
| **04** | `04-esp32-client-spec.md` | **Đặc tả Client `GameApp` trên `especc`:** Tích hợp vào Carousel `firmware_v1`, NVS Cache + Outbox offline, Smooth Font tiếng Việt, đồng bộ Wi-Fi & tiết kiệm pin | *Chờ chốt 02* |

---

## Lưu trữ Bản tham khảo (`docs/archive/`)

Các bản thiết kế trước khi hợp nhất được lưu giữ nguyên vẹn để đối chiếu khi cần:
- [archive/01-world-design-v1.md](archive/01-world-design-v1.md) — Bản nháp thiết kế gốc v1.
- [archive/01-world-design-chatgpt.md](archive/01-world-design-chatgpt.md) — Bản mở rộng tầm nhìn xã hội, tư pháp và câu hỏi đánh giá kiến trúc.

---

## Tài liệu tham chiếu phần cứng

- Đặc tả phần cứng & firmware hiện tại của thiết bị cầm tay: [../READMEesp32.md](../READMEesp32.md)
  - Board: **TENSTAR ROBOT TS-ESP32-S3** (`ESP32-S3FH4R2` — 4MB Flash, 2MB PSRAM)
  - Màn hình: ST7789 `240×135` (Smooth Font `vn_font_14`, `vn_font_16`)
  - Điều khiển: Rotary Encoder HW-040 + Motor rung Haptic + Wi-Fi/Automatic Light Sleep/Deep Sleep
