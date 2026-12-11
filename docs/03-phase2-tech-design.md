# 03 — Phase 2 Technical Design v1.1 (`Realchill Server & Protocol`)

> **Trạng thái / thẩm quyền:** Đây là tài liệu thiết kế Phase 2, không phải contract runtime. Migration/schema/config tồn tại không chứng minh gameplay tương ứng đang hoạt động; theo implementation snapshot [VPS_SOURCE_OF_TRUTH.md](VPS_SOURCE_OF_TRUTH.md), các hệ gameplay Phase 2 được nêu là dormant nếu chưa nối vào API/gameplay flow. M1 đã có nền tảng/schema; M2–M6 vẫn là thiết kế/backlog theo [phase2-todo.md](phase2-todo.md). Firmware/API phải theo VPS source of truth.
>
> **Tài liệu nguồn thiết kế:** [01-world-design.md](01-world-design.md) · [02-server-spec.md](02-server-spec.md). Các trạng thái/test counts dưới đây là ghi nhận tài liệu/repo, không xác nhận production.
>
> **Phạm vi tài liệu này:** Đặc tả kỹ thuật cho 7 hệ Phase 2 (`Threat Engine`, `Foreshadowing System`, `Crisis Queue`, `Combat Resolver`, `Weather Engine`, `External NPC`, `Blind Vault`), cộng với mở rộng vòng sử dụng điện và roster Scavenger hiện có. Cư dân, chuyển role từ cư dân sang Scavenger, dân số/sức chứa và người tị nạn thuộc Giai đoạn 3. Không thay đổi luật `Realchill`; VPS là authority duy nhất, client chỉ hiển thị và gửi lệnh.

---

## Quy ước Nhãn Trạng thái (Bắt buộc)

Mỗi thành phần, bảng DB, hàm hoặc cơ chế trong tài liệu này đều được gắn nhãn trung thực theo đúng hiện trạng codebase:

| Nhãn | Ý nghĩa thực tế trong repo |
| :--- | :--- |
| **`[Đã có trong code]`** | Đã triển khai chạy thật và được kiểm thử trong Phase 1 (`server/src/`, `001_init.sql`, `002_decoded_tapes.sql`). |
| **`[Mới là Interface / Stub]`** | Chỉ mới có interface/class no-op trong `server/src/extensions/` hoặc bảng rỗng trong DB; **chưa có logic gameplay thật**. |
| **`[Cần chỉnh sửa nhỏ]`** | Code Phase 1 đang chạy cần mở rộng tương thích ngược (additive) để nối Phase 2. |
| **`[Cần triển khai mới]`** | Module, migration, YAML config, API hoặc test cần xây mới ở Phase 2. |
| **`[Đã thống nhất — P2]`** | Quyết định thiết kế Phase 2 đã được Trạm trưởng phê duyệt chính thức (`v1.1`), bắt buộc tuân thủ khi triển khai M1–M6. |

---

## 1. Audit Kiến Trúc Hiện Tại (Code Thực Tế vs. Thiết Kế Cũ)

### 1.1. Bảng Kiểm kê Hiện trạng Codebase

| Thành phần / File | Trạng thái | Chi tiết quan sát trực tiếp trong code |
| :--- | :--- | :--- |
| `server/src/clock/catchup.ts` (`advanceWorldTo`) | **`[Đã có trong code]`** | Chạy đồng bộ bên trong `withTx()` (`BEGIN IMMEDIATE`). Gom các mốc `Daily Heartbeat` (`06:00 GMT+7`) và pha chuyến đi theo thứ tự thời gian tăng dần, có `OFFLINE_CATCHUP_SUMMARY` khi vắng `> 1` ngày. |
| `server/src/rng/deterministic-rng.ts` (`DeterministicRng`) | **`[Đã có trong code]`** | SHA-256 + Mulberry32 PRNG (`nextFloat`, `nextInt`, `pickOne`, `pickWeighted`, `pickUnique`). Cấm `Math.random()`. |
| `server/src/engine/ledger.ts` (`appendLedger`) | **`[Đã có trong code]`** | Append-only vào `event_ledger` với `preconditions_json`, `facts_json`, `outcome_json`, `consequences_json`, `seed`, `summary_short <= 140` chars. |
| `server/src/commands/command-handler.ts` | **`[Đã có trong code]`** | Xử lý 11 lệnh Phase 1 trong `withTx()`, dedup qua `command_idempotency(world_id, idempotency_key)`, hỗ trợ `SKIPPED_STALE` khi sync batch Outbox. |
| `server/src/engine/resource-cycle.ts` (`recomputeHibernationState`, `applyDailyHeartbeat`) | **`[Đã có trong code]`** / **`[Cần chỉnh sửa nhỏ]`** | Đã chạy đủ sản xuất → tiêu hao → sàn ngủ đông `10` → phục hồi qua `solar_grid`. **Vấn đề:** `recomputeHibernationState()` ghi đè cứng `buildings.status` thành `'ACTIVE'` hoặc `'PAUSED_HIBERNATION'` (sẽ xóa mất trạng thái hỏng nếu dùng chung cột `status`). |
| `server/src/db/migrations/001_init.sql` (`crises`, `threat_cooldowns`) | **`[Mới là Interface / Stub]`** | Đã tạo sẵn 2 bảng `crises` và `threat_cooldowns`, nhưng **chưa có engine đọc/ghi thật** (chỉ có 1 row test chèn tay trong `phase1-product.test.ts`). |
| `server/src/db/migrations/002_decoded_tapes.sql` | **`[Đã có trong code]`** | Đã dùng số thứ tự migration `002` cho bảng `decoded_tapes`. |
| `server/src/extensions/combat-resolver.ts` (`ICombatResolver`, `isEligibleBaseDefender`) | **`[Mới là Interface / Stub]`** | `isEligibleBaseDefender()` đã kiểm tra đúng `status === 'IDLE'`, `hp > 30`, có đồ `durability > 0`. Tuy nhiên `NoopPhase1CombatResolver` luôn trả về `RETREATED` với delta = `0` và **chưa được engine gọi ở bất kỳ đâu**. |
| `server/src/extensions/crisis-queue.ts` (`ICrisisQueueService`) | **`[Mới là Interface / Stub]`** | Chỉ có 2 hàm đọc no-op (`getPendingCrises`, `canTriggerThreat`); **thiếu hoàn toàn** hàm tạo/gộp/đóng băng/thăng cấp/giải quyết Crisis và thiếu bảng lưu áp lực đang đóng băng khi hàng đợi đầy `2/2`. |
| `server/src/extensions/narrator.ts` (`INarratorService`, `YamlTemplateNarrator`) | **`[Mới là Interface / Stub]`** | Chỉ có 1 hàm `narrate()` scope `'encounter' | 'weather' | 'npc'` và hiện **chưa được `expedition.ts` gọi**. |
| `server/src/api/state-view.ts` (`buildCoreWorldState`, `buildEspState`) | **`[Đã có trong code]`** / **`[Cần chỉnh sửa nhỏ]`** | `buildEspState()` đã đọc `crises` (`status = 'CRISIS_PENDING'`) để nâng `alert_priority = 'CRISIS'`, `haptic = 'DANGER'`, và nén payload `<= 3,584` B; nhưng **chưa có trường `pending_crisis`** cho ESP32 hiển thị/chọn phương án xử lý. |

### 1.2. Bảy Mâu thuẫn & Thiếu sót Phát hiện qua Audit Code

1. **Xung đột cột `buildings.status` khi hỏng công trình:**
   * Thiết kế cũ (`001_init.sql` dòng 229) ghi chú `buildings.status` có thể là `ACTIVE | PAUSED_HIBERNATION | DAMAGED (P2+)`.
   * Thực tế code tại `server/src/engine/resource-cycle.ts` dòng 55–59 ghi đè vô điều kiện `buildings.status` thành `'ACTIVE'` / `'PAUSED_HIBERNATION'` mỗi lần `recomputeHibernationState()` chạy (kể cả khi `useItem` hoặc `craftItem`).
   * **Hướng xử lý dứt điểm:** Giữ `buildings.status` chuyên cho trạng thái vận hành nguồn (`ACTIVE | PAUSED_HIBERNATION`), và thêm cột **`buildings.condition`** (`INTACT | DAMAGED | CONTAMINATED`) trong migration Phase 2 để công trình vừa bị hư hại/nhiễm bẩn vừa không bị ngủ đông ghi đè mất trạng thái.

2. **Ranh giới Sync `withTx()` vs. Async RSS / LLM (`node:sqlite`):**
   * `advanceWorldTo()` và toàn bộ `engine/` đang chạy **đồng bộ (synchronous)** bên trong `withTx()` (`BEGIN IMMEDIATE` trên `node:sqlite`).
   * **Cấm tuyệt đối** gọi HTTP kéo RSS hoặc gọi API LLM bên trong `advanceWorldTo()` hoặc `withTx()` vì sẽ giữ write-lock SQLite, gây timeout đa thiết bị và phá tính deterministic khi offline catch-up.
   * **Hướng xử lý:** Tách **Async I/O Side-Channel** (`WeatherIngestService` lúc Cron `06:00 GMT+7` hoặc Admin trigger; `PreGenNarrator` trước/sau transaction) chỉ làm nhiệm vụ nạp & chuẩn hóa văn bản vào SQLite cache; toàn bộ `advanceWorldTo()` luôn chạy **100% đồng bộ, deterministic** và rơi về YAML/PRNG fallback nếu cache chưa có.

3. **Thiếu trường I/O trên `ICombatResolver` (`combat-resolver.ts`):**
   * `ScavengerCombatInput` hiện thiếu `zoneTier`, `stamina`/`radiation` penalty context, `weatherModifiers`, `preparedMitigationPct` (từ Foreshadowing), và `consumableEffects`.
   * `BaseDefenseInput` hiện thiếu `buildingConditions`, `weatherModifiers`, `preparedMitigationPct`, và `threatPressureLevel`.
   * `CombatOutcome` thiếu `damagedBuildingId`, `buildingConditionAfter`, `extraDurationSec` (cho `mutant_flora` trói chân), `lootItems` (như `mutant_tissue`, `mutant_herb`, `battery_cell`), `gearDropRarity`, và `tributePaid`.

4. **Thiếu hoàn toàn Persistence cho Threat State & Frozen Pressure trên `ICrisisQueueService`:**
   * Tài liệu `01-world-design.md` chốt: *"Khi hàng đợi đầy (`2/2`): Áp lực mới phải được giữ ở trạng thái chờ hoặc tạm đóng băng — tuyệt đối không âm thầm xóa nguyên nhân sự kiện"*.
   * Bảng `crises` + `threat_cooldowns` hiện tại không lưu được mức áp lực (`pressure`), giai đoạn cảnh báo (`FORESHADOW_1`, `FORESHADOW_2`), hay trạng thái đóng băng (`QUEUED_FROZEN`) trước khi thành `CRISIS_PENDING`. Cần bảng mới `threat_states` và `foreshadowing_clues`.

