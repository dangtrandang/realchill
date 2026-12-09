# TẦN SỐ CUỐI — TRẠM 09
## Tổng hợp thiết kế lối chơi và định hướng phát triển
**Tên nội bộ:** Realchill  
**Thể loại:** Solo Post-apocalyptic Survival / Asynchronous RTS / Narrative Simulation / Roguelike Legacy  
**Kiến trúc:** VPS làm máy chủ mô phỏng thế giới – Web Companion – ESP32-S3 Radio Terminal.

---

# PHẦN I — TẦM NHÌN VÀ TRIẾT LÝ THIẾT KẾ

## 1. Ý tưởng tổng thể

Tần Số Cuối là một trò chơi sinh tồn hậu tận thế chơi đơn.

Người chơi không trực tiếp điều khiển một nhân vật đi phiêu lưu. Người chơi đóng vai **Trạm trưởng Trạm 09**, chịu trách nhiệm duy trì và phát triển một cộng đồng sống sót sau thảm họa.

Người chơi điều hành một căn cứ ngầm, phân công người sống sót ra ngoài thu thập vật tư, quản lý nguồn lực, tuyển dụng nhân lực, giải quyết tranh chấp, điều tra tội phạm, đưa ra quyết định trong các cuộc khủng hoảng và quyết định tương lai của cả cộng đồng.

Thế giới có thể tiếp tục vận hành khi người chơi không trực tuyến. Các NPC có tính cách, mục tiêu, quan hệ, bí mật và ký ức riêng. Họ không chỉ tồn tại để chờ người chơi giao nhiệm vụ mà có thể tự hành động, đưa ra quyết định và gây ra những sự kiện ngoài dự kiến.

Trò chơi không có một con đường thiện hoặc ác được định sẵn.

Người chơi có thể xây dựng Trạm 09 thành:
- Một cộng đồng đoàn kết, nhân đạo và đáng sống.
- Một căn cứ quân sự có kỷ luật và kiểm soát nghiêm ngặt.
- Một trung tâm thương mại và trao đổi.
- Một xã hội độc tài, nơi quyền lực được duy trì bằng sợ hãi.
- Một cộng đồng hỗn hợp, vừa có trật tự vừa tồn tại tham nhũng, mâu thuẫn và đấu tranh quyền lực.

Những kết quả này phải hình thành từ hành động và lịch sử của người chơi, không phải từ một lựa chọn tuyến tính có sẵn.

## 2. Các trụ cột thiết kế

### 2.1. Survival – Sinh tồn
- Duy trì nước, lương thực, điện năng và phòng thủ.
- Thu thập vật tư từ thế giới bên ngoài.
- Chế tạo, sửa chữa, nâng cấp cơ sở vật chất.
- Bảo đảm nhân lực có thể tiếp tục hoạt động.
- Đối mặt với thời tiết, bức xạ, khí độc, cướp bóc và các biến cố.

### 2.2. Society – Xã hội
- Cư dân có tính cách và mục đích riêng.
- Hình thành quan hệ, tình bạn, thù hận, lòng trung thành và sự nghi ngờ.
- Xảy ra tranh chấp tài nguyên, mâu thuẫn quyền lực, tội phạm và án mạng.
- Người chơi phải giải quyết vấn đề bằng thông tin không hoàn chỉnh.
- NPC có thể tự hành động, hợp tác hoặc chống lại người điều hành.

### 2.3. Consequence – Hậu quả
- Mỗi quyết định quan trọng đều có sự đánh đổi.
- Không có đáp án tốt nhất được hiển thị trước.
- Một quyết định có thể tạo lợi ích trước mắt nhưng gây hậu quả lâu dài.
- Hành động của người chơi ảnh hưởng đến quan hệ, niềm tin, an ninh và hướng phát triển.
- Các sự kiện đã xảy ra phải được ghi nhớ và có thể ảnh hưởng đến tương lai.

### 2.4. Realchill – Không phạt người chơi vì bận
- Thế giới có đồng hồ thật trên VPS.
- Người chơi không cần đăng nhập liên tục.
- Không tự động giết Scavenger đang ở căn cứ vì đói hoặc khát.
- Kỳ ngộ chờ quyết định quá lâu sẽ có phương án rút lui an toàn.
- Không biến trò chơi thành một công việc phải đăng nhập mỗi ngày để tránh mất tiến độ.

---

# PHẦN II — BỐI CẢNH VÀ VAI TRÒ

## 3. Thế giới hậu tận thế

### 3.1. Ngày Tắt Lưới

Một chuỗi siêu bão Mặt Trời gây ra thảm họa EMP, kéo theo biến đổi tầng khí quyển, khiến:
- Lưới điện toàn cầu sụp đổ.
- Vệ tinh và hệ thống viễn thông bị phá hủy.
- Hạ tầng công nghiệp, giao thông và liên lạc không còn hoạt động bình thường.
- Nhiều khu vực xuất hiện sương bụi bức xạ và khí độc tầng thấp.

Các vùng đô thị cũ trở thành nơi nguy hiểm nhưng vẫn còn nhiều tài nguyên.

### 3.2. Địa điểm

Thành phố Cảng Cũ, một đô thị ven sông mang phong cách Việt Nam/Đông Nam Á.

Các địa điểm tiêu biểu:
- Khu tập thể cũ.
- Chợ đầu mối bỏ hoang.
- Bệnh viện dã chiến.
- Trạm biến áp.
- Hầm metro ngập nước.
- Cảng container.
- Khu nghiên cứu bỏ hoang.
- Tháp phát sóng.

### 3.3. Trạm 09

Trạm 09 là một hầm kỹ thuật nằm sâu bên dưới một trạm bơm nước cũ.

Cơ sở ban đầu còn:
- Máy phát điện dự phòng.
- Bộ thu phát sóng ngắn.
- Một số hạ tầng kỹ thuật có thể phục hồi.
- Không gian đủ để hình thành một nơi trú ẩn.

Trạm 09 là trung tâm của trò chơi, nơi người sống sót trở về, nghỉ ngơi, sửa chữa trang bị, lưu trữ tài nguyên và xây dựng cuộc sống mới.

**Định hướng bổ sung:** Trạm 09 không nên chỉ là kho chứa đồ cho Scavenger. Nó phải là một cộng đồng thực sự, nơi có người sinh sống, làm việc, tranh chấp, yêu thương, phản bội và chờ đợi những người ra ngoài trở về.

---

## 4. Vai trò của người chơi – Trạm trưởng

### 4.1. Danh xưng

Người chơi là **Trạm trưởng Trạm 09 (Station Commander)**.

