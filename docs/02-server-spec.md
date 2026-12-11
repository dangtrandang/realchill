> **Trạng thái / thẩm quyền:** Đây là đặc tả thiết kế/triển khai lịch sử, không phải contract API/runtime hiện tại. Một số endpoint, schema, identity, idempotency, payload examples và tiêu chí nghiệm thu trong tài liệu này đã lỗi thời hoặc chưa bao giờ được triển khai đúng như mô tả. Đối với firmware/backend integration, chỉ dùng [VPS_SOURCE_OF_TRUTH.md](VPS_SOURCE_OF_TRUTH.md) và xác minh runtime theo [ESP32_FIRMWARE_BUILD_PROCEDURE.md](ESP32_FIRMWARE_BUILD_PROCEDURE.md). Không dùng các ví dụ JSON hoặc byte caps trong tài liệu này làm căn cứ triển khai client.
>
> **Mục tiêu lịch sử:** Ghi lại thiết kế kỹ thuật ban đầu cho backend Phase 1 và rationale của quyết định; các chi tiết dưới đây cần đối chiếu code trước khi áp dụng.
> **Tài liệu nguồn:** [01-world-design.md](01-world-design.md) *(v2.1)* · **Phần cứng ESP32:** [../READMEesp32.md](../READMEesp32.md)
>
> **Mục tiêu:** Chuyển hóa toàn bộ luật chơi Phase 1 thành đặc tả kỹ thuật đầy đủ (kiến trúc module, SQLite schema, YAML config, Clock/Catch-up, RTS state machine, Event Ledger & Seed, Transaction/Idempotency, API Contract đa thiết bị và khớp nối mở rộng Phase 2–4) để lập trình viên triển khai Backend Phase 1 mà không phải tự đoán luật chơi.

---

## Quy ước Nhãn trong Tài liệu

| Nhãn | Ý nghĩa |
| :--- | :--- |
| **`[Đã thống nhất]`** | Luật chơi hoặc ràng buộc kiến trúc đã chốt từ `01-world-design.md` v2.1; Backend bắt buộc tuân thủ. |
| **`[Đề xuất kỹ thuật]`** | Thiết kế triển khai, schema, công thức hoặc giá trị mặc định kỹ thuật hợp lý cho Backend. |
| **`[Initial Balance — YAML]`** | Thông số cân bằng khởi điểm đặt trong file YAML (`content/world/*.yaml`); dễ điều chỉnh, không khóa cứng trong code. |
| **`[Extension Phase 2..4]`** | Điểm chờ / interface kiến trúc cho Phase 2–4; **chưa triển khai gameplay** trong MVP Phase 1. |

---

## 1. Tổng quan, Phạm vi Phase 1 & Nguyên tắc Bắt buộc

### 1.1. Bảy Nguyên tắc Kiến trúc Bất biến `[Đã thống nhất]`
1. **Nguồn sự thật duy nhất (`Single Source of Truth`):** Server (VPS + SQLite) là nơi duy nhất tính toán, xác thực và lưu trạng thái chính thức. Client không tự quyết định kết quả.
2. **Độc lập thiết bị (`Device-Agnostic`):** ESP32 (`especc`), Web Companion và **Android Client (tương lai)** dùng chung một Game Engine, một tài khoản/thế giới và cùng một bộ Core API. Logic game tuyệt đối không phụ thuộc vào phần cứng ESP32 hay UI Web.
3. **Code thuần quyết định `Facts`:** Mọi thay đổi tài nguyên, loot, trạng thái sống/chết và kết quả sự kiện do TypeScript Engine quyết định xác định từ `seed` + luật YAML. LLM (ở Phase 2+) chỉ diễn đạt văn bản trong giới hạn.
4. **`Realchill` — Bảo vệ người chơi offline:** Không tự hủy Trạm 09, không giết người ở căn cứ, không xóa tài nguyên/tiến trình, không tự kết thúc khủng hoảng theo hướng thua.
5. **Quy ước đồng hồ:** `1 ngày game = 24 giờ thực`; lưu trữ toàn bộ mốc thời gian nội bộ bằng **UTC (`Unix epoch ms`)** và hiển thị ở múi giờ **GMT+7 (`Asia/Ho_Chi_Minh`)**.
6. **Không giả lập đồng hồ trên ESP32:** Khi mất Wi-Fi hoặc sau Deep Sleep, Server chỉ cung cấp ảnh chụp (`snapshot`) + `eta_sec` tương đối + `sync_hm`; ESP32 không tự đoán thời gian trôi qua lúc mất kết nối.
7. **Truy nguyên & Tái tạo (`Seed + Event Ledger`):** Mọi sự kiện quan trọng đều ghi vào `event_ledger` (append-only) kèm `seed`, `preconditions`, `facts`, `outcome` và `consequences`.

### 1.2. Ranh giới Phạm vi Phase 1 vs. Phase 2–4

| Thành phần | Phase 1 (Triển khai đầy đủ cho MVP) | Phase 2–4 (Chỉ tạo khung kiến trúc / Interface) |
| :--- | :--- | :--- |
| **Căn cứ & Tài nguyên** | `water`, `food`, `power`, `defense`; 5 công trình (`Lv 1 → Lv 4`); chế độ Ngủ đông (`floor = 10`). | Tác động tiêu hao phụ từ 4–8 cư dân nội bộ (GĐ3). |
| **`Scavenger` & `Legacy`** | 4 chỉ số (`hp`, `stamina`, `radiation`, `morale`), 5 nghề cũ, hy sinh, `corpse_beacon`, tuyển ứng viên mới. | Scavenger ở nhà tham gia `BaseDefenseInput` (GĐ2). |
| **Bản đồ & RTS** | 8 khu vực 4 tầng, 4 pha (`TRAVELING_OUT`, `EXPLORING`, `RETURNING`, `ARRIVED_WAIT_CLAIM`), `WAITING_ORDER` + timeout `36h`. | Sự kiện chạm trán 3 hệ đe dọa & Blind Vault (GĐ2). |
| **Kho đồ & Trang bị** | Stackable items, chế tạo (`workbench`), sửa đồ, 3 ô trang bị Random Stat (`7` affix + cap), độ bền về `0` hỏng tạm. | Nguyên liệu `mutant_tissue`, `mutant_herb` rơi từ Combat (GĐ2). |
| **Combat & Khủng hoảng** | **Chưa có Combat phức tạp.** Chỉ định nghĩa `ICombatResolver` interface + bảng chờ `crises` / `threat_cooldowns`. | Combat Resolver có công thức YAML, 3 hệ đe dọa, `Foreshadowing Chain`, `CRISIS_PENDING` tối đa `2` + cooldown `48h` (GĐ2). |
| **Thế giới & Xã hội** | Kỳ ngộ sinh tồn Phase 1 đọc từ YAML tĩnh (`encounters_p1.yaml`), không cần LLM. | RSS Cron thời tiết, LLM `INarratorService`, 4 NPC ngoài, Blind Vault (GĐ2); Cư dân (GĐ3); Điều tra/Án mạng (GĐ4). |

---

## 2. Công nghệ, Triển khai Dockge & Cấu trúc Module

### 2.1. Stack Công nghệ Đề xuất `[Đề xuất kỹ thuật]`

| Lớp | Công nghệ chọn | Lý do phù hợp Solo VPS / Dockge |
| :--- | :--- | :--- |
| **Runtime & Ngôn ngữ** | **Node.js 24 LTS + TypeScript 5.x** (`strict: true`) | Nhẹ (~50–80 MB RAM), dùng chung TypeScript + Zod giữa Backend, Web và YAML validator. |
| **HTTP Framework** | **Fastify v5 + `@fastify/cookie`** | Nhanh, hỗ trợ Session Cookie an toàn cho Web và JSON API cho ESP32/Android. |
| **Database** | **SQLite 3 (`node:sqlite` tích hợp sẵn)** | `DatabaseSync` + `backup()` native trong Node 24 (không cần biên dịch C++ addon), hỗ trợ `WAL` + `BEGIN IMMEDIATE` chống race condition đa thiết bị. |
| **Validation & Config** | **Zod + `yaml`** | Validate chặt toàn bộ file `content/world/*.yaml` lúc boot (fail-fast) và payload API. |
| **Lập lịch nền** | **`node-cron`** *(tùy chọn phụ trợ)* | Dùng **Lazy Catch-up** là chính (`advanceWorldTo` mỗi khi có request); Cron chỉ giữ vai trò phụ trợ cho Phase 2 (kéo RSS 06:00 GMT+7). |
| **Logging** | **`pino`** | Structured JSON log sạch sẽ cho giao diện log của Dockge. |

### 2.2. Cấu hình SQLite Bắt buộc (`PRAGMA`) `[Đề xuất kỹ thuật]`
Mỗi lần mở kết nối `game.db`, Backend bắt buộc chạy:
```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
```

### 2.3. Đóng gói Docker & Dockge (Kiểu C — Lai) `[Đã thống nhất]`
* Đóng gói thành **1 Container duy nhất** (`Port 3000`) chạy sau Reverse Proxy / Cloudflare trên VPS Dockge.
* **Hai Volume mount ra ngoài container:**
  1. `./data:/app/data` — chứa `game.db` (`game.db-wal`, `game.db-shm`) và file snapshot backup.
  2. `./content:/app/content:ro` — chứa cấu hình tĩnh YAML từ Git (`content/world/*.yaml`); sửa YAML rồi reload/restart stack không mất save.
* **Biến môi trường `.env` quản lý trong Dockge:**
  * `PORT=3000`
  * `DB_PATH=/app/data/game.db`
  * `CONTENT_DIR=/app/content/world`
  * `DISPLAY_TZ=Asia/Ho_Chi_Minh` *(hiển thị GMT+7; engine luôn tính UTC)*
  * `OWNER_PASSWORD=<mật khẩu chủ sở hữu>` *(dùng cho Web login & quản trị Solo Server)*
  * `COOKIE_SECURE=true` *(đặt `false` khi test HTTP local không TLS; `true` sau Cloudflare HTTPS)*
  * `BOOTSTRAP_DEVICE_TOKEN=<tùy chọn>` *(nếu đặt, tự seed 1 device token ESP32 mặc định khi DB mới chưa có token nào)*

