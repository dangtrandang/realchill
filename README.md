# Tần Số Cuối — Trạm 09 (`Realchill`)

Game sinh tồn hậu tận thế **RTS bất đồng bộ chơi đơn (Solo)**, đồng bộ cùng một thế giới qua **Server (VPS / Dockge)**, **Web Companion**, **ESP32-S3 Simulator (`240×135`)**, và thiết bị cầm tay **ESP32-S3 (`especc`)**.

---

## 1. Nguyên tắc cốt lõi

- **Realchill (Không phạt người chơi bận rộn):** Thế giới tiếp tục vận hành theo thời gian thực khi người chơi offline, nhưng **không tự động** phá hủy Trạm 09, giết cư dân tại căn cứ hay xử thua khủng hoảng quan trọng. Tài nguyên chạm sàn bảo vệ (`10`) sẽ vào chế độ ngủ đông (`is_hibernating`) và luôn có đường phục hồi qua **Lưới Pin (`solar_grid`)**.
- **Server-authoritative & Deterministic:** Toàn bộ luật chơi, tài nguyên, chuyến thám hiểm và RNG được Server quyết định bằng code thuần, tái tạo được qua `world_seed` và ghi nhận trong `Event Ledger`.
- **API độc lập thiết bị:** Web Companion, thiết bị cầm tay ESP32-S3 và Android tương lai dùng chung một Engine, một tài khoản chủ sở hữu và một thế giới.

---

## 2. Trạng thái dự án

- **Trạng thái triển khai Phase 2:** M1/roster có một phần luồng hoạt động trong Web: tuyển ứng viên dự bị và chọn Scavenger khi dispatch; migration 006 hỗ trợ world cũ. M2 đang triển khai dở. M3–M6 có module/API/UI khởi đầu nhưng chưa nghiệm thu gameplay end-to-end; backend hiện có một lỗi hồi quy trong test Phase 1 cần xử lý. Chi tiết theo milestone ở bảng bên dưới.
- **Đã xác nhận bằng kiểm tra gần nhất:** server typecheck và Web typecheck pass. Chưa xác nhận toàn bộ backend tests/build, Web build, hoặc tất cả luồng gameplay Phase 2. Các phần đánh dấu “chờ test” không được xem là đã hoạt động hoàn chỉnh.
- **Trạng thái deploy production VPS: chưa xác minh.** README này không khẳng định VPS đã deploy thành công, đang chạy commit nào, hoặc đã cập nhật theo repository hiện tại. Cần kiểm tra trực tiếp VPS/Dockge theo quy trình bên dưới.
- Các tài liệu thiết kế và quy trình firmware: [docs/README.md](docs/README.md).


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

### Docker / Dockge trên VPS

`compose.yaml` build image từ checkout local (`build.context: .`); nó không tự fetch/pull Git. Stack cần được quản lý bằng Dockge từ checkout `/opt/stacks/realchill` (hoặc thay đường dẫn dưới đây nếu cấu hình Dockge thực tế dùng thư mục khác). Không tạo stack/checkout thứ hai để cập nhật một stack đã tồn tại.

#### Clone lần đầu (chỉ khi stack chưa được cài)

```bash
git clone --branch main https://github.com/dangtrandang/realchill.git /opt/stacks/realchill
cd /opt/stacks/realchill
git status --short --branch
git remote -v
git rev-parse HEAD
```

Tạo/cấu hình stack trong Dockge trỏ đúng thư mục checkout này và bảo đảm các biến môi trường bí mật được cấu hình trong Dockge. Khởi tạo/build stack bằng cơ chế deploy của Dockge cho stack đó; nếu thực hiện bằng shell trên cùng thư mục/project thì dùng `docker compose up -d --build`.

#### Cập nhật VPS đã cài đặt

Chạy trên VPS trong chính thư mục checkout mà stack Dockge hiện tại sử dụng. Trước khi kéo code, xác minh `pwd` là thư mục stack, remote `origin` là `https://github.com/dangtrandang/realchill.git`, và branch là `main`; nếu không khớp thì dừng để xác định cấu hình thật, không pull nhầm checkout.

