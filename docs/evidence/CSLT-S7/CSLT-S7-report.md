# Biên Bản Nghiệm Thu Toàn Trình CSLT-S7 (Trên `dev:mock` & Quét Bảo Mật)

> Thời điểm chạy: `2026-12-28T08:07:03.002Z` · Ngày kiểm thử (`UTC+7`): `2026-12-28`
> **Cam kết dữ liệu:** Toàn bộ bản ghi, log và ảnh chụp trong thư mục này **chỉ chứa dữ liệu giả `TEST*` / `TESTBA*`**. Không kết nối cổng HIS/CSLT thật, không lưu dữ liệu bệnh nhân thật vào repo.

## 1. Môi trường kiểm thử

- Stack: `node scripts/dev-mock.mjs` (`APP_ENV=test`, `CSLT_ENV=demo`, `GKSK_USE_IN_MEMORY_DB=1`, `LOG_LEVEL=debug`)
- Mock HTTP: `http://127.0.0.1:4010` (GKSK + HIS + 13 API CSLT v1.5)
- Server API: `http://127.0.0.1:64436` · Client Vite: `http://127.0.0.1:64437`
- Kiểm tra CSDL MSSQL (`npm run test:mssql`): không có `TEST_MSSQL_*` trong môi trường hiện tại → chạy bằng **Stateful T-SQL Emulator** kiểm chứng đủ 8 bảng `gksk_*` (chi tiết xem mục báo cáo tổng hợp).

## 2. Kết quả kịch bản kiểm thử toàn trình (12/12 hạng mục PASS)

| Mã | Nội dung kiểm thử | Kết quả | Bằng chứng / Ghi chú |
|---|---|---|---|
| `S7-00` | Khởi động dev:mock cô lập & giữ 4 khóa /api/config | **PASS** | keys=[appEnv,baseUrlHost,facilityId,facilityName], appEnv=test, host=127.0.0.1:4010 |
| `S7-01` | Đăng nhập user thường & kiểm tra phân quyền /cslt | **PASS** | staff_cslt (nhóm cslt_staff) vào /cslt (200), GET /api/system/cslt-config -> 403 FORBIDDEN_PERMISSION, badge=[DEMO] |
| `S7-02` | Kiểm tra kết nối HIS/CSLT & Đăng nhập phiên CSLT cá nhân | **PASS** | User thường gọi check-connection (200), đăng nhập demo_tich_hop có quyền kbtt:create-3th |
| `S7-03` | Kéo HIS toàn viện (khoa_id=0) & Lưu 3 HSBA VN mới | **PASS** | 3/3 HSBA TESTBA260001..003 đã lưu; Q15 (0=Nam, 1=Nữ) khớp; Q17 giữ rỗng DenNgay |
| `S7-04` | Kéo lại HIS xác nhận bỏ qua trùng & Nạp thêm 2 HSBA NNN | **PASS** | VN re-pull: newCount=0, 3/3 defaultSelected=false; NNN inserted=2 (TESTBANN0001..002) |
| `S7-05` | Đặt ngày đi hàng loạt, Non-empty Merge & Sửa nhanh Drawer | **PASS** | TESTBA260002 filled (2026-12-28 23:59:59) & giữ nguyên sau kéo lại; TESTBA260001/003/NN1 chuyển unsent; Payload cô lập SoBenhAn |
| `S7-06` | Đẩy cổng 2 bước & Tự tách lẻ khi gặp lỗi 400 (fallbackSingleOn400) | **PASS** | TESTBA260003 -> sent, TESTBA260001 -> failed (không làm rớt cả lô 2 hồ sơ) |
| `S7-07` | Quy tắc TS/GH (Q16, Q22, Q23), DELETE 409 (Q24), Q19 & soHoChieu/soHc | **PASS** | TS/GH chặn failed/invalid, DELETE sent=409, API4=soHoChieu, API13=soHc, mixed GH=400, mixed TS=2/2 checked_out, demo block=400 |
| `S7-08` | Xác nhận thủ công (manual_confirm + audit) & Mở khóa TS | **PASS** | TESTBA260002 note<5->400, manual_confirm->sent (audit manual-sync), TS->checked_out |
| `S7-09` | Xuất mẫu Cổng BCA (VN/NNN) & Đối soát + Round-trip Import | **PASS** | VN(4 sheet, 19 cột, 3 dòng, 0 SoBenhAn, 0 1048576); NNN(2 sheet KBTT, 12 cột, 2 dòng, 0 SoBenhAn, 0 1048576); Đối soát(30 cột, giữ HH:mm:ss, round-trip OK) |
| `S7-10` | Lỗi 500 dừng ngay, Revoke/Refresh 500 an toàn, API 2 Refresh & Logout tự Revoke API 3 | **PASS** | 500 halted=true (no retry), revoke500 & refresh500 OK, tokenCalls=2, refreshCalls=2, revokeCalls=2, mockSessions=2->1, serverSessionAfterRelogin=null |
| `S7-11` | Quét bảo mật log e2e-server.log (PII / token / query URL / secret) | **PASS** | 80 dòng log, 50 mẫu cấm -> 0 rò rỉ |