Không phải chiến binh trực tiếp ra ngoài chiến đấu, không phải nhân vật được định mệnh lựa chọn và cũng không phải người có khả năng kiểm soát tuyệt đối mọi người.

Người chơi là người nắm quyền điều hành và chịu trách nhiệm cuối cùng cho sự tồn tại của Trạm 09.

### 4.2. Trách nhiệm

1. Duy trì nguồn nước, thực phẩm, điện và phòng thủ.
2. Phân công Scavenger đi thám hiểm.
3. Tuyển dụng và quản lý nhân lực.
4. Phân bổ tài nguyên.
5. Quyết định hướng nâng cấp căn cứ.
6. Giải quyết tranh chấp và tội phạm.
7. Điều tra các sự kiện nghiêm trọng.
8. Đàm phán với thương nhân, người sống sót và các cộng đồng khác.
9. Quyết định cách ứng xử với người mới đến.
10. Định hình tương lai của Trạm 09.

### 4.3. Quyền lực có giới hạn

Trạm trưởng có quyền đưa ra quyết định cuối cùng nhưng không thể ép tất cả NPC đồng ý hoặc tuân theo một cách vô điều kiện.

Quyền lực của người chơi chịu ảnh hưởng bởi:
- Lòng tin của cư dân.
- Danh tiếng.
- Khả năng duy trì đời sống.
- Tình hình an ninh.
- Quan hệ giữa các nhóm.
- Những quyết định trong quá khứ.

Cư dân có thể bất mãn, chống đối, từ chối nhiệm vụ, tổ chức phản kháng hoặc tìm cách thay thế người điều hành nếu điều kiện phù hợp.

### 4.4. Ba nhóm nhân vật

**Trạm trưởng:** Người ra quyết định và quản lý toàn bộ căn cứ.

**Scavenger:** Những người được phái ra ngoài để thám hiểm, thu thập tài nguyên, giao dịch, chiến đấu và thực hiện nhiệm vụ.

**Cư dân:** Những người sinh sống bên trong Trạm 09. Họ duy trì hoạt động của căn cứ, hình thành quan hệ, có mục tiêu riêng và có thể tham gia vào các sự kiện nội bộ.

---

# PHẦN III — SCAVENGER VÀ CƠ CHẾ LEGACY

## 5. Scavenger – Người thực địa

Scavenger là nhân vật trực tiếp đi ra thế giới bên ngoài.

Mỗi Scavenger có:
- Tên riêng.
- Nghề nghiệp cũ.
- Chỉ số sinh tồn.
- Tính cách.
- Giọng điệu liên lạc riêng.
- Trang bị.
- Lịch sử chuyến đi.
- Quan hệ và những sự kiện từng trải qua.

Scavenger không phải nhân vật chính duy nhất. Khi một người hy sinh, người kế nhiệm có thể tiếp tục hành trình.

## 6. Bốn chỉ số sinh tồn

Mỗi Scavenger có bốn chỉ số từ 0–100.

| Mã | Chỉ số | Mặc định | Quy tắc |
|---|---|---:|---|
| hp | Sinh lực | 100 | ≤30: trọng thương, tốc độ di chuyển giảm 25%. ≤0: hy sinh |
| stamina | Thể lực | 100 | Tiêu hao 15–45 mỗi chuyến tùy khu vực. Dưới 20: tăng 15% rủi ro sự cố |
| radiation | Nhiễm xạ | 0 | ≥50: giảm 15% hiệu quả loot. ≥80: mất 5 HP mỗi chặng di chuyển |
| morale | Tinh thần | 75 | ≥80: +10% tìm đồ hiếm. ≤25: có thể từ chối phương án liều lĩnh hoặc tiêu hao thể lực nhiều hơn |

Thể lực tự hồi khi nghỉ tại căn cứ nếu có đủ nước và lương thực.

## 7. Nghề nghiệp cũ

Khi tuyển Scavenger mới, hệ thống tạo ngẫu nhiên một nhân vật thuộc một trong năm nghề.

| Nghề | Ưu điểm | Điểm yếu |
|---|---|---|
| Thợ điện lưới | +25% tìm linh kiện điện và pin; giảm 10% rủi ro ở trạm biến áp | -10% kháng khí độc sinh học |
| Y tá dã chiến | Thuốc hồi máu/giải độc hiệu quả +30%; tự hồi 5 HP sau chuyến đi an toàn | -1 ô loot phụ |
| Tài xế giao hàng | Giảm 15% thời gian di chuyển | Giảm 10% sát thương khi giao tranh |
| Thợ cơ khí | Giảm 25% hao mòn vũ khí/giáp; tăng khả năng sửa đồ | Tốn thêm 15% nước khi nghỉ |
| Cựu bảo vệ đêm | +15% né phục kích từ cướp; tăng tinh thần vào ca đêm/thời tiết xấu | Chậm 10% ở khu vực cần leo trèo |

Mỗi nghề có phong cách nhắn tin bộ đàm riêng.

## 8. Cái chết và kế thừa

Khi Scavenger có HP ≤0 trong chuyến thám hiểm:

1. Scavenger hy sinh tại khu vực hiện tại.
2. Căn cứ, tài nguyên kho, bản đồ đã mở, công trình, NPC và tiến độ Blind Vault được giữ nguyên.
3. Ba ô trang bị đang mặc (weapon, armor, accessory) rơi lại tại nơi hy sinh.
4. Server tạo một `corpse_beacon`.
5. Hệ thống chỉ giữ một beacon gần nhất để tránh rác bản đồ.
6. Lần tiếp theo người chơi mở game, có 2–3 ứng viên mới xuất hiện để tuyển miễn phí.
7. Scavenger mới có thể được phái đến vị trí cũ để thu hồi toàn bộ trang bị của người tiền nhiệm.
8. Trang bị thu hồi bị giảm nhẹ độ bền.
9. Khi tìm được di vật, hệ thống hiển thị nhật ký tưởng niệm.

**Triết lý:** Một Scavenger có thể chết nhưng lịch sử của người đó vẫn tồn tại. Người kế nhiệm không phải bắt đầu lại từ con số không.

---

# PHẦN IV — CĂN CỨ VÀ QUẢN LÝ TÀI NGUYÊN

## 9. Bốn tài nguyên căn cứ

Các tài nguyên có giá trị từ 0–100.

| Tài nguyên | Công dụng | Tiêu hao cơ bản |
|---|---|---:|
| Water | Sinh hoạt, hồi thể lực, vận hành vườn thủy canh | -10/ngày |
| Food | Sinh hoạt, hồi thể lực và tinh thần | -10/ngày |
| Power | Vận hành công trình, radio, máy lọc và phòng thủ | -8/ngày trước sản lượng |
| Defense | Khả năng bảo vệ căn cứ trước cướp bóc và dị thường | Phụ thuộc biến cố |

