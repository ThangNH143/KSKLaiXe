# AGENTS.md — Quy tắc bắt buộc cho dự án GKSKLaiXe

> File này được Antigravity tự động nạp vào mọi phiên làm việc trong `g:\KSKLaiXe`.
> Trước khi viết bất kỳ dòng code nào, Agent **bắt buộc** đọc `project_context.md`, `CHANGELOG.md` (để biết bước hiện tại) và `docs/IMPLEMENTATION-PLAN.md`.

## 1. Phạm vi & Kiến trúc cốt lõi (v1.3 — 2 Phân hệ độc lập + Phân quyền RBAC)

- **Phân hệ 1 — GKSK Lái xe (Sở Y tế Đồng Nai)**:
  - **Chỉ làm**: **Import Excel → Kiểm tra & Đối soát → Xuất XML (`.xml` lẻ & `.zip` hàng loạt) → Đẩy cổng Sở Y tế Đồng Nai (`POST /api/platform/gksk-lai-xe/push`) → Xuất Excel đối soát**.
  - **TUYỆT ĐỐI KHÔNG LÀM** màn hình nhập liệu hoặc form chỉnh sửa giấy GKSK trực tiếp trên web (`EntryPage`, `CertificateForm`, `react-hook-form`). Mọi chỉnh sửa dữ liệu lỗi của GKSK đều thực hiện trên file Excel (hoặc file Excel đối soát 29 cột) rồi Import đè lại theo mã `SO`.
  - **Lưu 100% quân số có mã `SO` để đối soát**: Khi commit Import Excel, lưu cả dòng hợp lệ (`status = 'ready'`) lẫn dòng có lỗi dữ liệu chặn (`status = 'invalid'`, miễn là có `SO` ≤ 30 ký tự) vào DB. Khi Import lại file Excel trùng `SO`, tự động xử lý theo 4 chế độ đối chiếu (`new`, `overwrite_pending`, `accepted_unchanged`, `accepted_modified` — xem `docs/DATA-SPEC.md §5.2`).
- **Phân hệ 2 — Khai báo Lưu trú & Tạm trú (CSLT Bộ Công An v1.5 — `/cslt`, xem `docs/CSLT-SPEC.md`)**:
  - **Kéo HSBA từ API HIS/C# (`/api/baocaobv/soluutru`, hỗ trợ `khoa_id = 0 | null` toàn viện) hoặc Import Excel → Đối chiếu "tránh lấy lại" & Lưu bền vững vào MSSQL (`gksk_cslt_*`) → Tìm kiếm/Đối soát trên phần mềm → Đẩy cổng CSLT 13 API (Khai báo API 4/5, Trả sớm `TS` & Gia hạn `GH` API 12/13 theo phiên OAuth2 từng user) → Xuất Excel mẫu Cổng BCA (19/12 cột) & Xuất Excel Đối soát**.
  - Riêng phân hệ Lưu trú (CSLT) được phép **chỉnh sửa nhanh trong Drawer chi tiết** chỉ đối với các HSBA chưa đẩy thành công (`invalid | unsent | failed`), đặt ngày đi dự kiến hàng loạt (`manual_edited = true`), và xác nhận thủ công đã có trên cổng (`manual_confirm` có ghi audit). **`TS`/`GH` CHỈ cho phép khi `status ∈ {'sent', 'extended'}`.**
  - **Cô lập thông tin**: Tuyệt đối không gửi `SoBenhAn` / `PortalStatus` lên cổng BCA và không ghi vào file Excel mẫu Cổng BCA (`tblt_vn_import_*.xlsx` / `tblt_nn_import_*.xlsx`).

## 2. Quy trình thực thi 1 Bước / 1 Lần & Cấm báo cáo suông

Kích hoạt skill `gksk-step-runner` mỗi khi thực hiện một bước `S<n>`, `CSLT-S<n>` hoặc `RBAC-S<n>` trong `docs/IMPLEMENTATION-PLAN.md`:
1. **Một bước một lần**: Chỉ làm đúng bước kế tiếp được ghi trong `CHANGELOG.md`. Không gộp bước, không làm nhảy cóc.
2. **Cổng kiểm thử bắt buộc**:
   - `npm run lint && npm run typecheck && npm test` phải xanh 100% (0 test bị `skip` hoặc `only`).
   - Viết và chạy script kiểm chứng độc lập `scripts/verify-<STEP>.ts` (hoặc `.mjs`) để sinh bằng chứng thực tế vào `docs/evidence/<STEP>/`.