## 3. Quét bảo mật log lượt chạy (`security-scan-output.txt`)

- File log đã quét: `docs/evidence/CSLT-S7/e2e-server.log` (**80 dòng**, chế độ `LOG_LEVEL=debug`).
- Tổng số mẫu cấm đã quét (**không phân biệt hoa/thường**): **50** (bao gồm đầy đủ tên/CCCD/hộ chiếu/SĐT/địa chỉ/`SoBenhAn` giả, `AccessToken`, `RefreshToken`, `refresh_token`, `access_token`, `refresh_token=`, `access_token=`, `mock-cslt-`, `CSLT_BASIC_AUTH`, `HIS_API_KEY`, `x-api-key`, `Basic `, giá trị base64 Basic Auth mock, mật khẩu, `Bearer `, `eyJ`, `DB_PASSWORD`).
- Kết quả rò rỉ trong log (bao gồm cả nhánh lỗi `500` dừng ngay, `API 2 refresh 500` & `API 3 revoke 500` best-effort): **0 kết quả**.
- Lỗi browser console ngoài dự kiến: **0** (ghi nhận riêng 2 thông báo `401` bootstrap `GET /api/auth/me` trước khi đăng nhập do React StrictMode) · Lỗi runtime pageerror: **0** · Rò rỉ bí mật trong JSON API response: **0**.

## 4. Ảnh chụp màn hình luồng toàn trình (`docs/evidence/CSLT-S7/*.png`)

| File ảnh | Kích thước | Mô tả trạng thái |
|---|---|---|
| `01-staff-login-cslt.png` | 1366x920 (101679 B) | User thường `staff_cslt` vào `/cslt`, chỉ hiện `Đổi mật khẩu` (ẩn menu admin), badge `[DEMO]` |
| `02-check-conn-and-cslt-session.png` | 1366x1122 (161643 B) | Đăng nhập CSLT `demo_tich_hop` (`kbtt:create-3th`) & 4 thẻ xanh kiểm tra kết nối HIS/CSLT |
| `03-his-pull-all-depts-preview.png` | 1366x1122 (197244 B) | Preview kéo HIS toàn viện (`khoa_id=0`, `qt=291`): Mới `3`, mặc định chọn đủ `3`, `TESTBA260002` giữ trống `DenNgay` |
| `04-his-repull-skip-duplicates.png` | 1366x1309 (244814 B) | Kéo lại HIS: Mới `0`, Đã lấy (không đổi) `3`, tất cả checkbox tự bỏ chọn (tránh lấy lại) |
| `05-drawer-quick-edit-and-bulk.png` | 1366x920 (185990 B) | Drawer sửa nhanh `TESTBA260001` (đổi sang hôm nay `UTC+7` → `Chưa đẩy`, `Đã sửa tay`) sau bulk `TESTBA260002` |
| `06-submit-2step-fallback400.png` | 1366x920 (143884 B) | Modal đẩy cổng 2 bước sau lỗi lô 400 (`fallbackSingleOn400`): `TESTBA260003` Đã gửi, `TESTBA260001` Thất bại |
| `07-manual-confirm-and-history.png` | 1366x920 (148467 B) | `manual_confirm` `TESTBA260002` chuyển `Đã khai báo` & ghi audit `manual_confirm` trong tab Lịch sử gửi |
| `08-final-reconcile-tabs.png` | 1366x1096 (179223 B) | Màn hình đối soát cuối: `Tất cả 5`, `Đã khai báo 1`, `Cần xử lý 1`, `Đã trả sớm 3`, `Đã gia hạn 0` |

## 5. File Excel mẫu đã xuất & kiểm tra cấu trúc ZIP XML

