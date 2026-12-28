# STEP-PROMPTS.md — Bộ Prompt Copy-Paste & Khuyến nghị Model cho từng bước (`S0`–`S19` & `CSLT-S1`–`CSLT-S7`)

> Tài liệu này chứa trọn bộ prompt chuẩn cho **Phân hệ 1 (`S0`–`S19`)**, **Phân hệ 2 — Lưu trú CSLT (`CSLT-S1`–`CSLT-S7`)** và bộ prompt bảo trì sau go-live để bạn copy-paste vào từng phiên chat mới.
> Mỗi bước đã được gán sẵn **Model Gemini 4 khuyên dùng** (chỉ dùng dòng **Argon** và **Neon**, không dùng Carbon) tối ưu giữa độ chính xác nghiệp vụ và tốc độ/chi phí.

---

## Bảng tổng hợp Model Gemini 4 khuyên dùng theo bước

| Bước | Tên bước | Model khuyên dùng | Lý do chọn Model |
|---|---|---|---|
| **S0** | Khởi tạo monorepo | **Gemini 4 Neon (Medium)** | Dựng khung workspace, cấu hình TS/ESLint/Vitest và trang khung cơ bản theo cấu trúc có sẵn |
| **S1** | Cấu hình và logger | **Gemini 4 Neon (Medium)** | Đọc `.env` bằng `zod` (MSSQL + CSYT) và cấu hình `pino` redact theo danh sách trường đã chốt |
| **S2** | `shared`: đặc tả trường và kiểu | **Gemini 4 Neon (Medium)** | Khai báo bảng 25 trường BHXH và bảng mã thông điệp tiếng Việt theo đặc tả `DATA-SPEC.md §1–2` |
| **S3** | `shared`: chuẩn hóa & kiểm tra dữ liệu | **Gemini 4 Argon (Medium)** | Xử lý > 60 ca biên (ngày nhuận, serial Excel UTC, số 0 đầu CCCD, độ dài BHXH, 2 múi giờ `TZ`) |
| **S4** | Server: dựng XML | **Gemini 4 Neon (High)** | Hàm thuần dựng XML 25 thẻ đúng thứ tự BHXH, escape chặt, đối chiếu với `gksk_mau_ky_so_root.xml` |
| **S5** | Server: `msg_id`, envelope, chữ ký | **Gemini 4 Argon (Medium)** | Thuật toán ký gói tin SHA-256 viết hoa, RSA, `msg_id` giờ VN (UTC+7), bắt buộc khớp từng ký tự Golden Vector |
| **S6** | Mock API server | **Gemini 4 Argon (High)** | Dựng "Hệ thống Sở giả" độc lập, tái hiện đầy đủ kịch bản Postman `1.1 → 4.6`, idempotent `msg_id`, chế độ giả lập lỗi |
| **S7** | GKSK client (login, push, status, retry) | **Gemini 4 Argon (High)** | Logic bất đồng bộ phức tạp: cache token, status-trước-khi-retry, giữ nguyên `msg_id`, xử lý 429 `Retry-After` & 403 relogin |
| **S8** | DB (MSSQL `gksk_*` & Repository Interface) | **Gemini 4 Argon (Medium)** | Thiết kế `DbRepositories` interface, `InMemoryRepositories` cho test và `MssqlRepositories` tham số hóa an toàn |
| **S9** | Dịch vụ gửi (máy trạng thái) & gửi hàng loạt | **Gemini 4 Argon (High)** | Máy trạng thái gửi giấy, hàng đợi batch ≤ 2 song song / nghỉ 250ms (< 300 gói/phút), khôi phục khi khởi động |
| **S10** | API Đối soát, Chi tiết, Xuất XML/ZIP & Excel | **Gemini 4 Argon (Medium)** | Truy vấn 4 tab đối soát, ẩn trường nhạy cảm, đóng gói `.zip` nhiều XML và xuất Excel đối soát 29 cột |
| **S11** | Excel: mẫu và import ghi đè thông minh | **Gemini 4 Argon (High)** | Đọc Excel đa định dạng, nhận diện 5 chế độ xung đột `SO`, lưu 100% quân số có `SO`, round-trip với file đối soát 29 cột |
| **S12** | Xác thực ứng dụng (server) | **Gemini 4 Neon (High)** | Cookie session `HttpOnly`, middleware `requireAuth`, CSRF header `X-Requested-With`, rate-limit đăng nhập |
| **S13** | Client: khung, đăng nhập, API layer | **Gemini 4 Neon (High)** | Dựng khung React Router 2 trang (`Danh sách & Đối soát`, `Import Excel`), `LoginPage`, `EnvBanner` và chụp ảnh UI |
| **S14** | Client: trang Import Excel (ghi đè thông minh) | **Gemini 4 Argon (Medium)** | Bảng xem trước Import nhiều trạng thái đối chiếu DB, bộ lọc nhanh, mặc định chọn thông minh và chụp 4 ảnh UI |
| **S15** | Client: trang Danh sách & Đối soát + Xuất file | **Gemini 4 Argon (Medium)** | 4 tab đối soát, thẻ đếm trực tiếp, lọc theo đợt Excel/ngày/từ khóa, tải XML lẻ/ZIP, xuất Excel đối soát, chụp 4 ảnh UI |
| **S16** | Client: Đẩy cổng hàng loạt & Drawer Chi tiết | **Gemini 4 Argon (High)** | Polling tiến độ batch, hộp xác nhận production, Drawer 3 tab (25 trường chỉ đọc + XML preview + lịch sử gửi), chụp 5 ảnh UI |
| **S17** | Hardening và E2E trên mock | **Gemini 4 Argon (High)** | Viết Playwright E2E 3 luồng toàn trình, kiểm hiệu năng 1000 dòng, quét rò rỉ PII trong log, hoàn tất `SECURITY-CHECKLIST.md` |
| **S18** | Kiểm thử trên máy chủ kiểm thử thật & MSSQL | **Gemini 4 Argon (Medium)** | Phối hợp chạy 14 bước nghiệm thu trên MSSQL thật & cổng kiểm thử Sở, tổng hợp biên bản `S18-report.md` |
| **S19** | Đóng gói và hướng dẫn vận hành | **Gemini 4 Neon (Medium)** | Cấu hình Express phục vụ `client/dist` một cổng, viết `DEPLOY.md` (MSSQL + PM2/NSSM) và `USER-GUIDE.md` kèm ảnh |

---

## Chi tiết Prompt từng bước (Copy & Paste)

### Bước S0 — Khởi tạo monorepo
- **Model chọn trên UI**: `Gemini 4 Neon (Medium)`

```text
Hãy kích hoạt skill `gksk-step-runner` và đọc `AGENTS.md`, `project_context.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S0) và `docs/ARCHITECTURE.md` (§2).

Thực hiện DUY NHẤT bước **S0 — Khởi tạo monorepo**:
1. Khởi tạo git (nếu chưa có), tạo `package.json` gốc với npm workspaces (`["packages/*","server","client","tools/*"]`, `engines.node >= 20`) và các script gốc: `dev`, `lint`, `typecheck`, `test`, `build`.
2. Tạo `tsconfig.base.json` (strict) và `tsconfig.json` cho từng workspace (`packages/shared`, `server`, `client`); cấu hình ESLint, Prettier, `.editorconfig`, `.gitignore` (chặn `node_modules`, `dist`, `.env`, `coverage`).
3. Cài đặt Vitest ở các workspace; tạo `packages/shared` có hàm `ping()` + unit test; `server` (Express) có `GET /api/health` trả `{"ok":true}` + test Supertest; `client` (React 18 + Vite) hiển thị tiêu đề "GKSKLaiXe — Hệ thống Import Excel, Xuất XML & Đối soát GKSK Lái xe".
4. Viết và chạy script kiểm chứng `scripts/verify-S0.mjs` (chạy `lint`, `typecheck`, `test`, `build` và gọi thử `GET /api/health`), lưu kết quả vào `docs/evidence/S0/verify-output.txt`.
5. Khởi chạy `npm run dev`, dùng Browser Subagent mở trình duyệt truy cập client và chụp ảnh màn hình lưu tại `docs/evidence/S0/client-home.png`.
6. Cập nhật `CHANGELOG.md` và báo cáo kết quả theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc** (kèm ảnh `client-home.png` và kết quả `verify-output.txt`). Không làm sang bước S1.
```

---

### Bước S1 — Cấu hình và logger
- **Model chọn trên UI**: `Gemini 4 Neon (Medium)`

```text
Hãy kích hoạt skill `gksk-step-runner` và đọc `AGENTS.md`, `project_context.md` (§7), `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S1) và `docs/ARCHITECTURE.md` (§7).

Thực hiện DUY NHẤT bước **S1 — Cấu hình và logger**:
1. Tạo `.env.example` đầy đủ các biến theo `project_context.md §7` (gồm cấu hình MSSQL `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_ENCRYPT`, `DB_TRUST_SERVER_CERT`, cấu hình CSYT `GKSK_*`, và đăng nhập nội bộ `APP_LOGIN_*`, `SESSION_SECRET`).
2. Viết `server/src/config.ts` đọc và kiểm tra cấu hình bằng `zod` theo cơ chế fail-fast (báo rõ tên biến thiếu/sai, không in giá trị bí mật; chuẩn hóa `GKSK_BASE_URL` bỏ dấu `/` cuối; bắt buộc `https://` khi `APP_ENV=production`; `GKSK_SENDER_ID` mặc định bằng `GKSK_FACILITY_ID`).
3. Viết `server/src/logger.ts` bằng `pino` với cấu hình `redact` che toàn bộ `authorization`, `password`, `dbPassword`, `token`, `fields`, `data` ở mọi cấp.
4. Viết đầy đủ unit test cho `config.ts` và `logger.ts`, chạy cổng `npm run lint && npm run typecheck && npm test` xanh 100%.
5. Viết và chạy script kiểm chứng `scripts/verify-S1.ts` (thử cấu hình thiếu biến để chứng minh fail-fast và thử ghi log chứa mật khẩu/PII để chứng minh đầu ra bị che thành `[Redacted]`), lưu vào `docs/evidence/S1/verify-output.txt`.
6. Cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S2.
```

---

### Bước S2 — `shared`: đặc tả trường và kiểu
- **Model chọn trên UI**: `Gemini 4 Neon (Medium)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S2), `docs/DATA-SPEC.md` (§1, §2) và `docs/API-CONTRACT.md` (§9, §10).

Thực hiện DUY NHẤT bước **S2 — `shared`: đặc tả trường và kiểu**:
1. Tạo `packages/shared/src/fields.ts` mô tả chính xác 25 trường theo đúng thứ tự bảng BHXH ở `DATA-SPEC.md §1` (bắt đầu `SO`, `NGAYKHAM`, `HOTEN`, `GIOITINHVAL`... kết thúc `STATE`), gồm đầy đủ thuộc tính: `tag`, `label`, `type`, `maxLength`, `bhxhRequired`, `soRequired`, `enumValues`, `sensitive`, `inTemplate`, `readOnly`.
2. Tạo `packages/shared/src/types.ts` (`GkskRecord`, `Issue`, `ConflictMode`, v.v.) và `packages/shared/src/messages.ts` ánh xạ toàn bộ mã lỗi/cảnh báo ở `API-CONTRACT.md §9–10` và `LOCAL_*` ở `DATA-SPEC.md §2` (gồm cả `LOCAL_SO_EXISTS`, `LOCAL_SO_ACCEPTED_UNCHANGED`, `LOCAL_SO_ACCEPTED_MODIFIED`) sang thông điệp tiếng Việt có dấu.
3. Viết unit test kiểm tra chặt chẽ thứ tự 25 trường, `maxLength`, 3 trường `bhxhRequired=false`, 7 trường Sở bắt buộc, 4 trường nhạy cảm (`SENSITIVE_TAGS`), và đảm bảo 100% mã lỗi/cảnh báo có thông điệp tiếng Việt.
4. Viết và chạy script `scripts/verify-S2.ts` để xuất bảng Markdown đối chiếu toàn bộ 25 trường và bảng mã thông điệp tiếng Việt ra file `docs/evidence/S2/fields-and-messages-report.md`.
5. Chạy cổng `npm run lint && npm run typecheck && npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S3.
```

---

### Bước S3 — `shared`: chuẩn hóa và kiểm tra dữ liệu
- **Model chọn trên UI**: `Gemini 4 Argon (Medium)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S3), `docs/DATA-SPEC.md` (§1–§3) và `docs/TEST-PLAN.md` (§3.1).

Thực hiện DUY NHẤT bước **S3 — `shared`: chuẩn hóa và kiểm tra dữ liệu**:
1. Viết `packages/shared/src/normalize.ts` cài đặt hàm thuần `normalizeRecord(raw)` theo `DATA-SPEC.md §3` (trim, chuẩn hóa Unicode NFC, xóa ký tự điều khiển XML 1.0, chuyển đổi ngày `d/M/yyyy` / `yyyy-MM-dd` / `Date` / số serial Excel tính theo UTC từ gốc `1899-12-30` sang `dd/MM/yyyy`, giữ nguyên chuỗi ngày sai để validator bắt lỗi, giữ số 0 đầu của `SOCMND_PASSPORT`, chuẩn hóa enum `GIOITINHVAL` và `KETLUAN`, mặc định `STATE=ADD`).
2. Viết `packages/shared/src/validate.ts` cài đặt hàm thuần `validateRecord(record, ctx: { facilityId, today })` trả về `Issue[]` (gồm đủ các mã server-mirror R/W ở `DATA-SPEC.md §1` và `LOCAL_*` ở `§2`; gộp `LOCAL_BHXH_REQUIRED_EMPTY` thành đúng 1 dòng) cùng hàm `hasBlockingErrors(issues)`.
3. Viết bộ test data-driven ≥ 60 ca bao phủ toàn bộ ma trận ở `TEST-PLAN.md §3.1`, đạt độ phủ dòng `packages/shared` ≥ 95%, và kiểm chứng chạy test ở cả 2 múi giờ `TZ=Asia/Ho_Chi_Minh` và `TZ=America/Los_Angeles` đều xanh.
4. Viết và chạy script `scripts/verify-S3.ts` xuất báo cáo kết quả chuẩn hóa + kiểm tra các ca điển hình và thông số coverage ra `docs/evidence/S3/validation-report.md`.
5. Cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S4.
```

---

