# CSLT-SPEC.md — Đặc Tả Kỹ Thuật Phân Hệ Khai Báo Lưu Trú & Tạm Trú (CSLT Bộ Công An v1.5)

> Tài liệu hợp đồng kỹ thuật cho **Phân hệ 2 — Khai báo Lưu trú & Tạm trú (CSLT)** trong webapp **GKSKLaiXe**.
> Nguồn đối chiếu nghiệp vụ bắt buộc (đã lưu trong repo):
> - Tài liệu API gốc: [`docs/reference/huong_dan_tich_hop_api_cslt_v1_3_v1_5.md`](file:///g:/KSKLaiXe/docs/reference/huong_dan_tich_hop_api_cslt_v1_3_v1_5.md)
> - Mẫu JSON HIS ẩn danh: [`docs/reference/his_soluutru_sample.json`](file:///g:/KSKLaiXe/docs/reference/his_soluutru_sample.json)
> - 2 biểu mẫu gốc Bộ Công An: [`server/assets/cslt-templates/tblt_vn_import.xlsx`](file:///g:/KSKLaiXe/server/assets/cslt-templates/tblt_vn_import.xlsx) và [`server/assets/cslt-templates/tblt_nn_import.xlsx`](file:///g:/KSKLaiXe/server/assets/cslt-templates/tblt_nn_import.xlsx)

---

## 1. Tổng Quan Nghiệp Vụ & Nguyên Tắc Cốt Lõi

Phân hệ **Lưu trú (CSLT)** (`/cslt`) vận hành song song và **cô lập hoàn toàn** với Phân hệ 1 (**GKSK Lái xe — Sở Y tế Đồng Nai**), dùng chung tài khoản đăng nhập nội bộ (`dbo.gksk_users`) và cơ sở dữ liệu MSSQL (`dbo.gksk_cslt_*`):

1. **Lưu bền vững & Tìm kiếm lại HSBA trên phần mềm (Tránh lấy lại):**
   - Mở màn hình `/cslt` là xem, lọc và tìm kiếm trực tiếp trên danh sách Hồ sơ bệnh án (HSBA) đã lưu trong MSSQL (`dbo.gksk_cslt_cases`) mà **không cần gọi lại máy chủ HIS/C#**.
   - Khi kéo dữ liệu từ API HIS/C# (`/api/baocaobv/soluutru`) hoặc Import file Excel, hệ thống đối chiếu từng hồ sơ theo khóa định danh `(cslt_env, record_key)` ở bước **Xem trước (Preview)**: mặc định **chỉ tích chọn lưu các HSBA mới (`new`)** và bỏ qua các HSBA đã từng lấy trước đó để tránh lấy lại trùng lặp.
   - Khi cập nhật lại hồ sơ chưa đẩy đã được nhân viên sửa tay (`manual_edited = true`), áp dụng **luật gộp bảo toàn (Non-empty Merge)** — tuyệt đối không dùng giá trị rỗng từ nguồn để xóa đè dữ liệu nhân viên đã bổ sung.
2. **Quản lý vòng đời đẩy cổng CSLT Bộ Công An (13 API v1.5):**
   - Tách biệt hoàn toàn dữ liệu và trạng thái giữa hai môi trường **`demo`** (`https://api-kbtt.ai-vlab.com`) và **`production`** (`https://api-tbltkbtt.bocongan.gov.vn`).
   - **Cấm gửi dữ liệu bệnh nhân thật lên môi trường `demo`** (backend chặn cứng `dryRun = false` khi `CSLT_ENV = demo` đối với mọi bản ghi không phải dữ liệu giả `TESTBA*` / `TEST*`).
   - Banner cảnh báo đỏ và hộp tick xác nhận gửi thật trên `/cslt` **phụ thuộc độc lập vào `CSLT_ENV === 'production'`** (KHÔNG phụ thuộc `APP_ENV` của GKSK).
   - Theo dõi **7 trạng thái** của từng HSBA: `invalid` (*Lỗi dữ liệu*), `unsent` (*Chưa đẩy*), `sending` (*Đang gửi cổng*), `sent` (*Đã khai báo*), `failed` (*Đẩy lỗi*), `checked_out` (*Đã trả sớm `TS`*), `extended` (*Đã gia hạn `GH`*).
   - **Trả sớm (`TS`) và Gia hạn (`GH`)** **CHỈ** được phép thực hiện trên hồ sơ có trạng thái **`sent` hoặc `extended`**. Hồ sơ đã nộp bằng file Excel ngoài cổng trước đó (đang `unsent` hoặc `failed`) phải bấm **Xác nhận đã có trên cổng (`manual_confirm`)** trước.
   - Hỗ trợ **Chỉnh sửa nhanh trong Drawer chi tiết** đối với HSBA chưa đẩy thành công (`invalid | unsent | failed`), kèm nút **Đặt ngày đi dự kiến hàng loạt** khi bệnh nhân đang nằm viện chưa có `DenNgay`.
3. **Cô lập tuyệt đối định danh nội bộ (`SoBenhAn`) và trạng thái (`PortalStatus`):**
   - Mã **`SoBenhAn`** và **`Trạng thái cổng`** chỉ dùng trên giao diện quản lý nội bộ, trong CSDL MSSQL và trong file **Excel Đối soát nội bộ**.
   - **TUYỆT ĐỐI KHÔNG** đưa `SoBenhAn`, `recordKey` hay `PortalStatus` vào payload gửi 4 API nghiệp vụ CSLT (API 4, 5, 12, 13) và **TUYỆT ĐỐI KHÔNG** ghi vào file **Excel mẫu Cổng BCA** (`tblt_vn_import_*.xlsx` 19 cột / `tblt_nn_import_*.xlsx` 12 cột).

---

## 2. Nguồn Lấy Thông Tin HSBA

### 2.1. Nguồn 1 — API Nội Bộ HIS / C# (`POST /api/baocaobv/soluutru`)

- **Địa chỉ máy chủ:** đọc từ biến môi trường `HIS_API_SERVER_URL` (chấp nhận bí danh `API_SERVER_URL`, ví dụ `http://192.168.1.140:3870`), kèm header tùy chọn `X-Api-Key: <HIS_API_KEY>` và `X-Report-User: <username>`.
- **Tham số payload gửi sang C#:**

| Tham số | Kiểu | Bắt buộc | Quy ước gửi C# | Ghi chú |
|---|---|:---:|---|---|
| `tungay` & `TuNgay` | `string` | ✔ | `YYYYMMDD` (chuẩn hóa từ `YYYY-MM-DD`) | Bắt buộc `tungay <= denngay` |
| `denngay` & `DenNgay` | `string` | ✔ | `YYYYMMDD` (chuẩn hóa từ `YYYY-MM-DD`) | |
| `khoa_id` | `int \| null` | ✔ | `0` hoặc `null` = **Toàn viện** (1 lần gọi duy nhất); số nguyên dương = ID Khoa/Phòng cụ thể | Theo xác nhận Stored Procedure HIS |
| `qt` | `int` | ✔ | `291` = Công dân Việt Nam · `0` = Người nước ngoài | Giá trị ngoài `[291, 0]` trả HTTP `400` |

- **Định dạng phản hồi HIS chấp nhận:** mảng JSON trực tiếp `[...]`, `{ "Data": [...] }`, hoặc `{ "data": [...] }`.
- **Bảng ánh xạ các trường JSON từ mỗi dòng HIS/C#:**

| Trường nguồn HIS | Áp dụng | Ý nghĩa & Quy tắc đọc |
|---|---|---|
| `SoBenhAn` | VN, NNN | Khóa định danh HSBA chính (phân biệt cùng 1 bệnh nhân nhập viện nhiều đợt). Không gửi cổng BCA, không ghi mẫu Excel BCA. |
| `TenBenhNhan` | VN, NNN | Họ và tên đầy đủ. |
| `NamSinh` | VN, NNN | Ngày sinh (`YYYY-MM-DD`, `dd/MM/yyyy`, `YYYYMMDD`, `MM/yyyy`, hoặc `yyyy`). |
| `GioiTinh` | VN, NNN | **Chuẩn BHXH (`Q15`):** `0` (số hoặc chuỗi `"0"`) / `"Nam"` / `"M"` / `"Male"` → **`M - Nam`**; `1` (số hoặc chuỗi `"1"`) / `"Nữ"` / `"F"` / `"Female"` → **`F - Nữ`**. *(Giá trị khác → giữ nguyên để pre-validate báo lỗi `invalid`.)* |
| `QuocTich` / `QuocGia` | VN, NNN | Mã ISO (`VN`, `VNM`, `USA`, `DEU`...) hoặc `"ISO - Tên"`. |
| `LoaiGT` | VN | Loại giấy tờ (`CCCD`, `CMND`, `GPLX`, `Hộ chiếu`/`Passport`, `Khai sinh`, `BHYT`, `Định danh`, `Căn cước`, khác). |
| `TenGT` | VN | Tên giấy tờ khác (chỉ điền trên Excel mẫu BCA khi `LoaiGiayTo = 9 - Giấy Tờ Khác`). |
| `SoGiayTo` | VN, NNN | Số giấy tờ tùy thân (VN) hoặc fallback số hộ chiếu (NNN). Giữ nguyên số `0` ở đầu. |
| `SoHoChieu` | NNN | Số hộ chiếu (ưu tiên hơn `SoGiayTo` đối với người nước ngoài). |
| `SoDienThoai` | VN | Số điện thoại liên hệ (tùy chọn). |
| `LoaiCuTru` | VN | `Thường trú` (`1`), `Tạm trú` (`2`), `Khác` (`3`). |
| `Tinh` | VN | Mã tỉnh GSO 2 chữ số (63 tỉnh cũ), mã `maTT` 3 chữ số (34 tỉnh/TP mới), hoặc `"maTT - Tên"`. |
| `Xa` / `Phuong` | VN | Mã xã GSO 5 chữ số, mã đầy đủ 9 chữ số (`<maTT>9<gso5>`), hoặc `"maPX - Tên"`. |
| `DiaChiChiTiet` | VN | Số nhà, đường, tổ/ấp/khu phố. |
| `TuNgay` | VN, NNN | Ngày giờ đến lưu trú (`YYYY-MM-DD HH:mm:ss` hoặc `YYYY-MM-DD` / `dd/MM/yyyy`). |
| `DenNgay` | VN, NNN | Ngày giờ đi dự kiến / xuất viện. Nếu bệnh nhân đang điều trị chưa có ngày ra → **giữ rỗng `""`** (tuyệt đối không tự bịa ngày lúc kéo từ HIS); nhân viên dùng nút **Đặt ngày đi dự kiến hàng loạt** hoặc sửa nhanh trong Drawer. |
| `Khoa` | VN, NNN | Tên số phòng / khoa điều trị (**bắt buộc** đối với loại hình cơ sở y tế khi gửi cổng BCA). |
| `LyDoLuuTru` | VN | Lý do lưu trú; nếu trống mặc định gán **`18 - Chữa bệnh`**. |
| `NhapLyDo` | VN | Lý do chi tiết (chỉ có giá trị khi `LyDoCuTru = 20 - Mục đích khác`). |
| `GhiChu` | VN | Ghi chú tự do. |
| `NgaySinhDungDen` | NNN | Độ chính xác ngày sinh (`D - Ngày`, `M - Tháng`, `Y - Năm`); tự suy luận từ `NamSinh` nếu trống. |
| `NgayTraPhong` | NNN | Ngày trả phòng trên mẫu Excel NNN (nếu trống lấy theo `DenNgay`). |
| `TamTruDen` / `tamTruDen` / `ThoiHanTamTru` | NNN | Thời hạn được phép tạm trú tại Việt Nam (**bắt buộc** khi gửi API 4; nếu trống giữ `""`, không tự bịa ngày). |

> [!CAUTION]
> **Bẫy đảo ngược giới tính từ HIS:** Mã giới tính số của API HIS `/api/baocaobv/soluutru` tại đơn vị tuân theo **chuẩn BHXH (`0` = Nam, `1` = Nữ)**, đồng nhất với `GIOITINHVAL` của phân hệ GKSK Lái xe. **KHÁC** với quy ước cũ (`1` = Nam, `0`/`2` = Nữ) của `BVLK_Report` — tuyệt đối **không** sao chép hàm `mapGioiTinh` cũ từ `BVLK_Report`.

#### Ví dụ JSON hợp đồng HIS (đã ẩn danh — chi tiết tại [`docs/reference/his_soluutru_sample.json`](file:///g:/KSKLaiXe/docs/reference/his_soluutru_sample.json))

**Request (`POST /api/baocaobv/soluutru` — lấy toàn viện):**
```json
{
  "tungay": "20261225",
  "TuNgay": "20261225",
  "denngay": "20261225",
  "DenNgay": "20261225",
  "khoa_id": 0,
  "qt": 291
}
```

**Response mẫu Việt Nam (`qt = 291`):**
```json
[
  {
    "SoBenhAn": "TESTBA260001",
    "TenBenhNhan": "TEST NGUYEN VAN AN",
    "NamSinh": "1985-04-12",
    "GioiTinh": "0",
    "QuocTich": "VN",
    "LoaiGT": "CCCD",
    "TenGT": "",
    "SoGiayTo": "075085000111",
    "SoDienThoai": "0900000111",
    "LoaiCuTru": "Thường trú",
    "Tinh": "75",
    "Xa": "26104",
    "DiaChiChiTiet": "123 Duong Mau TEST",
    "TuNgay": "2026-12-25 08:15:00",
    "DenNgay": "2026-12-28 16:00:00",
    "Khoa": "Khoa Nội tổng hợp",
    "LyDoLuuTru": "Chữa bệnh",
    "NhapLyDo": "",
    "GhiChu": ""
  },
  {
    "SoBenhAn": "TESTBA260002",
    "TenBenhNhan": "TEST TRAN THI BINH",
    "NamSinh": "1992-10-20",
    "GioiTinh": "1",
    "QuocTich": "VN",
    "LoaiGT": "CCCD",
    "SoGiayTo": "075192000222",
    "Tinh": "75",
    "Xa": "26104",
    "TuNgay": "2026-12-25 10:30:00",
    "DenNgay": "",
    "Khoa": "Khoa Ngoại tổng hợp",
    "LyDoLuuTru": ""
  }
]
```

**Response mẫu Người nước ngoài (`qt = 0`):**
```json
[
  {
    "SoBenhAn": "TESTBANN0001",
    "TenBenhNhan": "TEST JOHN SAMPLE",
    "NamSinh": "1988-03-12",
    "GioiTinh": "Nam",
    "QuocTich": "USA",
    "SoHoChieu": "TESTP88123",
    "Khoa": "Khoa Cấp cứu",
    "TuNgay": "2026-12-25 09:15:00",
    "DenNgay": "2026-12-29 12:00:00",
    "NgayTraPhong": "2026-12-29 12:00:00",
    "NgaySinhDungDen": "D",
    "TamTruDen": "2027-01-30 23:59:59"
  }
]
```

### 2.2. Nguồn 2 — Import File Excel (`.xlsx`, tối đa 5 MB, tối đa 2.000 dòng, kiểm magic bytes `PK`)

Hệ thống tự động nhận diện **2 định dạng file Excel** (và tự suy luận `qt = 291 | 0` theo tên sheet) khi người dùng tải lên:
1. **Biểu mẫu chuẩn Cổng BCA:**
   - Mẫu Việt Nam (`qt = 291`): có sheet `DS_KHACH_VIET_NAM_LUU_TRU` (19 cột; **quét dữ liệu từ dòng `4`**, tự bỏ qua dòng `4` nếu là dòng chỉ số `"1".."19"` hoặc chứa `[EXAMPLE]`/`[TEST]`, còn nếu nhân viên xóa dòng mẫu và gõ bệnh nhân ngay dòng 4 vẫn đọc bình thường).
   - Mẫu Nước ngoài (`qt = 0`): có sheet `KBTT` (**lưu ý:** trong file gốc `tblt_nn_import.xlsx`, sheet 1 là `Lookup`, sheet 2 mới là `KBTT` — bắt buộc tra theo tên sheet `'KBTT'`; 12 cột; **quét dữ liệu từ dòng `3`**, tự bỏ qua dòng `3` nếu là dòng chỉ số `"1".."12"` hoặc chứa `[TEST]`/`[EXAMPLE]`).
2. **Biểu mẫu Excel Đối soát nội bộ (`CSLT_doi_soat_*.xlsx`):**
   - Sheet `CSLT_DOI_SOAT_VN` (`qt = 291`) hoặc `CSLT_DOI_SOAT_NNN` (`qt = 0`): chứa đầy đủ các cột dữ liệu chuẩn hóa **cộng thêm** cột `SO_BENH_AN` và các cột giờ gốc (`NGAY_GIO_DEN_GOC`, `NGAY_GIO_DI_GOC`, `THOI_HAN_TAM_TRU_GOC`) để khi sửa lỗi trên Excel rồi Import ngược lại vẫn khớp chính xác 100% `SoBenhAn` và không bị mất giờ `HH:mm:ss` (các cột trạng thái đối soát ở cuối được tự động bỏ qua khi đọc lại).

> [!WARNING]
> **Bẫy hiệu năng/OOM của `exceljs` khi đọc file mẫu BCA (`Q25`):** File mẫu gốc `tblt_vn_import.xlsx` (và các file tải từ cổng BCA) có 8 vùng `<dataValidation sqref="...1048576">` khiến `exceljs@4.4.0` bung ra 8,38 triệu phần tử trên RAM (~14s đọc, dễ OOM). Trước khi nạp buffer `.xlsx` vào `exceljs` (cho cả **Import** lẫn **Export**), `excelTemplate.ts` **bắt buộc** thu gọn các dải `sqref` kết thúc bằng `1048576` về `2000` trên buffer ZIP trong RAM (giữ nguyên file gốc trong `server/assets/` và vẫn giữ dropdown Excel cho 2.000 dòng).

---

## 3. Quy Tắc Chuẩn Hóa Dữ Liệu, Ánh Xạ Danh Mục & Khóa Định Danh

### 3.1. Khóa định danh HSBA (`recordKey`)

1. Nếu có **`SoBenhAn`** (khác rỗng sau `.trim()`): `recordKey = SoBenhAn.trim()` (tối đa 64 ký tự).
2. Nếu không có `SoBenhAn` (ví dụ Import từ file mẫu Cổng BCA thuần 19/12 cột hoặc dữ liệu thiếu `SoBenhAn`):
   - Trước tiên, thử tìm trong DB của cùng `cslt_env` và `qt` xem có bản ghi nào trùng chính xác cặp `(so_giay_to_UPPER, ngay_den_date)` hay không; nếu có duy nhất 1 bản ghi khớp thì gắn vào `recordKey` hiện có để hỗ trợ sửa đè từ mẫu BCA.
   - Nếu không khớp bản ghi sẵn có, sinh khóa băm xác định không chứa PII:
     ```text
     hash:<sha256_hex_lower("<qt>|<SO_GIAY_TO_OR_HO_CHIEU_UPPER>|<NGAY_DEN_YYYY_MM_DD>").slice(0, 20)>
     ```

### 3.2. Chuẩn hóa Ngày & Giờ (theo UTC / Giờ Việt Nam `UTC+7`)

| Trường hợp | Đầu ra chuẩn | Quy tắc xử lý |
|---|---|---|
| Hiển thị bảng & Xuất mẫu Excel BCA (`formatDateDMY`) | `dd/MM/yyyy` (hoặc `MM/yyyy`, `yyyy`) | Cắt bỏ phần giờ; nếu chỉ có tháng/năm hoặc năm sinh thì giữ nguyên. Đọc serial Excel / `Date` theo UTC để không lệch ngày do múi giờ máy chủ. |
| Ngày sinh gửi API 4 & 5 (`parseDobForCslt`) | `{ dateStr: "YYYY-MM-DD", precision: "D" \| "Y" }` | Đủ ngày/tháng/năm → `precision = "D"`. Chỉ có `MM/yyyy` (hoặc `NgaySinhDungDen = "M - Tháng"` trên mẫu Excel NNN) hoặc `yyyy` → gửi API 4 với `{ dateStr: "<YYYY>-01-01", precision: "Y" }` (API 4 chỉ chấp nhận `"D"` hoặc `"Y"`). |
| Ngày giờ gửi API 4, 5, 12, 13 (`formatDateTimeForCslt`) | `"YYYY-MM-DD HH:mm:ss"` | **Giữ nguyên giờ thực tế** nếu nguồn có `HH:mm` hoặc `HH:mm:ss`. Nếu nguồn chỉ có ngày: gán mặc định **`00:00:00`** cho ngày đến (`ngayDenCsltStr`), và **`23:59:59`** cho ngày đi dự kiến (`ngayDiDuKienStr`), thời hạn tạm trú (`thoiHanTamTruStr`) và thời gian gia hạn (`thoiGianStr`). Nếu nguồn trống → trả `""` (**cấm tự bịa ngày**). |

### 3.3. Danh Mục Chuẩn Đầy Đủ (Không tự suy diễn)

1. **Giới tính:** `M - Nam` (API gửi `"M"`), `F - Nữ` (API gửi `"F"`).
   - Từ HIS số (chấp nhận cả `number` lẫn `string`): `0` / `"0"` → `M - Nam`, `1` / `"1"` → `F - Nữ` *(theo chuẩn BHXH `Q15`)*.
   - Từ chữ: `nam`/`m`/`male` → `M - Nam`; `nữ`/`nu`/`f`/`female` → `F - Nữ`.
2. **Loại giấy tờ (VN):**
   - `1 - Thẻ CCCD` · `2 - Thẻ CMND` · `3 - Giấy phép lái xe` · `4 - Hộ chiếu` · `5 - Giấy khai sinh` · `6 - Thẻ BHYT` · `7 - Thông báo số định danh cá nhân` · `8 - Thẻ Căn Cước` · `9 - Giấy Tờ Khác` *(lưu ý: mã `9` chỉ dùng cho xuất Excel mẫu VN; API CSLT chỉ chấp nhận `1..8`, bộ pre-validate sẽ chặn mã `9` kèm thông báo rõ)*.
3. **Nơi cư trú hiện nay (VN):** `1 - Thường trú`, `2 - Tạm trú`, `3 - Khác`.
4. **Lý do cư trú (VN):** Mặc định khi trống hoặc khám/chữa bệnh → **`18 - Chữa bệnh`**; hỗ trợ đầy đủ các mã danh mục BCA (`1` Du lịch, `2` Công tác, `3` Học tập, `4` Thăm viếng, `5` Hội nghị, `6` Thăm thân, `7` Từ thiện, `18` Chữa bệnh, `19` Lao động, `20` Mục đích khác kèm `lyDoChiTiet`).
5. **Quốc tịch:** Ánh xạ bí danh ISO (`VN` → `VNM`, `DEU`/`GER` → `D`, `UK` → `GBR`, `SCO` → `SC-`) và đối chiếu với API 6 (`dm-qt/3th/get-all`) hoặc sheet `DANH_MUC` / `Lookup` của file mẫu gốc BCA. Với `qt = 291` mặc định `"VNM - Viet Nam"`; với `qt = 0` nếu không tra được giữ rỗng `""` để pre-validate báo thiếu.
6. **Thứ tự ưu tiên tra cứu Tỉnh/Thành phố & Phường/Xã (34 Tỉnh/TP sau sáp nhập):**
   - **(1) Ưu tiên cao nhất:** Danh mục trực tuyến từ **API 7 (`dm-tinh-tp/get-all`)** và **API 8 (`dm-phuong-xa?trucThuocTinh={maTT}`)** đã cache TTL.
   - **(2) Offline / Dự phòng 1:** Sheet `TINH_THANH` và `PHUONG_XA` trong file mẫu gốc [`server/assets/cslt-templates/tblt_vn_import.xlsx`](file:///g:/KSKLaiXe/server/assets/cslt-templates/tblt_vn_import.xlsx) *(cache theo `mtimeMs`)*. Ghi chú: sheet `TINH_THANH` của file mẫu gốc xác nhận `101 - TP. Hà Nội` (khớp ví dụ API 1 & API 5), trong khi ví dụ tài liệu API 7 ghi `"201": "Hà Nội"` — luôn lấy theo dữ liệu API 7 thực tế / file mẫu gốc thay vì viết cứng 1 mã đơn lẻ (theo dõi tại [`OPEN-QUESTIONS.md`](file:///g:/KSKLaiXe/docs/OPEN-QUESTIONS.md) `Q14`).
   - **(3) Fallback cuối cùng:** Tra ngược từ mã Phường/Xã trước (mã đầy đủ 9 số `<maTT>9<gso5>` hoặc mã xã GSO 5 số cũ); nếu vẫn không có thì ánh xạ mã tỉnh GSO 2 chữ số cũ sang `maTT` 3 chữ số qua bảng `GSO2_TO_MATT` đầy đủ dưới đây.

#### Danh mục 31 Khoa/Phòng (`DEPARTMENT_LIST`, kèm tùy chọn `0 = Tất cả khoa (Toàn viện)`)

| `khoa_id` | Tên Khoa / Phòng | `khoa_id` | Tên Khoa / Phòng |
|:---:|---|:---:|---|
| **`0`** | **Tất cả khoa (Toàn viện — 1 lần gọi HIS)** | `155` | Khoa Chấn thương chỉnh hình |
| `15` | Khoa Liên chuyên khoa (Mắt-TMH-RMH) | `164` | Khoa Nội thần kinh |
| `20` | Khoa Ngoại tổng hợp | `173` | Khoa Ngoại thận - Tiết niệu |
| `22` | Khoa Nội tổng hợp | `286` | Khoa Cấp cứu |
| `23` | Khoa Nhi | `287` | Khoa Nội tim mạch - Lão học |
| `25` | Khoa Truyền nhiễm | `142` | Phòng Chạy Thận Nhân Tạo |
| `26` | Khoa Sản phụ | `41` | X-Quang |
| `28` | Khoa Y học cổ truyền | `42` | Siêu âm thường |
| `37` | Khoa Hồi sức tích cực và chống độc | `43` | Siêu âm màu |
| `39` | Khoa Chẩn đoán hình ảnh | `44` | Siêu âm tim |
| `40` | Khoa Xét nghiệm | `45` | CT- Scanner |
| `48` | Khoa Phẫu thuật - Gây mê hồi sức | `46` | Đo điện não |
| `126` | Khoa Khám bệnh | `47` | Đo điện tim |
| `133` | Khoa Vật lí trị liệu - Phục hồi chức năng | `123` | Phòng Nội Soi |
| `169` | MRI | `170` | Phòng Đo loãng xương |
| `172` | Phòng Khám Gây Mê Nội Soi | `840` | Phòng khám ngoài giờ |

#### Bảng ánh xạ đầy đủ 63 tỉnh GSO 2 chữ số cũ → 34 `maTT` 3 chữ số mới (`GSO2_TO_MATT`)

> Nguồn chuẩn hóa đối chiếu từ `BVLK_Report/reports/helpers/soluutruTemplate.js` và sheet `TINH_THANH` của `server/assets/cslt-templates/tblt_vn_import.xlsx`.

| GSO2 | `maTT` | Tỉnh/TP (mới / sau sáp nhập) | GSO2 | `maTT` | Tỉnh/TP (mới / sau sáp nhập) | GSO2 | `maTT` | Tỉnh/TP (mới / sau sáp nhập) |
|:---:|:---:|---|:---:|:---:|---|:---:|:---:|---|
| `01` | `101` | TP. Hà Nội | `35` | `117` | Hà Nam → Ninh Bình | `64` | `603` | Gia Lai |
| `02` | `211` | Hà Giang → Tuyên Quang | `36` | `117` | Nam Định → Ninh Bình | `66` | `605` | Đắk Lắk |
| `04` | `203` | Cao Bằng | `37` | `117` | Ninh Bình | `67` | `703` | Đắk Nông → Lâm Đồng |
| `06` | `215` | Bắc Kạn → Thái Nguyên | `38` | `401` | Thanh Hóa | `68` | `703` | Lâm Đồng |
| `08` | `211` | Tuyên Quang | `40` | `403` | Nghệ An | `70` | `713` | Bình Phước → Đồng Nai |
| `10` | `205` | Lào Cai | `42` | `405` | Hà Tĩnh | `72` | `709` | Tây Ninh |
| `11` | `302` | Điện Biên | `44` | `409` | Quảng Bình → Quảng Trị | `74` | `701` | Bình Dương → TP. Hồ Chí Minh |
| `12` | `301` | Lai Châu | `45` | `409` | Quảng Trị | `75` | `713` | Đồng Nai |
| `14` | `303` | Sơn La | `46` | `411` | TP. Huế | `77` | `701` | Bà Rịa - Vũng Tàu → TP. Hồ Chí Minh |
| `15` | `205` | Yên Bái → Lào Cai | `48` | `501` | TP. Đà Nẵng | `79` | `701` | TP. Hồ Chí Minh |
| `17` | `217` | Hòa Bình → Phú Thọ | `49` | `501` | Quảng Nam → TP. Đà Nẵng | `80` | `709` | Long An → Tây Ninh |
| `19` | `215` | Thái Nguyên | `51` | `505` | Quảng Ngãi | `82` | `803` | Tiền Giang → Đồng Tháp |
| `20` | `209` | Lạng Sơn | `52` | `603` | Bình Định → Gia Lai | `83` | `809` | Bến Tre → Vĩnh Long |
| `22` | `225` | Quảng Ninh | `54` | `605` | Phú Yên → Đắk Lắk | `84` | `809` | Trà Vinh → Vĩnh Long |
| `24` | `223` | Bắc Giang → Bắc Ninh | `56` | `511` | Khánh Hòa | `86` | `809` | Vĩnh Long |
| `25` | `217` | Phú Thọ | `58` | `511` | Ninh Thuận → Khánh Hòa | `87` | `803` | Đồng Tháp |
| `26` | `217` | Vĩnh Phúc → Phú Thọ | `60` | `703` | Bình Thuận → Lâm Đồng | `89` | `805` | An Giang |
| `27` | `223` | Bắc Ninh | `62` | `505` | Kon Tum → Quảng Ngãi | `91` | `805` | Kiên Giang → An Giang |
| `30` | `103` | Hải Dương → TP. Hải Phòng | | | | `92` | `815` | TP. Cần Thơ |
| `31` | `103` | TP. Hải Phòng | | | | `93` | `815` | Hậu Giang → TP. Cần Thơ |
| `33` | `109` | Hưng Yên | | | | `94` | `815` | Sóc Trăng → TP. Cần Thơ |
| `34` | `109` | Thái Bình → Hưng Yên | | | | `95` | `823` | Bạc Liêu → Cà Mau |
| | | | | | | `96` | `823` | Cà Mau |

---

## 4. Lưu Trữ MSSQL (`gksk_cslt_*`), Cơ Chế "Tránh Lấy Lại", Luật Gộp & Máy Trạng Thái

### 4.1. Bốn chế độ đối chiếu khi Xem trước (`CsltConflictMode`) & Luật gộp Non-empty Merge

Khi chạy `POST /api/cslt/sync/his-preview` hoặc `POST /api/cslt/sync/excel-preview`, mỗi dòng nguồn có `recordKey` hợp lệ được đối chiếu với bảng `dbo.gksk_cslt_cases` trên `cslt_env` hiện tại:

| Chế độ (`conflictMode`) | Điều kiện khớp trong DB | `defaultSelected` | Nhãn hiển thị trên UI |
|---|---|:---:|---|
| `new` | `record_key` chưa tồn tại trên `cslt_env` hiện tại | **`true`** | 🆕 HSBA mới (chưa từng lấy) |
| `existing_pending_unchanged` | Đã tồn tại với `status ∈ {invalid, unsent, failed}` và `data_sha256` không đổi | **`false`** | ⏭️ Đã lấy trước đó (không đổi — bỏ qua) |
| `existing_pending_modified` | Đã tồn tại với `status ∈ {invalid, unsent, failed}` và `data_sha256` thay đổi | **`false`** *(có nút chọn nhanh)* | 🔄 Đã lấy — Nguồn có cập nhật mới |
| `already_sent` | Đã tồn tại với `status ∈ {sent, checked_out, extended, sending}` | **`false`** | 🔒 Đã đẩy cổng thành công / đang gửi (bảo vệ trạng thái) |

**Luật gộp bảo toàn dữ liệu đã sửa tay (`Non-empty Merge` — `Q18`):**
- Khi người dùng chủ động tích chọn cập nhật lại một HSBA chưa đẩy (`invalid | unsent | failed`) đã có cờ **`manual_edited = true`** (từng sửa nhanh trong Drawer hoặc đặt ngày đi dự kiến hàng loạt):
  - **Mặc định (`overwriteEmpty = false`):** Chỉ ghi đè các trường từ nguồn HIS/Excel có giá trị **khác rỗng**. **TUYỆT ĐỐI không dùng giá trị rỗng từ nguồn để xóa đè** dữ liệu nhân viên đã bổ sung trong Drawer (ví dụ `ngayDiDuKienStr`, `thoiHanTamTruStr`, `soGiayTo`, `soPhong`, `maPX`).
  - **Tùy chọn ghi đè toàn bộ (`overwriteEmpty = true`):** Trên modal Preview cung cấp checkbox *"Ghi đè toàn bộ theo nguồn (kể cả xóa trắng trường đã sửa tay)"* nếu nhân viên chủ động muốn reset hồ sơ về nguyên bản HIS/Excel; khi đó `manual_edited` đặt lại về `false`.
- Nếu người dùng chủ động tích chọn một dòng `already_sent` (không phải `sending`) để cập nhật thông tin ngày ra viện phục vụ đối soát: chỉ gộp các trường khác rỗng vào `case_fields_json` / `ngay_di_date`, **bảo toàn nguyên vẹn `status` thành công hiện tại và `first_sent_at`**.
- **Tuyệt đối không cho phép commit ghi đè dòng đang có `status = 'sending'`.**

### 4.2. Bảy trạng thái HSBA, Quy tắc `TS`/`GH` & Khôi phục sau sự cố (`recoverCsltOnStartup`)

| Trạng thái (`status`) | Tab đối soát | Ý nghĩa | Hành động cho phép |
|---|---|---|---|
| `unsent` | **Chưa đẩy** | Hồ sơ đạt kiểm tra tĩnh, chưa khai báo lên cổng BCA | Khai báo lưu trú (API 4/5), Sửa nhanh Drawer, Đặt ngày đi dự kiến hàng loạt, Xác nhận đã có trên cổng (`manual_confirm`), Xóa cục bộ, Xuất Excel |
| `sending` | *(Khóa xử lý)* | Tiến trình đang gọi cổng BCA (đã lưu `previous_status`) | Không cho sửa / xóa (`409`) / gửi đúp; tự khôi phục khi khởi động lại server |
| `sent` | **Đã khai báo** | Gọi API 4/5 thành công (hoặc đã `manual_confirm` có audit) | **Trả sớm (`TS`)**, **Gia hạn (`GH`)**, Xem Drawer chỉ-đọc, Xuất Excel *(khóa sửa & khóa xóa `409`)* |
| `invalid` | **Cần xử lý** | Thiếu/sai trường dữ liệu bắt buộc hoặc quá hạn khai báo API | Sửa nhanh trong Drawer, Đặt ngày đi dự kiến hàng loạt, Sửa Excel / kéo lại HIS, `manual_confirm` (nếu đã nộp ngoài cổng), Xóa cục bộ, Xuất Excel Đối soát |
| `failed` | **Cần xử lý** | Đã gọi cổng BCA nhưng bị từ chối `400`, lỗi mạng/timeout/5xx, hoặc server bị ngắt giữa chừng | Sửa nhanh Drawer, Đẩy lại, Xác nhận đã có trên cổng (`manual_confirm`), Xóa cục bộ, Xuất Excel |
| `checked_out` | **Đã trả sớm** | Gọi API 12/13 loại `TS` thành công | Xem Drawer chỉ-đọc, Xuất Excel *(khóa sửa & khóa xóa `409`)* |
| `extended` | **Đã gia hạn** | Gọi API 12/13 loại `GH` thành công | **Trả sớm (`TS`)**, **Gia hạn tiếp (`GH`)**, Xem Drawer chỉ-đọc, Xuất Excel *(khóa sửa & khóa xóa `409`)* |

**Các quy tắc bất biến:**
1. **Quyền bấm Trả sớm (`TS`) & Gia hạn (`GH`) (`Q16`):** **CHỈ cho phép trên hồ sơ có `status ∈ {'sent', 'extended'}`.** Cấm bấm trực tiếp trên `invalid`, `unsent`, `failed`, `checked_out`, `sending` (backend từ chối `400 CSLT_INVALID_STATUS_FOR_CHECKOUT`). Với hồ sơ đã từng nộp bằng file Excel ngoài cổng (đang `unsent` hoặc `failed`), nhân viên **bắt buộc bấm "✅ Xác nhận đã có trên cổng"** (`manual_confirm`, ghi rõ audit) để chuyển sang `sent` trước rồi mới thực hiện `TS` / `GH`.
2. **Cập nhật đồng bộ sau Gia hạn (`GH`) thành công (`Q22`):** Khi gọi API 12/13 loại `GH` thành công, cập nhật đồng bộ `status = 'extended'`, `last_action = 'extend'`, `last_extended_to = thoiGianStr`, `ngay_di_date = thoiGianStr.slice(0, 10)`, `case_fields_json.ngayDiDuKienStr = thoiGianStr`, và (đối với NNN nếu có truyền `thoiHanTamTruVnStr`) cập nhật `case_fields_json.thoiHanTamTruStr = thoiHanTamTruVnStr`, tính lại `data_sha256`. Nhờ vậy các lần `GH` kế tiếp luôn đối chiếu đúng mốc ngày đi/hạn tạm trú mới nhất và file Excel xuất ra luôn khớp dữ liệu đã gia hạn.
3. **Bảo toàn trạng thái thành công:** Nếu một HSBA đã từng đạt trạng thái thành công (`sent` / `checked_out` / `extended`) mà lần thao tác lặp hoặc gia hạn tiếp theo bị cổng từ chối (`failed`), **không bao giờ hạ `status` của HSBA về `failed`**; giữ nguyên `status` thành công trước đó và `first_sent_at`, chỉ ghi thêm bản ghi thất bại vào `dbo.gksk_cslt_submissions` và cập nhật `last_message` / `updated_at`.
4. **Trạng thái `sending` & Khôi phục khi server khởi động (`recoverCsltOnStartup`):**
   - Trước khi gửi HTTP thật (`dryRun = false`) cho từng lô API 4/5/12/13, lưu `previous_status = status` và chuyển các bản ghi của lô sang `status = 'sending'` trong DB.
   - Sau khi có phản hồi HTTP (hoặc lỗi mạng/400/5xx), cập nhật ngay về trạng thái đích tương ứng (`sent`, `checked_out`, `extended`, `failed`, hoặc giữ nguyên `previous_status` nếu `previous_status ∈ {'sent', 'extended'}`).
   - Khi tiến trình Node.js khởi động lại (`server/src/index.ts`), gọi `repos.csltCases.recoverCsltOnStartup()`:
     - Bản ghi đang `sending` có `previous_status ∈ {'sent', 'extended'}` → khôi phục về `previous_status` kèm `last_message = "Tiến trình máy chủ bị gián đoạn khi đang gọi TS/GH — vui lòng kiểm tra lại trên cổng BCA."`
     - Bản ghi đang `sending` còn lại (`previous_status ∈ {'unsent', 'failed', NULL}`) → chuyển về `status = 'failed'` kèm `last_message = "Tiến trình máy chủ bị gián đoạn khi đang gửi cổng CSLT — vui lòng kiểm tra trên cổng BCA trước khi đẩy lại để tránh khai báo trùng."`

### 4.3. Chỉnh sửa nhanh Drawer, Xóa cục bộ, Đặt ngày đi dự kiến hàng loạt & Xác nhận thủ công

1. **Chỉnh sửa nhanh (`PATCH /api/cslt/cases/:id`):**
   - Chỉ cho phép khi `status ∈ {'invalid', 'unsent', 'failed'}`. Nếu hồ sơ đã `sent | checked_out | extended | sending`, backend từ chối với HTTP `409 CONFLICT` (`CSLT_CASE_LOCKED`).
   - Đặt `manual_edited = true`, chuẩn hóa lại, tính lại `data_sha256` và cập nhật `status` sang `'unsent'` (nếu hết lỗi tĩnh) hoặc `'invalid'`.
2. **Xóa cục bộ (`DELETE /api/cslt/cases/:id` — `Q24`):**
   - **CHỈ cho phép xóa cục bộ** các HSBA chưa đẩy thành công (`status ∈ {'invalid', 'unsent', 'failed'}`).
   - Nếu hồ sơ đang `sending` hoặc đã đẩy thành công (`sent | checked_out | extended`), backend **khóa và từ chối bằng HTTP `409 CONFLICT` (`CSLT_CASE_LOCKED`)** để bảo toàn lịch sử đối soát, phục vụ `TS`/`GH` và tránh việc kéo lại HIS nhận nhầm thành HSBA mới.
3. **Đặt ngày đi dự kiến hàng loạt (`POST /api/cslt/cases/bulk-expected-departure` — `Q17`):**
   - Không bao giờ tự bịa `DenNgay` lúc kéo từ HIS. Cung cấp nút **📅 Đặt ngày đi dự kiến hàng loạt** cho các hồ sơ chưa đẩy (`status ∈ {'invalid', 'unsent', 'failed'}`) được tích chọn:
     - Body `{ ids: number[], mode: 'add_days' | 'fixed_date', days?: number, fixedDateTime?: string, overwriteExisting?: boolean }`.
     - `add_days`: tính `ngayDiDuKienStr = ngày đến + days` (mặc định giờ `23:59:59`, `days` nguyên `1..30`).
     - `fixed_date`: gán theo ngày/giờ nhân viên chọn (`YYYY-MM-DD HH:mm:ss`, mặc định `23:59:59`).
     - Mặc định **`overwriteExisting = false`** (chỉ điền vào các hồ sơ đang trống `ngayDiDuKienStr`), đặt `manual_edited = true`, ghi `updated_by` và tính lại `status` (`unsent` / `invalid`).
4. **Xác nhận đã có trên cổng (`POST /api/cslt/cases/:id/manual-confirm`):**
   - Chỉ dùng cho hồ sơ `unsent | invalid | failed` khi đã nộp qua file Excel trên cổng web BCA trước đó hoặc lần gửi trước bị timeout nhưng cổng thực tế đã tiếp nhận.
   - Bắt buộc nhập ghi chú lý do (`note`, tối thiểu 5 ký tự) → cập nhật `status = 'sent'`, `last_action = 'manual_confirm'` và ghi 1 dòng audit vào `dbo.gksk_cslt_submissions` (`operation = 'manual-sync'`, `actor_username = <currentUser>`).

---

## 5. Đặc Tả Tích Hợp 13 API Cổng CSLT Bộ Công An (v1.5)

### 5.1. Biến môi trường cấu hình (`.env` — tùy chọn, không ảnh hưởng GKSK nếu để trống)

| Biến môi trường | Mặc định | Ý nghĩa |
|---|---|---|
| `HIS_API_SERVER_URL` *(alias `API_SERVER_URL`)* | *(trống)* | URL gốc của máy chủ API HIS/C# (ví dụ `http://192.168.1.140:3870`) |
| `HIS_TIMEOUT_MS` | `60000` | Timeout khi gọi API HIS/C# (ms) |
| `HIS_API_KEY` *(alias `CSHARP_API_KEY`)* | *(trống)* | Khóa `X-Api-Key` gửi sang máy chủ HIS/C# (nếu bật) |
| `CSLT_ENV` | `demo` | `demo` \| `production` (luôn hiện badge nổi bật; **quyết định độc lập** chặn dữ liệu thật ở `demo` & hộp xác nhận ở `production`) |
| `CSLT_BASE_URL` | tự suy theo `CSLT_ENV` | `demo`: `https://api-kbtt.ai-vlab.com` · `production`: `https://api-tbltkbtt.bocongan.gov.vn` *(khi `CSLT_ENV=production` bắt buộc dùng `https://`; ngoại lệ duy nhất chỉ cho phép `http://` khi host là loopback `127.0.0.1` / `localhost` / `::1` **VÀ** `APP_ENV=test` để chạy `dev:mock` chụp banner production — `Q26`)* |
| `CSLT_BASIC_AUTH_TOKEN` | *(trống)* | Header `Authorization: Basic ...` dành riêng cho **API 1 (Get Token)** *(không hardcode; `csltClient` tự gắn tiền tố `"Basic "` nếu chỉ truyền phần Base64)* |
| `CSLT_BASIC_AUTH_REFRESH` | *(trống)* | Header `Authorization: Basic ...` dành cho **API 2 (Refresh)** và **API 3 (Revoke)** *(khác khóa API 1! Tự gắn `"Basic "` nếu thiếu tiền tố)* |
| `CSLT_TIMEOUT_MS` | `30000` | Timeout mỗi HTTP request tới cổng CSLT (ms) |
| `CSLT_TOKEN_REFRESH_BUFFER_SEC` | `60` | Tự động gọi API 2 gia hạn khi `Exp - nowSec <= 60` |
| `CSLT_BATCH_SIZE` | `50` | Số hồ sơ tối đa trong 1 mảng JSON gửi cổng (`1..200`) |
| `CSLT_CATALOG_TTL_MS` | `21600000` | Thời gian cache in-memory 6 danh mục công khai API 6–11 (6 giờ) |
| `CSLT_SESSION_IDLE_TTL_MS` | `7200000` | Thời gian tự thu hồi phiên CSLT nhàn rỗi trên RAM (2 giờ) |

### 5.2. Bảng 13 API CSLT v1.5

| API | Nhóm | Method & Path | Header Xác thực | Đặc điểm quan trọng |
|:---:|---|---|---|---|
| **1** | Xác thực | `POST /authorization-service/oauth/token` | `Authorization: <CSLT_BASIC_AUTH_TOKEN>` | `application/x-www-form-urlencoded`: `username`, `password`, `grant-type=api_cslt` |
| **2** | Xác thực | `POST /authorization-service/oauth/refresh-token?refresh_token=...` | `Authorization: <CSLT_BASIC_AUTH_REFRESH>` | **Cấm log URL/query** chứa `refresh_token` |
| **3** | Xác thực | `DELETE /authorization-service/oauth/revoke?access_token=...` | `Authorization: <CSLT_BASIC_AUTH_REFRESH>` | **Cấm log URL/query** chứa `access_token` |
| **4** | Nghiệp vụ | `POST /client-service/kbtt/kbtt-3th` | `Authorization: Bearer <AccessToken>` | Khai báo tạm trú **Người nước ngoài** (Body: mảng JSON, dùng **`soHoChieu`**) |
| **5** | Nghiệp vụ | `POST /client-service/kbtt-vn/kbtt-3th` | `Authorization: Bearer <AccessToken>` | Khai báo lưu trú **Công dân Việt Nam** (Body: mảng JSON) |
| **6** | Danh mục | `GET /cms-backend/public/dm-qt/3th/get-all` | Không yêu cầu | Danh mục Quốc tịch (`maQT`, `tenQT`, `tenQTEn`) |
| **7** | Danh mục | `GET /cms-backend/public/dm-tinh-tp/get-all` | Không yêu cầu | Danh mục Tỉnh/Thành phố (`maTT`, `tenTT`, `maTTChu`) |
| **8** | Danh mục | `GET /cms-backend/public/dm-phuong-xa?trucThuocTinh={maTT}` | Không yêu cầu | Danh mục Phường/Xã theo từng `maTT` (`maPhuongXa`, `tenPhuongXa`) |
| **9** | Danh mục | `GET /cms-backend/public/ly-do-cu-tru/get-all` | Không yêu cầu | Danh mục Lý do cư trú (`id`, `name`) |
| **10** | Danh mục | `GET /cms-backend/public/loai-giay-to/get-all` | Không yêu cầu | Danh mục Loại giấy tờ (`id`, `name`) |
| **11** | Danh mục | `GET /cms-backend/public/noi-cu-tru/get-all` | Không yêu cầu | Danh mục Nơi cư trú (`id`, `name`) |
| **12** | Nghiệp vụ | `POST /client-service/kbtt-vn/kbtt-3th/doi-ngay-tra-phong` | `Authorization: Bearer <AccessToken>` | Đổi ngày đi **Công dân Việt Nam** (`loai: "TS" \| "GH"`, mảng JSON) |
| **13** | Nghiệp vụ | `POST /client-service/kbtt/kbtt-3th/doi-ngay-tra-phong` | `Authorization: Bearer <AccessToken>` | Đổi ngày đi **Người nước ngoài** (`loai: "TS" \| "GH"`, mảng JSON, dùng **`soHc`**!) |

#### Bảng Payload đầy đủ cho 4 API Nghiệp vụ (KHÔNG chứa `SoBenhAn`, `recordKey`, `PortalStatus`)

##### API 4 — Khai báo tạm trú người nước ngoài (`POST /client-service/kbtt/kbtt-3th`)
| Tên trường | Kiểu | Bắt buộc | Định dạng / Ghi chú |
|---|---|:---:|---|
| `hoTen` | `string` | ✔ | Họ và tên đầy đủ của khách |
| `quocTich` | `string` | ✔ | Mã quốc tịch từ API 6 (vd `"RUS"`, `"USA"`, `"D"`) |
| `soHoChieu` | `string` | ✔ | Số hộ chiếu (chỉ chữ và số, không khoảng trắng/ký tự đặc biệt). **Lưu ý: API 4 dùng `soHoChieu`, khác API 13 dùng `soHc`** |
| `gioiTinh` | `string` | ✔ | `"M"` (Nam) hoặc `"F"` (Nữ) |
| `loaiNgayThangNamSinh` | `string` | ✔ | `"D"` (đầy đủ ngày/tháng/năm) hoặc `"Y"` (chỉ năm sinh → gửi `YYYY-01-01`) |
| `ngayThangNamSinhStr` | `string` | ✔ | `YYYY-MM-DD` |
| `ngayDenCsltStr` | `string` | ✔ | `YYYY-MM-DD HH:mm:ss` (chỉ hôm nay hoặc hôm qua `UTC+7`) |
| `ngayDiDuKienStr` | `string` | ✔ | `YYYY-MM-DD HH:mm:ss` (`>= ngayDenCsltStr` và `>= hôm qua UTC+7`) |
| `soPhong` | `string` | ✔ (*) | **Bắt buộc** với cơ sở y tế |
| `anhHoChieuB64` | `string` | Không | Ảnh hộ chiếu Base64 (JPEG/PNG) — tùy chọn, cấm log |
| `thoiHanTamTruStr` | `string` | ✔ | `YYYY-MM-DD HH:mm:ss` (`>= hôm nay UTC+7`) |

##### API 5 — Khai báo lưu trú người Việt Nam (`POST /client-service/kbtt-vn/kbtt-3th`)
| Tên trường | Kiểu | Bắt buộc | Định dạng / Ghi chú |
|---|---|:---:|---|
| `hoTen` | `string` | ✔ | Họ và tên đầy đủ |
| `gioiTinh` | `string` | ✔ | `"M"` (Nam) hoặc `"F"` (Nữ) |
| `soDienThoai` | `string` | Không | Số điện thoại khách |
| `ngayThangNamSinhStr` | `string` | ✔ | `YYYY-MM-DD` |
| `ghiChu` | `string` | Không | Ghi chú tự do |
| `noiCuTru` | `int64` | Không | Mã nơi cư trú từ API 11 (chỉ truyền khi có giá trị nguyên dương) |
| `maTT` | `string` | Không | Mã tỉnh/thành phố từ API 7 |
| `maPX` | `string` | Không | Mã phường/xã từ API 8 |
| `diaChi` | `string` | Không | Địa chỉ chi tiết |
| `ngayDenCsltStr` | `string` | ✔ | `YYYY-MM-DD HH:mm:ss` (chỉ hôm nay hoặc hôm qua `UTC+7`) |
| `ngayDiDuKienStr` | `string` | ✔ | `YYYY-MM-DD HH:mm:ss` (`>= ngayDenCsltStr` và `>= hôm qua UTC+7`) |
| `soPhong` | `string` | ✔ (*) | **Bắt buộc** với cơ sở y tế |
| `lyDoCuTru` | `int64` | ✔ | Mã lý do cư trú từ API 9 (mặc định `18` — Chữa bệnh) |
| `lyDoChiTiet` | `string` | Không | Chỉ có giá trị khi `lyDoCuTru === 20` |
| `loaiGiayTo` | `int64` | ✔ | Mã loại giấy tờ từ API 10 (`1..8`, **cấm mã `9`**) |
| `soGiayTo` | `string` | ✔ | Số giấy tờ (theo quy tắc độ dài mục §5.3) |
| `anhTruocB64` | `string` | Không | Ảnh mặt trước giấy tờ Base64 (JPEG/PNG) — tùy chọn, cấm log |
| `anhSauB64` | `string` | Không | Ảnh mặt sau giấy tờ Base64 (JPEG/PNG) — tùy chọn, cấm log |

##### API 12 — Đổi ngày đi người Việt Nam (`POST /client-service/kbtt-vn/kbtt-3th/doi-ngay-tra-phong`)
| Tên trường | Kiểu | Bắt buộc | Định dạng / Ghi chú |
|---|---|:---:|---|
| `loai` | `string` | ✔ | `"TS"` (Trả sớm) hoặc `"GH"` (Gia hạn) |
| `soGiayTo` | `string` | ✔ | Số giấy tờ khớp với bản khai trước đó |
| `loaiGiayTo` | `int` | ✔ | Số nguyên `1..8` |
| `thoiGianStr` | `string` | Khi `GH` | `YYYY-MM-DD HH:mm:ss` (phải `> ngày đi hiện tại` và **`<= ngày đến CSLT + 30 ngày`**) |

##### API 13 — Đổi ngày đi người nước ngoài (`POST /client-service/kbtt/kbtt-3th/doi-ngay-tra-phong`)
| Tên trường | Kiểu | Bắt buộc | Định dạng / Ghi chú |
|---|---|:---:|---|
| `loai` | `string` | ✔ | `"TS"` (Trả sớm) hoặc `"GH"` (Gia hạn) |
| **`soHc`** | `string` | ✔ | Số hộ chiếu (**chú ý tên trường là `soHc`, KHÁC `soHoChieu` ở API 4!**) |
| `quocTich` | `string` | ✔ | Mã quốc tịch từ API 6 (vd `"D"`, `"USA"`, `"RUS"`) |
| `thoiGianStr` | `string` | Khi `GH` | `YYYY-MM-DD HH:mm:ss` (phải `> ngày đi hiện tại`) |
| `thoiHanTamTruVnStr` | `string` | Khi `GH` (*) | `YYYY-MM-DD HH:mm:ss` (**bắt buộc** khi bản ghi khai báo trước đó chưa có thời hạn tạm trú tại VN; nếu truyền phải **`>= hôm nay UTC+7`** và **`>= thời hạn tạm trú tại VN đã khai báo trước đó`**) |

> [!WARNING]
> **Bẫy phản hồi Cổng CSLT:** Cổng có thể trả HTTP status `200` nhưng JSON body mang `{ "code": "400", "message": "..." }`. `csltClient` bắt buộc kiểm tra đồng thời `res.ok` **và** `String(body.code) === "200"` (nếu trường `code` tồn tại).

### 5.3. Quy tắc Pre-validate tại Phần mềm (theo múi giờ Việt Nam `UTC+7`)

1. **Kiểm tra tĩnh (áp dụng ngay lúc Import/HIS & sửa Drawer):**
   - `hoTen` khác rỗng; `gioiTinh ∈ {"M", "F"}`; `ngayThangNamSinhStr` đúng định dạng lịch `YYYY-MM-DD`; `soPhong` bắt buộc khác rỗng (quy định cho cơ sở y tế).
   - **Với VN (`qt = 291`):** `loaiGiayTo` nguyên trong `1..8` (chặn mã `9`); `soGiayTo` chỉ gồm chữ cái và số (`/^[A-Za-z0-9]+$/`, không khoảng trắng/ký tự đặc biệt):
     - Loại `1` (Thẻ CCCD) & `8` (Thẻ Căn Cước): đúng **`12` chữ số**.
     - Loại `2` (Thẻ CMND): **`9` hoặc `12` chữ số**.
     - Loại `3` (GPLX) & `6` (Thẻ BHYT): tối đa **`20` ký tự**.
     - Loại `4` (Hộ chiếu): tối đa **`10` ký tự**.
     - `lyDoCuTru` là số nguyên dương; nếu `lyDoCuTru === 20` (*Mục đích khác*) thì **bắt buộc `lyDoChiTiet` khác rỗng** (ngược lại khi `lyDoCuTru !== 20` tự bỏ trống/không gửi `lyDoChiTiet` lên API 5); nếu truyền `noiCuTru` thì là số nguyên dương.
   - **Với NNN (`qt = 0`):** `quocTich` khác rỗng; `soHoChieu` chỉ chữ và số (`/^[A-Za-z0-9]+$/`); `loaiNgayThangNamSinh ∈ {"D", "Y"}`; `thoiHanTamTruStr` bắt buộc đúng `YYYY-MM-DD HH:mm:ss`.
   - `ngayDenCsltStr` và `ngayDiDuKienStr` bắt buộc đúng `YYYY-MM-DD HH:mm:ss` và `ngayDiDuKienStr >= ngayDenCsltStr`.
2. **Kiểm tra thời gian tương đối tại thời điểm đẩy cổng (`UTC+7`) & Chống trùng lô:**
   - Khi **Khai báo (`declare` — API 4/5):**
     - Ngày của `ngayDenCsltStr` chỉ được là **hôm nay hoặc hôm qua** theo giờ Việt Nam (`UTC+7`). Nếu `< hôm qua UTC+7` → gắn lỗi chặn **`CSLT_ARRIVAL_EXPIRED`** (chỉ cho Xuất Excel hoặc `manual_confirm`).
     - Ngày của `ngayDiDuKienStr` phải **`>= ngày hôm qua`** (`UTC+7`).
     - Với API 4 (NNN): ngày của `thoiHanTamTruStr` phải **`>= ngày hôm nay`** (`UTC+7`).
   - Khi **Đổi ngày đi (`checkout` = `TS` / `extend` = `GH` — API 12/13):**
     - Bắt buộc hồ sơ đang ở trạng thái **`sent` hoặc `extended`** (`Q16`).
     - `loai ∈ {"TS", "GH"}`.
     - Khi **`loai === "GH"`**:
       - Bắt buộc `thoiGianStr` hợp lệ `YYYY-MM-DD HH:mm:ss` và **`thoiGianStr > ngayDiDuKienStr` hiện tại**.
       - **Khách Việt Nam (API 12 `GH` — `Q22`):** ngày của `thoiGianStr` **không được vượt quá `30` ngày dương lịch kể từ ngày đến CSLT** (`YYYY-MM-DD` của `thoiGianStr <= addDays(YYYY-MM-DD của ngayDenCsltStr, 30)`).
       - **Người nước ngoài (API 13 `GH`):** nếu hồ sơ khai báo trước đó chưa có `thoiHanTamTruStr` thì **bắt buộc nhập `thoiHanTamTruVnStr`**; nếu có `thoiHanTamTruVnStr` thì bắt buộc hợp lệ `YYYY-MM-DD HH:mm:ss`, **`>= ngày hiện tại (UTC+7)`** VÀ **`>= thoiHanTamTruStr` đã khai báo trước đó**.
   - **Chống trùng giấy tờ trong cùng đợt gửi:** chặn các dòng trùng `soGiayTo` (VN, không phân biệt hoa/thường) hoặc trùng cặp `soHoChieu|quocTich` / `soHc|quocTich` (NNN) trong cùng một lệnh gửi.

### 5.4. Phiên OAuth2 Theo Từng Người Dùng, Chia Lô & Chống Gửi Trùng

1. **Phiên OAuth2 trên RAM (`csltSessionStore`):**
   - Lưu tách biệt theo tài khoản đăng nhập phần mềm (`ownerKey = "u:<username>"`).
   - Kiểm tra mảng `Authorities` phải chứa `"kbtt:create-3th"`; nếu thiếu thì cảnh báo trên UI và chặn HTTP `403 FORBIDDEN` khi gửi thật.
   - Dùng **per-user Refresh Mutex** để khi nhiều request chạm ngưỡng `Exp - nowSec <= 60` chỉ gọi API 2 đúng 1 lần.
   - Tự động gọi API 3 Revoke (best-effort) khi: bấm Ngắt kết nối, đăng nhập tài khoản CSLT khác đè lên, đăng xuất khỏi webapp (`POST /api/auth/logout`), phiên không hoạt động quá `CSLT_SESSION_IDLE_TTL_MS`, hoặc tiến trình Node nhận `SIGINT`/`SIGTERM`.
2. **Chiến lược đẩy lô an toàn (`csltPortalService`):**
   - Khóa `in-flight lock` theo `ownerKey` khi `dryRun === false` (trả `409 CONFLICT` nếu bấm gửi đúp khi lô trước chưa xong).
   - Chặn cứng gửi thật lên `demo` (mục §8 #2) trước khi chuyển trạng thái `sending`.
   - Trước khi gọi HTTP thật, lưu `previous_status` và đặt `status = 'sending'` trong DB.
   - Chia mảng bản ghi hợp lệ theo `CSLT_BATCH_SIZE` (mặc định `50`).
   - Nếu gặp `401` giữa chừng → tự Refresh Token 1 lần rồi gửi lại lô đó.
   - Nếu một lô `> 1` bản ghi bị cổng trả lỗi nghiệp vụ `400` (`PORTAL_VALIDATION`) → **tự động tách gửi lẻ từng bản ghi `[item]`** (`fallbackSingleOn400`) để các hồ sơ hợp lệ trong lô vẫn lên cổng thành công và bắt chính xác thông báo lỗi cho từng hồ sơ bị từ chối.
   - **TUYỆT ĐỐI KHÔNG retry và KHÔNG tách lẻ** khi gặp **timeout, lỗi mạng hoặc `5xx`**: lập tức dừng các lô kế tiếp và đánh dấu các hồ sơ chưa gửi là `skipped` (trả về `previous_status` nếu chưa từng gọi HTTP cho lô đó) để nhân viên kiểm tra trước, tránh khai báo trùng lặp.

---

## 6. Đặc Tả 2 Biểu Mẫu Xuất Excel

1. **Mẫu Chuẩn Cổng BCA (`GET /api/cslt/export/bca-excel` — `Q21`, `Q25`):**
   - **Bắt buộc truyền tham số `qt=291` (Việt Nam) hoặc `qt=0` (Nước ngoài)**; hỗ trợ xuất theo danh sách `ids=...` hoặc theo bộ lọc hiện tại (`tab`, `khoaId`, `batchId`, `fromDate`, `toDate`, `q`).
   - Dựng trực tiếp từ 2 file mẫu gốc Bộ Công An tại [`server/assets/cslt-templates/tblt_vn_import.xlsx`](file:///g:/KSKLaiXe/server/assets/cslt-templates/tblt_vn_import.xlsx) (4 sheet, 19 cột) và [`server/assets/cslt-templates/tblt_nn_import.xlsx`](file:///g:/KSKLaiXe/server/assets/cslt-templates/tblt_nn_import.xlsx) (2 sheet: sheet 1 là `Lookup`, sheet 2 là `KBTT` — bắt buộc lấy theo tên `'KBTT'`, 12 cột).
   - **Xử lý an toàn đường dẫn & chống OOM `exceljs` (`Q25`):**
     - Hàm `resolveCsltTemplatesDir()` phải tự dò đúng thư mục `server/assets/cslt-templates/` ở cả 2 chế độ chạy `src/` lẫn bản build `dist/` (vì `tsc` không tự sao chép `server/assets/`).
     - Trước khi nạp buffer `.xlsx` vào `exceljs` (cả lúc **Export** lẫn **Import**), tự động thu gọn mọi dải `<dataValidation sqref="...1048576">` trong `xl/worksheets/sheet*.xml` về `...2000` trên buffer ZIP trong RAM (giữ nguyên file mẫu gốc trong repo và vẫn giữ dropdown Excel cho 2.000 dòng, tránh OOM 8,38 triệu mục của `exceljs`).
   - Giữ nguyên 100% tiêu đề gốc và các sheet danh mục tra cứu; **ghi đè dòng chỉ số cột** (`"1".."19"` ở dòng `4` mẫu VN, xóa highlight `[EXAMPLE]`; `"1".."12"` ở dòng `3` mẫu NNN, xóa `[TEST] SAMPLE`) và **ghi dữ liệu bệnh nhân từ dòng `5` (VN) / dòng `4` (NNN)** bằng cách gán trực tiếp `worksheet.getRow(rowIdx)` (KHÔNG dùng `addRow()` trên `KBTT` vì file mẫu gốc có sẵn 653 dòng style rỗng). Toàn bộ ô dữ liệu định dạng chuỗi `numFmt = '@'`, font `Times New Roman` cỡ `11`, viền `thin`.
   - **Tuyệt đối không có cột `SoBenhAn` hay `PortalStatus`**.
2. **Mẫu Excel Đối Soát Nội Bộ (`GET /api/cslt/export/reconcile-excel`):**
   - Hỗ trợ lọc theo `qt=291|0` (mặc định tách sheet `CSLT_DOI_SOAT_VN` hoặc `CSLT_DOI_SOAT_NNN` theo `qt`), `ids=...` hoặc bộ lọc hiện tại.
   - Ghi toàn bộ các cột dữ liệu chuẩn hóa (`numFmt = '@'`), kèm nhóm cột đối soát & khôi phục chính xác: `SO_BENH_AN`, `NGAY_GIO_DEN_GOC`, `NGAY_GIO_DI_GOC`, `THOI_HAN_TAM_TRU_GOC`, `MOI_TRUONG_CONG`, `TRANG_THAI_CONG`, `HANH_DONG_CUOI`, `GIA_HAN_DEN`, `THOI_GIAN_CAP_NHAT`, `NGUOI_THAO_TAC`, `CHI_TIET_LOI_PHAN_HOI`.
   - Có thể mở sửa trực tiếp dữ liệu lỗi rồi nạp lại vào chức năng **Import Excel** của màn hình Lưu trú mà không cần xóa các cột đối soát ở cuối.

---

## 7. Hợp Đồng API Nội Bộ & Phân Quyền RBAC (v1.3)

> [!IMPORTANT]
> **Hai chốt chặn kỹ thuật bắt buộc trong `server/src/app.ts` & `routes/`:**
> 1. **Phân quyền RBAC theo từng route (`docs/ARCHITECTURE.md §4`):** Thay thế hoàn toàn cơ chế `adminOnlyApi` hardcode 3 tài khoản quản trị trước đây. Gắn middleware `requirePermission('<code>')` **trực tiếp trên từng route handler** (TUYỆT ĐỐI không dùng `router.use(requirePermission(...))` trên router gắn ở gốc `/api` không có prefix để tránh chặn lây sang các router khác). Thiếu quyền trả thống nhất **`HTTP 403 FORBIDDEN_PERMISSION`**; tài khoản bị khóa trả **`HTTP 401 ACCOUNT_DISABLED`**.
> 2. **KHÔNG thêm trường vào `GET /api/config`:** Bộ test S12 (`server/src/routes/auth.test.ts`) khóa cứng `GET /api/config` chỉ trả đúng 4 trường `{ appEnv, facilityId, facilityName, baseUrlHost }`. Mọi thông tin môi trường CSLT (`csltEnv`, `csltBaseUrlHost`, `hisConfigured`, `csltConfigured`) trả qua **`GET /api/cslt/session`**.

- **Phân quyền 7 mã quyền Phân hệ Lưu trú CSLT (`requireAuth` + CSRF `X-Requested-With: gksk` + `requirePermission`):**
  - **Quyền `cslt.view`:**
    - `GET /api/cslt/session` → trả `{ csltEnv, csltBaseUrlHost, hisConfigured, csltConfigured, authenticated, session: { csltUsername, csltId, maTTCuaCslt, maPxCuaCslt, authorities, hasCreateAuthority, expiresAt } | null }` *(kể cả khi user chưa đăng nhập CSLT vẫn trả đủ `csltEnv`, `csltBaseUrlHost`, `hisConfigured`, `csltConfigured`; không bao giờ trả token/secret)*.
    - `POST /api/cslt/session/login` (`{ username, password }`) · `POST /api/cslt/session/logout` (gọi API 3 Revoke best-effort).
    - `POST /api/cslt/check-connection` — kiểm tra nhanh: (1) 3 bảng `gksk_cslt_*` trong MSSQL, (2) kết nối mạng tới API HIS/C#, (3) thông mạng HTTPS & danh mục công khai Cổng BCA (API 10), và (4) tình trạng hiệu lực + quyền `kbtt:create-3th` của chính phiên CSLT cá nhân *(không lộ `HIS_API_KEY`, `CSLT_BASIC_AUTH_*`, `AccessToken`, `RefreshToken`)*.
    - `GET /api/cslt/catalogs/:type` (`departments` gồm 31 Khoa/Phòng + `0` Toàn viện = 32 mục; và API 6–11: `quoc-tich`, `tinh-tp`, `phuong-xa?maTT=...`, `ly-do-cu-tru`, `loai-giay-to`, `noi-cu-tru`).
    - `GET /api/cslt/batches` · `GET /api/cslt/cases` (`?tab=all|unsent|sent|attention|checked_out|extended&qt=291|0&khoaId=&batchId=&fromDate=&toDate=&q=&page=&pageSize=` → trả `{ items[], total, page, pageSize, counts: { all, unsent, sent, attention, checked_out, extended, invalid, failed, sending } }`) · `GET /api/cslt/cases/:id` (đủ trường + payload xem trước đã cô lập `SoBenhAn` + `submissions[]`).
  - **Quyền `cslt.sync`:** `POST /api/cslt/sync/his-preview` (`{ fromDate, toDate, khoaId: number | null, qt: 291 | 0 }`) · `POST /api/cslt/sync/excel-preview` (`multipart/form-data`, trường `file`, ≤ 5 MB, ≤ 2.000 dòng, tự nhận diện `qt`) · `POST /api/cslt/sync/commit` (`{ sourceType, sourceLabel, qt, overwriteEmpty?: boolean, items: [...] }`).
  - **Quyền `cslt.edit`:** `PATCH /api/cslt/cases/:id` (chỉ `invalid | unsent | failed`; trả `409 CSLT_CASE_LOCKED` nếu đã đẩy/`sending`) · `POST /api/cslt/cases/bulk-expected-departure` (`{ ids, mode, days?, fixedDateTime?, overwriteExisting? }`).
  - **Quyền `cslt.delete`:** `DELETE /api/cslt/cases/:id` (chỉ `invalid | unsent | failed`; trả `409 CSLT_CASE_LOCKED` nếu `sending | sent | checked_out | extended` — `Q24`).
  - **Quyền `cslt.manual_confirm`:** `POST /api/cslt/cases/:id/manual-confirm` (`{ note }` tối thiểu 5 ký tự).
  - **Quyền `cslt.submit`:** `POST /api/cslt/submit`:
    - Request body: `{ action: 'declare' | 'checkout' | 'extend', caseIds: number[], dryRun: boolean, confirmProduction?: boolean, extendOptions?: { thoiGianStr: string, thoiHanTamTruVnStr?: string } }`.
    - **Quy tắc trộn lẫn VN / NNN (`Q23`):** với `declare` và `checkout` (`TS`), backend tự tách 2 nhóm chạy tuần tự đúng API VN (`5`/`12`) và NNN (`4`/`13`); riêng `extend` (`GH`) **từ chối HTTP `400 CSLT_MIXED_QT_NOT_ALLOWED`** nếu danh sách `caseIds` chứa cả VN lẫn NNN (yêu cầu gia hạn riêng từng nhóm quốc tịch).
    - Khi `dryRun === false` và `CSLT_ENV === 'production'`, bắt buộc `confirmProduction === true` (thiếu trả `400 CSLT_PROD_CONFIRM_REQUIRED`).
  - **Quyền `cslt.export`:** `GET /api/cslt/export/bca-excel` (`?qt=291|0&ids=...` hoặc bộ lọc hiện tại) · `GET /api/cslt/export/reconcile-excel` (`?qt=291|0&ids=...` hoặc bộ lọc hiện tại).
- **Quyền cấu hình nóng máy chủ (`system.config_cslt` — `requirePermission('system.config_cslt')`):**
  - `GET /api/system/cslt-config` và `PUT /api/system/cslt-config`: xem tóm tắt cấu hình máy chủ (`hisApiServerUrl`, `hasHisApiKey`, `csltEnv`, `csltBaseUrl`, `hasBasicAuthToken`, `hasBasicAuthRefresh` — **không** trả secret) và cập nhật nóng trên RAM + lưu an toàn vào `.env` (hoặc `action: 'reload_env'`).
  - **Quy tắc an toàn khi đổi nóng cấu hình CSLT:** nếu `CSLT_ENV === 'production'` thì bắt buộc `csltBaseUrl` dùng `https://` *(ngoại lệ duy nhất cho phép `http://` loopback `127.0.0.1`/`localhost`/`::1` chỉ khi `APP_ENV === 'test'`)*; khi `csltEnv`, `csltBaseUrl`, `basicAuthToken` hoặc `basicAuthRefresh` thay đổi, server **bắt buộc thu hồi (best-effort theo cấu hình cũ) & xóa toàn bộ phiên CSLT đang hoạt động trong `csltSessionStore`** và **xóa trắng cache danh mục API 6–11** để không bao giờ dùng token/danh mục `demo` sang `production` hoặc ngược lại.

---

## 8. Quy Tắc Bảo Mật, Chống Gửi Nhầm Môi Trường & Kiểm Thử

1. **Cấm log PII, Bí mật & URL chứa Query Token:**
   - `logger.ts` bắt buộc redact toàn bộ `AccessToken`, `RefreshToken`, `accessToken`, `refreshToken`, `refresh_token`, `access_token`, `basicAuthToken`, `basicAuthRefresh`, `hisApiKey`, `x-api-key`, `X-Api-Key`, `CSLT_BASIC_AUTH_TOKEN`, `CSLT_BASIC_AUTH_REFRESH`, `HIS_API_KEY`, `CSHARP_API_KEY`, `caseFields`, `case_fields_json`, `anhHoChieuB64`, `anhTruocB64`, `anhSauB64`, `hoTen`, `TenBenhNhan`, `soGiayTo`, `SoGiayTo`, `soHoChieu`, `SoHoChieu`, `soHc`, `soDienThoai`, `SoDienThoai`, `diaChi`, `DiaChiChiTiet`.
   - **CẤM log full URL / query string ở API 2 & API 3:** vì `refresh_token` (API 2) và `access_token` (API 3) nằm trực tiếp trên URL query string, `csltClient` tuyệt đối **không** được log `url`, `err.config.url`, `fullUrl`, hay query string; chỉ log hằng số đường dẫn tĩnh (vd `/authorization-service/oauth/refresh-token`, `/authorization-service/oauth/revoke`).
   - Log vận hành chỉ ghi `actorUsername`, `csltId`, `env`, `action`, `dryRun`, số lượng `total/valid/sent/failed/skipped` và thời gian xử lý.
2. **Chặn cứng dữ liệu thật lên môi trường `demo` (`Q19`):**
   - Khi `CSLT_ENV === 'demo'`, backend **từ chối cứng mọi yêu cầu gửi thật (`dryRun = false`)** chứa hồ sơ không phải dữ liệu giả (so khớp không phân biệt hoa/thường sau `.trim()`: yêu cầu `SoBenhAn` bắt đầu bằng `TESTBA` **hoặc** `HoTen` bắt đầu bằng `TEST` / `[TEST]`, trả HTTP `400 CSLT_DEMO_REAL_DATA_BLOCKED`).
   - Yêu cầu kiểm tra trước (`dryRun = true`) vẫn được phép chạy cục bộ để kiểm thử validate mà không gọi mạng tới cổng BCA.
3. **Banner cảnh báo & Hộp xác nhận Production phụ thuộc `CSLT_ENV` (`Q19`):**
   - Trên màn hình `/cslt`, banner cảnh báo đỏ và checkbox bắt buộc xác nhận gửi thật phải dựa vào **`CSLT_ENV === 'production'`** (lấy từ `GET /api/cslt/session`, không phụ thuộc biến `APP_ENV` của phân hệ GKSK Lái xe).
4. **Kiểm thử tự động (`npm test`), Cô lập `dev:mock` & Bằng chứng `TEST*` (`Q26`):**
   - `npm test` chạy 100% trên `InMemoryRepositories` và Mock HIS / Mock CSLT (`tools/mock-gksk-api`).
   - `npm run dev:mock` chạy qua launcher Node `scripts/dev-mock.mjs` (tương thích Windows) tự ghi đè biến môi trường (`GKSK_BASE_URL`, `HIS_API_SERVER_URL`, `CSLT_BASE_URL` → `http://127.0.0.1:4010`, `GKSK_USE_IN_MEMORY_DB=1`, `APP_ENV=test`, `CSLT_ENV` mặc định `demo` — cho phép truyền `CSLT_ENV=production` khi chụp ảnh banner S6, cùng 2 khóa Basic Auth giả), đảm bảo **tuyệt đối không chạm HIS/CSLT/MSSQL thật** ngay cả khi `.env` đang trỏ máy chủ thật.
   - Mọi ảnh chụp màn hình (`*.png`), file mẫu và file log trong `docs/evidence/CSLT-*` **chỉ được chứa dữ liệu giả `TEST*` / `TESTBA*`**. Chi tiết ma trận kiểm thử xem [`docs/TEST-PLAN.md §8`](file:///g:/KSKLaiXe/docs/TEST-PLAN.md).
