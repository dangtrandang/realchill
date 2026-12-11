# REALCHILL — Phase 2 TODO Checklist (M2 → M6)

> **Trạng thái / thẩm quyền:** Đây là checklist thiết kế và backlog, không phải contract gameplay live hoặc xác nhận trạng thái VPS production. Các mốc DONE/test counts cần đối chiếu với repo; production deployment chưa được xác minh trong tài liệu này. Xem [VPS_SOURCE_OF_TRUTH.md](VPS_SOURCE_OF_TRUTH.md) để biết phần nào đang live/dormant theo code.

Tài liệu theo dõi công việc còn lại cho **Phase 2** dựa trên [03-phase2-tech-design.md](03-phase2-tech-design.md) (`v1.1`).

---

## Trạng thái tổng quan

- **Phase 1:** COMPLETE (15/15 tests PASS, đã kiểm thử thực tế).
- **Deploy VPS:** Trạng thái production **chưa xác minh** trong lần rà soát docs này; không dùng dòng checklist/repo làm bằng chứng deployment hiện tại.
- **Phase 2 — nền tảng M1 + roster extension:** `003_phase2.sql` tạo schema Phase 2; `006_roster_reserve_candidate.sql` bổ sung candidate dự bị an toàn cho world cũ. Web cho phép tuyển candidate và chọn member khi dispatch, nhưng roster conversion từ cư dân thuộc Giai đoạn 3. **M2 đang triển khai một phần** (deterministic weather, heartbeat modifiers, RSS keyword path và UI Admin cơ bản); LLM, kiểm thử riêng và kiểm tra an toàn RSS còn thiếu. **M3–M6 chưa hoàn thành** (threat/crisis, Combat v2, External NPC, Blind Vault và UI gameplay).

---

## 5 Quyết định Phase 2 đã khóa (Bắt buộc giữ nguyên từ M2–M6)

1. **Base Defender Safety (`hp >= 15`):** Scavenger phòng thủ tại Trạm 09 không thể tử vong tại căn cứ; thua nặng tối đa xuống sàn `hp = 15` (trọng thương). Luật tử vong `FAILED_DEAD` (`hp <= 0`) chỉ giữ cho Expedition ngoài đường.
2. **Roaming Raiders `36h` Deadline:** Quá 36h mất ưu đãi đàm phán mềm, chi phí cống nạp `NEGOTIATE` tăng `+25%`; Crisis vẫn giữ `CRISIS_PENDING`, không tự thua/tấn công/cướp. Web & ESP32 phải hiển thị rõ chi phí/hậu quả trước khi xác nhận.
3. **Base Defense Recovery:** `defense` không tự hồi thụ động; dùng lệnh `FORTIFY_BASE` (`scrap_metal + power`), phải hiển thị rõ chi phí & lượng `defense` hồi trước khi xác nhận, chi phí không tạo softlock.
4. **RSS / LLM Default OFF:** Mặc định tắt cả RSS và LLM (`0`); game chạy đầy đủ 100% bằng YAML fallback & `DeterministicRng`. Cho phép bật/cấu hình độc lập qua Admin/`.env`; lỗi/timeout bên ngoài không được chặn Heartbeat, catch-up hay giao dịch game.
5. **Building Condition:** `DAMAGED` và `CONTAMINATED` giảm `50%` sản lượng công trình ở `applyDailyHeartbeat`, không hạ `level`, chỉ khôi phục về `INTACT` sau `REPAIR_BUILDING`. Chi phí sửa tỷ lệ theo cấp và chỉ dùng tài nguyên Tầng 1 + `power <= 8` (chống softlock).

---

## Milestone M2 — Weather Engine & RSS Side-Channel
*Phụ thuộc: M1*

- [x] Tạo `server/src/engine/weather.ts`:
  - [x] Hỗ trợ đủ 12 mã thời tiết trong `weather_p2.yaml`.
  - [x] Hàm chọn thời tiết `DETERMINISTIC_FALLBACK` theo `(world_seed, dayKey)`.
  - [x] Helper đọc/gán `daily_weather` theo `dayKey`; catch-up áp dụng dự báo deterministic nếu chưa có RSS.

