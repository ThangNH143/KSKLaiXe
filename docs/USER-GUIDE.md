# Hướng dẫn Sử dụng Webapp GKSK Lái Xe (Dành cho Nhân viên Y tế)

> **Phiên bản**: `1.3` (Phân hệ 1: GKSK Lái xe · Phân hệ 2: Lưu trú CSLT · Phân quyền động RBAC) · **Đối tượng sử dụng**: Nhân viên phòng Kế hoạch Tổng hợp / Khoa Khám sức khỏe lái xe / các Khoa lâm sàng / Quản trị viên tại Cơ sở y tế (CSYT).
>
> **Nguyên tắc làm việc cốt lõi**: Toàn bộ dữ liệu được nạp qua **file Excel** (xuất từ phần mềm HIS hoặc nhập theo file mẫu). Ứng dụng **không có màn hình gõ tay từng giấy**; nếu phát hiện dòng sai dữ liệu hoặc bị Sở từ chối, nhân viên chỉ cần sửa trực tiếp trên file Excel (hoặc file **Excel đối soát 29 cột**) rồi **Import đè lại** — hệ thống sẽ tự động đối chiếu theo cột **`SO`** (Số giấy).

---

## Tổng quan Quy trình 6 Bước

```text
[1. Đăng nhập] ──► [2. Tải mẫu & Import Excel] ──► [3. Kiểm tra 4 Tab Đối soát & Drawer chi tiết]
                                                               │
      ┌────────────────────────────────────────────────────────┘
      ▼
[4. Xuất XML (.xml / .zip)] ──► [5. Đẩy cổng Sở Y tế Đồng Nai] ──► [6. Xuất Excel đối soát 29 cột]
                                                                          │
                                          (Nếu có dòng lỗi/từ chối: Sửa ngay trên file Excel này rồi Import đè lại!)
```

---

## Bước 1 — Đăng nhập vào Hệ thống

1. Mở trình duyệt (Google Chrome hoặc Microsoft Edge) và truy cập địa chỉ nội bộ của cơ sở y tế (ví dụ `https://gksk.noibo.benhvien.local`).
2. Nhập **Tên đăng nhập** và **Mật khẩu** do bộ phận IT cấp, sau đó bấm **Đăng nhập**.
   - Nếu nhập sai mật khẩu quá **10 lần trong 15 phút**, hệ thống sẽ tạm khóa đăng nhập để bảo vệ an toàn.
   - Sau **8 giờ** không thao tác, phiên sẽ tự hết hạn và yêu cầu đăng nhập lại.

![Màn hình Đăng nhập hệ thống GKSK Lái xe](evidence/S13/01-login-page.png)

3. Sau khi đăng nhập thành công, giao diện chính tự động **hiển thị các mục menu & nút thao tác đúng theo quyền RBAC của tài khoản**:
   - **KSK Lái xe** *(hiện khi có quyền `gksk.view` — tích hợp sẵn nút **📥 Import Excel** ngay trên thanh công cụ khi có quyền `gksk.import`)*
   - **Lưu trú (CSLT)** *(hiện khi có quyền `cslt.view`)*
   - Nếu tài khoản vừa tạo **chưa được cấp quyền xem phân hệ nào**, hệ thống sẽ hiển thị màn hình thân thiện **Tài khoản chưa được phân quyền** (vẫn cho phép **Đổi mật khẩu** và **Đăng xuất**).
   - Ở góc trên bên phải:
     - Với **nhân viên nghiệp vụ** (không có quyền quản trị): hiển thị nút **🔑 Đổi mật khẩu** để tự đổi mật khẩu cá nhân (riêng trên trang **Lưu trú (CSLT)**, mọi tài khoản có quyền `cslt.view` đều có nút **🔌 Kiểm tra kết nối HIS & CSLT**).
     - Với **tài khoản có ít nhất 1 quyền quản trị** (`system.*`, `users.manage`, `roles.manage`): hiển thị nút **⚙️ Hệ thống & Tài khoản** và chỉ mở các tab/khối mà tài khoản được phép thao tác:
       - **🔌 Kiểm tra kết nối SYT & DB** *(ẩn/hiện độc lập 3 khối: Chẩn đoán SYT & DB theo `system.check_connection`, Cấu hình nóng CSYT theo `system.config_gksk`, Cấu hình nóng HIS & CSLT theo `system.config_cslt`)*.
       - **👥 Quản trị người dùng** *(theo quyền `users.manage` — quản lý bảng `dbo.gksk_users`, gán nhóm & ghi đè quyền từng tài khoản)*.
       - **🛡️ Nhóm quyền** *(theo quyền `roles.manage` — tạo/sửa/xóa nhóm trên ma trận 17 mã quyền chuẩn)*.
       - **🔑 Đổi mật khẩu của tôi** *(luôn mở cho 100% tài khoản đang hoạt động)*.
   - Ở góc trên bên trái luôn hiển thị **logo & tên nền tảng chung (`Cổng Liên thông Y tế`)**, **Mã CSYT và Tên cơ sở y tế** đang cấu hình, kèm **huy hiệu môi trường** tự đồng bộ theo đúng phân hệ đang mở (`PRODUCTION` / `Kiểm thử` theo `APP_ENV` ở GKSK; `PRODUCTION` / `DEMO` theo `CSLT_ENV` ở Lưu trú CSLT).
   - **Lưu ý quan trọng khi chạy môi trường Thật (`production`)**: Đầu trang sẽ hiển thị **duy nhất 1 thanh cảnh báo màu đỏ nổi bật** tự thích ứng theo đúng phân hệ bạn đang mở (phụ thuộc độc lập biến môi trường riêng: `APP_ENV` cho GKSK Lái xe — Sở Y tế Đồng Nai, `CSLT_ENV` cho Lưu trú CSLT — Bộ Công An, và `<MOD>_ENV` cho các phân hệ mở rộng sau này). Khi phân hệ đang mở ở chế độ `test`/`demo`, thanh cảnh báo đỏ sẽ tự ẩn để tránh nhầm lẫn giữa các phân hệ.