### 2.4. Cấu trúc Thư mục & Ranh giới Module `[Đề xuất kỹ thuật]`

```text
server/
├── package.json
├── tsconfig.json
└── src/
    ├── index.ts                 # Điểm khởi động: nạp YAML -> mở SQLite -> chạy migrations -> bật Fastify
    ├── config/
    │   ├── yaml-loader.ts       # Đọc & cache content/world/*.yaml
    │   └── schemas.ts           # Zod schemas kiểm tra YAML khi khởi động
    ├── db/
    │   ├── client.ts            # Kết nối node:sqlite DatabaseSync, helper withTx() dùng BEGIN IMMEDIATE
    │   ├── migrations/
    │   │   └── 001_init.sql     # DDL Phase 1 + khung chờ crises/threat_cooldowns
    │   └── repositories/        # Các hàm truy vấn SQL thuần (worldRepo, gearRepo, ledgerRepo...)
    ├── clock/
    │   ├── game-clock.ts        # Chuyển đổi UTC <-> GMT+7, tính mốc Daily Heartbeat 06:00 GMT+7
    │   └── catchup.ts           # advanceWorldTo(tx, worldId, nowUtcMs): tính bù offline & RTS
    ├── rng/
    │   └── deterministic-rng.ts # SHA-256 seed derivation + Mulberry32 PRNG (cấm Math.random)
    ├── engine/                  # PURE DOMAIN LOGIC (Không import Fastify, HTTP, hay DTO của ESP32)
    │   ├── bootstrap.ts         # Khởi tạo thế giới mới từ world_seed + bootstrap.yaml
    │   ├── resource-cycle.ts    # Sản xuất -> Tiêu hao -> Sàn ngủ đông -> Hồi stamina/radiation
    │   ├── expedition.ts        # Máy trạng thái 4 pha, WAITING_ORDER, timeout 36h, loot & corp beacon
    │   ├── gear.ts              # Roll Random Stat, tính tổng affix có cap, hao mòn & sửa độ bền
    │   ├── craft.ts             # Kiểm tra công thức workbench, nâng cấp công trình, mở khóa khu
    │   └── ledger.ts            # Chuẩn hóa cấu trúc ghi Event Ledger
    ├── commands/
    │   ├── command-types.ts     # Union type toàn bộ Command + Zod schemas
    │   └── command-handler.ts   # Transaction + Idempotency + advanceWorldTo + Dispatch Engine
    ├── api/
    │   ├── auth.ts              # Owner session cookie (Web) + revocable device token (ESP32/Android)
    │   ├── auth-routes.ts       # /api/v1/auth/* (login/logout/me)
    │   ├── core-routes.ts       # /api/v1/* (Device-Agnostic cho Web, ESP32, Android tương lai)
    │   ├── esp-routes.ts        # /api/v1/esp/* (Thin Projection <= 3.5 KB + Outbox sync)
    │   └── admin-routes.ts      # /api/v1/admin/* (Bootstrap, Settings, Backup, Devices, Device Tokens)
    └── extensions/              # KHỚP NỐI PHASE 2–4 (Interface + No-op implementation cho Phase 1)
        ├── combat-resolver.ts   # ICombatResolver + NoopPhase1CombatResolver
        ├── crisis-queue.ts      # Khung interface CrisisQueueService (max 2, 48h cooldown)
        └── narrator.ts          # INarratorService (YAML fallback cho Phase 1)
```

> **Nguyên tắc ranh giới cứng:** Module `engine/` chỉ nhận dữ liệu domain + `DeterministicRng` + `GameConfig` và trả về kết quả thuần. Mọi logic đặc thù cho màn `240×135` (chia trang `140` ký tự, cắt menu `actions[]`, gộp `alert_priority`) chỉ được phép nằm trong `api/esp-routes.ts` (lớp Presenter/Adapter).

---

## 3. Cấu trúc Dữ liệu Cấu hình YAML (`content/world/*.yaml`)

Tất cả thông số cân bằng được tách khỏi mã nguồn để tinh chỉnh mà không sửa engine. Khi Server khởi động, `yaml-loader.ts` parse và validate qua Zod; nếu sai định dạng hoặc thiếu `item_id`/`zone_id` tham chiếu chéo thì **từ chối khởi động** và báo rõ dòng lỗi.

| File YAML | Nội dung chính | Nhãn |
| :--- | :--- | :--- |
| `bootstrap.yaml` | Tài nguyên khởi đầu, kho tối đa, cấp công trình đầu, vật phẩm đầu, trang bị đầu, khu mở sẵn, `world_seed` mặc định khi tạo mới | `[Initial Balance — YAML]` |
| `resources.yaml` | Tiêu hao ngày (`-10/-10/-8`), sàn ngủ đông (`10`), ngưỡng mở lại Tầng 3–4 (`>20`), trần `stamina` khi ngủ đông (`60`), tốc độ hồi stamina/tẩy xạ | `[Initial Balance — YAML]` |
| `buildings.yaml` | 5 công trình (`radio_station`, `water_purifier`, `hydroponic_garden`, `workbench`, `solar_grid`), bảng sản lượng/hiệu ứng `Lv 1→4`, chi phí nâng cấp | `[Gốc]` + `[Initial Balance — YAML]` |
| `zones.yaml` | 8 khu vực (4 tầng), `base_duration_sec`, điều kiện mở khóa, `stamina_cost`, `encounter_chance`, bảng loot trọng số, trần `max_gear_rarity`, tỉ lệ rủi ro | `[Gốc]` + `[Initial Balance — YAML]` |
| `items.yaml` | Danh mục trắng (`whitelist`) toàn bộ vật phẩm cộng dồn, nhóm loại, tác dụng hồi phục khi `USE_ITEM` | `[Gốc]` + `[Initial Balance — YAML]` |
| `recipes.yaml` | Công thức chế tạo vật tư, mở khóa đồ (`filter_mask`, `rad_suit`), sửa đồ (`repair_kit`) theo cấp `workbench` | `[Initial Balance — YAML]` |
| `gear_and_affixes.yaml` | Mẫu tên trang bị theo 3 ô (`weapon`, `armor`, `accessory`), 4 bậc hiếm, độ bền tối đa, pool 7 affix, biên giá trị và **trần cộng dồn (`affix_caps`)** | `[Gốc]` + `[Initial Balance — YAML]` |
| `backgrounds.yaml` | 5 nghề `Scavenger` (`electrician`, `field_medic`, `courier`, `mechanic`, `night_guard`), bộ hệ số buff/trade-off và pool tên ngẫu nhiên | `[Gốc]` + `[Initial Balance — YAML]` |
| `encounters_p1.yaml` | Bộ kỳ ngộ sinh tồn Phase 1 theo tầng (không cần LLM): sẵn `pages[]` (`<=140` ký tự/trang, tối đa `4` trang) và `choices[]` (`<=28` ký tự/nhãn) kèm kết quả xác định | `[Đề xuất kỹ thuật]` |

### 3.1. Giá trị Mặc định Đề xuất cho các Thông số Chưa chốt ở Nhóm A `[Initial Balance — YAML]`

1. **Tài nguyên khởi đầu (`bootstrap.yaml`) & Giới hạn kho (`resources.yaml`):**
   * Đề xuất khởi đầu: `water = 60`, `food = 60`, `power = 65`, `defense = 20`.
   * Giới hạn kho tài nguyên căn cứ (`*_max`): `water_max = 100`, `food_max = 100`, `power_max = 100`; `defense_max` mặc định `40` ở `solar_grid Lv1` và tăng `+15` mỗi cấp `solar_grid` (`40 → 55 → 70 → 85`).
   * Vật phẩm khởi đầu: `clean_water: 2`, `canned_food: 2`, `herbal_medkit: 1`, `scrap_metal: 6`, `cloth: 4`.
   * Trang bị khởi đầu: `1` món `weapon` bậc `common` (`"Ống tuýp sắt"`, độ bền `20/20`, `1` affix).
2. **Chi phí nâng cấp công trình đề xuất (`buildings.yaml` — `Lv1→Lv2 / Lv2→Lv3 / Lv3→Lv4`):**
   * Nhóm nguyên liệu dùng các `item_id` đã có trong `items.yaml` (`scrap_metal`, `cloth`, `electronic_parts`, `battery_cell`, `alloy_plate`, `energy_core`) + một lượng nhỏ `power` căn cứ:
     * `Lv1 → Lv2`: `scrap_metal: 8–12`, `cloth/electronic_parts: 2–4`, `power: 10`.
     * `Lv2 → Lv3`: `scrap_metal: 14–18`, `electronic_parts: 5–8`, `battery_cell: 2–3`, `power: 15`.
     * `Lv3 → Lv4`: `alloy_plate: 4–6`, `electronic_parts: 8–10`, `battery_cell: 4`, `energy_core: 1` (riêng `radio_station`/`solar_grid`/`workbench`), `power: 20`.
3. **Quy tắc Cộng dồn & Trần Affix (`gear_and_affixes.yaml`) `[Đã thống nhất]`:**
   * Các affix trên `weapon`, `armor`, `accessory` đang mặc (có `durability > 0`) được **cộng dồn tuyến tính**, sau đó kẹp trong giới hạn trần (`cap`) để không phá game:
     * `speed_boost` (giá trị **âm** = giảm thời gian chuyến đi): tổng không thấp hơn **`-45%`** (thời gian tối thiểu luôn `>= 55%` thời gian gốc trước buff nghề).
     * `evasion`: tối đa **`+55%`**.
     * `rad_resist`: tối đa **`+75%`**.
     * `durability_save`: tối đa **`+60%`**.
     * `combat_power`: tối đa **`+75%`**.
     * `loot_bonus`: tối đa **`+65%`**.
     * `rare_find`: tối đa **`+45%`**.

---

## 4. Database Schema (SQLite) & Quan hệ Dữ liệu

### 4.1. Sơ đồ Quan hệ Dữ liệu (ERD)