- [ ] Tạo `server/src/services/weather-ingest.ts`:
  - [ ] Kéo RSS tối đa 3 URL ngoài `withTx()` (timeout cứng, không chặn Heartbeat / transaction).
  - [ ] Chuẩn hóa/xác thực dữ liệu qua `RSS_LLM` (khi bật) hoặc `RSS_KEYWORD`, lỗi/HTML rác/JSON sai tự fallback `DETERMINISTIC_FALLBACK`.
  - [ ] Ghi `WEATHER_ASSIGNED` vào `event_ledger` (append-only, không ghi trùng cho cùng `day_key`).
- [x] Nối Weather modifiers vào `applyDailyHeartbeat` (`resource-cycle.ts`) và `expedition.ts` (vẫn giữ sàn `Realchill >= 10` và `solar_grid` sạc phục hồi).

- [ ] Thêm Admin API (`server/src/api/...`):
  - [x] `PATCH /api/v1/admin/rss` (bật/tắt `rss_enabled`, cập nhật tối đa 3 URL RSS).
  - [ ] `PATCH /api/v1/admin/llm` (chưa triển khai; provider chưa được cấu hình).
  - [x] `POST /api/v1/admin/weather/refresh` (kéo RSS ngoài transaction; chỉ ghi kết quả đã phân loại trong transaction).
  - [x] Web Admin có thể cấu hình feeds, bật/tắt RSS và trigger refresh thủ công.

- [ ] Bổ sung test M2 (`server/tests/phase2-m2.test.ts`):
  - [ ] Đủ 12 mã thời tiết & modifier sản lượng/thám hiểm.
  - [ ] Mock HTTP timeout / 500 / HTML rác / LLM JSON sai → fallback deterministic, không văng exception, không chặn `withTx()`.

---

## Milestone M3 — Threat Engine, Foreshadowing & Crisis Queue
*Phụ thuộc: M1, M2*

- [ ] Tạo `server/src/engine/threat-crisis.ts`:
  - [ ] Quản lý 3 hệ đe dọa (`mutant_beast`, `mutant_flora`, `roaming_raiders`).
  - [ ] Tính áp lực theo `Daily Heartbeat` (`pressure_next = clamp(0, 150, ...)`).
  - [ ] Cộng áp lực theo khu vực vừa đi (`zone.threat_exposure`) sau `CLAIM_EXPEDITION` / `FAILED_DEAD`, tuyệt đối không nhân theo level công trình.
  - [ ] Foreshadowing causality: qua ngưỡng `T1=35` (`FORESHADOW_1`) và `T2=70` (`FORESHADOW_2`), ghi `foreshadowing_clues` + `event_ledger` (`THREAT_FORESHADOW_STAGE_1`, `THREAT_FORESHADOW_STAGE_2`), hợp nhất cảnh báo cùng nguồn.
  - [ ] Crisis Queue: ngưỡng `100`, giới hạn tối đa `2` `CRISIS_PENDING`; nếu đầy `2/2` thì đóng băng hệ mới ở `QUEUED_FROZEN` (`CRISIS_FROZEN_QUEUE_FULL`); khi giải quyết 1 crisis, tự thăng cấp hệ đang đóng băng (`CRISIS_PROMOTED_FROM_FROZEN`).
  - [ ] Cooldown `48h` thực (chia `time_scale`) tính riêng cho từng hệ đe dọa.
  - [ ] Roaming Raiders 36h soft deadline (`tribute_surcharge_active` `+25%`, không tự thua).
- [ ] Tích hợp `Threat Engine` vào `advanceWorldTo()` (`catchup.ts`) đúng thứ tự ngày bỏ lỡ; gộp `OFFLINE_CATCHUP_SUMMARY` thành 1 dòng ngắn khi `pendingHeartbeats.length > 1`.
- [ ] Triển khai commands mới trong `command-handler.ts` & `command-types.ts`:
  - [ ] `MITIGATE_THREAT` (`THREAT_MITIGATED`)
  - [ ] `REPAIR_BUILDING` (`BUILDING_REPAIRED`, khôi phục `condition = 'INTACT'`)
  - [ ] `FORTIFY_BASE` (`BASE_FORTIFIED`, tăng `base_resources.defense` bằng `scrap_metal + power`)