![Giao diện khung ứng dụng ở chế độ Production có banner cảnh báo đỏ](evidence/S13/03-app-shell-prod-banner.png)

---

## Bước 2 — Tải File Excel Mẫu & Chuẩn bị Dữ liệu

1. Mở phân hệ **KSK Lái xe** trên thanh điều hướng (hoặc bấm nút **📥 Import Excel** trên thanh công cụ để mở hộp thoại Import Excel).
2. Bấm nút **Tải file Excel mẫu (`GKSK_mau_nhap_lieu.xlsx`)** ngay ở đầu hộp thoại để tải file chuẩn về máy.

![Trang Import Excel với nút Tải file mẫu và vùng chọn file](evidence/S14/01-import-upload.png)

3. File mẫu gồm 2 trang tính (sheet):
   - **Sheet `GKSK`**: Gồm **23 cột dữ liệu** theo đúng chuẩn BHXH (2 cột `IDBENHVIEN` và `BENHVIEN` được hệ thống tự động điền từ cấu hình CSYT). Toàn bộ các ô đã được định dạng sẵn kiểu **Text (`@`)** để **không bị mất số `0` ở đầu số CCCD** (ví dụ `079000012345`) và không bị sai định dạng ngày.
   - **Sheet `HuongDan`**: Giải thích chi tiết ý nghĩa, quy định bắt buộc, độ dài tối đa và ví dụ mẫu của từng cột.

> **6 cột bắt buộc phải có mặt và có giá trị hợp lệ**:
> `SO` (Số giấy, ≤ 30 ký tự) · `HOTEN` (Họ tên) · `NGAYSINH` (`dd/MM/yyyy`) · `SOCMND_PASSPORT` (Số CCCD/CMND/Hộ chiếu) · `NGAYKETLUAN` (`dd/MM/yyyy`) · `KETLUAN` (`A0-1`, `A0-2` hoặc `A0-3`).

---

## Bước 3 — Import File Excel & Ghi đè Thông minh theo mã `SO`

1. Kéo thả hoặc bấm chọn file `.xlsx` (tối đa **5 MB** và **1.000 dòng** mỗi lần nạp).
2. Hệ thống tự động kiểm tra toàn bộ dữ liệu và đối chiếu mã **`SO`** với CSDL:
   - Nếu file thiếu một trong 6 cột bắt buộc (ví dụ thiếu cột `KETLUAN`), hệ thống sẽ chặn và báo rõ tên cột bị thiếu.

![Thông báo lỗi khi nạp file Excel thiếu cột bắt buộc](evidence/S14/04-import-missing-col-error.png)

   - Với file đúng cấu trúc, màn hình hiển thị **5 thẻ thống kê** và **bảng xem trước từng dòng**:
     - **Dòng hợp lệ (`✅ Hợp lệ` / `⚠️ Có cảnh báo`)**: Mặc định **được tick chọn** để lưu ở trạng thái `Chờ đẩy cổng`.
     - **Dòng lỗi dữ liệu nhưng có mã `SO` (`⛔ Lỗi dữ liệu`)**: Vẫn **mặc định được tick chọn** lưu vào DB ở trạng thái `Lỗi dữ liệu Excel` để đảm bảo **khớp 100% quân số file Excel** khi đối soát (hệ thống sẽ khóa nút Đẩy cổng cho tới khi sửa xong).
     - **Dòng trống `SO` hoặc `SO` dài quá 30 ký tự**: Bị khóa checkbox, cần bổ sung mã `SO` trên Excel.

![Bảng xem trước khi nạp file Excel có cả dòng hợp lệ và dòng lỗi](evidence/S14/02-import-preview-mixed.png)

3. **Cơ chế Ghi đè thông minh khi Import lại file Excel trùng mã `SO`**:
   - **`Ghi đè bản cũ`**: Giấy trong DB đang ở trạng thái chưa đẩy / lỗi / bị Sở từ chối → **tự động tick chọn** để cập nhật bản sửa mới.
   - **`Đã đẩy - Không đổi`**: Giấy đã đẩy thành công lên Sở và dữ liệu không thay đổi → **tự động bỏ chọn** để không gửi lại thừa.
   - **`Đã đẩy - Có sửa`**: Giấy đã đẩy thành công nhưng file Excel có thay đổi thông tin → **tự động bỏ chọn** kèm cảnh báo vàng (`LOCAL_SO_ACCEPTED_MODIFIED`). Nếu thực sự muốn cập nhật đè lên Hệ thống Sở, nhân viên chủ động tick chọn và xác nhận trên hộp thoại.