```bash
cd /opt/stacks/realchill
pwd
git remote -v
git status --short --branch
git branch --show-current
git fetch origin
git pull --ff-only origin main
git rev-parse HEAD
git log -1 --oneline --decorate
```

Lưu lại SHA từ `git rev-parse HEAD` làm commit được build. Nếu working tree có thay đổi chưa commit, hoặc pull không fast-forward, dừng và xử lý theo quy trình quản lý source của dự án; không tự ghi đè thay đổi. Sau khi xác nhận checkout đúng, build và cập nhật **cùng stack/project Dockge** từ thư mục đó:

```bash
docker compose up -d --build
```

Đây là thao tác build/recreate container dùng Compose trong checkout mà Dockge quản lý; migration tự chạy lúc backend khởi động nếu có migration mới. Không chạy lệnh này từ một thư mục khác hoặc một project Compose khác.

#### Kiểm tra sau deploy

```bash
git rev-parse HEAD
docker compose ps
docker compose images
docker compose logs --tail=100 realchill
curl -fsS https://t09.hongngochuyenhoc.com/api/v1/health
```

Xác nhận SHA checkout vẫn bằng SHA đã ghi trước build, container `realchill` đang chạy/healthy, log khởi động không có lỗi, và health endpoint thành công. Có thể ghi lại image ID từ `docker compose images` cùng thời điểm kiểm tra để đối chiếu image vừa build.

**Giới hạn xác nhận commit:** Compose/Dockerfile hiện không gắn Git SHA vào image hoặc endpoint health. Vì vậy SHA checkout cộng với lệnh build và thời điểm container được tạo là dấu vết vận hành để xác nhận commit đã dùng khi build, nhưng không phải bằng chứng độc lập về mã nguồn bên trong container. Để xác nhận chặt chẽ hơn, cần cơ chế provenance/image label hoặc version endpoint được thiết kế riêng; README này không giả định cơ chế đó đã tồn tại.

- [compose.yaml](compose.yaml) mount `./data:/app/data` (database) và `./content:/app/content:ro` (YAML); không xóa/thay các thư mục volume khi cập nhật.
- Reverse Proxy (Nginx / Caddy / Cloudflare Tunnel) cần chuyển `https://t09.hongngochuyenhoc.com/` về `http://127.0.0.1:3000` và giữ header `X-Forwarded-Proto: https`.
- Trong **Environment (`.env`)** của Dockge, đặt `OWNER_PASSWORD` đủ mạnh và giữ `COOKIE_SECURE=true` khi chạy sau HTTPS.

#### Khắc phục lỗi đăng nhập Web

Sau khi đăng nhập thành công, Web Companion gọi các API có xác thực bằng cookie phiên chủ sở hữu. Các request đó phải gửi `X-Device-Id: web-owner`; nếu client gửi ID khác, server trả `400 ERR_DEVICE_ID_MISMATCH` cho `/api/v1/content/meta` và `/api/v1/world/state`. Client trong repository đã mặc định dùng `web-owner`. Nếu VPS đang chạy frontend cũ, cần build/deploy lại image từ checkout Git đã cập nhật theo quy trình trên; đăng nhập trả `200` nhưng không có nghĩa các API sau đó cũng đã xác thực thành công.

Để chẩn đoán, xem **Response** của request bị `400` trong Network tab của trình duyệt. `GET /api/v1/auth/me` trả `401` trước khi đăng nhập là bình thường; sau khi đăng nhập, cần kiểm tra request mới và response body để xác định lỗi cụ thể.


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

## 5. Phase 2 — tiến độ triển khai