5. **Đánh số Migration lệch với `02-server-spec.md` cũ:**
   * `02-server-spec.md` mục 4.2 từng dự kiến `002_phase2.sql`, nhưng Phase 1 đã dùng `002_decoded_tapes.sql`.
   * **Chốt:** Migration của Phase 2 phải mang tên **`003_phase2.sql`**.

6. **Tên chuẩn `threat_system` & Lỗ hổng hồi phục `defense` / sửa công trình:**
   * Trong `combat-resolver.ts` và `01-world-design.md`, 3 hệ đe dọa chuẩn là `mutant_beast`, `mutant_flora`, `roaming_raiders` (lưu ý `phase1-product.test.ts` từng chèn `'mutant_fauna'` để test stub; khi triển khai Phase 2 phải dùng `'mutant_beast'` thống nhất trong Zod schema & DB).
   * Hiện Phase 1 chưa có lệnh khôi phục `base_resources.defense` (khi bị thú/phiến quân đánh tụt) và chưa có lệnh sửa công trình (`DAMAGED` / `CONTAMINATED`). Phase 2 cần bổ sung `FORTIFY_BASE` và `REPAIR_BUILDING`.

7. **ESP32 Payload & Ngôn ngữ hiển thị:**
   * `EspStatePayload` hiện chỉ mới có `alert_priority: 'CRISIS'` nhưng chưa có object `pending_crisis` (title, threat_system, severity, pages, choices) và action `RESOLVE_CRISIS` / `MITIGATE_THREAT` để người chơi xử lý khủng hoảng trực tiếp từ mạch cầm tay.

---

## 2. Kiến Trúc Tổng Thể, Luồng Tích Hợp & Dependency Graph

### 2.1. Luồng Tích hợp Tham chiếu (`Async Side-Channel` + `Sync Core Engine`)

```mermaid
flowchart TD
    subgraph ASYNC ["Async I/O Side-Channel (Không giữ SQLite lock)"]
        CRON["Cron 06:00 GMT+7 / Admin Trigger"] --> RSS["WeatherIngestService: Fetch RSS (timeout 8s, <=256KB)"]
        RSS -->|"RSS OK + LLM bật"| LLM["INarratorService (JSON + Zod Guardrails)"]
        RSS -->|"RSS lỗi / Offline"| KW["Keyword Fallback / Deterministic PRNG"]
        LLM -->|"Lỗi / Schema fail"| KW
        KW --> DBW["Lưu daily_weather (day_key)"]
        LLM --> DBW
        PREGEN["Blind Vault / Narration Pre-gen (Zod Guardrails)"] --> DBBV["Lưu blind_vault_entries / narration_cache"]
    end

    subgraph SYNC ["Sync Authoritative Core — Bên trong withTx()"]
        REQ["API Request / advanceWorldTo(nowUtcMs)"] --> HB["Daily Heartbeat (06:00 GMT+7)"]
        DBW -.->|"Đọc đồng bộ theo day_key (thiếu -> YAML Fallback)"| HB
        HB --> WE["Weather Modifiers (Tài nguyên / Xạ / Threat Bias)"]
        WE --> TE["Threat Engine (mutant_beast, mutant_flora, roaming_raiders)"]
        TE --> FS["Foreshadowing System (>= 2 dấu hiệu nhân quả)"]
        FS -->|"Chưa đủ 2 dấu hiệu / Còn chuẩn bị"| EL["Event Ledger (Append-Only)"]
        FS -->|"Đủ >= 2 dấu hiệu -> Bùng phát"| CQ["Crisis Queue (Max 2 CRISIS_PENDING, Cooldown 48h/hệ)"]
        CQ -->|"Queue 2/2 đầy"| FRZ["QUEUED_FROZEN (Đóng băng trong threat_states)"]
        CQ -->|"Queue < 2"| CP["CRISIS_PENDING (Chờ Player Decision)"]
        PDEC["Command: RESOLVE_CRISIS / REPLY_EVENT / MITIGATE_THREAT"] --> CR["Combat Resolver v2 (DeterministicRng + 2-Layer)"]
        CP --> PDEC
        NPC["External NPCs (old_hung, dr_mai, tuan_spark, red_crow)"] <-->|"Trust / Trade / Raiders"| TE
        EXP["Expedition 4-Phase + Blind Vault Hooks"] <--> CR
        EXP <--> NPC
        CR --> EL
        EL --> WS["World State (base_resources, buildings.condition, scavengers, gear)"]
    end
```

### 2.2. Dependency Graph Giữa Các Module (`server/src/`)

```text
api/* (core-routes, esp-routes, admin-routes, state-view)
  ├── calls ──> commands/command-handler.ts (withTx + idempotency + advanceWorldTo)
  ├── calls ──> services/weather-ingest.ts (ASYNC — ngoài withTx)
  └── calls ──> services/blind-vault-gen.ts (ASYNC — ngoài withTx)

clock/catchup.ts (advanceWorldTo — SYNC)
  ├── engine/weather.ts (đọc daily_weather hoặc fallback deterministic theo day_key)
  ├── engine/resource-cycle.ts (áp dụng weather modifiers lên sản xuất/tiêu hao/tẩy xạ)
  ├── engine/npc.ts (xoay vòng vị trí 4 External NPC theo Daily Heartbeat)
  ├── engine/expedition.ts (tính pha chuyến đi, gắn Field Combat / External NPC / Blind Vault)
  └── engine/threat-crisis.ts (Threat Pressure -> Foreshadowing -> Crisis Queue / Promote Frozen)

engine/* (PURE SYNC — cấm import Fastify, fetch, LLM)
  ├── rng/deterministic-rng.ts
  ├── engine/combat-resolver-v2.ts (triển khai ICombatResolver)
  ├── engine/ledger.ts
  └── config/yaml-loader.ts (GameConfig đã validate Zod)
```

---

## 3. Thiết kế Chi tiết 7 Hệ thống Phase 2

### 3.1. Threat Engine (`mutant_beast`, `mutant_flora`, `roaming_raiders`) `[Cần triển khai mới]`

#### Nguyên tắc Bất biến Tuân thủ
1. **Không phạt nâng cấp căn cứ:** Công thức tích tụ áp lực **tuyệt đối không** nhân hệ số theo cấp độ `radio_station`, `workbench`, `water_purifier`, `hydroponic_garden`, `solar_grid` hay tổng tài nguyên trong kho.
2. **Tách biệt nguyên nhân & khắc chế của 3 hệ:**

| `threat_system` | Nguồn phát sinh áp lực (Có nhân quả) | Tác động ngoài đường (`Field`) | Tác động lên Trạm 09 (`Base Crisis`) | Khắc chế & Phần thưởng |
| :--- | :--- | :--- | :--- | :--- |
| **`mutant_beast`** *(Áp lực Môi trường — Vật lý)* | • Thời tiết `ANOMALY_SPIKE` / `SOLAR_FLARE`<br>• Tích tụ tự nhiên khi đi các khu có thú (`old_tenement`, `abandoned_market`, `flooded_metro`, `container_port`) | Đánh nhanh, sát thương `hp` cao, mòn độ bền giáp (`armor`) | Đột kích cửa hầm/lỗ thông gió: trừ `defense`, có thể làm `buildings.condition = 'DAMAGED'` (ngẫu nhiên `solar_grid` hoặc `workbench`), gây thương tích cho Scavenger đang thủ trạm | • Khắc chế: `combat_power`, `evasion`, `defense`, `MITIGATE_THREAT` (gia cố bẫy)<br>• Thưởng: **`mutant_tissue`** |
| **`mutant_flora`** *(Áp lực Môi trường — Sinh học)* | • Thời tiết `TOXIC_FOG` / `ACID_RAIN`<br>• Đi các khu ẩm/độc (`abandoned_market`, `field_hospital`, `flooded_metro`, `research_lab`) | Phát tán bào tử tăng `radiation`, quấn rễ kéo dài `return_sec` (`extraDurationSec`), ăn mòn giáp | Xâm lấn âm thầm đường ống: chuyển `water_purifier` và/hoặc `hydroponic_garden` sang `condition = 'CONTAMINATED'` (giảm `50%` sản lượng tới khi tẩy) | • Khắc chế: `rad_resist`, `filter_mask`, `rad_suit`, `MITIGATE_THREAT` (xả tẩy bằng `clean_water`/`rad_away`)<br>• Thưởng: **`mutant_herb`** |
| **`roaming_raiders`** *(Áp lực Con người)* | • Thời tiết `RAIDER_ALERT` / `BLACK_MARKET`<br>• Va chạm giao tranh với phiến quân tại Tầng 2–4 hoặc `red_crow.trust_score <= -25` | Chặn đường cướp tỉ lệ nhỏ stackable loot, đòi nộp "phí qua trạm", hoặc giao tranh trực tiếp | Bao vây gửi tối hậu thư qua Radio: đánh cướp kho (`water/food/battery_cell`) hoặc ép đàm phán/nộp cống | • Khắc chế: `combat_power`, `night_guard`, `defense`, **đàm phán / hối lộ**, quan hệ tốt với `red_crow`<br>• Thưởng: Gear Random Stat, `battery_cell`, `map_fragment` |

#### Threat State Machine (`threat_states`)

```mermaid
stateDiagram-v2
    [*] --> DORMANT
    DORMANT --> BUILDING_PRESSURE: Heartbeat / Chuyến đi kích thích áp lực > 0
    BUILDING_PRESSURE --> FORESHADOW_1: pressure >= T1 (vd 35) -> Ghi dấu hiệu 1 vào Ledger
    FORESHADOW_1 --> FORESHADOW_2: pressure >= T2 (vd 70) -> Ghi dấu hiệu 2 vào Ledger (mở MITIGATE_THREAT)
    FORESHADOW_1 --> DORMANT: Người chơi phòng ngừa sớm giảm pressure < 15
    FORESHADOW_2 --> CRISIS_ACTIVE: pressure >= 100 & Crisis Queue < 2 -> Tạo CRISIS_PENDING
    FORESHADOW_2 --> QUEUED_FROZEN: pressure >= 100 & Crisis Queue == 2 -> Đóng băng chờ slot
    FORESHADOW_2 --> FORESHADOW_1: Người chơi dùng MITIGATE_THREAT hạ pressure < 70
    QUEUED_FROZEN --> CRISIS_ACTIVE: Có slot trống trong Crisis Queue & hết cooldown 48h
    CRISIS_ACTIVE --> COOLDOWN_48H: Người chơi RESOLVE_CRISIS xong
    COOLDOWN_48H --> DORMANT: Hết cooldown_until_utc_ms (48h)
```

---

### 3.2. Foreshadowing System `[Cần triển khai mới]`