![Bảng xem trước ghi đè thông minh khi Import lại file Excel trùng mã SO](evidence/S14/03-import-preview-smart-overwrite.png)

4. Bấm nút **Lưu vào Danh sách đối soát** → hộp thoại Import tự đóng và màn hình **KSK Lái xe** tự động lọc sẵn theo đợt import vừa tạo.

---

## Bước 4 — Kiểm tra 4 Tab Đối soát & Xem Chi tiết (Ngăn trượt Drawer)

Trên màn hình **KSK Lái xe (Danh sách & Đối soát)**, 4 thẻ thống kê và 4 Tab lọc nhanh giúp theo dõi ngay quân số:
- **Tất cả**: Toàn bộ giấy đã import có mã `SO`.
- **Chưa đẩy (Sẵn sàng)**: Giấy hợp lệ (`🟦 Chờ đẩy cổng`), sẵn sàng xuất XML và đẩy lên Sở.
- **Đã đẩy thành công**: Giấy đã được Hệ thống Sở tiếp nhận (`✅ Đã đẩy thành công`).
- **Cần xử lý**: Gồm 3 bộ lọc con rõ ràng: `⛔ Lỗi dữ liệu Excel`, `⛔ Cổng Sở từ chối`, và `⚠️ Lỗi mạng / Cấu hình`.

![Toàn cảnh màn hình Danh sách & Đối soát với 4 tab và bộ lọc](evidence/S15/01-reconcile-tab-all.png)

Bạn có thể lọc theo **Đợt import (file Excel)**, khoảng ngày hoặc tìm kiếm nhanh theo `SO`, `HOTEN`, `SOCMND_PASSPORT`.

![Lọc đối soát theo Đợt import Excel và tìm kiếm nhanh](evidence/S15/04-batch-filter-and-search.png)

### Xem chi tiết 1 giấy bằng Ngăn trượt (Drawer) bên phải
Bấm trực tiếp vào **Số giấy (`SO`)** hoặc nút **Chi tiết** trên dòng để mở Ngăn trượt bên phải (giữ nguyên bộ lọc và vị trí cuộn của bảng):

- **Tab 1 — Thông tin giấy (25 trường chỉ đọc)**:
  - Hiển thị danh sách lỗi/cảnh báo bằng tiếng Việt dễ hiểu.
  - Tách riêng nhóm **🔒 4 trường thông tin y tế nhạy cảm** (`NONGDOCON`, `MATUY`, `LYDO`, `TINHTRANGBENH`) — 4 trường này được ẩn hoàn toàn trên bảng danh sách chung để bảo mật thông tin bệnh nhân.

![Ngăn trượt Drawer Tab 1 hiển thị đủ 25 trường và nhóm riêng 4 trường nhạy cảm](evidence/S16/02-drawer-tab-25-fields.png)

- **Tab 2 — Xem trước XML**:
  - Xem toàn bộ mã nguồn XML chuẩn 25 thẻ theo thứ tự BHXH, bấm **Sao chép XML** hoặc **Tải `<SO>.xml`** lẻ.

![Ngăn trượt Drawer Tab 2 xem trước mã nguồn XML và tải lẻ](evidence/S16/03-drawer-tab-xml-preview.png)

- **Tab 3 — Lịch sử đẩy cổng**:
  - Xem đầy đủ `msg_id`, số lần thử, thời gian gửi (giờ Việt Nam `UTC+7`), `server_submission_id`, `server_certificate_id`, mã lỗi/cảnh báo từ Sở và nút **🔍 Tra lại trạng thái** trực tiếp trên Hệ thống Sở.

![Ngăn trượt Drawer Tab 3 lịch sử đẩy cổng và tra lại trạng thái](evidence/S16/04-drawer-tab-submission-history.png)

---

## Bước 5 — Xuất XML (`.xml` lẻ / `.zip` hàng loạt) & Đẩy cổng Sở Y tế

### 5.1 Xuất file XML
- **Xuất lẻ**: Bấm nút **XML** trên từng dòng hợp lệ (hoặc trong Tab 2 của Drawer) để tải file `<SO>.xml`.
- **Xuất hàng loạt (`.zip`)**: Tick chọn nhiều giấy hợp lệ → bấm **📦 Tải XML (.zip)** để tải về 1 file nén `GKSK_XML_<YYYYMMDD_HHmmss>.zip` chứa toàn bộ các file `<SO>.xml`.

### 5.2 Đẩy cổng Sở Y tế Đồng Nai
1. **Đẩy lẻ 1 giấy**: Bấm nút **Đẩy cổng** ngay trên dòng giấy ở trạng thái `Chờ đẩy cổng`.
2. **Đẩy hàng loạt**: Tick chọn các giấy cần đẩy → bấm **🚀 Đẩy cổng các giấy đã chọn**.
3. Hộp thoại xác nhận sẽ hiện ra (ở môi trường `production` bắt buộc tick xác nhận gửi lên cổng thật). Sau khi xác nhận, **thanh tiến độ** cập nhật trực tiếp mỗi giây số giấy đã xử lý, thành công, bị Sở từ chối hoặc lỗi mạng.

