# IMPLEMENTATION-PLAN.md — Kế hoạch thực thi theo bước

> **Luật vàng:** mỗi lần chỉ làm **một bước**. Chưa tick đủ "Điều kiện qua cổng" và chưa có đủ **Bằng chứng bàn giao (`docs/evidence/`)** thì **không** sang bước sau.
> **Cấm báo cáo suông:** Khi hoàn thành bất kỳ bước nào, Agent **TUYỆT ĐỐI KHÔNG** chỉ nhắn "Đã hoàn thành bước S<n>". Agent bắt buộc phải chạy script kiểm chứng, chụp ảnh màn hình (với các bước có UI/web) hoặc xuất file mẫu thực tế (`.xml`, `.json`, `.xlsx`, `.zip`, `.txt`) lưu vào `docs/evidence/S<n>/` và gửi báo cáo chi tiết theo đúng mẫu bên dưới.
> Tham chiếu: `DATA-SPEC.md` (trường/luật/import), `API-CONTRACT.md` (API), `ARCHITECTURE.md` (cấu trúc/MSSQL), `TEST-PLAN.md` (ca kiểm thử chi tiết).

---

## Quy chuẩn Bằng chứng & Báo cáo bàn giao bắt buộc (Áp dụng cho MỌI bước S0–S19)

### 1. Cổng chung bắt buộc trước khi báo cáo
```bash
npm run lint && npm run typecheck && npm test      # tất cả xanh, 0 test bị skip/only
node/tsx scripts/verify-S<n>.ts                    # script kiểm chứng thực tế của riêng bước S<n>
git status                                         # không có file rác, không có .env
```

### 2. Thư mục lưu bằng chứng (`docs/evidence/`)
Mỗi bước `S<n>` phải tạo và lưu bằng chứng thực tế vào `docs/evidence/S<n>/`:
- **Script kiểm chứng (`scripts/verify-S<n>.ts` hoặc `.mjs`)**: script chạy độc lập để chứng minh tính năng của bước đó hoạt động thật (không chỉ dựa vào unit test), ghi kết quả đầu ra vào `docs/evidence/S<n>/verify-output.txt`.
- **File đầu ra thực tế** (cho các bước xử lý dữ liệu/file như S4, S5, S10, S11): file `.xml`, `.json`, `.xlsx`, `.zip` thật được sinh ra để người dùng bấm mở kiểm tra trực tiếp.
- **Ảnh chụp màn hình thực tế (`docs/evidence/S<n>/*.png`)**: với mọi bước có giao diện hoặc server chạy web (`S0`, `S13`, `S14`, `S15`, `S16`, `S17`, `S18`, `S19`), Agent phải khởi chạy server/client thật, mở trình duyệt kiểm tra và chụp ảnh màn hình từng trạng thái giao diện lưu vào `docs/evidence/S<n>/`.

### 3. Mẫu Báo cáo bàn giao bắt buộc gửi người dùng sau mỗi bước
Khi kết thúc bước `S<n>`, tin nhắn báo cáo của Agent cho người dùng **bắt buộc** phải có đủ 5 mục sau:
1. **📦 Đầu ra mã nguồn & file đã tạo/sửa**: Danh sách link clickable (`file:///...`) tới từng file code và test vừa làm.
2. **🛠️ Script kiểm chứng & Kết quả chạy thực tế**: Lệnh chạy `scripts/verify-S<n>.ts` + kết quả trích xuất thực tế + link tới `docs/evidence/S<n>/verify-output.txt`.
3. **📸 Bằng chứng trực quan (Ảnh chụp màn hình / File mẫu xuất ra)**:
   - Hiển thị hoặc gắn link trực tiếp tới các ảnh chụp màn hình `docs/evidence/S<n>/*.png` (đối với bước có giao diện).
   - Gắn link trực tiếp tới các file `.xml`, `.xlsx`, `.zip`, `.json` mẫu đã sinh ra trong `docs/evidence/S<n>/` (đối với bước backend/nghiệp vụ).
4. **🧪 Kết quả bộ Test tự động (`lint`, `typecheck`, `test`)**: Số lượng test pass, độ phủ (nếu có).
5. **🚦 Bảng đối chiếu Điều kiện qua cổng**: Tick từng ô `☑` kèm bằng chứng cụ thể cho từng điều kiện.

**Chú thích ký hiệu trong từng bước:**
- 📦 Đầu ra mã nguồn
- 🧪 Kiểm thử tự động (Vitest / Supertest / Playwright)
- 📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S<n>/`)**
- 🚦 Cổng qua bước

---

## Tổng quan

| Giai đoạn | Bước | Nội dung | Bằng chứng bàn giao chính (`docs/evidence/S<n>/`) |
|---|---|---|---|
| A. Nền | S0, S1 | Khung dự án, cấu hình (MSSQL + CSYT), log | S0: Ảnh chụp trang chủ Vite + JSON `/api/health` + log script verify. S1: Log kiểm chứng fail-fast & redact mật khẩu |
| B. Lõi nghiệp vụ | S2, S3, S4, S5 | Trường, kiểm tra, XML, envelope + chữ ký | S2: Bảng 25 trường & mã lỗi JSON. S3: Báo cáo 60+ ca validate. S4: File `sample.xml` thật. S5: File `golden-envelope.json` + đối chiếu script gốc |
| C. Giao tiếp API | S6, S7 | Mock API, client gọi API | S6: Log chạy kịch bản Postman 1.1→4.6 trên Mock. S7: Log mô phỏng retry/timeout/429/403 |
| D. Backend | S8, S9, S10, S11, S12 | DB (`gksk_*`), gửi hàng loạt, xuất XML/ZIP/Excel đối soát, import Excel ghi đè, auth | S8: Log contract test DB & kiểm tra SQL `gksk_*`. S9: Log tiến độ batch 25 giấy. S10: File `.xml`, `.zip`, `.xlsx` đối soát thật. S11: File Excel mẫu `.xlsx` + JSON xem trước ghi đè. S12: Báo cáo quét bảo mật 401/429/CSRF |
| E. Frontend | S13, S14, S15, S16 | Khung & đăng nhập, Import Excel, Danh sách & Đối soát + Xuất file, Đẩy cổng & Drawer Chi tiết | **Ảnh chụp màn hình thực tế từng trang & trạng thái** (`S13`→`S16`) + video/ảnh luồng thao tác trên trình duyệt với Mock API |
| F. Hoàn thiện | S17 | Hardening + E2E trên mock | Báo cáo Playwright E2E + bộ ảnh chụp 3 luồng E2E + `SECURITY-CHECKLIST.md` + log quét rò rỉ PII |
| G. Thật | S18, S19 | Thử trên máy chủ kiểm thử & MSSQL thật, đóng gói | S18: `S18-report.md` + ảnh chụp đối chiếu trên cổng Sở & MSSQL. S19: Bản build `dist`, `DEPLOY.md`, `USER-GUIDE.md` kèm ảnh minh họa |

---

## S0 — Khởi tạo monorepo

**Mục tiêu:** khung dự án chạy được, công cụ chất lượng sẵn sàng.

**Việc làm**
1. `git init`; kiểm tra bộ tài liệu trong repo (`docs/`, `project_context.md`, `CHANGELOG.md`).
2. `package.json` gốc với `workspaces: ["packages/*","server","client","tools/*"]`; `engines.node >= 20`.
3. `tsconfig.base.json` (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` tùy chọn), mỗi workspace có `tsconfig.json` kế thừa.
4. ESLint + Prettier + `.editorconfig`; `.gitignore` (node_modules, dist, `.env`, `coverage`).
5. Vitest cấu hình ở từng workspace; script gốc `lint`, `typecheck`, `test`, `build`.
6. `packages/shared` có 1 hàm `ping()` + 1 test; `server` có `/api/health` + 1 test Supertest; `client` Vite hiển thị khung tiêu đề "GKSKLaiXe — Hệ thống Import Excel, Xuất XML & Đối soát GKSK Lái xe".

📦 Cây thư mục khớp `ARCHITECTURE.md §2` (phần khung), `package.json` gốc và các workspace, `npm install` sạch.
🧪 `npm run lint && npm run typecheck && npm test` xanh; `npm run build` thành công; `npm run dev` mở được client và `GET /api/health` → `{"ok":true}`.
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S0/`):**
1. **Script kiểm chứng `scripts/verify-S0.mjs`**: tự động chạy `lint`, `typecheck`, `test`, `build`, bật thử server để gọi `GET /api/health` và ghi toàn bộ kết quả ra `docs/evidence/S0/verify-output.txt`.
2. **Ảnh chụp màn hình `docs/evidence/S0/client-home.png`**: khởi chạy `npm run dev`, mở trình duyệt chụp màn hình giao diện Vite client đang chạy và hiển thị trạng thái kết nối `/api/health` thành công.
3. **Báo cáo gửi người dùng**: đính kèm ảnh `client-home.png`, trích xuất `verify-output.txt` và cây thư mục đã khởi tạo.
🚦 ☐ Build sạch từ máy mới (`npm ci` / `npm run build`) ☐ `.gitignore` chặn `.env` ☐ Có đủ ảnh `docs/evidence/S0/client-home.png` và `verify-output.txt` ☐ CHANGELOG ghi S0.

---

## S1 — Cấu hình và logger

**Việc làm:** `server/src/config.ts` đọc `.env` bằng `zod` (biến ở `project_context.md §7`, gồm cấu hình MSSQL `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_ENCRYPT`, `DB_TRUST_SERVER_CERT` và cấu hình CSYT), **fail-fast** với thông báo rõ biến nào thiếu/sai (không in giá trị bí mật). `.env.example` đầy đủ. `logger.ts` bằng `pino` với `redact` cho `authorization`, `password`, `dbPassword`, `token`, `fields`, `data`. `GKSK_BASE_URL` chuẩn hóa: bỏ `/` cuối; bắt buộc `https://` khi `APP_ENV=production` (cho phép `http://localhost` khi test).

📦 `server/src/config.ts`, `server/src/logger.ts`, `.env.example`.
🧪 Test cấu hình: thiếu biến → ném lỗi nêu tên biến; `GKSK_BASE_URL="https://x/"` → `https://x`; `production` + `http://` → lỗi; `GKSK_SENDER_ID` trống → bằng `GKSK_FACILITY_ID`; test logger: log đối tượng có `password`/`dbPassword` → đầu ra không chứa giá trị.
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S1/`):**
1. **Script kiểm chứng `scripts/verify-S1.ts`**:
   - Chạy thử `loadConfig` với bộ biến thiếu → in ra đúng thông báo lỗi fail-fast rõ ràng.
   - Chạy thử `logger.info` với object chứa `{ password: "SECRET_123", dbPassword: "DB_SECRET_456", authorization: "Bearer TOKEN_789", fields: { HOTEN: "NGUYEN VAN A" } }` → chứng minh dòng JSON log đầu ra đã bị che thành `[Redacted]`.
   - Ghi toàn bộ kết quả ra `docs/evidence/S1/verify-output.txt`.
2. **Báo cáo gửi người dùng**: dẫn link `.env.example`, `config.ts`, `logger.ts` và dán kết quả chạy `verify-output.txt` chứng minh không rò rỉ mật khẩu/PII.
🚦 ☐ Test xanh ☐ Chạy server thiếu `.env` → thoát mã ≠ 0 với thông báo rõ ☐ Có `docs/evidence/S1/verify-output.txt` chứng minh redact hoạt động ☐ Không có bí mật nào trong repo.

---

## S2 — `shared`: đặc tả trường và kiểu

**Việc làm:** `fields.ts` mô tả đúng 25 trường theo `DATA-SPEC.md §1` (tag, nhãn VN, kiểu, **`maxLength`**, **`bhxhRequired`**, `soRequired`, enum, nhạy cảm, `inTemplate`, `readOnly`; thứ tự = **thứ tự BHXH** ở DATA-SPEC §1). `types.ts`: `GkskRecord` (25 khóa, giá trị `string`), `Issue {code, field, severity:'error'|'warning'|'info', source:'server-mirror'|'local'}`. `messages.ts`: bảng mã → tiếng Việt (mọi mã ở API-CONTRACT §9–10 và `LOCAL_*` ở DATA-SPEC §2, gồm cả `LOCAL_SO_ACCEPTED_UNCHANGED`, `LOCAL_SO_ACCEPTED_MODIFIED`).

📦 `packages/shared/src/{fields,types,messages,index}.ts`.
🧪 Test: đúng 25 trường, đúng thứ tự, không trùng tag; `FIELD_ORDER[0]='SO'`, `[1]='NGAYKHAM'`, `[24]='STATE'`; `maxLength` đúng bảng §1 (vd `SOCMND_PASSPORT`=12, `NOICAP`=30, `NONGDOCON` không có); `bhxhRequired=false` đúng 3 thẻ (`NGAYKHAMLAI`,`LYDO`,`TINHTRANGBENH`); trường Sở bắt buộc đúng 7 (`SO,HOTEN,NGAYSINH,SOCMND_PASSPORT,KETLUAN,NGAYKETLUAN,IDBENHVIEN`); `SENSITIVE_TAGS` = `NONGDOCON, MATUY, LYDO, TINHTRANGBENH`; mọi mã ở bảng lỗi/cảnh báo đều có thông điệp VN.
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S2/`):**
1. **Script kiểm chứng `scripts/verify-S2.ts`**: xuất bảng đối chiếu 25 trường (STT, Tag, Nhãn tiếng Việt, MaxLength, BHXH bắt buộc, Sở bắt buộc, Có trong mẫu Excel, Nhạy cảm) và bảng toàn bộ mã lỗi/cảnh báo tiếng Việt ra file Markdown `docs/evidence/S2/fields-and-messages-report.md`.
2. **Báo cáo gửi người dùng**: đính kèm link `docs/evidence/S2/fields-and-messages-report.md` để người dùng kiểm tra trực quan 25 thẻ đã khớp 100% với 3 ảnh BHXH (`ksk_laixe_{01,02,03}.webp`) và file mẫu `gksk_mau_ky_so_root.xml`.
🚦 ☐ Test xanh ☐ Có file `docs/evidence/S2/fields-and-messages-report.md` đối chiếu khớp 25 thẻ với tài liệu gốc.

---

## S3 — `shared`: chuẩn hóa và kiểm tra dữ liệu

**Việc làm:** `normalize.ts` (DATA-SPEC §3) và `validate.ts`: `validateRecord(record, ctx{facilityId, today})` trả `Issue[]` gồm cả mã **server-mirror** (R/W ở DATA-SPEC §1) và `LOCAL_*` (§2). Hàm thuần, không I/O, `today` truyền vào để test ổn định. Cung cấp `hasBlockingErrors(issues)` (= có `severity:'error'`).

📦 `packages/shared/src/{normalize,validate}.ts`, bảng test dạng data-driven.
🧪 Table-driven ≥ 60 ca (xem `TEST-PLAN.md §3.1`), gồm: mỗi mã lỗi R có ít nhất 1 ca kích hoạt + 1 ca ngay sát biên không kích hoạt (năm 1900/1899, `SO` 30/31 ký tự, `HOTEN` 255/256); **độ dài theo bảng Max**: `SOCMND_PASSPORT` 12/13, `NOICAP` 30/31, `HANGBANGLAI` 10/11, `MAXA_THUONGTRU` 10/11 → `LOCAL_FIELD_OVER_SPEC`; `SO` 20/21 → `LOCAL_SO_OVER_20` (info), 30/31 → lỗi `GKSK_SO_TOO_LONG`; `00001/GKSKLX/75001/26` không có `LOCAL_SO_FORMAT`, còn `TEST.75001.1` thì có (info); `LOCAL_BHXH_REQUIRED_EMPTY` gộp **một** dòng; ngày `29/02/2024` hợp lệ, `29/02/2025` lỗi, `31/04/2026` lỗi; serial Excel `33014` → `21/05/1990`, `46332` → `06/11/2026`, `45351` → `29/02/2024`; CCCD `079000012345` giữ số 0 đầu; `TESTGKSK01` không có `LOCAL_ID_CREATES_PERSON`; `NONGDOCON` `0,25` và `0.25` hợp lệ, `abc` → cảnh báo.
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S3/`):**
1. **Script kiểm chứng `scripts/verify-S3.ts`**: chạy qua bộ dữ liệu mẫu (hợp lệ, lỗi chặn, cảnh báo độ dài BHXH, serial ngày Excel, số CCCD có số 0 đầu) và xuất bảng kết quả chuẩn hóa + kiểm tra kèm báo cáo độ phủ (coverage) ra `docs/evidence/S3/validation-report.md`.
2. **Báo cáo gửi người dùng**: đính kèm kết quả độ phủ dòng `shared` (≥ 95%), kết quả chạy ở 2 múi giờ `TZ=Asia/Ho_Chi_Minh` & `TZ=America/Los_Angeles`, và link tới `docs/evidence/S3/validation-report.md`.
🚦 ☐ Độ phủ dòng `shared` ≥ 95% ☐ Chạy với 2 múi giờ `TZ` khác nhau đều xanh ☐ Có `docs/evidence/S3/validation-report.md`.

---

## S4 — Server: dựng XML

**Việc làm:** `gksk/xml.ts` → `buildGkskXml(record): string` theo DATA-SPEC §4 (đủ 25 thẻ, **thứ tự BHXH** ở DATA-SPEC §1, escape, xóa ký tự cấm). Hàm trả `string`; có `toBase64Utf8(xml)`.

📦 `server/src/gksk/xml.ts` + test.
🧪 (1) Snapshot XML cho bản ghi mẫu (DATA-SPEC §6). (2) Round-trip bằng `fast-xml-parser`: 25 giá trị khớp, kể cả `A & B <C> "D" 'E'`, tiếng Việt có dấu, xuống dòng trong `LYDO`. (3) Kết quả **không** chứa `DOCTYPE`, `<!--`, `Signature`, BOM (`xml.charCodeAt(0) !== 0xFEFF`). (4) Hai lần gọi với cùng bản ghi → chuỗi y hệt (xác định). (5) Ký tự điều khiển `\x00` bị loại.
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S4/`):**
1. **Script kiểm chứng `scripts/verify-S4.ts`**:
   - Sinh trực tiếp file XML mẫu hoàn chỉnh `docs/evidence/S4/sample-gksk.xml` và file có ký tự đặc biệt `docs/evidence/S4/special-chars-gksk.xml`.
   - Đối chiếu danh sách 25 thẻ của `sample-gksk.xml` với 25 thẻ dữ liệu trong `docs/reference/gksk_mau_ky_so_root.xml`, ghi kết quả kiểm chứng vào `docs/evidence/S4/verify-output.txt`.