1. **Ba Luật Bất biến (từ `01-world-design.md` mục 13):**
   * Một đợt tấn công căn cứ (`CRISIS_PENDING`) **chỉ được phép phát sinh** khi chuỗi `cause_chain_key` đó đã đi qua **đủ cả 2 giai đoạn `stage = 1` và `stage = 2`**.
   * **`stage = 1` (Bất thường môi trường / Trinh sát):** Phát hiện manh mối đầu tiên (VD: dấu chân thú quanh cửa xả; vết rêu lạ bám van ngoài; tín hiệu bộ đàm lạ quét gần trạm).
   * **`stage = 2` (Nguy cơ tiếp cận — Bắt buộc có hành động phòng ngừa):** Mở khóa lệnh **`MITIGATE_THREAT`** để Trạm trưởng can thiệp trước khi bùng phát:
     * Với `mutant_beast`: đặt bẫy cơ khí (`scrap_metal: 3, power: 4`) → giảm `-35` pressure hoặc tăng `+20% prepared_mitigation_pct` nếu vẫn nổ Crisis.
     * Với `mutant_flora`: xả súc rửa đường ống (`clean_water: 1` hoặc `rad_away: 1`) → giảm `-35` pressure hoặc `+25% prepared_mitigation_pct`.
     * Với `roaming_raiders`: phát tín hiệu cảnh cáo / cắt đường mòn (`power: 5` hoặc hối lộ `canned_food: 2`) → giảm `-30` pressure hoặc `+20% prepared_mitigation_pct`.
   * **Cấm tạo ngược:** Mỗi dấu hiệu được `INSERT` vào `foreshadowing_clues` và ghi ngay vào `event_ledger` (`THREAT_FORESHADOW_STAGE_1`, `THREAT_FORESHADOW_STAGE_2`) tại đúng thời điểm `occurred_at_utc_ms` mà `advanceWorldTo()` đi qua ngưỡng. Không bao giờ sinh `CRISIS_PENDING` trước rồi mới chèn ngược dấu hiệu.
2. **Hợp nhất cảnh báo cùng nguồn:**
   * Mỗi `(world_id, threat_system)` chỉ giữ tối đa **1 `cause_chain_key` đang hoạt động** tại một thời điểm (`threat_states`).
   * Nếu `advanceWorldTo()` nhảy qua nhiều ngày và kích thích cùng hệ đó, hệ thống chỉ cập nhật `pressure` + mức độ (`severity 1..3`) trên cùng `cause_chain_key`, **không spam thêm dòng trùng lặp** trong `foreshadowing_clues` hoặc `event_ledger`.

---

### 3.3. Crisis Queue `[Mới là Interface / Stub → Nâng cấp đầy đủ]`

```mermaid
stateDiagram-v2
    [*] --> CRISIS_PENDING: Từ FORESHADOW_2 hoặc Promote QUEUED_FROZEN (khi pending < 2)
    CRISIS_PENDING --> CRISIS_PENDING: Gộp áp lực cùng (threat_system, cause_chain_key) -> MERGED severity += 1 (max 3)
    CRISIS_PENDING --> RESOLVED: Người chơi gửi lệnh RESOLVE_CRISIS
    RESOLVED --> [*]: Kích hoạt cooldown 48h cho riêng threat_system đó + Thúc đẩy QUEUED_FROZEN kế tiếp (nếu có)
```

1. **Ràng buộc Hàng đợi (Khóa cứng trong Engine Transaction):**
   * Đếm `SELECT COUNT(*) FROM crises WHERE world_id = ? AND status = 'CRISIS_PENDING'` luôn **`<= 2`**.
   * Không bao giờ tồn tại 2 `CRISIS_PENDING` có cùng `threat_system` (nếu đã có 1 crisis `mutant_beast` đang chờ và áp lực `mutant_beast` tiếp tục tràn, cập nhật `severity = MIN(3, severity + 1)` và ghi sự kiện gộp `CRISIS_MERGED` thay vì tạo dòng mới).
   * 2 `CRISIS_PENDING` **khác hệ** được phép tồn tại đồng thời (kể cả `mutant_beast` + `mutant_flora`).
   * Nếu đã đủ `2/2` `CRISIS_PENDING` thuộc 2 hệ A và B mà hệ C đạt ngưỡng bùng phát: hệ C giữ nguyên trạng thái **`QUEUED_FROZEN`** trong `threat_states` (bảo toàn nguyên `pressure` và `prepared_mitigation_pct`). Ngay khi người chơi `RESOLVE_CRISIS` một trong 2 crisis A hoặc B (và hệ C không trong `cooldown_until_utc_ms`), Engine tự thăng cấp hệ C từ `QUEUED_FROZEN` thành `CRISIS_PENDING`.
2. **Nguyên tắc `Realchill` khi Offline & Hạn 36h của `roaming_raiders` `[Đã thống nhất — P2]`:**
   * `CRISIS_PENDING` **KHÔNG BAO GIỜ tự kết thúc theo hướng thất bại**, không tự tấn công/cướp tài nguyên, không tự phá Trạm 09 và không giết người dù người chơi offline 7–30 ngày.
   * **Mốc `36h` mềm cho `roaming_raiders` (`soft_deadline_utc_ms`):**
     * Lưu `soft_deadline_utc_ms = created_at_utc_ms + (36 * 3600_000 / time_scale)` khi phát sinh khủng hoảng `roaming_raiders`.
     * Nếu quá `36 giờ` mà chưa xử lý: **mất ưu đãi đàm phán mềm**, làm chi phí cống nạp của phương án `NEGOTIATE` tăng thêm **`+25%`** (`tribute_surcharge_active = true`).
     * Bản thân Crisis vẫn tiếp tục ở trạng thái `CRISIS_PENDING` chờ quyết định, tuyệt đối không tự động xử thua hay tự kích hoạt chiến đấu.
   * **Ràng buộc hiển thị trước khi quyết định (Web & ESP32):** Cả `CoreWorldState.crises[]` lẫn `EspStatePayload.pending_crisis` bắt buộc trả về `soft_deadline_utc_ms`, `tribute_surcharge_active`, và `choices[].cost_preview` / `consequence_hint` để Web và ESP32 hiển thị rõ hậu quả (`+25%` chi phí cống nạp hoặc thời gian còn lại trước khi mất ưu đãi) **trước khi người chơi xác nhận**.
3. **Phương án Người chơi (`RESOLVE_CRISIS`):**
   * `FIGHT` *(Đánh bật / Phòng thủ chủ động)*: Chạy `CombatResolver.resolveBaseCrisis(..., 'FIGHT')`.
   * `COUNTERMEASURE` *(Dùng vật tư khắc chế)*: Tiêu hao vật tư chuyên dụng (`mutant_beast`: `scrap_metal + power`; `mutant_flora`: `rad_away / clean_water`; `roaming_raiders`: `battery_cell`), giảm mạnh rủi ro sát thương lên người và công trình.
   * `EVADE_FORTIFY` *(Cố thủ / Né tránh)*: Đóng kín cửa hầm, ít rủi ro cho Scavenger nhưng chịu hao hụt nhẹ tài nguyên hoặc `defense`.
   * `NEGOTIATE` *(Chỉ dành cho `roaming_raiders`)*: Nộp tài nguyên/đồ hộp theo yêu cầu (được giảm giá nếu `red_crow.trust_score >= 25`) để giải quyết không đổ máu.
4. **Khôi phục khi Server Restart:**
   * Toàn bộ `crises`, `threat_states`, `foreshadowing_clues`, `threat_cooldowns` lưu trong SQLite WAL; khởi động lại server đọc trực tiếp từ DB mà không phụ thuộc bộ nhớ RAM.

---

### 3.4. Combat Resolver v2 `[Mới là Interface / Stub → Thiết kế đầy đủ]`

1. **Nguyên tắc Cốt lõi: Tách biệt `defense` vs. `combat_power`:**
   * **`base_defense`** (thuộc lớp Hạ tầng): Đại diện cho cửa hầm, tường chắn, lưới điện (`base_resources.defense`, `solar_grid.level`, `prepared_mitigation_pct`). Không bao giờ cộng thẳng số này với `combat_power` của Scavenger.
   * **`combat_power`** (thuộc lớp Nhân vật/Trang bị): Đại diện cho kỹ năng và vũ khí của Scavenger (`isEligibleBaseDefender` + `gear_bonuses.combat_power` + `background_id`).
   * Kết quả tính theo **2 lớp tuần tự**:
     * **Lớp 1 — Cản phá Vòng ngoài (`Perimeter Check`):** Dùng `base_defense` vs. `threat_rating` để quyết định kẻ địch bị chặn một phần ở cửa hầm hay chọc thủng vào trong (ảnh hưởng đến `buildingDamageApplied`, lượng tài nguyên bị cướp/bẩn, và hệ số áp lực dồn sang Lớp 2).
     * **Lớp 2 — Giao tranh Cận chiến (`Active Defense Check`):** Dùng `combat_power` + `evasion` + `rad_resist` của Scavenger đang ở trạm (`status === 'IDLE'`, `hp > 30`, có `>= 1` gear `durability > 0`) + chiến thuật (`tactic_id`) + (hook `assignedGuardCount` của GĐ3) để quyết định `VICTORY | PARTIAL_WIN | RETREATED | DEFEATED`, sát thương `hpDelta`, `radiationDelta`, `durabilityLossBySlot`, và loot rơi ra.
2. **Giao diện TypeScript nâng cấp (`combat-resolver-v2.ts`):**

```ts
export type ThreatSystem = 'mutant_beast' | 'mutant_flora' | 'roaming_raiders';
export type CombatTactic = 'FIGHT' | 'COUNTERMEASURE' | 'RETREAT_FORTIFY' | 'NEGOTIATE';

export interface WeatherCombatModifiers {
  weatherCode: WeatherCode;
  beastPowerPct: number;
  floraRadPct: number;
  raiderAggroPct: number;
}

export interface FieldCombatContext {
  scavenger: ScavengerCombatInput;
  zoneTier: number;
  zoneNeedsClimbing: boolean;
  threatSystem: ThreatSystem;
  severity: number; // 1..3
  tacticId: CombatTactic;
  preparedMitigationPct: number;
  weather: WeatherCombatModifiers;
  redCrowTrustScore: number;
  seed: string;
}

export interface BaseCrisisContext {
  baseDefenseScore: number;          // Từ base_resources.defense (Lớp 1)
  defenseMax: number;
  buildingLevels: Record<string, number>;
  buildingConditions: Record<string, 'INTACT' | 'DAMAGED' | 'CONTAMINATED'>;
  scavengerDefender: ScavengerCombatInput | null; // Lớp 2 (null nếu đi xa/yếu/hỏng đồ)
  assignedGuardCount: number;        // 0 ở Phase 2; dùng từ Phase 3
  threatSystem: ThreatSystem;
  severity: number;                  // 1..3
  tacticId: CombatTactic;
  preparedMitigationPct: number;     // Từ MITIGATE_THREAT lúc Foreshadowing
  weather: WeatherCombatModifiers;
  redCrowTrustScore: number;
  seed: string;
}

export interface CombatOutcomeV2 extends CombatOutcome {
  defenseDelta: number;
  damagedBuildingId?: 'solar_grid' | 'workbench' | 'water_purifier' | 'hydroponic_garden';
  newBuildingCondition?: 'DAMAGED' | 'CONTAMINATED';
  extraDurationSec: number;          // > 0 nếu mutant_flora trói chân ngoài đường
  lootItems: Record<string, number>; // mutant_tissue, mutant_herb, battery_cell...
  gearDropRarity?: Rarity;
}
```

