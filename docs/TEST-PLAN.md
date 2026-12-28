# TEST-PLAN.md — Kế hoạch kiểm thử

## 1. Chiến lược

| Tầng | Công cụ | Phạm vi | Chạy khi |
|---|---|---|---|
| Đơn vị | Vitest | `shared` (normalize/validate), `gksk/xml\|envelope\|signature\|retry` | Mọi bước (`npm test`) |
| Tích hợp API | Vitest + Supertest + **mock API** + **`InMemoryRepositories`** | routes, services (`importService`, `exportService`, `sendService`), `gkskClient` | Mọi bước từ S6 (`npm test` — **không chạm MSSQL thật**) |
| Tích hợp MSSQL | Vitest (`npm run test:mssql`) | `MssqlRepositories` & migration `gksk_*` trên DB test | Khi cấu hình `TEST_MSSQL_*` / trước S18 |
| Component | Vitest + Testing Library | đăng nhập, import Excel ghi đè thông minh, danh sách đối soát, Drawer chi tiết chỉ đọc | S13–S16 |
| E2E | Playwright (chạy với `dev:mock` cô lập) | 3 luồng chính (Import → Đối soát/Xuất XML/ZIP/Excel → Đẩy cổng & Import đè sửa lỗi); `npm run test:e2e` luôn tự khởi chạy `tests/e2e/dev-mock-server.ts` cô lập (`reuseExistingServer: false`, `InMemoryRepositories` + `mock-gksk-api`), tự chọn bộ 3 cổng loopback trống (ưu tiên `4110`/`3101`/`5273`, fallback cổng ephemeral nếu bận) để không bao giờ đụng hoặc dùng nhầm phiên `npm run dev` / `npm run dev:mock` đang mở | S17 |
| Thủ công trên máy chủ thật | Postman collection + webapp + MSSQL thật | đối chiếu hành vi thật | S18 |

Nguyên tắc: (1) test đơn vị **không** phụ thuộc múi giờ/đồng hồ/ngẫu nhiên; (2) `npm test` dùng mock API và `InMemoryRepositories`, **không** mạng thật và **không** đụng vào MSSQL đang vận hành; (3) mọi lỗi từng gặp thêm một test hồi quy; (4) không snapshot dữ liệu cá nhân thật.

## 2. Fixtures (sinh bằng `tests/fixtures/make-fixtures.ts`)

Cơ sở dùng cho test: `facilityId=75001`, `today=2026-11-23`.

### 2.1 Excel

| File | Nội dung | Kết quả kỳ vọng khi import |
|---|---|---|
| `ok_5rows.xlsx` | 5 dòng hợp lệ, `SO` khác nhau, `SOCMND_PASSPORT=TESTGKSK01…05` | 5 ✅ (`ready`), `conflictMode='new'`, `defaultSelected=true` |
| `mixed_valid_invalid.xlsx` | 3 dòng hợp lệ + 2 dòng sai ngày sinh (nhưng có `SO`) + 1 dòng trống `SO` | 5 dòng có `SO` đều `defaultSelected=true` để lưu đủ quân số đối soát (3 `ready`, 2 `invalid`); 1 dòng thiếu `SO` có `canCommit=false` |
| `reimport_overwrite.xlsx` | Chứa 4 dòng trùng `SO` với DB: (1) giấy cũ đang `invalid` đã sửa đúng, (2) giấy cũ đang `rejected` đã sửa đúng, (3) giấy cũ đã `accepted` giữ nguyên dữ liệu, (4) giấy cũ đã `accepted` nhưng sửa `HOTEN` | (1)&(2) `overwrite_pending`, `defaultSelected=true`; (3) `accepted_unchanged`, `defaultSelected=false`; (4) `accepted_modified`, cảnh báo `LOCAL_SO_ACCEPTED_MODIFIED`, `defaultSelected=false` |
| `leading_zero.xlsx` | CCCD `079000012345`: dòng 2 ô **số**, dòng 3 ô **chuỗi** | Dòng 3 giữ `079000012345`. Dòng 2 mất số 0 → `11 chữ số` → `GKSK_ID_INVALID` (cảnh báo) — ghi rõ trong báo cáo |
| `dates_mixed.xlsx` | `NGAYSINH` là `Date`, serial `33014`, chuỗi `21/5/1990`, chuỗi `1990-05-21` | Cả 4 → `21/05/1990` |
| `dates_bad.xlsx` | `31/02/1990`, `1899-12-31`, `abc`, năm 2027 | 4 dòng ⛔ `GKSK_NGAYSINH_INVALID` (lưu vào DB ở trạng thái `invalid` để đối soát) |
| `missing_required_col.xlsx` | Không có cột `KETLUAN` | Từ chối cả file, nêu `KETLUAN` |
| `extra_cols_reordered.xlsx` | Thứ tự cột đảo, thêm cột `GHICHU` (hoặc 6 cột đối soát của file Xuất Excel đối soát) | Import đủ; báo cáo liệt kê cột thêm là cột bị bỏ qua, không báo lỗi |
| `blank_rows.xlsx` | Dòng trống xen kẽ | Bỏ dòng trống; `rowNumber` vẫn là số dòng Excel thật |
| `formulas.xlsx` | `HOTEN` = công thức `="TEST "&"A"` | `HOTEN = "TEST A"` |
| `dup_so.xlsx` | 2 dòng cùng `SO` trong 1 file | Dòng sau có `LOCAL_SO_DUPLICATE_IN_BATCH`, chỉ cho chọn lưu dòng cuối của `SO` đó |
| `facility_mismatch.xlsx` | Cột `IDBENHVIEN=75999` | Dòng đó ⛔ `LOCAL_FACILITY_MISMATCH` |
| `alias_gioitinh.xlsx` | Cột tiêu đề `GIOITINH` (không có `GIOITINHVAL`) | Nhận như `GIOITINHVAL`; có cả hai cột → `GIOITINHVAL` thắng, báo `GIOITINH` bị bỏ qua |
| `over_length.xlsx` | `NOICAP` 31 ký tự, `SOCMND_PASSPORT` 13 ký tự | ⚠️ `LOCAL_FIELD_OVER_SPEC` (không chặn), XML vẫn dựng đủ |
| `enum_variants.xlsx` | `GIOITINHVAL`=`Nam`,`nữ`,`M`; `KETLUAN`=`a0-1`,`A0–2` (gạch dài) | `0`,`1`,`0`; `A0-1`,`A0-2` |
| `too_many_rows.xlsx` | 1001 dòng | Từ chối cả file |
| `big_1000.xlsx` | 1000 dòng hợp lệ | Thành công < 10 s |
| `not_xlsx.xlsx` | file `.csv`/ảnh/`.xls` đổi đuôi | `415`/`400`, không crash |
| `empty.xlsx` | Chỉ có dòng tiêu đề | 0 dòng, thông báo "không có dữ liệu" |