2. **Báo cáo gửi người dùng**: nhúng toàn bộ nội dung `docs/evidence/S4/sample-gksk.xml` vào báo cáo và dẫn link file để người dùng mở xem bằng mắt.
🚦 ☐ Test xanh ☐ Có file `docs/evidence/S4/sample-gksk.xml` và `verify-output.txt` ☐ Người dùng xem được ngay XML mẫu trong báo cáo.

---

## S5 — Server: `msg_id`, envelope, chữ ký

**Việc làm:** `envelope.ts`: `newMsgId(senderId, now=Date.now())` (UTC+7 cố định), `buildEnvelope({senderId, xml, msgId, sendDatetime, privateKeyPem?})`. `signature.ts` theo API-CONTRACT §5. Key `header` đúng thứ tự.

📦 `server/src/gksk/{envelope,signature}.ts` + test.
🧪 (1) **Golden vector** API-CONTRACT §5 khớp từng ký tự (`headerJson`, `data`, `H`, `D`, `signature`). (2) `newMsgId`: khớp regex §4, độ dài 43 với sender 5 ký tự, `YYMMDD` đúng khi `now` = 2026-11-23T17:30:00Z → `261124` (đã qua nửa đêm giờ VN), và `2026-11-23T16:59:59Z` → `261123`; test chạy với `TZ` khác nhau. (3) 10 000 `msg_id` không trùng. (4) Ký RSA: sinh khóa trong test, `crypto.verify` đúng. (5) `Object.keys(envelope.header)` đúng thứ tự §3.
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S5/`):**
1. **Script kiểm chứng `scripts/verify-S5.ts`**:
   - Tính toán Golden Vector và xuất đối chiếu từng dòng (`Expected` vs `Actual`) cho `headerJson`, `data`, `H`, `D`, `signature` (cả chế độ chưa có khóa RSA và chế độ ký RSA 2048-bit thật).
   - Lưu gói tin JSON hoàn chỉnh ra `docs/evidence/S5/sample-envelope.json` và log đối chiếu ra `docs/evidence/S5/verify-output.txt`.
2. **Báo cáo gửi người dùng**: dẫn link `docs/evidence/S5/sample-envelope.json` và bảng đối chiếu Golden Vector khớp 100% từng ký tự.
🚦 ☐ Golden vector xanh ☐ Có `docs/evidence/S5/sample-envelope.json` và `verify-output.txt` ☐ Không có `Date.now()` gọi trực tiếp trong logic.

---

## S6 — Mock API server

**Mục tiêu:** có "Hệ thống Sở giả" để mọi bước sau test mà không cần mạng/tài khoản.

**Việc làm:** `tools/mock-gksk-api` (Express) cài đặt: `POST /api/auth/login`, `POST /api/platform/gksk-lai-xe/push`, `GET .../status`. Tuân theo API-CONTRACT: kiểm header (`service-type`, `Authorization`), envelope (§3–4, mọi lỗi §8), giải Base64, đọc XML (từ chối `DOCTYPE`, > 1 MB, thiếu `SO`), áp **mã từ chối §9** và **cảnh báo §10** (tối thiểu: `UNSIGNED`, `KETLUAN_UNKNOWN`, `GIOITINH_UNKNOWN`, `NONGDOCON_INVALID`, `DVINONGDOCON_INVALID`, `MATUY_INVALID`, `DATE_INVALID`, `ID_INVALID`, `UNKNOWN_TAG`, `STATE_ADD_EXISTS`, `FIELD_TOO_LONG`), idempotent theo `msg_id`, ghi đè theo `(facility, SO)` giữ `certificate_id`, `msg_id` của CSYT khác → 409. Tài khoản giả cấu hình qua biến môi trường. Có **chế độ lỗi** điều khiển được bằng header/endpoint quản trị: `POST /__mock/fail {mode:'timeout'|'500'|'429'|'403-once', count:n}` để test retry. Chữ ký gói: chỉ kiểm khác rỗng; có cờ `MOCK_VERIFY_SIGNATURE=1` để kiểm RSA thật bằng public key.

📦 `tools/mock-gksk-api/src/*`, script `npm run dev:mock`.
🧪 Chạy lại **toàn bộ kịch bản Postman 1.1 → 4.6** bằng test tự động (Vitest + `fetch`) và so với hành vi mong đợi ở API-CONTRACT §12.
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S6/`):**
1. **Script kiểm chứng `scripts/verify-S6.ts`**: khởi động Mock Server thật trên cổng локал, bắn tuần tự các request HTTP tương ứng với toàn bộ kịch bản Postman `1.1 → 4.6` (Login, Push thành công + `GKSK_UNSIGNED`, Push trùng `msg_id` trả cùng `submission_id`, Push trùng `SO` trả cùng `certificate_id`, Status 200/404, 5 kịch bản `rejected` HTTP 200, 1 kịch bản lỗi envelope HTTP 400, và kịch bản ép lỗi `429 Retry-After`), ghi toàn bộ Request/Response tóm tắt ra `docs/evidence/S6/postman-scenarios-report.md`.
2. **Báo cáo gửi người dùng**: đính kèm bảng kết quả kịch bản 1.1 → 4.6 và link `docs/evidence/S6/postman-scenarios-report.md`.
🚦 ☐ 2.2 trả cùng `submission_id` ☐ 2.3 cùng `certificate_id` ☐ 3.2 → 404 ☐ 4.1–4.5 `rejected` HTTP 200 ☐ 4.6 HTTP 400 ☐ 429 có `Retry-After` ☐ Có `docs/evidence/S6/postman-scenarios-report.md` ☐ Mock **không** dùng chung code với `server/` (chỉ dùng `shared/fields`).

---

## S7 — GKSK client (login, push, status, retry)

**Việc làm:** `gksk/client.ts`: `login()` cache token đến `now + duration − 5 phút`; `push(envelope)`; `status(msgId)`; timeout bằng `AbortController`; parse khoan dung 3 dạng phản hồi (API-CONTRACT §2, §6, §7). `errors.ts`: phân loại kết quả thành `{kind: 'accepted'|'rejected'|'transient'|'config', ...}`. `retry.ts`: chính sách §8 (3 lần, 5s/15s/45s, `Retry-After`, status-trước-khi-gửi-lại), có đồng hồ/`sleep` giả để test nhanh. 403 → login lại đúng 1 lần.

📦 `server/src/gksk/{client,errors,retry}.ts` + test với mock.
🧪 Bảng kịch bản (`TEST-PLAN.md §3.3`): `accepted+UNSIGNED`; `rejected FACILITY_MISMATCH`; timeout lần 1 rồi thành công (xác nhận **cùng `msg_id`** cả hai lần gọi, và đã gọi status trước); mock xử lý xong nhưng client mất phản hồi → status 200 → **không gửi lại**; `429 Retry-After:2` → chờ đúng 2 s (đồng hồ giả); `500` ×4 → `transient` sau 3 lần thử; `403` rồi login lại OK; `403` hai lần → `config`; login sai → `config`, không retry; `ref_msg_id` lệch → lỗi bất thường.
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S7/`):**
1. **Script kiểm chứng `scripts/verify-S7.ts`**: chạy thực tế `gkskClient` kết nối vào Mock Server qua 6 tình huống (thành công, từ chối, timeout lần 1 rồi tự gọi status + retry cùng `msg_id`, mất kết nối sau khi server đã lưu → gọi status thu hồi kết quả không push lần 2, gặp 429 chờ `Retry-After`, gặp 403 tự đăng nhập lại 1 lần) và xuất nhật ký từng bước gọi mạng (`timeline`) ra `docs/evidence/S7/retry-timeline-report.md`.
2. **Báo cáo gửi người dùng**: đính kèm `docs/evidence/S7/retry-timeline-report.md` chứng minh `msg_id` không bị tạo mới khi retry lỗi mạng và token không xuất hiện trong log.
🚦 ☐ Mọi kịch bản xanh ☐ Có `docs/evidence/S7/retry-timeline-report.md` ☐ Test khẳng định **không** log token/`Authorization` ☐ `grep -R "console.log" server/src` rỗng.

---

## S8 — DB (MSSQL `gksk_*` & Repository Interface)

**Việc làm:**
1. Định nghĩa `DbRepositories` interface (`server/src/db/types.ts`) cho 3 kho: `batches`, `certificates`, `submissions` (hỗ trợ upsert/ghi đè theo `so`, truy vấn phân trang theo 4 tab đối soát `all|unsent|accepted|attention`, lọc `batchId`, khoảng ngày, từ khóa `q`, và đếm thống kê `counts`).
2. Cài đặt `InMemoryRepositories` (`server/src/db/inMemoryRepo.ts`) dùng mặc định cho toàn bộ `npm test` — đảm bảo chạy kiểm thử nhanh và **tuyệt đối không chạm vào MSSQL đang vận hành**.
3. Cài đặt `MssqlRepositories` (`server/src/db/mssqlRepo.ts`) + `connection.ts` bằng gói `mssql`, dùng bảng có tiền tố **`gksk_`** (`gksk_schema_migrations`, `gksk_import_batches`, `gksk_certificates`, `gksk_submissions`) theo ARCHITECTURE §5. Tự động chạy migration tạo bảng `gksk_*` nếu chưa có khi server khởi động. Mọi truy vấn dùng tham số `request.input(...)` (**cấm** ghép chuỗi SQL).

📦 `server/src/db/{types,inMemoryRepo,mssqlRepo,connection}.ts`, `server/src/db/migrations/001_init.sql`.
🧪 Bộ contract test repository: upsert theo `so` (cả bản ghi `ready` và `invalid`); tra cứu theo `so` hàng loạt (`findBySoList`) để phục vụ xem trước Import; đếm `counts` theo từng trạng thái đối soát; tìm kiếm `q` theo `so`/`hoten`/`socmnd` an toàn với ký tự `%` `_` `'`; xóa giấy kéo theo xóa submissions; khởi động lại (`recoverOnStartup`): giấy `sending` → `error`. Thêm test kiểm tra SQL migration chỉ tạo bảng `gksk_*` và không có câu lệnh `DROP`/`TRUNCATE`.
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S8/`):**
1. **Script kiểm chứng `scripts/verify-S8.ts`**:
   - Chạy kiểm thử toàn bộ thao tác Repository (tạo đợt import, upsert giấy mới/ghi đè giấy cũ, lọc theo 4 tab đối soát, đếm `counts`, khôi phục giấy `sending` → `error`).
   - Quét tĩnh toàn bộ file `001_init.sql` và `mssqlRepo.ts` để xuất biên bản xác nhận: 100% bảng có tiền tố `gksk_`, 0 câu lệnh `DROP`/`TRUNCATE`, 100% truy vấn dùng `.input()` tham số hóa.
   - Ghi kết quả ra `docs/evidence/S8/db-verification-report.md`.
2. **Báo cáo gửi người dùng**: dẫn link `001_init.sql`, `mssqlRepo.ts` và đính kèm `docs/evidence/S8/db-verification-report.md`.
🚦 ☐ Test xanh ☐ Có `docs/evidence/S8/db-verification-report.md` ☐ Grep xác nhận mọi câu SQL trong `mssqlRepo.ts` đều dùng `@param` qua `.input()` và mọi tên bảng đều bắt đầu bằng `gksk_`.

---

## S9 — Dịch vụ gửi (máy trạng thái) và gửi hàng loạt

**Việc làm:** `sendService.sendCertificate(id)` theo ARCHITECTURE §6; `jobService` hàng đợi trong bộ nhớ (≤ 2 song song, nghỉ 250 ms, 429 → tạm dừng cả hàng đợi); `POST /api/certificates/:id/send`, `POST /api/send`, `GET /api/jobs/:id`, `POST /api/submissions/:id/refresh`.

📦 `server/src/services/{sendService,jobService}.ts`, `server/src/routes/send.ts`.
🧪 Với mock: gửi 1 giấy hợp lệ (`ready`) → `accepted`, DB có submission đúng `msg_id`; giấy có lỗi chặn (`invalid`) → không có request nào tới mock; mock timeout → thành công lần 2 với cùng `msg_id`; cập nhật dữ liệu giấy (qua upsert import) rồi gửi lại → `msg_id` mới, mock thấy ghi đè cùng `certificate_id`; batch 25 giấy gồm 3 giấy `rejected` + 1 lỗi tạm → tiến độ đúng, tổng hợp đúng, không giấy nào kẹt `sending`; batch 400 giấy không vượt 300 gói/phút (đồng hồ giả).
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S9/`):**
1. **Script kiểm chứng `scripts/verify-S9.ts`**: khởi chạy Mock Server + App Server, nạp 25 giấy (21 hợp lệ, 3 giấy vi phạm để bị `rejected`, 1 giấy gặp lỗi mạng tạm thời), kích hoạt `POST /api/send` hàng loạt, theo dõi tiến độ `GET /api/jobs/:id` tới khi hoàn tất, rồi thử `POST /api/submissions/:id/refresh` và ghi toàn bộ nhật ký trạng thái + lịch sử `submissions` ra `docs/evidence/S9/batch-send-report.md`.
2. **Báo cáo gửi người dùng**: đính kèm `docs/evidence/S9/batch-send-report.md` thể hiện rõ máy trạng thái chuyển đổi chính xác và giữ đúng `msg_id` khi gửi lại.
🚦 ☐ Kịch bản Postman 2.1–2.4 tái hiện qua API của app ☐ Có `docs/evidence/S9/batch-send-report.md` ☐ Không log dữ liệu cá nhân (test spy) ☐ Kết quả `rejected` được lưu `errors_json`.

---

## S10 — API Danh sách đối soát, Chi tiết chỉ đọc, Xuất XML (`.xml` & `.zip`) và Xuất Excel đối soát

**Việc làm:**
1. `exportService.ts`:
   - `buildXmlFileName(so)`: làm sạch ký tự `/ \ : * ? " < > |` → `_`.
   - `buildXmlZip(records)`: đóng gói nhiều file `<SO>.xml` vào buffer `.zip` (chỉ gồm các giấy không có lỗi chặn).
   - `buildReconcileExcel(items)`: xuất workbook `.xlsx` gồm **23 cột dữ liệu gốc** (định dạng Text như file mẫu) + **6 cột đối soát ở cuối** (`TRANG_THAI_DOI_SOAT`, `DOT_IMPORT`, `THOI_GIAN_DAY`, `MSG_ID`, `CERTIFICATE_ID_SO`, `CHI_TIET_LOI_CANH_BAO`) theo DATA-SPEC §5.4.
2. Routes ở ARCHITECTURE §4: `GET /api/batches`, `GET /api/certificates` (lọc theo tab đối soát, đợt import, ngày, `q`, trả kèm `counts`, **không trả trường nhạy cảm ở danh sách**), `GET /api/certificates/export-excel`, `POST /api/certificates/xml-zip`, `GET /api/certificates/:id` (chi tiết chỉ đọc đủ 25 trường + `issues` + `xml`), `DELETE /api/certificates/:id`, `GET /api/certificates/:id/xml`, `GET /api/certificates/:id/submissions`. Chuẩn hóa lỗi (`errorHandler`).

📦 `server/src/services/{certificateService,exportService}.ts`, `server/src/routes/certificates.ts`, `server/src/middleware/errorHandler.ts`.
🧪 Supertest: danh sách trả đúng `counts` cho 4 nhóm đối soát và **không** chứa key `MATUY`/`NONGDOCON`/`LYDO`/`TINHTRANGBENH`; lọc theo `batchId` và `tab=unsent|accepted|attention` chính xác; chi tiết `GET /api/certificates/:id` trả đủ 25 trường + `xml`; tải XML lẻ tên `TEST.75001.1.xml` (`SO` chứa `../` không thoát tên file; giấy `invalid` trả `422`); `POST /api/certificates/xml-zip` trả file `.zip` giải nén ra đúng các file `.xml` khớp byte; `GET /api/certificates/export-excel` trả file `.xlsx` đọc lại bằng `exceljs` có đủ 29 cột (23 cột gốc + 6 cột đối soát).
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S10/`):**
1. **Script kiểm chứng `scripts/verify-S10.ts`**: gọi trực tiếp các endpoint của server để sinh và lưu **3 file thật** vào `docs/evidence/S10/`:
   - `docs/evidence/S10/TEST_75001_0001.xml` (file XML tải lẻ từ `GET /api/certificates/:id/xml`).
   - `docs/evidence/S10/GKSK_XML_batch.zip` (file ZIP chứa nhiều XML tải từ `POST /api/certificates/xml-zip`).
   - `docs/evidence/S10/GKSK_doi_soat_sample.xlsx` (file Excel đối soát 29 cột tải từ `GET /api/certificates/export-excel`, có đủ các dòng ở trạng thái `Đã đẩy thành công`, `Chờ đẩy cổng`, `Lỗi dữ liệu Excel`, `Cổng Sở từ chối`).
   - Ghi báo cáo kiểm tra JSON danh sách đối soát (`counts`, ẩn trường nhạy cảm) vào `docs/evidence/S10/verify-output.txt`.
2. **Báo cáo gửi người dùng**: dẫn link trực tiếp tới 3 file thật (`TEST_75001_0001.xml`, `GKSK_XML_batch.zip`, `GKSK_doi_soat_sample.xlsx`) để người dùng có thể bấm mở bằng Excel / trình giải nén ngay trên máy!
🚦 ☐ Test xanh ☐ Có đủ 3 file mẫu thật `.xml`, `.zip`, `.xlsx` trong `docs/evidence/S10/` ☐ Không có endpoint tạo/sửa tay (`POST /api/certificates`, `PUT /api/certificates/:id`).

---

## S11 — Excel: mẫu và import ghi đè thông minh

**Việc làm:** `importService.buildTemplate()`, `previewImport(buffer)` và `commitImport(payload)` theo DATA-SPEC §5; routes `GET /api/import/template`, `POST /api/import/excel`, `POST /api/import/commit`; `multer` (≤ 5 MB, kiểm magic bytes `PK`, chỉ `.xlsx`).

📦 `server/src/services/importService.ts`, `server/src/routes/import.ts`, script sinh fixtures `tests/fixtures/make-fixtures.ts`.
🧪 Dùng fixtures ở `TEST-PLAN.md §2`:
1. File hợp lệ 5 dòng → 5 `new`, `defaultSelected=true`.
2. Lưu cả dòng hợp lệ (`ready`) và dòng lỗi dữ liệu (`invalid`, có `SO` như sai ngày sinh) vào DB để tổng số giấy trong đợt import khớp 100% file Excel; dòng thiếu `SO` thì `canCommit=false`.
3. **Kịch bản ghi đè thông minh khi Import lại file Excel:**
   - Dòng trùng `SO` đang ở `invalid`/`ready`/`rejected`/`error` → `conflictMode='overwrite_pending'`, `defaultSelected=true`, khi commit cập nhật sang dữ liệu mới và tính lại trạng thái.
   - Dòng trùng `SO` đã `accepted` và dữ liệu không đổi → `conflictMode='accepted_unchanged'`, `defaultSelected=false`.
   - Dòng trùng `SO` đã `accepted` nhưng dữ liệu có sửa → `conflictMode='accepted_modified'`, cảnh báo `LOCAL_SO_ACCEPTED_MODIFIED`, `defaultSelected=false`; nếu người dùng chủ động gửi trong `commit` thì cập nhật và chuyển về `ready`.
4. **Round-trip với file Excel đối soát (S10):** xuất file Excel đối soát (29 cột) → sửa dòng lỗi trong buffer → đưa lại vào `previewImport` → đọc thành công, 6 cột đối soát cuối được báo là cột bỏ qua và dòng lỗi sau khi sửa trở thành hợp lệ (`ready`)!
5. Các ca biên khác: CCCD bắt đầu `0`, ngày `Date`/serial/chuỗi, thiếu cột bắt buộc, bí danh `GIOITINH`, `over_length.xlsx`, 1001 dòng, file giả `.xlsx`.
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S11/`):**
1. **Script kiểm chứng `scripts/verify-S11.ts`**:
   - Xuất file mẫu thật `docs/evidence/S11/GKSK_mau_nhap_lieu.xlsx` (có 2 sheet `GKSK` 23 cột định dạng Text + dropdown validation và sheet `HuongDan`).
   - Chạy mô phỏng luồng: Import lần 1 (có dòng đúng, dòng lỗi, dòng đẩy thành công) → Xuất file Excel đối soát → Sửa dòng lỗi trên file đối soát → Import lại lần 2 → xuất báo cáo JSON đối chiếu `conflictMode` & `defaultSelected` của từng dòng ra `docs/evidence/S11/smart-import-report.md`.
2. **Báo cáo gửi người dùng**: dẫn link trực tiếp tới file mẫu `docs/evidence/S11/GKSK_mau_nhap_lieu.xlsx` (để người dùng mở bằng Microsoft Excel kiểm tra định dạng Text và dropdown) cùng báo cáo `smart-import-report.md`.
🚦 ☐ Toàn bộ fixtures cho kết quả đúng ☐ Có file mẫu thật `docs/evidence/S11/GKSK_mau_nhap_lieu.xlsx` và `smart-import-report.md` ☐ Báo cáo lỗi nêu **số dòng Excel** đúng ☐ Không có dữ liệu cá nhân trong log.

---

## S12 — Xác thực ứng dụng (server)

**Việc làm:** `/api/auth/login|logout|me`, phiên cookie (ARCHITECTURE §7), `requireAuth` áp cho mọi route trừ `health`, `config`, `auth/*`; giới hạn đăng nhập sai; kiểm `X-Requested-With` cho method ghi; `helmet`.

📦 `server/src/routes/auth.ts`, `server/src/middleware/{requireAuth,rateLimit}.ts`.
🧪 Chưa đăng nhập → `401` ở mọi endpoint nghiệp vụ (test **quét toàn bộ router**, không liệt kê tay); sai mật khẩu 10 lần → `429`; cookie có `HttpOnly`; thiếu `X-Requested-With` khi `POST` → `403`; `/api/config` không chứa `password`/`token`/đường dẫn khóa/thông tin DB.
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S12/`):**
1. **Script kiểm chứng `scripts/verify-S12.ts`**: tự động quét danh sách toàn bộ route trên Express app, thử gọi từng route khi chưa đăng nhập (xác nhận 100% route nghiệp vụ trả `401`), thử gọi `POST` không có header `X-Requested-With` (xác nhận trả `403`), thử đăng nhập sai 10 lần liên tiếp (xác nhận lần thứ 11 trả `429`), và ghi bảng kiểm tra bảo mật ra `docs/evidence/S12/auth-security-report.md`.
2. **Báo cáo gửi người dùng**: đính kèm bảng quét route trong `docs/evidence/S12/auth-security-report.md`.
🚦 ☐ Test xanh ☐ Có `docs/evidence/S12/auth-security-report.md` ☐ Các test S9–S11 được cập nhật dùng phiên đăng nhập, vẫn xanh.

---

## S13 — Client: khung, đăng nhập, API layer

**Việc làm:** Vite + React Router; `api/http.ts` (gắn `X-Requested-With`, xử lý 401 → về trang đăng nhập, chuẩn hóa lỗi); `LoginPage`; layout có `EnvBanner` (đỏ khi `production`; hiển thị mã CSYT) và thanh điều hướng gồm 2 trang: **Danh sách & Đối soát** (`/`) và **Import Excel** (`/import`). Không có trang Nhập liệu.

📦 `client/src/{main,App}.tsx`, `client/src/api/*`, `client/src/pages/LoginPage.tsx`, `client/src/components/EnvBanner.tsx`.
🧪 Vitest + Testing Library: đăng nhập thành công → vào trang Danh sách & Đối soát; 401 → quay về đăng nhập; banner production hiển thị, test không hiển thị.
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S13/`):**
1. Khởi chạy thật `npm run dev:mock`, dùng trình duyệt (Browser Subagent / Playwright) thực hiện đăng nhập và **chụp 3 ảnh màn hình thực tế**:
   - `docs/evidence/S13/01-login-page.png`: Màn hình đăng nhập (kèm thông báo khi nhập sai mật khẩu).
   - `docs/evidence/S13/02-app-shell-test-env.png`: Giao diện khung ứng dụng sau khi đăng nhập thành công ở chế độ `APP_ENV=test` (hiển thị rõ mã CSYT, 2 mục menu `Danh sách & Đối soát` và `Import Excel`, không có mục Nhập liệu).
   - `docs/evidence/S13/03-app-shell-prod-banner.png`: Giao diện khi bật `APP_ENV=production` hiển thị rõ Banner cảnh báo màu đỏ ở đầu trang.
2. **Báo cáo gửi người dùng**: hiển thị/dẫn link cả 3 ảnh chụp màn hình trên và log kiểm tra tab Network/Console (0 lỗi console, không lộ token CSYT).
🚦 ☐ Test xanh ☐ Có đủ 3 ảnh chụp màn hình trong `docs/evidence/S13/` ☐ Trình duyệt không có lỗi console, không lộ token CSYT.

---

## S14 — Client: trang Import Excel (ghi đè thông minh)

**Việc làm:** `ImportPage.tsx`:
1. Nút **Tải file Excel mẫu** (`GKSK_mau_nhap_lieu.xlsx`).
2. Kéo-thả / chọn file `.xlsx` → gọi `POST /api/import/excel` → hiển thị thẻ tóm tắt: Tổng số dòng, Hợp lệ (`ready`), Lỗi dữ liệu (`invalid`), Ghi đè bản chưa đẩy, Đã đẩy thành công (bỏ qua / có sửa).
3. Bảng xem trước từng dòng: Số dòng Excel, `SO`, `HOTEN`, `NGAYSINH`, `KETLUAN`, huy hiệu trạng thái dữ liệu (✅/⚠️/⛔), huy hiệu đối chiếu DB (`Mới` / `Ghi đè bản cũ` / `Đã đẩy - Không đổi` / `Đã đẩy - Có sửa`), danh sách lỗi/cảnh báo tiếng Việt.
4. Bộ lọc nhanh trên bảng xem trước: `Tất cả`, `Được chọn lưu`, `Có lỗi dữ liệu`, `Ghi đè`, `Đã đẩy thành công`.
5. Checkbox chọn dòng theo đúng mặc định thông minh của `DATA-SPEC §5.2` (cho phép tick tay dòng `accepted_modified` kèm hộp thoại nhắc xác nhận ghi đè giấy đã đẩy).
6. Nút **Lưu vào Danh sách đối soát** (`POST /api/import/commit`) → chuyển sang trang Danh sách & Đối soát (tự chọn lọc theo đợt import vừa lưu).

📦 `client/src/pages/ImportPage.tsx`, `client/src/components/IssueList.tsx`.
🧪 Testing Library: hiển thị đúng số đếm ✅/⚠️/⛔ và trạng thái đối chiếu DB; dòng `accepted_unchanged` mặc định không tick; dòng `invalid` có `SO` vẫn được tick để lưu đối soát, dòng thiếu `SO` bị khóa checkbox; file thiếu cột → thông báo liệt kê cột; sau khi bấm Lưu → chuyển về trang Danh sách & Đối soát.
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S14/`):**
1. Khởi chạy thật `npm run dev:mock`, mở trình duyệt nạp file Excel mẫu và **chụp 4 ảnh màn hình thực tế**:
   - `docs/evidence/S14/01-import-upload.png`: Giao diện trang Import Excel với nút Tải file mẫu và vùng chọn file.
   - `docs/evidence/S14/02-import-preview-mixed.png`: Bảng xem trước khi nạp file có cả dòng Hợp lệ (✅), Cảnh báo (⚠️) và Lỗi dữ liệu (⛔) — thể hiện rõ các dòng có mã `SO` đều được tick chọn lưu để đối soát 100% quân số.
   - `docs/evidence/S14/03-import-preview-smart-overwrite.png`: Bảng xem trước khi Import lại file Excel đã sửa — thể hiện rõ dòng `Ghi đè bản cũ` được tự động tick chọn, dòng `Đã đẩy - Không đổi` tự động bỏ chọn, và dòng `Đã đẩy - Có sửa` hiện cảnh báo vàng.
   - `docs/evidence/S14/04-import-missing-col-error.png`: Thông báo lỗi rõ ràng khi nạp thử file thiếu cột bắt buộc.
2. **Báo cáo gửi người dùng**: hiển thị/dẫn link cả 4 ảnh chụp màn hình thực tế trong `docs/evidence/S14/`.
🚦 ☐ Test xanh ☐ Có đủ 4 ảnh chụp màn hình trong `docs/evidence/S14/` ☐ Không có form nhập/sửa tay trên trang Import.

---

## S15 — Client: trang Danh sách & Đối soát, Xuất XML (`.xml`/`.zip`) và Xuất Excel đối soát

**Việc làm:** `ListPage.tsx`, `ReconcileSummary.tsx`, `StatusBadge.tsx`:
1. **Thanh thẻ đối soát (`ReconcileSummary`) & 4 Tab lọc nhanh:**
   - **Tất cả** (`counts.all`)
   - **Chưa đẩy (Sẵn sàng)** (`counts.ready`)
   - **Đã đẩy thành công** (`counts.accepted`)
   - **Cần xử lý** (`counts.invalid + counts.rejected + counts.error`, có bộ lọc con: `Lỗi dữ liệu Excel`, `Cổng Sở từ chối`, `Lỗi mạng / Cấu hình`)
2. **Bộ lọc đối soát:** chọn **Đợt import (file Excel)**, khoảng ngày, ô tìm kiếm (`SO`, `HOTEN`, `SOCMND_PASSPORT`), phân trang. Bảng **không** hiển thị 4 trường nhạy cảm.
3. **Các nút công cụ Xuất dữ liệu & Đối soát:**
   - Nút **Xuất Excel đối soát** (`GET /api/certificates/export-excel` theo bộ lọc hiện tại — dùng để lưu trữ đối soát hoặc sửa dòng lỗi rồi import lại).
   - Nút **Tải XML (.zip)** cho các dòng hợp lệ được tick chọn (`POST /api/certificates/xml-zip`).
   - Nút **Tải `<SO>.xml`** lẻ trên từng dòng hợp lệ.

📦 `client/src/pages/ListPage.tsx`, `client/src/components/{ReconcileSummary,StatusBadge}.tsx`.
🧪 Testing Library: 4 tab đối soát hiển thị đúng số đếm từ API; lọc theo đợt import và trạng thái gọi đúng query; dòng `invalid` bị vô hiệu hóa nút Tải XML và nút Đẩy cổng; bấm Tải XML (`.zip`) và Xuất Excel đối soát gọi đúng endpoint.
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S15/`):**
1. Khởi chạy thật `npm run dev:mock`, mở trình duyệt thao tác trên trang Danh sách & Đối soát và **chụp 4 ảnh màn hình thực tế**:
   - `docs/evidence/S15/01-reconcile-tab-all.png`: Toàn cảnh trang Danh sách & Đối soát với 4 thẻ thống kê số lượng (`Tất cả`, `Chưa đẩy`, `Đã đẩy thành công`, `Cần xử lý`), bộ lọc theo Đợt import Excel, và các nút `Xuất Excel đối soát` / `Tải XML (.zip)`.
   - `docs/evidence/S15/02-reconcile-tab-accepted.png`: Tab **Đã đẩy thành công** hiển thị các giấy đã đẩy kèm huy hiệu xanh và mã cảnh báo thông tin `GKSK_UNSIGNED`.
   - `docs/evidence/S15/03-reconcile-tab-attention.png`: Tab **Cần xử lý** hiển thị rõ các giấy bị `Lỗi dữ liệu Excel` (khóa nút tải XML/đẩy cổng) và `Cổng Sở từ chối` kèm thông điệp lỗi tiếng Việt.
   - `docs/evidence/S15/04-batch-filter-and-search.png`: Minh họa lọc đối soát theo một Đợt file Excel cụ thể và tìm kiếm theo `SO`/Họ tên.
2. **Báo cáo gửi người dùng**: hiển thị/dẫn link cả 4 ảnh chụp màn hình trong `docs/evidence/S15/`.
🚦 ☐ Test xanh ☐ Có đủ 4 ảnh chụp màn hình trong `docs/evidence/S15/` ☐ Bảng danh sách không hiển thị trường nhạy cảm (`NONGDOCON`, `MATUY`, `LYDO`, `TINHTRANGBENH`).

---

## S16 — Client: Đẩy cổng hàng loạt & Ngăn trượt (Drawer) Chi tiết chỉ đọc

**Việc làm:**
1. Tích hợp luồng **Đẩy cổng** trên `ListPage.tsx`:
   - Chọn nhiều dòng (`ready` / `error`) → nút **Đẩy cổng các giấy đã chọn** (hộp xác nhận; khi `APP_ENV=production` có cảnh báo đỏ bắt xác nhận).
   - Thanh tiến độ theo `jobId` (polling 1 s): hiển thị số giấy đã xử lý / thành công / từ chối / lỗi; tự động cập nhật bảng và số đếm đối soát khi hoàn tất.
   - Trên từng dòng: nút **Đẩy cổng** / **Gửi lại** (khi lỗi mạng) / **Tra trạng thái**.
2. **`CertificateDetailDrawer.tsx` (Ngăn trượt chi tiết chỉ đọc ngay trên trang Danh sách):**
   - Mở khi bấm vào một dòng mà không làm mất bộ lọc hay vị trí cuộn của bảng đối soát.
   - Tab 1 — **Thông tin giấy (25 trường chỉ đọc)** + **Lỗi & Cảnh báo**: hiển thị đủ 25 trường (nhóm riêng 4 trường nhạy cảm), danh sách lỗi/cảnh báo tiếng Việt, và hướng dẫn rõ nếu giấy bị lỗi/từ chối: *"Để sửa dữ liệu, vui lòng chỉnh trên file Excel (hoặc file Excel đối soát) rồi Import lại — hệ thống sẽ tự động ghi đè theo Số giấy (SO)"*.
   - Tab 2 — **Xem trước XML (`XmlPreview`)**: hiển thị mã nguồn XML chuẩn xác định, nút **Sao chép XML**, nút **Tải `<SO>.xml`** (ẩn nếu giấy đang `invalid`).
   - Tab 3 — **Lịch sử đẩy cổng**: danh sách các lần gửi (`msg_id`, thời gian gửi, HTTP status, kết quả `accepted`/`rejected`, `server_submission_id`, `server_certificate_id`, lỗi/cảnh báo tiếng Việt, nút **Tra lại trạng thái**).

📦 `client/src/components/{CertificateDetailDrawer,XmlPreview}.tsx`, hoàn thiện `client/src/pages/ListPage.tsx`.
🧪 Testing Library + mock: gửi 10 giấy (2 `rejected`, 1 lỗi tạm rồi OK) → tiến độ & thẻ đếm đối soát cập nhật đúng; bấm vào 1 dòng mở Drawer thấy đủ 25 trường, xem trước XML khớp và thấy lịch sử `msg_id`; tắt mock → nhóm "Cần xử lý (Lỗi mạng)" + nút Gửi lại → bật mock, gửi lại → `accepted` với **cùng `msg_id`**.
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S16/`):**
1. Khởi chạy thật `npm run dev:mock`, mở trình duyệt thao tác thực tế và **chụp 5 ảnh màn hình thực tế**:
   - `docs/evidence/S16/01-batch-send-confirm-and-progress.png`: Hộp thoại xác nhận đẩy cổng hàng loạt và thanh tiến độ đang chạy.
   - `docs/evidence/S16/02-drawer-tab-25-fields.png`: Ngăn trượt (Drawer) mở bên phải bảng Đối soát — Tab 1 hiển thị đủ 25 trường chỉ đọc (có nhóm riêng 4 trường nhạy cảm) và thông báo lỗi/cảnh báo chi tiết.
   - `docs/evidence/S16/03-drawer-tab-xml-preview.png`: Drawer — Tab 2 hiển thị khung **Xem trước XML** (`XmlPreview`) kèm nút Sao chép và Tải `<SO>.xml`.
   - `docs/evidence/S16/04-drawer-tab-submission-history.png`: Drawer — Tab 3 hiển thị bảng **Lịch sử các lần đẩy cổng** (`msg_id`, `certificate_id`, thời gian, kết quả, nút Tra lại trạng thái).
   - `docs/evidence/S16/05-retry-same-msgid.png`: Minh họa một giấy gặp lỗi mạng tạm thời sau khi bấm "Gửi lại" thành công giữ nguyên `msg_id` trong bảng lịch sử.
2. **Báo cáo gửi người dùng**: hiển thị/dẫn link cả 5 ảnh chụp màn hình trong `docs/evidence/S16/`.
🚦 ☐ Test xanh ☐ Có đủ 5 ảnh chụp màn hình trong `docs/evidence/S16/` ☐ Toàn bộ luồng Import → Đối soát → Xem Drawer & XML → Đẩy cổng → Lịch sử chạy trơn tru trên trình duyệt.

---

## S17 — Hardening và E2E trên mock

**Việc làm:** Playwright E2E 3 luồng chính:
1. Đăng nhập → Tải mẫu Excel → Import file có cả dòng hợp lệ và dòng lỗi → Kiểm tra 4 tab đối soát.
2. Chọn giấy hợp lệ → Xem Drawer chi tiết & XML → Tải XML lẻ / `.zip` → Đẩy cổng hàng loạt → Xuất file Excel đối soát.
3. Sửa dòng lỗi/từ chối thông qua Import lại file Excel (ghi đè thông minh theo `SO`, tự bỏ qua dòng `accepted` không đổi) → Đẩy cổng dòng vừa sửa → Thành công; thử thêm kịch bản lỗi mạng → Gửi lại giữ nguyên `msg_id`.
Rà bảo mật theo ARCHITECTURE §7 (checklist ở `TEST-PLAN.md §6`). `npm audit --omit=dev` không có mức high/critical chưa xử lý. Kiểm hiệu năng: import 1000 dòng < 10 s; gửi 1000 giấy tới mock không treo UI.

📦 `tests/e2e/*`, `docs/SECURITY-CHECKLIST.md` (đã tick đủ kèm bằng chứng).
🧪 `npm run test:e2e` xanh 3 lần liên tiếp; quét log của một lượt chạy E2E bằng `grep` các giá trị dữ liệu mẫu (`TEST NGUYEN`, `TESTGKSK01`, token, `DB_PASSWORD`) → **0 kết quả**.
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S17/`):**
1. **Script kiểm chứng `scripts/verify-S17.ts`**: chạy Playwright E2E 3 lần liên tiếp, đo thời gian import 1000 dòng (`big_1000.xlsx`), chạy quét `grep` chống rò rỉ dữ liệu nhạy cảm trên file log E2E, chạy `npm audit --omit=dev`, và ghi toàn bộ báo cáo tổng hợp vào `docs/evidence/S17/e2e-and-security-report.md`.
2. **Ảnh chụp màn hình tự động từ Playwright (`docs/evidence/S17/e2e-*.png`)**: lưu ảnh chụp màn hình kết thúc của cả 3 luồng E2E.
3. **Báo cáo gửi người dùng**: đính kèm `docs/SECURITY-CHECKLIST.md`, `docs/evidence/S17/e2e-and-security-report.md` và các ảnh chụp từ Playwright E2E.
🚦 ☐ E2E xanh 3 lần liên tiếp (không flaky) ☐ Có đủ ảnh E2E và `e2e-and-security-report.md` ☐ Checklist bảo mật tick đủ ☐ Không còn `TODO`/`FIXME` chưa được ghi vào OPEN-QUESTIONS.

---

## S18 — Kiểm thử trên máy chủ kiểm thử thật & MSSQL thật (thủ công, có người dùng tham gia)

> Bước này cần **cấu hình MSSQL trên server hiện tại** và **tài khoản + baseUrl môi trường kiểm thử** do Sở Y tế / MasterHive cấp. **Không** làm trên môi trường cổng Sở production. Agent chuẩn bị kịch bản và đọc kết quả; **người dùng** chạy/nhập thông tin nhạy cảm.

**Việc làm:**
1. Kết nối MSSQL thật với tiền tố bảng `gksk_*`, xác nhận migration tự tạo 4 bảng `gksk_*` an toàn.
2. Làm theo `TEST-PLAN.md §5` — lặp lại các kịch bản Postman 2.1→4.6 bằng chính webapp thông qua luồng Import Excel → Xuất XML → Đẩy cổng → Đối soát. Ghi kết quả thực tế vào `docs/evidence/S18/S18-report.md` (chỉ mã lỗi/`msg_id`, không dữ liệu cá nhân). Giải quyết các `OPEN-QUESTIONS` còn lại: Q2 (thẻ rỗng trên server thật), Q13 (đếm độ dài theo ký tự hay byte).

📦 `docs/evidence/S18/S18-report.md`; cập nhật `DATA-SPEC.md` nếu server thật khác đặc tả.
🧪 Mọi dòng ở bảng `TEST-PLAN.md §5` đạt hoặc có giải thích đã được người dùng chấp thuận.
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S18/`):**
1. **Biên bản nghiệm thu máy chủ kiểm thử `docs/evidence/S18/S18-report.md`**: điền đầy đủ kết quả 14 bước trong `TEST-PLAN.md §5` (kèm `msg_id`, `submission_id`, `certificate_id`, mã phản hồi).
2. **Ảnh chụp màn hình thực tế (`docs/evidence/S18/*.png`, đã che thông tin nhạy cảm nếu có)**: ảnh chụp 4 bảng `gksk_*` trên MSSQL, ảnh chụp bảng Đối soát của webapp sau khi đẩy lên máy chủ kiểm thử Sở, và ảnh chụp màn hình trang Lịch sử trên Hệ thống Sở thấy các giấy `TEST.`.
🚦 ☐ 4 bảng `gksk_*` tạo thành công trên MSSQL ☐ 5 giấy `TEST.` import từ Excel gửi `accepted` + `GKSK_UNSIGNED` ☐ gửi lại cùng `msg_id` → cùng `submission_id` ☐ import đè cùng `SO` đã sửa rồi gửi → cùng `certificate_id` ☐ 4 loại `rejected` đúng mã ☐ Có đủ biên bản và ảnh chụp trong `docs/evidence/S18/`.

---

## S19 — Đóng gói và hướng dẫn vận hành

**Việc làm:** `npm run build` tạo `dist`; server phục vụ `client/dist` (một tiến trình, một cổng); `docs/DEPLOY.md` (Windows Server: cấu hình kết nối MSSQL và quyền tài khoản SQL cho các bảng `gksk_*`; chạy bằng PM2 hoặc NSSM; reverse proxy HTTPS; sao lưu DB; xoay vòng log; đổi mật khẩu/khóa; nâng cấp Node), `docs/USER-GUIDE.md` (hướng dẫn người dùng cuối bằng tiếng Việt cho quy trình: Tải mẫu Excel → Nhập/Xuất từ HIS → Import vào Webapp → Kiểm tra & Đẩy cổng → Xuất Excel đối soát → Sửa lỗi trên Excel & Import đè, **có nhúng các ảnh chụp màn hình từ `docs/evidence/`**).

📦 `docs/DEPLOY.md`, `docs/USER-GUIDE.md`, bản build `dist` chạy được từ một tiến trình Express duy nhất.
🧪 Khởi chạy bản build production (`NODE_ENV=production node server/dist/index.js`) phục vụ cả API lẫn giao diện tĩnh React trên cùng một cổng.
📸 **Đầu ra xác nhận & Bằng chứng bàn giao bắt buộc (`docs/evidence/S19/`):**
1. **Script kiểm chứng `scripts/verify-S19.mjs`**: chạy `npm run build`, khởi động tiến trình đơn `server/dist/index.js`, kiểm tra truy cập trang chủ HTML tĩnh + `/api/health` + `/api/config` trên cùng 1 cổng, ghi kết quả vào `docs/evidence/S19/verify-output.txt`.
2. **Ảnh chụp màn hình `docs/evidence/S19/production-single-port.png`**: chụp trình duyệt đang mở bản build production từ cổng của Express server.
3. **Báo cáo gửi người dùng**: dẫn link `docs/DEPLOY.md`, `docs/USER-GUIDE.md` (đã nhúng đầy đủ ảnh minh họa từng bước), ảnh `production-single-port.png` và `verify-output.txt`.
🚦 ☐ Người dùng làm theo `DEPLOY.md` thành công không cần hỏi thêm ☐ Có đủ `DEPLOY.md`, `USER-GUIDE.md`, `docs/evidence/S19/*` ☐ CHANGELOG ghi phiên bản `1.0.0` ☐ Đặt thẻ git `v1.0.0`.

## Phân hệ 2 — Khai báo Lưu trú & Tạm trú (CSLT Bộ Công An v1.5) — Tổng quan `CSLT-S1` → `CSLT-S7`

> Thực thi theo đúng luật 1 bước / 1 lần, cổng kiểm thử chung xanh 100%, script kiểm chứng `scripts/verify-CSLT-S<n>` và bằng chứng `docs/evidence/CSLT-S<n>/` theo chuẩn mục đầu tài liệu. Tham chiếu đặc tả đầy đủ tại [`docs/CSLT-SPEC.md`](file:///g:/KSKLaiXe/docs/CSLT-SPEC.md).

| Bước | Nội dung | Bằng chứng bàn giao chính (`docs/evidence/CSLT-S<n>/`) |
|---|---|---|
| **CSLT-S1** | Cấu hình (`HIS_*`, `CSLT_*`), Logger redact & Shared core (`packages/shared/src/cslt/*`) | Log kiểm chứng fail-safe config, redact bí mật/PII, báo cáo 31 khoa/phòng, 63→34 tỉnh, test giới tính `0=Nam/1=Nữ` & pre-validate `UTC+7` (gồm gia hạn ≤ 30 ngày & `thoiHanTamTruVnStr`) |
| **CSLT-S2** | CSDL MSSQL `003_cslt.sql` (3 bảng `gksk_cslt_*`) & Repository parity (`InMemory` / `Mssql`) | Log contract test DB, kiểm tra `manual_edited`, `previous_status`, `sending` & `recoverCsltOnStartup`, kiểm tra 100% SQL `.input()` |
| **CSLT-S3** | Mock HIS & 13 API CSLT, `hisClient`, `csltSessionStore`, `csltClient` | Log kiểm chứng 13 API (đúng `soHc`, 2 Basic Auth, `code==="200"`, Refresh Mutex, Auto Revoke, `fallbackSingleOn400`, dừng timeout/5xx) & quét 0 URL chứa `refresh_token`/`access_token` |
| **CSLT-S4** | Biểu mẫu Excel CSLT (`excelTemplate.ts`) & `csltSyncService` | File mẫu thật `tblt_vn_import_*.xlsx` (19 cột), `tblt_nn_import_*.xlsx` (12 cột), `CSLT_doi_soat_*.xlsx` (chứng minh không có `SoBenhAn`/`PortalStatus` trong mẫu BCA), log preview 4 chế độ tránh lấy lại & Non-empty Merge |
| **CSLT-S5** | `csltPortalService`, Router `/api/cslt/*` (trước `adminOnlyApi`), `/api/system/cslt-config` & logout revoke | Log API test: `dryRun`, chặn dữ liệu thật lên `demo`, `TS`/`GH` chỉ cho `sent`/`extended`, `manual_confirm` audit, user thường `check-connection` 200 vs `cslt-config` 403 |
| **CSLT-S6** | Frontend phân hệ Lưu trú (`/cslt` + cấu hình nóng HIS/CSLT trong `SystemAdminModal`) | Ảnh chụp màn hình trình duyệt (`docs/evidence/CSLT-S6/*.png`) mọi trạng thái: thanh kết nối & kiểm tra kết nối, banner `CSLT_ENV`, modal lấy HIS/Excel preview, 6 tab & đặt ngày đi hàng loạt, Drawer sửa nhanh / xác nhận thủ công, hộp xác nhận 2 bước |
| **CSLT-S7** | Kiểm thử toàn trình `dev:mock`, quét bảo mật/rò rỉ PII & URL token, nghiệm thu API 7 thật (`Q14`) & `test:mssql` | Biên bản `CSLT-S7-report.md`, bộ ảnh E2E, log quét 0 rò rỉ PII/token/URL, đối chiếu mã tỉnh API 7 (`Q14`) |

---

## CSLT-S1 — Cấu hình (`HIS_*`, `CSLT_*`), Logger redact & Shared core CSLT

**Mục tiêu:** mở rộng cấu hình tùy chọn (không làm gãy GKSK nếu để trống), bổ sung redact khóa bí mật/PII CSLT, và xây dựng thư viện hàm thuần dùng chung `packages/shared/src/cslt/*`.

**Việc làm:**
1. Mở rộng `server/src/config.ts` đọc biến tùy chọn `HIS_*` (`HIS_API_SERVER_URL` / alias `API_SERVER_URL`, `HIS_TIMEOUT_MS`, `HIS_API_KEY` / alias `CSHARP_API_KEY`) và `CSLT_*` (`CSLT_ENV`, `CSLT_BASE_URL` — khi `CSLT_ENV=production` bắt buộc `https://`, ngoại lệ duy nhất chỉ cho phép `http://` khi host là loopback `127.0.0.1`/`localhost`/`::1` **VÀ** `APP_ENV=test` để chạy `dev:mock` chụp banner production `Q26`, `CSLT_BASIC_AUTH_TOKEN`, `CSLT_BASIC_AUTH_REFRESH`, `CSLT_TIMEOUT_MS`, `CSLT_TOKEN_REFRESH_BUFFER_SEC`, `CSLT_BATCH_SIZE`, `CSLT_CATALOG_TTL_MS`, `CSLT_SESSION_IDLE_TTL_MS`). Khi thiếu biến CSLT/HIS, GKSK vẫn khởi động bình thường.
2. Mở rộng `REDACT_PATHS` trong `server/src/logger.ts` che toàn bộ `AccessToken`, `RefreshToken`, `accessToken`, `refreshToken`, `refresh_token`, `access_token`, `basicAuthToken`, `basicAuthRefresh`, `hisApiKey`, `x-api-key`, `X-Api-Key`, `CSLT_BASIC_AUTH_*`, `HIS_API_KEY`, `CSHARP_API_KEY`, `caseFields`, `case_fields_json`, `anhHoChieuB64`, `anhTruocB64`, `anhSauB64`, `hoTen`, `TenBenhNhan`, `soGiayTo`, `SoGiayTo`, `soHoChieu`, `SoHoChieu`, `soHc`, `soDienThoai`, `SoDienThoai`, `diaChi`, `DiaChiChiTiet`.
3. Tạo `packages/shared/src/cslt/{types,catalogs,normalize,validate,index}.ts` (re-export từ `packages/shared/src/index.ts`):
   - `catalogs.ts`: đủ 31 khoa/phòng (`DEPARTMENT_LIST` + `0 = Tất cả khoa` = 32 mục), đầy đủ 63→34 tỉnh (`GSO2_TO_MATT`), danh mục loại giấy tờ `1..9`, nơi cư trú `1..3`, lý do cư trú mặc định `18 - Chữa bệnh`.
   - `normalize.ts`: chuẩn hóa ngày/giờ `UTC+7` (giữ `HH:mm:ss`, mặc định `00:00:00`/`23:59:59` nếu chỉ có ngày, **không tự bịa ngày** nếu rỗng; NNN `NgaySinhDungDen = "M"` map sang `"Y"` + `"<YYYY>-01-01"` khi gửi API 4), ánh xạ **giới tính theo chuẩn BHXH (`0`/`"0"` = Nam, `1`/`"1"` = Nữ, `Q15`)**, sinh `recordKey` (`SoBenhAn` hoặc `hash:<20hex>`), hàm nhận diện dữ liệu giả `isDemoSafeCsltRecord` (không phân biệt hoa/thường: `SoBenhAn` bắt đầu `TESTBA` hoặc `HoTen` bắt đầu `TEST` / `[TEST]`), hàm **Non-empty Merge** bảo vệ dữ liệu `manual_edited`.
   - `validate.ts`: kiểm tra tĩnh (giấy tờ `1..8` chặn `9`, `soPhong` bắt buộc, `lyDoCuTru === 20` bắt buộc `lyDoChiTiet` & khác `20` bỏ trống, `thoiHanTamTruStr` NNN, `ngayDi >= ngayDen`), kiểm tra tương đối `UTC+7` (`CSLT_ARRIVAL_EXPIRED` khi ngày đến `< hôm qua`), luật gia hạn (`GH`: `> ngày đi hiện tại`, VN `<= 30` **ngày dương lịch** từ ngày đến `Q22`, NNN bắt buộc `thoiHanTamTruVnStr` khi chưa có & `>= hôm nay` & `>= giá trị đã khai`), chống trùng giấy tờ trong lô (`soGiayTo` / `soHoChieu|quocTich` / `soHc|quocTich`).

📦 `server/src/config.ts`, `server/src/logger.ts`, `packages/shared/src/cslt/*`.
🧪 Unit test ≥ 40 ca cho `normalize` (đặc biệt `0`/`"0"=Nam`, `1`/`"1"=Nữ`, giữ giờ, không bịa ngày, Non-empty Merge), `validate` (tất cả ca trong `TEST-PLAN.md §8.2`), `config` & `logger` redact. Chạy xanh ở cả 2 múi giờ `TZ`.
📸 **Bằng chứng bàn giao (`docs/evidence/CSLT-S1/`):** `scripts/verify-CSLT-S1.ts` xuất `verify-output.txt` chứng minh thiếu biến CSLT không làm crash GKSK, log redact che sạch bí mật/PII, và bảng kiểm chứng ánh xạ 31 khoa + 63 tỉnh + giới tính BHXH + luật gia hạn.
🚦 ☐ GKSK cũ không đổi hành vi ☐ `0=Nam`, `1=Nữ` đúng `Q15` ☐ Đủ 31 khoa & 63 tỉnh `GSO2_TO_MATT` ☐ Đủ luật `GH` 30 ngày VN & `thoiHanTamTruVnStr` NNN ☐ `lint && typecheck && test` xanh.

---

## CSLT-S2 — CSDL MSSQL (`003_cslt.sql`) & Đồng bộ Repository

**Mục tiêu:** bổ sung 3 bảng `gksk_cslt_*` (nâng tổng số bảng `gksk_*` lên 8 bảng) an toàn tuyệt đối trên MSSQL và đồng bộ cả `InMemoryRepositories` lẫn `MssqlRepositories`.

**Việc làm:**
1. Tạo `server/src/db/migrations/003_cslt.sql` (`IF OBJECT_ID(..., N'U') IS NULL`) cho `dbo.gksk_cslt_batches`, `dbo.gksk_cslt_cases` (gồm đầy đủ `manual_edited BIT NOT NULL DEFAULT 0`, `previous_status VARCHAR(20) NULL`, `status` hỗ trợ `invalid|unsent|sending|sent|failed|checked_out|extended`, `UNIQUE (cslt_env, record_key)`), và `dbo.gksk_cslt_submissions` (`ON DELETE CASCADE`) kèm 4 chỉ mục `ix_gksk_cslt_*`.
2. Mở rộng `server/src/db/types.ts` (`GKSK_TABLE_NAMES` đủ 8 bảng, thêm `csltBatches`, `csltCases`, `csltSubmissions`).
3. Cài đặt đồng bộ trên cả `server/src/db/inMemoryRepo.ts` và `server/src/db/mssqlRepo.ts` (100% truy vấn dùng `.input()` tham số hóa, tuyệt đối cấm ghép chuỗi SQL, không `DROP`/`TRUNCATE`), bao gồm **`recoverCsltOnStartup()`** (trả `sending` có `previous_status ∈ {sent, extended}` về `previous_status`, còn lại về `failed` kèm cảnh báo chống khai báo trùng).
4. Gọi `repos.csltCases.recoverCsltOnStartup()` trong `server/src/index.ts` lúc khởi động (cạnh `recoverOnStartup()` của GKSK) và cập nhật log khởi động thành `8 bảng gksk_*`.
5. **Lưu ý cập nhật test cũ trong `server/src/db/repo.test.ts`:** test tĩnh hiện tại đang đọc cố định 2 file `001_init.sql` + `002_users.sql` và assert `deleteMatches.length === 1`; cần cập nhật đọc động toàn bộ `migrations/*.sql` (đủ 8 bảng `GKSK_TABLE_NAMES`) và kiểm tra `deleteMatches.length >= 2` (mọi câu `DELETE` đều có `WHERE id = @id`).

📦 `server/src/db/migrations/003_cslt.sql`, `server/src/db/types.ts`, `server/src/db/inMemoryRepo.ts`, `server/src/db/mssqlRepo.ts`, `server/src/index.ts`.
🧪 Contract test cho `InMemoryRepositories` (lọc 6 tab, tách biệt `demo`/`production`, `UNIQUE (cslt_env, record_key)`, `ON DELETE CASCADE`, `recoverCsltOnStartup` cả 2 nhánh `previous_status`, bảo toàn `manual_edited`); cập nhật `scripts/test-mssql.ts` hỗ trợ kiểm tra đủ 8 bảng `gksk_*`.
📸 **Bằng chứng bàn giao (`docs/evidence/CSLT-S2/`):** `scripts/verify-CSLT-S2.ts` quét tĩnh SQL (xác nhận 0 `DROP`/`TRUNCATE`, 100% tên bảng tiền tố `gksk_`, 100% tham số hóa) + chạy contract test sinh `verify-output.txt`.
🚦 ☐ Đủ 8 bảng tiền tố `gksk_*` ☐ 100% SQL dùng `.input()` ☐ `recoverCsltOnStartup()` xử lý đúng cả 2 nhánh `previous_status` ☐ `npm test` chỉ dùng `InMemoryRepositories` ☐ `lint && typecheck && test` xanh.

---

## CSLT-S3 — Mock HIS/CSLT, `hisClient`, `csltSessionStore` & `csltClient` (13 API)

**Mục tiêu:** xây dựng tầng HTTP cô lập cho nguồn HIS và đủ 13 API CSLT v1.5 kèm mock đầy đủ để test/dev không chạm mạng thật.

**Việc làm:**
1. Mở rộng `tools/mock-gksk-api` giả lập:
   - `POST /api/baocaobv/soluutru` (dữ liệu giả `TESTBA*` / `TEST*`, cả VN `qt=291` & NNN `qt=0`, hỗ trợ `khoa_id=0|null` toàn viện, giới tính số `0=Nam/1=Nữ`).
   - Đủ **13 API CSLT v1.5**: API 1/2/3 (kiểm riêng 2 khóa Basic Auth), API 4/5 (kịch bản 200, HTTP 200 kèm `code:"400"`, lỗi 400 tách lẻ, timeout/5xx giả lập), API 6–11 (danh mục), API 12/13 (kiểm đúng tên trường **`soHc`** ở API 13 và luật `GH` ≤ 30 ngày / `thoiHanTamTruVnStr`).
2. Tạo `server/src/cslt/hisClient.ts` (dùng `fetch` chuẩn Node 20 LTS, timeout `HIS_TIMEOUT_MS`, header `X-Api-Key` / `X-Report-User`, hàm kiểm tra thông mạng HIS).
3. Tạo `server/src/cslt/csltSessionStore.ts` (lưu `Map<ownerKey, SessionRecord>` trên RAM, không lưu mật khẩu, **Refresh Mutex** theo từng user khi `Exp - nowSec <= 60`, auto-revoke API 3 khi ngắt kết nối/logout/idle/shutdown `SIGINT`/`SIGTERM`, kiểm tra quyền `kbtt:create-3th`).
4. Tạo `server/src/cslt/csltClient.ts` (đủ 13 API, chuẩn hóa `CSLT_BASIC_AUTH_*` tự gắn tiền tố `"Basic "` nếu thiếu, kiểm tra đồng thời `res.ok && String(body.code) === "200"`, cache TTL API 6–11 + tách cache API 8 theo `maTT` + hàm `clearCatalogCache()`, chia lô `batchSize=50` + `fallbackSingleOn400`, **không retry/tách lẻ khi timeout/5xx**, map đúng **`soHc`** cho API 13 & **`soHoChieu`** cho API 4, **TUYỆT ĐỐI không log full URL / query string ở API 2 & 3**).
5. **Cô lập tuyệt đối `npm run dev:mock` (`Q26`):** tạo `scripts/dev-mock.mjs` (thuần Node, chạy tốt trên Windows PowerShell/CMD) và cập nhật `package.json` `"dev:mock": "node scripts/dev-mock.mjs"` để tự động ghi đè biến môi trường cho tiến trình server: `APP_ENV=test`, `GKSK_USE_IN_MEMORY_DB=1`, `GKSK_BASE_URL=http://127.0.0.1:4010`, `HIS_API_SERVER_URL=http://127.0.0.1:4010`, `CSLT_BASE_URL=http://127.0.0.1:4010`, `CSLT_ENV` mặc định `demo` (cho phép ghi đè `CSLT_ENV=production` khi chụp ảnh S6), và 2 khóa Basic Auth giả khác nhau — đảm bảo `dev:mock` không bao giờ chạm HIS/CSLT/MSSQL thật dù `.env` đang trỏ thật. Mọi log/ảnh trong `docs/evidence/CSLT-*` chỉ được chứa dữ liệu giả `TEST*` / `TESTBA*`.

📦 `tools/mock-gksk-api/src/*`, `server/src/cslt/{hisClient,csltSessionStore,csltClient}.ts`, `scripts/dev-mock.mjs`, `package.json`.
🧪 Integration test dùng mock cho tất cả ca `csltClient` & `csltSessionStore` ở `TEST-PLAN.md §8.3` (gồm cả kiểm tra log không chứa `refresh_token`/`access_token` và không chứa URL query, và kiểm tra `dev-mock.mjs` build env ghi đè đúng về `127.0.0.1:4010`).
📸 **Bằng chứng bàn giao (`docs/evidence/CSLT-S3/`):** `scripts/verify-CSLT-S3.ts` chạy giả lập trọn 13 API trên mock (gồm cả Refresh Mutex, `fallbackSingleOn400`, dừng ngay timeout/5xx) và quét log sinh `verify-output.txt` (chỉ dữ liệu `TEST*`).
🚦 ☐ 2 khóa Basic Auth tách biệt ☐ Đúng `soHc` ở API 13 & `soHoChieu` ở API 4 ☐ Không log URL/query chứa token API 2/3 ☐ Không retry/tách lẻ khi timeout/5xx ☐ `npm run dev:mock` tự ghi đè 100% về mock `127.0.0.1:4010` + `InMemory` ☐ `lint && typecheck && test` xanh.

---

## CSLT-S4 — Excel Templates CSLT & `csltSyncService`

**Mục tiêu:** đọc/xuất chính xác 2 biểu mẫu Excel (mẫu Cổng BCA & mẫu Đối soát) và nghiệp vụ kéo HIS / Import Excel "tránh lấy lại".

**Việc làm:**
1. Tạo `server/src/cslt/excelTemplate.ts` dùng `exceljs` nạp 2 file gốc qua hàm `resolveCsltTemplatesDir()` (tương thích cả `src/` lẫn `dist/`) tại `server/assets/cslt-templates/{tblt_vn_import,tblt_nn_import}.xlsx`:
   - **Chống OOM `exceljs` (`Q25`):** viết hàm `sanitizeXlsxDataValidations(buffer)` thu gọn mọi `sqref="...1048576"` → `...2000` trong `xl/worksheets/sheet*.xml` trên buffer ZIP trong RAM trước khi nạp vào `exceljs` (áp dụng cho cả Export lẫn Import, đảm bảo đọc/ghi `< 1s`, không phình RAM).
   - Xuất mẫu Cổng BCA VN (19 cột, 4 sheet, ghi đè dòng chỉ số `"1".."19"` ở dòng 4, dữ liệu từ dòng 5) & NNN (12 cột, 2 sheet: **lấy theo tên `'KBTT'`** vì sheet 1 là `Lookup`, ghi đè dòng chỉ số `"1".."12"` ở dòng 3, ghi dữ liệu từ dòng 4 bằng `getRow(r)` — **không dùng `addRow()`** vì sheet `KBTT` có sẵn 653 dòng style rỗng) — **tuyệt đối không có `SoBenhAn` / `PortalStatus`**, toàn bộ ô chuỗi `numFmt='@'`, font `Times New Roman` 11, viền `thin`.
   - Xuất mẫu Excel Đối soát nội bộ (`CSLT_DOI_SOAT_VN` / `CSLT_DOI_SOAT_NNN`) kèm `SO_BENH_AN`, giờ gốc `HH:mm:ss`, trạng thái & lỗi phản hồi.
   - Đọc & tự nhận diện cả 2 biểu mẫu + tự suy `qt` khi Import (tối đa 5 MB, tối đa 2.000 dòng, magic bytes `PK`; mẫu BCA quét từ dòng 4 VN / dòng 3 NNN và tự bỏ qua nếu dòng đó là dòng chỉ số hoặc `[EXAMPLE]`/`[TEST]` — `Q21`).
   - Cung cấp hàm nạp danh mục offline từ `TINH_THANH`, `PHUONG_XA`, `DANH_MUC`, `Lookup` (ưu tiên API 7/8 trực tuyến → file mẫu gốc → `GSO2_TO_MATT`).
2. Tạo `server/src/services/csltSyncService.ts`: `previewFromHis` (`khoaId = 0 | null`), `previewFromExcel`, `commitSync` (4 chế độ đối chiếu, **Non-empty Merge** bảo vệ `manual_edited`, tùy chọn `overwriteEmpty`, chặn ghi đè `sending`), `updateCase` & `deleteCase` (chỉ khi `invalid|unsent|failed`, khóa `409 CSLT_CASE_LOCKED` với `sending|sent|checked_out|extended` — `Q24`, `updateCase` bật `manual_edited = true`), `bulkSetExpectedDeparture` (chỉ điền ô trống trừ khi `overwriteExisting=true`, bật `manual_edited = true`).

📦 `server/src/cslt/excelTemplate.ts`, `server/src/services/csltSyncService.ts`.
🧪 Test round-trip cả 2 biểu mẫu VN/NNN (kèm đo thời gian sanitize `tblt_vn_import.xlsx` `< 2s`), **unit test tự động đối chiếu 100% 34 `maTT` đích trong `GSO2_TO_MATT` (63→34) khớp với sheet `TINH_THANH` của `server/assets/cslt-templates/tblt_vn_import.xlsx`**, khẳng định `SoBenhAn`/`PortalStatus` không xuất hiện ở mẫu Cổng BCA, test 4 chế độ đối chiếu, test Non-empty Merge vs `overwriteEmpty`, test khóa sửa & khóa xóa `409`, test đặt ngày đi dự kiến hàng loạt.
📸 **Bằng chứng bàn giao (`docs/evidence/CSLT-S4/`):** `scripts/verify-CSLT-S4.ts` sinh 3 file Excel thực tế (`tblt_vn_import_sample.xlsx`, `tblt_nn_import_sample.xlsx`, `CSLT_doi_soat_sample.xlsx`) + `verify-output.txt` đối chiếu từng sheet/cột và thời gian xử lý chống OOM.
🚦 ☐ Giữ nguyên 100% header & sheet danh mục gốc BCA ☐ Đọc/xuất `tblt_vn_import.xlsx` không OOM (`sqref 1048576→2000`) ☐ 0 `SoBenhAn`/`PortalStatus` trong mẫu BCA ☐ Import ngược file Đối soát giữ nguyên `SoBenhAn` & giờ `HH:mm:ss` ☐ Non-empty Merge đúng `Q18` ☐ `lint && typecheck && test` xanh.

---

## CSLT-S5 — `csltPortalService`, Routes `/api/cslt/*` & `/api/system/cslt-config`

**Mục tiêu:** hoàn thiện API điều phối đẩy cổng 2 bước, phân quyền chuẩn (tránh bẫy `adminOnlyApi` 403), và nối hook revoke CSLT khi đăng xuất app.

**Việc làm:**
1. Tạo `server/src/services/csltPortalService.ts`:
   - `submitCases`: `dryRun: true` pre-validate không gọi cổng; `dryRun: false` kiểm tra `in-flight lock 409`, bắt buộc `confirmProduction === true` khi `CSLT_ENV === 'production'`, **chặn cứng dữ liệu thật lên `CSLT_ENV=demo` (`400 CSLT_DEMO_REAL_DATA_BLOCKED`)**, kiểm tra `TS`/`GH` **CHỈ cho `sent`/`extended` (`400 CSLT_INVALID_STATUS_FOR_CHECKOUT`)**, tự tách nhóm VN/NNN cho `declare` & `checkout` nhưng chặn `400 CSLT_MIXED_QT_NOT_ALLOWED` khi `extend` trộn VN/NNN (`Q23`), lưu `previous_status` → `sending` trước khi gọi cổng, ghi `gksk_cslt_submissions`, cập nhật đồng bộ `ngay_di_date` + `case_fields_json.ngayDiDuKienStr` (+ `thoiHanTamTruStr` NNN) khi `GH` thành công (`Q22`), bảo toàn trạng thái thành công khi thao tác lặp/gia hạn bị từ chối.
   - `manualConfirmCase`: chỉ cho `unsent|invalid|failed`, bắt buộc `note ≥ 5` ký tự, đặt `status='sent'`, `last_action='manual_confirm'` và ghi audit vào `gksk_cslt_submissions`.
2. Tạo `server/src/routes/cslt.ts` (đủ toàn bộ endpoint ở `CSLT-SPEC.md §7`, gồm `GET /api/cslt/session` trả `csltEnv`/`csltBaseUrlHost`/`hisConfigured`/`csltConfigured` — **tuyệt đối KHÔNG sửa 4 khóa của `GET /api/config`**, `DELETE /api/cslt/cases/:id` khóa `409` khi `sending|sent|checked_out|extended`, `GET /api/cslt/export/bca-excel` bắt buộc `qt=291|0`, và `POST /api/cslt/check-connection` cho **mọi user**).
3. Cập nhật `server/src/routes/system.ts` thêm `GET /api/system/cslt-config` & `PUT /api/system/cslt-config` (cập nhật nóng RAM + ghi an toàn `.env` qua `formatSafeDotenvValue`, ép `https://` khi `CSLT_ENV=production` — chỉ cho `http://` loopback khi `APP_ENV=test`, **thu hồi/xóa toàn bộ phiên CSLT trong `csltSessionStore` & xóa cache danh mục API 6–11** khi đổi `csltEnv`/`csltBaseUrl`/`BasicAuth`, không trả secret).
4. Cập nhật `server/src/routes/auth.ts`: trong `POST /api/auth/logout`, gọi `sessionStore.getSessionFromRequest(req)` **TRƯỚC** `sessionStore.revokeSignedToken(existingToken)` để lấy `username` rồi gọi `csltSessionStore.revokeByOwner('u:' + username)` (best-effort `try/catch`).
5. Cập nhật `server/src/app.ts` **BẮT BUỘC gắn `protectedApi.use(createCsltRouter(...))` TRƯỚC dòng `protectedApi.use(adminOnlyApi)`**; đồng thời gắn shutdown hook `SIGINT`/`SIGTERM` thu hồi toàn bộ phiên CSLT trong RAM.

📦 `server/src/services/csltPortalService.ts`, `server/src/routes/cslt.ts`, cập nhật `server/src/routes/{system,auth}.ts`, `server/src/app.ts`, `server/src/index.ts`.
🧪 Supertest integration test: `GET /api/config` vẫn đúng 4 khóa & `GET /api/cslt/session` trả `csltEnv`; phân quyền user thường gọi `/api/cslt/check-connection` (200) & `/api/cslt/cases` (200) nhưng gọi `/api/system/cslt-config` (403); chặn dữ liệu thật lên `demo` (400); chặn `TS`/`GH` trên `unsent`/`failed` (400); `submit` tách VN/NNN cho `declare`/`TS` & chặn trộn cho `GH` (400); `GH` cập nhật đồng bộ `ngayDiDuKienStr` & `thoiHanTamTruStr`; `DELETE` trả `409` trên `sent`/`checked_out`/`extended`/`sending`; `PUT /api/system/cslt-config` đổi `csltEnv` xóa phiên CSLT & cache danh mục; `in-flight lock` (409); `manual_confirm` (audit); logout app tự gọi API 3 Revoke; `401`/`403` CSRF không đổi ở GKSK.
📸 **Bằng chứng bàn giao (`docs/evidence/CSLT-S5/`):** `scripts/verify-CSLT-S5.ts` kiểm chứng trọn luồng HTTP & phân quyền + ghi `verify-output.txt`.
🚦 ☐ `createCsltRouter` gắn **trước** `adminOnlyApi` ☐ Chặn cứng dữ liệu thật lên `demo` ☐ `TS`/`GH` chỉ cho `sent`/`extended` ☐ `logout` tự revoke phiên CSLT ☐ `lint && typecheck && test` xanh.

---

## CSLT-S6 — Frontend Phân Hệ Lưu Trú (`/cslt`) & Cấu Hình Nóng HIS/CSLT

**Mục tiêu:** xây dựng giao diện React trực quan, nhất quán phong cách `GKSKLaiXe`, không dùng `alert()`/`confirm()`.

**Việc làm:**
1. Tạo `client/src/api/cslt.ts` (mọi request đi qua `http.ts` có gắn `X-Requested-With: gksk`), cập nhật `client/src/api/system.ts`.
2. Thêm mục điều hướng **`Lưu trú (CSLT)`** (`/cslt`) trên `client/src/App.tsx`.
3. Tạo `client/src/pages/CsltPage.tsx` và các component trong `client/src/components/cslt/`:
   - `CsltConnectionBar.tsx`: badge **`[DEMO]`** / **`[PRODUCTION]`** theo **`CSLT_ENV`**, banner đỏ cảnh báo khi **`CSLT_ENV === 'production'`** (độc lập với `APP_ENV`), đăng nhập/đổi tài khoản/ngắt kết nối CSLT theo user (xóa trắng ô mật khẩu sau submit), nút **🔌 Kiểm tra kết nối HIS & CSLT** mở cho **mọi user**.
   - `CsltSyncModal.tsx`: 2 tab (Kéo từ HIS có chọn *Tất cả khoa (Toàn viện)* & Import Excel 2 mẫu), bảng Preview mặc định chỉ chọn HSBA mới, nút chọn nhanh hồ sơ có cập nhật, checkbox *"Ghi đè toàn bộ theo nguồn (kể cả xóa trắng trường đã sửa tay)"*.
   - `CsltPage.tsx`: 6 tab trạng thái kèm bộ đếm trực tiếp, lọc theo Quốc tịch (`VN`/`NNN`), Khoa, ngày đến, đợt lấy, từ khóa; nút **📅 Đặt ngày đi dự kiến hàng loạt**; nút **📄 Xuất mẫu Cổng BCA** & **📊 Xuất Excel Đối soát**; nút `TS`/`GH` chỉ bật khi các dòng đã chọn đều ở `sent`/`extended`.
   - `CsltCaseDrawer.tsx`: xem đủ trường + payload JSON (đã cô lập `SoBenhAn`) + lịch sử gửi; sửa nhanh khi `invalid|unsent|failed` (khóa khi đã gửi/`sending`); nút **✅ Xác nhận đã có trên cổng (`manual_confirm`)** bắt buộc nhập lý do.
   - `CsltSubmitModal.tsx`: quy trình 2 bước (`dryRun` → xác nhận gửi thật, bắt buộc tick xác nhận theo **`CSLT_ENV === 'production'`**; cảnh báo rõ nếu đang ở `demo`).
4. Cập nhật `client/src/components/SystemAdminModal.tsx`: bổ sung khung **Cấu hình nóng HIS & Cổng CSLT Bộ Công An** (chỉ hiện cho `admin`, `thangnh`, `kienvd`).

📦 `client/src/api/cslt.ts`, `client/src/pages/CsltPage.tsx`, `client/src/components/cslt/*`, cập nhật `client/src/App.tsx`, `client/src/api/system.ts`, `client/src/components/SystemAdminModal.tsx`.
🧪 Component tests (`Vitest + Testing Library`) cho `CsltPage`, `CsltConnectionBar`, `CsltCaseDrawer`, `CsltSubmitModal`, và kiểm tra quyền hiển thị khung cấu hình nóng HIS/CSLT (ẩn với user thường, hiện với `admin`/`thangnh`/`kienvd`).
📸 **Bằng chứng bàn giao (`docs/evidence/CSLT-S6/`):** khởi chạy `npm run dev:mock` (và chạy `$env:CSLT_ENV='production'; npm run dev:mock` cho ảnh `06-cslt-prod-env-banner.png` — vẫn trỏ loopback mock `http://127.0.0.1:4010`, không chạm cổng thật), dùng **Browser Subagent** thao tác & chụp ảnh màn hình thực tế: `01-cslt-main-list.png`, `02-cslt-check-connection.png`, `03-cslt-sync-his-preview.png`, `04-cslt-drawer-edit.png`, `05-cslt-submit-2step.png`, `06-cslt-prod-env-banner.png`, `07-system-admin-cslt-config.png` (xác nhận 0 lỗi console, 0 lộ token, **100% ảnh & log chỉ chứa dữ liệu giả `TEST*`/`TESTBA*`**).
🚦 ☐ Giao diện GKSK cũ không vỡ ☐ User thường thấy nút Kiểm tra kết nối nhưng không thấy Cấu hình nóng HIS/CSLT ☐ Banner & xác nhận phụ thuộc `CSLT_ENV` ☐ Đủ ảnh chụp trong `docs/evidence/CSLT-S6/` ☐ `lint && typecheck && test && build` xanh.

---

## CSLT-S7 — Kiểm Thử Toàn Trình Trên Mock, Quét Bảo Mật & Nghiệm Thu

**Mục tiêu:** xác nhận toàn trình luồng Lưu trú CSLT trên `dev:mock` (và `test:mssql` nếu có DB test), quét rò rỉ PII / token / URL query, và đối chiếu câu hỏi mở `Q14` (API 7).

**Việc làm:**
1. Chạy kịch bản kiểm thử toàn trình: đăng nhập user thường → Kiểm tra kết nối → Đăng nhập CSLT → Kéo HIS (`khoa_id=0`) → Lưu HSBA mới → Kéo lại xác nhận bỏ qua trùng → Đặt ngày đi dự kiến hàng loạt / sửa nhanh Drawer → Đẩy cổng 2 bước (`fallbackSingleOn400`) → `TS`/`GH` trên hồ sơ `sent`/`extended` → `manual_confirm` hồ sơ ngoài cổng → Xuất mẫu Cổng BCA & Xuất Excel Đối soát → Đăng xuất app xác nhận tự Revoke API 3.
2. Quét log toàn lượt chạy xác nhận **0** kết quả chứa họ tên/CCCD/hộ chiếu giả, `AccessToken`, `RefreshToken`, `refresh_token=`, `access_token=`, `CSLT_BASIC_AUTH`, `HIS_API_KEY`.
3. Chạy `npm run test:mssql` (khi cấu hình `TEST_MSSQL_*`) để xác nhận đủ 8 bảng `gksk_*`.
4. Phối hợp người dùng đối chiếu thực tế trước khi go-live production: (a) kiểm tra mã tỉnh TP. Hà Nội trên API 7 thật (`/cms-backend/public/dm-tinh-tp/get-all`) để chốt `Q14`, và (b) kiểm tra 1 mẫu phản hồi JSON thật từ API HIS `/api/baocaobv/soluutru` để xác nhận lại lần cuối quy ước giới tính `Q15` (`0 = Nam`, `1 = Nữ`, tuyệt đối không lưu dữ liệu bệnh nhân thật vào repo hay `docs/evidence/CSLT-S7/`).
5. Ghi nhận kết quả vào `docs/evidence/CSLT-S7/CSLT-S7-report.md` (chỉ chứa dữ liệu giả `TEST*` & mã kiểm chứng) và cập nhật `CHANGELOG.md`.

📦 `docs/evidence/CSLT-S7/CSLT-S7-report.md`, `scripts/verify-CSLT-S7.mjs`, cập nhật `docs/OPEN-QUESTIONS.md` (`Q14`), `CHANGELOG.md`.
🧪 `npm run lint && npm run typecheck && npm test && npm run build` xanh 100%, 0 `skip`/`only`, 0 test GKSK cũ bị gãy.
📸 **Bằng chứng bàn giao (`docs/evidence/CSLT-S7/`):** biên bản `CSLT-S7-report.md`, log quét bảo mật 0 rò rỉ và ảnh chụp màn hình luồng toàn trình.
🚦 ☐ Toàn trình CSLT xanh trên mock ☐ 0 rò rỉ PII/token/URL query trong log ☐ 0 hồi quy GKSK Lái xe ☐ Đã báo cáo 5 mục bắt buộc.

---

## Phân quyền theo Nhóm & Chi tiết theo User (RBAC) — Tổng quan `RBAC-S1` → `RBAC-S3`

> Thực thi theo đúng luật 1 bước / 1 lần, cổng kiểm thử chung xanh 100%, script kiểm chứng `scripts/verify-RBAC-S<n>` và bằng chứng `docs/evidence/RBAC-S<n>/` theo chuẩn mục đầu tài liệu. Tham chiếu kiến trúc & schema tại [`docs/ARCHITECTURE.md` (§4, §4.1, §5, §7)](file:///g:/KSKLaiXe/docs/ARCHITECTURE.md).
>
> **Các quyết định đã chốt (`/grill-me` 2026-12-28 & rà soát bảo mật trước code):**
> - Mô hình: **Nhiều Nhóm quyền + Ghi đè `allow`/`deny` riêng từng User** (`User Deny > User Allow > Role Grants`); riêng tài khoản thuộc `super_admin` luôn có đủ **17/17 quyền** và **cấm gắn ghi đè** (`400 SUPER_ADMIN_OVERRIDES_NOT_ALLOWED`).
> - Danh mục **17 mã quyền chuẩn** đặt tại `@gksk/shared`: 5 GKSK (`gksk.view`, `gksk.import`, `gksk.export`, `gksk.send`, `gksk.delete`), 7 CSLT (`cslt.view`, `cslt.sync`, `cslt.edit`, `cslt.submit`, `cslt.manual_confirm`, `cslt.export`, `cslt.delete`), 5 Hệ thống/Admin (`system.check_connection`, `system.config_gksk`, `system.config_cslt`, `users.manage`, `roles.manage`).
> - Seed **5 nhóm mặc định** (`super_admin` `is_system=1` khóa cứng; `staff_all` 12 quyền; `gksk_staff` 5 quyền; `cslt_staff` 7 quyền; `viewer` 4 quyền: `gksk.view`, `gksk.export`, `cslt.view`, `cslt.export`). **Bootstrap 2 pha**: invariant luôn giữ `super_admin` đủ 17/17 quyền; one-time bootstrap đánh dấu **`'rbac_bootstrap_v1'`** trong `dbo.gksk_schema_migrations` chỉ chạy **duy nhất 1 lần** để seed 4 nhóm mẫu và gán `super_admin` cho `admin`/`thangnh`/`kienvd` + `APP_LOGIN_USER` đang tồn tại; **tài khoản nhân viên thường để trống quyền (0 nhóm / 0 quyền)** để Admin chủ động phân nhóm.
> - Hiệu lực **Realtime**: cache RAM có **TTL 30 giây** + tự xóa cache tức thì khi API sửa quyền/trạng thái + xóa/bypass cache của user lúc `POST /api/auth/login`; kiểm tra `isActive` ở mọi route nghiệp vụ **cùng `GET /api/auth/me` & `POST /api/auth/change-password`** (`401 ACCOUNT_DISABLED`).
> - Bảo vệ **Anti-Lockout** + **Luật chống leo thang đối xứng** áp dụng cho **MỌI** thao tác ghi User (gồm cả `POST /api/users` upsert, giữ nguyên nhóm nếu upsert không gửi `roleIds`) & Role (`POST/PUT/DELETE` — tập quyền trước và sau sửa đều ⊆ tập quyền người sửa) + CLI cứu hộ `npm run user:set -- ... --super-admin`.
> - Mã lỗi thống nhất HTTP **`403 FORBIDDEN_PERMISSION`** (gắn `requirePermission(...)` **theo từng route handler**, cấm `router.use` trên router không prefix); UI **ẩn hẳn** menu/tab/khung cấu hình/nút thao tác thiếu quyền (riêng Tab 2 Xem trước XML trong Drawer vẫn cho user có `gksk.view` xem & sao chép, chỉ ẩn nút tải `.xml`/`.zip`/Excel khi thiếu `gksk.export`); mở rộng ngay trong `SystemAdminModal` (thêm tab `🛡️ Nhóm quyền`).

> **Quy tắc bổ sung (rà soát lần 3 — chi tiết ở `ARCHITECTURE.md §4.2`, BẮT BUỘC cài đặt):**
> 1. **Tài khoản `.env` (`APP_LOGIN_USER`) = `super_admin` ngầm định** (break-glass) dù DB có dòng/nhóm hay không (tránh lockout sau `POST /api/auth/change-password` vì route này tự upsert user `.env` với 0 nhóm); vẫn theo `isActive`; được tính vào `LAST_SUPER_ADMIN_PROTECTED`.
> 2. **Phụ thuộc quyền:** mọi `gksk.*` khác cần `gksk.view`; mọi `cslt.*` khác cần `cslt.view` (`PERMISSION_DEPENDENCIES` + `validatePermissionDependencies` ở `@gksk/shared/rbac`); server từ chối `400 PERMISSION_DEPENDENCY_VIOLATION` (tính trên tập quyền hiệu lực **sau sửa**); UI `PermissionMatrix` tự tick/bỏ quyền phụ thuộc; 5 nhóm seed phải thỏa.
> 3. **Anti-lockout mở rộng:** mọi thao tác Role/User làm chính người sửa mất `users.manage`/`roles.manage` → `400 CANNOT_REVOKE_OWN_ADMIN`.
> 4. **Nhật ký bằng `pino`** (`rbac_role_created|updated|deleted`, `rbac_user_access_updated`, `rbac_bootstrap_completed`; không PII/mật khẩu; **không thêm bảng audit**).
> 5. **Validate Role:** `code` `[a-z0-9_]` 2–64 ký tự (`400 INVALID_ROLE_CODE`, cấm mã `super_admin` cho role mới), trùng mã → `409 ROLE_CODE_EXISTS`, mã quyền lạ → `400 UNKNOWN_PERMISSION_CODE`, xóa role còn thành viên → `409 ROLE_IN_USE`.

| Bước | Nội dung | Bằng chứng bàn giao chính (`docs/evidence/RBAC-S<n>/`) |
|---|---|---|
| **RBAC-S1** | Shared RBAC (`@gksk/shared/src/rbac/*`), Migration `004_rbac.sql` (12 bảng `gksk_*`), Repository Parity (`InMemory`/`Mssql`) & CLI `--super-admin` | Log contract test 12 bảng `gksk_*`, quét tĩnh SQL 0 `DROP`/`TRUNCATE` & 100% `.input()`, kiểm chứng công thức `User Deny > User Allow > Role Grants`, kiểm chứng `test:mssql` trên Emulator |
| **RBAC-S2** | `rbacService` (Realtime cache, Bootstrap/Migration, Anti-Lockout, Strict Anti-Escalation), Middleware `requirePermission`, Routes `/api/roles*` & `/api/users/:id/permissions`, nâng cấp toàn bộ Routes & Tests Backend | Log kiểm toán tự động toàn bộ routes (`401`/`403 CSRF`/`403 FORBIDDEN_PERMISSION`), kiểm chứng Realtime khóa/tước quyền, Anti-Lockout & Anti-Escalation, 100% test backend xanh |
| **RBAC-S3** | UI Quản lý Nhóm quyền & Phân quyền User trong `SystemAdminModal`, Ẩn nút/tab theo 17 quyền, Trang `NoPermissionPage` & E2E trên `dev:mock` | Bộ ảnh chụp màn hình Playwright thực tế (`01`..`07`) cho Super Admin, Admin phụ, Nhân viên GKSK/CSLT phân quyền lẻ, User 0 quyền + kiểm chứng không lộ bí mật & `lint/typecheck/test/build/test:e2e` xanh |

---

## RBAC-S1 — Shared RBAC Catalog, Migration `004_rbac.sql` (12 bảng `gksk_*`) & Repository Parity

**Mục tiêu:** xây dựng nguồn sự thật duy nhất cho 17 mã quyền ở `@gksk/shared`, bổ sung 4 bảng MSSQL `gksk_roles`, `gksk_role_permissions`, `gksk_user_roles`, `gksk_user_permissions` (nâng tổng lên **12 bảng `gksk_*`**), đồng bộ `InMemoryRepositories` & `MssqlRepositories`, và bổ sung cờ cứu hộ `--super-admin` cho CLI `scripts/set-user.ts`.

**Việc làm:**
1. Tạo `packages/shared/src/rbac/{permissions,resolver,index}.ts` và re-export từ `packages/shared/src/index.ts`:
   - `permissions.ts`: khai báo 17 `PermissionCode` (`ALL_PERMISSIONS`), nhóm hiển thị (`PERMISSION_GROUPS`: GKSK / CSLT / Hệ thống & Quản trị kèm nhãn + mô tả tiếng Việt), tập quyền quản trị (`SYSTEM_ADMIN_PERMISSIONS` gồm 5 mã `system.*`, `users.manage`, `roles.manage`), `SUPER_ADMIN_ROLE_CODE = 'super_admin'`, và 5 nhóm mẫu `DEFAULT_ROLE_SEEDS` (`super_admin`, `staff_all`, `gksk_staff`, `cslt_staff`, và `viewer` gồm tường minh 4 quyền `['gksk.view', 'gksk.export', 'cslt.view', 'cslt.export']`).
   - `resolver.ts`: hàm thuần `resolveEffectivePermissions({ isSuperAdmin, rolePermissions, overrides })`: nếu `isSuperAdmin === true` trả thẳng `[...ALL_PERMISSIONS]` (không áp dụng `overrides`), ngược lại áp dụng đúng thứ tự ưu tiên **`User Deny > User Allow > Role Grants`**; kèm `hasPermission`, `hasAnyPermission`, `isSystemAdminPermissions`.
2. Tạo `server/src/db/migrations/004_rbac.sql` theo đúng `ARCHITECTURE.md §5`:
   - 100% tên bảng tiền tố `gksk_` (`dbo.gksk_roles`, `dbo.gksk_role_permissions`, `dbo.gksk_user_roles`, `dbo.gksk_user_permissions`), bọc `IF OBJECT_ID(..., N'U') IS NULL`, `ON DELETE CASCADE`, `CHECK (effect IN ('allow', 'deny'))`, index `ix_gksk_user_roles_role`. Tuyệt đối không có `DROP`/`TRUNCATE`.
3. Mở rộng `server/src/db/types.ts`:
   - Nâng `GKSK_TABLE_NAMES` từ 8 lên **12 bảng `gksk_*`** (đúng thứ tự tạo trong `001`–`004`: 4 bảng `001`, `gksk_users`, 3 bảng `003`, 4 bảng `004`).
   - Khai báo `RoleRow`, `RoleWithPermissions`, `UserPermissionOverride`, `UserAccessRecord`, `RolesRepository` (`list`, `findById`, `findByCode`, `create`, `update`, `deleteById`, `setRolePermissions`, `getUserAccess`, `setUserRoles`, `setUserPermissionOverrides`, `countUsersInRole`, `countActiveUsersWithRoleCode`, `hasMigrationMarker`, `markMigrationApplied`).
   - Gắn `readonly roles: RolesRepository` vào `DbRepositories`.
4. Cài đặt đồng bộ `RolesRepository` trên cả `server/src/db/inMemoryRepo.ts` (đảm bảo `resetAll()` cũng dọn sạch toàn bộ store RBAC + marker bootstrap) và `server/src/db/mssqlRepo.ts` (100% truy vấn dùng `.input()` tham số hóa, cấm ghép chuỗi SQL; `hasMigrationMarker`/`markMigrationApplied` thao tác tham số hóa trên `dbo.gksk_schema_migrations`).
5. **Cập nhật 4 chốt kiểm tra tĩnh trong `server/src/db/repo.test.ts` (test #10):**
   - `migrationFiles` = `['001_init.sql', '002_users.sql', '003_cslt.sql', '004_rbac.sql']`.
   - `GKSK_TABLE_NAMES` đủ **12 bảng** theo đúng thứ tự tạo.
   - `createdIndexes` tăng từ **7 → 8** (3 GKSK + 4 CSLT + 1 `ix_gksk_user_roles_role`).
   - Kiểm tra câu `DELETE` trong `mssqlRepo.ts`: mở rộng từ chỉ `WHERE id = @id` sang cho phép mệnh đề `WHERE` tham số hóa theo khóa (`WHERE (id = @id | role_id = @roleId | user_id = @userId)`), vẫn cấm tuyệt đối mọi `DELETE` không có `WHERE`.
   - Bổ sung contract tests cho `roles`, `role_permissions`, `user_roles`, `user_permissions`, `ON DELETE CASCADE`, `hasMigrationMarker`/`markMigrationApplied`, và cập nhật `scripts/test-mssql.ts` (Stateful T-SQL Emulator hỗ trợ đủ 12 bảng `gksk_*` & 8 chỉ mục).
6. Cập nhật `scripts/set-user.ts`: **tách riêng các cờ bắt đầu bằng `--` (như `--super-admin`) khỏi tham số vị trí (`positionalArgs`) trước khi đọc `username`, `password`, `fullName`** để tránh lưu nhầm `"--super-admin"` làm họ tên khi không truyền họ tên; khi bật `--super-admin`, tự đảm bảo nhóm `super_admin` tồn tại (đủ 17 quyền) và gán cho tài khoản.

📦 `packages/shared/src/rbac/*`, `server/src/db/migrations/004_rbac.sql`, `server/src/db/{types,inMemoryRepo,mssqlRepo,repo.test}.ts`, `scripts/test-mssql.ts`, `scripts/set-user.ts`.
🧪 Unit test ≥ 25 ca cho `shared/rbac` (ưu tiên `Deny > Allow > Role`, đủ 17 mã quyền, 5 nhóm seed) + contract test `RolesRepository` + `npm run test:mssql` xanh trên Emulator.
📸 **Bằng chứng bàn giao (`docs/evidence/RBAC-S1/`):** `scripts/verify-RBAC-S1.ts` xuất `verify-output.txt` (quét tĩnh 12 bảng `gksk_*`, 0 `DROP`/`TRUNCATE`, 100% `.input()`, kiểm chứng bảng ma trận 17 quyền + 5 nhóm mẫu + `User Deny > User Allow > Role Grants` + kết quả `test:mssql`).
🚦 ☐ Đủ 12 bảng tiền tố `gksk_*` ☐ 100% SQL dùng `.input()` ☐ `resolveEffectivePermissions` đúng ưu tiên `Deny > Allow > Role` ☐ `npm test` chỉ dùng `InMemoryRepositories` ☐ `npm run test:mssql` xanh ☐ `lint && typecheck && test` xanh.

---

## RBAC-S2 — Backend `rbacService`, Middleware `requirePermission`, Routes `/api/roles*` & Nâng cấp toàn bộ Routes/Tests

**Mục tiêu:** thay thế hoàn toàn cơ chế hardcode 3 tài khoản admin (`SYSTEM_ADMIN_USERNAMES`) phía server bằng dịch vụ phân quyền động **Realtime**, bổ sung API quản lý Nhóm quyền & Ghi đè quyền từng User, thực thi chống tự khóa + chống leo thang đặc quyền chặt, và gắn `requirePermission(...)` cho toàn bộ 100% endpoint nghiệp vụ & quản trị.

**Việc làm:**
1. Tạo `server/src/services/rbacService.ts`:
   - **Bootstrap 2 pha (`ensureBootstrapRbac({ repos, envLoginUser })`):**
     - *Pha 1 (Invariant — luôn chạy idempotent):* đảm bảo nhóm hệ thống `super_admin` (`is_system = 1`) luôn tồn tại và có đủ 17/17 `ALL_PERMISSIONS`.
     - *Pha 2 (One-time — chỉ chạy DUY NHẤT 1 lần khi chưa có dấu `'rbac_bootstrap_v1'` trong `gksk_schema_migrations`):* seed 4 nhóm mẫu (`staff_all`, `gksk_staff`, `cslt_staff`, `viewer`) và gán nhóm `super_admin` cho các tài khoản đang tồn tại trong `dbo.gksk_users` thuộc tập `['admin', 'thangnh', 'kienvd', envLoginUser]`, sau đó gọi `roles.markMigrationApplied('rbac_bootstrap_v1')`. **Tuyệt đối không tự gán nhóm cho các tài khoản nhân viên thường khác** (giữ nguyên 0 quyền theo Q3); khi đã có marker `'rbac_bootstrap_v1'`, khởi động lại sẽ không tạo lại role mẫu đã xóa và không cấp lại `super_admin` cho user đã bị gỡ hoặc mới tạo tên trùng `thangnh`/`kienvd`.
   - **Khởi tạo an toàn cho cả `index.ts` lẫn `createApp()` đồng bộ & E2E `resetAll()`:**
     - `server/src/index.ts` gọi `await ensureBootstrapRbac(...)` **SAU** khi đã seed tài khoản `.env` vào `dbo.gksk_users` (cả nhánh MSSQL lẫn `GKSK_USE_IN_MEMORY_DB=1`).
     - `createApp()` là hàm đồng bộ nên **không** `await` trong `createApp()`; thay vào đó `rbacService` có cơ chế **lazy single-flight `ensureReady()`** tự chạy bootstrap khi request đầu tiên tới (và kiểm tra marker trong repo — khi `tests/e2e/dev-mock-server.ts` gọi `repos.resetAll()`, marker bị xóa nên `rbacService` tự re-bootstrap sạch ở request kế tiếp; đồng thời gọi `rbacService.invalidateCache()` trên `/__e2e/reset`).
   - **Cache Realtime có TTL (`getUserAuthContext(username)`):**
     - Cache RAM theo `username` với **TTL 30 giây** (cho phép inject `cacheTtlMs` & `now` để test; trên `in-memory` mặc định kiểm tra nhanh hoặc xóa khi invalidate), tự `invalidateAll()` ngay khi API sửa/xóa role hoặc sửa quyền/trạng thái user, và **`invalidateUser(username)` / bypass cache ngay khi `POST /api/auth/login`** để CLI `--super-admin` có hiệu lực tức thì khi đăng nhập lại (hoặc tối đa 30s với phiên đang mở).
     - Nếu `username` trùng `envLoginUser` (tài khoản dự phòng `.env`, không phân biệt hoa/thường) → **luôn** trả ngữ cảnh `super_admin` (17/17 quyền) dù DB chưa có dòng hay đã có dòng 0 nhóm (`isActive` lấy từ dòng DB nếu có, mặc định `true`) — xem `ARCHITECTURE.md §4.2`.
   - **Thực thi đầy đủ Anti-Lockout & Luật chống leo thang đối xứng:**
     - **Anti-Lockout:** cấm tự khóa (`400 CANNOT_DISABLE_SELF`), cấm tự tước `users.manage`/`roles.manage` (`400 CANNOT_REVOKE_OWN_ADMIN`), cấm khóa hoặc gỡ nhóm `super_admin` trên tài khoản `super_admin` hoạt động cuối cùng (`400 LAST_SUPER_ADMIN_PROTECTED`), cấm xóa/sửa mã/sửa quyền nhóm `super_admin` (`400 SYSTEM_ROLE_IMMUTABLE`), cấm gắn ghi đè `allow`/`deny` trên tài khoản thuộc `super_admin` (`400 SUPER_ADMIN_OVERRIDES_NOT_ALLOWED`).
     - **Luật chống leo thang đối xứng (`403 PRIVILEGE_ESCALATION_DENIED`):**
       - Áp dụng cho **MỌI thao tác ghi User** (gồm **`POST /api/users` upsert**, `PATCH /:id/password`, `PATCH /:id/status`, `PUT /:id/permissions`): Admin phụ (không phải `super_admin`) chỉ được tác động khi target **không phải `super_admin`**, **tập quyền hiệu lực của target TRƯỚC khi sửa ⊆ tập quyền của actor**, **tập quyền hiệu lực của target SAU khi sửa ⊆ tập quyền của actor** (chặn triệt để cả chiếm tài khoản qua upsert lẫn gỡ `deny` hồi sinh quyền!), và không được gán nhóm `super_admin` hay nhóm chứa quyền vượt actor.
       - Áp dụng cho **MỌI thao tác ghi Role** (`POST/PUT/DELETE /api/roles`): Admin phụ chỉ được tạo/sửa/xóa role khi **tập quyền của role CẢ TRƯỚC LẪN SAU khi sửa đều ⊆ tập quyền của actor**.
2. Cập nhật `server/src/middleware/requireAuth.ts`:
   - Gỡ bỏ `SYSTEM_ADMIN_USERNAMES`, `isSystemAdminUsername` và `createRequireSystemAdminMiddleware`.
   - Bổ sung `createRequirePermissionMiddleware(rbacService, permission)` & `createRequireAnyPermissionMiddleware(rbacService, permissions[])`: kiểm tra Realtime `isActive === true` (nếu user vừa bị khóa → thu hồi phiên + revoke CSLT best-effort + trả `401 ACCOUNT_DISABLED`) và kiểm tra quyền hiệu lực (thiếu → `403 FORBIDDEN_PERMISSION` kèm thông báo tiếng Việt rõ quyền thiếu và trường `requiredPermission`).
3. Tạo `server/src/routes/roles.ts`:
   - Gắn middleware **trực tiếp trên từng route handler** (KHÔNG dùng `router.use`): `GET /api/roles` (`requireAnyPermission(['roles.manage', 'users.manage'])`), `POST /api/roles`, `PUT /api/roles/:id`, `DELETE /api/roles/:id` (`requirePermission('roles.manage')`), thực thi luật chống leo thang đối xứng & khóa nhóm `super_admin`.
4. Cập nhật `server/src/routes/users.ts`:
   - Gắn `requirePermission('users.manage')` **trên từng route handler**; `GET /api/users` trả kèm `roles[]`, `overrideCount`, `isSuperAdmin`.
   - `POST /api/users` (upsert): nhận thêm `roleIds?: number[]`; khi **tạo mới** mà không truyền `roleIds` → gán `[]` (0 quyền); khi **cập nhật user đã tồn tại** mà không truyền `roleIds` (`roleIds === undefined`) → **giữ nguyên danh sách nhóm hiện tại**; kiểm tra chống leo thang đối xứng & anti-lockout **trước khi ghi DB**.
   - Áp dụng chống leo thang đối xứng & anti-lockout cho `PATCH /:id/status` và `PATCH /:id/password`.
   - Thêm `GET /api/users/:id/permissions` và `PUT /api/users/:id/permissions` (`{ roleIds, overrides }`) trả về `{ user, roles, overrides, effectivePermissions, isSuperAdmin }`.
5. Cập nhật `server/src/routes/auth.ts`:
   - `POST /api/auth/login` xóa/bypass cache quyền của user vừa login rồi trả `{ authenticated: true, user: { username }, isSystemAdmin, isSuperAdmin, roles, permissions, expiresAt }`.
   - **`GET /api/auth/me` và `POST /api/auth/change-password` bắt buộc kiểm tra `isActive` Realtime qua `rbacService`**: nếu tài khoản vừa bị khóa (`isActive === false`) → thu hồi phiên, revoke phiên CSLT (best-effort), xóa cookie và trả `401 ACCOUNT_DISABLED`. `GET /api/config` **giữ nguyên đúng 4 khóa**.
6. Cập nhật `server/src/routes/{import,certificates,send,cslt,system}.ts`, `server/src/app.ts`, `server/src/index.ts` và `tests/e2e/dev-mock-server.ts`:
   - Bỏ `adminOnlyApi`; gắn `requirePermission(...)` **trực tiếp trên từng route handler** (tuyệt đối không dùng `router.use(requirePermission(...))` trên router không có prefix!) theo đúng bảng ánh xạ 17 mã quyền ở `ARCHITECTURE.md §4`.
   - Đảm bảo `server/src/index.ts` chạy `await ensureBootstrapRbac(...)` **sau** khi seed tài khoản `.env`; cập nhật `tests/e2e/dev-mock-server.ts` `/__e2e/reset` gọi thêm xóa cache RBAC sau `repos.resetAll()`.
7. Cập nhật đồng bộ test backend (`server/src/routes/auth.test.ts`, `cslt.test.ts`, `certificates.test.ts`, `import.test.ts`, viết mới `server/src/routes/rbac.test.ts` theo `TEST-PLAN.md §9.2`):
   - Bao phủ đủ: 100% route `401`/`403 CSRF`/`403 FORBIDDEN_PERMISSION`, Realtime khóa tài khoản ở cả `/auth/me` & `/auth/change-password`, cache TTL 30s + login bypass, one-time `rbac_bootstrap_v1` (không tái tạo role đã xóa / không tự cấp lại `super_admin`), cấm override trên `super_admin`, Anti-Lockout & luật chống leo thang đối xứng (gồm upsert `POST /api/users`, giữ nguyên nhóm khi upsert thiếu `roleIds`, gỡ `deny`, sửa/xóa role), và `cslt.test.ts` gán `cslt_staff` cho `staff_cslt`.

📦 `server/src/services/rbacService.ts`, `server/src/routes/roles.ts`, cập nhật `server/src/middleware/requireAuth.ts`, `server/src/routes/{auth,users,system,import,certificates,send,cslt}.ts`, `server/src/app.ts`, `server/src/index.ts`, `server/src/routes/rbac.test.ts` & test routes liên quan.
🧪 Integration tests Supertest toàn diện (≥ 25 ca RBAC mới + 100% bộ test cũ xanh không `skip`/`only`), xác nhận `GET /api/config` giữ nguyên 4 khóa và 0 rò rỉ mật khẩu/PII trong log.
📸 **Bằng chứng bàn giao (`docs/evidence/RBAC-S2/`):** `scripts/verify-RBAC-S2.ts` quét 100% route Express + chạy kịch bản ma trận 17 quyền, Realtime revoke, Anti-Lockout & Anti-Escalation → ghi biên bản `verify-output.txt`.
🚦 ☐ Không còn hardcode `SYSTEM_ADMIN_USERNAMES` ở middleware/routes ☐ 100% route được bảo vệ đúng 17 mã quyền (`403 FORBIDDEN_PERMISSION`) ☐ Realtime khóa/tước quyền có hiệu lực ngay ☐ Anti-Lockout & Strict Anti-Escalation vượt qua đủ ca âm ☐ `GET /api/config` giữ đúng 4 khóa ☐ `lint && typecheck && test` xanh.

---

## RBAC-S3 — Frontend Quản lý Nhóm quyền & Phân quyền User (`SystemAdminModal`), Ẩn UI theo Quyền & E2E trên `dev:mock`

**Mục tiêu:** bỏ hoàn toàn hardcode `isSystemAdminUsername` ở frontend, áp dụng ẩn UI sạch gọn theo đúng 17 mã quyền trên cả 2 phân hệ + Modal Hệ thống, xây dựng giao diện Quản trị Nhóm quyền & Phân quyền chi tiết từng User ngay trong `SystemAdminModal`, và nghiệm thu toàn trình trên `dev:mock`.

**Việc làm:**
1. Tầng API & Context quyền (`client/src/api/{auth,users,roles,index}.ts`):
   - Gỡ bỏ `SYSTEM_ADMIN_USERNAMES` và `isSystemAdminUsername` ở `client/src/api/auth.ts`.
   - Cập nhật `AuthSessionResponse` lưu `isSystemAdmin`, `isSuperAdmin`, `roles`, `permissions` (dùng `hasPermission` / `hasAnyPermission` từ `@gksk/shared`).
   - Tạo `client/src/api/roles.ts` (`listRoles`, `createRole`, `updateRole`, `deleteRole`) và bổ sung `getUserPermissions`, `updateUserPermissions`, `roleIds` vào `client/src/api/users.ts`.
2. Điều hướng & Ẩn trang theo quyền (`client/src/App.tsx`, `client/src/pages/NoPermissionPage.tsx`):
   - Topbar chỉ hiển thị các link mà user có quyền: `Danh sách & Đối soát` (`gksk.view`), `Import Excel` (`gksk.import`), `Lưu trú (CSLT)` (`cslt.view`).
   - Nút góc phải hiện `⚙️ Hệ thống & Tài khoản` khi user có ≥ 1 quyền trong 5 quyền quản trị, ngược lại hiện `🔑 Đổi mật khẩu`.
   - Truy cập URL không có quyền tự redirect về trang đầu tiên được phép vào; nếu user chưa có quyền xem phân hệ nào (`0` quyền xem) → hiển thị `NoPermissionPage.tsx` thân thiện (thông báo liên hệ Quản trị viên, vẫn cho Đổi mật khẩu & Đăng xuất).
   - Cung cấp callback refresh phiên (`GET /api/auth/me`) khi Admin tự cập nhật cấu hình quyền để UI phản ánh tức thì.
3. Ẩn nút thao tác theo quyền bên trong từng phân hệ (không dùng `alert()`/`confirm()`):
   - `ListPage.tsx`, `CertificateDetailDrawer.tsx` & `XmlPreview.tsx`: ẩn nút Xuất Excel đối soát / Tải XML lẻ / Tải ZIP khi thiếu `gksk.export` *(riêng Tab 2 Xem trước XML trong Drawer vẫn cho user có `gksk.view` xem & sao chép XML, chỉ ẩn nút Tải `<SO>.xml`)*; ẩn nút Đẩy cổng / Gửi hàng loạt / Tra lại trạng thái khi thiếu `gksk.send`; ẩn nút Xóa khi thiếu `gksk.delete`.
   - `CsltPage.tsx` & `CsltCaseDrawer.tsx`: ẩn nút Kéo HIS / Import Excel khi thiếu `cslt.sync`; ẩn nút Đặt ngày đi hàng loạt & form Sửa nhanh trong Drawer (chuyển chỉ đọc) khi thiếu `cslt.edit`; ẩn nút Đẩy cổng / `TS` / `GH` khi thiếu `cslt.submit`; ẩn khung Xác nhận thủ công khi thiếu `cslt.manual_confirm`; ẩn 2 nút Xuất Excel khi thiếu `cslt.export`; ẩn nút Xóa khi thiếu `cslt.delete`.
4. Mở rộng `client/src/components/SystemAdminModal.tsx` & tạo `client/src/components/rbac/{PermissionMatrix,RolesAdminTab,UserPermissionsModal}.tsx`:
   - Mở rộng chiều rộng modal hợp lý (`.system-admin-modal` rộng hơn trên desktop, responsive trên màn hình nhỏ).
   - Tab `🔌 Kiểm tra kết nối SYT & DB` chỉ hiện khi có ≥ 1 quyền `system.*`; bên trong ẩn/hiện độc lập từng khối theo `system.check_connection`, `system.config_gksk`, `system.config_cslt`.
   - Tab `👥 Quản trị người dùng` (`users.manage`): cho chọn nhóm quyền (`roleIds`) ngay khi tạo user; hiển thị badge các nhóm quyền & số ghi đè của từng dòng; thêm nút **`🛡️ Phân quyền`** mở `UserPermissionsModal` cho phép chọn nhiều nhóm + chỉnh ghi đè 3 trạng thái (*Theo nhóm* / *Cho phép — Allow* / *Chặn — Deny*) cho từng quyền trong 17 quyền + xem trước **Quyền hiệu lực cuối cùng** theo thời gian thực (**khóa/ẩn phần ghi đè kèm ghi chú khi user thuộc `super_admin`**, và khóa thao tác với `super_admin` hoặc user có quyền cao hơn nếu người đang đăng nhập không phải `super_admin`).
   - Thêm tab thứ 4 **`🛡️ Nhóm quyền`** (`roles.manage` → `RolesAdminTab.tsx`): danh sách nhóm (kèm badge `Hệ thống` cho `super_admin` và số thành viên), tạo/sửa/xóa nhóm với `PermissionMatrix` 3 khối rõ ràng (GKSK / CSLT / Hệ thống & Quản trị).
5. Cập nhật component tests (`client/src/App.test.tsx`, `ListPage.test.tsx`, `CsltPage.test.tsx`, viết mới `client/src/components/rbac/RbacAdmin.test.tsx`) và cập nhật `scripts/verify-CSLT-S7.mjs` (gán nhóm `cslt_staff` cho `staff_cslt` để không hồi quy).
6. Kiểm thử thực tế trên `npm run dev:mock` bằng Playwright / Browser Subagent & chụp bộ ảnh bằng chứng tại `docs/evidence/RBAC-S3/`:
   - `01-roles-admin-tab.png`: Tab Quản trị Nhóm quyền hiển thị 5 nhóm mặc định + ma trận 17 quyền 3 khối.
   - `02-create-custom-role.png`: Tạo nhóm tùy chỉnh mới và lưu thành công.
   - `03-users-list-with-roles.png`: Tab Quản trị người dùng hiển thị cột Nhóm quyền, Ghi đè và nút Phân quyền.
   - `04-user-permissions-override.png`: Hộp thoại Phân quyền chi tiết từng User có chọn nhiều Nhóm + ghi đè Allow/Deny + xem trước Quyền hiệu lực.
   - `05-restricted-staff-gksk-view-only.png`: Đăng nhập user chỉ có `gksk.view` — topbar ẩn `Import Excel` & `Lưu trú (CSLT)`, ẩn nút Đẩy cổng/Xuất/Xóa, trong Drawer Tab 2 vẫn xem được XML nhưng ẩn nút Tải `.xml`, nút góc phải chỉ còn `🔑 Đổi mật khẩu`.
   - `06-no-permission-user-page.png`: Đăng nhập user mới (0 quyền) hiển thị màn hình "Tài khoản chưa được phân quyền" sạch đẹp, vẫn đổi mật khẩu & đăng xuất được.
   - `07-sub-admin-anti-escalation.png`: Đăng nhập Admin phụ (chỉ có `users.manage`) — chỉ thấy tab Quản trị người dùng & Đổi mật khẩu, không thấy Cấu hình nóng/Nhóm quyền và không sửa được tài khoản `super_admin`.
7. **Cập nhật tài liệu người dùng cuối `docs/USER-GUIDE.md`** lên v1.3: thay bỏ mục nhắc cứng 3 tài khoản quản trị (`admin`, `thangnh`, `kienvd`), bổ sung hướng dẫn Quản trị Nhóm quyền & Phân quyền User kèm nhúng ảnh chụp thực tế từ `docs/evidence/RBAC-S3/`.

📦 `client/src/api/{auth,users,roles,index}.ts`, `client/src/pages/NoPermissionPage.tsx`, `client/src/components/rbac/*`, cập nhật `client/src/App.tsx`, `client/src/App.css`, `client/src/components/SystemAdminModal.tsx`, `client/src/pages/{ListPage,CsltPage}.tsx`, `client/src/components/{CertificateDetailDrawer,XmlPreview,cslt/CsltCaseDrawer}.tsx`, `docs/USER-GUIDE.md`, tests & `scripts/verify-RBAC-S3.mjs`.
🧪 `npm run lint && npm run typecheck && npm test && npm run build && npm run test:e2e` xanh 100%, 0 test `skip`/`only`, 0 hồi quy GKSK & CSLT.
📸 **Bằng chứng bàn giao (`docs/evidence/RBAC-S3/`):** `scripts/verify-RBAC-S3.mjs`, `verify-output.txt` và đủ 7 ảnh chụp màn hình thực tế `01`..`07` (0 lỗi console, 0 lộ bí mật, 100% dữ liệu giả `TEST*`).
🚦 ☐ Không còn `isSystemAdminUsername` hardcode ở client ☐ Ẩn sạch menu/tab/khung cấu hình/nút thao tác theo 17 quyền ☐ Giao diện Quản lý Nhóm & Phân quyền User (nhiều nhóm + Allow/Deny + preview hiệu lực) hoạt động trọn vẹn ☐ Đủ 7 ảnh chụp thực tế tại `docs/evidence/RBAC-S3/` ☐ `lint && typecheck && test && build && test:e2e` xanh 100%.

---

## Phụ lục — Quy tắc khi một bước thất bại

1. Test đỏ hoặc script verify lỗi → sửa tới xanh; **không** `skip`, `.only`, hạ ngưỡng, hay sửa test cho vừa code mà không nêu lý do ở CHANGELOG.
2. Bước tốn hơn dự kiến → **chia nhỏ thêm** (S7a, S7b…) và ghi vào CHANGELOG; không dồn việc sang bước sau.
3. Phát hiện bước trước sai → quay lại sửa **ở bước đó**, chạy lại cổng và script verify của nó, cập nhật lại `docs/evidence/S<n>/`, ghi CHANGELOG "Sửa S<n>".
4. Tài liệu thiếu/mâu thuẫn → `OPEN-QUESTIONS.md` + hỏi người dùng.
