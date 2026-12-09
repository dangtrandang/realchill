# 01 — Kịch bản Thế giới & Luật chơi: **Tần Số Cuối — Trạm 09 (`Realchill`)**

> **Mục tiêu tài liệu:** Chốt toàn bộ bối cảnh, vai trò nhập vai, thông số cân bằng, vòng lặp RTS bất đồng bộ, cơ chế kế thừa và các luật biên trước khi thiết kế Server (`02-server-spec.md`), Web (`03-web-admin-spec.md`) và Firmware ESP32 (`04-esp32-client-spec.md`).

---

## 1. Tổng quan & Trụ cột Thiết kế

* **Tên dự án:** Tần Số Cuối — Trạm 09 (`Realchill`)
* **Thể loại:** Sinh tồn hậu tận thế chơi đơn (Solo), **RTS bất đồng bộ kiểu Lưu tin – Chờ phản hồi (Store-and-Forward RTS)**.
* **Hai bề mặt điều khiển:**
  * **ESP32-S3 (`especc`, màn ST7789 `240×135` + nút xoay `HW-040`):** Đóng vai trò **máy bộ đàm cầm tay** — bật lên lúc rảnh để xem tiến độ, đọc tin vắn, trả lời kỳ ngộ hoặc dùng đồ/đổi trang bị từ cache.
  * **Web Companion (VPS / Dockge):** Giao diện bản đồ đầy đủ, sắp xếp trang bị Random Stat, đọc nhật ký dài, quản lý RSS & Blind Vault.
* **4 nguyên tắc cốt lõi:**
  1. **`Realchill` — Không phạt chết oan lúc người chơi bận:** Thế giới vẫn chạy theo đồng hồ thật trên Server, nhưng tài nguyên căn cứ chạm sàn chỉ làm giảm hiệu suất, tuyệt đối không tự giết nhân vật khi người chơi bận vài ngày không mở máy.
  2. **Văn phong điện đàm cho màn `240×135`:** Mọi tin tức, sự kiện, hội thoại đều cô đọng, gãy gọn (mỗi kỳ ngộ chia sẵn **2–4 trang**, tối đa ~140 ký tự/trang để đọc mượt bằng `vn_font_14`).
  3. **Kiến trúc Hybrid (Kiểu C):** Khung tĩnh (khu vực, vật phẩm, công trình, công thức) nằm trong file `.yaml` quản lý qua Git; phần động hằng ngày (RSS, bản tin ngày, tốc độ, **Blind Vault** do LLM sinh) lưu trực tiếp trong SQLite trên VPS.
  4. **Chơi lại lâu dài kiểu Roguelike Legacy:** Căn cứ là vĩnh viễn, người đi tìm kiếm (`Scavenger`) có nghề nghiệp/tính cách riêng và có thể hy sinh, để lại di vật cho người kế nhiệm tiếp tục hành trình.

---

## 2. Bối cảnh Thế giới & Vai trò Nhập vai

### 2.1. Thảm họa "Ngày Tắt Lưới"
* Một chuỗi **Siêu Bão Mặt Trời (EMP)** kéo theo biến đổi tầng khí quyển đã đánh sập toàn bộ lưới điện, vệ tinh và mạng viễn thông toàn cầu.
* Trên mặt đất thường xuyên xuất hiện các đợt **Sương Bụi Bức Xạ** và **Khí Độc tầng thấp** trôi dạt từ các khu công nghiệp vỡ nứt, thay đổi thất thường theo từng ngày.
* **Địa điểm:** **"Thành phố Cảng Cũ"** — một đô thị ven sông mang hơi hướng Việt Nam / Đông Nam Á (khu tập thể rêu phong, chợ đầu mối đổ nát, bệnh viện dã chiến, trạm biến áp ngập dầu, hầm metro ngập nước, cảng container gỉ sét...).

### 2.2. Vai trò Nhập vai
* **Bạn (Operator):** Người điều phối giữ **Trạm 09** — một hầm kỹ thuật nằm sâu dưới trạm bơm cũ, còn giữ được máy phát dự phòng và bộ thu phát sóng ngắn.
* **Thiết bị ESP32 trên tay bạn:** Chính là chiếc **bộ đàm cầm tay tần số cực ngắn** kết nối với người thực địa bên ngoài. Vì sóng yếu và pin hạn chế, hai bên không thể nói chuyện liên tục; mọi liên lạc diễn ra qua các gói tin ngắn ngắt quãng.
* **Người tìm kiếm (`Scavenger`):** Người sống sót trực tiếp ra ngoài vùng hoang tìm vật tư theo lộ trình bạn chỉ định, gửi tin về mỗi khi tới nơi, gặp biến cố hoặc trên đường quay về.