## 10. Năm công trình

Mỗi công trình có cấp độ từ Lv1 đến Lv4.

| Công trình | Chức năng | Tiến trình |
|---|---|---|
| Trạm Radio | Mở khóa tầng bản đồ và tín hiệu ẩn | Lv1: Tầng 1; Lv2: Tầng 2; Lv3: Tầng 3; Lv4: Tầng 4 và +15% tín hiệu ẩn |
| Máy lọc nước | Sản xuất nước và tẩy xạ nhẹ | +4/+8/+13/+18 nước mỗi ngày; Lv3+ giảm 5 radiation/giờ khi nghỉ |
| Vườn thủy canh | Sản xuất lương thực | +4/+8/+12/+17 food mỗi ngày |
| Bàn chế tạo | Chế tạo, sửa chữa, nâng cấp | Mở công thức Tầng 1–4; Lv3+ sửa/nâng cấp không cần phôi hiếm |
| Lưới pin và phòng thủ | Sản xuất điện, gia cố căn cứ | +6/+11/+16/+22 power mỗi ngày; tăng trần defense 15 mỗi cấp |

## 11. Realchill – Cơ chế bảo vệ căn cứ

Nếu người chơi không đăng nhập từ 2–7 ngày:

- Nước, thức ăn và điện tiếp tục giảm.
- Khi xuống 10, tài nguyên chuyển sang trạng thái ngủ đông.
- Công trình ngừng sản xuất thụ động.
- Trần stamina của Scavenger giảm còn 60%.
- Tạm khóa khu vực Tầng 3–4 cho đến khi nước và điện vượt 20.
- Scavenger đang ở căn cứ không bao giờ tự chết vì đói hoặc khát.

Mọi rủi ro tử vong phải gắn với hành động thám hiểm hoặc lựa chọn mạo hiểm của người chơi, không phải do người chơi bận.

---

# PHẦN V — THÁM HIỂM VÀ VÒNG LẶP RTS BẤT ĐỒNG BỘ

## 12. Bản đồ tám khu vực

Thời gian gốc ở tốc độ 1x.

| Tầng | Khu vực | Thời gian | Điều kiện mở khóa | Tài nguyên |
|---|---|---:|---|---|
| 1 | Khu Tập Thể Cũ | 15 phút | Mở sẵn | Phế liệu, vải, nước, đồ dân dụng |
| 1 | Chợ Đầu Mối Hoang | 20 phút | Mở sẵn | Đồ hộp, hạt giống, gia vị, hàng trao đổi |
| 2 | Bệnh Viện Dã Chiến | 30 phút | Radio Lv2 | Thuốc, băng gạc, thuốc giải xạ |
| 2 | Trạm Biến Áp | 35 phút | Radio Lv2 + 1 map_fragment | Dây đồng, pin, linh kiện |
| 3 | Hầm Metro Ngập Nước | 45 phút | Radio Lv3 + filter_mask | Linh kiện hiếm, bản đồ, gear Rare |
| 3 | Cảng Container | 55 phút | Radio Lv3 + 2 map_fragment | Thép, nhiên liệu, vũ khí và giáp Rare/Epic |
| 4 | Khu Nghiên Cứu Bỏ Hoang | 75 phút | Radio Lv4 + rad_suit | Lõi năng lượng, hồ sơ Ngày Tắt Lưới |
| 4 | Tháp Phát Sóng Tầng Cao | 90 phút | Radio Lv4 + 3 manh mối cốt truyện | Gear Epic, lõi phát sóng, bí mật kết thúc mùa |

Tỉ lệ kỳ ngộ tăng theo tầng:

- Tầng 1: 40–45%.
- Tầng 2: 55%.
- Tầng 3: 70%.
- Tầng 4: 85–90%.

## 13. Bốn pha chuyến đi

Một chuyến đi có tổng thời gian T.

### Pha 1 – TRAVELING_OUT
- 0–30% thời gian.
- Scavenger di chuyển đến khu vực.
- Server âm thầm chuẩn bị nội dung kỳ ngộ bằng LLM.
- Các nhánh kết quả được tạo trước và lưu trong SQLite.

### Pha 2 – EXPLORING
- 30–70%.
- Scavenger tìm kiếm và thu thập vật tư.
- Nếu gặp kỳ ngộ cần quyết định, chuyến đi chuyển sang `WAITING_ORDER`.
- Đồng hồ chuyến đi đóng băng trong lúc chờ người chơi.

### Pha 3 – RETURNING
- 70–100%.
- Scavenger rút lui về Trạm 09.
- Người chơi có thể xem trạng thái và thời gian còn lại.

### Pha 4 – ARRIVED_WAIT_CLAIM
- Scavenger đã về đến căn cứ.
- Chờ người chơi nhận vật phẩm và xem báo cáo tổng kết.

## 14. Timeout kỳ ngộ

Nếu người chơi không trả lời trong 36 giờ:

- Scavenger tự chọn phương án rút lui an toàn.
- Bỏ qua phần thưởng mạo hiểm.
- Tiếp tục pha RETURNING.
- Không bị mắc kẹt vô thời hạn.

Web Admin cho phép cấu hình 12h/24h/36h/Tắt.

## 15. Offline và đồng bộ

ESP32 có thể:
- Đọc snapshot gần nhất.
- Đọc nhật ký và bản tin.
- Xem trang bị.
- Dùng vật phẩm hồi phục.
- Đổi trang bị.
- Chế tạo/nâng cấp nếu đủ nguyên liệu trong cache.
- Trả lời kỳ ngộ đã tải về.
- Lưu lệnh vào Outbox.

Các thao tác bắt buộc online:
- Phái Scavenger.
- Nhận đồ chuyến đi.
- Đồng bộ bản tin mới.

Server là nguồn dữ liệu chân lý duy nhất.

Mỗi lệnh Outbox có sequence chống lặp. Khi đồng bộ, Server kiểm tra điều kiện thực tế; nếu lệnh không còn hợp lệ thì bỏ qua an toàn và trả trạng thái chuẩn.

Không giả lập thời gian khi ESP32 mất kết nối. Chỉ hiển thị snapshot gần nhất và thời điểm dữ liệu được cập nhật.

---

# PHẦN VI — VẬT PHẨM VÀ TRANG BỊ

## 16. Vật phẩm cộng dồn

Bốn nhóm:

**Nhu yếu phẩm và hồi phục**
- clean_water
- canned_food
- herbal_medkit
- rad_away
- stim_coffee