3. **Quy tắc Sinh tồn & Hậu quả Lâu dài `[Đã thống nhất — P2]`:**
   * **Ngoài thực địa (`Field Combat`):** Kết quả giao tranh trừ trực tiếp vào `hp`, `radiation`, độ bền 3 ô trang bị; **luật tử vong giữ nguyên như Phase 1** (`hp <= 0` → `FAILED_DEAD` + tạo `corpse_beacon` + sinh `3` ứng viên mới).
   * **Thủ Căn cứ (`Base Defense Safety`):**
     * `Scavenger` đang phòng thủ tại Trạm 09 **KHÔNG THỂ TỬ VONG** (`status` tuyệt đối không chuyển sang `DEAD` trong `resolveBaseCrisis()`).
     * Nếu phòng thủ thất bại nặng: máu chỉ tụt tối đa xuống sàn **`hp = 15`** (`Math.max(15, hp + hpDelta)`) và nhận trạng thái **trọng thương** (`hp <= 30`: bị loại khỏi phòng thủ các đợt kế tiếp qua `isEligibleBaseDefender` và chịu `+25%` thời gian nếu vội đi thám hiểm khi chưa dùng `herbal_medkit` hồi phục).
     * Nếu bị xuyên thủng (`PARTIAL_WIN` / `DEFEATED`), kẻ địch có thể trừ `defense`, cướp tài nguyên (kẹp sàn bảo vệ `>= 10` theo `Realchill`), hoặc chuyển `1` công trình mục tiêu sang `condition = 'DAMAGED'` / `'CONTAMINATED'` (tới khi người chơi chạy `REPAIR_BUILDING`).

---

### 3.5. Weather Engine (RSS + Deterministic Fallback) `[Cần triển khai mới]`

1. **12 Mã Thời tiết Khóa cứng (`weather_p2.yaml`):**
   * `CLEAR_SIGNAL`, `SOLAR_FLARE`, `TOXIC_FOG`, `ACID_RAIN`, `SCAVENGER_BOOM`, `RAIDER_ALERT`, `POWER_SURGE`, `SUPPLY_SCARCITY`, `STATIC_STORM`, `COOL_BREEZE`, `BLACK_MARKET`, `ANOMALY_SPIKE`.
   * Lưu cấu hình tác động bounded của từng mã trong `content/world/weather_p2.yaml` (VD: `SOLAR_FLARE` tăng `+4` power/ngày nhưng `-15` stamina cap; `TOXIC_FOG` tăng `+4` radiation/chặng và bias `+15` pressure cho `mutant_flora`).
2. **Quy trình Nạp & Chuẩn hóa Dữ liệu (Chạy ngoài `withTx()`) `[Đã thống nhất — P2]`:**
   * **Mặc định khi khởi động:** Cả **`rss_enabled = 0`** và **`llm_enabled = 0`** đều **TẮT** theo mặc định. Game phải chạy đầy đủ 100% tính năng Phase 2 bằng YAML fallback và `DeterministicRng`.
   * **Bật & cấu hình độc lập:** RSS và LLM được bật/cấu hình độc lập qua Web Admin hoặc `.env` (tối đa `3` nguồn URL RSS):
     * *RSS BẬT + LLM TẮT:* Kéo RSS (timeout `8,000 ms`, đọc tối đa `256 KB`, strip HTML/script, lọc tối đa `5` tiêu đề `<= 160` chars) → chạy **Keyword Fallback deterministic** (`keyword_rules` trong `weather_p2.yaml`) cho ra `RSS_KEYWORD`.
     * *RSS TẮT + LLM BẬT:* Giữ thời tiết deterministic theo `world_seed + day_key` và có thể dùng LLM để diễn đạt văn bản bulletin/pre-gen narration (vẫn qua Zod Guardrails).
     * *RSS BẬT + LLM BẬT:* Kéo RSS → gửi tiêu đề đã lọc cho LLM ép trả JSON qua Zod schema (`weather_code` thuộc đúng 12 enum, `esp_bulletin <= 200` chars, `web_bulletin <= 500` chars) cho ra `RSS_LLM`.
     * *Cả hai TẮT / Không mạng / Dịch vụ ngoài lỗi hoặc timeout:* Dùng `DeterministicRng.derive(worldSeed, 'weather', dayKey, 0).pickOne(ALL_WEATHER_CODES)` + template từ `weather_p2.yaml` (`DETERMINISTIC_FALLBACK`).
   * **Không chặn vòng lặp game:** Mọi lỗi mạng, HTTP error hay timeout từ RSS/LLM **tuyệt đối không được chặn** `Daily Heartbeat`, `advanceWorldTo()` hoặc bất kỳ giao dịch nào của người chơi.
   * **Lưu trữ lịch sử:** `INSERT OR IGNORE INTO daily_weather (world_id, day_key, weather_code, source, headline_raw_json, esp_bulletin, web_bulletin, modifiers_json, created_at_utc_ms)`.
   * **An toàn tuyệt đối:** Dữ liệu RSS/LLM **chỉ chọn 1 trong 12 enum `weather_code` và văn bản bulletin**. Mọi chỉ số tác động lên gameplay được tra cứu từ `content/world/weather_p2.yaml` trên Server.

---

### 3.6. External NPCs (`old_hung`, `dr_mai`, `tuan_spark`, `red_crow`) `[Cần triển khai mới]`

1. **Khởi tạo & Lưu trữ Bền vững:**
   * 4 NPC được bootstrap vào bảng `external_npcs` với `trust_score` khởi đầu (`0` cho `old_hung`, `tuan_spark`; `+10` cho `dr_mai`; `-10` cho `red_crow`), `attitude` (`NEUTRAL | FRIENDLY | WARY | HOSTILE`), `flags_json`, `memory_summary_json` (tối đa `5` mục gần nhất), và `current_zone_id`.
   * **Không reset khi `Scavenger` chết:** Quan hệ NPC gắn với `world_id` (danh tiếng của Trạm 09), không gắn với `scavenger_id`.
2. **Di chuyển & Tiếp xúc (Event-Driven, Không AI Loop):**
   * Mỗi lần `Daily Heartbeat` (06:00 GMT+7), mỗi NPC xoay vị trí xác định giữa `2` khu vực sở trường đã định nghĩa (`old_hung`: `abandoned_market` / `container_port`; `dr_mai`: `field_hospital` / `old_tenement`; `tuan_spark`: `power_substation` / `flooded_metro`; `red_crow`: `container_port` / `research_lab`).
   * Khi Scavenger đi vào khu mà NPC đang đóng chốt và chuyến đi roll vào nhánh tiếp xúc (`kind: 'EXTERNAL_NPC'`), chuyến đi chuyển sang `WAITING_ORDER` để người chơi chọn cách ứng xử:
     * **Thân thiện / Cứu giúp / Trao đổi:** Tăng `trust_score`, ghi 1 dòng tóm tắt vào `memory_summary_json`, mở giao dịch ưu đãi.
     * **Cướp bóc / Đe dọa / Bỏ mặc:** Giảm mạnh `trust_score`, gắn flag (VD: `robbed_old_hung`), khiến lần gặp sau bị từ chối giao dịch hoặc tăng áp lực trả thù.
3. **Trao đổi Tài nguyên (`NPC_TRADE`):**
   * Mở lệnh `NPC_TRADE` khi đang gặp NPC tại `WAITING_ORDER` (hoặc khi NPC ở khu đã mở khóa & `trust_score >= 20` gửi tín hiệu trao đổi qua Radio, tối đa `1` lần/ngày cho mỗi NPC): đổi `scrap_metal`, `mutant_tissue`, `mutant_herb`, `canned_food` lấy thuốc, linh kiện, `map_fragment`, hoặc `battery_cell`.
4. **Liên kết với Threat & Crisis:**
   * `red_crow.trust_score >= 25`: giảm `25%` áp lực tăng thêm của `roaming_raiders` và giảm `40%` chi phí `NEGOTIATE` khi phiến quân gửi tối hậu thư.
   * `red_crow.trust_score <= -25`: kích thích tăng áp lực `roaming_raiders` ở vùng cảng/nghiên cứu và khiến chi phí đàm phán tăng `+50%`.
   * *(Không mở rộng sang hệ thống cư dân nội bộ/hội thoại nhiều tầng của Phase 3.)*

---

### 3.7. Blind Vault `[Cần triển khai mới]`

1. **Cấu trúc & Trạng thái:**
   * Bảng `blind_vault_entries` lưu các gói bí mật bị niêm phong (`vault_encounter`, `vault_radio_signal`, `vault_lore_fragment`) với trạng thái `SEALED → DISCOVERED → CLAIMED | FAILED` (hoặc `EXPIRED` cho tín hiệu chớp nhoáng nếu có).
   * Giao diện Web Admin chỉ đọc truy vấn `COUNT(*)` (`SELECT kind, status, COUNT(*) ... GROUP BY kind, status`) — **tuyệt đối không trả nội dung `payload_json` của bản ghi `SEALED` ra API** để giữ nguyên yếu tố bất ngờ ("mù") cho chính chủ sở hữu server.
2. **Điều kiện Phát hiện & Tiếp cận:**
   * Trong chuyến thám hiểm ở pha `TRAVELING_OUT → EXPLORING`, nếu chuyến đi **không** gặp `corpse_beacon` và chưa nổ encounter thường, kiểm tra tỉ lệ phát hiện Blind Vault:
     `p_vault = base_vault_chance + radio_station.hidden_signal_bonus_pct / 100` *(Lv1: +0%, Lv2: +5%, Lv3: +10%, Lv4: +15%)*.
   * Nếu roll trúng và tồn tại entry `SEALED` phù hợp `min_tier <= zone.tier <= max_tier`: đánh dấu `DISCOVERED`, đẩy `pending_event` dạng `kind: 'BLIND_VAULT'` vào `expeditions`.
3. **Rủi ro, Phần thưởng & Guardrails Bắt buộc:**
   * Mọi entry (dù sinh bởi LLM hay lấy từ `blind_vault_fallback.yaml`) phải vượt qua **Zod Guardrail Validator** trước khi lưu DB:
     * Mọi `item_id` thưởng phải tồn tại trong `items.yaml` (`Whitelist`).
     * Giới hạn `hp_delta` âm theo Tier: Tier 1 `>= -15`, Tier 2 `>= -25`, Tier 3 `>= -40`, Tier 4 `>= -55` (**cấm dead-on-arrival / cấm `hp_delta <= -100`**).
     * Giới hạn `gear_bonus_rarity` theo Tier: Tier 1 tối đa `uncommon`, Tier 2–3 tối đa `rare`, Tier 4 tối đa `epic`.
     * Giới hạn kích thước văn bản ESP32: `pages.length <= 4`, mỗi page `<= 140` chars; `choices.length` trong `[1, 3]`, mỗi `label <= 28` chars.