3. **Bằng chứng bàn giao bắt buộc (`docs/evidence/<STEP>/`)**:
   - **Bước Backend / Nghiệp vụ (`S1`–`S12`, `CSLT-S1`–`CSLT-S5`, `RBAC-S1`–`RBAC-S2`)**: Sinh file mẫu thực tế (`.xml`, `.json`, `.xlsx`, `.zip`, biên bản `.md`/`.txt`) lưu vào `docs/evidence/<STEP>/` để người dùng bấm mở kiểm tra trực tiếp.
   - **Bước có Giao diện / Web (`S0`, `S13`–`S19`, `CSLT-S6`, `CSLT-S7`, `RBAC-S3`)**: Khởi chạy ứng dụng thật (`npm run dev` / `npm run dev:mock`), dùng trình duyệt (Browser Subagent / Playwright) thao tác và **chụp ảnh màn hình thực tế (`docs/evidence/<STEP>/*.png`)** cho từng màn hình/trạng thái theo yêu cầu của bước đó.
4. **Mẫu Báo cáo bàn giao 5 mục bắt buộc** (TUYỆT ĐỐI CẤM chỉ báo cáo "Đã hoàn thành bước S<n>"):
   - **1. 📦 Đầu ra mã nguồn & file đã tạo/sửa** (kèm link clickable `file:///...`).
   - **2. 🛠️ Script kiểm chứng & Kết quả chạy thực tế** (lệnh + đầu ra + link `docs/evidence/S<n>/...`).
   - **3. 📸 Bằng chứng trực quan** (hiển thị/dẫn link ảnh chụp màn hình `docs/evidence/S<n>/*.png` hoặc link file `.xml`, `.xlsx`, `.zip` mẫu đã sinh ra).
   - **4. 🧪 Kết quả bộ Test tự động** (`lint`, `typecheck`, `test`).
   - **5. 🚦 Bảng đối chiếu Điều kiện qua cổng** (`☑` từng mục kèm bằng chứng).

## 3. An toàn Cơ sở dữ liệu MSSQL (`gksk_*`)

- Ứng dụng kết nối **MSSQL** trên server hiện tại qua gói `mssql`.
- **100% tên bảng phải có tiền tố `gksk_`** (12 bảng): `gksk_schema_migrations`, `gksk_import_batches`, `gksk_certificates`, `gksk_submissions`, `gksk_users`, `gksk_cslt_batches`, `gksk_cslt_cases`, `gksk_cslt_submissions`, `gksk_roles`, `gksk_role_permissions`, `gksk_user_roles`, `gksk_user_permissions`.
- **CẤM** chạy `DROP TABLE`, `TRUNCATE`, hoặc `DELETE` không có `WHERE` trên MSSQL.
- **100% truy vấn SQL phải dùng tham số** qua `request.input('param', sql.Type, value)`. Tuyệt đối cấm ghép chuỗi SQL.
- **`npm test` mặc định chỉ chạy trên `InMemoryRepositories`** (qua `DbRepositories` interface) để tuyệt đối không đụng vào MSSQL đang vận hành.

## 4. Những bẫy nghiệp vụ & bảo mật không được phép sai