### 2.3. Tông giọng Kể chuyện
* Thực tế, gãy gọn đúng chất điện đàm sinh tồn, pha chút **đời thường và châm biếm nhẹ** *(ví dụ: "Tìm thấy 2 lon cá mòi còn hạn tận... 3 năm trước. Vẫn ăn được, chắc thế.")*, xen kẽ những khoảnh khắc lặng người khi phát hiện dấu vết của thế giới cũ hoặc người đi trước.

---

## 3. Nhân vật Thực địa (`Scavenger`) & Cơ chế Kế thừa (`Legacy`)

### 3.1. Chỉ số Sinh tồn của Scavenger
Mỗi Scavenger có 4 chỉ số (`0–100`):

| Mã chỉ số | Tên hiển thị | Mặc định | Quy tắc & Ngưỡng ảnh hưởng |
| :--- | :--- | :---: | :--- |
| `hp` | Sinh lực | `100` | `<= 30`: Trạng thái *Trọng thương* (chậm 25% tốc độ đi). `<= 0`: **Hy sinh** tại khu vực hiện tại. |
| `stamina` | Thể lực | `100` | Tiêu hao mỗi chuyến đi (`15–45` tùy khu). `< 20`: Tăng 15% rủi ro gặp sự cố. Tự hồi khi nghỉ tại căn cứ (nếu có Nước & Lương thực). |
| `radiation` | Nhiễm xạ | `0` | Tích lũy khi đi vùng nguy hiểm hoặc gặp bão bức xạ. `>= 50`: Giảm 15% hiệu quả loot. `>= 80`: Mất `5 hp` mỗi chặng di chuyển cho tới khi giải độc. |
| `morale` | Tinh thần | `75` | `>= 80`: +10% tỉ lệ tìm đồ hiếm. `<= 25`: Có khả năng từ chối phương án quá liều lĩnh hoặc tăng tiêu hao thể lực. |

### 3.2. Nghề cũ & Tính cách (`Background & Trait`)
Mỗi lần tuyển Scavenger mới, hệ thống tạo ngẫu nhiên 1 nhân vật kèm tên, nghề cũ (buff/debuff rõ ràng) và giọng điệu nhắn tin bộ đàm riêng:

| `background_id` | Nghề cũ | Ưu thế (`Buff`) | Điểm yếu (`Trade-off`) | Phong cách bộ đàm |
| :--- | :--- | :--- | :--- | :--- |
| `electrician` | Thợ điện lưới | `+25%` tìm linh kiện điện & pin; giảm `10%` rủi ro ở `power_substation` | `-10%` kháng khí độc sinh học | Kỹ thuật, ngắn gọn, hay nhắc thông số |
| `field_medic` | Y tá dã chiến | Hiệu quả thuốc hồi máu/giải độc `+30%`; tự hồi nhẹ `+5 hp` sau chuyến đi an toàn | Khả năng mang vác ít (`-1` ô loot phụ) | Bình tĩnh, hay để ý dấu hiệu sức khỏe |
| `courier` | Tài xế giao hàng | Giảm `15%` thời gian di chuyển mọi khu vực; nhớ đường thoát thân | Giảm `10%` sát thương khi buộc phải giao tranh | Nhanh nhảu, thực dụng, hay nói đùa nhẹ |
| `mechanic` | Thợ cơ khí | Giảm `25%` hao mòn độ bền vũ khí/giáp; tăng tỉ lệ sửa đồ ở Bàn chế tạo | Tiêu tốn `+15%` Nước sạch khi nghỉ | Cộc lốc, thẳng thắn, quý đồ nghề |
| `night_guard` | Cựu bảo vệ đêm | `+15%` né tránh phục kích từ kẻ cướp; tăng `morale` vào ca đêm/thời tiết xấu | Chậm hơn `10%` ở các khu vực cần leo trèo | Cảnh giác cao, báo cáo rõ vị trí ẩn nấp |

