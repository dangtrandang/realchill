# Tần Số Cuối — Trạm 09 (`Realchill`)

Game sinh tồn hậu tận thế **RTS bất đồng bộ chơi đơn (Solo)**, đồng bộ cùng một thế giới qua **Server (VPS / Dockge)**, **Web Companion**, **ESP32-S3 Simulator (`240×135`)**, và thiết bị cầm tay **ESP32-S3 (`especc`)**.

---

## 1. Nguyên tắc cốt lõi

- **Realchill (Không phạt người chơi bận rộn):** Thế giới tiếp tục vận hành theo thời gian thực khi người chơi offline, nhưng **không tự động** phá hủy Trạm 09, giết cư dân tại căn cứ hay xử thua khủng hoảng quan trọng. Tài nguyên chạm sàn bảo vệ (`10`) sẽ vào chế độ ngủ đông (`is_hibernating`) và luôn có đường phục hồi qua **Lưới Pin (`solar_grid`)**.
- **Server-authoritative & Deterministic:** Toàn bộ luật chơi, tài nguyên, chuyến thám hiểm và RNG được Server quyết định bằng code thuần, tái tạo được qua `world_seed` và ghi nhận trong `Event Ledger`.
- **API độc lập thiết bị:** Web Companion, thiết bị cầm tay ESP32-S3 và Android tương lai dùng chung một Engine, một tài khoản chủ sở hữu và một thế giới.

---

## 2. Trạng thái hiện tại (Phase 1 Hoàn thiện + Phase 2 Tech Design v1.1 + Milestone M1 Complete)

- **Đặc tả thiết kế:**
  - [docs/01-world-design.md](docs/01-world-design.md) (`v2.1`) — Luật thế giới, `Realchill`, 4 giai đoạn, 3 hệ đe dọa.
  - [docs/02-server-spec.md](docs/02-server-spec.md) (`v1.1`) — Kiến trúc Backend lõi & API đa thiết bị.
  - [docs/03-phase2-tech-design.md](docs/03-phase2-tech-design.md) (`v1.1` — **Đã chốt 5 quyết định, sẵn sàng M2**) — Kiến trúc Phase 2 (`Threat Engine`, `Foreshadowing`, `Crisis Queue`, `Combat Resolver` 2 lớp, `Weather RSS/LLM` opt-in, `External NPC`, `Blind Vault`).
- **Backend (`server/`):** Fastify v5 + `node:sqlite` (WAL, `4` migrations gồm `002_decoded_tapes.sql`, `003_phase2.sql` và `004_dev_mode.sql`) + TypeScript + Zod + `15` file cấu hình YAML tại `content/world/`. Đã hoàn thiện toàn bộ Phase 1 (`idempotency_key` + Outbox batch sync, RTS timeline, offline catch-up, 3 modifier nghề nghiệp, giải mã `story_tape`, Bản Tin Radio Trạm 09 deterministic, SQLite online backup), nền tảng **Milestone M1 Phase 2** và công cụ quản trị test God Mode/encounter.
- **Web Companion & ESP32 Simulator (`web/`):** Vite 6 + React 19 + TypeScript với giao diện hồ sơ giấy cũ (*Sepia Parchment / Bunker Dossier*), 5 tab chức năng, 11 ảnh minh họa sepia tại `web/public/art/`, bản đồ 8 khu vực phân 4 tầng kèm mã màu nhận diện, và máy giả lập ST7789 `240×135` với hàng đợi Outbox offline bền qua `localStorage`.
- **Kiểm thử (`server/tests/`):** `21/21` test PASS trên 4 file (`engine.test.ts`, `api.test.ts`, `phase1-product.test.ts`, `phase2-m1.test.ts`), bao gồm vòng đời chơi thật từ thế giới mới lên Tầng 4, nâng cấp DB Phase 1 → Phase 2, bảo toàn `buildings.condition` qua Heartbeat/Hibernation, Outbox offline/replay/stale, và restart DB trên đĩa.
- **Công cụ test quản trị:** Có thể bật God Mode để bỏ một số điều kiện expedition, tăng `time_scale`, và chủ động phát encounter thử tới Simulator/ESP32.
- **Bước kế tiếp:** Deploy stack lên VPS bằng Dockge (`https://t09.hongngochuyenhoc.com/`), sau đó tiếp tục triển khai **Milestone M2** (Weather Engine & RSS Side-Channel) theo lộ trình M2 → M6.

