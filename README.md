# Tần Số Cuối — Trạm 09 (`Realchill`)

Game sinh tồn hậu tận thế **RTS bất đồng bộ chơi đơn (Solo)**, đồng bộ cùng một thế giới qua **Server (VPS / Dockge)**, **Web Companion**, **ESP32-S3 Simulator (`240×135`)**, và thiết bị cầm tay **ESP32-S3 (`especc`)**.

---

## 1. Nguyên tắc cốt lõi

- **Realchill (Không phạt người chơi bận rộn):** Thế giới tiếp tục vận hành theo thời gian thực khi người chơi offline, nhưng **không tự động** phá hủy Trạm 09, giết cư dân tại căn cứ hay xử thua khủng hoảng quan trọng. Tài nguyên chạm sàn bảo vệ (`10`) sẽ vào chế độ ngủ đông (`is_hibernating`) và luôn có đường phục hồi qua **Lưới Pin (`solar_grid`)**.
- **Server-authoritative & Deterministic:** Toàn bộ luật chơi, tài nguyên, chuyến thám hiểm và RNG được Server quyết định bằng code thuần, tái tạo được qua `world_seed` và ghi nhận trong `Event Ledger`.
- **API độc lập thiết bị:** Web Companion, thiết bị cầm tay ESP32-S3 và Android tương lai dùng chung một Engine, một tài khoản chủ sở hữu và một thế giới.

---

## 2. Trạng thái hiện tại (Hoàn thiện Phase 1 — Đã kiểm chứng tiến trình Tầng 1 → Tầng 4)

- **Đặc tả thiết kế:** Đã chốt [docs/01-world-design.md](docs/01-world-design.md) (`v2.1`) và [docs/02-server-spec.md](docs/02-server-spec.md) (`v1.1`).
- **Backend Phase 1 (`server/`):** Fastify v5 + `node:sqlite` (WAL, 2 migrations gồm `002_decoded_tapes.sql`) + TypeScript + Zod + 10 file cấu hình YAML tại `content/world/` (gồm `story_tapes.yaml`). Hỗ trợ xác thực chủ sở hữu qua cookie session, `device_tokens` thu hồi được cho ESP32, `idempotency_key` + Outbox batch sync, RTS timeline, offline catch-up an toàn khi đổi `time_scale`, 3 modifier nghề nghiệp, giải mã `story_tape`, Bản Tin Radio Trạm 09 deterministic từ dữ liệu thật, và SQLite online backup.
- **Web Companion & ESP32 Simulator (`web/`):** Vite 6 + React 19 + TypeScript với giao diện hồ sơ giấy cũ (*Sepia Parchment / Bunker Dossier*), 5 tab chức năng, 11 ảnh minh họa sepia tại `web/public/art/`, bản đồ 8 khu vực phân 4 tầng kèm mã màu nhận diện, và máy giả lập ST7789 `240×135` với hàng đợi Outbox offline bền qua `localStorage`.
- **Kiểm thử Phase 1 (`server/tests/`):** `15/15` test PASS trên 3 file (`engine.test.ts`, `api.test.ts`, `phase1-product.test.ts`), gồm vòng đời chơi thật từ thế giới mới đến mở khóa & hoàn thành Tầng 4 (`research_lab`) không dùng đồ bơm sẵn, restart DB trên đĩa, modifier nghề nghiệp, Outbox offline/replay/stale, và ưu tiên `CRISIS_PENDING`.
- **Bước kế tiếp:** Tích hợp `GameApp` lên phần cứng ESP32-S3 thật (`especc`) hoặc lập kế hoạch triển khai Phase 2 (Combat, 3 hệ đe dọa, RSS/LLM & Blind Vault).

---

## 3. Cấu trúc thư mục

```text
Realchill/
├── content/world/           # 10 file YAML cấu hình thế giới tĩnh (Phase 1)
│   ├── backgrounds.yaml     # Nghề nghiệp Scavenger & danh sách tên ứng viên
│   ├── bootstrap.yaml       # Tài nguyên, công trình, khu vực & đồ khởi đầu
│   ├── buildings.yaml       # 5 công trình (Lv1–Lv4) & chi phí nâng cấp
│   ├── encounters_p1.yaml   # Kỳ ngộ sinh tồn Phase 1 (tối ưu hiển thị ESP32)
│   ├── gear_and_affixes.yaml# Độ hiếm, template trang bị & 7 affix
│   ├── items.yaml           # Vật phẩm tiêu hao, nguyên liệu & giấy phép tầng
│   ├── recipes.yaml         # Công thức chế tạo & phí sửa tại bàn
│   ├── resources.yaml       # Sàn ngủ đông, tiêu hao/ngày & nhịp hồi phục
│   ├── story_tapes.yaml     # 4 hồ sơ băng ghi âm thực địa cố định
│   └── zones.yaml           # 8 khu vực thực địa (Tầng 1–4) & bảng loot
├── docs/                    # Đặc tả kiến trúc chính thức & lưu trữ
│   ├── 01-world-design.md
│   ├── 02-server-spec.md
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

### Chạy bằng Docker / Dockge (VPS)

```bash
docker compose up -d --build
```

- [compose.yaml](compose.yaml) mount `./data:/app/data` (lưu `game.db`) và `./content:/app/content:ro` (cấu hình YAML).
- Khi deploy sau Reverse Proxy HTTPS (Cloudflare / Nginx / Caddy), giữ `COOKIE_SECURE=true` và đổi `OWNER_PASSWORD` trong biến môi trường của Dockge.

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
- Phần cứng & firmware cầm tay: [READMEesp32.md](READMEesp32.md)

**Lộ trình phát triển:**
1. **Giai đoạn 1 (Hiện tại):** Sinh tồn căn cứ, Scavenger, thám hiểm 8 khu vực, loot, trang bị Random Stat, vòng lặp RTS hoàn chỉnh, Web Companion & ESP32 Simulator.
2. **Giai đoạn 2:** Combat Engine, 3 hệ đe dọa (Thú biến dị, Thực vật biến dị, Phiến quân), `Foreshadowing Chain`, `CRISIS_PENDING`, bản tin RSS/LLM & Blind Vault.
3. **Giai đoạn 3:** Cư dân Trạm 09 (4–8 NPC), quan hệ, phân công công việc & xung đột nội bộ.
4. **Giai đoạn 4:** Tội phạm, án mạng, điều tra chứng cứ, tư pháp & hậu quả quyền lực.