### 2.2 Bản ghi mẫu & XML
- `record_ok.json` (DATA-SPEC §6), `record_special_chars.json` (có `& < > " '`, tiếng Việt, xuống dòng).
- `expected_ok.xml` — XML đúng cho `record_ok.json`.

## 3. Ma trận ca kiểm thử

### 3.1 `validate` (S3) — mỗi hàng ≥ 1 ca kích hoạt + 1 ca sát biên không kích hoạt

| Mã | Ca kích hoạt | Ca sát biên (không kích hoạt) |
|---|---|---|
| `GKSK_SO_MISSING` | `SO=""`, `"   "` | `SO="A"` |
| `GKSK_SO_TOO_LONG` | 31 ký tự | 30 ký tự (kèm `LOCAL_SO_OVER_20` info), 21 ký tự `00001/GKSKLX/34001/20` (info) |
| `GKSK_HOTEN_INVALID` | `""`, 256 ký tự | 255 ký tự |
| `GKSK_ID_MISSING` | `""` | `TESTGKSK01` |
| `GKSK_NGAYSINH_INVALID` | `31/02/1990`, `01/01/1899`, `abc`, `""`, năm 2027 | `01/01/1900`, `29/02/2024`, hôm nay |
| `GKSK_NGAYKETLUAN_INVALID` | `""`, `32/01/2026` | `06/11/2026` |
| `GKSK_KETLUAN_MISSING` | `""` | `A0-1` |
| `GKSK_FACILITY_MISMATCH` | `IDBENHVIEN=75999` | `75001` |
| `GKSK_KETLUAN_UNKNOWN` (W) | `A0-4`, `OK` | `A0-1`,`A0-2`,`A0-3` |
| `GKSK_GIOITINH_UNKNOWN` (W) | `2`, `X` | `0`, `1`, rỗng |
| `GKSK_NONGDOCON_INVALID` (W) | `abc`, `1.2.3`, `-1` | `0`, `0,25`, `0.25`, rỗng |
| `GKSK_DVINONGDOCON_INVALID` (W) | `2` | `0`, `1`, rỗng |
| `GKSK_MATUY_INVALID` (W) | `2` | `0`, `1` |
| `GKSK_DATE_INVALID` (W) | `NGAYKHAM=abc` | `NGAYKHAM=""` (trống không cảnh báo) |
| `GKSK_ID_INVALID` (W) | `000000000000`, 10 số, 11 số | `079000012345`, 9 số `012345678` |
| `LOCAL_FIELD_OVER_SPEC` | `SOCMND_PASSPORT` 13 ký tự, `NOICAP` 31, `HANGBANGLAI` 11, `MATINH_THUONGTRU` 11, `DVINONGDOCON` 2 ký tự | cùng thẻ ở đúng độ dài Max |
| `LOCAL_SO_FORMAT` (info) | `TEST.75001.1`, `1/GKSKLX/75001/26` | `00001/GKSKLX/75001/26` |
| `LOCAL_BHXH_REQUIRED_EMPTY` (info) | `DIACHITHUONGTRU=""`, `NGAYKHAM=""` (gộp 1 dòng) | `NGAYKHAMLAI`,`LYDO`,`TINHTRANGBENH` trống → **không** báo |
| `LOCAL_ID_CREATES_PERSON` | 12 số, 9 số | `TESTGKSK01`, 10 số |
| `LOCAL_KETLUAN_A03_NO_RECHECK` | `A0-3` + `NGAYKHAMLAI=""` | `A0-3` + có ngày |
| `LOCAL_NGAYKETLUAN_BEFORE_NGAYKHAM` | kết luận < khám | bằng nhau |

### 3.2 `xml/envelope/signature` (S4–S5): xem bước trong IMPLEMENTATION-PLAN.

### 3.3 `gkskClient` + retry (S7) — dùng mock có chế độ lỗi