**Nguyên liệu**
- scrap_metal
- cloth
- electronic_parts
- battery_cell
- alloy_plate
- energy_core

**Chế tạo và mở khóa**
- filter_mask
- rad_suit
- repair_kit

**Mảnh đặc biệt**
- map_fragment
- story_tape

## 17. Trang bị Random Stat

Mỗi Scavenger có ba ô:
- weapon
- armor
- accessory

Bốn bậc hiếm:

| Rarity | Affix | Độ bền tối đa |
|---|---:|---:|
| Common | 1 | 20 |
| Uncommon | 2 | 28 |
| Rare | 2–3 | 36 |
| Epic | 3–4 | 45 |

Các affix được roll từ whitelist:

| Affix | Hiệu ứng |
|---|---|
| combat_power | +5% đến +28% sức chiến đấu |
| evasion | +4% đến +22% né thương tích |
| rad_resist | +6% đến +35% kháng bức xạ |
| loot_bonus | +5% đến +25% vật tư |
| rare_find | +3% đến +18% đồ hiếm |
| speed_boost | -4% đến -20% thời gian chuyến đi |
| durability_save | +8% đến +30% giữ độ bền |

Mỗi món không được trùng affix.

Độ bền:
- Mỗi chuyến đi mất 1–2 điểm.
- Giao tranh có thể mất thêm 1–2.
- Độ bền bằng 0: trang bị hỏng tạm thời, mất buff.
- Không xóa vĩnh viễn.
- Có thể sửa bằng repair_kit hoặc Bàn chế tạo.

---

# PHẦN VII — THẾ GIỚI, NPC VÀ SỰ KIỆN

## 18. Tin tức thực tế và thời tiết

Server chạy cron mỗi ngày lúc 06:00 GMT+7.

Quy trình:
1. Thu thập RSS.
2. Gửi tiêu đề và ngữ cảnh thời tiết cho LLM.
3. LLM trả JSON theo schema.
4. Chọn một trong 12 weather_code cố định.
5. Tạo bản tin ngắn cho ESP32 và bản tin đầy đủ cho Web.
6. Nếu RSS hoặc LLM lỗi, dùng dữ liệu fallback.

12 mã thời tiết:

| Code | Hiệu ứng |
|---|---|
| CLEAR_SIGNAL | -10% thời gian đi, +10% Blind Vault |
| SOLAR_FLARE | +25% radiation khi đi, +30% điện mặt trời, thêm battery_cell |
| TOXIC_FOG | +25% nước khi nghỉ, tăng rủi ro Tầng 2–4 nếu thiếu mặt nạ |
| ACID_RAIN | +25% nước lọc, giảm độ bền giáp |
| SCAVENGER_BOOM | +20% lượng loot |
| RAIDER_ALERT | Tăng phục kích, có thể mất tài nguyên nếu defense thấp |
| POWER_SURGE | -20% sản lượng điện, tăng electronic_parts |
| SUPPLY_SCARCITY | -20% vật tư nước/thực phẩm, giá NPC tăng |
| STATIC_STORM | Radio phản hồi chậm, tăng tín hiệu lạ |
| COOL_BREEZE | -20% tiêu hao stamina |
| BLACK_MARKET | Tăng gặp Lão Hùng, giảm giá trao đổi |
| ANOMALY_SPIKE | Tăng nguy hiểm Tầng 3–4, +30% rơi gear Rare/Epic |

AI không được tự tạo weather_code hoặc hiệu ứng mới.

## 19. NPC bên ngoài

Bốn NPC cốt lõi:

### Lão Hùng – Thương nhân chợ đen
- Thực dụng nhưng trọng chữ tín.
- Trust ≥30: bán đồ hiếm giá rẻ, báo khu nguy hiểm.
- Trust dưới 0: tăng giá hoặc gọi cướp gài bẫy.

### Bác sĩ Mai – Y sĩ lang thang
- Nhân hậu, ghét bạo lực vô cớ.
- Nếu từng chia thuốc hoặc cứu người, có thể chữa miễn phí và hỗ trợ giải xạ.

### Kỹ sư Toàn – Thợ điện ẩn dật
- Ít nói, thích công nghệ cũ.
- Đưa electronic_parts hoặc story_tape có thể mở công thức và manh mối.

### Quạ Đỏ – Thủ lĩnh băng vùng cảng
- Lạnh lùng, tôn trọng kẻ mạnh hoặc người biết điều.
- Có thể đàm phán chia loot hoặc đối đầu.

Mỗi NPC có:
- trust_score: -100 đến +100.
- flags: các mốc sự kiện.
- memory_summary: tối đa 5 dòng ký ức.
- Ký ức không reset khi Scavenger chết.

---

# PHẦN VIII — XÃ HỘI NỘI BỘ TRẠM 09
## ĐỊNH HƯỚNG MỞ RỘNG ĐÃ THỐNG NHẤT

Đây là phần mở rộng quan trọng nhất so với tài liệu thiết kế gốc.

## 20. Trạm 09 là một xã hội thu nhỏ

Cư dân không chỉ là con số population hoặc nhân công.

Họ là những cá nhân có:
- Tính cách.
- Mục tiêu.
- Nhu cầu.
- Quan hệ.
- Niềm tin.
- Bí mật.
- Ký ức.
- Khả năng và giới hạn.
- Lập trường về cách điều hành Trạm 09.

Người chơi không trực tiếp điều khiển tất cả cư dân.

Cư dân có thể tự hành động theo tính cách, lợi ích, quan hệ và hoàn cảnh.

### 20.1. Các nhóm cư dân dự kiến

- Nhân viên kỹ thuật và bảo trì.
- Nhân viên y tế.
- Người phụ trách kho và hậu cần.
- Người trồng trọt, sản xuất.
- Người bảo vệ.
- Người sống sót không có chuyên môn.
- Scavenger.
- Người mới được tiếp nhận.

Số lượng cư dân ban đầu, giới hạn dân số và tốc độ phát triển cần được thiết kế riêng.

### 20.2. Hồ sơ NPC

Mỗi cư dân nên có các trường:

| Trường | Ý nghĩa |
|---|---|
| identity | Tên, tuổi, nghề nghiệp, xuất thân |
| personality | Tính cách |
| goals | Mục tiêu cá nhân |
| needs | Nhu cầu và tình trạng |
| skills | Kỹ năng |
| relationships | Quan hệ với các NPC khác |
| trust | Niềm tin với Trạm trưởng |
| loyalty | Mức độ trung thành |
| secrets | Bí mật |
| memories | Ký ức sự kiện |
| status | Đang sống, bị thương, mất tích, bị giam, đã chết |
| history | Lịch sử hành động |