Kích hoạt skill `gksk-protocol-guard` khi làm việc với XML, `msg_id`, chữ ký gói tin, retry hoặc Excel (`S2`–`S7`, `S9`–`S11`):
- **HTTP 200 không đồng nghĩa thành công**: Giấy bị từ chối vẫn trả HTTP 200 với `header.res_code = "PS_SYNC_SUCCESS"`. Phải đọc `data.status` (`accepted` | `rejected`).
- **Retry lỗi mạng giữ nguyên `msg_id`**: Timeout / 5xx / 429 phải gọi `GET .../status?msg_id=<msg_id>` trước rồi mới gửi lại với **cùng `msg_id`, `send_datetime`, `data`, `signature`**.
- **`msg_id` theo giờ Việt Nam (`UTC+7`)**: `sender_id + YYMMDD (UTC+7) + uuidV4SansDash`.
- **Thứ tự 8 khóa `header`** khi `JSON.stringify(header)` và chữ ký `SHA256_UPPER(headerJson) + "." + SHA256_UPPER(data.trim())` phải khớp từng ký tự với Golden Vector ở `docs/API-CONTRACT.md §5`.
- **25 thẻ XML theo thứ tự bảng BHXH**: Gốc `<root>`, bắt đầu `SO`, `NGAYKHAM`, `HOTEN`, `GIOITINHVAL`... kết thúc `STATE`. Không BOM, không `DOCTYPE`, không comment, xuất đủ thẻ rỗng `<TAG></TAG>`.
- **Không log PII & Bí mật**: Không bao giờ log họ tên, CCCD/hộ chiếu, nồng độ cồn, ma túy, lý do, tình trạng bệnh, `data` Base64, token CSYT, `AccessToken`/`RefreshToken` CSLT, `CSLT_BASIC_AUTH_*`, `HIS_API_KEY`, mật khẩu app hay mật khẩu MSSQL. Bảng danh sách đối soát GKSK trên UI không được trả/hiển thị 4 trường nhạy cảm (`NONGDOCON`, `MATUY`, `LYDO`, `TINHTRANGBENH` — chỉ hiển thị trong Drawer chi tiết 1 giấy).
- **Bẫy giao thức Cổng CSLT Bộ Công An (`docs/CSLT-SPEC.md §5`)**: API 4 dùng `soHoChieu` nhưng API 13 dùng **`soHc`**; mã giới tính số từ HIS `/api/baocaobv/soluutru` theo chuẩn BHXH (`0 = Nam`, `1 = Nữ`, **khác** `BVLK_Report`); kiểm tra đồng thời `res.ok` và `String(body.code) === "200"`; tách riêng 2 khóa Basic Auth cho API 1 (`CSLT_BASIC_AUTH_TOKEN`) và API 2/3 (`CSLT_BASIC_AUTH_REFRESH`); **cấm log full URL / query string** của API 2 & 3 (chứa token); chia lô `batchSize=50` + tự tách gửi lẻ khi gặp lỗi nghiệp vụ `400` (`fallbackSingleOn400`), nhưng **tuyệt đối không tự retry/tách lẻ khi timeout hoặc `5xx`**; **`CSLT_ENV=demo` chặn cứng gửi dữ liệu thật** (chỉ nhận `TESTBA*`/`TEST*`); banner & hộp xác nhận production trên `/cslt` phụ thuộc độc lập vào **`CSLT_ENV`**.
- **Bẫy phân quyền RBAC (`docs/ARCHITECTURE.md §4, §4.1, §5, §7`)**: Không hardcode danh sách admin (`admin`, `thangnh`, `kienvd`) ở middleware/UI (chỉ dùng duy nhất 1 lần trong one-time bootstrap đánh dấu `rbac_bootstrap_v1` ở `gksk_schema_migrations`). Gắn `requirePermission(...)` **theo từng route handler cụ thể** (cấm dùng `router.use(requirePermission(...))` trên router không có prefix); thiếu quyền trả thống nhất `403 FORBIDDEN_PERMISSION`; kiểm tra `isActive` Realtime (TTL 30s + invalidate tức thì + bypass khi login) ở cả mọi route nghiệp vụ lẫn `GET /api/auth/me` và `POST /api/auth/change-password` (`401 ACCOUNT_DISABLED`). Tài khoản `super_admin` luôn có đủ 17/17 quyền và cấm gắn ghi đè (`400 SUPER_ADMIN_OVERRIDES_NOT_ALLOWED`); tài khoản `.env` (`APP_LOGIN_USER`) luôn là `super_admin` ngầm định kể cả khi DB có dòng 0 nhóm; quyền `*.view` là điều kiện của mọi quyền cùng phân hệ (`400 PERMISSION_DEPENDENCY_VIOLATION`); chi tiết bổ sung tại `docs/ARCHITECTURE.md §4.2`. Áp dụng **luật chống leo thang đối xứng** cho MỌI thao tác ghi User (gồm cả `POST /api/users` upsert) và Role: tập quyền trước và sau sửa đều phải ⊆ tập quyền người sửa.
- **Chỉ dùng dữ liệu giả khi kiểm thử**: `SO` bắt đầu bằng `TEST.`, `SoBenhAn` bắt đầu bằng `TESTBA`, `HOTEN` bắt đầu bằng `TEST`, `SOCMND_PASSPORT` dùng `TESTGKSK01...` (vì số CCCD 12 số hoặc CMND 9 số thật sẽ tạo người mới trên Hệ thống Sở).