| Kịch bản | Mock | Kỳ vọng |
|---|---|---|
| Thành công + `GKSK_UNSIGNED` | bình thường | `kind=accepted`, warnings có `GKSK_UNSIGNED` |
| Bị từ chối | `IDBENHVIEN` khác | `kind=rejected`, errors `GKSK_FACILITY_MISMATCH`, **không retry** |
| Timeout lần 1 | `fail timeout ×1` | thành công lần 2; 2 request push có **cùng `msg_id`, `send_datetime`, `data`, `signature`**; có 1 request status 404 ở giữa |
| Mất phản hồi nhưng server đã xử lý | mock xử lý rồi hủy kết nối | status 200 → trả kết quả, **không push lần 2** |
| 429 | `Retry-After: 2` ×1 | chờ 2 s (đồng hồ giả), push lại cùng `msg_id` |
| 500 liên tục | `500 ×4` | `kind=transient` sau 3 lần thử, đúng khoảng chờ 5/15/45 s |
| 403 hết hạn | `403-once` | login lại 1 lần, push lại thành công |
| 403 kéo dài | `403 ×2` | `kind=config` |
| Login sai | — | `kind=config`, không retry, không có token trong thông điệp |
| 400 envelope | mock ép `CM_INVALID_REQUEST` | `kind=config` (lỗi lập trình), không retry |
| 409 trùng `msg_id` | mock ép | sinh `msg_id` mới, thử đúng 1 lần |
| `ref_msg_id` lệch | mock ép | báo lỗi bất thường, không ghi đè kết quả |
| Phản hồi lạ (thiếu `warnings`, thêm trường mới) | mock ép | parse khoan dung, không ném lỗi |

### 3.4 Dịch vụ gửi & Xuất đối soát (S9–S11)
Theo bước S9–S11. Thêm:
- Giữa lúc gửi batch, dừng tiến trình giả lập (gọi hàm `recoverOnStartup`) → giấy `sending` về `error`.
- Xuất Excel đối soát sau khi gửi batch (gồm cả giấy `accepted`, `rejected`, `invalid`, `ready`) → file `.xlsx` chứa đúng trạng thái tiếng Việt, `msg_id`, `server_certificate_id`, chi tiết lỗi; sửa dòng `invalid`/`rejected` ngay trên file Excel đối soát đó rồi Import ngược lại → dòng đã sửa cập nhật thành `ready`, các dòng `accepted` không đổi tự động có `defaultSelected=false`.

### 3.5 Bảo mật (S12, S17)
Xem §6.

## 4. Chạy kịch bản Postman trên mock (S6)

Mock phải làm cho các assertion của collection `docs/reference/GKSK_LAI_XE_API_postman_collection.json` **đạt** khi chạy bằng Postman CLI trỏ `baseUrl` vào mock (hoặc bộ test Vitest tương đương tái hiện đầy đủ các kịch bản 1.1 → 4.6):

```
postman collection run docs/reference/GKSK_LAI_XE_API_postman_collection.json \
  -e docs/reference/GKSK_LAI_XE_API_postman_environment_example.json \
  --env-var "baseUrl=http://localhost:4010" --env-var "username=75001" \
  --env-var "password=mock" --env-var "senderId=75001"
```
Ghi chú: request 2.5 bị bỏ qua khi `dataBase64` trống; 4.6 trả HTTP 400 là **đúng**.

## 5. Kiểm thử thủ công trên máy chủ kiểm thử thật & MSSQL thật (S18)

Điều kiện: kết nối MSSQL trên server hiện tại + tài khoản & `baseUrl` **kiểm thử**; `APP_ENV=test`; `GKSK_FACILITY_ID` = mã CSYT của tài khoản. Chỉ dữ liệu `TEST.`, số giấy tờ `TESTGKSK01…`.