### 3.3. Cơ chế Chết & Thu hồi Di vật (`Corpse Beacon`)
Khi `hp <= 0` trong lúc thám hiểm:
1. **Giữ nguyên thành quả dài hạn:** Toàn bộ Căn cứ (cấp độ 5 công trình), tài nguyên tại kho Trạm 09, bản đồ đã mở, vật phẩm trong kho chung, tiến độ **Blind Vault** và trí nhớ **NPC** được giữ nguyên `100%`.
2. **Rơi tọa độ di vật (`corpse_beacon`):** Toàn bộ **Trang bị Random Stat** người cũ đang mặc trên 3 ô (`weapon`, `armor`, `accessory`) rơi lại tại khu vực vừa hy sinh dưới dạng một tín hiệu `corpse_beacon` (hệ thống giữ 1 beacon gần nhất để tránh rác bản đồ).
3. **Tuyển người mới:** Ngay lần mở máy tiếp theo, có `2–3` ứng viên sống sót gõ cửa Trạm 09 (khác nghề nghiệp và chỉ số khởi đầu) để Operator chọn tuyển miễn phí.
4. **Nhiệm vụ thu hồi:** Khi bạn phái Scavenger mới đến đúng khu vực có `corpse_beacon`, chuyến đi đó chắc chắn kích hoạt sự kiện đặc biệt tìm thấy tín hiệu của người tiền nhiệm — nhặt lại toàn bộ trang bị Random Stat cũ (giảm nhẹ độ bền) kèm đoạn nhật ký tưởng niệm riêng.

---

## 4. Căn cứ (Trạm 09), Tài nguyên & Luật Bảo vệ `Realchill`

### 4.1. Tài nguyên Căn cứ (`0–100`)
* **`water` (Nước sạch):** Dùng để hồi thể lực cho Scavenger, vận hành Vườn thủy canh và giữ sinh hoạt hằng ngày (`-10/ngày` cơ bản).
* **`food` (Lương thực):** Dùng hồi thể lực + tinh thần (`-10/ngày` cơ bản).
* **`power` (Điện năng):** Nuôi Trạm Radio, Máy lọc nước, Vườn thủy canh và hệ thống phòng thủ (`-8/ngày` cơ bản trước khi tính sản lượng Pin mặt trời).
* **`defense` (Phòng thủ):** Độ an toàn của Trạm 09 trước các đợt cướp/dị thường (khi thời tiết có `RAIDER_ALERT`).

### 4.2. Năm Công trình Nâng cấp (`Lv 1 → Lv 4`)

| `building_id` | Tên công trình | Vai trò cốt lõi | Tiến trình Lv 1 → Lv 4 |
| :--- | :--- | :--- | :--- |
| `radio_station` | **Trạm Radio** | Mở khóa các tầng bản đồ xa hơn & bắt tín hiệu Blind Vault | Lv1: Tầng 1 · Lv2: Tầng 2 · Lv3: Tầng 3 · Lv4: Tầng 4 + `+15%` tín hiệu ẩn |
| `water_purifier` | **Máy Lọc Nước** | Sản xuất nước thụ động & tẩy xạ nhẹ cho Scavenger ở trạm | `+4 / +8 / +13 / +18 water/ngày`; Lv3+ tự giảm `-5 radiation/giờ` khi nghỉ |
| `hydroponic_garden` | **Vườn Thủy Canh** | Sản xuất lương thực thụ động (tiêu nhẹ điện & nước) | `+4 / +8 / +12 / +17 food/ngày` |
| `workbench` | **Bàn Chế Tạo** | Chế tạo vật tư tiêu hao, mặt nạ, sửa độ bền trang bị Random Stat | Mở khóa công thức Tầng 1 → Tầng 4; Lv3+ cho phép **nâng cấp/sửa không tốn phôi hiếm** |
| `solar_grid` | **Lưới Pin & Phòng Thủ** | Thu điện mặt trời ban ngày & gia cố cửa hầm | `+6 / +11 / +16 / +22 power/ngày`; tăng trần `defense` thêm `+15` mỗi cấp |

### 4.3. Luật Bảo vệ `Realchill` (Chống chết oan khi bận)
Nếu người chơi bận **2–7 ngày** không mở ESP32 hoặc Web:
1. `water`, `food`, `power` vẫn tụt theo chu kỳ ngày, nhưng **chạm sàn ở mức `10`** (trạng thái **"Ngủ đông / Tiết kiệm khẩn cấp"**), không tụt xuống âm.
2. Khi căn cứ ở trạng thái *Ngủ đông*:
   * Công trình tạm ngừng sản xuất thụ động.
   * Trần `stamina` của Scavenger bị giới hạn ở `60%`, và khóa tạm không cho đi Tầng 3–4 cho tới khi tiếp tế nước/điện lên trên `20`.
   * **Scavenger ở căn cứ KHÔNG BAO GIỜ tự chết vì đói hay khát.** Mọi rủi ro mất mạng chỉ xảy ra khi người chơi chủ động điều đi vùng nguy hiểm hoặc chọn phương án mạo hiểm trong kỳ ngộ.