```mermaid
erDiagram
    worlds ||--|| base_resources : "has"
    worlds ||--o{ buildings : "contains"
    worlds ||--o{ scavengers : "employs"
    worlds ||--o{ zone_unlocks : "unlocks"
    worlds ||--o{ permanent_unlocks : "perm_unlocks"
    worlds ||--o{ inventory_stacks : "stores"
    worlds ||--o{ gear_items : "owns"
    worlds ||--o{ corpse_beacons : "marks"
    worlds ||--o{ expeditions : "runs"
    worlds ||--o{ crises : "queues (P2+)"
    worlds ||--o{ threat_cooldowns : "tracks (P2+)"
    worlds ||--o{ event_ledger : "logs"
    worlds ||--o{ command_idempotency : "dedups"
    worlds ||--o{ device_sessions : "connects"
    worlds ||--o{ web_sessions : "authenticates"
    worlds ||--o{ device_tokens : "authorizes"
    scavengers ||--o{ expeditions : "executes"
    scavengers ||--o| corpse_beacons : "drops"
    gear_items }o--o| corpse_beacons : "held_in"
```

### 4.2. Migration Chuẩn Phase 1 (`001_init.sql`) `[Đề xuất kỹ thuật]`

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE worlds (
  id                          TEXT PRIMARY KEY,              -- mặc định 'default' cho solo
  world_seed                  TEXT NOT NULL,
  state_rev                   INTEGER NOT NULL DEFAULT 1,    -- tăng +1 sau mỗi command làm đổi state
  created_at_utc_ms           INTEGER NOT NULL,
  last_advanced_at_utc_ms     INTEGER NOT NULL,
  last_heartbeat_day          TEXT NOT NULL,                 -- YYYY-MM-DD tính theo ngày game (mốc 06:00 GMT+7)
  time_scale                  REAL NOT NULL DEFAULT 1.0,     -- 1.0 mặc định; Admin chỉnh để test
  waiting_order_timeout_hours INTEGER NOT NULL DEFAULT 36,   -- 12 | 24 | 36 | 0 (Disabled)
  is_hibernating              INTEGER NOT NULL DEFAULT 0,    -- 0 | 1
  config_version              TEXT NOT NULL DEFAULT '1.0'
);

CREATE TABLE base_resources (
  world_id       TEXT PRIMARY KEY REFERENCES worlds(id) ON DELETE CASCADE,
  water          REAL NOT NULL CHECK (water >= 0),
  food           REAL NOT NULL CHECK (food >= 0),
  power          REAL NOT NULL CHECK (power >= 0),
  defense        REAL NOT NULL CHECK (defense >= 0),
  water_max      INTEGER NOT NULL DEFAULT 100,
  food_max       INTEGER NOT NULL DEFAULT 100,
  power_max      INTEGER NOT NULL DEFAULT 100,
  defense_max    INTEGER NOT NULL DEFAULT 40,
  updated_at_utc_ms INTEGER NOT NULL
);

CREATE TABLE buildings (
  world_id       TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  building_id    TEXT NOT NULL,                              -- radio_station | water_purifier | ...
  level          INTEGER NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 4),
  status         TEXT NOT NULL DEFAULT 'ACTIVE',             -- ACTIVE | PAUSED_HIBERNATION | DAMAGED (P2+)
  updated_at_utc_ms INTEGER NOT NULL,
  PRIMARY KEY (world_id, building_id)
);

CREATE TABLE scavengers (
  id             TEXT PRIMARY KEY,
  world_id       TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  generation_no  INTEGER NOT NULL,
  name           TEXT NOT NULL,
  background_id  TEXT NOT NULL,                              -- electrician | field_medic | ...
  status         TEXT NOT NULL,                              -- CANDIDATE | IDLE | ON_EXPEDITION | DEAD
  hp             INTEGER NOT NULL CHECK (hp BETWEEN 0 AND 100),
  stamina        REAL NOT NULL CHECK (stamina BETWEEN 0 AND 100),
  radiation      REAL NOT NULL CHECK (radiation BETWEEN 0 AND 100),
  morale         INTEGER NOT NULL CHECK (morale BETWEEN 0 AND 100),
  weapon_gear_id    TEXT NULL,
  armor_gear_id     TEXT NULL,
  accessory_gear_id TEXT NULL,
  died_zone_id      TEXT NULL,
  recruited_at_utc_ms INTEGER NULL,
  died_at_utc_ms      INTEGER NULL
);
CREATE INDEX idx_scavengers_world_status ON scavengers(world_id, status);

CREATE TABLE zone_unlocks (
  world_id       TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  zone_id        TEXT NOT NULL,
  unlocked_at_utc_ms INTEGER NOT NULL,
  PRIMARY KEY (world_id, zone_id)
);

CREATE TABLE permanent_unlocks (
  world_id       TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  unlock_key     TEXT NOT NULL,                              -- 'filter_mask' (Tầng 3) | 'rad_suit' (Tầng 4)
  unlocked_at_utc_ms INTEGER NOT NULL,
  PRIMARY KEY (world_id, unlock_key)
);

CREATE TABLE inventory_stacks (
  world_id       TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  item_id        TEXT NOT NULL,
  qty            INTEGER NOT NULL CHECK (qty >= 0),
  PRIMARY KEY (world_id, item_id)
);

CREATE TABLE gear_items (
  id               TEXT PRIMARY KEY,
  world_id         TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  template_id      TEXT NOT NULL,
  name             TEXT NOT NULL,
  slot             TEXT NOT NULL,                            -- weapon | armor | accessory
  rarity           TEXT NOT NULL,                            -- common | uncommon | rare | epic
  durability       INTEGER NOT NULL CHECK (durability >= 0),
  max_durability   INTEGER NOT NULL CHECK (max_durability > 0),
  affixes_json     TEXT NOT NULL,                            -- JSON array [{affix_id, value}]
  location         TEXT NOT NULL,                            -- STASH | EQUIPPED | CORPSE_BEACON
  corpse_beacon_id TEXT NULL,
  roll_seed        TEXT NOT NULL,
  created_at_utc_ms INTEGER NOT NULL
);
CREATE INDEX idx_gear_world_loc ON gear_items(world_id, location);

CREATE TABLE corpse_beacons (
  id                TEXT PRIMARY KEY,
  world_id          TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  scavenger_id      TEXT NOT NULL REFERENCES scavengers(id),
  scavenger_name    TEXT NOT NULL,
  generation_no     INTEGER NOT NULL,
  zone_id           TEXT NOT NULL,
  status            TEXT NOT NULL,                           -- ACTIVE | RECLAIMED | SUPERSEDED
  created_at_utc_ms INTEGER NOT NULL,
  resolved_at_utc_ms INTEGER NULL
);
CREATE INDEX idx_beacons_world_status ON corpse_beacons(world_id, status);

CREATE TABLE expeditions (
  id                          TEXT PRIMARY KEY,
  world_id                    TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  scavenger_id                TEXT NOT NULL REFERENCES scavengers(id),
  zone_id                     TEXT NOT NULL,
  phase                       TEXT NOT NULL,                 -- TRAVELING_OUT | EXPLORING | WAITING_ORDER | RETURNING | ARRIVED_WAIT_CLAIM | CLAIMED | FAILED_DEAD
  seed                        TEXT NOT NULL,
  total_duration_sec          INTEGER NOT NULL,
  travel_out_sec              INTEGER NOT NULL,
  explore_sec                 INTEGER NOT NULL,
  return_sec                  INTEGER NOT NULL,
  elapsed_active_sec          REAL NOT NULL DEFAULT 0,       -- giây đã đi (không tính lúc WAITING_ORDER)
  started_at_utc_ms           INTEGER NOT NULL,
  phase_started_at_utc_ms     INTEGER NOT NULL,
  paused_at_utc_ms            INTEGER NULL,
  waiting_order_deadline_utc_ms INTEGER NULL,
  pending_event_json          TEXT NULL,                     -- kịch bản + choices chuẩn cho ESP32/Web
  chosen_option_id            TEXT NULL,
  staged_loot_json            TEXT NULL,                     -- loot chờ claim khi về tới căn cứ
  summary_json                TEXT NULL,                     -- tóm tắt báo cáo chuyến đi
  completed_at_utc_ms         INTEGER NULL
);
CREATE INDEX idx_expeditions_world_phase ON expeditions(world_id, phase);

-- Khung chờ Phase 2 (chỉ giữ schema chuẩn để sau này kích hoạt, Phase 1 luôn rỗng)
CREATE TABLE crises (
  id                  TEXT PRIMARY KEY,
  world_id            TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  threat_system       TEXT NOT NULL,                         -- mutant_beast | mutant_flora | roaming_raiders
  cause_chain_key     TEXT NOT NULL,
  severity            INTEGER NOT NULL DEFAULT 1,
  status              TEXT NOT NULL,                         -- CRISIS_PENDING | RESOLVED | MERGED
  title               TEXT NOT NULL,
  payload_json        TEXT NOT NULL,
  created_at_utc_ms   INTEGER NOT NULL,
  resolved_at_utc_ms  INTEGER NULL
);
CREATE INDEX idx_crises_world_status ON crises(world_id, status);

CREATE TABLE threat_cooldowns (
  world_id             TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  threat_system        TEXT NOT NULL,                        -- mutant_beast | mutant_flora | roaming_raiders
  cooldown_until_utc_ms INTEGER NOT NULL,
  PRIMARY KEY (world_id, threat_system)
);

-- Sổ cái sự kiện bất biến (Append-Only Event Ledger)
CREATE TABLE event_ledger (
  seq                INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id           TEXT NOT NULL UNIQUE,
  world_id           TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  event_type         TEXT NOT NULL,
  actor_type         TEXT NOT NULL,                          -- SYSTEM | OPERATOR | SCAVENGER | DEVICE_SYNC
  actor_id           TEXT NULL,
  location           TEXT NOT NULL,                          -- base | <zone_id>
  seed               TEXT NULL,
  preconditions_json TEXT NOT NULL DEFAULT '{}',
  facts_json         TEXT NOT NULL DEFAULT '{}',
  outcome_json       TEXT NOT NULL DEFAULT '{}',
  consequences_json  TEXT NOT NULL DEFAULT '{}',
  summary_short      TEXT NOT NULL,                          -- <= 140 chars cho ESP32 inbox
  occurred_at_utc_ms INTEGER NOT NULL
);
CREATE INDEX idx_ledger_world_seq ON event_ledger(world_id, seq DESC);

