# Tài liệu Đặc tả Dự án **Tần Số Cuối — Trạm 09 (`Realchill`)**

Bộ tài liệu đặc tả kiến trúc và triển khai theo từng khu vực cho tựa game sinh tồn hậu tận thế RTS bất đồng bộ, vận hành song song giữa **Server (VPS / Dockge)**, **Web Companion**, và thiết bị cầm tay **ESP32-S3 (`especc`)**.

---

## Mục lục Đặc tả

| STT | Tài liệu | Phạm vi | Trạng thái |
| :--- | :--- | :--- | :--- |
| **01** | [01-world-design.md](01-world-design.md) | **Kịch bản Thế giới & Luật chơi (Bản hợp nhất v2.1):** Tầm nhìn, `Realchill` + `CRISIS_PENDING`, bối cảnh Trạm 09, 4 giai đoạn triển khai, 3 hệ đe dọa (Thú / Thực vật / Phiến quân), `Foreshadowing Chain`, xã hội & tư pháp, và danh sách đầu việc bàn giao sang Backend | **Đã chốt Nhóm A — Sẵn sàng sang 02** |
| **02** | [02-server-spec.md](02-server-spec.md) | **Đặc tả Server xử lý:** Kiến trúc API độc lập thiết bị (ESP32 / Web / Android tương lai), Owner Auth + Device Token, RTS Timeline, `Daily Heartbeat` + phục hồi ngủ đông, Transaction & Idempotency, World Bootstrap, SQLite (`node:sqlite`) + Event Ledger, YAML + Zod, `Combat Resolver` I/O, Dockge | **Đã hoàn thiện Phase 1 (`15/15` test PASS)** |
| **03** | [03-phase2-tech-design.md](03-phase2-tech-design.md) | **Phase 2 Technical Design v1.1:** Audit thực tế, kiến trúc Async Side-Channel vs. Sync Core, Threat Engine, Foreshadowing, Crisis Queue (max `2`, cooldown `48h`, `36h` soft deadline), Combat Resolver 2 lớp (`hp >= 15` thủ trạm), Weather RSS/LLM opt-in, 4 External NPC, Blind Vault, Migration `003_phase2.sql` & Milestone M1–M6 | **Đã chốt v1.1 — Sẵn sàng triển khai M1** |
| **04** | `03-web-admin-spec.md` *(dự kiến)* | **Đặc tả Web Companion & Admin:** Bản đồ Point-and-Click, kho đồ Random Stat, quản lý xã hội/điều tra (GĐ3–4), ESP32 Simulator `240×135`, cấu hình RSS/tốc độ, Blind Vault chống spoil | *Đã có UI Phase 1* |
| **05** | `04-esp32-client-spec.md` *(dự kiến)* | **Đặc tả Client `GameApp` trên `especc`:** Tích hợp vào Carousel `firmware_v1`, NVS Cache + Outbox offline, Smooth Font tiếng Việt, đồng bộ Wi-Fi & tiết kiệm pin | *Sẵn sàng tích hợp sau Phase 1/2* |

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