4. **Liên kết với Expedition & Event Ledger:**
   * Khi người chơi chọn phương án qua `REPLY_EVENT` (hoặc rút lui an toàn khi timeout 36h), phần thưởng vào `staged_loot_json` để `CLAIM_EXPEDITION` chốt vào kho, và ghi `BLIND_VAULT_DISCOVERED` / `BLIND_VAULT_RESOLVED` vào `event_ledger` kèm `seed` và `vault_entry_id`.

---

## 4. Database Schema & Migration Dự kiến (`003_phase2.sql`)

```sql
-- 003_phase2.sql: Bổ sung Phase 2 trên nền tảng Phase 1 (tương thích ngược hoàn toàn với 001 & 002)
PRAGMA foreign_keys = ON;

-- 1. Tách riêng tình trạng hỏng/nhiễm bẩn khỏi buildings.status (ACTIVE | PAUSED_HIBERNATION)
ALTER TABLE buildings ADD COLUMN condition TEXT NOT NULL DEFAULT 'INTACT';
-- INTACT | DAMAGED | CONTAMINATED

-- 2. Mở rộng cấu hình thế giới cho Weather RSS & LLM (mặc định TẮT cả hai)
ALTER TABLE worlds ADD COLUMN rss_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE worlds ADD COLUMN llm_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE worlds ADD COLUMN rss_feeds_json TEXT NOT NULL DEFAULT '[]';

-- 2b. Bổ sung mốc soft_deadline 36h cho roaming_raiders (mất ưu đãi - không auto-fail)
ALTER TABLE crises ADD COLUMN soft_deadline_utc_ms INTEGER NULL;

-- 3. Trạng thái áp lực 3 hệ đe dọa (Threat Engine + Hàng đợi đóng băng 2/2)
CREATE TABLE IF NOT EXISTS threat_states (
  world_id                TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  threat_system           TEXT NOT NULL CHECK (threat_system IN ('mutant_beast', 'mutant_flora', 'roaming_raiders')),
  state                   TEXT NOT NULL DEFAULT 'DORMANT',
  -- DORMANT | BUILDING_PRESSURE | FORESHADOW_1 | FORESHADOW_2 | QUEUED_FROZEN | CRISIS_ACTIVE | COOLDOWN_48H
  pressure                REAL NOT NULL DEFAULT 0 CHECK (pressure >= 0 AND pressure <= 150),
  severity                INTEGER NOT NULL DEFAULT 1 CHECK (severity BETWEEN 1 AND 3),
  cause_chain_key         TEXT NULL,
  prepared_mitigation_pct INTEGER NOT NULL DEFAULT 0 CHECK (prepared_mitigation_pct BETWEEN 0 AND 60),
  last_cause_source       TEXT NULL,
  updated_at_utc_ms       INTEGER NOT NULL,
  PRIMARY KEY (world_id, threat_system)
);

-- 4. Lịch sử Dấu hiệu Cảnh báo (Foreshadowing Chain — không bao giờ tạo ngược)
CREATE TABLE IF NOT EXISTS foreshadowing_clues (
  id                TEXT PRIMARY KEY,
  world_id          TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  threat_system     TEXT NOT NULL CHECK (threat_system IN ('mutant_beast', 'mutant_flora', 'roaming_raiders')),
  cause_chain_key   TEXT NOT NULL,
  stage             INTEGER NOT NULL CHECK (stage IN (1, 2)),
  title             TEXT NOT NULL,
  detail            TEXT NOT NULL,
  mitigated         INTEGER NOT NULL DEFAULT 0,
  ledger_seq        INTEGER NULL,
  occurred_at_utc_ms INTEGER NOT NULL,
  UNIQUE (world_id, threat_system, cause_chain_key, stage)
);
CREATE INDEX IF NOT EXISTS idx_clues_world_chain ON foreshadowing_clues(world_id, cause_chain_key);

-- 5. Thời tiết Hằng ngày & Lịch sử RSS (12 mã khóa cứng)
CREATE TABLE IF NOT EXISTS daily_weather (
  world_id          TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  day_key           TEXT NOT NULL,
  weather_code      TEXT NOT NULL,
  source            TEXT NOT NULL, -- RSS_LLM | RSS_KEYWORD | DETERMINISTIC_FALLBACK
  headline_raw_json TEXT NOT NULL DEFAULT '[]',
  esp_bulletin      TEXT NOT NULL,
  web_bulletin      TEXT NOT NULL,
  modifiers_json    TEXT NOT NULL,
  created_at_utc_ms INTEGER NOT NULL,
  PRIMARY KEY (world_id, day_key)
);

-- 6. Bốn NPC Bên ngoài có Trí nhớ Bền vững
CREATE TABLE IF NOT EXISTS external_npcs (
  world_id            TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  npc_id              TEXT NOT NULL, -- old_hung | dr_mai | tuan_spark | red_crow
  trust_score         INTEGER NOT NULL DEFAULT 0 CHECK (trust_score BETWEEN -100 AND 100),
  attitude            TEXT NOT NULL DEFAULT 'NEUTRAL', -- FRIENDLY | NEUTRAL | WARY | HOSTILE
  current_zone_id     TEXT NOT NULL,
  rotation_day_key    TEXT NOT NULL,
  flags_json          TEXT NOT NULL DEFAULT '[]',
  memory_summary_json TEXT NOT NULL DEFAULT '[]', -- Tối đa 5 dòng gần nhất
  last_traded_day_key TEXT NULL,
  updated_at_utc_ms   INTEGER NOT NULL,
  PRIMARY KEY (world_id, npc_id)
);

-- 7. Két Sắt Mù (Blind Vault — ẩn nội dung chưa mở khỏi Admin list)
CREATE TABLE IF NOT EXISTS blind_vault_entries (
  id                   TEXT PRIMARY KEY,
  world_id             TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  kind                 TEXT NOT NULL CHECK (kind IN ('vault_encounter', 'vault_radio_signal', 'vault_lore_fragment')),
  min_tier             INTEGER NOT NULL CHECK (min_tier BETWEEN 1 AND 4),
  max_tier             INTEGER NOT NULL CHECK (max_tier BETWEEN 1 AND 4),
  status               TEXT NOT NULL DEFAULT 'SEALED', -- SEALED | DISCOVERED | CLAIMED | FAILED
  source               TEXT NOT NULL, -- YAML_FALLBACK | LLM_BLIND_VAULT
  payload_json         TEXT NOT NULL, -- Đã qua Zod Guardrails trước khi INSERT
  discovered_in_exp_id TEXT NULL,
  created_at_utc_ms    INTEGER NOT NULL,
  resolved_at_utc_ms   INTEGER NULL
);
CREATE INDEX IF NOT EXISTS idx_vault_world_status ON blind_vault_entries(world_id, status, min_tier);

-- 8. Cache văn bản Pre-generate (tránh lặp LLM call lúc offline/retry)
CREATE TABLE IF NOT EXISTS narration_cache (
  cache_key         TEXT PRIMARY KEY,
  world_id          TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  scope             TEXT NOT NULL,
  payload_json      TEXT NOT NULL,
  created_at_utc_ms INTEGER NOT NULL
);
```

---

## 5. API & Command Bổ sung (Device-Agnostic Core + ESP32 + Admin)

### 5.1. Command Mới (`POST /api/v1/commands`, `/commands/batch`, `/esp/sync`) `[Cần triển khai mới]`

| `command_type` | Chế độ mạng | Payload | Quy tắc Thực thi trong Transaction |
| :--- | :---: | :--- | :--- |
| `MITIGATE_THREAT` | **Online + Outbox** | `{ threat_system }` | Kiểm tra `threat_states.state IN ('FORESHADOW_1', 'FORESHADOW_2')`, trừ vật tư khắc chế tương ứng, giảm `pressure` và/hoặc tăng `prepared_mitigation_pct` (cap `60%`). |
| `RESOLVE_CRISIS` | **Online + Outbox** | `{ crisis_id, tactic_id }` | Kiểm tra `crisis.status === 'CRISIS_PENDING'`, chạy `CombatResolver.resolveBaseCrisis()`, áp dụng delta tài nguyên/hư hại/HP (`hp >= 15`)/độ bền/loot, đặt `RESOLVED`, set `threat_cooldowns` +`48h`, thăng cấp `QUEUED_FROZEN` nếu có. Nếu `roaming_raiders` quá `soft_deadline_utc_ms` (`36h`) mà chọn `NEGOTIATE` thì áp dụng phụ phí `+25%`. |
| `REPAIR_BUILDING` | **Online + Outbox** | `{ building_id }` | Chỉ chạy khi `buildings.condition !== 'INTACT'`; tiêu hao nguyên liệu Tầng 1 theo cấp công trình (`Lv1..Lv4`) + `power <= 8` (`scrap_metal` nếu `DAMAGED`; `clean_water` + `cloth` nếu `CONTAMINATED`), khôi phục `condition = 'INTACT'` và sản lượng `100%` (không tạo softlock). |
| `FORTIFY_BASE` | **Online + Outbox** | `{}` | `defense` không tự hồi thụ động. Tiêu hao `scrap_metal: 3, power: 4` (chỉ dùng đồ Tầng 1 + `power <= 10`) để tăng `base_resources.defense` (`+8`, tối đa `defense_max`). API phải trả `cost` & `defense_gain` để Web/ESP32 hiển thị trước khi xác nhận. |
| `NPC_TRADE` | **Online Only** | `{ npc_id, offer_id }` | Kiểm tra NPC hợp lệ (đang gặp ở `WAITING_ORDER` hoặc ở khu đã mở khóa + `trust >= 20` chưa trade hôm nay), kiểm tra nguyên liệu, trao đổi vật tư & tăng nhẹ `trust_score`. |

*(Lệnh `REPLY_EVENT` hiện có ở Phase 1 được mở rộng xử lý thêm `pending_event.kind` = `'FIELD_COMBAT' | 'EXTERNAL_NPC' | 'BLIND_VAULT'` mà **không phá vỡ** `'ENCOUNTER' | 'CORPSE_BEACON'` của Phase 1.)*

### 5.2. Mở rộng `CoreWorldState` & `EspStatePayload` `[Cần chỉnh sửa nhỏ]`