CREATE TABLE command_idempotency (
  world_id           TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  idempotency_key    TEXT NOT NULL,
  device_id          TEXT NOT NULL,
  client_seq         INTEGER NULL,
  command_type       TEXT NOT NULL,
  status             TEXT NOT NULL,                          -- APPLIED | SKIPPED_STALE | REJECTED
  result_json        TEXT NOT NULL,
  resulting_state_rev INTEGER NOT NULL,
  created_at_utc_ms  INTEGER NOT NULL,
  PRIMARY KEY (world_id, idempotency_key)
);

CREATE TABLE device_sessions (
  device_id          TEXT PRIMARY KEY,
  world_id           TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  device_type        TEXT NOT NULL,                          -- ESP32 | WEB | ANDROID
  last_seen_at_utc_ms INTEGER NOT NULL,
  last_state_rev     INTEGER NOT NULL,
  last_ip            TEXT NULL
);

CREATE TABLE web_sessions (
  session_id_hash    TEXT PRIMARY KEY,
  world_id           TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  created_at_utc_ms  INTEGER NOT NULL,
  expires_at_utc_ms  INTEGER NOT NULL,
  revoked_at_utc_ms  INTEGER NULL,
  user_agent         TEXT NULL
);

CREATE TABLE device_tokens (
  id                 TEXT PRIMARY KEY,
  world_id           TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  device_id          TEXT NOT NULL,
  device_type        TEXT NOT NULL,                          -- ESP32 | ANDROID
  label              TEXT NOT NULL,
  token_hash         TEXT NOT NULL UNIQUE,                   -- SHA-256 hex của bearer token
  created_at_utc_ms  INTEGER NOT NULL,
  last_used_at_utc_ms INTEGER NULL,
  revoked_at_utc_ms  INTEGER NULL
);
CREATE INDEX idx_device_tokens_active ON device_tokens(world_id, revoked_at_utc_ms);
```

> **Ghi chú mở rộng Migration tương lai `[Extension Phase 2..4]`:**
> * `002_phase2.sql`: Thêm `daily_weather`, `external_npcs`, `blind_vault`, `threat_foreshadowing` (`crises` & `threat_cooldowns` đã sẵn ở `001`).
> * `003_phase3.sql`: Thêm `residents` (4–8 cư dân), `resident_relations`, `social_events`.
> * `004_phase4.sql`: Thêm `cases` (vụ án & `Case Facts`), `case_clues`, `verdicts`.

---

## 5. World Bootstrap (Khởi tạo Thế giới & Tái tạo Kiểm thử) `[Đề xuất kỹ thuật]`

Để đảm bảo tái tạo chính xác trạng thái khi phát hiện lỗi hoặc chạy kiểm thử tự động:

1. **Điều kiện kích hoạt:**
   * Tự động chạy khi Server boot lần đầu và bảng `worlds` chưa có bản ghi `'default'`.
   * Hoặc chạy chủ động qua `POST /api/v1/admin/bootstrap` với tùy chọn truyền vào `world_seed` cố định (dùng trong test/reset).
2. **Quy trình Bootstrap (thực thi trọn vẹn trong 1 Transaction `BEGIN IMMEDIATE`):**
   1. Tạo `worlds` với `id = 'default'`, `world_seed` (từ payload hoặc crypto random nếu tạo mới), `state_rev = 1`, `last_advanced_at_utc_ms = nowUtcMs`, `last_heartbeat_day` tính từ `nowUtcMs` theo mốc `06:00 GMT+7`.
   2. Tạo `base_resources` từ `bootstrap.yaml` (`water=60, food=60, power=65, defense=20, *_max=100, defense_max=40`).
   3. Tạo `5` công trình trong `buildings` ở `level = 1`, `status = 'ACTIVE'`.
   4. Mở khóa `2` khu vực Tầng 1 (`old_tenement`, `abandoned_market`) trong `zone_unlocks`.
   5. Nạp các vật phẩm cộng dồn khởi đầu vào `inventory_stacks`.
   6. Dùng `DeterministicRng(world_seed, "bootstrap_scavenger", "gen_1", 0)` tạo `Scavenger` đời 1 (`generation_no = 1`, `status = 'IDLE'`, `hp = 100`, `stamina = 100`, `radiation = 0`, `morale = 75`) kèm `1` món `weapon` bậc `common` đang mặc (`location = 'EQUIPPED'`, `scavengers.weapon_gear_id` trỏ tới nó).
   7. Ghi sự kiện `WORLD_BOOTSTRAPPED` vào `event_ledger` (`seq = 1`).

---

## 6. Game Clock, `Daily Heartbeat` & Tính Bù Offline (`advanceWorldTo`)

### 6.1. Quy ước Thời gian `[Đã thống nhất]`
* **`1 ngày game = 24 giờ thực` (`86,400,000 ms`)**, chia cho `worlds.time_scale` (`1.0` mặc định).
* Nội bộ Server chỉ dùng **UTC milliseconds**; không lưu chuỗi giờ local trong logic.
* Chuyển đổi sang **GMT+7** chỉ thực hiện ở bước xác định ranh giới ngày `Daily Heartbeat` và lớp Presenter (`sync_hm`, nhật ký Web).
* **Mốc `Daily Heartbeat`:** **`06:00:00 GMT+7`** (`23:00:00 UTC` ngày hôm trước) `[Đề xuất kỹ thuật]` — trùng khớp với lịch chạy bản tin RSS hằng ngày ở Phase 2.

### 6.2. Cơ chế Lazy Catch-up (`advanceWorldTo(tx, worldId, nowUtcMs)`) `[Đề xuất kỹ thuật]`
Thay vì chạy vòng lặp tick mỗi giây tốn CPU, **mọi request đọc hoặc ghi vào thế giới đều gọi `advanceWorldTo(..., now)` ngay đầu Transaction**. Do đó, dù VPS tắt máy hay ESP32 ngủ 7 ngày, ngay giây đầu tiên người chơi kết nối lại, trạng thái được tính bù chính xác tới từng mili-giây.

* **Giới hạn an toàn chống nhảy ngược đồng hồ:** Nếu `nowUtcMs < world.last_advanced_at_utc_ms` (lệch NTP nhỏ), ép `effectiveNow = world.last_advanced_at_utc_ms` (không bao giờ tính thời gian âm).
* **Thứ tự tính bù theo dòng thời gian thực** (để xử lý đúng các mốc xen kẽ nhau khi vắng mặt nhiều ngày):
  1. Gom tất cả **mốc sự kiện thời gian** nằm trong khoảng `(last_advanced_at_utc_ms, nowUtcMs]`:
     * Các mốc `Daily Heartbeat` (`06:00 GMT+7` mỗi ngày bỏ lỡ).
     * Các mốc pha chuyến đi đang chạy (`TRAVELING_OUT → EXPLORING`, `EXPLORING → WAITING_ORDER / RETURNING`, `WAITING_ORDER → deadline 36h → RETURNING`, `RETURNING → ARRIVED_WAIT_CLAIM`).
  2. Sắp xếp các mốc theo thời gian tăng dần và **xử lý tuần tự** từng mốc một.
  3. Với khoảng thời gian `Scavenger` đang ở trạng thái `IDLE` trong căn cứ, hồi `stamina` và giảm `radiation` (nếu `water_purifier >= Lv3`).
  4. Nếu vắng mặt **nhiều ngày** (VD 7 ngày): Heartbeat vẫn chạy đủ `7` vòng tính toán tài nguyên, nhưng trong `event_ledger` chỉ ghi **1 bản ghi gộp `OFFLINE_CATCHUP_SUMMARY`** (kèm chi tiết số ngày và trạng thái ngủ đông trong `facts_json`) để không làm tràn hộp thư ESP32.

### 6.3. Vòng đời Tài nguyên, Phục hồi Ngủ đông & Thứ tự Tính toán trong Mỗi `Daily Heartbeat` `[Đã thống nhất]`

Để **không bao giờ đẩy căn cứ vào bế tắc không thể phục hồi** đồng thời vẫn giữ bảo vệ `Realchill`, thứ tự bắt buộc trong mỗi chu kỳ `Daily Heartbeat` là:

1. **Bước 1 — Đọc trạng thái tài nguyên đầu chu kỳ:**
   * Kiểm tra từng điều kiện vận hành công trình thay vì khóa cứng toàn bộ căn cứ.
2. **Bước 2 — Sản xuất thụ động (có đường phục hồi khi ngủ đông):**
   * **`solar_grid` LUÔN được phép sản xuất điện** kể cả khi `is_hibernating == 1` (`power = Math.min(power_max, power + solarOutput)`). Đây là đường phục hồi điện năng đảm bảo căn cứ không bao giờ chết kẹt. `[Đã thống nhất]`
   * **`water_purifier`:** Hoạt động khi `power > 10` (đáp ứng đủ điều kiện điện vận hành, kể cả khi `water` hoặc `food` đang `<= 10`), cộng sản lượng vào `water` (clamp `<= water_max`).
   * **`hydroponic_garden`:** Hoạt động khi `power > 10 && water > 10` (đáp ứng đủ điều kiện điện + nước, kể cả khi `food` đang `<= 10`), cộng sản lượng vào `food` (clamp `<= food_max`).
3. **Bước 3 — Tiêu hao thụ động hằng ngày (`-10 water`, `-10 food`, `-8 power`) & Bảo vệ sàn `Realchill` (`floor = 10`):**
   * Với từng tài nguyên (`water`, `food`, `power`) sau Bước 2:
     ```ts
     // Tiêu hao thụ động không bao giờ kéo xuống dưới sàn 10,
     // và nếu hành động chủ động đã đưa tài nguyên < 10 thì cũng không trừ âm thêm.
     afterPassive = current > 10 ? Math.max(10, current - dailyDrain) : current;
     ```
   * Không trừ `hp` của `Scavenger` đang ở căn cứ.
4. **Bước 4 — Cập nhật tự động `is_hibernating` & Trạng thái Công trình:**
   * `is_hibernating = (water <= 10 || food <= 10 || power <= 10) ? 1 : 0`.
   * **Tự thoát ngủ đông:** Ngay khi cả 3 tài nguyên phục hồi vượt ngưỡng (`water > 10 && food > 10 && power > 10`) — dù thông qua sản xuất thụ động (VD `solar_grid Lv2+` kéo `power` lên) hay qua hành động tiếp tế (`USE_ITEM`) — `is_hibernating` tự động về `0`. `[Đã thống nhất]`
   * Cập nhật `buildings.status`: `solar_grid`, `radio_station`, `workbench` luôn `ACTIVE`; `water_purifier` là `ACTIVE` nếu `power > 10` ngược lại `PAUSED_HIBERNATION`; `hydroponic_garden` là `ACTIVE` nếu `power > 10 && water > 10` ngược lại `PAUSED_HIBERNATION`.
   * Ghi nhận trạng thái vào `Event Ledger`.

> **Hành động chủ động dưới sàn `10` (Quyết định #1) `[Đã thống nhất]`:**
> * Các hành động chủ động của người chơi (như `UPGRADE_BUILDING` tốn `power`) **được phép** trừ tài nguyên xuống dưới sàn `10`, miễn là đủ chi phí (`current >= cost`) và kết quả **không âm (`>= 0`)**.
> * Ngay sau khi hành động chủ động hoàn tất, hệ thống tính lại `is_hibernating = (water <= 10 || food <= 10 || power <= 10) ? 1 : 0`.

> **Hồi phục của `Scavenger` khi `IDLE` tại căn cứ `[Đề xuất kỹ thuật]`:**
> * Nếu `!is_hibernating`: hồi `stamina` tuyến tính **`+10 / giờ`** (đạt tối đa `100`).
> * Nếu `is_hibernating`: vẫn hồi `stamina` nhưng kẹp trần **`60`**; khóa không cho xuất phát đi Tầng 3–4 cho tới khi `water > 20 && power > 20`.
> * Nếu `water_purifier >= Lv3` và `power > 10`: giảm **`-5 radiation / giờ`**.

---

## 7. `Scavenger`, Máy Trạng thái RTS, Vật phẩm & Trang bị

### 7.1. Máy Trạng thái `Scavenger`, Điều kiện Xuất phát & Tuyển Người Mới
* **`IDLE` → `ON_EXPEDITION`:** Khi lệnh `DISPATCH_EXPEDITION` hợp lệ:
  * `hp > 0`, khu vực đã có trong `zone_unlocks`, thỏa điều kiện công trình (`radio_station`) và điều kiện sở hữu vĩnh viễn (`permanent_unlocks`: `filter_mask` cho Tầng 3, `rad_suit` cho Tầng 4). `[Đã thống nhất]`
  * Nếu `is_hibernating`: chỉ cho đi Tầng 1–2; muốn đi Tầng 3–4 cần `water > 20 && power > 20`.
  * **Quyết định #2 (`stamina_cost`):** Kiểm tra `stamina >= zone.stamina_cost` và **trừ toàn bộ `stamina_cost` ngay tại thời điểm `DISPATCH_EXPEDITION`**, không trừ thêm `stamina` ở các pha sau. `[Đã thống nhất]`
* **`ON_EXPEDITION` → `IDLE`:** Sau khi `CLAIM_EXPEDITION` thành công.
* **`ON_EXPEDITION` → `DEAD`:** Nếu `hp <= 0` trong chuyến đi. Hệ thống tự tạo `corpse_beacon` (đặt các beacon `ACTIVE` trước đó thành `SUPERSEDED`), chuyển 3 món đang mặc sang `location = 'CORPSE_BEACON'`, và sinh sẵn **`3` bản ghi `CANDIDATE`** khác nhau bằng `DeterministicRng`.
* **`CANDIDATE` → `IDLE`:** Khi người chơi gọi `RECRUIT_SCAVENGER`; 2 ứng viên còn lại bị xóa, ứng viên được chọn trở thành `Scavenger` hoạt động (mang theo `1` vũ khí `common` cơ bản).

### 7.2. Máy Trạng thái 4 Pha của Chuyến đi (`Expedition`)

```mermaid
stateDiagram-v2
    [*] --> TRAVELING_OUT: DISPATCH (0%-30% T)
    TRAVELING_OUT --> EXPLORING: Hết 30% T
    EXPLORING --> WAITING_ORDER: Gặp kỳ ngộ (giữa pha 50% T)
    EXPLORING --> RETURNING: Không có kỳ ngộ (hết 70% T)
    WAITING_ORDER --> RETURNING: REPLY_EVENT hoặc Timeout 36h
    WAITING_ORDER --> FAILED_DEAD: Kết quả sự kiện làm HP <= 0
    RETURNING --> ARRIVED_WAIT_CLAIM: Hết 100% T
    RETURNING --> FAILED_DEAD: Rút lui nhưng radiation >= 80 rút hết HP
    ARRIVED_WAIT_CLAIM --> CLAIMED: CLAIM_EXPEDITION
