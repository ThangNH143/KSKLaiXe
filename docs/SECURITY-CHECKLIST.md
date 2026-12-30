# SECURITY-CHECKLIST.md — Biên bản Rà soát Bảo mật & An toàn Dữ liệu (v1.3)

> **Dự án**: Cổng Liên thông Y tế (`GKSKLaiXe` — GKSK Lái xe + Lưu trú CSLT v1.5 + Phân quyền RBAC) · **Phiên bản**: v1.3  
> **Tham chiếu**: `docs/ARCHITECTURE.md §4, §4.2, §7`, `docs/CSLT-SPEC.md §5–§8` & `docs/TEST-PLAN.md §6, §8, §9`  
> **Trạng thái**: **ĐẠT 17/17 HẠNG MỤC (PASS 100%)**

---

## 1. Danh sách Kiểm tra Bảo mật (Checklist 17 mục bắt buộc v1.3)

- [x] **1. Không endpoint nghiệp vụ nào truy cập được khi chưa đăng nhập (test quét router toàn ứng dụng).**
  - **Bằng chứng**:
    - Bộ kiểm thử tự động `server/src/routes/auth.test.ts` & `scripts/verify-RBAC-S2.ts` dùng hàm `listExpressRoutes(app)` quét 100% route đăng ký trên Express router (`48/48` endpoint, trừ `/api/health`, `/api/config`, `/api/auth/*`): toàn bộ endpoint nghiệp vụ & quản trị (`/api/import/*`, `/api/batches`, `/api/certificates*`, `/api/send`, `/api/jobs/:jobId`, `/api/submissions/:id/refresh`, `/api/cslt/*`, `/api/users*`, `/api/roles*`, `/api/system/*`) đều trả về **HTTP `401 UNAUTHORIZED`** khi gọi không có cookie phiên `gksk_session` hợp lệ.
    - Biên bản chi tiết: `docs/evidence/S12/auth-security-report.md`, `docs/evidence/RBAC-S2/route-rbac-audit.json` và `docs/evidence/CR-20261230-preprod-full-system-verification/preprod-audit-report.md`.

- [x] **2. Phản hồi/HTML/JS của client không chứa mật khẩu, token CSYT, đường dẫn khóa RSA, mật khẩu MSSQL, `HIS_API_KEY`, `CSLT_BASIC_AUTH_*`.**
  - **Bằng chứng**:
    - Endpoint công khai `GET /api/config` (`server/src/routes/auth.ts` & `server/src/app.ts`) chỉ trích xuất đúng 4 trường công khai: `{ appEnv, facilityId, facilityName, baseUrlHost }` (tự đồng bộ khi cập nhật nóng `GKSK_BASE_URL`).
    - Quét toàn bộ mã nguồn `client/src/**` và bundle build `client/dist/**` trong `scripts/verify-full-system.mjs` cho các từ khóa bí mật (`GKSK_PASSWORD`, `DB_PASSWORD`, `SESSION_SECRET`, `APP_LOGIN_PASSWORD_HASH`, `CSLT_BASIC_AUTH`, `HIS_API_KEY`, `BEGIN RSA PRIVATE KEY`) → **0 kết quả**.

- [x] **3. Cookie phiên `HttpOnly`, `SameSite=Lax`, `Secure` khi chạy HTTPS/production (hỗ trợ `ALLOW_INSECURE_COOKIE=true` cho HTTP LAN).**
  - **Bằng chứng**:
    - `server/src/routes/auth.ts` & `server/src/middleware/requireAuth.ts`: cookie `gksk_session` luôn gắn `HttpOnly; Path=/; Max-Age=28800; SameSite=Lax`, tự bật `Secure` khi `APP_ENV=production` hoặc `X-Forwarded-Proto: https` (trừ khi chủ động cấu hình `ALLOW_INSECURE_COOKIE=true` cho mạng LAN HTTP nội bộ).
    - Khi `ALLOW_INSECURE_COOKIE=true`, `helmet()` trong `server/src/app.ts` tắt `upgrade-insecure-requests`, `hsts`, `crossOriginOpenerPolicy` và `originAgentCluster` (giữ nguyên toàn bộ rule CSP chống XSS) để không gây lỗi trắng trang dưới IIS Subpath HTTP (`/KSKLaiXe`).

- [x] **4. Giới hạn đăng nhập sai hoạt động; header `X-Requested-With` được kiểm cho method ghi.**
  - **Bằng chứng**:
    - `server/src/middleware/rateLimit.ts`: giới hạn tối đa **10 lần đăng nhập sai / cửa sổ trượt 15 phút / IP**; lần thử thứ 11 bị chặn với **HTTP `429 TOO_MANY_LOGIN_ATTEMPTS`** kèm header `Retry-After: 900`.
    - `server/src/middleware/requireAuth.ts` (`createCsrfMiddleware`): 100% method ghi (`POST`, `PUT`, `DELETE`, `PATCH`) bắt buộc có header `X-Requested-With: gksk` (thiếu/sai trả **HTTP `403 CSRF_HEADER_REQUIRED`**) và chặn `Content-Type: application/x-www-form-urlencoded` (**HTTP `403 CSRF_INVALID_CONTENT_TYPE`**).