---

## 5. Bản đồ 8 Khu vực (4 Tầng độ nguy hiểm)

Thời gian dưới đây là thời gian gốc (`1x`, chưa tính buff giảm thời gian từ nghề/trang bị hoặc hệ số tăng tốc test trong Admin):

| Tầng | `zone_id` | Tên khu vực | Thời gian gốc | Điều kiện mở khóa | Tài nguyên đặc trưng | Tỉ lệ kỳ ngộ | Rủi ro |
| :---: | :--- | :--- | :---: | :--- | :--- | :---: | :---: |
| **1** | `old_tenement` | **Khu Tập Thể Cũ** | `15 phút` | Mở sẵn | Phế liệu, vải, nước đóng chai, đồ dùng dân dụng | `40%` | Thấp |
| **1** | `abandoned_market` | **Chợ Đầu Mối Hoang** | `20 phút` | Mở sẵn | Đồ hộp, hạt giống, gia vị, đồ trao đổi NPC | `45%` | Thấp |
| **2** | `field_hospital` | **Bệnh Viện Dã Chiến** | `30 phút` | `radio_station` Lv2 | Thuốc hồi máu, thuốc giải xạ, băng gạc, đồ y tế | `55%` | Trung bình |
| **2** | `power_substation` | **Trạm Biến Áp** | `35 phút` | `radio_station` Lv2 + `1 map_fragment` | Dây đồng, cell pin, linh kiện điện tử, đèn pin | `55%` | Trung bình |
| **3** | `flooded_metro` | **Hầm Metro Ngập Nước** | `45 phút` | `radio_station` Lv3 + `filter_mask` | Linh kiện hiếm, mảnh bản đồ, đồ Random Stat bậc Rare | `70%` | Cao |
| **3** | `container_port` | **Cảng Container** | `55 phút` | `radio_station` Lv3 + `2 map_fragment` | Thép hợp kim, nhiên liệu, vũ khí & giáp `rare/epic` | `70%` | Cao |
| **4** | `research_lab` | **Khu Nghiên Cứu Bỏ Hoang** | `75 phút` | `radio_station` Lv4 + `rad_suit` | Lõi năng lượng, công nghệ cũ, hồ sơ Ngày Tắt Lưới | `85%` | Rất cao |
| **4** | `broadcast_tower` | **Tháp Phát Sóng Tầng Cao** | `90 phút` | `radio_station` Lv4 + hoàn thành 3 manh mối cốt truyện | Trang bị `epic`, lõi phát sóng, bí mật kết thúc mùa | `90%` | Cực cao |

---

## 6. Vòng lặp Chuyến đi RTS Bất đồng bộ & Quy tắc Online/Offline

### 6.1. Bốn Pha của Một Chuyến đi
Khi Operator ra lệnh phái Scavenger đi khu vực có tổng thời gian $T$:
1. **`TRAVELING_OUT` (`0% → 30%` tổng $T$):** Hành quân tới nơi. Trong pha này Server chạy **Pre-generate ngầm** qua LLM để chuẩn bị sẵn trọn gói kịch bản kỳ ngộ (nếu có) kèm các nhánh kết quả, lưu vào SQLite.
2. **`EXPLORING` (`30% → 70%` tổng $T$):** Lục soát, thu thập vật tư.
   * Nếu chuyến đi kích hoạt **Kỳ ngộ / Gặp NPC / Blind Vault** ở mốc giữa pha (ví dụ `50%`), trạng thái chuyển sang **`WAITING_ORDER`** và **đóng băng đồng hồ chuyến đi**.
   * Nếu không có kỳ ngộ cần hỏi ý kiến, hệ thống tự chốt phần loot cơ bản và chuyển sang pha về.
3. **`RETURNING` (`70% → 100%` tổng $T$):** Đường rút về Trạm 09. Khi mở ESP32 lúc này, người chơi sẽ thấy đúng trạng thái *"Đã loot xong ở [Khu], đang trên đường về — còn X phút"*.
4. **`ARRIVED_WAIT_CLAIM` (`100%`):** Đã về tới cửa hầm an toàn, chờ người chơi bấm nhận đồ & xem tổng kết.