![Hộp thoại xác nhận và thanh tiến độ đẩy cổng hàng loạt](evidence/S16/01-batch-send-confirm-and-progress.png)

> **Giải thích cảnh báo `GKSK_UNSIGNED`**: Khi giấy được đẩy thành công (`✅ Đã đẩy thành công`) và có dòng thông tin `GKSK_UNSIGNED` (*Giấy chưa có chữ ký số*), đây là **kết quả bình thường** ở phiên bản v1 — giấy đã được Hệ thống Sở tiếp nhận và lưu thành công.

![Tab Đã đẩy thành công hiển thị mã ID Sở và cảnh báo thông tin GKSK_UNSIGNED](evidence/S15/02-reconcile-tab-accepted.png)

### 5.3 Xử lý khi gặp Lỗi mạng tạm thời (Gửi lại giữ nguyên `msg_id`)
Nếu mạng chập chờn hoặc máy chủ Sở tạm thời gián đoạn, giấy sẽ chuyển sang tab **Cần xử lý** với trạng thái `⚠️ Lỗi mạng / Cấu hình` và hiện nút **🔄 Gửi lại**:
- Khi mạng ổn định trở lại, chỉ cần bấm **🔄 Gửi lại**. Hệ thống tự động kiểm tra trạng thái trên Sở trước rồi gửi lại với **đúng `msg_id` ban đầu** để đảm bảo **không bao giờ bị trùng giấy**.

![Minh họa gửi lại sau lỗi mạng thành công giữ nguyên msg_id](evidence/S16/05-retry-same-msgid.png)

---

## Bước 6 — Xuất File Excel Đối soát 29 Cột & Sửa lỗi Nhanh

1. Trên màn hình **Danh sách & Đối soát**, chọn bộ lọc mong muốn (ví dụ theo Đợt import hoặc tab **Cần xử lý**) rồi bấm nút **📊 Xuất Excel đối soát (29 cột)**.

![Tab Cần xử lý liệt kê rõ các dòng lỗi dữ liệu Excel, Sở từ chối và lỗi mạng](evidence/S15/03-reconcile-tab-attention.png)

2. File tải về (`GKSK_doi_soat_<YYYYMMDD_HHmmss>.xlsx`) gồm:
   - **23 cột dữ liệu gốc** (đúng thứ tự và định dạng Text như file mẫu).
   - **6 cột đối soát ở cuối**: `TRANG_THAI_DOI_SOAT`, `DOT_IMPORT`, `THOI_GIAN_DAY`, `MSG_ID`, `CERTIFICATE_ID_SO`, `CHI_TIET_LOI_CANH_BAO`.
3. **Cách sửa lỗi nhanh nhất**:
   - Mở trực tiếp file Excel đối soát 29 cột vừa tải.
   - Lọc các dòng có lỗi ở cột `TRANG_THAI_DOI_SOAT` / `CHI_TIET_LOI_CANH_BAO`, sửa lại dữ liệu sai ngay trên các cột gốc (ví dụ sửa `NGAYSINH` sai) rồi lưu file (**không cần xóa 6 cột đối soát ở cuối**).
   - Ngay trên màn hình **KSK Lái xe**, bấm nút **📥 Import Excel** và nạp lại chính file Excel đối soát này vào hộp thoại: hệ thống tự động bỏ qua 6 cột đối soát, tự bỏ chọn các giấy đã đẩy thành công, và **chỉ tự động tick chọn các dòng bạn vừa sửa** để lưu đè và đẩy cổng tiếp!

---

## Xử lý Nhanh Một số Tình huống Thường gặp

| Tình huống | Cách xử lý |
|---|---|
| Số CCCD bị mất số `0` ở đầu sau khi mở Excel | Luôn dùng file mẫu tải từ ứng dụng (đã đặt định dạng Text `@`). Nếu nhập trong Excel thường, đặt định dạng cột `SOCMND_PASSPORT` là **Text** hoặc thêm dấu nháy đơn `'` trước số CCCD. |
| Cảnh báo `LOCAL_FIELD_OVER_SPEC` / `GKSK_FIELD_TOO_LONG` | Giá trị dài hơn quy định độ dài BHXH (ví dụ `NOICAP` > 30 ký tự). Cảnh báo này **không chặn gửi** — Hệ thống Sở vẫn tiếp nhận nguyên vẹn, nhưng nên rút gọn cho chuẩn dữ liệu BHXH. |
| Lỗi `GKSK_FACILITY_MISMATCH` | Mã `IDBENHVIEN` trong file Excel khác mã CSYT cấu hình trên server. Xóa cột `IDBENHVIEN` trong file Excel (để hệ thống tự điền) rồi Import đè lại. |
| Giấy bị kẹt sau khi máy chủ mất điện đột ngột | Khi máy chủ khởi động lại, hệ thống tự động chuyển giấy đang gửi dở về `⚠️ Lỗi mạng / Cấu hình`. Chỉ cần vào tab **Cần xử lý** bấm **🔄 Gửi lại**. |