| Hạng mục | Tình trạng | Đã có / còn thiếu |
| :--- | :--- | :--- |
| M1 — nền tảng & roster Scavenger | **Một phần đã xác nhận** | Tuyển ứng viên dự bị, chọn Scavenger cho expedition và migration 006 đã có. Roster chưa phải hệ dân số/cư dân; các mở rộng khác vẫn cần test nghiệm thu. |
| LLM Admin | **Một phần triển khai — chờ kiểm tra bảo mật/test** | Có form URL/API key/model, fetch model, test kết nối, lưu; có API và mã hóa khóa lưu trữ. Chưa đủ bảo vệ URL provider trước SSRF và chưa có bộ test đầy đủ; chưa coi là sẵn sàng dùng. |
| M2 — Weather & RSS | **Đang triển khai dở** | Có weather deterministic, một phần modifiers/heartbeat và giao diện/cấu hình RSS cơ bản. RSS ingest/LLM side-channel, fallback lỗi và test M2 chưa được xác nhận hoàn chỉnh. |
| M3 — Threat, Foreshadowing & Crisis | **Đang triển khai dở — chờ test** | Có module áp lực/threat, lệnh mitigation/crisis, và một phần state/UI. Cần xác minh toàn bộ causality, queue/freeze/promotion, cooldown, offline catch-up, payload và luồng xử lý trên Web. |
| M4 — Combat v2 | **Đang triển khai dở — chờ test** | Có khung resolver/giải quyết crisis và maintenance. Chưa xác nhận field combat, đầy đủ tactic/hậu quả, safety floor và kiểm thử deterministic. |
| M5 — External NPC & Blind Vault | **Đang triển khai dở — chờ test** | Có module NPC/trade, Blind Vault, guardrails và một phần Admin/state UI. Cần xác minh luồng encounter/trade/claim end-to-end, trust, tính bí mật payload và test. |
| M6 — Web gameplay/UI | **Đang triển khai dở — chờ test** | Có một phần giao diện cho Admin LLM/Vault, crisis, maintenance, NPC/Vault và expedition. Chưa xác nhận mọi thao tác Phase 2 chạy trọn vẹn qua Web; ESP32 firmware không nằm trong phạm vi sửa. |
| Kiểm thử/nghiệm thu | **Chưa đạt** | Server và Web typecheck gần nhất pass; backend test còn một lỗi hồi quy Phase 1. Chưa xác nhận đầy đủ test, build, `git diff --check` và rà soát migration/diff cuối. |

**Đang triển khai dở từ M2.** M3–M6 đã có code khởi đầu nhưng chưa được xác nhận hoàn thành; không đánh dấu các milestone này là DONE cho tới khi gameplay Web end-to-end và kiểm thử tương ứng đều đạt. Chuyển đổi `battery_cell` sang `power` vẫn chờ duyệt thông số; dân số/tiếp nhận người sống sót thuộc Giai đoạn 3 và không nằm trong Phase 2.

- Mục lục đặc tả: [docs/README.md](docs/README.md)
- Thiết kế thế giới & luật chơi: [docs/01-world-design.md](docs/01-world-design.md)
- Đặc tả kỹ thuật Backend: [docs/02-server-spec.md](docs/02-server-spec.md)
- Thiết kế kỹ thuật Phase 2 (`v1.1` — Đã chốt): [docs/03-phase2-tech-design.md](docs/03-phase2-tech-design.md)
- Phần cứng & firmware cầm tay: [READMEesp32.md](READMEesp32.md)

**Lộ trình phát triển:**
1. **Giai đoạn 1 (Hoàn thiện):** Sinh tồn căn cứ, Scavenger, thám hiểm 8 khu vực, loot, trang bị Random Stat, vòng lặp RTS hoàn chỉnh, Web Companion & ESP32 Simulator.
2. **Giai đoạn 2 (đang triển khai — dở từ M2):** M1/roster có một phần luồng Web; M2 có weather deterministic và tích hợp cơ bản; M3–M5 có code khởi đầu nhưng chưa nghiệm thu; M6 UI chưa hoàn chỉnh. Xem bảng tiến độ ở trên và [docs/phase2-todo.md](docs/phase2-todo.md). Không xem các phần chưa test end-to-end là hoạt động hoàn chỉnh.
3. **Giai đoạn 3:** Cư dân Trạm 09 (4–8 NPC), quan hệ, phân công công việc & xung đột nội bộ.
4. **Giai đoạn 4:** Tội phạm, án mạng, điều tra chứng cứ, tư pháp & hậu quả quyền lực.