* **`GET /api/v1/world/state` bổ sung (backward-compatible):**
  * `weather`: thời tiết ngày hiện tại (`weather_code`, `esp_bulletin`, `web_bulletin`, `modifiers`, `source`, `rss_enabled`, `llm_enabled`).
  * `threats[]`: danh sách `threat_states` (`state`, `pressure`, `severity`, `prepared_mitigation_pct`, `cooldown_until_utc_ms`).
  * `foreshadowing[]`: danh sách `foreshadowing_clues` chưa kết thúc.
  * `crises[]`: bổ sung `soft_deadline_utc_ms`, `tribute_surcharge_active` (`+25%` nếu quá `36h`), và `choices[].cost_preview` / `consequence_hint` để Web hiển thị rõ trước khi bấm.
  * `fortify_preview` & `buildings[].repair_preview`: chi phí chính xác (`scrap_metal`, `clean_water`, `cloth`, `power`) và lượng `defense` / sản lượng được khôi phục để hiển thị trước khi xác nhận.
  * `external_npcs[]`: 4 NPC (`npc_id`, `trust_score`, `attitude`, `current_zone_id`, `memory_summary[]`).
  * `blind_vault_progress`: `{ total, sealed, discovered, resolved }` *(chỉ trả bộ đếm, **không bao giờ** trả `payload_json` của mục `SEALED`)*.
* **`GET /api/v1/esp/state` (`<= 3,584` B hard cap):**
  * Bổ sung `pending_crisis`: `{ id, threat_system, severity, title, soft_deadline_utc_ms, tribute_surcharge_active, choices: [{ id, label, cost_hint }] }` khi `alert_priority === 'CRISIS'`.
  * Nếu có hành động `FORTIFY_BASE` hoặc `REPAIR_BUILDING` trong `actions[]`, nhãn phải thể hiện ngắn gọn chi phí & lượng khôi phục (VD: `Gia co +8Thu (3Sat,4Dien)`).
  * Nếu tổng byte UTF-8 vượt `3,584`, thứ tự cắt giữ nguyên tính toàn vẹn hành động: `inbox` dư → `cache.gear` dư → `actions` dư → `bulletin` → giữ nguyên `pending_crisis` / `pending_event` để không bao giờ mất quyền quyết định trên ESP32.

### 5.3. Admin API Bổ sung `[Cần triển khai mới]`

| Method & Path | Mô tả |
| :--- | :--- |
| `PATCH /api/v1/admin/rss` | Bật/tắt `rss_enabled` và cập nhật danh sách tối đa `3` URL RSS (độc lập với LLM). |
| `PATCH /api/v1/admin/llm` | Bật/tắt `llm_enabled` và kiểm tra cấu hình provider (độc lập với RSS). |
| `POST /api/v1/admin/weather/refresh` | Kích hoạt kéo RSS + phân loại ngoài `withTx()` cho `day_key` hiện tại (lỗi/timeout tự fallback). |
| `GET /api/v1/admin/blind-vault/stats` | Trả về thống kê số lượng theo `kind` & `status` (ẩn nội dung `SEALED`). |
| `POST /api/v1/admin/blind-vault/generate` | Nhờ LLM sinh (hoặc nạp từ YAML fallback) thêm tối đa `3` gói `SEALED` đã qua Zod Guardrails. |

---

## 6. Danh mục Event Types Mới Cho `Event Ledger` `[Cần triển khai mới]`

Tất cả tuân thủ quy tắc: `summary_short <= 140` chars, append-only, lưu đầy đủ `seed`, `preconditions_json`, `facts_json`, `outcome_json`, `consequences_json`:

| `event_type` | `actor_type` | Nội dung ghi nhận chính |
| :--- | :---: | :--- |
| `WEATHER_ASSIGNED` | `SYSTEM` | `day_key`, `weather_code`, `source` (`RSS_LLM`/`RSS_KEYWORD`/`DETERMINISTIC_FALLBACK`). |
| `THREAT_FORESHADOW_STAGE_1` | `SYSTEM` | Dấu hiệu 1 (`threat_system`, `cause_chain_key`, `clue_id`). |
| `THREAT_FORESHADOW_STAGE_2` | `SYSTEM` | Dấu hiệu 2 (`threat_system`, `cause_chain_key`, phương án phòng ngừa mở). |
| `THREAT_MITIGATED` | `OPERATOR` | Người chơi gọi `MITIGATE_THREAT` (`items_spent`, `pressure_delta`, `mitigation_pct`). |
| `CRISIS_CREATED` | `SYSTEM` | Chuyển từ `FORESHADOW_2` sang `CRISIS_PENDING`. |
| `CRISIS_MERGED` | `SYSTEM` | Cộng dồn áp lực cùng hệ (`old_severity -> new_severity`). |
| `CRISIS_FROZEN_QUEUE_FULL` | `SYSTEM` | Hàng đợi `2/2` đầy — đóng băng `threat_system` ở `QUEUED_FROZEN`. |
| `CRISIS_PROMOTED_FROM_FROZEN` | `SYSTEM` | Đẩy threat đang đóng băng lên `CRISIS_PENDING` sau khi có slot trống. |
| `CRISIS_RESOLVED` | `OPERATOR` | Kết quả `CombatResolver.resolveBaseCrisis()`, `defense_delta`, `building_condition`, `cooldown_until`. |
| `FIELD_COMBAT_RESOLVED` | `OPERATOR` | Giao tranh ngoài đường (`threat_system`, `tactic_id`, `result`, `hp_delta`, `loot_items`). |
| `BUILDING_CONDITION_CHANGED` | `SYSTEM` | Công trình chuyển sang `DAMAGED` hoặc `CONTAMINATED`. |
| `BUILDING_REPAIRED` | `OPERATOR` | Khôi phục công trình về `INTACT`. |
| `BASE_FORTIFIED` | `OPERATOR` | Tăng `base_resources.defense` qua `FORTIFY_BASE`. |
| `NPC_ENCOUNTER_RESOLVED` | `OPERATOR` | Thay đổi `trust_score`, `attitude`, flag & 1 dòng memory cho External NPC. |
| `NPC_TRADED` | `OPERATOR` | Chi tiết trao đổi tài nguyên với NPC bên ngoài. |
| `BLIND_VAULT_RESOLVED` | `OPERATOR` | Khám phá và xử lý `blind_vault_entries` (gắn `vault_id`, `kind`, phần thưởng). |

---

## 7. Công thức Gameplay Dự kiến (`[Initial Balance — YAML]`)

> **Lưu ý:** Toàn bộ hệ số đặt trong YAML (`weather_p2.yaml`, `threats_p2.yaml`, `combat_p2.yaml`, `external_npcs_p2.yaml`, `blind_vault_fallback.yaml`) và bổ sung `mutant_tissue`, `mutant_herb` vào `items.yaml` + công thức chế thuốc/tẩy xạ từ nguyên liệu sinh học vào `recipes.yaml`.

### 7.1. Áp lực Threat Engine
* Mỗi `Daily Heartbeat`:
  `pressure_next = clamp(0, 150, pressure_cur + base_drift(threat) + weather_bias(day) + npc_bias(red_crow) - natural_decay_if_dormant)`
* Sau mỗi chuyến thám hiểm về (`CLAIM_EXPEDITION` hoặc `FAILED_DEAD`):
  Chỉ cộng áp lực cho các hệ đe dọa thuộc khu vực vừa đi (`zone.threat_exposure[threat_system]`, khoảng `+8..+18`), **tuyệt đối không nhân với cấp công trình**.
* Ngưỡng chuyển pha mặc định: `T1 (FORESHADOW_1) = 35`, `T2 (FORESHADOW_2) = 70`, `CRISIS = 100`. Cooldown sau khi giải quyết xong: `48 * 3600 * 1000 ms` (`48h` thực chia `time_scale`).

### 7.2. Combat Resolver 2 Lớp (`combat_p2.yaml`)
* **Đánh giá Vòng ngoài (Lớp 1 — Base Defense):**
  * `threat_score = base_threat_rating(threat_system) * (1 + 0.35 * (severity - 1)) * (1 - prepared_mitigation_pct / 100)`
  * `defense_ratio = clamp(0.15, 1.5, (base_defense + 10) / max(10, threat_score))`
  * Nếu `defense_ratio >= 1.0`: Vòng ngoài giữ vững (công trình không hỏng, áp lực lọt vào Lớp 2 giảm `40%`).
  * Nếu `defense_ratio < 0.7`: Bị chọc thủng một phần (`building_breach_risk` kích hoạt).
* **Đánh giá Lực lượng (Lớp 2 — Active Force):**
  * Nếu `scavengerDefender !== null`:
    `force_score = 40 * (1 + gearBonuses.combatPowerPct / 100 + bgCombatModPct / 100) * tacticMultiplier + assignedGuardCount * 12`
  * Nếu `scavengerDefender === null` (đang đi thám hiểm / trọng thương `hp <= 30` / hỏng sạch đồ):
    `force_score = 10 + assignedGuardCount * 12` *(phụ thuộc hoàn toàn vào `defense` Lớp 1 và vật tư khắc chế nếu chọn `COUNTERMEASURE` — không bao giờ tự giết Scavenger ở nhà)*.
  * Kết hợp `force_score` + `defense_ratio` + `DeterministicRng` roll `[-0.12, +0.12]` để phân loại `VICTORY | PARTIAL_WIN | RETREATED | DEFEATED`.
* **Sàn bảo vệ tài nguyên khi thất bại/rút lui:**
  Mọi `baseResourceDeltas` trừ tài nguyên căn cứ (`water`, `food`, `power`) phải bị kẹp `Math.max(floor, current + delta)` (`floor = 10`) để không phá vỡ bất biến `Realchill`.

### 7.3. Công thức & Quy tắc Công trình Hỏng (`buildings.condition`) `[Đã thống nhất — P2]`
* **Tách cột trạng thái:** `buildings.status` tiếp tục quản lý vận hành nguồn (`ACTIVE | PAUSED_HIBERNATION`); `buildings.condition` quản lý hư hại/nhiễm bẩn (`INTACT | DAMAGED | CONTAMINATED`).
* Khi `buildings.condition === 'DAMAGED'` hoặc `'CONTAMINATED'`: sản lượng thực tế của công trình đó ở `applyDailyHeartbeat` giảm **`50%`** (`Math.floor(out * 0.5)`), **tuyệt đối không hạ `level`**, và chỉ khôi phục `100%` sau khi `REPAIR_BUILDING` thành công.
* **Chi phí sửa theo cấp (`Lv1..Lv4`) — Chỉ dùng tài nguyên Tầng 1 + `power <= 8` (chống softlock):**
  * `DAMAGED`: `scrap_metal = 2 + level` (`3/4/5/6`), `power = 2 + level` (`3/4/5/6`).
  * `CONTAMINATED`: `clean_water = 1 + Math.floor(level / 2)` (`1/2/2/3`), `cloth = 1 + level` (`2/3/4/5`), `power = 2`.

### 7.4. Phát hiện Blind Vault
* `p_discover = clamp(0.05, 0.35, 0.08 + hidden_signal_bonus_pct / 100)` (chỉ xét khi chuyến đi chưa có `corpse_beacon` hoặc `encounter` thường).