### Bước S4 — Server: dựng XML
- **Model chọn trên UI**: `Gemini 4 Neon (High)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S4), `docs/DATA-SPEC.md` (§4, §6) và `docs/reference/gksk_mau_ky_so_root.xml`.

Thực hiện DUY NHẤT bước **S4 — Server: dựng XML**:
1. Viết `server/src/gksk/xml.ts` gồm hàm thuần `buildGkskXml(record): string` và `toBase64Utf8(xml): string` theo đúng `DATA-SPEC.md §4`: khai báo `<?xml version="1.0" encoding="UTF-8"?>`, gốc `<root>`, xuất đủ 25 thẻ theo đúng thứ tự BHXH ở `DATA-SPEC.md §1`, thẻ rỗng ghi `<TAG></TAG>`, escape `& < > " '`, xóa ký tự điều khiển cấm của XML 1.0, tuyệt đối không có BOM (`0xFEFF`), không `DOCTYPE`, không comment, không `Signature`.
2. Viết unit test kiểm tra: snapshot XML bản ghi mẫu, round-trip bằng `fast-xml-parser` (kể cả ký tự `& < > " '`, tiếng Việt có dấu, xuống dòng), tính xác định (2 lần gọi ra chuỗi y hệt), và giải mã Base64 khớp byte UTF-8.
3. Viết và chạy script `scripts/verify-S4.ts` sinh ra 2 file XML thật `docs/evidence/S4/sample-gksk.xml` và `docs/evidence/S4/special-chars-gksk.xml`, đồng thời đối chiếu danh sách 25 thẻ với `docs/reference/gksk_mau_ky_so_root.xml` ghi vào `docs/evidence/S4/verify-output.txt`.
4. Chạy cổng `npm run lint && npm run typecheck && npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc** (nhúng nội dung `sample-gksk.xml` và dẫn link file). Không làm sang bước S5.
```

---

### Bước S5 — Server: `msg_id`, envelope, chữ ký
- **Model chọn trên UI**: `Gemini 4 Argon (Medium)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S5) và `docs/API-CONTRACT.md` (§3, §4, §5).

Thực hiện DUY NHẤT bước **S5 — Server: `msg_id`, envelope, chữ ký**:
1. Viết `server/src/gksk/envelope.ts`:
   - `newMsgId(senderId, nowMs)`: tính `YYMMDD` theo giờ Việt Nam (`UTC+7` cố định, không phụ thuộc múi giờ máy) + UUID v4 viết liền không gạch.
   - `buildEnvelope({ senderId, xml, msgId, sendDatetime, privateKeyPem? })`: dựng `header` giữ chính xác thứ tự 8 khóa (`version, sender_id, receiver_id, txn_type, msg_id, msg_type, data_type, send_datetime`), `data` (Base64 UTF-8 của XML) và `signature`.
2. Viết `server/src/gksk/signature.ts`: tính `H = SHA256_UPPER(JSON.stringify(header))`, `D = SHA256_UPPER(data.trim())`, `signed = H + "." + D`; nếu có `privateKeyPem` thì ký RSA-PKCS1v1.5-SHA256 ra Base64, nếu không có khóa thì trả `"CHUA-KY-" + signed.slice(0, 16)`.
3. Viết unit test kiểm tra khớp từng ký tự với **Golden Vector** ở `API-CONTRACT.md §5`, test `newMsgId` ở mốc giao thừa giờ VN (`16:59:59Z` vs `17:30:00Z`) trên nhiều `TZ`, test 10.000 `msg_id` không trùng, và test ký/verify RSA 2048-bit.
4. Viết và chạy script `scripts/verify-S5.ts` xuất gói tin mẫu `docs/evidence/S5/sample-envelope.json` và bảng đối chiếu từng dòng Golden Vector (`Expected` vs `Actual`) ra `docs/evidence/S5/verify-output.txt`.
5. Chạy cổng `npm run lint && npm run typecheck && npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S6.
```

---

### Bước S6 — Mock API server
- **Model chọn trên UI**: `Gemini 4 Argon (High)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S6), `docs/API-CONTRACT.md` (§1–§12) và `docs/TEST-PLAN.md` (§4).

Thực hiện DUY NHẤT bước **S6 — Mock API server**:
1. Xây dựng `tools/mock-gksk-api` (Express) độc lập (chỉ import danh sách thẻ từ `@gksk/shared`, không dùng chung code với `server/`), cài đặt:
   - `POST /api/auth/login`
   - `POST /api/platform/gksk-lai-xe/push` (kiểm tra `service-type: 100`, Bearer token, envelope, chữ ký, giải mã Base64, kiểm tra XML/DOCTYPE/>1MB/thiếu `SO`, áp dụng đầy đủ mã từ chối `API-CONTRACT.md §9` và mã cảnh báo `§10`, xử lý idempotent theo `msg_id` trả cùng `submission_id`, ghi đè theo `(facility, SO)` giữ nguyên `certificate_id`, trả 409 nếu `msg_id` của CSYT khác).
   - `GET /api/platform/gksk-lai-xe/status?msg_id=...` (trả `{ code, message, data }` không có `header`, hoặc 404).
   - Endpoint quản trị lỗi `POST /__mock/fail { mode: 'timeout'|'500'|'429'|'403-once', count: n }` để phục vụ test retry.
2. Cấu hình script `npm run dev:mock` ở `package.json` gốc.
3. Viết bộ test tự động tái hiện toàn bộ các kịch bản Postman `1.1 → 4.6` theo `API-CONTRACT.md §12`.
4. Viết và chạy script `scripts/verify-S6.ts` bật Mock Server thật, bắn tuần tự các request kịch bản `1.1 → 4.6` + kịch bản ép lỗi `429 Retry-After`, xuất biên bản chi tiết Request/Response ra `docs/evidence/S6/postman-scenarios-report.md`.
5. Chạy cổng `npm run lint && npm run typecheck && npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S7.
```

---

### Bước S7 — GKSK client (login, push, status, retry)
- **Model chọn trên UI**: `Gemini 4 Argon (High)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S7), `docs/API-CONTRACT.md` (§2, §6, §7, §8) và `docs/TEST-PLAN.md` (§3.3).

Thực hiện DUY NHẤT bước **S7 — GKSK client (login, push, status, retry)**:
1. Viết `server/src/gksk/client.ts`, `errors.ts` và `retry.ts`:
   - `login()` cache token tới `now + duration - 5 phút`.
   - `push(envelope)` và `status(msgId)` có timeout bằng `AbortController`, parse khoan dung 3 dạng phản hồi khác nhau (`login`, `push`, `status`), kiểm tra `header.ref_msg_id === msg_id`.
   - Phân loại kết quả thành `{ kind: 'accepted' | 'rejected' | 'transient' | 'config', ... }`.
   - Chính sách retry đúng `API-CONTRACT.md §8`: tối đa 3 lần thử lại (5s → 15s → 45s; gặp 429 chờ theo `Retry-After`), **trước mỗi lần gửi lại sau timeout/5xx bắt buộc gọi `status(msgId)` trước** (nếu status 200 thì lấy kết quả luôn, không push lại; nếu 404 mới push lại với **cùng `msg_id`, `send_datetime`, `data`, `signature`**). Gặp 403 thì login lại đúng 1 lần.
2. Viết đầy đủ bộ test tích hợp với Mock Server cho toàn bộ 13 kịch bản ở `TEST-PLAN.md §3.3` (dùng đồng hồ/`sleep` giả để test chạy nhanh) + spy logger khẳng định không bao giờ log token/`Authorization`.
3. Viết và chạy script `scripts/verify-S7.ts` chạy thực tế qua 6 tình huống retry/timeout/status-recovery/429/403 trên Mock Server và xuất nhật ký dòng thời gian (`timeline`) ra `docs/evidence/S7/retry-timeline-report.md`.
4. Chạy cổng `npm run lint && npm run typecheck && npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S8.
```

---

### Bước S8 — DB (MSSQL `gksk_*` & Repository Interface)
- **Model chọn trên UI**: `Gemini 4 Argon (Medium)`

```text
Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md` (§3), `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S8) và `docs/ARCHITECTURE.md` (§5).

Thực hiện DUY NHẤT bước **S8 — DB (MSSQL `gksk_*` & Repository Interface)**:
1. Định nghĩa `DbRepositories` interface tại `server/src/db/types.ts` cho 3 kho `batches`, `certificates`, `submissions` (hỗ trợ upsert theo `so` cho cả bản ghi `ready` và `invalid`, tra cứu hàng loạt `findBySoList(soList)`, truy vấn phân trang theo 4 tab đối soát `all | unsent | accepted | attention`, lọc `batchId`, khoảng ngày, từ khóa `q`, đếm thống kê `counts`, và `recoverOnStartup` chuyển `sending` → `error`).
2. Cài đặt `InMemoryRepositories` tại `server/src/db/inMemoryRepo.ts` làm mặc định cho `npm test` để kiểm thử nhanh và tuyệt đối không chạm vào MSSQL đang vận hành.
3. Tạo file migration `server/src/db/migrations/001_init.sql` và cài đặt `MssqlRepositories` (`server/src/db/mssqlRepo.ts` + `connection.ts`) dùng gói `mssql`:
   - 100% tên bảng có tiền tố `gksk_` (`gksk_schema_migrations`, `gksk_import_batches`, `gksk_certificates`, `gksk_submissions`).
   - Tự động kiểm tra và tạo bảng `gksk_*` nếu chưa tồn tại (`IF OBJECT_ID(...) IS NULL`). Tuyệt đối không có lệnh `DROP` hay `TRUNCATE`.
   - 100% câu truy vấn SQL dùng tham số qua `request.input('param', sql.Type, value)`, cấm ghép chuỗi SQL.
4. Viết bộ contract test cho repository (kể cả ký tự đặc biệt `%`, `_`, `'` trong tìm kiếm `q`) và test kiểm tra tĩnh file SQL / `mssqlRepo.ts`.
5. Viết và chạy script `scripts/verify-S8.ts` xuất biên bản kiểm chứng toàn bộ thao tác Repository và kết quả quét an toàn SQL `gksk_*` ra `docs/evidence/S8/db-verification-report.md`.
6. Chạy cổng `npm run lint && npm run typecheck && npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S9.
```

---

### Bước S9 — Dịch vụ gửi (máy trạng thái) và gửi hàng loạt
- **Model chọn trên UI**: `Gemini 4 Argon (High)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S9) và `docs/ARCHITECTURE.md` (§4, §6).

Thực hiện DUY NHẤT bước **S9 — Dịch vụ gửi (máy trạng thái) và gửi hàng loạt**:
1. Viết `server/src/services/sendService.ts` cài đặt máy trạng thái gửi 1 giấy `sendCertificate(id)` và tra lại trạng thái `refreshSubmission(submissionId)` theo đúng `ARCHITECTURE.md §6`:
   - Kiểm tra lại bằng `validateRecord`; nếu có lỗi chặn thì cập nhật trạng thái `invalid` và không gọi API.
   - Dựng XML → Base64 → tính `data_sha256`; tái sử dụng submission chưa có kết quả có cùng `data_sha256` (giữ nguyên `msg_id`, `send_datetime`) hoặc tạo mới khi dữ liệu đã thay đổi.
   - Lưu đầy đủ `attempts`, `http_status`, `res_code`, `result_status`, `server_submission_id`, `server_certificate_id`, `errors_json`, `warnings_json`, `last_error` (không chứa PII).
2. Viết `server/src/services/jobService.ts` quản lý hàng đợi gửi hàng loạt trong bộ nhớ (tối đa 2 request song song, nghỉ 250ms giữa các lần gửi để luôn dưới 300 gói/phút, tạm dừng hàng đợi khi gặp 429).
3. Tạo routes `server/src/routes/send.ts`: `POST /api/certificates/:id/send`, `POST /api/send`, `GET /api/jobs/:jobId`, `POST /api/submissions/:id/refresh`.
4. Viết bộ test tích hợp với Mock Server (gửi đơn, chặn giấy `invalid`, retry giữ `msg_id`, cập nhật dữ liệu sinh `msg_id` mới ghi đè cùng `certificate_id`, gửi batch 25 giấy và test giới hạn tốc độ batch 400 giấy với đồng hồ giả, spy logger cấm log PII).
5. Viết và chạy script `scripts/verify-S9.ts` chạy thật batch 25 giấy (gồm giấy hợp lệ, giấy bị từ chối và giấy lỗi mạng tạm thời) qua Mock Server, ghi nhật ký tiến độ và lịch sử submissions ra `docs/evidence/S9/batch-send-report.md`.
6. Chạy cổng `npm run lint && npm run typecheck && npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S10.
```

---

### Bước S10 — API Danh sách đối soát, Chi tiết chỉ đọc, Xuất XML (`.xml` & `.zip`) và Xuất Excel đối soát
- **Model chọn trên UI**: `Gemini 4 Argon (Medium)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S10), `docs/ARCHITECTURE.md` (§4, §8) và `docs/DATA-SPEC.md` (§5.4).

Thực hiện DUY NHẤT bước **S10 — API Danh sách đối soát, Chi tiết chỉ đọc, Xuất XML (`.xml` & `.zip`) và Xuất Excel đối soát**:
1. Viết `server/src/services/exportService.ts`:
   - `sanitizeXmlFileName(so)`: thay ký tự `/ \ : * ? " < > |` và `..` thành `_` an toàn.
   - `buildXmlZip(records)`: đóng gói nhiều file `<SO>.xml` của các giấy hợp lệ vào file `.zip`.
   - `buildReconcileExcel(items)`: dùng `exceljs` xuất file `.xlsx` đối soát gồm **23 cột dữ liệu gốc** (đúng thứ tự BHXH và định dạng Text `@` như file mẫu) cộng thêm **6 cột đối soát ở cuối** (`TRANG_THAI_DOI_SOAT`, `DOT_IMPORT`, `THOI_GIAN_DAY`, `MSG_ID`, `CERTIFICATE_ID_SO`, `CHI_TIET_LOI_CANH_BAO`) theo đúng `DATA-SPEC.md §5.4`.