---

## Phần II — Hướng dẫn Sử dụng Phân hệ Khai báo Lưu trú & Tạm trú (`Lưu trú (CSLT)`)

Phân hệ **Lưu trú (CSLT)** giúp nhân viên các Khoa lâm sàng / Phòng Kế hoạch Tổng hợp lấy danh sách bệnh nhân lưu trú từ phần mềm HIS (hoặc file Excel), lưu trữ bền vững để tìm kiếm/đối soát trên phần mềm mà **không bị lấy trùng lại**, và đẩy trực tiếp lên **Cổng Khai báo Tạm trú & Thông báo Lưu trú Bộ Công An (CSLT v1.5)**.

### 1. Kiểm tra Kết nối & Đăng nhập Tài khoản CSLT Cá nhân
1. Bấm vào mục **Lưu trú (CSLT)** trên thanh điều hướng. Quan sát huy hiệu môi trường ở đầu khung kết nối: **`[DEMO]`** (màu vàng — thử nghiệm, **hệ thống chặn cứng không cho gửi dữ liệu bệnh nhân thật**, chỉ nhận dữ liệu giả `TESTBA*` / `TEST*`, đồng thời ẩn banner đỏ đầu trang) hoặc **`[PRODUCTION]`** (màu đỏ — gửi thật lên Bộ Công An, hiển thị **duy nhất 1 banner đỏ cảnh báo CSLT trên đầu trang** & bắt buộc tick xác nhận gửi thật phụ thuộc độc lập vào `CSLT_ENV`).
2. Bấm nút **🔌 Kiểm tra kết nối HIS & CSLT** (dành cho **mọi nhân viên**): hệ thống tự động kiểm tra thông mạng tới CSDL MSSQL (`gksk_cslt_*`), máy chủ dữ liệu HIS, Cổng Bộ Công An và tình trạng phiên tài khoản CSLT của bạn.
3. Bấm **Đăng nhập CSLT** → nhập **Tên đăng nhập** và **Mật khẩu** tài khoản Cơ sở lưu trú do Công an cấp cho đơn vị/nhân viên:
   - Mật khẩu chỉ dùng một lần để lấy phiên làm việc trên RAM máy chủ (tuyệt đối không lưu mật khẩu).
   - Khi kết nối thành công, thanh trạng thái hiển thị **Mã CSLT** và xác nhận quyền khai báo (`kbtt:create-3th`). Khi bạn bấm **Đăng xuất** khỏi phần mềm, phiên CSLT cũng tự động được thu hồi an toàn.

### 2. Lấy HSBA từ HIS hoặc Import Excel ("Tránh lấy lại")
1. Bấm nút **📥 Lấy dữ liệu HSBA (HIS / Excel)**:
   - **Tab Kéo từ HIS**: Chọn **Từ ngày**, **Đến ngày**, **Khoa/Phòng** (có thể chọn **`Tất cả khoa (Toàn viện)`** để lấy toàn viện trong 1 lần gọi) và **Quốc tịch** (`Việt Nam` hoặc `Nước ngoài`) → bấm **Lấy & Đối chiếu dữ liệu**.
   - **Tab Import Excel**: Tải lên file `.xlsx` theo **Mẫu Cổng BCA** (`tblt_vn_import` / `tblt_nn_import`) hoặc **Mẫu Excel Đối soát** đã sửa lỗi.
2. Trên bảng **Xem trước đối chiếu**:
   - **🆕 HSBA mới**: Mặc định **tự động được tích chọn** để lưu vào phần mềm.
   - **⏭️ Đã lấy trước đó / 🔒 Đã đẩy cổng**: Mặc định **bỏ chọn** để tránh lấy lại các Số bệnh án đã có trên phần mềm. Nếu HIS vừa cập nhật bổ sung thông tin cho các hồ sơ chưa đẩy, bạn có thể bấm nút **Chọn hồ sơ chưa đẩy có cập nhật** để ghi đè nhanh (**mặc định giữ nguyên các trường bạn đã sửa tay trong Drawer**, không bị giá trị rỗng từ HIS xóa đè; có checkbox *"Ghi đè toàn bộ theo nguồn"* nếu muốn reset về nguyên bản HIS).
3. Bấm **Lưu vào Danh sách Lưu trú** để lưu bền vững vào CSDL.