```

* **Tính tổng thời gian chuyến đi `T`:**
  * Lấy `base_duration_sec` của khu vực từ `zones.yaml`.
  * Cộng dồn modifier:
    * Affix `speed_boost` (giá trị âm = giảm thời gian, cap `-45%`).
    * Nghề `courier`: `-15%`; nghề `night_guard` ở khu cần leo trèo: `+10%`.
    * `hp <= 30` (Trọng thương): `+25%` thời gian.
  * Chia cho `worlds.time_scale` (`>= 1`).
  * Chia 3 chặng theo tỷ lệ cố định: **`30%` `TRAVELING_OUT`**, **`40%` `EXPLORING`**, **`30%` `RETURNING`**.
* **Cơ chế `WAITING_ORDER` & Timeout (`36h` mặc định) `[Đã thống nhất]`:**
  * Nếu chuyến đi roll ra kỳ ngộ từ `encounters_p1.yaml` (hoặc gặp `corpse_beacon` `ACTIVE` của khu vực đó!), khi `elapsed_active_sec` chạm mốc **`50% T`**, pha chuyển sang `WAITING_ORDER`.
  * Ghi `paused_at_utc_ms` và tính `waiting_order_deadline_utc_ms = paused_at_utc_ms + timeout_hours * 3600_000 / time_scale` (nếu `timeout_hours == 0` thì `deadline = NULL`).
  * Trong lúc `WAITING_ORDER`, đồng hồ `elapsed_active_sec` đóng băng tại `50% T`.
  * Khi nhận `REPLY_EVENT` (hoặc chạm `deadline` trong lúc offline):
    * Chốt kết quả sự kiện xác định theo `expeditions.seed` (hoặc kết quả `SAFE_RETREAT` khi timeout: không mất thêm HP, bỏ qua phần thưởng kỳ ngộ).
    * Nếu `hp > 0`: chuyển thẳng sang pha `RETURNING`, đặt `elapsed_active_sec = travel_out_sec + explore_sec` (`70% T`) để thời gian về còn lại đúng bằng `return_sec` (`30% T`), và cập nhật `phase_started_at_utc_ms`.
* **Quy tắc `radiation` trên đường đi `[Initial Balance — YAML]`:**
  * `radiation >= 50`: giảm `15%` lượng stackable loot của chuyến đi.
  * `radiation >= 80`: trừ `-5 hp` tại mỗi mốc chuyển pha (`EXPLORING`, `RETURNING`, `ARRIVED_WAIT_CLAIM`); nếu `hp <= 0` chuyển `FAILED_DEAD`.

### 7.3. Chế tạo, Sửa chữa & Trang bị Random Stat
* **Sửa đồ & Độ bền (`durability`):**
  * Mỗi chuyến đi hoàn thành giảm `1–2` điểm độ bền trên các món đang mặc (giảm ít hơn nếu có affix `durability_save`).
  * Khi `durability == 0`: món đồ giữ nguyên trong kho/ô mặc, chỉ bị **bỏ qua toàn bộ affix** khi tính tổng chỉ số (không xóa vĩnh viễn).
  * Lệnh `REPAIR_GEAR` cho phép hồi phục độ bền về `max_durability` bằng `repair_kit` (mọi nơi) hoặc vật liệu tại `workbench`.
* **Sinh Trang bị Random Stat:**
  * Khi nhận loot là trang bị bậc `rarity`: dùng `DeterministicRng` với `roll_seed` riêng để chọn ngẫu nhiên `N` affix **không trùng lặp** từ `gear_and_affixes.yaml`, roll giá trị trong biên `[min, max]` của bậc `rarity` đó.

---

## 8. Event Ledger & Cơ chế Random Seed Tái tạo được

### 8.1. `DeterministicRng` `[Đã thống nhất]`
* Tuyệt đối **cấm dùng `Math.random()`** trong toàn bộ `engine/` và `commands/`.
* **Công thức dẫn xuất seed:**
  ```ts
  // Đầu vào luôn cố định theo ngữ cảnh sự kiện
  const raw = `${worldSeed}:${scope}:${refId}:${ledgerSeq}`;
  const hashHex = sha256(raw); // 64 hex chars
  const seed32 = parseInt(hashHex.slice(0, 8), 16) >>> 0;
  // Khởi tạo Mulberry32 PRNG từ seed32
  ```
* Mọi kết quả ngẫu nhiên (loot chuyến đi, kỳ ngộ gặp phải, chỉ số affix trang bị, danh sách 3 ứng viên Scavenger mới) đều bắt buộc sinh từ `DeterministicRng` và lưu `seed` tương ứng vào `expeditions.seed`, `gear_items.roll_seed` và `event_ledger.seed`.

### 8.2. Quy tắc Ghi `Event Ledger` `[Đã thống nhất]`
* Chỉ `INSERT`, tuyệt đối không `UPDATE`/`DELETE` dòng lịch sử đã ghi.
* Mọi biến cố (khởi tạo thế giới, xuất phát, gặp kỳ ngộ, chọn đáp án, timeout rút lui, nhận loot, nâng cấp công trình, chết, thu hồi xác, Heartbeat ngủ đông) đều ghi 1 bản ghi gồm:
  * `preconditions_json`: trạng thái điều kiện lúc xảy ra (VD: vị trí, cấp Radio, chỉ số máu/xạ).
  * `facts_json`: dữ liệu sự thật đã tính (VD: `zone_id`, `encounter_id`, `rolled_items`).
  * `outcome_json`: kết quả cuối (`hp_delta`, `loot_granted`, `phase_next`).
  * `consequences_json`: tác động phụ (VD: `corpse_beacon_created`, `hibernation_changed`).
  * `summary_short`: Chuỗi tóm tắt `<= 140` ký tự chuẩn bị sẵn cho ESP32 đọc mà không cần xử lý lại.

---

## 9. Command Handler, Transaction & Đồng bộ Đa thiết bị

### 9.1. Danh mục Command Phase 1

| `command_type` | Chế độ mạng | Nội dung chính |
| :--- | :---: | :--- |
| `DISPATCH_EXPEDITION` | **Online Only** | Chọn `zone_id`; kiểm tra khu đã mở, không ngủ đông ở Tầng 3–4, đủ stamina. |
| `CLAIM_EXPEDITION` | **Online Only** | Nhận loot từ `ARRIVED_WAIT_CLAIM` vào kho, áp dụng `loot_bonus`, giảm độ bền đồ. |
| `RECRUIT_SCAVENGER` | **Online Only** | Chọn 1 trong các `CANDIDATE` làm Scavenger hoạt động khi người cũ đã chết. |
| `REPLY_EVENT` | **Online + Outbox** | Gửi `expedition_id`, `event_id`, `choice_id` cho kỳ ngộ `WAITING_ORDER`. |
| `USE_ITEM` | **Online + Outbox** | Dùng `clean_water`, `canned_food`, `herbal_medkit`, `rad_away`, `stim_coffee` (chỉ khi Scavenger `IDLE` hoặc đối với đồ hồi phục cho phép). |
| `EQUIP_GEAR` | **Online + Outbox** | Đổi trang bị từ `STASH` vào `weapon`/`armor`/`accessory` (chỉ khi Scavenger `IDLE`). |
| `UNEQUIP_GEAR` | **Online + Outbox** | Tháo trang bị về `STASH` (chỉ khi `IDLE`). |
| `REPAIR_GEAR` | **Online + Outbox** | Sửa độ bền bằng `repair_kit` hoặc `workbench`. |
| `CRAFT_ITEM` | **Online + Outbox** | Chế tạo vật tư/mở khóa (`filter_mask`, `rad_suit`, `repair_kit`...) theo `recipes.yaml`. Nếu chế tạo `filter_mask`/`rad_suit` lần đầu, tự ghi quyền mở tầng vĩnh viễn vào `permanent_unlocks`. |
| `UPGRADE_BUILDING` | **Online + Outbox** | Nâng cấp 1 trong 5 công trình nếu đủ nguyên liệu + `power` (`>= cost`, được phép giảm `power` xuống dưới `10` miễn `>= 0`). |
| `UNLOCK_ZONE` | **Online + Outbox** | Mở khóa khu vực bằng điều kiện `radio_station` + tiêu hao `1` lần số lượng `map_fragment` yêu cầu (ghi vào `zone_unlocks`). |

### 9.2. Pipeline Xử lý Lệnh trong Transaction (`BEGIN IMMEDIATE`) `[Đã thống nhất]`
1. **Nhận `idempotency_key` toàn cục:** Mỗi request bắt buộc có `idempotency_key` (chuỗi duy nhất toàn cầu, VD `${device_id}:${client_seq}:${uuid_or_hash}`), `device_id`, `device_type` (`ESP32` | `WEB` | `ANDROID`).
2. **Kiểm tra trùng lặp trong `command_idempotency`:** Nếu `(world_id, idempotency_key)` đã tồn tại → trả lại ngay `result_json` cũ (kể cả `resulting_state_rev`), **tuyệt đối không chạy lại** (bảo vệ chống double-click hoặc ESP32 rớt Wi-Fi gửi lại gói cũ).
3. **Tính bù đồng hồ tới `nowUtcMs`:** Gọi `advanceWorldTo(tx, worldId, nowUtcMs)` để chắc chắn trạng thái mới nhất trước khi kiểm tra điều kiện lệnh.
4. **Cập nhật phiên thiết bị:** `UPSERT device_sessions` ghi nhận thiết bị vừa tương tác.
5. **Kiểm tra hợp lệ theo trạng thái mới nhất (Concurrency Guard):**
   * Ví dụ: ESP32 lúc offline bấm `USE_ITEM(herbal_medkit)`, nhưng trước đó trên Web 4G người chơi đã dùng hết hộp thuốc cuối cùng, hoặc đã phái Scavenger đi nên không còn `IDLE` để đổi giáp.
   * **Nếu thực thi thành công:** Cập nhật DB, tăng `worlds.state_rev += 1`, ghi `event_ledger`, lưu `command_idempotency` với `status = 'APPLIED'`.
   * **Nếu lỗi điều kiện do dữ liệu cũ trong chế độ `batch` (Outbox Sync):** Ghi `command_idempotency` với `status = 'SKIPPED_STALE'` (kèm lý do `ERR_STALE_COMMAND` / `ERR_INSUFFICIENT_RESOURCES`) và **KHÔNG rollback các lệnh hợp lệ khác trong batch**.
   * **Nếu gọi đơn lẻ (`POST /commands`):** Trả HTTP `409 Conflict` hoặc `400/422` kèm `code` lỗi chuẩn để Web/Android hiển thị chính xác.

---

## 10. API Contract (Device-Agnostic Core + ESP32 Thin Adapter + Admin)

### 10.1. Xác thực Chủ sở hữu (`Solo Owner Auth`) & Headers Chung `[Đã thống nhất]`
Không xây hệ thống multi-user/JWT phức tạp. Server sử dụng **2 kênh xác thực cho 1 chủ sở hữu duy nhất**:
1. **Web Companion (trình duyệt):**
   * Đăng nhập qua `POST /api/v1/auth/login` bằng `OWNER_PASSWORD` → Server tạo phiên trong `web_sessions` và cấp cookie `realchill_session` (`HttpOnly`, `SameSite=Lax`, `Secure` theo `COOKIE_SECURE`).
   * Được quyền truy cập cả **Core API (`/api/v1/*`)** lẫn **Admin API (`/api/v1/admin/*`)**.
2. **ESP32 & Android Client (thiết bị cầm tay):**
   * Dùng `Authorization: Bearer <device_token>` riêng cho từng thiết bị (tra cứu `SHA-256(token)` trong `device_tokens` với `revoked_at_utc_ms IS NULL`), có thể **cấp mới và thu hồi tức thì** từ Web Admin.
   * Được quyền gọi `/api/v1/esp/*` và `/api/v1/*`, **bị từ chối `403 Forbidden`** nếu gọi vào `/api/v1/admin/*`.
* **Headers khuyến nghị:** `X-Device-Id`, `X-Device-Type` (`ESP32` | `WEB` | `ANDROID`), `Content-Type: application/json; charset=utf-8`.

### 10.2. Auth & Core API (`/api/v1/*`) — Dùng chung Web, ESP32 & Android Tương lai `[Đã thống nhất]`

| Method & Path | Mô tả |
| :--- | :--- |
| `POST /api/v1/auth/login` | `{ password }` → kiểm tra `OWNER_PASSWORD`, set cookie `realchill_session`. |
| `POST /api/v1/auth/logout` | Thu hồi `web_sessions` hiện tại và xóa cookie. |
| `GET /api/v1/auth/me` | Kiểm tra trạng thái đăng nhập hiện tại (`owner_web` / `device` / `401`). |
| `GET /api/v1/health` | Kiểm tra server sống, phiên bản config YAML, trạng thái SQLite (công khai cho Dockge `HEALTHCHECK`). |
| `GET /api/v1/world/state` | Gọi `advanceWorldTo(now)` -> trả về toàn bộ state chuẩn hóa: `world`, `resources`, `buildings[]`, `scavenger`, `candidates[]`, `active_expedition`, `corpse_beacon`, `zones[]`, `permanent_unlocks[]`, `inventory[]`, `gear[]`, `crises[]` (rỗng ở P1), `recent_ledger[]`. |
| `POST /api/v1/commands` | Thực thi 1 lệnh `{ idempotency_key, command_type, payload, expected_state_rev? }`. Trả về `{ command_result, state }` mới nhất. |
| `POST /api/v1/commands/batch` | Dùng để đẩy hàng loạt lệnh (hoặc Outbox). Server xử lý tuần tự từng lệnh trong Transaction, trả `results[]` (`APPLIED` / `SKIPPED_STALE`) + `state` chuẩn sau cùng. |
| `GET /api/v1/ledger?before_seq=&limit=30` | Phân trang ngược `event_ledger` để xem lịch sử Trạm 09 trên Web/Android. |
| `GET /api/v1/content/meta` | Trả về danh mục tĩnh đã nạp từ YAML (zones, buildings, items, recipes, backgrounds) để Web/Android không phải hardcode text/chi phí. |

### 10.3. ESP32 Thin Projection API (`/api/v1/esp/*`) `[Đề xuất kỹ thuật]`
> **Ngân sách băng thông & RAM:** Payload của ESP32 bắt buộc **`<= 3.5 KB` (`3,584` bytes)** để `WiFiClientSecure` + `ArduinoJson` trên ESP32-S3 parse mượt trong `< 200ms` mà không phân mảnh heap.

* **`GET /api/v1/esp/state`** — Trả về gói JSON tối giản sẵn sàng vẽ thẳng lên màn `240×135`:
  ```json
  {
    "rev": 42,
    "sync_hm": "20:15",
    "alert_priority": "EVENT",
    "haptic": "ALERT",
    "base": {
      "water": 52, "food": 48, "power": 61, "defense": 20,
      "hibernating": false
    },
    "scav": {
      "name": "Minh", "bg": "Thợ điện", "status": "ON_EXPEDITION",
      "hp": 85, "stam": 62, "rad": 15, "mor": 78
    },
    "exp": {
      "id": "exp_01J...",
      "zone_id": "power_substation",
      "zone_name": "Trạm Biến Áp",
      "phase": "WAITING_ORDER",
      "eta_sec": 0,
      "pct": 50
    },
    "pending_event": {
      "id": "enc_substation_03",
      "title": "Tủ điện khóa từ",
      "pages": [
        "Cửa phòng máy phụ vẫn còn điện nhẹ. Có tiếng rít từ khe gió phía sau.",
        "Em đang núp sau tủ sắt. Chờ Trạm trưởng chốt phương án."
      ],
      "choices": [
        { "id": "pry_open", "label": "Cạy tủ lấy cell pin" },
        { "id": "retreat", "label": "Bỏ qua, rút về trạm" }
      ]
    },
    "inbox": [
      "19:45 · Tới Trạm Biến Áp an toàn.",
      "19:30 · Minh xuất phát đi Trạm Biến Áp."
    ],
    "actions": [
      { "cmd": "REPLY_EVENT", "label": "Trả lời bộ đàm", "online_only": false },
      { "cmd": "USE_ITEM", "item_id": "herbal_medkit", "label": "Dùng thuốc (2)", "online_only": false }
    ],
    "cache": {
      "stacks": { "clean_water": 4, "canned_food": 3, "herbal_medkit": 2, "repair_kit": 1 },
      "gear": [
        { "id": "g_01", "name": "Ống tuýp", "slot": "weapon", "dur": 17, "max": 20, "eq": true, "stats": "+12% Công" }
      ]
    }
  }
  ```
  * **Quy tắc `alert_priority` trên ESP32 `[Đã thống nhất]`:**
    1. `CRISIS` *(Phase 2+: nếu có `CRISIS_PENDING`, luôn đưa lên đầu trang trạng thái; vẫn giữ `pending_event` nếu đang có `WAITING_ORDER`)*.
    2. `EVENT` *(khi chuyến đi đang `WAITING_ORDER`)*.
    3. `CLAIM` *(khi chuyến đi đã `ARRIVED_WAIT_CLAIM`)*.
    4. `RECRUIT` *(khi `Scavenger` hy sinh và có `CANDIDATE` chờ tuyển)*.
    5. `NONE` *(bình thường — hiện đồng hồ `eta_sec` hoặc trạng thái rảnh tại trạm)*.

* **`POST /api/v1/esp/sync`** — Nhận danh sách lệnh `Outbox` tích lũy lúc Offline (hoặc 1 lệnh Online vừa bấm trên mạch):
  ```json
  {
    "device_id": "esp32-ts-s3-01",
    "commands": [
      {
        "idempotency_key": "esp32-ts-s3-01:17:use_medkit",
        "client_seq": 17,
        "command_type": "USE_ITEM",
        "payload": { "item_id": "herbal_medkit" }
      }
    ]
  }
  ```
  * Server chạy tuần tự trong Transaction -> trả về `{ applied: 1, skipped: 0, results: [...], state: <ESPState> }` kèm cờ `haptic` (`"CONFIRM"` | `"ALERT"` | `"DANGER"` | `"NONE"`) để motor rung `GPIO 15` trên `especc` phản hồi đúng cảm giác.

### 10.4. Admin API (`/api/v1/admin/*` — Chỉ dành cho Owner Web Session) `[Đã thống nhất]`

| Method & Path | Mô tả |
| :--- | :--- |
| `POST /api/v1/admin/bootstrap` | Khởi tạo hoặc reset thế giới với `{ world_seed?, confirm_reset }`. |
| `PATCH /api/v1/admin/settings` | Chỉnh `time_scale` (`1.0` / `5.0` / `20.0`) và `waiting_order_timeout_hours` (`12` / `24` / `36` / `0`). |
| `GET /api/v1/admin/backup` | Dùng API `backup()` của `node:sqlite` tạo bản chụp nhất quán rồi stream file `.db` về máy. |
| `GET /api/v1/admin/devices` | Liệt kê `device_sessions` (xem lần cuối ESP32 / Web / Android đồng bộ lúc nào). |
| `GET /api/v1/admin/device-tokens` | Danh sách token thiết bị đã cấp (không bao gồm plaintext token). |
| `POST /api/v1/admin/device-tokens` | Tạo token mới cho ESP32/Android `{ device_id, device_type, label }` → trả plaintext token **1 lần duy nhất**. |
| `DELETE /api/v1/admin/device-tokens/:id` | Thu hồi ngay lập tức device token (thiết bị dùng token đó sẽ nhận `401` ở request tiếp theo). |

### 10.5. Chuẩn hóa Error Envelope & Mã Lỗi
```json
{
  "error": {
    "code": "ERR_ZONE_LOCKED",
    "message": "Cần Trạm Radio Lv2 để liên lạc tới khu vực này.",
    "state_rev": 42
  }
}
```
Các mã lỗi chuẩn: `ERR_UNAUTHORIZED` (401), `ERR_FORBIDDEN` (403), `ERR_INVALID_PAYLOAD` (400), `ERR_BASE_HIBERNATING` (409), `ERR_SCAVENGER_BUSY` (409), `ERR_SCAVENGER_DEAD` (409), `ERR_ZONE_LOCKED` (409), `ERR_INSUFFICIENT_RESOURCES` (409), `ERR_STALE_COMMAND` (409), `ERR_NOT_FOUND` (404), `ERR_INTERNAL` (500).

---

## 11. Kiến trúc Mở rộng Phase 2–4 & Giao diện `Combat Resolver`

> Mục này chỉ định nghĩa **Interface & Điểm cắm (`Extension Points`)** để code Phase 1 sạch sẽ, **chưa cài đặt cơ chế gameplay của Phase 2–4**.

### 11.1. Giao diện `ICombatResolver` (Tách biệt `defense` vs `combat_power`) `[Đã thống nhất]`

```ts
export type ThreatSystem = 'mutant_beast' | 'mutant_flora' | 'roaming_raiders';

export interface ScavengerCombatInput {
  scavengerId: string;
  hp: number;
  stamina: number;
  radiation: number;
  backgroundId: string;
  /** Tổng buff từ trang bị đang mặc còn độ bền > 0 (đã áp cap) */
  gearBonuses: {
    combatPowerPct: number;
    evasionPct: number;
    radResistPct: number;
    durabilitySavePct: number;
  };
  consumableUsedId?: string;
}