Không bắt buộc NPC nào cũng phải có tất cả các thuộc tính phức tạp ngay từ đầu. Cần xây dựng theo cấp độ để tránh mô phỏng quá nặng.

## 21. Xung đột nội bộ

Các xung đột có thể xuất phát từ:

### Tranh chấp tài nguyên
- Thiếu thức ăn.
- Thiếu nước.
- Phân phối không công bằng.
- Một nhóm được ưu tiên hơn nhóm khác.

### Xung đột lợi ích
- Phần thưởng của Scavenger.
- Quyền sử dụng vật tư.
- Tranh giành chức vụ.
- Phân chia thành quả.

### Xung đột quan hệ
- Ghen tuông.
- Thù hận.
- Mâu thuẫn cá nhân.
- Trả thù cho người thân.
- Che giấu tội lỗi.

### Xung đột tư tưởng
- Nên đóng cửa hay tiếp nhận người tị nạn?
- Nên ưu tiên người bên trong hay cứu người ngoài?
- Có nên sử dụng bạo lực để duy trì trật tự?
- Có nên giao thương với băng cướp?
- Có nên hy sinh một người để cứu nhiều người?

### Xung đột quyền lực
- Tranh giành quyền lãnh đạo.
- Chống đối quyết định của Trạm trưởng.
- Tham nhũng.
- Lạm dụng chức vụ.
- Hình thành nhóm lợi ích.
- Âm mưu thay đổi người điều hành.

## 22. Tội phạm và hệ thống tư pháp

Trạm 09 cần có cơ chế xử lý vi phạm.

Các loại sự kiện:
- Trộm cắp.
- Phá hoại.
- Đánh nhau.
- Buôn lậu.
- Lừa đảo.
- Gián điệp.
- Phản bội.
- Án mạng.

### 22.1. Điều tra

Khi xảy ra một vụ việc nghiêm trọng:
1. Server xác định sự kiện thực tế.
2. Tạo hiện trường, nghi phạm, nhân chứng và bằng chứng.
3. Các NPC liên quan có thể khai báo, che giấu hoặc nói dối theo động cơ.
4. Người chơi có thể yêu cầu điều tra.
5. Người chơi xem hồ sơ, thẩm vấn, đối chất và thu thập bằng chứng.
6. Người chơi quyết định cách xử lý.

### 22.2. Xét xử và trừng phạt

Các phương án dự kiến:
- Cảnh cáo.
- Bồi thường.
- Lao động công ích.
- Tước quyền.
- Giam giữ.
- Trục xuất.
- Xử phạt nghiêm khắc.

Đối với án mạng, cần điều tra và xác định trách nhiệm.

Không tự động tiết lộ hung thủ.

Một vụ án có thể có:
- Hung thủ thực sự.
- Nghi phạm bị oan.
- Nhân chứng nói dối.
- Người biết sự thật nhưng im lặng.
- Bằng chứng bị phá hủy.
- Người che giấu tội ác vì lợi ích cá nhân.

Người chơi có thể kết luận sai.

Nếu kết án oan, hậu quả phải tồn tại:
- Người bị oan mất lòng tin.
- Gia đình hoặc người thân phản đối.
- Người khác sợ hãi hoặc bất mãn.
- Hung thủ thật có thể tiếp tục hoạt động.
- Uy tín của Trạm trưởng bị ảnh hưởng.

### 22.3. Nguyên tắc thiết kế án mạng

Không được random một vụ án mà không có logic.

Mỗi vụ án phải có:
- Nạn nhân.
- Hung thủ.
- Động cơ.
- Cơ hội.
- Phương thức.
- Dòng thời gian.
- Nhân chứng.
- Bằng chứng.
- Những người có thông tin liên quan.
- Các mâu thuẫn trong lời khai.

Đây là dữ liệu sự thật do Server quản lý.

LLM chỉ được diễn đạt lời khai, hội thoại, tâm lý và mô tả dựa trên dữ liệu thật đó.

---

# PHẦN IX — LỰA CHỌN, RANDOM VÀ HỆ QUẢ

## 23. Triết lý lựa chọn

Người chơi thích random nhưng không muốn random vô kiểm soát.

Mỗi lựa chọn quan trọng phải là một lần đánh đổi.

Người chơi không được biết toàn bộ kết quả trước khi quyết định.

Ví dụ:

Trạm 09 phát hiện một lượng thực phẩm bị mất.

- A: Khóa kho và khám xét tất cả cư dân.
- B: Tin người quản kho và bỏ qua tố cáo.
- C: Âm thầm điều tra.

Mỗi phương án có lợi ích và rủi ro khác nhau.

Không có phương án mặc định đúng.

Kết quả phụ thuộc vào:
- Hung thủ thực sự.
- Tính cách người liên quan.
- Quan hệ giữa các nhân vật.
- Lịch sử trước đó.
- Bằng chứng đang có.
- Thông tin người chơi chưa biết.
- Những hành động diễn ra song song.

Một lựa chọn có thể có kết quả tốt ngay lập tức nhưng gây hậu quả sau nhiều ngày.

## 24. Random trong khuôn khổ

Random không được phép tạo ra những tình tiết vô lý hoặc mâu thuẫn với lịch sử.

### 24.1. Những thứ cố định

- Bản đồ.
- Địa điểm.
- Danh mục vật phẩm.
- Quy luật tài nguyên.
- Công thức chế tạo.
- Hệ thống chỉ số.
- Điều kiện mở khóa.
- Quy tắc di chuyển.
- Các quy luật sinh tồn.
- Trạng thái và lịch sử thế giới.

### 24.2. Những thứ được random

- Tên và tính cách NPC.
- Nghề nghiệp và kỹ năng.
- Bí mật và động cơ.
- Quan hệ ban đầu.
- Sự kiện thám hiểm.
- Phần thưởng.
- Tình huống nội bộ.
- Tranh chấp.
- Nhân chứng.
- Các biến thể nhiệm vụ.
- Một số điều kiện thời tiết và thế giới.

### 24.3. Random phải có điều kiện

Ví dụ:
- Không thể xảy ra án mạng nếu không có nạn nhân, hung thủ và cơ hội hợp lý.
- Không thể xuất hiện nhân chứng ở nơi họ chưa từng có mặt.
- Không thể cho NPC biết thông tin họ chưa được tiếp cận.
- Không thể xuất hiện vật phẩm ngoài danh mục.
- Không thể tạo vật phẩm Epic ở khu vực không cho phép.
- Không thể để người đã chết tiếp tục hoạt động.
- Không thể tự tạo địa điểm mới ngoài bản đồ được định nghĩa nếu chưa có cơ chế mở rộng bản đồ.