### 6.2. Timeout An toàn cho `WAITING_ORDER`
* Nếu người chơi bận quá **`36 giờ`** *(cấu hình được trong Web Admin: 12h / 24h / 36h / Tắt)* chưa trả lời lệnh chờ:
  * Scavenger tự chọn phương án **rút lui bảo toàn tính mạng**, bỏ qua phần thưởng mạo hiểm của kỳ ngộ đó và tự chạy nốt pha `RETURNING` về nhà. Không bao giờ bị kẹt chuyến đi vĩnh viễn hay chết oan.

### 6.3. Quy tắc Online / Offline / Deep Sleep trên ESP32
* **Không giả lập đồng hồ khi mất sóng hoặc sau Deep Sleep:**
  * Khi có Wi-Fi: Server trả `eta_sec` tương đối; ESP32 chỉ trừ dần theo `millis()` trong lúc màn hình sáng.
  * Khi không có Wi-Fi (hoặc mới dậy từ Deep Sleep mà chưa bắt được mạng): Hiển thị trung thực bản chụp gần nhất trong NVS:
    `[MẤT SÓNG · Dữ liệu lúc HH:MM] Trạng thái cuối: ... · Nối Wi-Fi để cập nhật tiến độ thực`.
* **Phân định quyền thao tác khi Offline trên ESP32:**

| Nhóm hành động | Trạng thái mạng | Cách xử lý |
| :--- | :---: | :--- |
| **Phái đi thám hiểm**, **Nhận đồ chuyến về**, **Đồng bộ bản tin RSS mới** | **Bắt buộc Online** | Khóa mềm khi mất sóng (cần Server chốt mốc RTS thật & tung Random Stat). |
| **Dùng đồ hồi phục** (uống nước, ăn, dùng thuốc), **Đổi trang bị**, **Chế tạo / Nâng cấp** (khi đủ nguyên liệu trong cache), **Trả lời trước kỳ ngộ đã tải về** | **Chạy được Offline (`Outbox`)** | ESP32 cập nhật hiển thị tạm và ghi lệnh vào hàng đợi `Outbox` (NVS). Khi bắt lại Wi-Fi tự gọi `/api/esp/sync` để Server kiểm tra hợp lệ và chốt thật (bỏ qua an toàn nếu lệch với thao tác đã làm trên Web 4G). |
| **Đọc Nhật ký, Bản tin hôm nay, Soi chỉ số Random Stat, Xem thông tin 8 khu** | **Luôn xem được** | Đọc trực tiếp từ Snapshot NVS mới nhất. |

---

## 7. Hệ thống Vật phẩm & Trang bị Random Stat

### 7.1. Nhóm Vật phẩm Cộng dồn (`Stackable`)
Quản lý theo số lượng (`item_id + qty`), chia 4 nhóm nhỏ:
* **Nhu yếu phẩm & Hồi phục:** `clean_water`, `canned_food`, `herbal_medkit`, `rad_away` (thuốc giải xạ), `stim_coffee` (hồi stamina).
* **Nguyên liệu chế tạo:** `scrap_metal`, `cloth`, `electronic_parts`, `battery_cell`, `alloy_plate`, `energy_core`.
* **Chế tạo & Mở khóa:** `filter_mask` (mặt nạ lọc mở Tầng 3), `rad_suit` (đồ bảo hộ mở Tầng 4), `repair_kit` (sửa độ bền trang bị).
* **Mảnh đặc biệt:** `map_fragment` (mở khóa khu vực), `story_tape` (băng ghi âm cốt truyện).

### 7.2. Nhóm Trang bị Có Chỉ số Ngẫu nhiên (`Instanced Gear`)
* **3 ô trang bị trên người Scavenger:**
  * `weapon` (Vũ khí cận chiến / súng tự chế)
  * `armor` (Áo khoác bảo hộ / giáp ghép)
  * `accessory` (La bàn, máy đo Geiger, bộ khuếch đại sóng, giày dã chiến)
* **4 bậc hiếm (`rarity`):**

| Bậc | Tên | Số dòng Affix | Độ bền tối đa (`max_durability`) |
| :--- | :--- | :---: | :---: |
| `common` | Thường (Xám) | `1` | `20` |
| `uncommon` | Khá (Lục) | `2` | `28` |
| `rare` | Hiếm (Lam) | `2–3` | `36` |
| `epic` | Huyền thoại (Cam) | `3–4` | `45` |

* **Luật Độ bền (`durability`):** Mỗi chuyến đi tiêu hao `1–2` điểm độ bền (hoặc thêm `1–2` nếu giao tranh). Khi `durability == 0`, món đồ chuyển sang trạng thái **Hỏng tạm thời** (mất tác dụng buff, **không bị xóa vĩnh viễn**), mang về Bàn chế tạo hoặc dùng `repair_kit` để sửa lại.
* **Pool Affix Random Stat khóa cứng** (Server chỉ được roll từ bảng này, mỗi món không trùng affix):