- [ ] Cập nhật `GET /api/v1/esp/state` (`state-view.ts`):
  - [ ] Thêm `pending_crisis` khi `alert_priority === 'CRISIS'`.
  - [ ] Hiển thị chi phí & lượng khôi phục ngắn gọn cho `FORTIFY_BASE` / `REPAIR_BUILDING` trong `actions[]`.
  - [ ] Đảm bảo hard cap `<= 3,584` UTF-8 bytes và thứ tự cắt giữ nguyên `pending_crisis` / `pending_event`.
- [ ] Bổ sung test M3 (`server/tests/phase2-m3.test.ts`):
  - [ ] Chứng minh causality `>= 2` dấu hiệu trước khi tạo `CRISIS_PENDING`.
  - [ ] Queue `2/2` freeze + auto-promote + cooldown `48h` riêng từng hệ.
  - [ ] Tua đồng hồ 30 ngày offline: không sập Trạm 09, không chết Scavenger tại nhà, tối đa 2 `CRISIS_PENDING`, chỉ 1 `OFFLINE_CATCHUP_SUMMARY`.
  - [ ] Payload `GET /api/v1/esp/state <= 3,584` B ngay cả khi có đồng thời `CRISIS_PENDING` + `WAITING_ORDER`.

---

## Milestone M4 — Combat Resolver v2 (Field & Base Crisis)
*Phụ thuộc: M1, M3*

- [ ] Tạo `server/src/engine/combat-resolver-v2.ts` thay thế `NoopPhase1CombatResolver`:
  - [ ] Tách biệt hoàn toàn Lớp 1 (`base_defense` vs `threat_score`, `defense_ratio`) và Lớp 2 (`force_score` / `combat_power`).
  - [ ] Điều kiện tham gia của Scavenger (`IDLE`, ở căn cứ, `hp > 30`, có trang bị không hỏng sạch); nếu không đạt thì `scavengerDefender = null`.
  - [ ] Áp dụng **Base Defender Safety**: phòng thủ thất bại tại căn cứ tối đa xuống sàn `hp = 15`.
  - [ ] Giữ sàn tài nguyên `>= 10` khi trừ tài nguyên căn cứ (`VICTORY | PARTIAL_WIN | RETREATED | DEFEATED`).
  - [ ] Áp dụng `BUILDING_CONDITION_CHANGED` (`DAMAGED` / `CONTAMINATED`) khi bị chọc thủng, không hạ level.
  - [ ] Sử dụng `DeterministicRng` theo seed để tái tạo kết quả 100%.
- [ ] Triển khai command `RESOLVE_CRISIS` (`CRISIS_RESOLVED`), kích hoạt cooldown 48h riêng cho hệ vừa xử lý và thăng cấp `QUEUED_FROZEN` nếu còn.
- [ ] Thêm nhánh `FIELD_COMBAT` (`FIELD_COMBAT_RESOLVED`) trong `expedition.ts`, cho phép rớt `mutant_tissue` và `mutant_herb`.
- [ ] Bổ sung test M4 (`server/tests/phase2-m4.test.ts`):
  - [ ] Determinism với cùng seed + input.
  - [ ] Scavenger đang đi thám hiểm hoặc `hp <= 30` bị loại khỏi Lớp 2.
  - [ ] Defender tại căn cứ không bao giờ tụt dưới `hp = 15`.
  - [ ] Tài nguyên căn cứ không bao giờ tụt dưới sàn `10` sau combat thua.

---

## Milestone M5 — External NPCs & Blind Vault
*Phụ thuộc: M1, M2, M4*