### 24.4. Seed và khả năng tái dựng

Các sự kiện random quan trọng nên có seed và dữ liệu kết quả được lưu.

Mục tiêu:
- Có thể kiểm tra tại sao một sự kiện xảy ra.
- Có thể tái dựng quá trình tạo kết quả.
- Phát hiện lỗi logic.
- Không tạo lại kết quả mỗi lần người chơi mở Web.
- Không cho phép người chơi xem trước kết quả.

Random phải tạo ra bất ngờ cho người chơi, không tạo ra sự bất định trong logic hệ thống.

## 25. Hậu quả dài hạn

Không sử dụng một thanh thiện/ác đơn giản.

Thay vào đó, hành động của người chơi tạo ra trạng thái xã hội thực tế.

Ví dụ:

**Trạm 09 theo hướng độc tài**
- Kiểm soát chặt.
- Kỷ luật cao.
- Người dân sợ người điều hành.
- Có thể phát triển quân sự tốt.
- Nguy cơ phản kháng và phản bội.

**Trạm 09 theo hướng nhân đạo**
- Người dân tin tưởng nhau.
- Có khả năng thu hút người sống sót.
- Cộng đồng đoàn kết.
- Có thể thiếu nguồn lực vì giúp đỡ người ngoài.
- Có thể bị kẻ khác lợi dụng.

Không có kết luận rằng hướng nào luôn tốt hơn.

Một căn cứ độc tài có thể tồn tại rất lâu. Một cộng đồng nhân hậu có thể sụp đổ vì quá tin người.

Các hướng phát triển có thể pha trộn và thay đổi theo thời gian.

## 26. Những kết cục tiềm năng

Các kết cục chưa cần thiết kế thành một bộ ending cố định.

Có thể xuất hiện:
- Trạm 09 trở thành nơi trú ẩn đáng sống.
- Trạm 09 trở thành căn cứ quân sự.
- Trạm 09 trở thành trung tâm thương mại.
- Trạm 09 bị chia rẽ thành các nhóm.
- Cư dân nổi loạn và lật đổ Trạm trưởng.
- Trạm 09 bị một thế lực bên ngoài chiếm đóng.
- Cộng đồng tan rã.
- Trạm 09 trở thành trung tâm kết nối các khu định cư.
- Người chơi khám phá sự thật về Ngày Tắt Lưới.

Các kết cục phải xuất phát từ quá trình phát triển, không phải chỉ dựa vào một lựa chọn cuối cùng.

---

# PHẦN X — BLIND VAULT VÀ CỐT TRUYỆN ẨN

## 27. Blind Vault

Mục đích là tạo ra những bí mật mà ngay cả người phát triển game cũng không biết trước nội dung cụ thể cho tới khi chúng được khám phá.

Ba loại nội dung:

1. `vault_encounter`: Kỳ ngộ bất ngờ ở khu vực cụ thể.
2. `vault_radio_signal`: Tín hiệu radio lạ.
3. `vault_lore_fragment`: Mảnh sự thật về Ngày Tắt Lưới.

Web Admin chỉ hiển thị số lượng bí mật và tiến độ khám phá, không hiển thị nội dung chưa mở.

Ví dụ:
- Đang nạp 12 bí mật.
- Đã khám phá 3/12.

Có thể nhờ AI tạo thêm bí mật khi cần.

## 28. Hàng rào chống AI bịa đặt

Mọi nội dung LLM tạo ra phải được kiểm tra bằng schema và luật cân bằng.

### Vật phẩm
- Chỉ sử dụng item_id có trong items.yaml.
- Nếu AI trả ID lạ, thay bằng vật phẩm tương đương hoặc loại bỏ.

### Giới hạn sát thương theo Tier

| Tier | Sát thương tối đa mỗi lựa chọn |
|---|---:|
| 1 | 15 |
| 2 | 25 |
| 3 | 40 |
| 4 | 55 |

Không cho phép sự kiện chết ngay bất kể HP.

### Giới hạn trang bị

- Tier 1: tối đa Uncommon.
- Tier 2–3: tối đa Rare.
- Tier 4: tối đa Epic.

### Giới hạn hiển thị

- Mỗi trang ESP32 tối đa 140 ký tự.
- Mỗi kỳ ngộ tối đa 4 trang.
- Nhãn lựa chọn tối đa 28 ký tự.

---

# PHẦN XI — KIẾN TRÚC GAME VÀ VAI TRÒ THIẾT BỊ

## 29. VPS – Máy chủ thế giới

VPS là nơi lưu trữ và mô phỏng toàn bộ thế giới.

Nhiệm vụ:
- Quản lý dữ liệu người chơi.
- Quản lý tài nguyên.
- Quản lý Scavenger.
- Quản lý cư dân.
- Quản lý quan hệ và ký ức.
- Chạy đồng hồ RTS.
- Tạo và xử lý sự kiện.
- Quản lý án mạng, điều tra và hậu quả.
- Tính toán loot.
- Quản lý vật phẩm.
- Chạy cron thời tiết.
- Quản lý NPC và Blind Vault.
- Ghi nhật ký.
- Kiểm tra tính hợp lệ của mọi hành động.

Server là nguồn chân lý duy nhất.

## 30. Web Companion

Web là giao diện quản lý đầy đủ.

Các màn hình dự kiến:

1. Dashboard Trạm 09.
2. Bản đồ thế giới.
3. Quản lý Scavenger.
4. Quản lý chuyến thám hiểm.
5. Kho vật phẩm.
6. Trang bị Random Stat.
7. Quản lý công trình.
8. Quản lý tài nguyên.
9. Hồ sơ cư dân.
10. Quan hệ và nhóm cư dân.
11. Nhật ký sự kiện.
12. Trung tâm điều tra.
13. Hồ sơ vụ án.
14. Xét xử và quyết định.
15. Quản lý NPC bên ngoài.
16. Bản tin thế giới.
17. Blind Vault.
18. Nhật ký lịch sử Trạm 09.
19. Cấu hình và công cụ Admin.

Web là giao diện chính cho những hoạt động phức tạp như điều tra, quản lý xã hội và ra quyết định nhiều bước.

## 31. ESP32-S3 Radio Terminal

ESP32 không phải nơi chạy game logic.

Nó đóng vai trò bộ đàm cầm tay.

Chức năng:
- Xem tình trạng Trạm 09.
- Nhận thông báo.
- Xem tiến độ chuyến đi.
- Đọc tin ngắn.
- Nhận kỳ ngộ.
- Trả lời lựa chọn.
- Sử dụng vật phẩm.
- Đổi trang bị.
- Xem nhật ký.
- Gửi lệnh nhanh.

