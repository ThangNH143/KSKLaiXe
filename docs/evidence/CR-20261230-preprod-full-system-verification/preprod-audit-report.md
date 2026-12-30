# Biên bản Kiểm toán & Kiểm chứng Toàn Hệ thống Trước Triển khai Chính thức (`GKSKLaiXe v1.3`)

- **Thời điểm hoàn tất**: `2026-12-30T06:27:04.017Z`
- **Phiên bản Node.js**: `v24.21.0`
- **Tổng thời gian chạy 8 cổng**: **302.4 giây**
- **Trạng thái tổng thể**: **PASS (8/8 cổng ĐẠT 100%)**

---

## 1. Bảng Tổng hợp 8 Cổng Kiểm chứng

| Cổng | Hạng mục kiểm chứng | Trạng thái | Thời gian | Chi tiết kết quả |
|---|---|---|---:|---|
| `GATE-1` | Kiểm toán tĩnh mã nguồn, Git, SQL & Phụ thuộc | **PASS** | 3.0s | 132 file sạch, 4 migration sạch, npm audit: critical=0, high=4 (bắc cầu), moderate=1 |
| `GATE-2` | Monorepo lint / typecheck / test / V8 coverage / build | **PASS** | 136.5s | lint/typecheck PASS, 35 files / 493 tests PASS, Coverage shared=99.57% (>=95%), server/gksk=94.87% (>=90%), server=82.93% (>=80%), build + dist scan 0 bí mật |
| `GATE-3` | MssqlRepositories 12 bảng gksk_* (Emulator) & Pre-Flight .env chỉ-đọc | **PASS** | 1.9s | Emulator PASS 12/12 trên 12 bảng + 8 chỉ mục; .env present=true (APP_ENV=test, CSLT_ENV=production, warnings=1) |
| `GATE-4` | Phân hệ 1 GKSK (S4/S5/S10/S11 + E2E 3/3 + Production 1 cổng S19) | **PASS** | 53.4s | S4/S5/S10/S11 PASS, test:e2e 3 passed (0 PII log leak, Excel 29 cột), verify-S19 PASS |
| `GATE-5` | Phân hệ 2 Lưu trú CSLT v1.5 (CSLT-S6 + CSLT-S7) | **PASS** | 17.6s | CSLT-S6 PASS 5/5, CSLT-S7 PASS 12/12, đủ 8 ảnh PNG, 3 file Excel BCA/Đối soát, 0 rò rỉ log |
| `GATE-6` | Phân quyền động RBAC v1.3 (RBAC-S1 + RBAC-S2 + RBAC-S3) | **PASS** | 21.3s | RBAC-S1 (1210 ms) PASS, RBAC-S2 (3817 ms) PASS, RBAC-S3 (16268 ms) PASS + đủ 7 ảnh PNG |
| `GATE-7` | Giao diện hợp nhất v1.3 & Triển khai IIS Subpath /KSKLaiXe (LAN HTTP) | **PASS** | 68.6s | 3 kịch bản UI hợp nhất PASS (18 ảnh) + IIS Subpath /KSKLaiXe & ALLOW_INSECURE_COOKIE=true PASS (4 ảnh PNG) |
| `GATE-8` | Bảo toàn môi trường, cổng tạm & trạng thái build sạch | **PASS** | 0.0s | client/dist sạch (root /), cổng tạm 3019/4010 FREE, cổng dev 3001=FREE, 5173=FREE |

---

## 2. Kết quả Unit / Integration / Component Tests & Độ phủ V8 Coverage

| Workspace | Test Files | Tests Passed | Ghi chú |
|---|---:|---:|---|
| `@gksk/shared` | 7 | 244 | 0 skip, 0 only |
| `@gksk/server` | 19 | 184 | 0 skip, 0 only |
| `@gksk/client` | 7 | 52 | 0 skip, 0 only |
| `@gksk/mock-gksk-api` | 2 | 13 | 0 skip, 0 only |
| **Tổng toàn Monorepo** | **35** | **493** | **100% PASS** |

- **Độ phủ dòng `@gksk/shared`**: **99.57%** (ngưỡng yêu cầu `TEST-PLAN §7`: `>= 95%`)
- **Độ phủ dòng `server/src/gksk`**: **94.87%** (ngưỡng yêu cầu `TEST-PLAN §7`: `>= 90%`)
- **Độ phủ dòng toàn `@gksk/server`**: **82.93%** (ngưỡng yêu cầu `TEST-PLAN §7`: `>= 80%`)

---

## 3. Kiểm toán Phụ thuộc (`npm audit --omit=dev`)

- Tổng hợp lỗ hổng runtime: `critical=0`, `high=4`, `moderate=1`, `low=0`.
  - `exceljs` (`high`, `>=1.8.0`): phụ thuộc bắc cầu
  - `mssql` (`high`, `0.5.4 - 12.6.0`): phụ thuộc bắc cầu
  - `tedious` (`high`, `<=20.4.0`): tedious: Infinite Loop in OutgoingMessageStream via ENVCHANGE PACKET_SIZE (https://github.com/advisories/GHSA-2mw9-3rwf-qwcg)
  - `unzipper` (`high`, `<=0.12.4`): unzipper: Zip Slip Arbitrary File Write via Sibling-Prefix Path Validation Bypass (https://github.com/advisories/GHSA-2756-j7rr-9464)
  - `uuid` (`moderate`, `<11.1.1`): uuid: Missing buffer bounds check in v3/v5/v6 when buf is provided (https://github.com/advisories/GHSA-w5hq-g745-h8pq)

---

## 4. Kiểm tra Pre-Flight `.env` (Chỉ-đọc, 0 rò rỉ bí mật)

- `APP_ENV`: `test` · `CSLT_ENV`: `production` · `PORT`: `3001`
- `ALLOW_INSECURE_COOKIE`: `true` · `VITE_BASE_PATH`: `(root /)`
- **MSSQL**: configured=`true`, dbName=`GKSKLaiXe`, dùng user riêng (không phải `sa`)=`true`, mật khẩu hợp lệ=`true`
- **GKSK SYT**: host=`api-example.dongnai.gov.vn` (`https:`), CSYT=`75001`, senderId=`75001`, usernameSet=`true`, mật khẩu hợp lệ=`true`, RSA=`false`
- **Xác thực App**: loginUserSet=`true`, passwordConfigured=`true`, sessionSecret>=32=`true`
- **CSLT & HIS**: hisConfigured=`true` (`192.168.1.140:3870`), hisApiKey=`false`, csltHost=`(auto-by-env)`, BasicAuth1=`true`, BasicAuth23=`true`, tách 2 khóa=`true`
- **Lưu ý trước khi đưa lên Production chính thức**:
  - ⚠️ APP_ENV hiện đang là "test" (cần chuyển sang "production" khi chạy chính thức).