- [ ] Tạo `server/src/engine/npc.ts`:
  - [ ] Khởi tạo & xoay vòng vị trí 4 External NPCs (`old_hung`, `red_crow`, ...) theo `dayKey`.
  - [ ] Lưu bền vững `trust_score`, `attitude`, `flags`, `memory_summary` qua nhiều đời Scavenger.
  - [ ] Liên kết uy tín (`old_hung` / `red_crow`) với chi phí `NEGOTIATE` của `roaming_raiders`.
  - [ ] Triển khai command `NPC_TRADE` (`NPC_TRADED`) và nhánh `EXTERNAL_NPC` (`NPC_ENCOUNTER_RESOLVED`) trong thám hiểm.
- [ ] Tạo `server/src/engine/blind-vault.ts` & `server/src/services/blind-vault-gen.ts`:
  - [ ] Khám phá theo `p_discover` khi đi thám hiểm (chỉ xét khi chưa có `corpse_beacon` / encounter thường).
  - [ ] Zod Guardrails chặn JSON bẩn từ LLM (sai `item_id`, `hp_delta` vượt khung Tier, `epic` ở Tier 1, `page > 140` chars); fallback sang `blind_vault_fallback.yaml`.
  - [ ] Ghi `BLIND_VAULT_RESOLVED` vào `event_ledger`.
- [ ] Thêm Admin API (`GET /api/v1/admin/blind-vault/stats`, `POST /api/v1/admin/blind-vault/generate`) — **không bao giờ** trả `payload_json` khi `status === 'SEALED'`.
- [ ] Cập nhật Web state payload: `external_npcs[]` và `blind_vault_progress` (chỉ bộ đếm).
- [ ] Bổ sung test M5 (`server/tests/phase2-m5.test.ts`):
  - [ ] Trust NPC bền qua cái chết của Scavenger đời 1 → đời 2.
  - [ ] Blind Vault validator từ chối 100% JSON bẩn và stats API không làm rò rỉ `SEALED`.

---

## Milestone M6 — Web Companion UI Sync & ESP32 Sync
*Phụ thuộc: M2–M5*

- [ ] Cập nhật Web Companion (`web/src/...` — giữ nguyên phong cách **Sepia Parchment / Bunker Dossier**):
  - [ ] Hiển thị thời tiết ngày hôm nay (`daily_weather`) và tác động lên Trạm 09 / thực địa.
  - [ ] Hiển thị chuỗi dấu hiệu Foreshadowing, danh sách Crisis (`CRISIS_PENDING` tối đa 2), cảnh báo mốc `36h` `+25%` của `roaming_raiders` trước khi xác nhận.
  - [ ] Giao diện `FORTIFY_BASE`, `REPAIR_BUILDING` (hiển thị rõ `DAMAGED` / `CONTAMINATED`, mức giảm `-50%` và chi phí sửa), `MITIGATE_THREAT`.
  - [ ] Giao diện External NPCs (trust, memory, trade) và bộ đếm tiến độ Blind Vault (ẩn nội dung `SEALED`).
  - [ ] Bảng điều khiển Admin Phase 2 (bật/tắt RSS & LLM độc lập, nhập 3 URL RSS, refresh weather, generate Blind Vault).
- [ ] Đồng bộ ESP32 Simulator (`EspSimulatorTab.tsx`) & Firmware `especc` (`GameApp`):
  - [ ] Hiển thị & xử lý `pending_crisis` (`RESOLVE_CRISIS`) khi `alert_priority === 'CRISIS'`, hiển thị rõ cảnh báo `+25%` & chi phí `FORTIFY_BASE`/`REPAIR_BUILDING`.
- [ ] Chạy kiểm thử nghiệm thu cuối toàn Phase 2:
  - [ ] `server`: `npm run typecheck`, `npm run build`, toàn bộ `phase1-*` + `phase2-*` tests PASS.
  - [ ] `web`: `npm run typecheck`, `npm run build` PASS.
  - [ ] Test restart persistence (đóng/mở SQLite WAL không mất Crisis, Threat, NPC memory, Blind Vault).

---

## Lệnh kiểm tra chuẩn sau mỗi Milestone

```powershell
cd c:\Users\Dang\Desktop\antigravity\Realchill\server
npm run typecheck; npm run build; npm test

cd c:\Users\Dang\Desktop\antigravity\Realchill\web
npm run typecheck; npm run build
```