export interface BaseDefenseInput {
  /** Năng lực phòng thủ hạ tầng/công trình — ĐƠN VỊ RIÊNG, không cộng thẳng với combatPowerPct */
  baseDefenseScore: number;
  buildingLevels: Record<string, number>;
  /** Null nếu Scavenger đang đi thám hiểm, trọng thương (hp <= 30), hoặc không đủ trang bị */
  scavengerDefender: ScavengerCombatInput | null;
  /** Để mở cho GĐ3: danh sách cư dân được phân công bảo vệ */
  assignedGuardCount: number;
}

export interface CombatOutcome {
  result: 'VICTORY' | 'PARTIAL_WIN' | 'RETREATED' | 'DEFEATED';
  hpDelta: number;
  radiationDelta: number;
  durabilityLossBySlot: Partial<Record<'weapon' | 'armor' | 'accessory', number>>;
  buildingDamageApplied: boolean;
  baseResourceDeltas: Partial<Record<'water' | 'food' | 'power' | 'defense', number>>;
  factsForNarrator: Record<string, unknown>;
}

export interface ICombatResolver {
  resolveFieldEncounter(
    input: ScavengerCombatInput,
    threatSystem: ThreatSystem,
    tacticId: string,
    seed: string
  ): CombatOutcome;

  resolveBaseCrisis(
    input: BaseDefenseInput,
    threatSystem: ThreatSystem,
    severity: number,
    tacticId: string,
    seed: string
  ): CombatOutcome;
}
```
* **Trong Phase 1:** Engine inject `NoopPhase1CombatResolver` (trả về kết quả sinh tồn nhẹ theo kịch bản `encounters_p1.yaml`).
* **Kiểm tra điều kiện `Scavenger` thủ căn cứ (`isEligibleBaseDefender`):** Chỉ trả về `ScavengerCombatInput` khi `scavenger.status === 'IDLE'`, `scavenger.hp > 30`, và có ít nhất `1` món trang bị còn `durability > 0` `[Đã thống nhất]`.

### 11.2. Khung Mở rộng cho Phase 2–4 `[Extension Phase 2..4]`
* **`CrisisQueueService`:** Giao diện quản lý bảng `crises` & `threat_cooldowns` bảo đảm tối đa `2` `CRISIS_PENDING`, gộp theo `(threat_system, cause_chain_key)`, kiểm tra `cooldown_until_utc_ms` (`48h` riêng theo hệ), và giữ áp lực chờ khi hàng đợi `2/2` đầy.
* **`INarratorService`:** Interface nhận `(facts, toneContext)` trả về `{ espPages[], choices[] }`. Phase 1 dùng `YamlTemplateNarrator` (0 gọi API); Phase 2 cắm `LlmNarrator` kèm Zod guardrails + fallback tự động về `YamlTemplateNarrator`.
* **`DailyHeartbeatHook`:** Danh sách hook chạy sau khi `advanceWorldTo` đi qua mỗi mốc `06:00 GMT+7` — Phase 1 chỉ chạy cập nhật tài nguyên; Phase 2 gắn thêm cập nhật thời tiết RSS & đánh giá `Foreshadowing Chain`; Phase 3 gắn thêm nhịp xã hội cư dân.

---

## 12. Luồng Dữ liệu Minh họa cho Các Nghiệp vụ Chính

### Luồng 1: Vòng đời Chuyến đi (`DISPATCH` → `WAITING_ORDER` → `REPLY` → `CLAIM`)
```mermaid
sequenceDiagram
    participant C as ESP32 / Web / Android
    participant API as Fastify + CommandHandler
    participant CLK as advanceWorldTo()
    participant ENG as ExpeditionEngine + RNG
    participant DB as SQLite (WAL)

    C->>API: POST /commands {DISPATCH_EXPEDITION, zone_id, idemp_key}
    API->>DB: BEGIN IMMEDIATE
    API->>CLK: advanceWorldTo(now)
    API->>ENG: Kiểm tra IDLE, unlock, stamina, hibernation
    ENG->>DB: INSERT expeditions (TRAVELING_OUT, seed), UPDATE scavengers (ON_EXPEDITION), INSERT event_ledger
    DB-->>API: COMMIT (state_rev++)
    API-->>C: Trả về state (eta_sec = 100% T)

    Note over C,DB: 20 phút sau, thiết bị mở lên đọc trạng thái (50% T)
    C->>API: GET /esp/state (hoặc /world/state)
    API->>DB: BEGIN IMMEDIATE
    API->>CLK: advanceWorldTo(now) -> chạm mốc 50% T, roll kỳ ngộ từ seed
    CLK->>DB: UPDATE expeditions (phase = WAITING_ORDER, paused_at, deadline = +36h), INSERT event_ledger
    DB-->>API: COMMIT
    API-->>C: Trả về pending_event (2 trang <=140 ký tự + 2 choices)

    C->>API: POST /esp/sync {REPLY_EVENT, choice_id, idemp_key}
    API->>DB: BEGIN IMMEDIATE -> chốt outcome theo seed -> phase = RETURNING
    DB-->>API: COMMIT
    API-->>C: Trả về eta_sec chặng về + haptic CONFIRM