### 7.5. Kiểm chứng Chống Soft-lock Toàn hệ thống Phase 2
1. **Phục hồi điện khi vừa Ngủ đông vừa Hỏng (`solar_grid` `DAMAGED` + `is_hibernating = 1`):** `solar_grid Lv1` sản xuất `Math.floor(6 * 0.5) = 3 power/ngày` và không bị trừ dưới sàn `10` → `power` luôn hồi phục về `>= 10` (`floor`), đủ để trả `FORTIFY_BASE` (`4 power`) và `REPAIR_BUILDING` (`3..6 power`) bất cứ lúc nào.
2. **Sửa công trình & gia cố không phụ thuộc Tầng 3–4:** Cả `FORTIFY_BASE` (`scrap_metal + power`) và `REPAIR_BUILDING` (`scrap_metal / clean_water / cloth + power`) đều chỉ dùng vật tư kiếm được ngay tại Tầng 1 (`old_tenement`, `abandoned_market`) hoặc chế tạo tại `workbench Lv1` — không bao giờ bị khóa bởi `hibernation` hay thiếu `radio_station` Lv3–4.
3. **Phục hồi Defender trọng thương (`hp = 15`):** `herbal_medkit` chế được ngay ở `workbench Lv1` (`3 cloth + 1 scrap_metal`, `0 power`), giúp hồi từ `15 → 45 HP` (`> 30`) để đủ điều kiện tham gia phòng thủ trở lại.
4. **Dọn tương thích tên chuẩn từ Phase 1:** Khi triển khai M1, đồng bộ 1 fixture test cũ trong `server/tests/phase1-product.test.ts` từ `'mutant_fauna'` sang tên chuẩn `'mutant_beast'` đã chốt trong `combat-resolver.ts`.

---

## 8. Quy tắc Offline Catch-up (`advanceWorldTo`) & Phục hồi Khởi động lại

Khi người chơi offline nhiều ngày (1 ngày, 7 ngày hoặc 30 ngày) rồi kết nối lại (qua Web hoặc ESP32):

1. **Không gọi mạng bên ngoài:** `advanceWorldTo()` đọc dữ liệu `daily_weather` nếu có cho từng `dayKey`; nếu chưa có thì tự suy ra thời tiết `DETERMINISTIC_FALLBACK` theo `(world_seed, dayKey)` ngay trong bộ nhớ và chèn `daily_weather` (đảm bảo sau khi chạy xong ngày nào cũng có lịch sử thời tiết nhất quán).
2. **Thứ tự theo dòng thời gian thực cho mỗi `Daily Heartbeat` bỏ lỡ:**
   1. Xác định thời tiết ngày `dayKey`.
   2. Tính `applyDailyHeartbeat` (có nhân `0.5` cho công trình `condition !== 'INTACT'` và áp dụng modifier thời tiết — luôn giữ sàn `Realchill >= 10` và `solar_grid` sạc phục hồi).
   3. Xoay vòng vị trí 4 `external_npcs` cho `dayKey`.
   4. Tính `Threat Engine`: giải phóng các hệ hết `cooldown_until_utc_ms`, cộng áp lực mới, nếu chạm `T1`/`T2` thì ghi `foreshadowing_clues` + `event_ledger` đúng mốc `utcMs` ngày đó; nếu vượt `100` và `pending_crises < 2` thì tạo `CRISIS_PENDING`, ngược lại đóng băng `QUEUED_FROZEN`.
3. **Chống spam thông báo & Tôn trọng `Realchill` sau 30 ngày offline:**
   * Sau 30 ngày vắng mặt, hệ thống **tối đa chỉ có `2` `CRISIS_PENDING`** đang chờ Trạm trưởng (các hệ khác nếu chạm ngưỡng sẽ nằm gọn trong `QUEUED_FROZEN` trên `threat_states`), tài nguyên chạm sàn `10` (hoặc đang hồi phục nhờ `solar_grid`), và không ai chết tại căn cứ.
   * Khi `pendingHeartbeats.length > 1`, `OFFLINE_CATCHUP_SUMMARY` gộp chung số ngày vắng mặt, tình trạng thời tiết ngày cuối, số dấu hiệu/khủng hoảng mới vào **1 dòng tổng kết ngắn**.
4. **Restart Safety:** Mọi bảng Phase 2 nằm trong cùng SQLite WAL với `worlds.last_advanced_at_utc_ms` và `state_rev`; tắt/bật lại server không mất Crisis, Threat Pressure, Foreshadowing, NPC memory hay Blind Vault.

---

## 9. Chiến lược Kiểm thử (`Test Strategy`)

Bộ test Phase 2 (dự kiến `server/tests/phase2-*.test.ts`) phải giữ nguyên `15/15` test Phase 1 PASS và phủ đủ 9 nhóm kiểm thử mới:

1. **Threat & Foreshadowing Causality:** Chứng minh `CRISIS_PENDING` không bao giờ sinh ra nếu thiếu `stage 1` + `stage 2` trong `foreshadowing_clues` & `event_ledger`; nâng cấp công trình lên Lv4 không làm tăng tốc độ sinh Threat.
2. **Crisis Queue 2/2 Freeze & 48h Per-System Cooldown:** Khi `mutant_beast` và `mutant_flora` đang `CRISIS_PENDING`, `roaming_raiders` đạt 100 phải vào `QUEUED_FROZEN` (không bị xóa, không vượt 2); giải quyết `mutant_beast` kích hoạt cooldown `48h` riêng cho `mutant_beast` và tự thăng cấp `roaming_raiders` lên `CRISIS_PENDING`.
3. **30-Day Offline Realchill Invariance:** Tua đồng hồ 30 ngày: Trạm 09 không sập, Scavenger ở nhà không chết, tối đa `2` `CRISIS_PENDING`, chỉ 1 `OFFLINE_CATCHUP_SUMMARY`.
4. **Combat 2-Layer & Determinism:** Cùng `seed` + input luôn cho cùng `CombatOutcomeV2`; Scavenger đang đi thám hiểm hoặc `hp <= 30` hoặc hỏng hết đồ bị loại khỏi Lớp 2 (`scavengerDefender = null`); `base_defense` và `combat_power` tách biệt hoàn toàn.
5. **Building Condition vs. Hibernation Coexistence:** Đặt `water_purifier.condition = 'CONTAMINATED'`, chạy `recomputeHibernationState()` nhiều lần — `condition` vẫn giữ nguyên và sản lượng giảm còn 50% tới khi gọi `REPAIR_BUILDING`.
6. **Weather RSS & Outage Fallback:** Mock HTTP timeout / 500 / HTML rác / LLM trả JSON sai schema → hệ thống vẫn hoàn thành ngày bình thường bằng `DETERMINISTIC_FALLBACK` hoặc `RSS_KEYWORD`, không văng exception và không đổi gameplay trái YAML.
7. **External NPC Persistent Memory:** Tăng/giảm trust của `old_hung` / `red_crow`, để Scavenger hy sinh và tuyển đời 2 → `trust_score`, `flags`, `memory_summary` vẫn giữ nguyên và ảnh hưởng trực tiếp đến chi phí `NEGOTIATE` của `roaming_raiders`.
8. **Blind Vault Guardrails:** Nạp JSON lỗi từ LLM (sai `item_id`, `hp_delta = -99` ở Tier 1, `epic` ở Tier 1, page `> 140` chars) → validator từ chối 100%; Admin stats API không bao giờ làm lộ `payload_json` khi `status = 'SEALED'`.
9. **ESP32 Contract (`<= 3,584` B) & Restart Persistence:** Khi có đồng thời `CRISIS_PENDING` + `WAITING_ORDER`, `GET /api/v1/esp/state` đặt `alert_priority = 'CRISIS'`, vẫn giữ `pending_event`, kích thước `<= 3,584` bytes, và toàn bộ state Phase 2 sống sót sau khi đóng/mở SQLite file trên đĩa.

---

## 10. Lộ trình Triển khai theo Milestone & Các Quyết định Cần Xác nhận

### 10.1. Lộ trình 6 Milestone (Phụ thuộc Tuần tự)

| Milestone | Phạm vi Triển khai | Phụ thuộc | Tiêu chí Nghiệm thu |
| :---: | :--- | :---: | :--- |
| **M1 — Nền tảng & Migration `003_phase2.sql`** | Migration `003_phase2.sql`, mở rộng YAML schema/loader (`weather_p2`, `threats_p2`, `combat_p2`, `external_npcs_p2`, `blind_vault_fallback`), tách `buildings.condition` trong `resource-cycle.ts` | Phase 1 | Boot server sạch, migrate từ DB Phase 1 không mất dữ liệu, `15/15` test Phase 1 vẫn PASS. |
| **M2 — Weather Engine & RSS Side-Channel** | `engine/weather.ts`, `services/weather-ingest.ts`, nối Weather modifiers vào `applyDailyHeartbeat` & `expedition.ts`, endpoint Admin RSS/Weather | M1 | Chạy đủ 12 mã thời tiết, RSS/LLM lỗi tự fallback deterministic, không chặn `withTx()`. |
| **M3 — Threat Engine, Foreshadowing & Crisis Queue** | `engine/threat-crisis.ts`, nối vào `advanceWorldTo()`, lệnh `MITIGATE_THREAT`, `REPAIR_BUILDING`, `FORTIFY_BASE`, cập nhật `EspStatePayload.pending_crisis` | M1, M2 | Kiểm chứng đủ 2 dấu hiệu nhân quả, hàng đợi tối đa `2`, đóng băng `QUEUED_FROZEN`, cooldown `48h`/hệ, 30 ngày offline an toàn. |
| **M4 — Combat Resolver v2 (Field & Base Crisis)** | `engine/combat-resolver-v2.ts` thay `NoopPhase1CombatResolver`, lệnh `RESOLVE_CRISIS`, nhánh `FIELD_COMBAT` trong `expedition.ts`, rớt `mutant_tissue`/`mutant_herb` | M1, M3 | Tách biệt 2 lớp `defense` vs `combat_power`, deterministic seed, giữ sàn tài nguyên `>= 10`. |
| **M5 — External NPCs & Blind Vault** | `engine/npc.ts`, `engine/blind-vault.ts`, `services/blind-vault-gen.ts` + Zod Guardrails, lệnh `NPC_TRADE`, nhánh `EXTERNAL_NPC` & `BLIND_VAULT` | M1, M2, M4 | Trust bền qua đời Scavenger, ảnh hưởng `roaming_raiders`, Blind Vault ẩn nội dung `SEALED` & chặn JSON bẩn. |
| **M6 — Web Companion UI Sync & ESP32 Simulator** | Hiển thị Weather, Foreshadowing, Crisis Actions, Building Repair, External NPC trade & Blind Vault counter trên Web + ESP32 Sim (giữ nguyên style Sepia Parchment) | M2–M5 | Chơi trọn vẹn vòng lặp Phase 2 trên cả Web và ESP32 Simulator `240×135`, toàn bộ bộ test Phase 1 + Phase 2 PASS. |

### 10.2. Bảng 5 Quyết định Phase 2 Đã Chốt (`[Đã thống nhất — P2]`)