Thiết bị sử dụng màn hình ST7789 240×135 và encoder HW-040.

Các nội dung cần ngắn gọn, tối đa khoảng 140 ký tự mỗi trang đối với kỳ ngộ.

Không cố gắng đưa toàn bộ hệ thống xã hội, điều tra và quản lý lên ESP32.

## 32. Phân chia trách nhiệm

| Thành phần | Vai trò |
|---|---|
| VPS | Bộ não và nguồn dữ liệu chân lý |
| Database | Lưu trạng thái, lịch sử, quan hệ và kết quả |
| LLM | Tạo nội dung, hội thoại và biến thể sự kiện trong giới hạn |
| Web | Quản lý và tương tác sâu |
| ESP32 | Bộ đàm, nhận thông báo, ra lệnh nhanh |

---

# PHẦN XII — CÁC NGUYÊN TẮC KỸ THUẬT BẮT BUỘC

## 33. Không để LLM quyết định sự thật của thế giới

LLM không được tự ý:
- Tạo vật phẩm không tồn tại.
- Tạo công trình không được định nghĩa.
- Tạo địa điểm ngoài bản đồ.
- Thay đổi chỉ số trực tiếp.
- Tự ý giết nhân vật.
- Thay đổi trạng thái nhân vật.
- Tạo quan hệ không có cơ sở.
- Bịa lịch sử.
- Tiết lộ thông tin mà nhân vật không biết.

LLM chỉ tạo nội dung diễn giải từ dữ liệu và kết quả đã được Server xác định.

## 34. Server phải quản lý trạng thái có thể kiểm chứng

Các sự kiện quan trọng cần có:
- event_id.
- event_type.
- timestamp.
- participants.
- location.
- preconditions.
- generated_facts.
- choices.
- outcome.
- consequences.
- status.
- seed hoặc thông tin random cần thiết.

Các hành động quan trọng phải được ghi vào lịch sử.

## 35. Trạng thái phải nhất quán

Ví dụ:
- NPC đã chết không thể tiếp tục xuất hiện như người sống.
- Người không chứng kiến không thể tự biết sự kiện.
- Vật phẩm đã mất không tự xuất hiện lại.
- Người bị giam không thể tự do hoạt động.
- Kỳ ngộ đã xử lý không được tạo lại.
- Một lệnh offline không được áp dụng hai lần.
- Kết quả chuyến đi phải nhất quán dù người chơi mở ESP32 hay Web.

## 36. Fallback

Nếu API LLM hoặc RSS lỗi:
- Game vẫn hoạt động.
- Sử dụng mẫu sự kiện và bản tin có sẵn.
- Không để chuyến đi bị kẹt.
- Không để trạng thái thế giới bị hỏng.
- Không bắt buộc phải có AI để thực hiện các luật cơ bản.

---

# PHẦN XIII — NHỮNG VẤN ĐỀ CẦN TIẾP TỤC THIẾT KẾ

Các mục dưới đây là những phần cần nghiên cứu, chưa được coi là luật đã chốt.

## 37. Population System

Cần xác định:
- Trạm 09 ban đầu có bao nhiêu cư dân?
- Những cư dân đầu tiên đến từ đâu?
- Giới hạn dân số phụ thuộc vào công trình nào?
- Cư dân có nhu cầu ăn uống riêng hay dùng chung hệ thống tài nguyên?
- Cách phân công công việc.
- Cách tuyển người mới.
- Cách cư dân rời khỏi trạm.
- Cách quản lý người bị thương và người mất tích.

Không nên mô phỏng từng hành động nhỏ của hàng chục NPC. Ưu tiên nhóm nhỏ nhưng có chiều sâu.

## 38. NPC Simulation

Cần xác định:
- NPC tự hành động theo chu kỳ nào?
- Hệ thống đánh giá mục tiêu cá nhân ra sao?
- NPC có thể hình thành quan hệ mới như thế nào?
- Quan hệ có thể thay đổi theo sự kiện nào?
- Khi nào NPC tự quyết định chống đối?
- NPC có thể tự gây ra sự kiện khi người chơi offline không?
- Cách đảm bảo NPC không hành động trái với lịch sử.

## 39. Social Event System

Cần thiết kế:
- Bộ điều kiện kích hoạt sự kiện.
- Các nhóm sự kiện.
- Mức độ nghiêm trọng.
- Những người liên quan.
- Các lựa chọn.
- Hậu quả tức thời.
- Hậu quả trì hoãn.
- Các sự kiện nối tiếp.

## 40. Crime and Justice System

Cần xác định:
- Cơ chế tạo vụ án.
- Cơ chế điều tra.
- Cách tạo bằng chứng.
- Cách quản lý lời khai thật/giả.
- Cơ chế thẩm vấn.
- Cơ chế xét xử.
- Cơ chế kết án sai.
- Hệ thống giam giữ.
- Phản ứng của cư dân.
- Cách xử lý án mạng.

## 41. Settlement Progression

Cần xác định hướng phát triển dài hạn:
- Giai đoạn sinh tồn.
- Giai đoạn ổn định.
- Giai đoạn hình thành cộng đồng.
- Giai đoạn kết nối các khu định cư.
- Giai đoạn khám phá sự thật về Ngày Tắt Lưới.

Các giai đoạn không nên chỉ là tăng cấp công trình. Chúng phải mở ra những vấn đề xã hội, lựa chọn và khả năng mới.

## 42. Combat System

Tài liệu gốc chưa mô tả đầy đủ chiến đấu.

Cần thiết kế:
- Các loại kẻ thù.
- Cơ chế giao tranh.
- Sát thương.
- Phòng thủ.
- Trang bị.
- Khả năng rút lui.
- Ảnh hưởng nghề nghiệp và affix.
- Điều kiện bị thương hoặc hy sinh.

Ưu tiên hệ thống tự động theo lượt hoặc tính toán trên Server để phù hợp với lối chơi bất đồng bộ.

## 43. Long-term Goals

Cần làm rõ:
- Vì sao Trạm 09 tồn tại?
- Vì sao cần thu thập tài nguyên?
- Vì sao phải mở rộng?
- Mục tiêu cuối cùng của Trạm trưởng là gì?
- Có thể xây dựng liên minh với các khu định cư khác không?
- Có thể khôi phục mạng lưới liên lạc không?
- Bí mật Ngày Tắt Lưới liên quan thế nào đến kết cục thế giới?

---