```

### Luồng 2: Vắng mặt 7 Ngày → Tính Bù `Daily Heartbeat` + Ngủ đông + Timeout `36h`
1. Người chơi bận 7 ngày sau khi vừa phái Scavenger đi khu `power_substation` (gặp `WAITING_ORDER` ở phút 17).
2. Ngày thứ 7, người chơi mở ESP32 gọi `GET /api/v1/esp/state`.
3. `advanceWorldTo(nowUtcMs)` chạy trong Transaction:
   * Phát hiện mốc `waiting_order_deadline_utc_ms` (ở giờ thứ `36`) nhỏ hơn `nowUtcMs` → tự động chuyển chuyến đi sang `SAFE_RETREAT` → chạy nốt chặng về → chuyển `ARRIVED_WAIT_CLAIM` (lưu `staged_loot_json` cơ bản).
   * Duyệt tuần tự `7` mốc `06:00 GMT+7` bị bỏ lỡ: `solar_grid` vẫn chạy nhưng sản xuất nước/lương thực giảm theo điều kiện vận hành khi thiếu điện/nước; tới khoảng ngày thứ 5 tài nguyên chạm sàn `10` → bật `is_hibernating = 1` (không âm kho, không giết Scavenger). Nếu nâng cấp `solar_grid >= Lv2`, lượng điện dương ròng sẽ tự kéo `power` hồi phục.
   * Ghi **1 bản ghi gộp `OFFLINE_CATCHUP_SUMMARY`** vào `event_ledger`.
4. Màn hình ESP32 hiển thị: `alert_priority: "CLAIM"` (nhận đồ chuyến đi), trạng thái căn cứ đang Ngủ đông (`water: 10`), Scavenger an toàn tại trạm!

### Luồng 3: Xung đột Đa thiết bị (ESP32 Offline Outbox vs. Web 4G)
1. Sáng: Trên Web 4G, người chơi dùng hộp `herbal_medkit` cuối cùng (`qty: 1 → 0`, `state_rev: 10 → 11`).
2. Trưa: ESP32 đang mất Wi-Fi (cache cũ vẫn hiện `herbal_medkit: 1`). Người chơi bấm dùng thuốc → ESP32 lưu lệnh `USE_ITEM` với `idempotency_key: "esp32-01:5:use_med"` vào `Outbox` NVS.
3. Tối: ESP32 về nhà bắt Wi-Fi, gọi `POST /api/v1/esp/sync`.
4. `CommandHandler` chạy `advanceWorldTo(now)` rồi kiểm tra kho mới nhất thấy `herbal_medkit.qty == 0` → ghi `command_idempotency` với `status = 'SKIPPED_STALE'`, trả về `results[0].status = "SKIPPED_STALE"` và snapshot `state_rev = 11` chuẩn xác. Kho không bị âm, ESP32 tự xóa `Outbox` và cập nhật số lượng `0`.

### Luồng 4: `Scavenger` Hy sinh → `Corpse Beacon` → Thu hồi Di vật
1. Trong một chuyến đi có rủi ro cao/nhiễm xạ, kết quả `outcome` làm `hp = 0`.
2. Engine cập nhật `scavengers.status = 'DEAD'`, tạo bản ghi `corpse_beacons` (`status = 'ACTIVE'`, `zone_id`), chuyển 3 món đang mặc sang `location = 'CORPSE_BEACON'`, đánh dấu mọi beacon `ACTIVE` cũ (nếu có) thành `SUPERSEDED`, và sinh `3` bản ghi `CANDIDATE`.
3. Người chơi mở Web hoặc ESP32 (`alert_priority: "RECRUIT"`) chọn tuyển ứng viên mới → phái tới đúng `zone_id` của `corpse_beacon` → chuyến đi chắc chắn tạo sự kiện thu hồi trả toàn bộ trang bị cũ về `STASH` (giảm `2` độ bền, tối thiểu còn `1`) và đóng beacon thành `RECLAIMED`.

---

## 13. Kế hoạch Kiểm thử & Tiêu chí Nghiệm thu MVP (Phase 1)

### 13.1. Ma trận Kiểm thử Bắt buộc (`Automated Test Suite`) `[Đề xuất kỹ thuật]`
1. **Unit Tests — Domain Engine (`vitest` / `node:test`):**
   * `Clock & Catch-up`: Giả lập nhảy 1 ngày, 7 ngày, lệch ngược đồng hồ nhẹ (`now < last_advanced`), kiểm tra đúng mốc `06:00 GMT+7`.
   * `Resource Lifecycle`: Kiểm tra đúng thứ tự sản xuất → tiêu hao → sàn `10` → bật/tắt `is_hibernating` → không bao giờ âm hay chết người ở căn cứ.
   * `RTS 4 Pha & Timeout`: Kiểm tra đúng 30%/40%/30%, đóng băng tại `WAITING_ORDER`, tự rút lui khi vượt `36h` lúc offline, và tính đúng thời gian khi `speed_boost` âm + `hp <= 30`.
   * `Deterministic Seed`: Chạy lại cùng `world_seed` + chuỗi lệnh giống nhau trên 2 DB trống → ra 100% cùng `gear_items` affix, loot và `event_ledger`.
   * `Gear & Caps`: Kiểm tra 3 món cùng có `speed_boost` không vượt trần `-45%`; `durability == 0` bỏ qua buff nhưng không mất item; sửa đồ hồi lại buff.
   * `Corpse Beacon`: Chết lần 1 rơi 3 món; chết lần 2 ghi đè beacon cũ thành `SUPERSEDED`; thu hồi thành công giữ nguyên affix cũ.
   * `Multi-device & Idempotency`: Gửi lặp cùng `idempotency_key` 2 lần trả cùng kết quả; chạy `batch` chứa 1 lệnh stale + 1 lệnh hợp lệ -> lệnh hợp lệ vẫn chạy, lệnh stale thành `SKIPPED_STALE`.
2. **Contract & Integration Tests (HTTP + SQLite + Docker):**
   * Gọi đầy đủ chuỗi `/api/v1/world/state` → `/commands` → `/esp/state` → `/esp/sync`.
   * Assert kích thước JSON phản hồi của `GET /api/v1/esp/state` luôn **`<= 3,584 bytes`** kể cả khi kho đầy và có `pending_event` dài nhất.
   * Assert mọi `pages[]` <= `140` ký tự và `choices[].label` <= `28` ký tự.
   * Test Docker restart (giữ nguyên volume `./data`): state trước và sau restart khớp 100%.

### 13.2. Tiêu chí Nghiệm thu Phase 1 (Definition of Done)
- [ ] Server khởi động trong Docker/Dockge với `content/world/*.yaml` hợp lệ; tự báo lỗi rõ ràng nếu YAML sai schema.
- [ ] Đủ 100% endpoint Core API, ESP32 Thin API và Admin API hoạt động và có test tự động `PASS`.
- [ ] Mô phỏng thành công trên 2 client cùng lúc (VD: `curl`/Web script + giả lập ESP32 Outbox) không xảy ra race condition hay âm kho.
- [ ] `GET /api/v1/esp/state` luôn `<= 3.5 KB` và thời gian phản hồi nội bộ `< 50 ms` (không có LLM blocking).
- [ ] Đóng/mở container sau 1 chu kỳ mô phỏng vắng mặt 7 ngày (`time_scale` cao): `Realchill` ngủ đông + timeout `36h` chạy đúng hoàn toàn.

---

## 14. Các Quyết định Đã Chốt cho Phase 1 `[Đã thống nhất]`

Toàn bộ các điểm mở trước đây đều đã được người dùng xác nhận và khóa vào đặc tả này — **không còn Open Decision cản trở lập trình Backend Phase 1**:

1. **Quyết định #1 — Chi tiêu tài nguyên chủ động & Ngủ đông:** Cho phép hành động chủ động (như `UPGRADE_BUILDING`) tiêu thụ tài nguyên xuống dưới sàn `10` miễn đủ chi phí (`>= cost`) và không âm (`>= 0`). Đồng thời sửa cơ chế Heartbeat khi ngủ đông: `solar_grid` **luôn sản xuất điện** để có đường phục hồi; các công trình khác chạy khi đủ điều kiện vận hành (`power > 10`, hoặc `power > 10 && water > 10`); tiêu hao thụ động không kéo xuống dưới `10` và không kéo âm; tự động thoát ngủ đông khi cả 3 tài nguyên vượt `10`.
2. **Quyết định #2 — Thời điểm trừ `stamina`:** Trừ toàn bộ `stamina_cost` ngay lúc `DISPATCH_EXPEDITION`, không trừ thêm ở các pha sau.
3. **Quyết định #3 — Mở khóa bằng `map_fragment`, `filter_mask`, `rad_suit`:** `map_fragment` tiêu hao 1 lần khi gọi `UNLOCK_ZONE` (`zone_unlocks`). `filter_mask` (Tầng 3) và `rad_suit` (Tầng 4) là điều kiện sở hữu vĩnh viễn (`permanent_unlocks`): chế tạo hoặc nhận lần đầu sẽ mở quyền đi tầng tương ứng mãi mãi, không yêu cầu mang theo và không tiêu hao lại.
4. **Quyết định #4 — Solo Owner Auth:** Web đăng nhập bằng `OWNER_PASSWORD` + session cookie an toàn (`web_sessions`); ESP32 và Android tương lai dùng `device_token` riêng lưu hash trong `device_tokens` và có thể thu hồi từ Web Admin. Không xây multi-user/JWT phức tạp.