2. Viết `server/src/services/certificateService.ts`, `server/src/routes/certificates.ts` và `server/src/middleware/errorHandler.ts` cho các endpoint:
   - `GET /api/batches`
   - `GET /api/certificates` (hỗ trợ `tab=all|unsent|accepted|attention`, `status`, `batchId`, `fromDate`, `toDate`, `q`, `page`, `pageSize`; trả kèm `counts`; **tuyệt đối không trả 4 trường nhạy cảm ở danh sách**)
   - `GET /api/certificates/export-excel`
   - `POST /api/certificates/xml-zip`
   - `GET /api/certificates/:id` (chi tiết chỉ đọc đủ 25 trường + `issues` + `xml` nếu hợp lệ)
   - `DELETE /api/certificates/:id`
   - `GET /api/certificates/:id/xml`
   - `GET /api/certificates/:id/submissions`
   *(Lưu ý: Không tạo các endpoint tạo/sửa tay `POST /api/certificates` hay `PUT /api/certificates/:id`)*.
3. Viết đầy đủ test Supertest cho mọi endpoint trên.
4. Viết và chạy script `scripts/verify-S10.ts` để sinh và lưu **3 file thật** vào `docs/evidence/S10/`:
   - `docs/evidence/S10/TEST_75001_0001.xml`
   - `docs/evidence/S10/GKSK_XML_batch.zip`
   - `docs/evidence/S10/GKSK_doi_soat_sample.xlsx`
   kèm log kiểm tra vào `docs/evidence/S10/verify-output.txt`.
5. Chạy cổng `npm run lint && npm run typecheck && npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc** (dẫn link trực tiếp tới 3 file `.xml`, `.zip`, `.xlsx` vừa sinh). Không làm sang bước S11.
```

---

### Bước S11 — Excel: mẫu và import ghi đè thông minh
- **Model chọn trên UI**: `Gemini 4 Argon (High)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S11), `docs/DATA-SPEC.md` (§5.1–§5.4) và `docs/TEST-PLAN.md` (§2.1).

Thực hiện DUY NHẤT bước **S11 — Excel: mẫu và import ghi đè thông minh**:
1. Viết `tests/fixtures/make-fixtures.ts` sinh bộ file Excel kiểm thử theo `TEST-PLAN.md §2.1`.
2. Viết `server/src/services/importService.ts` và `server/src/routes/import.ts` (`GET /api/import/template`, `POST /api/import/excel`, `POST /api/import/commit` dùng `multer` bộ nhớ ≤ 5 MB, kiểm tra magic bytes `PK`):
   - `buildTemplate()`: tạo `GKSK_mau_nhap_lieu.xlsx` có sheet `GKSK` (23 cột thứ tự BHXH, định dạng Text `@` 2000 dòng đầu, freeze dòng 1, dropdown validation) và sheet `HuongDan` sinh từ `FIELDS`.
   - `previewImport(buffer)`: đọc Excel (hỗ trợ bí danh `GIOITINH` → `GIOITINHVAL`, công thức, rich-text, serial date, giữ số 0 đầu; từ chối nếu thiếu cột bắt buộc hoặc > 1000 dòng), đối chiếu từng dòng với DB theo mã `SO` để phân loại đúng 5 chế độ `conflictMode` (`new`, `overwrite_pending`, `accepted_unchanged`, `accepted_modified`, `missing_so`) và gán `defaultSelected` theo `DATA-SPEC.md §5.2`.
   - `commitImport(payload)`: lưu/ghi đè cả các dòng hợp lệ (`ready`) lẫn dòng có lỗi dữ liệu (`invalid`, có `SO` ≤ 30 ký tự) được chọn vào DB gắn với đợt import `gksk_import_batches` để khớp 100% quân số đối soát.
3. Viết đầy đủ test cho toàn bộ fixtures ở `TEST-PLAN.md §2.1` + test **round-trip với file Excel đối soát 29 cột của S10** (sửa dòng lỗi ngay trên file Excel đối soát 29 cột rồi đưa vào `previewImport` → 6 cột đối soát cuối tự động được bỏ qua và dòng lỗi sau khi sửa trở thành `ready`).
4. Viết và chạy script `scripts/verify-S11.ts` để sinh file mẫu thật `docs/evidence/S11/GKSK_mau_nhap_lieu.xlsx` và biên bản kiểm chứng luồng ghi đè thông minh + round-trip file đối soát ra `docs/evidence/S11/smart-import-report.md`.
5. Chạy cổng `npm run lint && npm run typecheck && npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S12.
```

---

### Bước S12 — Xác thực ứng dụng (server)
- **Model chọn trên UI**: `Gemini 4 Neon (High)`

```text
Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S12) và `docs/ARCHITECTURE.md` (§4, §7).

Thực hiện DUY NHẤT bước **S12 — Xác thực ứng dụng (server)**:
1. Cài đặt `server/src/routes/auth.ts` (`POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`) và `GET /api/config` (chỉ trả `{ appEnv, facilityId, facilityName, baseUrlHost }`, tuyệt đối không chứa mật khẩu/token/DB).
2. Cài đặt `server/src/middleware/requireAuth.ts`, `rateLimit.ts` (giới hạn 10 lần đăng nhập sai / 15 phút / IP → trả 429), kiểm tra CSRF header `X-Requested-With: gksk` cho mọi method ghi (`POST`, `PUT`, `DELETE` → thiếu trả 403), cookie phiên `HttpOnly`, `SameSite=Lax`, `Secure` khi production, và `helmet`.
3. Viết test tự động quét toàn bộ router của Express app để khẳng định 100% endpoint nghiệp vụ đều trả `401` khi chưa đăng nhập, kiểm tra `403` khi thiếu `X-Requested-With`, kiểm tra `429` khi sai mật khẩu quá 10 lần, và cập nhật các test tích hợp S9–S11 dùng phiên đăng nhập hợp lệ.
4. Viết và chạy script `scripts/verify-S12.ts` xuất bảng quét bảo mật toàn bộ route ra `docs/evidence/S12/auth-security-report.md`.
5. Chạy cổng `npm run lint && npm run typecheck && npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S13.
```

---

### Bước S13 — Client: khung, đăng nhập, API layer
- **Model chọn trên UI**: `Gemini 4 Neon (High)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `modern-web-guidance`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S13) và `docs/ARCHITECTURE.md` (§1, §2, §4).

Thực hiện DUY NHẤT bước **S13 — Client: khung, đăng nhập, API layer**:
1. Xây dựng tầng gọi API `client/src/api/{http,auth,certificates,import,send}.ts` (tự động gắn header `X-Requested-With: gksk`, chuẩn hóa lỗi, tự chuyển về trang đăng nhập khi gặp `401`).
2. Xây dựng `LoginPage.tsx`, `EnvBanner.tsx` (hiển thị banner đỏ nổi bật khi `appEnv === 'production'`, hiển thị mã & tên CSYT) và khung điều hướng chính trong `App.tsx` gồm đúng 2 trang: **Danh sách & Đối soát** (`/`) và **Import Excel** (`/import`) — tuyệt đối không có trang Nhập liệu.
3. Viết component test bằng Vitest + Testing Library cho luồng đăng nhập, xử lý 401 và hiển thị `EnvBanner`.
4. Khởi chạy ứng dụng thật (`npm run dev:mock`), dùng Browser Subagent mở trình duyệt thao tác và **chụp đủ 3 ảnh màn hình thực tế** theo yêu cầu:
   - `docs/evidence/S13/01-login-page.png`
   - `docs/evidence/S13/02-app-shell-test-env.png`
   - `docs/evidence/S13/03-app-shell-prod-banner.png`
   đồng thời xác nhận 0 lỗi console và không lộ token CSYT trong tab Network.
5. Chạy cổng `npm run lint && npm run typecheck && npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc** (đính kèm cả 3 ảnh chụp màn hình). Không làm sang bước S14.
```

---

### Bước S14 — Client: trang Import Excel (ghi đè thông minh)
- **Model chọn trên UI**: `Gemini 4 Argon (Medium)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `modern-web-guidance`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S14) và `docs/DATA-SPEC.md` (§5.1–§5.3).

Thực hiện DUY NHẤT bước **S14 — Client: trang Import Excel (ghi đè thông minh)**:
1. Xây dựng `client/src/pages/ImportPage.tsx` và `client/src/components/IssueList.tsx`:
   - Nút **Tải file Excel mẫu** (`GKSK_mau_nhap_lieu.xlsx`) và vùng chọn/kéo-thả file `.xlsx`.
   - Thẻ tóm tắt kết quả đọc file: Tổng số dòng, Hợp lệ (`ready`), Lỗi dữ liệu (`invalid`), Ghi đè bản chưa đẩy, Đã đẩy thành công (không đổi / có sửa), cùng cảnh báo cột lạ bị bỏ qua hoặc lỗi thiếu cột bắt buộc.
   - Bộ lọc nhanh trên bảng xem trước: `Tất cả`, `Được chọn lưu`, `Có lỗi dữ liệu`, `Ghi đè`, `Đã đẩy thành công`.
   - Bảng xem trước từng dòng hiển thị rõ: Số dòng Excel, `SO`, `HOTEN`, `NGAYSINH`, `KETLUAN`, huy hiệu dữ liệu (✅/⚠️/⛔), huy hiệu đối chiếu DB (`Mới` / `Ghi đè bản cũ` / `Đã đẩy - Không đổi` / `Đã đẩy - Có sửa`), danh sách lỗi/cảnh báo tiếng Việt.
   - Checkbox chọn dòng tuân thủ đúng mặc định thông minh (`new` và `overwrite_pending` mặc định chọn kể cả dòng `invalid` có `SO` để lưu đủ 100% quân số đối soát; `accepted_unchanged` và `accepted_modified` mặc định bỏ chọn; khi người dùng chủ động tick dòng `accepted_modified` thì hiển thị xác nhận ghi đè giấy đã đẩy; dòng thiếu/quá dài `SO` bị khóa checkbox).
   - Nút **Lưu vào Danh sách đối soát** → lưu xong tự chuyển sang trang Danh sách & Đối soát.
2. Viết đầy đủ component test bằng Vitest + Testing Library.
3. Khởi chạy `npm run dev:mock`, dùng Browser Subagent mở trình duyệt nạp các file Excel mẫu và **chụp đủ 4 ảnh màn hình thực tế**:
   - `docs/evidence/S14/01-import-upload.png`
   - `docs/evidence/S14/02-import-preview-mixed.png`
   - `docs/evidence/S14/03-import-preview-smart-overwrite.png`
   - `docs/evidence/S14/04-import-missing-col-error.png`
4. Chạy cổng `npm run lint && npm run typecheck && npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc** (đính kèm cả 4 ảnh chụp màn hình). Không làm sang bước S15.
```

---

### Bước S15 — Client: trang Danh sách & Đối soát, Xuất XML (`.xml`/`.zip`) và Xuất Excel đối soát
- **Model chọn trên UI**: `Gemini 4 Argon (Medium)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `modern-web-guidance`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S15) và `docs/ARCHITECTURE.md` (§4, §8).

Thực hiện DUY NHẤT bước **S15 — Client: trang Danh sách & Đối soát, Xuất XML (`.xml`/`.zip`) và Xuất Excel đối soát**:
1. Xây dựng `client/src/pages/ListPage.tsx`, `client/src/components/ReconcileSummary.tsx` và `client/src/components/StatusBadge.tsx`:
   - Thanh thẻ thống kê đối soát & 4 Tab lọc nhanh: **Tất cả**, **Chưa đẩy (Sẵn sàng)** (`ready`), **Đã đẩy thành công** (`accepted`), **Cần xử lý** (`invalid` = Lỗi dữ liệu Excel, `rejected` = Cổng Sở từ chối, `error` = Lỗi mạng/Cấu hình).
   - Bộ lọc đối soát theo **Đợt import (file Excel)**, khoảng ngày, ô tìm kiếm (`SO`, `HOTEN`, `SOCMND_PASSPORT`), phân trang. Đảm bảo bảng danh sách không hiển thị 4 trường nhạy cảm.
   - Thanh công cụ xuất dữ liệu: nút **Xuất Excel đối soát** (29 cột theo bộ lọc hiện tại), nút **Tải XML (.zip)** cho các giấy hợp lệ đã tick chọn, và nút **Tải `<SO>.xml`** lẻ trên từng dòng hợp lệ (khóa nút tải XML với dòng `invalid`).
2. Viết đầy đủ component test bằng Vitest + Testing Library.
3. Khởi chạy `npm run dev:mock`, dùng Browser Subagent mở trình duyệt thao tác và **chụp đủ 4 ảnh màn hình thực tế**:
   - `docs/evidence/S15/01-reconcile-tab-all.png`
   - `docs/evidence/S15/02-reconcile-tab-accepted.png`
   - `docs/evidence/S15/03-reconcile-tab-attention.png`
   - `docs/evidence/S15/04-batch-filter-and-search.png`
4. Chạy cổng `npm run lint && npm run typecheck && npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc** (đính kèm cả 4 ảnh chụp màn hình). Không làm sang bước S16.
```

---

### Bước S16 — Client: Đẩy cổng hàng loạt & Ngăn trượt (Drawer) Chi tiết chỉ đọc
- **Model chọn trên UI**: `Gemini 4 Argon (High)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `modern-web-guidance`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S16) và `docs/ARCHITECTURE.md` (§4, §6, §8).

Thực hiện DUY NHẤT bước **S16 — Client: Đẩy cổng hàng loạt & Ngăn trượt (Drawer) Chi tiết chỉ đọc**:
1. Tích hợp luồng **Đẩy cổng** trên `ListPage.tsx`:
   - Chọn nhiều giấy (`ready` / `error`) → nút **Đẩy cổng các giấy đã chọn** (hộp thoại xác nhận; khi `APP_ENV=production` hiển thị cảnh báo đỏ bắt xác nhận).
   - Thanh tiến độ theo `jobId` (polling 1s) hiển thị trực quan số giấy đã xử lý / thành công / bị từ chối / lỗi; tự động làm mới bảng và số đếm đối soát.
   - Nút thao tác nhanh trên dòng: **Đẩy cổng**, **Gửi lại** (khi lỗi mạng), **Tra trạng thái**.
2. Xây dựng `client/src/components/CertificateDetailDrawer.tsx` và `XmlPreview.tsx` (mở ngăn trượt bên phải ngay trên trang Danh sách, giữ nguyên bộ lọc và vị trí cuộn của bảng):
   - **Tab 1 — Thông tin giấy (25 trường chỉ đọc) & Lỗi/Cảnh báo**: hiển thị đủ 25 trường (tách nhóm riêng 4 trường nhạy cảm `NONGDOCON`, `MATUY`, `LYDO`, `TINHTRANGBENH`), danh sách lỗi/cảnh báo tiếng Việt và hướng dẫn sửa trên file Excel / file Excel đối soát rồi Import đè theo `SO`.
   - **Tab 2 — Xem trước XML (`XmlPreview`)**: mã nguồn XML, nút Sao chép XML, nút Tải `<SO>.xml`.
   - **Tab 3 — Lịch sử đẩy cổng**: bảng các lần gửi (`msg_id`, thời gian, HTTP status, kết quả, `server_submission_id`, `server_certificate_id`, lỗi/cảnh báo, nút **Tra lại trạng thái**).