---

## 3. Cấu trúc thư mục

```text
Realchill/
├── content/world/           # 15 file YAML cấu hình thế giới tĩnh (10 Phase 1 + 5 Phase 2)
│   ├── backgrounds.yaml     # Nghề nghiệp Scavenger & danh sách tên ứng viên
│   ├── blind_vault_fallback.yaml # Kho Blind Vault dự phòng & guardrails (Phase 2)
│   ├── bootstrap.yaml       # Tài nguyên, công trình, khu vực & đồ khởi đầu
│   ├── buildings.yaml       # 5 công trình (Lv1–Lv4) & chi phí nâng cấp
│   ├── combat_p2.yaml       # Cấu hình Combat 2 lớp, Fortify & Repair (Phase 2)
│   ├── encounters_p1.yaml   # Kỳ ngộ sinh tồn Phase 1 (tối ưu hiển thị ESP32)
│   ├── external_npcs_p2.yaml# 4 External NPC & gói trao đổi (Phase 2)
│   ├── gear_and_affixes.yaml# Độ hiếm, template trang bị & 7 affix
│   ├── items.yaml           # Vật phẩm tiêu hao, nguyên liệu & giấy phép tầng
│   ├── recipes.yaml         # Công thức chế tạo & phí sửa tại bàn
│   ├── resources.yaml       # Sàn ngủ đông, tiêu hao/ngày & nhịp hồi phục
│   ├── story_tapes.yaml     # 4 hồ sơ băng ghi âm thực địa cố định
│   ├── threats_p2.yaml      # 3 hệ đe dọa & Foreshadowing templates (Phase 2)
│   ├── weather_p2.yaml      # 12 mã thời tiết & từ khóa RSS (Phase 2)
│   └── zones.yaml           # 8 khu vực thực địa (Tầng 1–4) & bảng loot
├── docs/                    # Đặc tả kiến trúc chính thức & lưu trữ
│   ├── 01-world-design.md
│   ├── 02-server-spec.md
│   ├── 03-phase2-tech-design.md
│   ├── README.md
│   └── archive/             # Bản nháp thiết kế gốc (đối chiếu lịch sử)
├── server/                  # Backend API, Game Engine, Clock & SQLite migrations
│   ├── src/
│   └── tests/               # Bộ test Vitest
├── web/                     # Web Companion & ESP32 240×135 Simulator
│   ├── public/art/          # 11 ảnh minh họa phong cách sepia
│   └── src/
├── Dockerfile               # Multi-stage build (Node 24 slim)
├── compose.yaml             # Cấu hình Docker Compose / Dockge
├── .env.example             # Mẫu biến môi trường
└── READMEesp32.md           # Tài liệu phần cứng & firmware ESP32-S3 (especc)
```

---

## 4. Hướng dẫn chạy nhanh

### Yêu cầu
- **Node.js `>= 22.13`** (Docker image sử dụng `node:24-slim` hỗ trợ sẵn `node:sqlite`).

### Chạy Local (Windows / Linux / macOS)

1. Tạo file `.env` từ [.env.example](.env.example) ở thư mục gốc (hoặc đặt biến môi trường khi chạy `server`):
   - Đặt `OWNER_PASSWORD` đủ mạnh.
   - Đặt `COOKIE_SECURE=false` nếu truy cập qua `http://127.0.0.1:3000`.
   - Đường dẫn gợi ý khi chạy từ `server/`: `DB_PATH=../data/game.db`, `CONTENT_DIR=../content/world`.
2. Build giao diện Web Companion:
   ```bash
   cd web
   npm install
   npm run build
   ```
3. Build và khởi động Server:
   ```bash
   cd ../server
   npm install
   npm run build
   npm start
   ```
   *(Hoặc chạy chế độ phát triển với `npm run dev`)*
4. Truy cập Web Companion tại `http://127.0.0.1:3000`.

### Chạy bằng Docker / Dockge (VPS — `https://t09.hongngochuyenhoc.com/`)

```bash
git clone https://github.com/dangtrandang/realchill.git /opt/stacks/realchill
cd /opt/stacks/realchill
docker compose up -d --build
```