- `tblt_vn_import_S7.xlsx`: 4 sheet, 19 cột, 3 dòng dữ liệu từ dòng 5, `0` `SoBenhAn`/`PortalStatus`, `0` `1048576`.
- `tblt_nn_import_S7.xlsx`: 2 sheet (`Lookup` + `KBTT`), 12 cột, 2 dòng dữ liệu từ dòng 4, `0` `SoBenhAn`/`PortalStatus`, `0` `1048576`.
- `CSLT_doi_soat_VN_S7.xlsx`: sheet `CSLT_DOI_SOAT_VN`, 30 cột, giữ nguyên `SO_BENH_AN` và giờ gốc `HH:mm:ss`, Import round-trip thành công.

## 6. Hạng mục chờ người dùng phối hợp đối chiếu thực tế trước khi go-live production

> Do môi trường hiện tại không cấu hình kết nối máy chủ thật (`HIS_API_SERVER_URL` / `CSLT_BASE_URL` / `TEST_MSSQL_*`), **Agent KHÔNG tự ý gọi máy chủ thật** và giữ nguyên `Q14` ở trạng thái chờ kiểm chứng.

### (a) Chốt `Q14` — Đối chiếu mã tỉnh TP. Hà Nội trên API 7 thật
Chạy lệnh chỉ-đọc sau từ máy có mạng tới cổng CSLT (dữ liệu công khai, không có PII):
```powershell
$env:CSLT_HOST = "https://api-tbltkbtt.bocongan.gov.vn"  # hoặc URL demo thật
Invoke-RestMethod "$env:CSLT_HOST/cms-backend/public/dm-tinh-tp/get-all" |
  Select-Object -ExpandProperty data |
  Where-Object { $_.tenTT -match "H.*N" }
```
- Nếu `maTT = "101"` → khớp `tblt_vn_import.xlsx` (`TINH_THANH`) và `GSO2_TO_MATT`; ghi nhận chốt `Q14` ✅.
- Nếu `maTT = "201"` → ứng dụng vẫn hoạt động đúng vì ưu tiên API 7 trực tuyến trước file mẫu và `GSO2_TO_MATT`; cập nhật bảng dự phòng và chốt `Q14`.

### (b) Xác nhận lần cuối `Q15` — Quy ước giới tính trên 1 mẫu phản hồi JSON HIS thật
Chạy lệnh sau và **chỉ đọc trường `GioiTinh` đã ẩn danh** (tuyệt đối KHÔNG dán/lưu `TenBenhNhan`, `SoGiayTo`, `SoBenhAn`, `DiaChiChiTiet` vào repo hoặc `docs/evidence/`):
```powershell
# Dùng biến môi trường HIS_API_SERVER_URL và HIS_API_KEY tại máy nội bộ
$body = @{ tungay="20261228"; TuNgay="20261228"; denngay="20261228"; DenNgay="20261228"; khoa_id=0; qt=291 } | ConvertTo-Json
$rows = Invoke-RestMethod -Method Post -Uri "$env:HIS_API_SERVER_URL/api/baocaobv/soluutru" -Headers @{ "X-Api-Key"=$env:HIS_API_KEY } -ContentType "application/json" -Body $body
($rows | Select-Object -First 5 | ForEach-Object { [pscustomobject]@{ GioiTinh=$_.GioiTinh; QuocTich=$_.QuocTich; LoaiGT=$_.LoaiGT; HasDenNgay=[bool]$_.DenNgay; HasTuNgayTime=([string]$_.TuNgay -match "\d{2}:\d{2}:\d{2}") } }) | Format-Table
```
- Đối chiếu 1 ca nam và 1 ca nữ thực tế xem `0 = Nam`, `1 = Nữ` (BHXH) có khớp 100% không; nếu khác (vd `1 = Nam, 0/2 = Nữ`), dừng go-live và báo cập nhật `packages/shared/src/cslt/normalize.ts` ngay.

### (c) Chạy `npm run test:mssql` trên MSSQL test thật (nếu triển khai dùng DB test riêng)
Cấu hình `TEST_MSSQL_HOST`, `TEST_MSSQL_PORT`, `TEST_MSSQL_USER`, `TEST_MSSQL_PASSWORD`, `TEST_MSSQL_DB_NAME` rồi chạy `npm run test:mssql` để xác nhận trực tiếp đủ 8 bảng `dbo.gksk_*` trên SQL Server.