| `affix_id` | Mô tả hiển thị (ngắn gọn cho ESP32) | Biên giá trị (`common → epic`) |
| :--- | :--- | :---: |
| `combat_power` | `+X% Sức chiến đấu` | `+5% → +28%` |
| `evasion` | `+X% Né thương tích` | `+4% → +22%` |
| `rad_resist` | `+X% Kháng bức xạ` | `+6% → +35%` |
| `loot_bonus` | `+X% Sản lượng vật tư` | `+5% → +25%` |
| `rare_find` | `+X% Tỉ lệ đồ hiếm` | `+3% → +18%` |
| `speed_boost` | `-X% Thời gian chuyến đi` | `-4% → -20%` |
| `durability_save` | `+X% Giữ độ bền đồ` | `+8% → +30%` |

---

## 8. Thế giới theo Tin tức Thực tế (`News-Driven World`)

### 8.1. Chu trình Cron Hằng ngày (`06:00` GMT+7)
1. Server kéo tiêu đề mới nhất từ các nguồn **RSS** cấu hình trong Web Admin.
2. Gửi tiêu đề + ngữ cảnh thời tiết hôm qua cho **LLM**, ép trả về JSON đúng schema gồm:
   * `weather_code`: Bắt buộc nằm trong **12 mã hiệu ứng khóa cứng** bên dưới (AI không được tự bịa cơ chế mới).
   * `esp_bulletin`: Bản tin phát thanh rút gọn **≤ 220 ký tự** (vừa 1 màn đọc trên `especc`).
   * `web_bulletin`: Bản tin đầy đủ hơn (~500 ký tự) kèm liên hệ hài hước/u ám từ tin tức gốc ngoài đời.
3. **Fallback an toàn:** Nếu mất mạng RSS hoặc API LLM lỗi/hết quota, Server tự bốc ngẫu nhiên 1 trong 12 mã hiệu ứng kèm mẫu bản tin dự phòng viết sẵn — game không bao giờ chết vì lỗi AI.

### 8.2. Bảng 12 Mã Hiệu ứng Thế giới Khóa cứng

| `weather_code` | Tên hiệu ứng | Gợi ý ánh xạ từ tin tức thực tế | Tác động Gameplay trong ngày |
| :--- | :--- | :--- | :--- |
| `CLEAR_SIGNAL` | Trời Quang Sóng Tốt | Tin tích cực, khoa học, thời tiết đẹp | `-10%` thời gian đi, `+10%` tỉ lệ gặp Blind Vault |
| `SOLAR_FLARE` | Bão Mặt Trời | Tin viễn thông, không gian, nắng nóng kỷ lục | Tăng `radiation` khi đi (`+25%`), `+30%` sản lượng `solar_grid`, rớt thêm `battery_cell` |
| `TOXIC_FOG` | Sương Mù Độc | Tin ô nhiễm, khói bụi, cháy rừng, sương mù | Tốn `+25%` nước khi nghỉ, tăng rủi ro ở Tầng 2–4 nếu không có mặt nạ |
| `ACID_RAIN` | Mưa Axit | Tin mưa bão, lũ lụt, thời tiết cực đoan | `+25%` sản lượng `water_purifier`, giảm độ bền giáp khi đi ngoài trời |
| `SCAVENGER_BOOM` | Mùa Thu Hoạch | Tin vận tải, cảng biển, thu hoạch, logistics | `+20%` lượng đồ nhặt được mọi khu vực |
| `RAIDER_ALERT` | Báo Động Cướp Bóc | Tin an ninh, xung đột, tội phạm, bạo loạn | Tăng tỉ lệ gặp phục kích ngoài đường; nếu `defense` căn cứ thấp bị mất nhẹ tài nguyên |
| `POWER_SURGE` | Nhiễu Điện Từ | Tin điện lực, mất điện, sự cố hạ tầng | Giảm `20%` sản lượng điện trạm, tăng tỉ lệ rớt `electronic_parts` |
| `SUPPLY_SCARCITY` | Khan Hiếm Vật Tư | Tin lạm phát, đứt chuỗi cung ứng, giá cả tăng | Vật tư thực phẩm/nước ngoài khu vực giảm `20%`, giá trao đổi NPC tăng |
| `STATIC_STORM` | Bão Nhiễu Sóng | Tin mạng, sập hệ thống, cắt cáp | Chậm `15%` thời gian phản hồi radio, nhưng dễ bắt nhầm tín hiệu lạ (Blind Vault) |
| `COOL_BREEZE` | Gió Mát Dịu | Tin dịu nhẹ, văn hóa, thể thao | Giảm `20%` tiêu hao `stamina` cho mọi chuyến đi |
| `BLACK_MARKET` | Phiên Chợ Ngầm | Tin tài chính, thị trường, thương mại | Tăng xác suất gặp thương nhân `old_hung` & giảm giá đổi đồ |
| `ANOMALY_SPIKE` | Dị Thường Tăng Cao | Tin bí ẩn, động đất, sự cố lạ | Tăng mạnh độ nguy hiểm Tầng 3–4, bù lại `+30%` tỉ lệ rơi trang bị `rare/epic` |