3. Viết đầy đủ component test bằng Vitest + Testing Library.
4. Khởi chạy `npm run dev:mock`, dùng Browser Subagent thao tác thực tế toàn bộ luồng và **chụp đủ 5 ảnh màn hình thực tế**:
   - `docs/evidence/S16/01-batch-send-confirm-and-progress.png`
   - `docs/evidence/S16/02-drawer-tab-25-fields.png`
   - `docs/evidence/S16/03-drawer-tab-xml-preview.png`
   - `docs/evidence/S16/04-drawer-tab-submission-history.png`
   - `docs/evidence/S16/05-retry-same-msgid.png`
5. Chạy cổng `npm run lint && npm run typecheck && npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc** (đính kèm cả 5 ảnh chụp màn hình). Không làm sang bước S17.
```

---

### Bước S17 — Hardening và E2E trên mock
- **Model chọn trên UI**: `Gemini 4 Argon (High)`

```text
Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S17), `docs/TEST-PLAN.md` (§1, §6, §7) và `docs/ARCHITECTURE.md` (§7).

Thực hiện DUY NHẤT bước **S17 — Hardening và E2E trên mock**:
1. Cài đặt và viết bộ test Playwright E2E (`tests/e2e/*`, chạy qua `npm run test:e2e` với `dev:mock`) cho 3 luồng toàn trình:
   - Luồng 1: Đăng nhập → Tải mẫu Excel → Import file có cả dòng hợp lệ và dòng lỗi → Kiểm tra số đếm 4 tab đối soát.
   - Luồng 2: Xem Drawer chi tiết 25 trường & Xem trước XML → Tải XML lẻ & `.zip` → Đẩy cổng hàng loạt → Xuất file Excel đối soát 29 cột.
   - Luồng 3: Sửa dòng lỗi ngay trên file Excel đối soát 29 cột → Import đè lại (kiểm chứng tự bỏ chọn dòng `accepted` không đổi và tự tick dòng ghi đè) → Đẩy cổng dòng vừa sửa thành công + kịch bản lỗi mạng tạm thời → bấm Gửi lại giữ nguyên `msg_id`.
2. Kiểm tra hiệu năng: import `big_1000.xlsx` (1000 dòng) < 10 giây; gửi 1000 giấy tới mock không treo UI.
3. Rà soát toàn bộ mục bảo mật ở `TEST-PLAN.md §6`, quét log E2E đảm bảo 0 kết quả cho `TEST NGUYEN`, `TESTGKSK`, `Bearer`, `eyJ`, `DB_PASSWORD`, chạy `npm audit --omit=dev`, và tạo `docs/SECURITY-CHECKLIST.md` đã tick đủ kèm bằng chứng.
4. Viết và chạy script `scripts/verify-S17.ts` chạy E2E 3 lần liên tiếp để khẳng định không flaky, chụp ảnh kết quả các luồng E2E lưu vào `docs/evidence/S17/e2e-*.png` và xuất báo cáo tổng hợp vào `docs/evidence/S17/e2e-and-security-report.md`.
5. Chạy cổng `npm run lint && npm run typecheck && npm test && npm run test:e2e` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S18.
```

---

### Bước S18 — Kiểm thử trên máy chủ kiểm thử thật & MSSQL thật
- **Model chọn trên UI**: `Gemini 4 Argon (Medium)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S18), `docs/TEST-PLAN.md` (§5) và `docs/OPEN-QUESTIONS.md`.

Thực hiện bước **S18 — Kiểm thử trên máy chủ kiểm thử thật & MSSQL thật**:
1. Hướng dẫn và kiểm tra kết nối MSSQL thật trên server hiện tại (`npm run test:mssql` / khởi động server tạo 4 bảng `gksk_*` an toàn).
2. Chuẩn bị sẵn bộ file Excel dữ liệu giả kiểm thử (`SO` bắt đầu bằng `TEST.`, `HOTEN` bắt đầu bằng `TEST`, `SOCMND_PASSPORT` là `TESTGKSK01...`, kèm ca kiểm tra thẻ rỗng Q2 và ca kiểm tra độ dài 30 ký tự tiếng Việt có dấu Q13) để thực hiện tuần tự 14 bước nghiệm thu trong `TEST-PLAN.md §5` với môi trường kiểm thử của Sở Y tế.
3. Ghi nhận đầy đủ kết quả thực tế (`msg_id`, `submission_id`, `certificate_id`, mã phản hồi, ảnh chụp màn hình bảng `gksk_*` và giao diện đối soát) vào `docs/evidence/S18/S18-report.md`, chốt các câu hỏi còn lại trong `docs/OPEN-QUESTIONS.md` và cập nhật `DATA-SPEC.md` nếu server thật có điểm khác biệt.
4. Cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S19 khi chưa chốt xong S18.
```

---

### Bước S19 — Đóng gói và hướng dẫn vận hành
- **Model chọn trên UI**: `Gemini 4 Neon (Medium)`

```text
Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S19) và `docs/ARCHITECTURE.md`.

Thực hiện DUY NHẤT bước **S19 — Đóng gói và hướng dẫn vận hành**:
1. Cấu hình `server` khi chạy ở chế độ production phục vụ luôn thư mục tĩnh `client/dist` (một tiến trình Node/Express duy nhất, một cổng duy nhất cho cả giao diện React và `/api/*`).
2. Viết `docs/DEPLOY.md` chi tiết cho Windows Server: yêu cầu Node ≥ 20 LTS, cấu hình tài khoản & quyền MSSQL cho 4 bảng `gksk_*`, cấu hình `.env`, chạy dịch vụ nền bằng PM2 hoặc NSSM, cấu hình reverse proxy HTTPS, sao lưu DB, xoay vòng log, đổi mật khẩu/khóa RSA.
3. Viết `docs/USER-GUIDE.md` bằng tiếng Việt dễ hiểu cho nhân viên y tế, có nhúng ảnh chụp màn hình thực tế từ `docs/evidence/` cho toàn bộ quy trình: Đăng nhập → Tải mẫu Excel → Import Excel → Kiểm tra 4 tab Đối soát & Xem Drawer chi tiết → Xuất XML (`.xml` / `.zip`) → Đẩy cổng → Xuất Excel đối soát → Sửa lỗi trên file Excel đối soát & Import đè lại.
4. Viết và chạy script `scripts/verify-S19.mjs` chạy `npm run build`, khởi chạy tiến trình đơn `server/dist/index.js`, kiểm tra truy cập giao diện tĩnh + `/api/health` + `/api/config` trên cùng 1 cổng, lưu log vào `docs/evidence/S19/verify-output.txt` và chụp ảnh màn hình `docs/evidence/S19/production-single-port.png`.
5. Cập nhật `CHANGELOG.md` lên phiên bản `1.0.0`, đặt thẻ git `v1.0.0` và báo cáo nghiệm thu tổng kết theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**.
```

---

## PHẦN 1B — Bộ Prompt Copy-Paste Phân Hệ 2: Lưu Trú & Tạm Trú CSLT (`CSLT-S1` → `CSLT-S7`)

### Bảng tổng hợp Model Gemini 4 khuyên dùng cho Phân hệ 2 (CSLT)

| Bước | Tên bước | Model khuyên dùng | Lý do chọn Model |
|---|---|---|---|
| **CSLT-S1** | Cấu hình (`HIS_*`, `CSLT_*`), Logger redact & Shared core CSLT | **Gemini 4 Neon (High)** | Nhiều ca biên chuẩn hóa (giới tính BHXH `0=Nam/1=Nữ`, 31 khoa, 63→34 tỉnh, mốc 30 ngày dương lịch `GH`, `thoiHanTamTruVnStr`, 2 múi giờ `TZ`) |
| **CSLT-S2** | CSDL MSSQL `003_cslt.sql` (3 bảng `gksk_cslt_*`) & Đồng bộ Repo | **Gemini 4 Neon (High)** | Đảm bảo 100% SQL `.input()` tham số hóa, đồng bộ `InMemory`/`Mssql`, `recoverCsltOnStartup()`, cập nhật đúng test tĩnh `repo.test.ts` |
| **CSLT-S3** | Mock HIS/CSLT, `hisClient`, `csltSessionStore` & `csltClient` (13 API) | **Gemini 4 Neon (High)** | Nhiều bẫy giao thức & concurrency: 2 Basic Auth, `soHoChieu` vs `soHc`, Refresh Mutex, Auto Revoke, `fallbackSingleOn400`, dừng ngay timeout/5xx, cấm log URL query token |
| **CSLT-S4** | Excel Templates CSLT (chống OOM `1048576→2000`) & `csltSyncService` | **Gemini 4 Neon (High)** | Xử lý bẫy `exceljs` 8,38M DataValidation, đọc/xuất 2 mẫu BCA (sheet `KBTT` ở vị trí 2, 653 dòng style sẵn) + Đối soát, Non-empty Merge `Q18` |
| **CSLT-S5** | `csltPortalService`, Routes `/api/cslt/*` & `/api/system/cslt-config` | **Gemini 4 Neon (High)** | Thứ tự gắn router trước `adminOnlyApi`, giữ nguyên 4 khóa `/api/config`, tách VN/NNN khi `declare`/`TS` & chặn trộn `GH`, khóa `DELETE 409`, dọn phiên/cache khi đổi nóng cấu hình |
| **CSLT-S6** | Frontend phân hệ Lưu trú (`/cslt`) & Cấu hình nóng HIS/CSLT | **Gemini 4 Neon (High)** | Giao diện đa trạng thái (6 tab, banner theo `CSLT_ENV`, Drawer sửa nhanh/`manual_confirm`, đặt ngày đi hàng loạt, hộp xác nhận 2 bước, chụp đủ 7 ảnh UI) |
| **CSLT-S7** | Kiểm thử toàn trình trên Mock, Quét bảo mật & Nghiệm thu (`Q14`) | **Gemini 4 Neon (High)** | Kiểm thử E2E toàn trình, quét 0 rò rỉ PII/token/URL query, đối chiếu API 7 thật (`Q14`), chạy `test:mssql` 8 bảng |

---

### Bước CSLT-S1 — Cấu hình (`HIS_*`, `CSLT_*`), Logger redact & Shared core CSLT
- **Model chọn trên UI**: `Gemini 4 Neon (High)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `project_context.md`, `CHANGELOG.md`, `docs/CSLT-SPEC.md` (§2–§3, §5.1, §5.3, §8), `docs/IMPLEMENTATION-PLAN.md` (mục CSLT-S1) và `docs/TEST-PLAN.md` (§8.2).

Thực hiện DUY NHẤT bước **CSLT-S1 — Cấu hình (`HIS_*`, `CSLT_*`), Logger redact & Shared core CSLT**:
1. Mở rộng `server/src/config.ts` đọc các biến tùy chọn `HIS_*` (`HIS_API_SERVER_URL` / alias `API_SERVER_URL`, `HIS_TIMEOUT_MS`, `HIS_API_KEY` / alias `CSHARP_API_KEY`) và `CSLT_*` (`CSLT_ENV`, `CSLT_BASE_URL` — khi `CSLT_ENV=production` bắt buộc `https://`, ngoại lệ duy nhất chỉ cho phép `http://` khi host là loopback `127.0.0.1`/`localhost`/`::1` VÀ `APP_ENV=test` để chạy `dev:mock` chụp banner production `Q26`, `CSLT_BASIC_AUTH_TOKEN`, `CSLT_BASIC_AUTH_REFRESH`, `CSLT_TIMEOUT_MS`, `CSLT_TOKEN_REFRESH_BUFFER_SEC`, `CSLT_BATCH_SIZE`, `CSLT_CATALOG_TTL_MS`, `CSLT_SESSION_IDLE_TTL_MS`). Đảm bảo khi để trống toàn bộ biến HIS/CSLT, Phân hệ 1 (GKSK) vẫn khởi động & pass 100% test cũ.
2. Mở rộng `REDACT_PATHS` trong `server/src/logger.ts` che toàn bộ bí mật & PII CSLT theo `docs/CSLT-SPEC.md §8 #1` (gồm cả `x-api-key`, `X-Api-Key`, `refresh_token`, `access_token`, `hoTen`, `soGiayTo`, `soHoChieu`, `soHc`, `soDienThoai`, `diaChi`).
3. Tạo `packages/shared/src/cslt/{types,catalogs,normalize,validate,index}.ts` và re-export tại `packages/shared/src/index.ts`:
   - `catalogs.ts`: đủ 31 Khoa/Phòng (`DEPARTMENT_LIST` + `0 = Tất cả khoa` = 32 mục), đủ 63→34 tỉnh `GSO2_TO_MATT` khớp `CSLT-SPEC.md §3.3`, loại giấy tờ `1..9`, nơi cư trú `1..3`, lý do cư trú mặc định `18 - Chữa bệnh`.
   - `normalize.ts`: giới tính HIS theo **chuẩn BHXH (`0`/`"0"` = Nam, `1`/`"1"` = Nữ, `Q15`)**; chuẩn hóa ngày/giờ `UTC+7` (giữ `HH:mm:ss`, không tự bịa ngày khi trống; NNN `NgaySinhDungDen = "M"` → `"Y"` + `"<YYYY>-01-01"` cho API 4); sinh `recordKey`; `isDemoSafeCsltRecord` (không phân biệt hoa/thường: `SoBenhAn` bắt đầu `TESTBA` hoặc `HoTen` bắt đầu `TEST` / `[TEST]`); hàm `Non-empty Merge` (`Q18`).
   - `validate.ts`: kiểm tra tĩnh (giấy tờ `1..8` chặn `9`, `soPhong` bắt buộc, `lyDoCuTru === 20` bắt buộc `lyDoChiTiet` & khác `20` bỏ trống, `thoiHanTamTruStr` NNN, `ngayDi >= ngayDen`), kiểm tra tương đối `UTC+7` (`CSLT_ARRIVAL_EXPIRED`), luật gia hạn `GH` (VN `<= 30` **ngày dương lịch** từ ngày đến `Q22`, NNN `thoiHanTamTruVnStr >= hôm nay` & `>= hạn cũ`), chống trùng lô.
4. Viết ≥ 40 unit test phủ trọn ma trận `TEST-PLAN.md §8.2` (kiểm xanh ở cả 2 múi giờ `TZ`), viết & chạy `scripts/verify-CSLT-S1.ts` lưu bằng chứng tại `docs/evidence/CSLT-S1/verify-output.txt`.
5. Chạy `npm run lint && npm run typecheck && npm test` xanh 100%, cập nhật `CHANGELOG.md` và báo cáo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang `CSLT-S2`.
```

---

### Bước CSLT-S2 — CSDL MSSQL (`003_cslt.sql`) & Đồng bộ Repository
- **Model chọn trên UI**: `Gemini 4 Neon (High)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/CSLT-SPEC.md` (§4), `docs/ARCHITECTURE.md` (§5), `docs/IMPLEMENTATION-PLAN.md` (mục CSLT-S2) và `server/src/db/repo.test.ts`.

Thực hiện DUY NHẤT bước **CSLT-S2 — CSDL MSSQL (`003_cslt.sql`) & Đồng bộ Repository**:
1. Tạo `server/src/db/migrations/003_cslt.sql` (`IF OBJECT_ID(..., N'U') IS NULL`, tuyệt đối không `DROP`/`TRUNCATE`) cho 3 bảng `dbo.gksk_cslt_batches`, `dbo.gksk_cslt_cases` (đủ cột `manual_edited`, `previous_status`, `UNIQUE (cslt_env, record_key)`), `dbo.gksk_cslt_submissions` (`ON DELETE CASCADE`) và 4 chỉ mục `ix_gksk_cslt_*`.
2. Mở rộng `server/src/db/types.ts` (`GKSK_TABLE_NAMES` đủ 8 bảng, thêm `csltBatches`, `csltCases`, `csltSubmissions`) và cài đặt đồng bộ 100% trên cả `InMemoryRepositories` lẫn `MssqlRepositories` (100% truy vấn dùng `.input()` tham số hóa), gồm `recoverCsltOnStartup()`.
3. Gọi `repos.csltCases.recoverCsltOnStartup()` trong `server/src/index.ts` lúc khởi động và cập nhật log khởi động thành `8 bảng gksk_*`.
4. Cập nhật `server/src/db/repo.test.ts` (đọc động toàn bộ `migrations/*.sql` thay vì chỉ 2 file, kiểm tra `deleteMatches.length >= 2` và mọi `DELETE` đều có `WHERE id = @id`) cùng contract test cho 3 repo CSLT và cập nhật `scripts/test-mssql.ts` hỗ trợ kiểm tra đủ 8 bảng `gksk_*`.
5. Viết & chạy `scripts/verify-CSLT-S2.ts` quét tĩnh SQL + chạy contract test lưu `docs/evidence/CSLT-S2/verify-output.txt`.
6. Chạy `npm run lint && npm run typecheck && npm test` xanh 100% (chỉ chạy `InMemoryRepositories`, không chạm MSSQL thật), cập nhật `CHANGELOG.md` và báo cáo 5 mục bắt buộc. Không làm sang `CSLT-S3`.
```

---

### Bước CSLT-S3 — Mock HIS/CSLT, `hisClient`, `csltSessionStore` & `csltClient` (13 API)
- **Model chọn trên UI**: `Gemini 4 Neon (High)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/CSLT-SPEC.md` (§2.1, §5, §8), `docs/reference/huong_dan_tich_hop_api_cslt_v1_3_v1_5.md`, `docs/reference/his_soluutru_sample.json`, `docs/IMPLEMENTATION-PLAN.md` (mục CSLT-S3) và `docs/TEST-PLAN.md` (§8.3).

Thực hiện DUY NHẤT bước **CSLT-S3 — Mock HIS/CSLT, `hisClient`, `csltSessionStore` & `csltClient` (13 API)**:
1. Mở rộng `tools/mock-gksk-api` giả lập đầy đủ `POST /api/baocaobv/soluutru` (`khoa_id=0|null`, `qt=291|0`, giới tính `0=Nam/1=Nữ`, dữ liệu giả `TESTBA*`) và đủ **13 API CSLT v1.5** (kiểm riêng 2 khóa Basic Auth, hỗ trợ HTTP 200 kèm `code:"400"`, tách lẻ 400, giả lập timeout/5xx, kiểm đúng `soHc` ở API 13 & `soHoChieu` ở API 4).
2. Tạo `server/src/cslt/hisClient.ts` (dùng `fetch` Node 20, `HIS_TIMEOUT_MS`, header `X-Api-Key` / `X-Report-User`, hàm kiểm tra thông mạng HIS).
3. Tạo `server/src/cslt/csltSessionStore.ts` (RAM theo `ownerKey = "u:<username>"`, không lưu mật khẩu, **Refresh Mutex** theo từng user khi `Exp - nowSec <= 60`, kiểm quyền `kbtt:create-3th`, tự Revoke API 3 khi ngắt kết nối/đổi tài khoản/logout/idle/shutdown, hỗ trợ `clearAllWithRevoke()` khi đổi nóng cấu hình).
4. Tạo `server/src/cslt/csltClient.ts`: đủ 13 API, chuẩn hóa tiền tố `"Basic "` nếu thiếu, kiểm tra đồng thời `res.ok && String(body.code) === "200"`, cache TTL API 6–11 + tách cache API 8 theo `maTT` + `clearCatalogCache()`, chia lô `batchSize=50` + `fallbackSingleOn400`, **tuyệt đối KHÔNG retry/tách lẻ khi timeout hoặc `5xx`**, và **TUYỆT ĐỐI không log full URL / query string ở API 2 & API 3**.
5. Tạo `scripts/dev-mock.mjs` (chạy chuẩn Windows) và cập nhật `package.json` `"dev:mock": "node scripts/dev-mock.mjs"` để tự động ghi đè biến môi trường: `APP_ENV=test`, `GKSK_USE_IN_MEMORY_DB=1`, `GKSK_BASE_URL`/`HIS_API_SERVER_URL`/`CSLT_BASE_URL` = `http://127.0.0.1:4010`, `CSLT_ENV` mặc định `demo` (cho phép ghi đè `CSLT_ENV=production` khi chụp ảnh S6), và 2 khóa Basic Auth giả — đảm bảo `dev:mock` tuyệt đối không chạm HIS/CSLT/MSSQL thật dù `.env` đang trỏ thật. Mọi bằng chứng trong `docs/evidence/CSLT-*` chỉ được chứa dữ liệu giả `TEST*`/`TESTBA*`.
6. Viết integration test phủ toàn bộ `TEST-PLAN.md §8.3` (kèm quét log xác nhận 0 `refresh_token=`, 0 `access_token=`, 0 `AccessToken`/`RefreshToken`/`Basic `), viết & chạy `scripts/verify-CSLT-S3.ts` lưu `docs/evidence/CSLT-S3/verify-output.txt`.
7. Chạy `npm run lint && npm run typecheck && npm test` xanh 100%, cập nhật `CHANGELOG.md` và báo cáo 5 mục bắt buộc. Không làm sang `CSLT-S4`.
```

---

### Bước CSLT-S4 — Excel Templates CSLT & `csltSyncService`
- **Model chọn trên UI**: `Gemini 4 Neon (High)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/CSLT-SPEC.md` (§2.2, §4, §6), `docs/IMPLEMENTATION-PLAN.md` (mục CSLT-S4) và `docs/TEST-PLAN.md` (§8.4).

Thực hiện DUY NHẤT bước **CSLT-S4 — Excel Templates CSLT & `csltSyncService`**:
1. Tạo `server/src/cslt/excelTemplate.ts` dùng `exceljs` nạp 2 mẫu gốc qua `resolveCsltTemplatesDir()` (tương thích cả `src/` lẫn `dist/`) tại `server/assets/cslt-templates/{tblt_vn_import,tblt_nn_import}.xlsx`:
   - **Bắt buộc cài hàm `sanitizeXlsxDataValidations(buffer)` (`Q25`)**: thu gọn mọi dải `<dataValidation sqref="...1048576">` → `...2000` trong `xl/worksheets/sheet*.xml` trên buffer ZIP trong RAM trước khi nạp vào `exceljs` (cho cả Export lẫn Import) để không bị OOM/treo 8,38 triệu mục của `exceljs` (đọc/xuất `< 2s`).
   - Xuất mẫu Cổng BCA VN (19 cột, 4 sheet, ghi đè dòng chỉ số `"1".."19"` ở dòng 4, dữ liệu từ dòng 5) & NNN (12 cột, 2 sheet: **chọn theo tên `'KBTT'`** vì sheet 1 là `Lookup`, ghi đè `"1".."12"` ở dòng 3, ghi dữ liệu từ dòng 4 bằng `getRow(r)` — **KHÔNG dùng `addRow()`** vì `KBTT` có sẵn 653 dòng style rỗng). Tuyệt đối không có `SoBenhAn`/`PortalStatus`.
   - Xuất mẫu Excel Đối soát (`CSLT_DOI_SOAT_VN` / `CSLT_DOI_SOAT_NNN`) giữ đủ `SO_BENH_AN` và giờ gốc `HH:mm:ss`.
   - Đọc & tự nhận diện cả 2 biểu mẫu + tự suy `qt` khi Import (≤ 5 MB, ≤ 2.000 dòng, magic bytes `PK`; mẫu BCA quét từ dòng 4 VN / dòng 3 NNN, tự bỏ qua dòng chỉ số hoặc `[EXAMPLE]`/`[TEST]` — `Q21`).
2. Tạo `server/src/services/csltSyncService.ts`: `previewFromHis` (`khoaId=0|null`), `previewFromExcel`, `commitSync` (4 chế độ tránh lấy lại, **Non-empty Merge** bảo vệ `manual_edited`, tùy chọn `overwriteEmpty`, chặn ghi đè `sending`), `updateCase` & `deleteCase` (chỉ mở cho `invalid|unsent|failed`, khóa `409 CSLT_CASE_LOCKED` cho `sending|sent|checked_out|extended` — `Q24`), `bulkSetExpectedDeparture` (`Q17`).
3. Viết đầy đủ unit/integration test (gồm đo thời gian sanitize `tblt_vn_import.xlsx`, **unit test tự động đối chiếu 100% 34 `maTT` đích trong `GSO2_TO_MATT` khớp sheet `TINH_THANH` của `server/assets/cslt-templates/tblt_vn_import.xlsx`**, round-trip cả 2 mẫu, kiểm tra 0 `SoBenhAn`/`PortalStatus` trong mẫu BCA, Non-empty Merge, khóa `409`).
4. Viết & chạy `scripts/verify-CSLT-S4.ts` sinh 3 file Excel thật (`tblt_vn_import_sample.xlsx`, `tblt_nn_import_sample.xlsx`, `CSLT_doi_soat_sample.xlsx`) và `verify-output.txt` tại `docs/evidence/CSLT-S4/`.
5. Chạy `npm run lint && npm run typecheck && npm test` xanh 100%, cập nhật `CHANGELOG.md` và báo cáo 5 mục bắt buộc. Không làm sang `CSLT-S5`.
```

---

### Bước CSLT-S5 — `csltPortalService`, Routes `/api/cslt/*` & `/api/system/cslt-config`
- **Model chọn trên UI**: `Gemini 4 Neon (High)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/CSLT-SPEC.md` (§4, §5.4, §7, §8), `docs/ARCHITECTURE.md` (§4), `docs/IMPLEMENTATION-PLAN.md` (mục CSLT-S5), `server/src/app.ts` và `server/src/routes/auth.ts`.

Thực hiện DUY NHẤT bước **CSLT-S5 — `csltPortalService`, Routes `/api/cslt/*` & `/api/system/cslt-config`**:
1. Tạo `server/src/services/csltPortalService.ts`:
   - `submitCases`: `dryRun: true|false`, `in-flight lock 409`, bắt buộc `confirmProduction === true` khi `CSLT_ENV === 'production'`, **chặn cứng dữ liệu thật lên `CSLT_ENV=demo` (`400 CSLT_DEMO_REAL_DATA_BLOCKED`)**, `TS`/`GH` chỉ cho `sent`/`extended` (`400 CSLT_INVALID_STATUS_FOR_CHECKOUT`), tự tách VN/NNN khi `declare`/`checkout` nhưng trả `400 CSLT_MIXED_QT_NOT_ALLOWED` khi `extend` trộn lẫn (`Q23`), chuyển `previous_status` → `sending` trước HTTP, cập nhật đồng bộ `ngay_di_date` + `case_fields_json.ngayDiDuKienStr` (+ `thoiHanTamTruStr` NNN) khi `GH` thành công (`Q22`), bảo toàn trạng thái thành công khi thao tác lặp/gia hạn lỗi.
   - `manualConfirmCase`: chỉ cho `unsent|invalid|failed`, bắt buộc `note ≥ 5` ký tự, ghi audit vào `gksk_cslt_submissions`.
2. Tạo `server/src/routes/cslt.ts` đủ toàn bộ endpoint `CSLT-SPEC.md §7`:
   - `GET /api/cslt/session` trả `{ csltEnv, csltBaseUrlHost, hisConfigured, csltConfigured, authenticated, session }` (**TUYỆT ĐỐI giữ nguyên 4 khóa của `GET /api/config`**).
   - `DELETE /api/cslt/cases/:id` khóa `409 CSLT_CASE_LOCKED` cho `sending|sent|checked_out|extended`.
   - `GET /api/cslt/export/bca-excel` bắt buộc `qt=291|0`.
   - `POST /api/cslt/check-connection` mở cho **mọi user đã đăng nhập**.
3. Cập nhật `server/src/routes/system.ts` thêm `GET / PUT /api/system/cslt-config` (cập nhật nóng RAM + `.env`, ép `https://` khi `production` — chỉ cho `http://` loopback khi `APP_ENV=test`, khi đổi `csltEnv`/`csltBaseUrl`/`BasicAuth` tự thu hồi & xóa toàn bộ phiên trong `csltSessionStore` + xóa cache danh mục API 6–11).
4. Cập nhật `server/src/routes/auth.ts`: trong `POST /api/auth/logout`, đọc `sessionStore.getSessionFromRequest(req)` **TRƯỚC** `sessionStore.revokeSignedToken(existingToken)` rồi gọi `csltSessionStore.revokeByOwner('u:' + username)` (best-effort `try/catch`).
5. Cập nhật `server/src/app.ts` **BẮT BUỘC gắn `protectedApi.use(createCsltRouter(...))` TRƯỚC `protectedApi.use(adminOnlyApi)`**; gắn shutdown hook `SIGINT`/`SIGTERM` revoke phiên CSLT trên `server/src/index.ts`.
6. Viết Supertest integration test cho toàn bộ ca ở `CSLT-S5` & `TEST-PLAN.md §8.4`, chạy `scripts/verify-CSLT-S5.ts` lưu `docs/evidence/CSLT-S5/verify-output.txt`.
7. Chạy `npm run lint && npm run typecheck && npm test` xanh 100%, cập nhật `CHANGELOG.md` và báo cáo 5 mục bắt buộc. Không làm sang `CSLT-S6`.
```

---

### Bước CSLT-S6 — Frontend Phân Hệ Lưu Trú (`/cslt`) & Cấu Hình Nóng HIS/CSLT
- **Model chọn trên UI**: `Gemini 4 Neon (High)`

```text
Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/CSLT-SPEC.md`, `docs/USER-GUIDE.md` (Phần II), `docs/IMPLEMENTATION-PLAN.md` (mục CSLT-S6) và `client/src/App.tsx`.

Thực hiện DUY NHẤT bước **CSLT-S6 — Frontend Phân Hệ Lưu Trú (`/cslt`) & Cấu Hình Nóng HIS/CSLT**:
1. Tạo `client/src/api/cslt.ts` (mọi request qua `http.ts` gắn `X-Requested-With: gksk`), cập nhật `client/src/api/system.ts` và thêm mục điều hướng **`Lưu trú (CSLT)`** (`/cslt`) trên `client/src/App.tsx`.
2. Xây dựng `client/src/pages/CsltPage.tsx` và các component trong `client/src/components/cslt/` (nhất quán giao diện GKSK, không dùng `alert()`/`confirm()`):
   - `CsltConnectionBar.tsx`: lấy `csltEnv` từ `GET /api/cslt/session`, hiển thị badge `[DEMO]`/`[PRODUCTION]`, banner đỏ cảnh báo khi `CSLT_ENV === 'production'` (độc lập `APP_ENV`), form đăng nhập/đổi tài khoản/ngắt kết nối CSLT cá nhân (xóa trắng ô mật khẩu sau submit), nút **🔌 Kiểm tra kết nối HIS & CSLT** mở cho **mọi user**.
   - `CsltSyncModal.tsx`: 2 tab (Kéo từ HIS có `Tất cả khoa (Toàn viện)` & Import Excel 2 mẫu), bảng Preview mặc định chỉ chọn HSBA mới, nút chọn hồ sơ có cập nhật, checkbox *"Ghi đè toàn bộ theo nguồn"*.
   - `CsltPage.tsx`: 6 tab trạng thái kèm bộ đếm, lọc theo Quốc tịch (`VN`/`NNN`), Khoa, ngày đến, đợt lấy, tìm kiếm; nút **📅 Đặt ngày đi dự kiến hàng loạt**; nút **📄 Xuất mẫu Cổng BCA** (theo `qt`) & **📊 Xuất Excel Đối soát**; nút `TS`/`GH` chỉ bật khi các dòng đã chọn đều `sent`/`extended` (và `GH` khóa nếu chọn trộn VN + NNN); nút Xóa chỉ hiện cho `invalid|unsent|failed`.
   - `CsltCaseDrawer.tsx`: xem đủ trường + payload JSON đã cô lập `SoBenhAn` + lịch sử gửi; sửa nhanh khi `invalid|unsent|failed` (khóa khi đã đẩy/`sending`); nút **✅ Xác nhận đã có trên cổng (`manual_confirm`)** bắt buộc nhập lý do ≥ 5 ký tự.
   - `CsltSubmitModal.tsx`: quy trình 2 bước (`dryRun` → gửi thật, checkbox xác nhận bắt buộc theo `CSLT_ENV === 'production'`, cảnh báo rõ ở `demo`).
3. Cập nhật `client/src/components/SystemAdminModal.tsx`: thêm khung **Cấu hình nóng HIS & Cổng CSLT Bộ Công An** (chỉ hiển thị cho `admin`, `thangnh`, `kienvd`).
4. Viết component test (Vitest + Testing Library), khởi chạy `npm run dev:mock` (và chạy `$env:CSLT_ENV='production'; npm run dev:mock` cho ảnh `06-cslt-prod-env-banner.png` — vẫn trỏ mock `http://127.0.0.1:4010`, không chạm cổng thật), dùng **Browser Subagent** thao tác thực tế và chụp đủ 7 ảnh tại `docs/evidence/CSLT-S6/` (`01-cslt-main-list.png` .. `07-system-admin-cslt-config.png`, xác nhận 0 lỗi console, 0 lộ token, **100% ảnh & log chỉ chứa dữ liệu giả `TEST*`/`TESTBA*`**).
5. Chạy `npm run lint && npm run typecheck && npm test && npm run build` xanh 100%, cập nhật `CHANGELOG.md` và báo cáo 5 mục bắt buộc. Không làm sang `CSLT-S7`.
```

---

### Bước CSLT-S7 — Kiểm Thử Toàn Trình Trên Mock, Quét Bảo Mật & Nghiệm Thu
- **Model chọn trên UI**: `Gemini 4 Neon (High)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục CSLT-S7), `docs/TEST-PLAN.md` (§8) và `docs/OPEN-QUESTIONS.md` (`Q14`).

Thực hiện DUY NHẤT bước **CSLT-S7 — Kiểm Thử Toàn Trình Trên Mock, Quét Bảo Mật & Nghiệm Thu**:
1. Viết & chạy kịch bản kiểm thử toàn trình `scripts/verify-CSLT-S7.mjs` trên `dev:mock` (và `npm run test:mssql` nếu cấu hình `TEST_MSSQL_*`): đăng nhập user thường → Kiểm tra kết nối → Đăng nhập CSLT → Kéo HIS (`khoa_id=0`) → Lưu HSBA mới → Kéo lại xác nhận bỏ qua trùng → Đặt ngày đi dự kiến hàng loạt / sửa nhanh Drawer → Đẩy cổng 2 bước (`fallbackSingleOn400`) → `TS`/`GH` trên `sent`/`extended` → `manual_confirm` → Xuất mẫu Cổng BCA & Xuất Excel Đối soát → Đăng xuất app xác nhận tự Revoke API 3.
2. Quét toàn bộ file log lượt chạy khẳng định **0** kết quả chứa họ tên/CCCD/hộ chiếu giả, `AccessToken`, `RefreshToken`, `refresh_token=`, `access_token=`, `CSLT_BASIC_AUTH`, `HIS_API_KEY`.
3. Phối hợp người dùng đối chiếu thực tế trước khi go-live production: (a) mã tỉnh TP. Hà Nội trên API 7 thật (`/cms-backend/public/dm-tinh-tp/get-all`) để chốt `Q14`, và (b) 1 mẫu phản hồi JSON thật từ API HIS `/api/baocaobv/soluutru` để xác nhận lại quy ước giới tính `Q15` (`0=Nam, 1=Nữ`) — tuyệt đối không lưu dữ liệu bệnh nhân thật vào repo hay `docs/evidence/CSLT-S7/`.
4. Lưu biên bản `docs/evidence/CSLT-S7/CSLT-S7-report.md` (chỉ chứa dữ liệu giả `TEST*`), log quét bảo mật và ảnh chụp màn hình luồng toàn trình vào `docs/evidence/CSLT-S7/`.
5. Chạy `npm run lint && npm run typecheck && npm test && npm run build` xanh 100% (0 hồi quy GKSK), cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**.
```

---

## PHẦN 1C — Bộ Prompt Phân Quyền Theo Nhóm & Chi Tiết Theo User (`RBAC-S1` → `RBAC-S3`)

> **Lưu ý về lệnh `/` kèm theo (chỉ gõ ở đầu tin nhắn chat của bạn):**
> - Các lệnh `/` như `/plan`, `/boost`, `/goal` là **lệnh do người dùng gõ trực tiếp ở đầu prompt** khi mở phiên chat mới (Agent không tự chạy được).
> - Nếu ngữ cảnh một phiên dài (đặc biệt ở `RBAC-S2` hoặc `RBAC-S3`), bạn có thể dùng `/compact` để tóm gọn hội thoại trước khi tiếp tục.

| Bước | Tên bước | Model khuyên dùng | Lệnh `/` kèm đầu prompt | Lý do chọn |
|---|---|---|---|---|
| **RBAC-S1** | Shared RBAC Catalog, Migration `004_rbac.sql` (12 bảng `gksk_*`), Repository Parity & CLI `--super-admin` | **Gemini 4 Argon (Medium)** | *(Không bắt buộc — tùy chọn `/plan`)* | Đặc tả & schema đã khóa 100%, phạm vi tập trung ở `shared/rbac`, `db/`, `test-mssql.ts` và `set-user.ts` |
| **RBAC-S2** | Backend `rbacService` (Realtime, Anti-Lockout, Chống leo thang đối xứng), `requirePermission`, Routes `/api/roles*` & Nâng cấp toàn bộ Routes/Tests | **Gemini 4 Argon (High)** | **`/boost`** *(hoặc `/plan`)* | Bước lõi bảo mật phức tạp nhất: đụng toàn bộ 7 router, chống leo thang đối xứng, break-glass `.env`, phụ thuộc quyền & toàn bộ test backend |
| **RBAC-S3** | Frontend Quản lý Nhóm quyền & Phân quyền User (`SystemAdminModal`), Ẩn UI theo 17 quyền, `USER-GUIDE.md` & E2E trên `dev:mock` | **Gemini 4 Neon (High)** | **`/goal`** | Bước dài nhiều đầu việc (UI ma trận 17 quyền + ẩn nút toàn app + chụp 7 ảnh Playwright + cập nhật `USER-GUIDE.md` + `test:e2e` + `verify-CSLT-S7`), cần chạy tới đích không dừng giữa chừng |

---

### Bước RBAC-S1 — Shared RBAC Catalog, Migration `004_rbac.sql` & Repository Parity
- **Model chọn trên UI**: `Gemini 4 Argon (Medium)`
- **Lệnh `/` kèm đầu prompt**: *(Không bắt buộc; có thể thêm `/plan ` vào đầu nếu muốn duyệt trước danh sách file sửa)*

```text
Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `project_context.md`, `CHANGELOG.md`, `docs/ARCHITECTURE.md` (§4.1, §4.2, §5), `docs/TEST-PLAN.md` (§9.1) và `docs/IMPLEMENTATION-PLAN.md` (mục RBAC-S1).

Thực hiện DUY NHẤT bước **RBAC-S1 — Shared RBAC Catalog, Migration `004_rbac.sql` (12 bảng `gksk_*`) & Repository Parity**:
1. Tạo `packages/shared/src/rbac/{permissions,resolver,index}.ts` và re-export từ `packages/shared/src/index.ts`:
   - Khai báo đầy đủ 17 `PermissionCode` (5 GKSK: `gksk.{view,import,export,send,delete}`; 7 CSLT: `cslt.{view,sync,edit,submit,manual_confirm,export,delete}`; 5 Hệ thống/Admin: `system.{check_connection,config_gksk,config_cslt}`, `users.manage`, `roles.manage`), `PERMISSION_GROUPS`, `SYSTEM_ADMIN_PERMISSIONS`, `SUPER_ADMIN_ROLE_CODE = 'super_admin'`, và 5 nhóm mẫu `DEFAULT_ROLE_SEEDS` (`super_admin` full 17, `staff_all` 12 nghiệp vụ, `gksk_staff` 5 GKSK, `cslt_staff` 7 CSLT, và `viewer` đúng 4 quyền `['gksk.view', 'gksk.export', 'cslt.view', 'cslt.export']`).
   - Khai báo `PERMISSION_DEPENDENCIES` (mọi `gksk.*` khác cần `gksk.view`; mọi `cslt.*` khác cần `cslt.view`) và cài đặt hàm thuần `validatePermissionDependencies(effectivePermissions)` (đảm bảo 5 nhóm seed thỏa phụ thuộc — xem `ARCHITECTURE.md §4.2`).
   - Cài đặt hàm thuần `resolveEffectivePermissions(...)`: nếu `isSuperAdmin === true` trả thẳng `[...ALL_PERMISSIONS]` (không áp dụng `overrides`); ngược lại áp dụng đúng thứ tự ưu tiên `User Deny > User Allow > Role Grants`, cùng `hasPermission`, `hasAnyPermission`, `isSystemAdminPermissions`.
2. Tạo `server/src/db/migrations/004_rbac.sql` với 4 bảng mới 100% tiền tố `gksk_` (`dbo.gksk_roles`, `dbo.gksk_role_permissions`, `dbo.gksk_user_roles`, `dbo.gksk_user_permissions`), bọc `IF OBJECT_ID(..., N'U') IS NULL`, `ON DELETE CASCADE`, `CHECK (effect IN ('allow', 'deny'))`, index `ix_gksk_user_roles_role` (0 `DROP`/`TRUNCATE`).
3. Mở rộng `server/src/db/types.ts` (`GKSK_TABLE_NAMES` đủ **12 bảng theo đúng thứ tự tạo** trong `001`–`004`, thêm `RolesRepository` vào `DbRepositories` gồm cả `hasMigrationMarker` / `markMigrationApplied` trên `dbo.gksk_schema_migrations`) và cài đặt đồng bộ trên cả `server/src/db/inMemoryRepo.ts` (đảm bảo `resetAll()` dọn sạch cả store RBAC & marker bootstrap) lẫn `server/src/db/mssqlRepo.ts` (100% truy vấn SQL dùng `.input()` tham số hóa, cấm ghép chuỗi SQL).
4. Cập nhật `server/src/db/repo.test.ts` (lưu ý đủ 4 chốt tĩnh ở test #10: `migrationFiles` 4 file, `GKSK_TABLE_NAMES` 12 bảng đúng thứ tự, `createdIndexes` tăng **7 → 8**, và kiểm tra `DELETE` cho phép `WHERE (id = @id | role_id = @roleId | user_id = @userId)` trong khi vẫn cấm `DELETE` không `WHERE`; thêm contract tests cho `RolesRepository`, `ON DELETE CASCADE`, migration marker) và cập nhật `scripts/test-mssql.ts` (Stateful T-SQL Emulator hỗ trợ đủ 12 bảng `gksk_*` & 8 chỉ mục).
5. Cập nhật `scripts/set-user.ts`: **tách riêng các flag bắt đầu bằng `--` (như `--super-admin`) khỏi `positionalArgs` trước khi đọc `username`, `password`, `fullName`** để tránh lưu nhầm `"--super-admin"` thành họ tên khi không nhập họ tên; khi bật `--super-admin`, tự đảm bảo nhóm `super_admin` tồn tại (đủ 17 quyền) và gán cho tài khoản.
6. Viết unit test ≥ 25 ca cho `shared/rbac` (gồm cả `PERMISSION_DEPENDENCIES` & `validatePermissionDependencies`), viết & chạy script kiểm chứng độc lập:
   - `node node_modules/tsx/dist/cli.mjs scripts/verify-RBAC-S1.ts` → lưu bằng chứng vào `docs/evidence/RBAC-S1/verify-output.txt`.
   - Chạy trọn cổng kiểm thử (lưu ý Windows PowerShell 5.1 tách lệnh bằng `;`, kiểm tra `$LASTEXITCODE`): `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:mssql`, `npm run build` — bắt buộc xanh 100% (0 `skip`/`only`).
7. Cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang `RBAC-S2`.
```

---

### Bước RBAC-S2 — Backend `rbacService`, Middleware `requirePermission`, Routes `/api/roles*` & Nâng cấp toàn bộ Routes/Tests
- **Model chọn trên UI**: `Gemini 4 Argon (High)`
- **Lệnh `/` kèm đầu prompt (khuyên dùng)**: **`/boost`** *(hoặc `/plan`)* — **gõ `/boost ` ngay trước khối prompt bên dưới**

```text
/boost Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `project_context.md`, `CHANGELOG.md`, `docs/ARCHITECTURE.md` (§4, §4.1, §4.2, §5, §7), `docs/TEST-PLAN.md` (§9.2, §9.2b) và `docs/IMPLEMENTATION-PLAN.md` (mục RBAC-S2).

Thực hiện DUY NHẤT bước **RBAC-S2 — Backend `rbacService`, Middleware `requirePermission`, Routes `/api/roles*` & Nâng cấp toàn bộ Routes/Tests**:
1. Tạo `server/src/services/rbacService.ts`:
   - **Bootstrap 2 pha (`ensureBootstrapRbac`):** Pha 1 luôn đảm bảo nhóm `super_admin` (`is_system=1`) đủ 17/17 quyền; Pha 2 **chỉ chạy duy nhất 1 lần** khi chưa có marker `'rbac_bootstrap_v1'` trong `gksk_schema_migrations` để seed 4 nhóm mẫu (`staff_all`, `gksk_staff`, `cslt_staff`, `viewer`) và gán `super_admin` cho các tài khoản đang có trong `dbo.gksk_users` thuộc `['admin', 'thangnh', 'kienvd', envLoginUser]`, **giữ nguyên 0 quyền cho user thường khác**, rồi đánh dấu `'rbac_bootstrap_v1'`. Sau khi đã đánh dấu, không tạo lại role mẫu đã xóa và không tự cấp lại `super_admin` cho user đã bị gỡ/tạo mới.
   - **Khởi tạo an toàn (`createApp()` là hàm đồng bộ):** không `await` trong `createApp()`; cài đặt lazy single-flight `ensureReady()` trong `rbacService` (tự re-bootstrap nếu marker chưa có, kể cả sau `repos.resetAll()` ở E2E), đồng thời gọi `await ensureBootstrapRbac(...)` trong `server/src/index.ts` **SAU** bước seed user `.env` vào `dbo.gksk_users`.
   - **Tài khoản `.env` (`APP_LOGIN_USER`) = `super_admin` ngầm định (break-glass — `ARCHITECTURE.md §4.2`):** so khớp `username` không phân biệt hoa/thường, **xét trước khi đọc nhóm từ DB** — luôn là `super_admin` (17/17 quyền, cấm ghi đè) kể cả khi `gksk_users` đã có dòng 0 nhóm (sau `POST /api/auth/change-password`), vẫn tuân theo `isActive`, và được tính vào bộ đếm `LAST_SUPER_ADMIN_PROTECTED`.
   - **Cache Realtime có TTL 30 giây (`getUserAuthContext`):** hỗ trợ inject `cacheTtlMs` (mặc định `30_000`) & `now`, tự `invalidateAll()` ngay khi API sửa quyền/trạng thái, và xóa/bypass cache của user khi `POST /api/auth/login` (để CLI `--super-admin` ăn ngay khi đăng nhập lại hoặc tối đa 30s).
   - **Chống tự khóa, Phụ thuộc quyền, Validate Role & Luật chống leo thang đối xứng:**
     - Anti-Lockout: `400 CANNOT_DISABLE_SELF`, `400 CANNOT_REVOKE_OWN_ADMIN` (**áp dụng cho cả route Role lẫn User** nếu thao tác làm chính người sửa mất `users.manage`/`roles.manage`), `400 LAST_SUPER_ADMIN_PROTECTED`, `400 SYSTEM_ROLE_IMMUTABLE`, và **cấm gắn ghi đè trên `super_admin` (`400 SUPER_ADMIN_OVERRIDES_NOT_ALLOWED`)**.
     - Phụ thuộc quyền (`validatePermissionDependencies`): kiểm tra trên tập quyền hiệu lực **sau sửa** (cả Role lẫn User), vi phạm trả `400 PERMISSION_DEPENDENCY_VIOLATION`.
     - Validate Role: `code` `[a-z0-9_]` 2–64 ký tự (`400 INVALID_ROLE_CODE`, cấm mã `super_admin`), trùng mã (`409 ROLE_CODE_EXISTS`), mã quyền lạ (`400 UNKNOWN_PERMISSION_CODE`), xóa role còn thành viên (`409 ROLE_IN_USE`).
     - Anti-Escalation đối xứng (`403 PRIVILEGE_ESCALATION_DENIED`) cho **MỌI** thao tác ghi User (**kể cả `POST /api/users` upsert**, reset password, đổi status, sửa nhóm/ghi đè — kể cả gỡ `deny`) và **MỌI** thao tác Role (`POST/PUT/DELETE`): Admin phụ không được đụng `super_admin`, và tập quyền của target/role **CẢ TRƯỚC LẪN SAU khi sửa** đều phải ⊆ tập quyền của actor.
     - Nhật ký quản trị bằng `pino` (`rbac_role_created|updated|deleted`, `rbac_user_access_updated`, `rbac_bootstrap_completed` — không log mật khẩu/hash/họ tên/PII, **không thêm bảng audit**).
2. Cập nhật `server/src/middleware/requireAuth.ts`: gỡ bỏ hardcode `SYSTEM_ADMIN_USERNAMES` / `isSystemAdminUsername` / `createRequireSystemAdminMiddleware`; bổ sung `createRequirePermissionMiddleware` & `createRequireAnyPermissionMiddleware` trả thống nhất `401 ACCOUNT_DISABLED` (nếu bị khóa Realtime) hoặc `403 FORBIDDEN_PERMISSION` (kèm thông báo tiếng Việt & `requiredPermission`).
3. Tạo `server/src/routes/roles.ts` (`GET/POST /api/roles`, `PUT/DELETE /api/roles/:id`) và cập nhật `server/src/routes/users.ts`:
   - `POST /api/users` (upsert): tạo mới chưa truyền `roleIds` → `[]` (0 quyền); **cập nhật user đã tồn tại mà không truyền `roleIds` → giữ nguyên nhóm hiện có**; bắt buộc kiểm tra chống leo thang đối xứng & anti-lockout trước khi ghi DB.
   - `GET /api/users` trả thêm `roles`/`overrideCount`/`isSuperAdmin`; thêm `GET/PUT /api/users/:id/permissions`.
4. Cập nhật `server/src/routes/auth.ts`: `/login` (bypass/xóa cache user) & `/me` trả `isSystemAdmin`, `isSuperAdmin`, `roles`, `permissions`; **cả `GET /api/auth/me` lẫn `POST /api/auth/change-password` bắt buộc kiểm tra `isActive` Realtime** (bị khóa → thu hồi phiên + revoke CSLT best-effort + trả `401 ACCOUNT_DISABLED`). Giữ nguyên thứ tự `POST /api/auth/logout` đọc session trước khi revoke token để gọi CSLT API 3 Revoke, và **giữ nguyên tuyệt đối 4 khóa của `GET /api/config`**.
5. Gắn `requirePermission(...)` **trực tiếp trên từng route handler** (TUYỆT ĐỐI KHÔNG dùng `router.use(requirePermission(...))` trên router không có prefix!) cho toàn bộ `import.ts`, `certificates.ts`, `send.ts`, `cslt.ts`, `system.ts`, `users.ts`, `roles.ts`, bỏ `adminOnlyApi` trong `server/src/app.ts`, và cập nhật `/__e2e/reset` ở `tests/e2e/dev-mock-server.ts` xóa cache RBAC sau `repos.resetAll()`.
6. Viết bộ test tích hợp `server/src/routes/rbac.test.ts` (đủ toàn bộ ca ở `docs/TEST-PLAN.md §9.2` & `§9.2b`, gồm ca `.env` đổi mật khẩu vẫn giữ `super_admin` và spy logger kiểm tra `rbac_*` không PII) và cập nhật đồng bộ `auth.test.ts`, `cslt.test.ts` (gán `cslt_staff` cho `staff_cslt`), các route test khác.
7. Viết & chạy script kiểm chứng độc lập + cổng chất lượng:
   - `node node_modules/tsx/dist/cli.mjs scripts/verify-RBAC-S2.ts` → xuất biên bản kiểm toán route & RBAC ra `docs/evidence/RBAC-S2/verify-output.txt`.
   - Chạy trọn bộ (tách lệnh bằng `;` trên Windows PowerShell 5.1): `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` — bắt buộc xanh 100% (0 `skip`/`only`).
8. Cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang `RBAC-S3`.
```

---

### Bước RBAC-S3 — Frontend Quản lý Nhóm quyền & Phân quyền User (`SystemAdminModal`), Ẩn UI theo 17 Quyền & E2E
- **Model chọn trên UI**: `Gemini 4 Neon (High)`
- **Lệnh `/` kèm đầu prompt (khuyên dùng)**: **`/goal`** — **gõ `/goal ` ngay trước khối prompt bên dưới**

```text
/goal Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `project_context.md`, `CHANGELOG.md`, `docs/ARCHITECTURE.md` (§4, §4.1, §4.2, §7), `docs/TEST-PLAN.md` (§9.3) và `docs/IMPLEMENTATION-PLAN.md` (mục RBAC-S3).

Thực hiện DUY NHẤT bước **RBAC-S3 — Frontend Quản lý Nhóm quyền & Phân quyền User (`SystemAdminModal`), Ẩn UI theo 17 Quyền & E2E trên `dev:mock`**:
1. Gỡ bỏ hoàn toàn hardcode `SYSTEM_ADMIN_USERNAMES` & `isSystemAdminUsername` ở `client/src/api/auth.ts`; tạo `client/src/api/roles.ts` và cập nhật `client/src/api/users.ts` (`roleIds`, `getUserPermissions`, `updateUserPermissions`); mọi request đi qua `http.ts` (`X-Requested-With: gksk`).
2. Cập nhật `client/src/App.tsx` và tạo `client/src/pages/NoPermissionPage.tsx`:
   - Ẩn hẳn link topbar không có quyền (`gksk.view`, `gksk.import`, `cslt.view`); nút góc phải hiện `⚙️ Hệ thống & Tài khoản` khi user có ≥ 1 quyền quản trị, ngược lại hiện `🔑 Đổi mật khẩu`.
   - Tự redirect về trang hợp lệ đầu tiên nếu truy cập URL không có quyền; hiển thị `NoPermissionPage` thân thiện cho tài khoản chưa có quyền xem phân hệ nào (vẫn cho Đổi mật khẩu & Đăng xuất).
3. Ẩn hẳn nút thao tác không có quyền bên trong `ListPage.tsx`, `CertificateDetailDrawer.tsx`, `XmlPreview.tsx`, `CsltPage.tsx`, `CsltCaseDrawer.tsx` theo đúng 17 mã quyền (lưu ý: user chỉ có `gksk.view` vẫn xem & sao chép XML ở Tab 2 Drawer, chỉ ẩn nút Tải `<SO>.xml` / Tải `.zip` / Xuất Excel khi thiếu `gksk.export`; không dùng `alert()`/`confirm()`, không tạo form nhập liệu GKSK).
4. Mở rộng `client/src/components/SystemAdminModal.tsx` và tạo `client/src/components/rbac/{PermissionMatrix,RolesAdminTab,UserPermissionsModal}.tsx`:
   - Tab `🔌 Kiểm tra kết nối SYT & DB` ẩn/hiện độc lập 3 khối theo `system.check_connection`, `system.config_gksk`, `system.config_cslt`.
   - `PermissionMatrix` áp dụng `PERMISSION_DEPENDENCIES` (tick quyền khác → tự tick `*.view`; bỏ `*.view` → tự bỏ các quyền phụ thuộc) và hiển thị thông báo lỗi tiếng Việt rõ ràng cho `PERMISSION_DEPENDENCY_VIOLATION`, `CANNOT_REVOKE_OWN_ADMIN`, `ROLE_IN_USE`, `PRIVILEGE_ESCALATION_DENIED`.
   - Tab `👥 Quản trị người dùng` (`users.manage`): chọn `roleIds` khi tạo user, hiển thị badge nhóm & số ghi đè, tài khoản `.env` hiện badge `super_admin (tài khoản dự phòng .env)` và khóa mọi thao tác gỡ quyền; nút `🛡️ Phân quyền` mở `UserPermissionsModal` (chọn nhiều nhóm + ghi đè 3 trạng thái Theo nhóm/Allow/Deny + xem trước Quyền hiệu lực; khóa/ẩn phần ghi đè kèm ghi chú khi user thuộc `super_admin` và khóa thao tác trên `super_admin` / user quyền cao hơn đối với Admin phụ).
   - Thêm tab thứ 4 `🛡️ Nhóm quyền` (`roles.manage`) quản lý CRUD nhóm với ma trận 17 quyền 3 khối.
5. Viết component test mới (`RbacAdmin.test.tsx`), cập nhật `App.test.tsx`, `ListPage.test.tsx`, `CsltPage.test.tsx` và cập nhật `scripts/verify-CSLT-S7.mjs` (gán nhóm `cslt_staff` cho `staff_cslt`).
6. Viết và chạy `scripts/verify-RBAC-S3.mjs` trên `npm run dev:mock` (dùng Playwright / Browser Subagent) chụp đủ 7 ảnh màn hình thực tế (`01-roles-admin-tab.png` .. `07-sub-admin-anti-escalation.png`) tại `docs/evidence/RBAC-S3/` (0 lỗi console, 0 lộ bí mật, 100% dữ liệu giả `TEST*`).
7. Cập nhật `docs/USER-GUIDE.md` lên v1.3 (thay mô tả 3 admin hardcode bằng hướng dẫn Quản trị Nhóm quyền & Phân quyền User kèm nhúng ảnh chụp thực tế từ `docs/evidence/RBAC-S3/`).
8. Chạy trọn bộ lệnh kiểm chứng (tách lệnh bằng `;` trên Windows PowerShell 5.1):
   - `node scripts/verify-RBAC-S3.mjs`
   - `node scripts/verify-CSLT-S7.mjs` *(xác nhận 0 hồi quy toàn trình CSLT sau khi áp dụng RBAC)*
   - `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e` — bắt buộc xanh 100% (0 `skip`/`only`), lưu kết quả và cập nhật `CHANGELOG.md`, rồi báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**.
```

---

## PHẦN 2 — Bộ Prompt Thêm / Sửa Chức năng, Sửa Lỗi & Bảo trì Code (Sau v1.0.0)

> Khi dự án đã hoàn thành `v1.0.0`, mọi chỉnh sửa hoặc bổ sung tính năng mới đều phải đi qua **Quy trình Thay đổi An toàn 6 bước (Safe Change Loop)** để đảm bảo:
> 1. **Không sửa lan man** sang các file/chức năng đang chạy ổn định ngoài phạm vi yêu cầu.
> 2. **Không phá vỡ 274+ bài kiểm thử hiện có** và không vi phạm 20 điều cấm trong `docs/PROJECT-RULES.md`.
> 3. **Luôn có bằng chứng thực tế** (ảnh chụp màn hình trình duyệt hoặc file mẫu `.xml`/`.xlsx`/`.zip` + báo cáo 5 mục).

### 1. Bảng chọn Model Gemini 4 (Không dùng Carbon) theo loại thay đổi

| Loại yêu cầu thêm / sửa code | Model khuyên dùng | Khi nào sử dụng |
|---|---|---|
| **Sửa nhỏ UI / Đổi nhãn / Thêm cột hiển thị đơn giản** | **Gemini 4 Neon (High)** | Đổi câu chữ tiếng Việt, chỉnh CSS/bố cục nhẹ trên bảng Đối soát hoặc Drawer, không đụng tới máy trạng thái hay DB |
| **Thêm / Sửa chức năng Giao diện, Bộ lọc đối soát, Xuất file** | **Gemini 4 Argon (Medium)** | Thêm bộ lọc mới, thêm nút thao tác, sửa cấu trúc cột file Excel đối soát, sửa luật validate trong `shared` |
| **Sửa logic lõi (Import ghi đè, Máy trạng thái Đẩy cổng, Retry, MSSQL `gksk_*`) hoặc Sửa lỗi phức tạp** | **Gemini 4 Argon (High)** | Thay đổi luồng `sendService`, `importService`, `gkskClient`, chữ ký gói tin, hoặc thay đổi liên quan cả `shared` + `server` + `client` |

---

### 2. Mẫu Prompt Đa Năng — Thêm / Sửa Chức năng hoặc Sửa Code (Khuyên dùng chung)
- **Model chọn trên UI**:
  - Chọn **`Gemini 4 Argon (Medium)`** cho thay đổi vừa phải (UI, bộ lọc, validate, xuất file).
  - Chọn **`Gemini 4 Argon (High)`** cho thay đổi phức tạp (luồng đẩy cổng, retry, import ghi đè, DB MSSQL, hoặc thay đổi xuyên suốt nhiều tầng).

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard` (nếu liên quan XML/API/Excel), đồng thời đọc `AGENTS.md`, `project_context.md`, `docs/PROJECT-RULES.md` và mục mới nhất của `CHANGELOG.md`.

Tôi cần thực hiện yêu cầu thêm/sửa sau đây trong dự án:
"""
[MÔ TẢ CHI TIẾT YÊU CẦU THÊM / SỬA CHỨC NĂNG HOẶC LỖI CẦN SỬA Ở ĐÂY]
"""

Yêu cầu bạn thực hiện nghiêm ngặt theo **Quy trình Thay đổi An toàn 6 bước** sau (TUYỆT ĐỐI không bỏ bước, không sửa lan man ngoài phạm vi):

1. **Phân tích phạm vi & Kiểm tra xung đột trước khi sửa**:
   - Xác định rõ những file cần sửa và những chức năng hiện có liên quan.
   - Kiểm tra xem yêu cầu có mâu thuẫn với `docs/API-CONTRACT.md`, `docs/DATA-SPEC.md`, `docs/ARCHITECTURE.md` hay `docs/PROJECT-RULES.md` (§3 Điều CẤM) không. Nếu có điểm chưa rõ hoặc có nguy cơ làm hỏng quy chuẩn cổng Sở Y tế / an toàn MSSQL `gksk_*`, hãy **dừng lại hỏi tôi trước khi sửa code**.
2. **Tài liệu đi trước (`docs/PROJECT-RULES.md §1.2`)**:
   - Nếu thay đổi có làm đổi quy tắc dữ liệu, API nội bộ, schema hay luồng màn hình, hãy cập nhật file tài liệu tương ứng trong `docs/` trước.
3. **Thực thi code tối thiểu & Đúng trọng tâm**:
   - Chỉ sửa đúng các hàm/component cần thiết cho yêu cầu trên; giữ nguyên hành vi của các chức năng đang hoạt động.
   - Tuân thủ tuyệt đối: TypeScript `strict` (không `any`), mọi bảng MSSQL có tiền tố `gksk_*` và truy vấn dùng `.input()` tham số hóa (đồng bộ cả `InMemoryRepositories` lẫn `MssqlRepositories`), không log PII/token/mật khẩu, không lộ 4 trường nhạy cảm ra bảng danh sách đối soát.
4. **Viết Test mới / Test hồi quy & Chạy Cổng chất lượng**:
   - Nếu là sửa lỗi: viết unit/integration test tái hiện lỗi trước, sau đó sửa code để test xanh.
   - Nếu là thêm/sửa chức năng: viết bổ sung test bao phủ đầy đủ ca chuẩn và ca biên của chức năng vừa thêm/sửa.
   - Chạy toàn bộ `npm run lint && npm run typecheck && npm test` (và `npm run build`): bắt buộc xanh 100%, 0 test cũ bị gãy, 0 test bị `skip` hoặc `only`.
5. **Sinh bằng chứng thực tế (`docs/evidence/CR-<YYYYMMDD>-<slug>/`)**:
   - Nếu có thay đổi Giao diện (`client/`): khởi chạy `npm run dev:mock`, dùng Browser Subagent mở trình duyệt thao tác trực tiếp tính năng vừa sửa + kiểm tra các màn hình liên quan không bị lỗi console/vỡ giao diện, và **chụp ảnh màn hình thực tế** lưu vào `docs/evidence/CR-<YYYYMMDD>-<slug>/`.
   - Nếu có thay đổi Backend / Excel / XML / DB: viết hoặc chạy script kiểm chứng sinh file mẫu thực tế (`.xml`, `.xlsx`, `.zip`, log kiểm chứng) lưu vào `docs/evidence/CR-<YYYYMMDD>-<slug>/`.
6. **Cập nhật `CHANGELOG.md` & Báo cáo 5 mục bắt buộc**:
   - Ghi mục mới lên đầu `CHANGELOG.md`.
   - Báo cáo lại cho tôi theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc** (1. 📦 File đã tạo/sửa kèm link; 2. 🛠️ Lệnh/Script kiểm chứng & kết quả; 3. 📸 Ảnh chụp màn hình hoặc file mẫu thực tế; 4. 🧪 Kết quả toàn bộ bộ test tự động; 5. 🚦 Bảng xác nhận không ảnh hưởng chức năng cũ & tuân thủ `PROJECT-RULES.md`).
```

---

### 3. Mẫu Prompt Chuyên biệt: Sửa / Thêm Tính năng Giao diện Web (`client/`)
- **Model chọn trên UI**: `Gemini 4 Argon (Medium)` *(hoặc `Gemini 4 Neon (High)` nếu chỉ sửa giao diện/nhãn nhỏ)*

```text
Hãy kích hoạt skill `gksk-step-runner` và `modern-web-guidance`, đọc `AGENTS.md`, `docs/PROJECT-RULES.md` và `docs/ARCHITECTURE.md` (§4, §7, §8).

Tôi muốn chỉnh sửa / bổ sung trên giao diện Web (`client/`) nội dung sau:
"""
[MÔ TẢ YÊU CẦU GIAO DIỆN CẦN THÊM / SỬA Ở ĐÂY]
"""

Hãy thực hiện theo đúng quy chuẩn dự án:
1. Chỉ chỉnh sửa các component/page liên quan yêu cầu; giữ nguyên các luồng đang chạy ổn định (Đăng nhập, `EnvBanner`, Import Excel ghi đè thông minh, 4 tab Danh sách & Đối soát, Xuất XML/ZIP/Excel đối soát, Đẩy cổng hàng loạt và Drawer chi tiết 3 tab).
2. Đảm bảo tuyệt đối không hiển thị 4 trường nhạy cảm (`NONGDOCON`, `MATUY`, `LYDO`, `TINHTRANGBENH`) trên bảng danh sách ngoài Drawer chi tiết, không dùng `dangerouslySetInnerHTML`, và mọi request ghi đều đi qua `client/src/api/*` có gắn `X-Requested-With: gksk`.
3. Cập nhật hoặc viết thêm component test (Vitest + Testing Library) cho thay đổi này và chạy `npm run lint && npm run typecheck && npm test && npm run build` xanh 100%.
4. Khởi chạy `npm run dev:mock`, dùng Browser Subagent mở trình duyệt kiểm tra thực tế giao diện vừa sửa (xác nhận 0 lỗi console, không lộ token CSYT trong tab Network) và **chụp ảnh màn hình trước/sau khi thao tác** lưu vào `docs/evidence/CR-ui/`.
5. Cập nhật `CHANGELOG.md` và gửi báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc** kèm ảnh chụp màn hình thực tế.
```

---

### 4. Mẫu Prompt Chuyên biệt: Sửa / Thêm Luật Dữ liệu, Excel, XML hoặc DB MSSQL (`shared` / `server`)
- **Model chọn trên UI**: `Gemini 4 Argon (High)`

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `docs/PROJECT-RULES.md`, `docs/DATA-SPEC.md`, `docs/API-CONTRACT.md` và `docs/ARCHITECTURE.md` (§5, §6).

Tôi muốn điều chỉnh / bổ sung ở tầng Nghiệp vụ / Backend (`packages/shared` hoặc `server/`) nội dung sau:
"""
[MÔ TẢ YÊU CẦU BACKEND / EXCEL / XML / DB CẦN THÊM HOẶC SỬA Ở ĐÂY]
"""

Hãy thực hiện cẩn trọng theo đúng quy tắc bảo vệ hệ thống:
1. Đối chiếu yêu cầu với `docs/DATA-SPEC.md` và `docs/API-CONTRACT.md`:
   - Đảm bảo không làm sai lệch cấu trúc 25 thẻ XML theo thứ tự BHXH, công thức `msg_id` giờ Việt Nam (`UTC+7`), thứ tự 8 khóa `header`, chữ ký Golden Vector, hay chính sách retry giữ nguyên `msg_id`.
   - Nếu có thay đổi truy vấn hoặc bảng DB: bắt buộc đồng bộ cả `InMemoryRepositories` và `MssqlRepositories`, 100% bảng có tiền tố `gksk_*`, 100% truy vấn MSSQL dùng `.input()` tham số hóa, tuyệt đối cấm `DROP TABLE` / `TRUNCATE`, và `npm test` mặc định vẫn chỉ chạy trên `InMemoryRepositories`.
2. Cập nhật tài liệu đặc tả trong `docs/` nếu hành vi thay đổi.
3. Viết thêm unit test / integration test (bao gồm cả ca chuẩn và ca sát biên) và chạy `npm run lint && npm run typecheck && npm test` xanh 100% trên toàn bộ monorepo.
4. Chạy script kiểm chứng sinh file đầu ra thực tế (`.xml`, `.xlsx`, `.zip`, `.json` hoặc biên bản `.md`) lưu vào `docs/evidence/CR-backend/`.
5. Cập nhật `CHANGELOG.md` và báo cáo kết quả theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**.
```

---

### 5. Mẫu Prompt "Khảo sát & Lập kế hoạch trước khi sửa" (Dùng cho thay đổi lớn hoặc chưa rõ hướng)
- **Model chọn trên UI**: `Gemini 4 Argon (High)`

```text
Hãy đọc `AGENTS.md`, `project_context.md`, `docs/PROJECT-RULES.md`, `docs/ARCHITECTURE.md`, `docs/DATA-SPEC.md` và `docs/API-CONTRACT.md`.

Tôi đang dự định thêm / sửa chức năng lớn sau đây:
"""
[MÔ TẢ Ý TƯỞNG HOẶC THAY ĐỔI LỚN BẠN MUỐN LÀM]
"""

**KHOAN VIẾT CODE.** Trong lượt này, hãy giúp tôi:
1. Khảo sát mã nguồn hiện tại và liệt kê chính xác các file/module sẽ bị ảnh hưởng.
2. Chỉ ra các rủi ro tiềm ẩn đối với các chức năng đang hoạt động, hợp đồng API Sở Y tế Đồng Nai, cấu trúc 25 thẻ XML BHXH và CSDL MSSQL (`gksk_*`).
3. Đề xuất phương án thiết kế chi tiết (chia thành từng bước nhỏ kèm cách kiểm thử và bằng chứng nghiệm thu) hoặc hỏi lại tôi các điểm cần chốt quyết định.
Chỉ khi nào tôi xác nhận đồng ý với kế hoạch thì mới bắt đầu sửa tài liệu và viết code.
```