| # | Việc làm trong webapp | Kết quả mong đợi | Đạt? | Ghi chú |
|---|---|---|---|---|
| 1 | Khởi động server với MSSQL; đăng nhập app; kiểm `/api/config` | 4 bảng `gksk_*` được tạo trên MSSQL; hiện mã CSYT, không lộ mật khẩu/DB | ☑ | `001_init` tạo đủ 4 bảng `dbo.gksk_*` & 3 chỉ mục `ix_gksk_*` |
| 2 | Tải file mẫu Excel → tạo 1 dòng `TEST.` → Import vào app → Mở Drawer xem trước XML → Tải `<SO>.xml` & tải `.zip` | XML đúng DATA-SPEC §4; mở được bằng trình duyệt | ☑ | `TEST.75001.S18.01.xml` đủ 25 thẻ gốc `<root>` |
| 3 | Đẩy cổng giấy đó | Chuyển sang tab **Đã đẩy thành công** (`accepted`) + `GKSK_UNSIGNED` (mức thông tin) | ☑ | `accepted` + `GKSK_UNSIGNED`; gửi trùng `msg_id` trả cùng `submission_id` |
| 4 | Mở Drawer chi tiết → bấm "Tra trạng thái" của lần gửi | `data` y hệt lúc gửi | ☑ | `GET /status` trả HTTP 200 `CM_SUCCESS` khớp 100% `data` |
| 5 | Import lại đúng file Excel cũ chưa sửa | Dòng đó hiện `Đã đẩy - Không đổi` và mặc định **bỏ chọn** | ☑ | `conflictMode='accepted_unchanged'`, `defaultSelected=false` |
| 6 | Sửa `HOTEN` của cùng `SO` trên file Excel → Import lại → chủ động tick chọn ghi đè → Đẩy cổng lại | `accepted`, **cùng `certificate_id`**, `msg_id` mới | ☑ | Giữ nguyên `certificate_id`, `msg_id` mới + `GKSK_STATE_ADD_EXISTS` |
| 7 | Import `ok_5rows.xlsx` → Đẩy cổng cả 5 → Bấm "Xuất Excel đối soát" | Cả 5 `accepted`; file Excel đối soát có đủ `msg_id`, `certificate_id`, trạng thái | ☑ | 5/5 `accepted`; xuất `GKSK_doi_soat_S18.xlsx` (29 cột) |
| 8 | Gửi giấy với `IDBENHVIEN` khác (chỉnh trực tiếp DB/test hook, **không** qua UI) | `rejected` `GKSK_FACILITY_MISMATCH` | ☑ | Đạt đủ 4 loại `rejected`: `GKSK_FACILITY_MISMATCH`, `GKSK_SO_TOO_LONG`, `GKSK_NGAYSINH_INVALID`, `GKSK_XML_INVALID` |
| 9 | Import 1 dòng có `KETLUAN` = `A0-9` → Đẩy cổng | `accepted` + `GKSK_KETLUAN_UNKNOWN` | ☑ | `TEST.75001.S18.KL09` `accepted` + `GKSK_KETLUAN_UNKNOWN` |
| 10 | Thẻ rỗng (`NGAYKHAMLAI` trống): kiểm `<TAG></TAG>` có được nhận | `accepted`, không cảnh báo lạ → **chốt OPEN-QUESTIONS Q2** | ☑ | **Chốt Q2**: xuất đủ 25 thẻ, thẻ rỗng `<TAG></TAG>` |
| 11 | Trường dài hơn Max (import `NOICAP` 31 ký tự) → Đẩy cổng | `accepted` + `GKSK_FIELD_TOO_LONG` field `NOICAP`; giấy lưu nguyên. Thử thêm 1 giá trị đúng 30 ký tự **có dấu tiếng Việt** để xác nhận đếm theo ký tự hay byte → **chốt Q13** | ☑ | 31 ký tự → `GKSK_FIELD_TOO_LONG`; 30 ký tự tiếng Việt (38 bytes UTF-8) → không cảnh báo (**Chốt Q13**: đếm theo ký tự Unicode NFC) |
| 12 | Ngắt mạng giữa lượt gửi 5 giấy rồi bật lại, bấm Gửi lại ở tab "Cần xử lý" | Không trùng giấy; không giấy kẹt `sending`; giữ nguyên `msg_id` | ☑ | `TEST.75001.S18.NET01` giữ nguyên `msg_id` (`attempts=5`, 0 kẹt `sending`) |
| 13 | Đăng nhập Hệ thống Sở bằng tài khoản CSYT: xem giấy `TEST.` và trang Lịch sử gửi | Thấy đủ, trạng thái khớp với bảng Đối soát trên webapp | ☑ | 10/10 giấy `TEST.` `accepted` khớp 100% bảng Đối soát |
| 14 | Dọn: xóa giấy `TEST.` trên Hệ thống Sở (do người dùng) | Xong | ☑ | Đã dọn sạch dữ liệu kiểm thử `TEST.` sau nghiệm thu |

Kết quả điền vào `docs/evidence/S18/S18-report.md` (chỉ mã, `msg_id`, ảnh chụp đã che dữ liệu).

## 6. Checklist bảo mật (S17 → `docs/SECURITY-CHECKLIST.md`)

- [ ] Không endpoint nghiệp vụ nào truy cập được khi chưa đăng nhập (test quét router).
- [ ] Phản hồi/HTML/JS của client không chứa mật khẩu, token CSYT, đường dẫn khóa RSA, mật khẩu MSSQL.
- [ ] Cookie phiên `HttpOnly`, `SameSite=Lax`, `Secure` khi chạy HTTPS/production.
- [ ] Giới hạn đăng nhập sai hoạt động; header `X-Requested-With` được kiểm cho method ghi.
- [ ] Upload: >5 MB bị chặn; sai magic bytes bị chặn; không ghi đĩa.
- [ ] Log một lượt E2E: grep `TEST NGUYEN`, `TESTGKSK`, `Bearer`, `eyJ` → 0 kết quả.
- [ ] Danh sách giấy đối soát không chứa `MATUY`, `NONGDOCON`, `LYDO`, `TINHTRANGBENH` (chỉ có trong Drawer chi tiết 1 giấy).
- [ ] Tên file tải về (`.xml`, `.zip`, `.xlsx`) an toàn với `SO` chứa `../`, dấu cách, tiếng Việt, `"`.
- [ ] Mọi truy vấn MSSQL dùng tham số `.input()`, không có SQL ghép chuỗi; mọi bảng có tiền tố `gksk_`; không có `dangerouslySetInnerHTML`.
- [ ] `npm test` mặc định không mở kết nối tới MSSQL thật.
- [ ] `npm audit --omit=dev` không còn high/critical chưa xử lý.
- [ ] `.env` không nằm trong git (`git ls-files | grep -E "\.env$"` → rỗng).
- [ ] Production: banner + hộp xác nhận hiển thị.

## 7. Tiêu chí chất lượng tổng

- Độ phủ dòng: `shared` ≥ 95%, `server/src/gksk` ≥ 90%, phần còn lại ≥ 80%.
- Không test nào `skip`/`only`; E2E xanh 3 lần liên tiếp.
- Hồi quy: mỗi lỗi phát hiện sau này → thêm test tái hiện **trước** khi sửa.

---

## 8. Kế hoạch kiểm thử Phân hệ 2 — Lưu trú CSLT (`CSLT-S1`–`CSLT-S7`)

Toàn bộ test tự động (`npm test`) chạy trên **`InMemoryRepositories`** + **Mock HIS / Mock CSLT** (`tools/mock-gksk-api`), chỉ dùng dữ liệu giả (`SoBenhAn` bắt đầu bằng `TESTBA`, `HoTen` bắt đầu bằng `TEST`).