- [x] **5. Upload Excel: >5 MB bị chặn; sai magic bytes bị chặn; không ghi đĩa.**
  - **Bằng chứng**:
    - `server/src/routes/import.ts` & `server/src/routes/cslt.ts`: dùng `multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } })` — xử lý hoàn toàn trên Buffer RAM, **không ghi file tạm ra đĩa**.
    - File > `5 MB` bị chặn với **HTTP `413`**, file sai magic bytes ZIP `PK\x03\x04` (`not_xlsx.xlsx`) bị chặn với **HTTP `415`**.

- [x] **6. Log một lượt E2E (cả GKSK lẫn CSLT): grep PII, token, URL query token, API key → 0 kết quả.**
  - **Bằng chứng**:
    - `server/src/logger.ts` cấu hình `pino` `redact` sâu nhiều tầng cho cả GKSK lẫn CSLT/HIS (`HOTEN`, `SOCMND_PASSPORT`, `NONGDOCON`, `MATUY`, `LYDO`, `TINHTRANGBENH`, `AccessToken`, `RefreshToken`, `refresh_token`, `access_token`, `CSLT_BASIC_AUTH_*`, `HIS_API_KEY`, `x-api-key`, `hoTen`, `soGiayTo`, `soHoChieu`, `soHc`, `soDienThoai`, `diaChi`, `case_fields_json`, Base64 ảnh...).
    - `server/src/cslt/csltClient.ts` chỉ log hằng số đường dẫn tĩnh (`CSLT_PATHS.REFRESH`, `CSLT_PATHS.REVOKE`), **tuyệt đối không log full URL/query string** của API 2 & API 3.
    - Quét `docs/evidence/S17/e2e-server.log` và `docs/evidence/CSLT-S7/e2e-server.log` (50 mẫu cấm) → **0 kết quả**.

- [x] **7. Danh sách giấy đối soát GKSK không chứa `MATUY`, `NONGDOCON`, `LYDO`, `TINHTRANGBENH` (chỉ có trong Drawer chi tiết 1 giấy).**
  - **Bằng chứng**:
    - `GET /api/certificates` gọi `stripSensitiveFields(row.fields)` trong `server/src/services/certificateService.ts` loại bỏ 4 khóa nhạy cảm; `client/src/pages/ListPage.tsx` không truy cập 4 trường này; chỉ `CertificateDetailDrawer.tsx` hiển thị trong khối riêng.

- [x] **8. Tên file tải về (`.xml`, `.zip`, `.xlsx`) an toàn với `SO` chứa `../`, dấu cách, tiếng Việt, `"`.**
  - **Bằng chứng**:
    - `server/src/services/exportService.ts` (`sanitizeXmlFileName`) và `buildContentDispositionAttachment` mã hóa `filename*=UTF-8''...` an toàn chống Header Injection / Path Traversal.

- [x] **9. Mọi truy vấn MSSQL dùng tham số `.input()`, không SQL ghép chuỗi; 100% bảng tiền tố `gksk_`; 0 `dangerouslySetInnerHTML`.**
  - **Bằng chứng**:
    - 4 migration (`001_init.sql`–`004_rbac.sql`) tạo đúng **12 bảng `dbo.gksk_*`** và **8 chỉ mục `ix_gksk_*`**, 0 `DROP TABLE`/`TRUNCATE`.
    - 100% câu SQL trong `server/src/db/mssqlRepo.ts` dùng `@param` qua `request.input(...)`, 0 câu `DELETE` thiếu `WHERE`.
    - Quét toàn bộ `client/src/**` xác nhận **0** `dangerouslySetInnerHTML` và **0** `window.alert`/`window.confirm`.

- [x] **10. `npm test` mặc định không mở kết nối tới MSSQL thật.**
  - **Bằng chứng**:
    - `server/src/db/connection.ts` (`createRepositories(pool?)`): mặc định trả `InMemoryRepositories` trong RAM khi không truyền `pool`. `scripts/verify-full-system.mjs` cô lập biến môi trường `DB_*`/`TEST_MSSQL_*` để ép `scripts/test-mssql.ts` chạy trên `Stateful T-SQL Pool Emulator` (`12/12` nhóm test PASS trên 12 bảng).

- [x] **11. `npm audit --omit=dev` không còn `critical` (theo dõi minh bạch `high`/`moderate` bắc cầu).**
  - **Bằng chứng**:
    - Dùng `exceljs` thay cho `xlsx`/SheetJS. `npm audit --omit=dev --json` ghi nhận **`critical = 0`** (còn `high = 4`, `moderate = 1` ở chuỗi phụ thuộc bắc cầu của `mssql`/`tedious`/`tar` và `uuid` trong `exceljs` mà ứng dụng không khai thác hàm rủi ro; không chạy `npm audit fix --force` để tránh breaking change).