# PHẦN XIV — YÊU CẦU DÀNH CHO ANTIGRAVITY

Hãy đóng vai trò một kiến trúc sư hệ thống game và chuyên gia Game Design.

Nhiệm vụ là đánh giá toàn bộ thiết kế Tần Số Cuối — Trạm 09.

**Không bắt đầu viết code ngay. Trước tiên hãy kiểm tra tính khả thi và tính nhất quán của thiết kế.**

## A. Kiểm tra logic tổng thể
1. Các hệ thống có liên kết hợp lý không?
2. Có cơ chế nào mâu thuẫn với nhau không?
3. Vai trò Trạm trưởng có đủ rõ ràng không?
4. Vòng lặp sinh tồn có tạo động lực lâu dài không?
5. Xã hội nội bộ có thực sự tạo ra gameplay hay chỉ làm tăng độ phức tạp?

## B. Kiểm tra khả năng mô phỏng
1. Có thể mô phỏng một cộng đồng nhỏ bằng VPS và SQLite không?
2. Nên lưu trạng thái NPC như thế nào?
3. Làm sao để NPC có mục tiêu nhưng không cần mô phỏng liên tục?
4. Làm sao để sự kiện nội bộ phát sinh hợp lý?
5. Làm sao để lịch sử và quan hệ không bị mâu thuẫn?

## C. Kiểm tra random và LLM
1. Đề xuất hệ thống random có giới hạn.
2. Đề xuất cấu trúc event và seed.
3. Phân biệt dữ liệu sự thật và nội dung diễn giải.
4. Kiểm tra cách tạo vụ án và bằng chứng.
5. Ngăn AI tạo thông tin không tồn tại.
6. Đảm bảo kết quả có thể tái dựng và kiểm tra.

## D. Kiểm tra hệ thống lựa chọn và hậu quả
1. Làm sao để mỗi lựa chọn thực sự có đánh đổi?
2. Làm sao tạo hậu quả ngắn hạn và dài hạn?
3. Làm sao để không có một con đường thiện/ác tuyến tính?
4. Làm sao để người chơi có thể thất bại mà thế giới vẫn tiếp tục?
5. Làm sao để NPC tự hành động nhưng không phá hỏng quyền điều hành của người chơi?

## E. Kiểm tra hệ thống xã hội và tư pháp
1. Đề xuất cấu trúc Population System.
2. Đề xuất cấu trúc Relationship System.
3. Đề xuất Social Event System.
4. Đề xuất Crime and Justice System.
5. Đề xuất mô hình điều tra có bằng chứng thật và lời khai có thể sai.
6. Đề xuất cơ chế phản kháng, nổi loạn và thay đổi quyền lực.

## F. Kiểm tra khả năng triển khai
1. Chia hệ thống thành các module độc lập.
2. Đề xuất cấu trúc database.
3. Xác định phần nào cần chạy theo thời gian thực.
4. Xác định phần nào chỉ cần mô phỏng khi có sự kiện.
5. Đánh giá chi phí LLM và cách giảm số lần gọi API.
6. Đề xuất cơ chế fallback.
7. Đảm bảo ESP32 chỉ là client nhẹ, không phải máy chạy logic game.

## G. Đề xuất thứ tự phát triển

Chia thành các giai đoạn có thể kiểm thử độc lập.

Không triển khai tất cả hệ thống cùng lúc.

Ưu tiên:
1. Thế giới và trạng thái cơ bản.
2. Trạm 09 và tài nguyên.
3. Scavenger và chuyến thám hiểm.
4. Vật phẩm và Random Stat.
5. NPC và ký ức.
6. Cư dân nội bộ.
7. Quan hệ và xung đột.
8. Điều tra và tư pháp.
9. Hậu quả dài hạn và các hướng phát triển.
10. Tối ưu ESP32 và Web.

## H. Những điều không được tự ý thay đổi

- Đây là game chơi đơn.
- Người chơi là Trạm trưởng Trạm 09.
- Scavenger là người được phái đi thực địa.
- VPS là bộ não của thế giới.
- ESP32 là bộ đàm cầm tay, không chạy mô phỏng nặng.
- Web là giao diện quản lý đầy đủ.
- Thế giới có trạng thái và lịch sử lâu dài.
- Random phải nằm trong khuôn khổ quy tắc.
- LLM không được tự quyết định sự thật.
- Mỗi lựa chọn quan trọng phải có đánh đổi.
- NPC có quyền tự hành động.
- Người chơi có thể đưa ra quyết định sai.
- Không có con đường thiện/ác mặc định.
- Realchill phải được giữ nguyên: không phạt chết oan vì người chơi bận.

**Kết quả mong muốn từ Antigravity:**

1. Báo cáo các điểm hợp lý và bất hợp lý.
2. Danh sách mâu thuẫn và rủi ro kỹ thuật.
3. Kiến trúc hệ thống đề xuất.
4. Mô hình dữ liệu và quan hệ giữa các module.
5. Đề xuất cơ chế random, NPC, xã hội và tư pháp.
6. Lộ trình phát triển thực tế.
7. Danh sách những quyết định cần người thiết kế xác nhận trước khi triển khai.

Không tự ý biến trò chơi thành RimWorld, game quản lý thuộc địa phức tạp hoặc game clicker thu thập tài nguyên. Mục tiêu là một thế giới sinh tồn có chiều sâu, chơi đơn, bất đồng bộ, có câu chuyện phát sinh từ những quyết định và hậu quả của người chơi.

---

# KẾT LUẬN

Tần Số Cuối — Trạm 09 không đơn thuần là game đưa Scavenger đi nhặt đồ rồi nâng cấp căn cứ.

Đây là trò chơi về việc điều hành một xã hội nhỏ sau tận thế.

Người chơi là Trạm trưởng. Scavenger là những người đối mặt với thế giới bên ngoài. Cư dân là những con người đang cố gắng xây dựng cuộc sống bên trong Trạm 09.

Người chơi có thể cứu người, trừng phạt, tha thứ, hy sinh, kiểm soát hoặc buông bỏ. Nhưng thế giới không đứng yên để chờ người chơi.

Một người có thể trở thành anh hùng, kẻ phản bội hoặc nạn nhân. Một quyết định nhỏ có thể tạo ra một biến cố lớn sau nhiều ngày.

Random tạo ra bất ngờ. Quy tắc giữ cho thế giới hợp lý. Lịch sử tạo ra hậu quả.

**Mục tiêu cuối cùng: Tạo ra một thế giới mà người chơi không biết trước câu chuyện sẽ diễn ra như thế nào, nhưng mọi chuyện đã xảy ra đều có nguyên nhân và có thể truy nguyên.**