---

## 9. NPC Cốt lõi có Trí nhớ (`Persistent Memory`)

Thế giới có **4 NPC chủ chốt** xuất hiện lặp lại qua các chuyến đi. Mỗi NPC lưu riêng trong DB:
* `trust_score` (`-100` đến `+100`)
* `flags[]` (các mốc sự kiện đã xảy ra, VD: `saved_at_hospital`, `cheated_trade`, `knew_prev_scavenger`)
* `memory_summary[]` (tối đa **5 dòng tóm tắt ngắn** về các lần chạm trán gần nhất — **không reset khi Scavenger chết**, để NPC nhớ cả người tiền nhiệm của Trạm 09).

| `npc_id` | Tên & Vai trò | Khu vực hay gặp | Tính cách & Cơ chế Trí nhớ |
| :--- | :--- | :--- | :--- |
| `old_hung` | **Lão Hùng — Lái Buôn Chợ Đen** | `abandoned_market`, `container_port` | Thực dụng nhưng trọng chữ tín. `trust >= 30`: bán đồ hiếm giá rẻ & báo trước khu nguy hiểm; `trust < 0`: nâng giá hoặc gọi cướp gài bẫy. |
| `dr_mai` | **Bác sĩ Mai — Y sĩ Lang Thang** | `field_hospital`, `old_tenement` | Nhân hậu, ghét bạo lực vô cớ. Nếu từng chia thuốc hoặc cứu người lạ, bà sẽ chữa miễn phí thương tích & cho thuốc giải xạ lúc nguy cấp. |
| `tuan_spark` | **Kỹ sư Toàn — Thợ Điện Ẩn Dật** | `power_substation`, `flooded_metro` | Ít nói, nghiện công nghệ cũ. Đưa cho ông `electronic_parts` hoặc `story_tape` sẽ mở khóa công thức chế tạo bí mật và manh mối Tầng 4. |
| `red_crow` | **Quạ Đỏ — Thủ lĩnh Băng Vùng Cảng** | `container_port`, `research_lab` | Lạnh lùng, tôn trọng kẻ mạnh hoặc người biết điều. Có thể đàm phán chia phần loot để đi qua an toàn, hoặc đối đầu trực diện nếu đủ đồ xịn. |

---

## 10. Luật Két Sắt Mù (`Blind Vault`) & Hàng rào Chống Phá Game

### 10.1. Két Sắt Mù hoạt động thế nào?
* **Mục đích:** Tạo cảm giác khám phá chân thật cho chính người tạo game — chính bạn cũng không biết trong thế giới đang ẩn giấu những kỳ ngộ hay công thức gì cho tới khi Scavenger vô tình vấp phải.
* **3 dạng nội dung trong Blind Vault:**
  1. `vault_encounter`: Kỳ ngộ bất ngờ gắn với 1 khu vực (có bẫy, câu đố hoặc phần thưởng ẩn).
  2. `vault_radio_signal`: Tín hiệu Radio lạ chỉ bắt được khi nâng cấp `radio_station` hoặc vào ngày `CLEAR_SIGNAL` / `STATIC_STORM`.
  3. `vault_lore_fragment`: Mảnh sự thật về nguyên nhân "Ngày Tắt Lưới" dẫn tới khu vực cuối `broadcast_tower`.
* **Quy trình không spoil (Kiểu C):**
  * Trên Web Admin chỉ hiện bộ đếm: *"Két Sắt Mù: Đang nạp 12 bí mật · Đã khám phá 3/12"* kèm nút **"Nhờ AI tạo thêm 5 bí mật"** (hoặc Server tự sinh bù khi số chưa mở `< 4`).
  * Nội dung chi tiết bị **ẩn hoàn toàn** trên giao diện quản trị và không ghi ra log thường.