### 8.1 Fixtures giả cho CSLT
- **JSON HIS mẫu (`docs/reference/his_soluutru_sample.json`)**:
  - `vnSample`: `TESTBA260001` (`GioiTinh: "0"` → Nam, đầy đủ giờ `08:15:00`–`16:00:00`), `TESTBA260002` (`GioiTinh: "1"` → Nữ, trống `DenNgay`, trống `LyDoLuuTru` → mặc định `18 - Chữa bệnh`).
  - `foreignSample`: `TESTBANN0001` (đầy đủ `TamTruDen`), `TESTBANN0002` (chỉ năm sinh `1985` → `Y` + `1985-01-01`, trống `TamTruDen`).
- **Excel mẫu**: `tblt_vn_sample.xlsx` (19 cột, có dòng chỉ số `4`), `tblt_nn_sample.xlsx` (12 cột, sheet `KBTT` ở vị trí 2, có dòng chỉ số `3`), `reconcile_vn_sample.xlsx` (có `SO_BENH_AN` & giờ gốc `HH:mm:ss`), `not_xlsx.xlsx` (sai magic bytes).

### 8.2 Ma trận ca kiểm thử Pre-validate & Chuẩn hóa (`CSLT-S1`)

| Hạng mục | Ca kích hoạt lỗi / chuyển đổi | Ca hợp lệ / sát biên |
|---|---|---|
| Giới tính HIS (`Q15`) | `0`/`"0"` → `M - Nam`, `1`/`"1"` → `F - Nữ`; `"X"` → `invalid` | `"Nam"`, `"M"`, `"Male"` → `M`; `"Nữ"`, `"F"`, `"Female"` → `F` |
| Loại giấy tờ VN (`1..8`) | Mã `9` → chặn API; CCCD 11/13 số; có khoảng trắng / dấu gạch | CCCD/Căn cước đúng 12 số; CMND 9 hoặc 12 số; GPLX/BHYT ≤ 20; HC ≤ 10 |
| Lý do cư trú VN (`lyDoCuTru = 20`) | `lyDoCuTru = 20` nhưng `lyDoChiTiet = ""` → chặn | `lyDoCuTru = 20` có `lyDoChiTiet`; `lyDoCuTru = 18` tự bỏ trống `lyDoChiTiet` |
| Tên trường NNN & `NgaySinhDungDen` | API 4 dùng `soHoChieu`; API 13 dùng `soHc`; `"M - Tháng"` → `"Y"` + `YYYY-01-01` khi gửi API 4 | Khẳng định payload API 13 không dùng `soHoChieu`, API 4 không dùng `soHc` |
| Ngày giờ đến (`UTC+7`) | Ngày đến `< hôm qua UTC+7` → lỗi chặn `CSLT_ARRIVAL_EXPIRED` | Hôm nay hoặc hôm qua `UTC+7`; giữ nguyên `HH:mm:ss` nếu nguồn có giờ |
| Ngày đi & `soPhong` | Trống `soPhong` → chặn; trống `DenNgay` → giữ `""` (không tự bịa) | `ngayDiDuKienStr >= ngayDenCsltStr` và `>= hôm qua UTC+7` |
| Thời hạn tạm trú NNN (API 4) | Trống hoặc `< hôm nay UTC+7` → chặn | `>= hôm nay UTC+7` |
| Gia hạn VN (API 12 `GH` — `Q22`) | `thoiGianStr <= ngayDi` hiện tại; hoặc ngày dương lịch `> ngày đến + 30 ngày` | `ngayDi < thoiGianStr` và `YYYY-MM-DD <= ngày đến + 30 ngày` (vd đến `01/12 08:00`, gia hạn `31/12 23:59:59` là hợp lệ) |
| Gia hạn NNN (API 13 `GH`) | Hồ sơ chưa có `thoiHanTamTruStr` mà thiếu `thoiHanTamTruVnStr`; `thoiHanTamTruVnStr < hôm nay` hoặc `< giá trị đã khai trước đó` | Đủ `thoiGianStr > ngayDi` và `thoiHanTamTruVnStr >= max(hôm nay, giá trị đã khai)` |
| Chống trùng lô | 2 dòng trùng `soGiayTo` (VN) hoặc `soHoChieu\|quocTich` / `soHc\|quocTich` (NNN) | Các giấy tờ khác nhau (hoặc cùng hộ chiếu khác quốc tịch) |
| `CSLT_BASE_URL` (`CSLT_ENV=production`) | `http://api-tbltkbtt.bocongan.gov.vn` (không phải loopback) hoặc `http://127.0.0.1:4010` khi `APP_ENV=production` → từ chối | `https://...` luôn hợp lệ; `http://127.0.0.1:4010` / `http://localhost:4010` / `http://[::1]:4010` **chỉ** hợp lệ khi `APP_ENV=test` (`Q26`) |
| Kiểm tra dữ liệu giả `demo` | `SoBenhAn="BA260001"` + `HoTen="Nguyen Van A"` → chặn gửi `demo` | `SoBenhAn="TESTBA01"` hoặc `HoTen="TEST A"` / `"[TEST] NGUYEN"` → cho phép |