| # | Quyết định | Trạng thái | Luật Bắt buộc Áp dụng từ M1–M6 |
| :-: | :--- | :---: | :--- |
| **1** | **Base Defender Safety** | **APPROVED** | Scavenger thủ Trạm 09 không thể chết tại căn cứ; thua nặng tối đa xuống sàn **`hp = 15`** (trọng thương cần thuốc/nghỉ). Luật tử vong `FAILED_DEAD` (`hp <= 0`) chỉ giữ cho Expedition ngoài đường. |
| **2** | **Roaming Raiders `36h` Deadline** | **APPROVED** | Quá `36h` mất ưu đãi đàm phán mềm, chi phí cống nạp `NEGOTIATE` tăng **`+25%`**; Crisis vẫn giữ `CRISIS_PENDING`, không tự thua/tấn công/cướp. Web & ESP32 phải hiển thị rõ chi phí/hậu quả này trước khi xác nhận. |
| **3** | **Base Defense Recovery** | **APPROVED** | `defense` không tự hồi thụ động; dùng lệnh **`FORTIFY_BASE`** (`scrap_metal + power`), phải hiển thị rõ chi phí & lượng `defense` hồi trước khi xác nhận, chi phí không được tạo softlock. |
| **4** | **RSS / LLM Default** | **APPROVED** | Mặc định **TẮT** cả RSS và LLM (`0`); chạy đầy đủ 100% bằng YAML fallback & `DeterministicRng`. Cho phép bật/cấu hình độc lập qua Admin/`.env`; lỗi/timeout bên ngoài không được chặn Heartbeat, catch-up hay giao dịch game. |
| **5** | **Building Condition** | **APPROVED** | `DAMAGED` và `CONTAMINATED` giảm **`50%`** sản lượng, **không hạ `level`**, chỉ khôi phục sau `REPAIR_BUILDING`. Tách `buildings.condition` (`INTACT`/`DAMAGED`/`CONTAMINATED`) khỏi `buildings.status` (`ACTIVE`/`PAUSED_HIBERNATION`), chi phí sửa tỷ lệ theo cấp và không gây softlock. |

### 10.3. Xác nhận Nhất quán & Sẵn sàng cho M1

* **Nhất quán giữa `01-world-design.md`, `02-server-spec.md` và `03-phase2-tech-design.md`:** Toàn bộ nguyên tắc `Realchill`, giới hạn hàng đợi `2`, cooldown `48h`/hệ, `Foreshadowing >= 2` dấu hiệu nhân quả, tách biệt `defense` vs `combat_power`, 12 mã thời tiết, 4 External NPC và guardrails Blind Vault khớp 100%.
* **2 điểm kế thừa được làm rõ từ `02-server-spec.md`:**
  1. Tên file migration Phase 2 là **`003_phase2.sql`** (thay cho ghi chú dự kiến `002_phase2.sql` cũ vì `002_decoded_tapes.sql` đã dùng ở Phase 1).
  2. Trạng thái hư hại công trình dùng cột riêng **`buildings.condition`** thay vì nhét `'DAMAGED'` vào `buildings.status`.
* **Kết luận tại thời điểm v1.1:** Các quyết định trong phạm vi Phase 2 ban đầu đã được chốt để triển khai M1. Các đề xuất bổ sung ở mục 10.4 bên dưới là yêu cầu mở mới từ người chơi, **chưa được duyệt và không làm thay đổi phạm vi/luật Phase 2 hiện hành**.

### 10.4. Thiết kế mở rộng & Phân kỳ: Điện năng, Roster Scavenger và Dân số

> Mục này ghi nhận hướng mở rộng dựa trên review code thực tế; không thay thế 7 hệ Phase 2 và không tự coi schema/config là gameplay. Phân kỳ: **Phase 2** hoàn thiện đường dùng power và quản lý roster Scavenger hiện có; **Giai đoạn 3** xây mô hình cư dân chung, chuyển cư dân thành Scavenger và người sống sót xin trú. VPS vẫn là nơi duy nhất lưu state, kiểm tra luật, RNG và xử lý lệnh; Web/ESP32 chỉ đọc state và gửi command.

#### A. Điện năng: biến power thành vòng lặp người chơi chủ động

**Hiện trạng:** `base_resources.power` và `solar_grid` đã có; `applyDailyHeartbeat()` cộng điện mặt trời mỗi ngày, áp dụng tiêu hao và sàn ngủ đông. `battery_cell` cùng `electronic_parts` đã có trong vật phẩm/loot một số khu và encounter. Thiếu gameplay chuyển vật tư/pin thành power hoặc lựa chọn sử dụng điện có chủ đích; không được tạo item hoặc solar loop trùng lặp.

**Thiết kế:** giữ `power` làm số dư điện duy nhất và `solar_grid` làm nguồn nền. Thêm thao tác chuyển `battery_cell` thành điện khả dụng ở trạm, bằng lệnh server-authoritative có preview số pin tiêu hao và power nhận được; chỉ nhận vật tư trong kho và cập nhật trong cùng transaction/idempotency flow. `electronic_parts` là vật liệu sửa/nâng cấp, không tự đổi thành điện. Chưa thêm máy phát nhiên liệu hoặc pin sạc lại: hai nguồn này chưa có thông số/công thức được duyệt và sẽ tạo thêm economy.

**Đề xuất cân bằng cần Trạm trưởng duyệt trước khi bật converter:** `1 battery_cell → 6 power`, cấu hình trong `resources.yaml`. Căn cứ: `solar_grid Lv1` đang tạo `6 power/ngày`, còn daily drain là `8`; một cell tương đương một ngày sản lượng solar Lv1, bù 75% tổng tiêu hao 1 ngày hoặc 3 ngày phần thiếu ròng `2 power/ngày` khi chỉ có Solar Lv1. Quy đổi không vượt `power_max`; ở cap thì không cho tiêu pin (tránh mất giá trị). `electronic_parts` không thể đổi thẳng thành năng lượng vì là linh kiện, không nhiên liệu; giữ chúng cho sửa/nâng cấp solar và gear. Cách này tạo nguồn chủ động nhưng cell vẫn có cơ hội phí nâng cấp solar (Lv2 cần cell) nên người chơi phải chọn giữa điện tức thời và tiến triển. **Chưa triển khai giá trị 6 trong code cho tới khi được duyệt.**

#### B. Nhiều Scavenger & chiêu mộ từ cư dân trong trạm

**Hiện trạng:** bảng `scavengers`, lệnh `RECRUIT_SCAVENGER`, candidate generation sau khi chết và gear riêng đã có. Tuyển hiện chỉ cho phép khi không có Scavenger hoạt động, xóa candidate còn lại; dispatch tự chọn một active Scavenger mới nhất và chỉ có một expedition world-wide. Đây là lifecycle kế nhiệm, chưa phải roster điều phối.

**Thiết kế Phase 2:** mở rộng chính `scavengers`/candidate lifecycle, không tạo bảng nhân vật thứ hai. Roster hiển thị tất cả Scavenger đã tuyển và candidate; cho phép tuyển candidate khi đã có người, giữ các candidate chưa chọn thay vì xóa, và chọn `scavenger_id` khi dispatch. Vẫn giới hạn một expedition đang chạy trên toàn thế giới để giữ nhịp loot/heartbeat và tránh cân bằng lại song song. Người ở nhà có thể được chọn phòng thủ theo luật Combat; gear, HP, stamina, radiation và lịch sử gắn với đúng ID. Candidate sau khi chết tiếp tục là đường kế nhiệm.

**Giai đoạn 3:** dân thường có cùng identity/roster; command tuyển dân thường chuyển role của cùng nhân vật thành Scavenger sau quyết định/điều kiện gameplay. Chưa triển khai role conversion trong Phase 2 vì hiện chưa có cư dân, hồ sơ hay nhu cầu dân số; thêm một hệ ứng viên/cư dân riêng sẽ gây trùng lặp.

**Quyết định:** Phase 2 mở nhiều nhân vật đã tuyển và chọn người đi, nhưng chưa cho phép nhiều expedition đồng thời (không có căn cứ cân bằng loot/tempo cho song song). Chuyển đổi dân thường thành Scavenger và recruitment từ cư dân thuộc Giai đoạn 3 cùng mô hình roster chung.

#### C. Dân số Trạm 09 & người lang thang đến xin trú

**Tách hai nhóm để tránh nhập nhằng:**
- **Cư dân trong trạm (`station_population`):** người đang được nhận vào cộng đồng, có thể làm việc và tiêu thụ nhu yếu phẩm; gồm Scavenger đang nghỉ tại trạm nếu thiết kế chọn tính họ vào tổng dân.
- **Người ngoài trạm (`wanderers` / người xin trú):** nhân vật/sự kiện chưa phải cư dân. Họ xuất hiện theo sự kiện có điều kiện, chờ quyết định của Trạm trưởng; không tự động chiếm chỗ, tiêu hao tài nguyên hay trở thành thành viên.

**Vòng tiếp nhận đề xuất:** mỗi ngày hoặc sau mốc gameplay phù hợp, có xác suất có kiểm soát xuất hiện người lang thang (giảm/tăng theo tín hiệu radio, thời tiết, danh tiếng và sức chứa — các yếu tố cụ thể cần duyệt). Tạo sự kiện `WANDERER_ARRIVAL`/`WAITING_ORDER` với thông tin nhu cầu/kỹ năng và rủi ro đã biết; người chơi chọn nhận, từ chối, hoặc trao đổi/giúp đỡ một lần. Nhận người cần chỗ ở và mức dự trữ nước/lương thực tối thiểu; có thể giới hạn tiếp nhận để tránh tăng dân số mất kiểm soát. Không có quyết định tự động gây chết người khi offline.

**Mô hình dân số khởi đầu nên đơn giản:** lưu số cư dân hiện có, sức chứa chỗ ở, số người khỏe/bị thương/mất tích và vai trò công việc; tính tiêu thụ nước/lương thực theo đầu người ở heartbeat nhưng có sàn bảo vệ `Realchill`, không để cư dân chết hoặc bị xóa khi offline. Khi thiếu chỗ/nhu yếu phẩm, hệ thống chuyển sang cảnh báo/quyết định chờ (hoặc ngừng nhận người), không tự trục xuất hay xử thua. Điện chỉ tiêu thụ theo công trình/thiết bị trước; chỉ thêm tiêu thụ điện đầu người nếu có lý do gameplay và được cân bằng rõ.

**Phân kỳ khuyến nghị:** Phase 2 chỉ chừa điểm nối/API và ghi nhận nội dung cần thống nhất; đưa hồ sơ cư dân, tuyển Scavenger từ cư dân, người xin trú, sức chứa và tiêu thụ dân số thành một milestone xã hội riêng (Phase 3 hoặc Phase 2.x được duyệt). Trước khi triển khai phải chốt: dân số khởi đầu, roster Scavenger, trần dân số/sức chứa, tốc độ tiêu thụ, tần suất người lang thang, và các lựa chọn từ chối/tiếp nhận. Không tự coi các con số đề xuất ở `01-world-design.md` là gameplay đã chạy.