- [x] **12. `.env` không nằm trong git (`git ls-files` → 0 file `.env`).**
  - **Bằng chứng**:
    - `.gitignore` chặn `.env`, `.env.*` (ngoại trừ `.env.example`); `git check-ignore -v .env` xác nhận được bỏ qua và `git ls-files` không chứa `.env`.

- [x] **13. Production: banner đỏ duy nhất thích ứng từng phân hệ + hộp xác nhận bắt buộc.**
  - **Bằng chứng**:
    - `client/src/components/EnvBanner.tsx` hiển thị tối đa **1 banner đỏ duy nhất** ở đầu trang (`data-testid="prod-env-banner"`), phụ thuộc độc lập `APP_ENV === 'production'` (GKSK) và `CSLT_ENV === 'production'` (Lưu trú CSLT).
    - Khi bật chế độ `production`, cả nút Đẩy cổng GKSK (`ListPage.tsx`) và Đẩy cổng CSLT (`CsltSubmitModal.tsx`) đều khóa nút gửi tới khi người dùng tick ô xác nhận.
    - `PUT /api/system/gksk-config` và `PUT /api/system/cslt-config` đều chặn `http://` khi phân hệ tương ứng chạy `production` (kể cả qua `action: 'reload_env'`) để bảo vệ dịch vụ khi khởi động lại.

- [x] **14. Phân quyền động RBAC v1.3: 17 mã quyền chuẩn, không hardcode admin, kiểm tra per-route & Realtime `isActive`.**
  - **Bằng chứng**:
    - 100% route bảo vệ gắn `requirePermission(...)` / `requireAnyPermission(...)` trực tiếp từng route (0 `router.use` không prefix), thiếu quyền trả thống nhất `403 FORBIDDEN_PERMISSION`.
    - Kiểm tra `isActive` Realtime (TTL 30s + invalidate tức thì + bypass khi login) ở cả route nghiệp vụ lẫn `/api/auth/me` & `/api/auth/change-password` (`401 ACCOUNT_DISABLED` kèm thu hồi phiên + revoke CSLT).
    - Tài khoản `.env` (`APP_LOGIN_USER`) là `super_admin` ngầm định (break-glass); `super_admin` luôn đủ 17/17 quyền và cấm gắn ghi đè (`400 SUPER_ADMIN_OVERRIDES_NOT_ALLOWED`).

- [x] **15. Chống tự khóa & Chống leo thang đặc quyền đối xứng (`403 PRIVILEGE_ESCALATION_DENIED`).**
  - **Bằng chứng**:
    - Khóa tự vô hiệu hóa (`400 CANNOT_DISABLE_SELF`), tự tước quyền quản trị kể cả qua sửa/xóa Role (`400 CANNOT_REVOKE_OWN_ADMIN`), khóa/gỡ `super_admin` cuối cùng (`400 LAST_SUPER_ADMIN_PROTECTED`), phụ thuộc quyền `*.view` (`400 PERMISSION_DEPENDENCY_VIOLATION`).
    - Áp dụng luật chống leo thang đối xứng trên mọi thao tác User (`POST /api/users`, `PUT /api/users/:id/permissions`, `PUT /api/users/:id/status`, `POST /api/users/:id/reset-password`) và Role (`POST/PUT/DELETE /api/roles`).

- [x] **16. Cô lập dữ liệu & an toàn CSLT Bộ Công An v1.5.**
  - **Bằng chứng**:
    - Tách riêng 2 khóa `CSLT_BASIC_AUTH_TOKEN` (API 1) và `CSLT_BASIC_AUTH_REFRESH` (API 2/3).
    - Tuyệt đối không gửi `SoBenhAn`, `recordKey`, `PortalStatus` lên API 4/5/12/13 hoặc vào Excel mẫu BCA (19/12 cột).
    - `CSLT_ENV=demo` chặn cứng gửi dữ liệu thật (`400 CSLT_DEMO_REAL_DATA_BLOCKED`); lỗi timeout/`5xx` dừng ngay không retry/tách lẻ để tránh trùng khai báo lưu trú.

- [x] **17. Phòng chống OOM ExcelJS (`1048576`) & An toàn phiên CSLT khi đăng xuất/đổi cấu hình.**
  - **Bằng chứng**:
    - `server/src/cslt/excelTemplate.ts` clamp `<dataValidation sqref="...1048576">` → `2000` trên buffer ZIP trước khi load vào `exceljs`.
    - `POST /api/auth/logout` và `PUT /api/system/cslt-config` tự động thu hồi phiên CSLT trên RAM qua API 3 và xóa sạch cache danh mục API 6–11.