### 3. Tìm kiếm, Đặt Ngày Đi Dự Kiến Hàng Loạt, Chỉnh sửa Nhanh & Xác nhận Thủ công
- Mở trang **Lưu trú (CSLT)** là xem và tìm kiếm được ngay các HSBA đã lưu theo **6 tab trạng thái** (`Tất cả`, `Chưa đẩy`, `Đã khai báo`, `Cần xử lý`, `Đã trả sớm`, `Đã gia hạn`), lọc theo Quốc tịch (`Việt Nam` / `Nước ngoài`), Khoa/Phòng, khoảng ngày đến, đợt lấy dữ liệu và ô tìm kiếm (`Số bệnh án`, `Họ tên`, `Số giấy tờ`).
- **Đặt ngày đi dự kiến hàng loạt**: Vì bệnh nhân đang điều trị thường chưa có ngày ra viện (hệ thống không tự bịa ngày lúc kéo từ HIS), bạn có thể tích chọn nhiều hồ sơ chưa đẩy đang trống ngày đi rồi bấm **📅 Đặt ngày đi dự kiến hàng loạt** (chọn *"Ngày đến + N ngày"* hoặc chọn 1 ngày cụ thể).
- **Hồ sơ quá hạn khai báo API** (*Ngày đến trước hôm qua theo giờ VN*): bị gắn cảnh báo chặn đẩy API 4/5; bạn vẫn có thể Xuất Excel hoặc bấm **Xác nhận đã có trên cổng** nếu đã nộp trực tiếp trên cổng web BCA.
- Bấm vào dòng HSBA để mở **Ngăn trượt (Drawer) Chi tiết**:
  - Với hồ sơ **Chưa đẩy / Lỗi dữ liệu / Đẩy lỗi**: cho phép **chỉnh sửa nhanh ngay trong Drawer** các trường bị thiếu/sai từ HIS (ví dụ điền *Ngày giờ đi dự kiến*, bổ sung *Thời hạn tạm trú tại VN* cho khách nước ngoài, sửa *Số CCCD* hoặc chọn lại *Tỉnh/TP — Phường/Xã*) rồi bấm **Lưu thay đổi**, hoặc **xóa cục bộ** nếu lấy nhầm. *(Hồ sơ đã đẩy thành công `Đã khai báo` / `Đã trả sớm` / `Đã gia hạn` được khóa sửa và khóa xóa để bảo toàn lịch sử đối soát & phục vụ `TS`/`GH`.)*
  - Nếu hồ sơ trước đó đã nộp bằng file Excel ngoài cổng web BCA (khi đẩy API cổng báo lỗi `400` *"đang tạm trú / chưa checkout / trùng thời gian"*), bạn có thể bấm nút **✅ Xác nhận đã có trên cổng** trong Drawer và ghi rõ lý do để đồng bộ trạng thái về `Đã khai báo`.

### 4. Quy trình Đẩy Cổng 2 Bước An Toàn (`Khai báo` · `Trả sớm TS` · `Gia hạn GH`)
1. Tích chọn các HSBA trên bảng (có nút **Chọn chưa đẩy / lỗi** tiện lợi).
2. Bấm một trong 3 hành động:
   - **🚀 Khai báo lưu trú** (gửi API 5 cho công dân VN / API 4 cho người nước ngoài).
   - **🚪 Trả sớm (`TS`)** *(CHỈ áp dụng cho hồ sơ đang ở trạng thái **Đã khai báo** hoặc **Đã gia hạn**; nếu từng nộp Excel ngoài cổng thì bấm **Xác nhận đã có trên cổng** trước)*.
   - **📅 Gia hạn (`GH`)** *(CHỈ áp dụng cho hồ sơ **Đã khai báo** / **Đã gia hạn** và chọn **cùng 1 loại quốc tịch** VN hoặc NNN mỗi lần; chọn *Ngày giờ gia hạn đến* lớn hơn ngày đi hiện tại — khách VN tối đa **30 ngày dương lịch kể từ ngày đến**; khách NNN bắt buộc nhập *Thời hạn tạm trú tại VN* nếu hồ sơ cũ chưa có, và phải `>= hôm nay` & `>= hạn cũ`; sau khi gia hạn thành công ngày đi mới được cập nhật đồng bộ trên danh sách & file Excel)*.
3. **Bước 1 (Kiểm tra trước khi gửi — Dry-run)**: Hệ thống tự kiểm tra toàn bộ quy tắc Bộ Công An (loại giấy tờ 1..8, độ dài CCCD 12 số, ngày đến phải là hôm nay hoặc hôm qua theo giờ VN, bắt buộc Số phòng/Khoa, luật gia hạn, chống trùng giấy tờ trong lô) và báo rõ số hồ sơ hợp lệ / số hồ sơ lỗi.
4. **Bước 2 (Xác nhận gửi thật)**: Khi ở môi trường **`[PRODUCTION]`**, bắt buộc tick ô xác nhận gửi thật lên cổng Bộ Công An trước khi bấm **Xác nhận gửi N HSBA** → hệ thống chia lô gửi lên cổng BCA (nếu trong lô có 1 hồ sơ bị cổng từ chối `400`, hệ thống tự động tách gửi lẻ để các hồ sơ hợp lệ còn lại vẫn lên cổng thành công) và cập nhật huy hiệu trạng thái ngay trên bảng.

### 5. Hai Chế độ Xuất File Excel
- **📄 Xuất mẫu Cổng BCA**: Tải file `tblt_vn_import_<từ>_<đến>.xlsx` (19 cột, 4 sheet) hoặc `tblt_nn_import_<từ>_<đến>.xlsx` (12 cột, 2 sheet) giữ nguyên 100% cấu trúc biểu mẫu Bộ Công An (không chứa `Số bệnh án` và `Trạng thái cổng`) để upload dự phòng trực tiếp lên cổng web BCA khi cần.
- **📊 Xuất Excel Đối soát**: Tải file đối soát nội bộ có đầy đủ `SO_BENH_AN`, ngày giờ đến/đi gốc `HH:mm:ss`, trạng thái đẩy cổng, người thao tác và chi tiết phản hồi/lỗi (có thể sửa lỗi trực tiếp trên file này rồi Import ngược lại).