### 10.2. Hàng rào Chống AI Bịa Đặt & Phá Game (Guardrails)
Mọi nội dung sinh bởi LLM (kể cả Blind Vault lẫn kỳ ngộ động) đều phải đi qua bộ kiểm duyệt **Zod Schema + Luật Cân Bằng** trước khi được phép lưu hoặc chạy:
1. **Whitelist `item_id`:** Phần thưởng vật phẩm bắt buộc là ID có thật trong `items.yaml`; nếu AI trả về ID lạ -> tự động thay bằng vật tư tương đương theo `tier` hoặc loại bỏ bản ghi.
2. **Khóa biên số liệu theo Tầng khu vực (`Tier 1 → 4`):**
   * Tối đa mất máu mỗi lựa chọn: `Tầng 1 <= 15`, `Tầng 2 <= 25`, `Tầng 3 <= 40`, `Tầng 4 <= 55` (không cho phép sự kiện "chết ngay 100% bất kể máu bao nhiêu").
   * Phần thưởng trang bị Random Stat tối đa: `Tầng 1: uncommon`, `Tầng 2–3: rare`, `Tầng 4: epic`.
3. **Khóa độ dài hiển thị ESP32:** Mỗi `page` trong nội dung kỳ ngộ bắt buộc `<= 140` ký tự và tối đa `4` trang; `choice.label` tối đa `28` ký tự để không tràn khung `240×135`.

---

## 11. Bảng Lường trước Tình huống Biên (Edge Cases Matrix)

| Tình huống thực tế | Nguy cơ nếu không tính trước | Cách Luật Game xử lý |
| :--- | :--- | :--- |
| **Người chơi bận 3–5 ngày không mở máy** | Nhân vật chết đói khát oan ức, mất sạch cảm hứng | **Luật `Realchill`:** Tài nguyên căn cứ chạm sàn ở `10` (ngủ đông), không trừ máu ở nhà; kỳ ngộ chờ quá `36h` tự rút lui an toàn. |
| **ESP32 vừa dậy từ Deep Sleep hoặc mất Wi-Fi** | Đồng hồ nội bị trôi -> tính sai `eta_sec`, hiện số giả | **Không giả lập:** Nếu mất Wi-Fi, hiển thị đúng dữ liệu chụp cuối (`[MẤT SÓNG · Dữ liệu lúc HH:MM]`), chỉ đếm ngược khi có sóng thật. |
| **Dùng đồ Offline (ESP32 Outbox) trùng với thao tác trên Web 4G** | Trừ âm kho hoặc nhân đôi đồ ăn/uống | Server là nguồn chân lý duy nhất: mỗi lệnh Outbox có `seq` chống lặp; lệnh nào không còn đủ điều kiện tại thời điểm sync thì **bỏ qua an toàn** và đồng bộ lại trạng thái chuẩn. |
| **Scavenger hy sinh khi đang mặc đồ `epic` cày cả tuần** | Nản quá bỏ game luôn | Chỉ rơi lại thành **`corpse_beacon`** tại đúng khu vực vừa chết; người kế nhiệm đi tới đó chắc chắn thu hồi lại được toàn bộ. |
| **API LLM chậm (`8–15s`) khi đang mở ESP32 bằng pin** | Bật màn & Wi-Fi chờ lâu gây hao pin hoặc timeout HTTPS | Server **Pre-generate ngầm** ngay trong pha `TRAVELING_OUT`. Lúc ESP32 hỏi, Server trả về từ SQLite trong `< 200ms`. |
| **RSS hoặc API LLM bị lỗi / hết hạn mức** | Hỏng bản tin ngày, kẹt chuyến đi không có kỳ ngộ | Tự động **Fallback** sang bộ thời tiết + mẫu bản tin/kỳ ngộ dự phòng lưu sẵn trong YAML; game chạy trơn tru `100%` kể cả khi tắt AI. |
| **AI tự bịa vật phẩm hoặc cho đồ `epic` ngay Tầng 1** | Phá nát vòng lặp tiến cấp và gây crash parse | Mọi output AI đi qua **Zod Validator + Bảng giới hạn theo Tier**; vật phẩm ngoài whitelist bị chặn trước khi vào DB. |
| **Tốc độ thật `45–90 phút` khó test khi mới code** | Khó cân bằng số liệu lúc phát triển | Web Admin có thanh **`Time Scale`** (`1x` mặc định / `5x` / `20x` chỉ dùng để test) áp dụng đồng nhất ở lớp RTS Engine trên Server. |