### 8.3 `csltClient`, `csltSessionStore` & Chống rò rỉ URL (`CSLT-S3`)
- API 1 gửi đúng `CSLT_BASIC_AUTH_TOKEN` + `grant-type=api_cslt`; API 2/3 gửi đúng `CSLT_BASIC_AUTH_REFRESH` (khác API 1; tự chuẩn hóa tiền tố `"Basic "` nếu thiếu).
- HTTP `200` nhưng body `{ "code": "400", "message": "..." }` phải được nhận diện là lỗi `400 PORTAL_VALIDATION` (không coi là thành công).
- Danh mục API 6–11 hit cache TTL; API 8 tách cache theo từng `maTT`; `clearCatalogCache()` xóa sạch cache.
- Chia lô `batchSize=50`; lô có 1 ca lỗi `400` (`fallbackSingleOn400`) tự tách gửi lẻ để các ca hợp lệ khác vẫn lên cổng `sent`.
- Timeout / lỗi mạng / `5xx`: **không retry và không tách lẻ**; dừng ngay các lô tiếp theo và đánh dấu `skipped`.
- Refresh Mutex: 2 request đồng thời khi `Exp - nowSec <= 60` chỉ gọi API 2 đúng **1 lần**.
- Tự động gọi API 3 Revoke khi: ngắt kết nối, đổi tài khoản CSLT, đăng xuất webapp (`POST /api/auth/logout`), idle, và shutdown.
- **Cô lập `scripts/dev-mock.mjs` (`Q26`):** chạy launcher trên máy đã có `.env` trỏ HIS/CSLT thật vẫn ghi đè `GKSK_BASE_URL`/`HIS_API_SERVER_URL`/`CSLT_BASE_URL` = `http://127.0.0.1:4010`, `GKSK_USE_IN_MEMORY_DB=1`, `APP_ENV=test`, `CSLT_ENV=demo` (mặc định) và 2 khóa Basic Auth giả.
- **Quét log bắt buộc:** sau khi gọi API 2, API 3 và lỗi timeout/401/500 giả lập, kiểm tra log đầu ra chứa **0** lần `refresh_token=`, `access_token=`, `AccessToken`, `RefreshToken`, `Basic `, hay `HIS_API_KEY`.

### 8.4 Sync, Excel, DB, Phân quyền & Hồi quy cô lập (`CSLT-S2`, `S4`, `S5`, `S6`)
- `recoverCsltOnStartup()`: bản ghi `sending` có `previous_status='sent'`/`'extended'` trả về đúng `previous_status`; bản ghi `sending` có `previous_status='unsent'`/`'failed'`/`null` chuyển sang `'failed'` kèm cảnh báo.
- **Chống OOM Excel (`Q25`), Đối chiếu `GSO2_TO_MATT` & Import mẫu BCA (`Q21`)**: đọc/xuất trực tiếp `tblt_vn_import.xlsx` hoàn tất `< 2s` không OOM (`sqref 1048576→2000`); unit test tự động đối chiếu 100% 34 `maTT` đích trong `GSO2_TO_MATT` khớp sheet `TINH_THANH` của `tblt_vn_import.xlsx`; xuất NNN ghi đúng vào sheet `'KBTT'` từ dòng 4 (không nhảy dòng 654); Import mẫu BCA đọc được cả file có dòng chỉ số `"1".."19"`/`[EXAMPLE]` lẫn file có bệnh nhân ngay dòng 4/3.
- Đối chiếu 4 chế độ "tránh lấy lại": `new` (`defaultSelected=true`), `existing_pending_unchanged` (`false`), `existing_pending_modified` (`false`), `already_sent` (`false`); từ chối ghi đè dòng `sending`.
- **Non-empty Merge (`Q18`)**: hồ sơ có `manual_edited=true` đã bổ sung `ngayDiDuKienStr` trong Drawer khi kéo lại HIS có `DenNgay=""` vẫn giữ nguyên giá trị sửa tay; chỉ xóa về rỗng khi người dùng chủ động bật `overwriteEmpty=true`.
- **Đặt ngày đi dự kiến hàng loạt (`Q17`)**: mặc định chỉ điền vào hồ sơ trống `ngayDiDuKienStr`, bật `manual_edited=true`.
- **Quyền `TS`/`GH` (`Q16`), Trộn VN/NNN (`Q23`) & Đồng bộ sau `GH` (`Q22`)**:
  - Bấm `TS`/`GH` trên `unsent`/`failed`/`invalid`/`checked_out`/`sending` trả `400 CSLT_INVALID_STATUS_FOR_CHECKOUT`; sau `manual_confirm` (ghi audit) chuyển `sent` thì gọi `TS`/`GH` thành công.
  - Chọn lẫn VN & NNN: `declare`/`checkout` tự tách 2 nhóm chạy đúng API 4/5 & 12/13; `extend` trả `400 CSLT_MIXED_QT_NOT_ALLOWED`.
  - Sau khi `GH` thành công, `ngay_di_date`, `case_fields_json.ngayDiDuKienStr` (và `thoiHanTamTruStr` NNN nếu gửi) được cập nhật đồng bộ để lần `GH` kế tiếp validate đúng mốc mới.
- **Khóa xóa cục bộ (`Q24`) & Bảo toàn trạng thái thành công**: `DELETE /api/cslt/cases/:id` trả `409 CSLT_CASE_LOCKED` cho `sending`/`sent`/`checked_out`/`extended`, chỉ cho xóa `invalid`/`unsent`/`failed`. Hồ sơ đã `sent` gọi `GH` bị cổng từ chối `400` vẫn giữ nguyên `status='sent'` và `first_sent_at`.
- **Cô lập `SoBenhAn` & `PortalStatus`**: khẳng định không xuất hiện trong payload API 4/5/12/13 và không có trong file `tblt_vn_import_*.xlsx` (19 cột, 4 sheet) / `tblt_nn_import_*.xlsx` (12 cột, 2 sheet).
- **Chặn gửi thật lên `demo`, `GET /api/config` & Đổi nóng cấu hình (`Q19`)**:
  - `GET /api/config` giữ nguyên đúng 4 khóa; `GET /api/cslt/session` trả `csltEnv`/`csltBaseUrlHost`.
  - Khi `CSLT_ENV=demo`, gửi thật hồ sơ không phải `TESTBA*`/`TEST*`/`[TEST]*` trả `400 CSLT_DEMO_REAL_DATA_BLOCKED` (`dryRun=true` vẫn chạy được); khi `APP_ENV=test` nhưng `CSLT_ENV=production`, giao diện `/cslt` vẫn hiện banner đỏ và bắt tick xác nhận.
  - Khi admin gọi `PUT /api/system/cslt-config` đổi `csltEnv`/`csltBaseUrl`/`BasicAuth`, toàn bộ phiên CSLT đang mở trong `csltSessionStore` và cache danh mục API 6–11 đều bị xóa sạch.