---

## Phần III — Hướng dẫn Quản trị Nhóm quyền & Phân quyền Chi tiết từng Tài khoản (RBAC v1.3)

Phiên bản `1.3` thay thế hoàn toàn cơ chế cố định danh sách quản trị viên bằng hệ thống **Phân quyền động RBAC** lưu bền vững trên MSSQL (`gksk_roles`, `gksk_role_permissions`, `gksk_user_roles`, `gksk_user_permissions`) với **17 mã quyền chuẩn** và hiệu lực **tức thì (Realtime)**.

### 1. Danh mục 17 Mã quyền chuẩn & 5 Nhóm mặc định

| Phân hệ / Khối | Mã quyền | Mô tả ngắn |
|---|---|---|
| **GKSK Lái xe (5)** | `gksk.view`, `gksk.import`, `gksk.export`, `gksk.send`, `gksk.delete` | Xem danh sách/chi tiết/XML · Import Excel · Xuất XML/ZIP/Excel · Đẩy cổng & tra trạng thái · Xóa cục bộ |
| **Lưu trú CSLT (7)** | `cslt.view`, `cslt.sync`, `cslt.edit`, `cslt.submit`, `cslt.manual_confirm`, `cslt.export`, `cslt.delete` | Xem HSBA & kiểm tra kết nối · Kéo HIS/Excel · Sửa nhanh & đặt ngày đi · Đẩy cổng BCA (Mới/TS/GH) · Xác nhận thủ công · Xuất Excel · Xóa cục bộ |
| **Hệ thống & Quản trị (5)** | `system.check_connection`, `system.config_gksk`, `system.config_cslt`, `users.manage`, `roles.manage` | Chẩn đoán SYT & DB · Cấu hình nóng CSYT · Cấu hình nóng HIS/CSLT · Quản trị user & phân quyền · Quản trị nhóm quyền |

> **Quy tắc phụ thuộc quyền nền (`*.view`)**: Mọi quyền nghiệp vụ khác của GKSK đều bắt buộc đi kèm `gksk.view`; mọi quyền nghiệp vụ khác của CSLT đều bắt buộc đi kèm `cslt.view`. Trên ma trận phân quyền, khi tick một quyền nghiệp vụ hệ thống sẽ **tự động tick kèm quyền xem nền**, và khi bỏ chọn quyền xem nền sẽ tự động bỏ các quyền phụ thuộc.

**5 nhóm quyền mặc định được khởi tạo sẵn**:
- **`super_admin` (Quản trị hệ thống)**: Nhóm khóa cứng (`🔒 Hệ thống`), luôn có đủ **17/17 quyền**, không thể xóa/sửa mã và **cấm gắn ghi đè cá nhân**.
- **`staff_all` (Nhân viên nghiệp vụ GKSK + CSLT)**: Đủ **12 quyền nghiệp vụ** (5 GKSK + 7 CSLT).
- **`gksk_staff` (Nhân viên GKSK Lái xe)**: **5 quyền GKSK**.
- **`cslt_staff` (Nhân viên Lưu trú CSLT)**: **7 quyền CSLT**.
- **`viewer` (Chỉ xem & Xuất đối soát)**: **4 quyền** (`gksk.view`, `gksk.export`, `cslt.view`, `cslt.export`).

### 2. Quản lý Nhóm quyền (Tab `🛡️ Nhóm quyền` — quyền `roles.manage`)
1. Mở nút **⚙️ Hệ thống & Tài khoản** → chọn tab **🛡️ Nhóm quyền**.
2. Xem danh sách toàn bộ nhóm quyền kèm huy hiệu `🔒 Hệ thống` (với `super_admin`), số quyền (`X/17 quyền`) và số tài khoản thành viên.

![Tab Quản trị Nhóm quyền hiển thị ma trận 17 quyền 3 khối](evidence/RBAC-S3/01-roles-admin-tab.png)

3. Bấm **➕ Tạo nhóm quyền mới** (hoặc **✏️ Sửa** trên nhóm tùy chỉnh):
   - Nhập **Mã nhóm** (chỉ gồm `a-z`, `0-9`, `_`, 2–64 ký tự), **Tên nhóm hiển thị** và **Mô tả**.
   - Tick chọn quyền trên ma trận 3 khối → bấm **💾 Tạo nhóm quyền** / **💾 Lưu thay đổi nhóm**.

![Tạo nhóm quyền tùy chỉnh mới gksk_audit thành công](evidence/RBAC-S3/02-create-custom-role.png)

4. Khi **Xóa nhóm quyền**: hệ thống yêu cầu xác nhận trực tiếp trên giao diện (không dùng popup trình duyệt). Nếu nhóm vẫn còn thành viên trực thuộc, hệ thống chặn xóa (`409 ROLE_IN_USE`) và nhắc gỡ thành viên trước.