- [compose.yaml](compose.yaml) cấu hình sẵn `init: true`, `stop_grace_period: 15s` (đóng SQLite WAL an toàn), healthcheck `/api/v1/health`, mount `./data:/app/data` (lưu `game.db`) và `./content:/app/content:ro` (cấu hình YAML).
- Trỏ Reverse Proxy (Nginx / Caddy / Cloudflare Tunnel) cho `https://t09.hongngochuyenhoc.com/` về `http://127.0.0.1:3000` (giữ header `X-Forwarded-Proto: https`).
- Trong mục **Environment (`.env`)** trên Dockge, bắt buộc đặt `OWNER_PASSWORD=<mật khẩu mạnh>` và giữ `COOKIE_SECURE=true` (nếu test HTTP thuần không HTTPS thì đặt `COOKIE_SECURE=false`).
- Kiểm tra container sống tại `https://t09.hongngochuyenhoc.com/api/v1/health`.

### Công cụ kiểm thử trong Quản trị

Trong tab **05. Lưu Trữ & Quản Trị**, khu vực **Cấu hình Thời gian & Chuyến đi** có:

- **Tốc độ thời gian (`time_scale`)**: `1x / 5x / 20x / 100x`. Tăng tốc các mốc thời gian thế giới và các chuyến expedition mới; ví dụ chuyến gốc 20 phút ở `20x` còn xấp xỉ 1 phút ngoài đời (có thể thay đổi theo bonus/tốc độ nhân vật). Tốc độ không tăng xác suất encounter.
- **Timeout `WAITING_ORDER`**: đặt thời gian game chờ người chơi trả lời event; `Tắt` nghĩa là không tự hết hạn.
- **God Mode**: bật để bỏ điều kiện mở khóa khu vực, cấp Radio, vật phẩm mở khóa, stamina và chặn đi khu cấp cao khi căn cứ ngủ đông. Không bật bất tử, không tạo scavenger, không cho phép gửi đi khi scavenger bận/chưa có.
- **Kích hoạt encounter thử**: cần có một expedition đang đi/khám phá; bấm nút để đưa chuyến đó ngay sang `WAITING_ORDER` với encounter cấu hình, bỏ qua roll xác suất. Lần đồng bộ state kế tiếp sẽ đưa sự kiện lên ESP32 thật và Simulator. Trả lời event bằng lựa chọn bình thường để chuyến đi tiếp tục.

God Mode chỉ dành cho môi trường kiểm thử; tắt sau khi test để gameplay quay về luật thường.

### Lệnh kiểm tra

```bash
# Backend
cd server
npm run typecheck
npm run build
npm test

# Frontend
cd web
npm run typecheck
npm run build
```

---

## 5. Tài liệu & Lộ trình 4 Giai đoạn

- Mục lục đặc tả: [docs/README.md](docs/README.md)
- Thiết kế thế giới & luật chơi: [docs/01-world-design.md](docs/01-world-design.md)
- Đặc tả kỹ thuật Backend: [docs/02-server-spec.md](docs/02-server-spec.md)
- Thiết kế kỹ thuật Phase 2 (`v1.1` — Đã chốt): [docs/03-phase2-tech-design.md](docs/03-phase2-tech-design.md)
- Phần cứng & firmware cầm tay: [READMEesp32.md](READMEesp32.md)

**Lộ trình phát triển:**
1. **Giai đoạn 1 (Hoàn thiện):** Sinh tồn căn cứ, Scavenger, thám hiểm 8 khu vực, loot, trang bị Random Stat, vòng lặp RTS hoàn chỉnh, Web Companion & ESP32 Simulator.
2. **Giai đoạn 2 (Đang triển khai — M1 hoàn tất, chuẩn bị M2):** Combat Engine 2 lớp, 3 hệ đe dọa (`mutant_beast`, `mutant_flora`, `roaming_raiders`), `Foreshadowing Chain`, `CRISIS_PENDING`, bản tin thời tiết RSS/YAML, 4 External NPC & Blind Vault.
3. **Giai đoạn 3:** Cư dân Trạm 09 (4–8 NPC), quan hệ, phân công công việc & xung đột nội bộ.
4. **Giai đoạn 4:** Tội phạm, án mạng, điều tra chứng cứ, tư pháp & hậu quả quyền lực.