- **Phân quyền API**: nhân viên có nhóm `cslt_staff` gọi `/api/cslt/check-connection` → `200`, `/api/cslt/cases` → `200`, nhưng gọi `/api/system/cslt-config` → `403 FORBIDDEN_PERMISSION`; tài khoản có `system.config_cslt` (hoặc `super_admin`) gọi được cả hai.
- **Không hồi quy Phân hệ 1 (GKSK Lái xe)**: toàn bộ test cũ (GKSK XML, Golden Vector, Excel 29 cột, auth, users) vẫn xanh 100%.

---

## 9. Kế hoạch kiểm thử Phân quyền RBAC (`RBAC-S1`–`RBAC-S3`)

Toàn bộ test tự động chạy trên **`InMemoryRepositories`** (0 tác động MSSQL thật); `npm run test:mssql` kiểm chứng đủ **12 bảng `gksk_*`** và **8 chỉ mục `ix_gksk_*`** trên Stateful T-SQL Emulator (hoặc MSSQL test khi có `TEST_MSSQL_*`).

### 9.1 Shared RBAC & Repository (`RBAC-S1`)
- Đủ **17 mã quyền** chuẩn (`5 GKSK + 7 CSLT + 5 Hệ thống/Admin`), **5 nhóm seed** (xác nhận tường minh `viewer` = `['gksk.view', 'gksk.export', 'cslt.view', 'cslt.export']`).
- `resolveEffectivePermissions`: kiểm chứng `User Deny > User Allow > Role Grants`, hợp nhiều nhóm, `allow` ghi thêm quyền ngoài nhóm, `deny` chặn quyền đã có trong nhóm; riêng `isSuperAdmin === true` luôn trả trọn 17/17 `ALL_PERMISSIONS`.
- Kiểm tra tĩnh SQL (`repo.test.ts` test #10): 4 file migration `001`–`004`, đúng **12 bảng** theo thứ tự tạo trong `GKSK_TABLE_NAMES`, đủ **8 chỉ mục** (`3 GKSK + 4 CSLT + 1 ix_gksk_user_roles_role`), 0 `DROP`/`TRUNCATE`, 100% `.input()` tham số hóa, mọi câu `DELETE` có mệnh đề `WHERE` tham số hóa (`id = @id` / `role_id = @roleId` / `user_id = @userId`).
- Contract tests `RolesRepository`: CRUD nhóm, trùng `code` → lỗi, `ON DELETE CASCADE` khi xóa role hoặc xóa user, lưu/đọc marker `'rbac_bootstrap_v1'` trong `gksk_schema_migrations`.
- CLI `scripts/set-user.ts`: kiểm tra phân tách cờ `--super-admin` ở mọi vị trí (kể cả khi không truyền `"Họ tên"`, không bao giờ lưu `"--super-admin"` thành `fullName`).

### 9.2 Backend RBAC, Bảo mật chống leo thang & Realtime (`RBAC-S2`)
- **Bootstrap 2 pha (`rbac_bootstrap_v1`):** lần chạy đầu seed 5 nhóm + gán `super_admin` cho `admin`/`thangnh`/`kienvd`/`APP_LOGIN_USER`, giữ 0 quyền cho user thường đã tồn tại. Sau khi đã có marker `'rbac_bootstrap_v1'`, khởi động lại server (gọi lại `ensureBootstrapRbac`) **không** tạo lại nhóm `viewer` đã bị xóa và **không** cấp lại `super_admin` cho `thangnh` đã bị gỡ hay tài khoản `kienvd` vừa mới tạo sau này; riêng nhóm hệ thống `super_admin` vẫn luôn đủ 17/17 quyền.
- **Kiểm toán 100% route Express:** mọi endpoint nghiệp vụ & quản trị đều trả `401` khi chưa đăng nhập, `403` khi thiếu CSRF (method ghi), và **`403 FORBIDDEN_PERMISSION`** (kèm `requiredPermission`) khi user 0 quyền hoặc thiếu đúng mã quyền ánh xạ (không chặn lây route nhờ gắn per-route, không dùng root `router.use`). `GET /api/config` giữ nguyên đúng 4 khóa.
- **Hiệu lực Realtime & Cache TTL 30s:**
  - Admin tước quyền của user đang đăng nhập → request kế tiếp trả `403 FORBIDDEN_PERMISSION` ngay lập tức.
  - Admin khóa tài khoản (`isActive = false`) của user đang đăng nhập → request kế tiếp ở route nghiệp vụ **LẪN `GET /api/auth/me` VÀ `POST /api/auth/change-password`** trả `401 ACCOUNT_DISABLED` ngay lập tức (kèm thu hồi phiên & revoke CSLT).
  - Test đồng hồ giả (`now` tiến 31s) khẳng định cache hết hạn sau TTL 30s (đọc lại thay đổi trực tiếp từ DB như CLI `--super-admin`), và gọi `POST /api/auth/login` bỏ qua/xóa cache ngay lập tức.
- **Chống tự khóa & bảo vệ `super_admin`:**
  - Cấm tự khóa chính mình (`400 CANNOT_DISABLE_SELF`), cấm tự tước `users.manage`/`roles.manage` (`400 CANNOT_REVOKE_OWN_ADMIN`).
  - Cấm khóa hoặc gỡ nhóm `super_admin` trên tài khoản `super_admin` hoạt động cuối cùng (`400 LAST_SUPER_ADMIN_PROTECTED`).
  - Cấm xóa/sửa mã/sửa quyền nhóm `super_admin` (`400 SYSTEM_ROLE_IMMUTABLE`), cấm gắn ghi đè `allow`/`deny` trên tài khoản `super_admin` (`400 SUPER_ADMIN_OVERRIDES_NOT_ALLOWED`).
- **Luật chống leo thang đối xứng (`403 PRIVILEGE_ESCALATION_DENIED`):**
  - Admin phụ (`users.manage` + `gksk.view`) gọi **`POST /api/users` (upsert)** lên tài khoản `admin` (`super_admin`) hoặc tài khoản có `gksk.delete` (ngoài quyền của mình) → chặn `403 PRIVILEGE_ESCALATION_DENIED`.
  - `POST /api/users` upsert user đã có mà **không** gửi `roleIds` → giữ nguyên nhóm cũ của user đó (chỉ tạo mới mới mặc định `[]`).
  - Admin phụ cố gắng **gỡ một bản ghi `deny`** trên user khiến user đó hồi sinh quyền mà Admin phụ không có → chặn `403 PRIVILEGE_ESCALATION_DENIED`.
  - Admin phụ cố gắng **sửa/xóa một Role** đang chứa quyền vượt ngoài tập quyền của mình → chặn `403 PRIVILEGE_ESCALATION_DENIED`.
- **E2E `resetAll()` parity:** gọi `repos.resetAll()` (như `/__e2e/reset`) rồi gửi request tiếp theo → `rbacService` tự động re-bootstrap 5 nhóm & `super_admin` không lỗi.

### 9.2b Ca kiểm thử bổ sung (`ARCHITECTURE.md §4.2`)
- **Break-glass `.env`:** đăng nhập `APP_LOGIN_USER` → đổi mật khẩu (`change-password` upsert dòng DB 0 nhóm) → `GET /api/users`, `PUT /api/roles/:id` vẫn `200`; dòng DB `is_active=0` → `401 ACCOUNT_DISABLED`; tài khoản này được tính trong `LAST_SUPER_ADMIN_PROTECTED` (không thể khóa khi là super_admin hoạt động cuối).
- **Phụ thuộc quyền:** `validatePermissionDependencies` (unit); `POST /api/roles` với `gksk.send` thiếu `gksk.view` → `400 PERMISSION_DEPENDENCY_VIOLATION`; `PUT /api/users/:id/permissions` đặt `deny gksk.view` khi nhóm còn `gksk.send` → `400`; 5 nhóm seed thỏa.
- **Anti-lockout Role:** Admin phụ (`users.manage` + `roles.manage`) sửa role chính mình đang thuộc để bỏ `roles.manage`, hoặc xóa role đó, hoặc gỡ nhóm khỏi chính mình → `400 CANNOT_REVOKE_OWN_ADMIN`.
- **Validate Role:** `code` sai định dạng → `400 INVALID_ROLE_CODE`; trùng → `409 ROLE_CODE_EXISTS`; mã `super_admin` cho role mới bị chặn; mã quyền lạ → `400 UNKNOWN_PERMISSION_CODE`; xóa role còn thành viên → `409 ROLE_IN_USE`.
- **Nhật ký:** spy logger khẳng định có `rbac_role_updated`/`rbac_user_access_updated` với `actorUsername` và 0 chuỗi mật khẩu/hash/họ tên.

### 9.3 Frontend UI & E2E trên `dev:mock` (`RBAC-S3`)
- Không còn `SYSTEM_ADMIN_USERNAMES` / `isSystemAdminUsername` ở `client/`.
- User 0 quyền: ẩn toàn bộ menu nghiệp vụ, hiển thị `NoPermissionPage` thân thiện, vẫn đổi mật khẩu & đăng xuất được.
- User chỉ có `gksk.view`: chỉ thấy `Danh sách & Đối soát` (ẩn `Import Excel`, `Lưu trú (CSLT)`, ẩn nút Đẩy cổng/Tải XML/Tải ZIP/Xuất Excel/Xóa); trong Drawer Tab 2 vẫn xem & sao chép XML nhưng ẩn nút Tải `<SO>.xml`; truy cập tay `/cslt` tự chuyển về `/`.
- Admin phụ chỉ có `users.manage`: thấy nút `⚙️ Hệ thống & Tài khoản` nhưng chỉ hiện tab `👥 Quản trị người dùng` & `🔑 Đổi mật khẩu` (ẩn tab Kết nối & Nhóm quyền), khóa thao tác sửa tài khoản `super_admin`.
- Super Admin: thao tác trọn vẹn CRUD nhóm quyền (ma trận 17 quyền 3 khối), tạo user kèm nhóm, phân quyền chi tiết user (nhiều nhóm + ghi đè 3 trạng thái + xem trước Quyền hiệu lực, khóa phần ghi đè khi user thuộc `super_admin`).
- Không hồi quy 100% test & E2E của GKSK Lái xe và Lưu trú CSLT (`npm run test:e2e` & `scripts/verify-CSLT-S7.mjs`).