### 3. Quản trị Tài khoản & Phân quyền Chi tiết từng User (Tab `👥 Quản trị người dùng` — quyền `users.manage`)
1. Mở tab **👥 Quản trị người dùng** để tạo mới tài khoản (có thể chọn sẵn nhóm quyền ban đầu; **tài khoản tạo mới chưa chọn nhóm sẽ có 0 quyền mặc định**), đặt lại mật khẩu, hoặc khóa/mở khóa tài khoản (khóa có hiệu lực **ngay lập tức** với phiên đang đăng nhập).
2. Tài khoản dự phòng cấu hình trong `.env` (`APP_LOGIN_USER`) luôn mang huy hiệu **`super_admin (tài khoản dự phòng .env)`**, có đủ 17/17 quyền và khóa mọi thao tác gỡ quyền qua giao diện.

![Tab Quản trị người dùng hiển thị nhóm quyền và huy hiệu tài khoản dự phòng .env](evidence/RBAC-S3/03-users-list-with-roles.png)

3. Bấm **🛡️ Phân quyền** trên từng dòng để mở hộp thoại **Phân quyền chi tiết**:
   - **Mục 1 — Nhóm quyền trực thuộc**: Có thể tích chọn **nhiều nhóm** cùng lúc.
   - **Mục 2 — Ghi đè quyền cá nhân (3 trạng thái)**: Chọn **Theo nhóm** / **`+ Allow`** (cấp thêm quyền ngoài nhóm) / **`⛔ Deny`** (chặn bớt quyền dù nhóm có cấp).
     - Thứ tự ưu tiên cố định: **`Chặn cá nhân (Deny) > Cho phép cá nhân (Allow) > Nhóm quyền`**.
     - Tài khoản thuộc `super_admin` luôn khóa/ẩn phần ghi đè kèm ghi chú (`SUPER_ADMIN_OVERRIDES_NOT_ALLOWED`).
   - **Mục 3 — Xem trước Quyền hiệu lực cuối cùng**: Hiển thị trực tiếp tổng số `N/17 quyền` kèm nhãn nguồn (`Từ nhóm`, `+ Allow`, `Chặn (Deny)`).

![Hộp thoại Phân quyền chi tiết từng User với nhiều nhóm, ghi đè Allow/Deny và xem trước quyền hiệu lực](evidence/RBAC-S3/04-user-permissions-override.png)

### 4. Trải nghiệm Giao diện Theo Đúng Quyền Thực tế
- **Nhân viên chỉ có `gksk.view`**: Thanh menu chỉ hiện **Danh sách & Đối soát** (ẩn `Import Excel` & `Lưu trú (CSLT)`); ẩn các nút Đẩy cổng, Xuất XML/ZIP/Excel, Xóa; truy cập tay `/cslt` tự động chuyển về `/`. Khi mở Drawer Tab 2 vẫn **xem & sao chép được XML** nhưng ẩn nút Tải `<SO>.xml`.

![Giao diện nhân viên chỉ có quyền gksk.view — xem & sao chép XML nhưng ẩn nút tải file](evidence/RBAC-S3/05-restricted-staff-gksk-view-only.png)

- **Tài khoản mới (0 quyền)**: Hiển thị màn hình **Tài khoản chưa được phân quyền** thân thiện, ẩn toàn bộ menu nghiệp vụ nhưng vẫn cho phép **Đổi mật khẩu** và **Đăng xuất**.

![Màn hình thông báo thân thiện cho tài khoản chưa được phân quyền](evidence/RBAC-S3/06-no-permission-user-page.png)

- **Chống tự khóa & Chống leo thang đặc quyền**:
  - Quản trị viên phụ (ví dụ chỉ có `users.manage`) chỉ thấy các tab được phép (**Quản trị người dùng** & **Đổi mật khẩu của tôi**), không thấy tab Kết nối/Cấu hình nóng/Nhóm quyền; các tài khoản `super_admin` hoặc tài khoản có quyền cao hơn đều bị **khóa nút thao tác** trên giao diện và chặn cứng ở máy chủ (`403 PRIVILEGE_ESCALATION_DENIED`).
  - Không thể tự khóa chính mình (`400 CANNOT_DISABLE_SELF`), tự gỡ quyền quản trị của chính mình (`400 CANNOT_REVOKE_OWN_ADMIN`), hoặc khóa/gỡ `super_admin` hoạt động cuối cùng (`400 LAST_SUPER_ADMIN_PROTECTED`).

![Giao diện Quản trị viên phụ tuân thủ chống leo thang đặc quyền](evidence/RBAC-S3/07-sub-admin-anti-escalation.png)

### 5. Lệnh CLI Cứu hộ Khẩn cấp
Trong trường hợp khẩn cấp trên máy chủ, bộ phận IT có thể tạo mới hoặc khôi phục quyền `super_admin` (17/17 quyền, xóa ghi đè cá nhân) cho một tài khoản bằng lệnh:
```bash
npm run user:set -- <username> <mat_khau_moi> "<Ho ten>" --super-admin
```
Thay đổi có hiệu lực ngay khi tài khoản đăng nhập lại (hoặc tối đa sau 30 giây đối với phiên đang mở).
