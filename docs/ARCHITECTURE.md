# ARCHITECTURE.md — Kiến trúc GKSKLaiXe

## 1. Sơ đồ tổng thể (2 Phân hệ độc lập)

```
 Trình duyệt (React/Vite)                 Server (Node/Express)                       Hệ thống Ngoài
 ┌──────────────────────────┐  cookie     ┌─────────────────────────────────┐  HTTPS  ┌──────────────────┐
 │ Phân hệ 1: KSK Lái xe    │ ──────────► │ routes → services → repo(DB)    │ ──────► │ Cổng Sở Y tế ĐN  │
 │  • Danh sách & Đối soát  │ ◄────────── │        ├─► gkskClient (Sở Y tế) │ ◄────── │  /api/platform/..│
 │  • Modal Import Excel    │  JSON/File  │        ├─► hisClient (HIS / C#) │ ──────► ├──────────────────┤
 ├──────────────────────────┤             │        └─► csltClient + RAM     │  HTTP/S │ API HIS / C#     │
 │ Phân hệ 2: Lưu trú CSLT  │ ──────────► │            SessionStore (13 API)│ ──────► │ /api/baocaobv/.. │
 │  • Tìm kiếm HSBA đã lưu  │ ◄────────── └─────────────────────────────────┘ ◄────── ├──────────────────┤
 │  • Kéo HIS / Excel       │             MSSQL (12 bảng tiền tố gksk_*)              │ Cổng CSLT BCA    │
 │  • Đẩy BCA / TS / GH     │             (không lộ token/secret ra client)           │ (Demo / Prod)    │
 └──────────────────────────┘                                                         └──────────────────┘
```
Khi chạy `npm run dev:mock`: launcher `scripts/dev-mock.mjs` (chạy thuần Node, tương thích Windows) tự động ghi đè các biến môi trường `GKSK_BASE_URL`, `HIS_API_SERVER_URL`, `CSLT_BASE_URL` về `http://127.0.0.1:4010`, đặt `GKSK_USE_IN_MEMORY_DB=1`, `APP_ENV=test`, `CSLT_ENV` mặc định `demo` (cho phép ghi đè `CSLT_ENV=production` khi chụp ảnh banner S6 mà vẫn trỏ loopback mock) và 2 khóa Basic Auth giả — đảm bảo cả `gkskClient`, `hisClient` và `csltClient` đều trỏ 100% vào **mock API** (`tools/mock-gksk-api`), tuyệt đối không chạm máy chủ thật dù `.env` đang cấu hình thật.
Khi chạy `npm test`: lớp `repo(DB)` dùng `InMemoryRepository` (tách qua Repository Interface) để kiểm thử nhanh và tuyệt đối không tác động lên MSSQL đang vận hành.

## 2. Cấu trúc thư mục

```
GKSK_LaiXe/
├─ project_context.md
├─ CHANGELOG.md
├─ package.json                 # workspaces + script gốc
├─ tsconfig.base.json
├─ .env.example   .gitignore   .editorconfig   eslint.config.js   .prettierrc
├─ docs/                        # tài liệu (file này, DATA-SPEC, API-CONTRACT, ...)
│  └─ reference/                # tài liệu gốc — CHỈ ĐỌC
├─ packages/
│  └─ shared/                   # dùng chung server + client (thuần TS, không phụ thuộc Node/DOM)
│     └─ src/
│        ├─ fields.ts normalize.ts validate.ts messages.ts types.ts index.ts
│        ├─ cslt/  types.ts  catalogs.ts  normalize.ts  validate.ts  index.ts
│        └─ rbac/  permissions.ts  resolver.ts  index.ts
├─ server/
│  ├─ assets/
│  │  └─ cslt-templates/  tblt_vn_import.xlsx  tblt_nn_import.xlsx
│  └─ src/
│     ├─ index.ts  app.ts  config.ts  logger.ts
│     ├─ gksk/      xml.ts  envelope.ts  signature.ts  client.ts  errors.ts  retry.ts
│     ├─ cslt/      hisClient.ts  csltClient.ts  csltSessionStore.ts  excelTemplate.ts
│     ├─ db/        connection.ts  migrations/*.sql  types.ts  mssqlRepo.ts  inMemoryRepo.ts
│     ├─ services/  certificateService.ts  sendService.ts  importService.ts  exportService.ts  jobService.ts
│     │             csltSyncService.ts  csltPortalService.ts  rbacService.ts
│     ├─ routes/    auth.ts  users.ts  roles.ts  system.ts  certificates.ts  import.ts  send.ts  cslt.ts  health.ts
│     └─ middleware/ requireAuth.ts  errorHandler.ts  rateLimit.ts
├─ client/
│  └─ src/
│     ├─ main.tsx  App.tsx  api/  (http.ts, auth.ts, users.ts, roles.ts, system.ts, certificates.ts, import.ts, send.ts, cslt.ts)
│     ├─ pages/    LoginPage.tsx  ListPage.tsx  CsltPage.tsx  NoPermissionPage.tsx
│     └─ components/
│        ├─ CertificateDetailDrawer.tsx  GkskImportModal.tsx  ReconcileSummary.tsx  IssueList.tsx  StatusBadge.tsx  XmlPreview.tsx  EnvBanner.tsx  SystemAdminModal.tsx
│        ├─ rbac/  RolesAdminTab.tsx  UserPermissionsModal.tsx  PermissionMatrix.tsx
│        └─ cslt/  CsltConnectionBar.tsx  CsltSyncModal.tsx  CsltCaseDrawer.tsx  CsltSubmitModal.tsx
├─ tools/
│  └─ mock-gksk-api/            # Express mock theo API-CONTRACT (S6)
└─ tests/
   ├─ fixtures/                 # excel, xml, json mẫu (xem TEST-PLAN)
   └─ e2e/
```

Quy tắc phụ thuộc (kiểm bằng lint, `eslint-plugin-boundaries` hoặc `no-restricted-imports`):
- `shared` **không import** từ `server`/`client`.
- `client` chỉ import `shared` (không import `server`).
- `routes` chỉ gọi `services`; `services` gọi `repo` (qua interface `DbRepositories`) + `gksk/*`; `gksk/*` không biết DB.

## 3. Module & trách nhiệm

| Module | Trách nhiệm | Hàm/Public API chính |
|---|---|---|
| `shared/fields.ts` | Bảng 25 trường (tag, nhãn, kiểu, bắt buộc, enum, nhạy cảm) — nguồn duy nhất | `FIELDS`, `FIELD_ORDER`, `SENSITIVE_TAGS` |
| `shared/normalize.ts` | Chuẩn hóa ô/giá trị (ngày serial, NFC, enum…) | `normalizeRecord(raw): GkskRecord` |
| `shared/validate.ts` | Luật kiểm tra mirror server + cảnh báo `LOCAL_*` | `validateRecord(rec, ctx): Issue[]`, `hasBlockingErrors(issues)` |
| `server/gksk/xml.ts` | Dựng XML | `buildGkskXml(rec): string`, `toBase64Utf8(xml)` |
| `server/gksk/envelope.ts` | Dựng `msg_id`, header, envelope | `newMsgId(senderId, now)`, `buildEnvelope(...)` |
| `server/gksk/signature.ts` | Chữ ký gói tin | `signEnvelope(header, data, privateKeyPem?)` |
| `server/gksk/client.ts` | HTTP tới API, cache token, parse phản hồi | `login()`, `push(envelope)`, `status(msgId)` |
| `server/gksk/retry.ts` | Chính sách retry theo API-CONTRACT §8 | `withRetry(...)` |
| `server/db/*` | Kết nối MSSQL (`mssql`), chạy migration `gksk_*`, cài đặt `MssqlRepositories` & `InMemoryRepositories` | `runMigrations(pool)`, `createRepositories(pool?)` |
| `server/services/importService.ts` | Tạo mẫu Excel, đọc Excel, đối chiếu trùng `SO` trong DB (ghi đè thông minh), lưu cả dòng `ready` và `invalid` (có `SO`) | `buildTemplate()`, `previewImport(buffer)`, `commitImport(payload)` |
| `server/services/exportService.ts` | Xuất file `<SO>.xml`, đóng gói `.zip` nhiều XML, xuất file `.xlsx` đối soát | `buildXmlZip(records)`, `buildReconcileExcel(items)` |
| `server/services/sendService.ts` | Máy trạng thái gửi 1 giấy | `sendCertificate(id)` |
| `server/services/jobService.ts` | Hàng đợi gửi hàng loạt GKSK (trong bộ nhớ) | `startBatch(ids)`, `getJob(id)` |
| `shared/cslt/*` | Danh mục Khoa/Phòng & 34 tỉnh (`GSO2_TO_MATT`), chuẩn hóa VN/NNN, hàm thuần pre-validate CSLT `UTC+7` & chống trùng lô | `normalizeCsltRow(...)`, `validateCsltBatch(...)` |
| `server/cslt/*` | HTTP client HIS/C#, HTTP client 13 API CSLT v1.5 (cache TTL API 6–11, batching + `fallbackSingleOn400`), kho phiên OAuth2 theo user trên RAM (Refresh Mutex + Auto Revoke), đọc/xuất 2 biểu mẫu Excel BCA & Đối soát | `fetchHisSoluutru(...)`, `executeCsltSubmission(...)`, `csltSessionStore`, `buildCsltBcaExcel(...)` |
| `server/services/csltSyncService.ts` | Kéo HSBA từ HIS / đọc Excel, đối chiếu 4 chế độ "tránh lấy lại" với DB (`new`, `existing_pending_*`, `already_sent`), lưu đợt & chỉnh sửa nhanh Drawer | `previewFromHis(...)`, `previewFromExcel(...)`, `commitSync(...)`, `updateCase(...)` |
| `server/services/csltPortalService.ts` | Điều phối gửi 2 bước (`dryRun` / gửi thật) cho Khai báo (`declare`), Trả sớm (`checkout`=`TS`), Gia hạn (`extend`=`GH`), khóa `409` chống gửi đúp, xác nhận thủ công | `submitCases(...)`, `manualConfirmCase(...)` |
| `shared/rbac/*` | Nguồn sự thật duy nhất cho 17 mã quyền chuẩn (`ALL_PERMISSIONS`), 5 nhóm mặc định (`DEFAULT_ROLE_SEEDS`), hàm thuần giải quyết quyền hiệu lực (`User Deny > User Allow > Role Grants`) | `ALL_PERMISSIONS`, `PERMISSION_GROUPS`, `resolveEffectivePermissions(...)`, `hasPermission(...)` |
| `server/services/rbacService.ts` | Nạp/lưu cache quyền Realtime (TTL 30s + xóa cache tức thì khi API sửa quyền/trạng thái + bypass/xóa cache user khi login), bootstrap 2 pha (invariant `super_admin` + one-time `rbac_bootstrap_v1`), thực thi chống tự khóa, chống mất `super_admin` cuối cùng & chống leo thang đối xứng trên mọi thao tác User/Role | `getUserAuthContext(...)`, `ensureBootstrapRbac(...)`, `assignUserAccess(...)`, `assertNoLockout(...)`, `assertNoPrivilegeEscalation(...)` |

## 4. Endpoint nội bộ (app ↔ trình duyệt)

Tất cả dưới `/api`, JSON, trừ các endpoint tải file (`.xml`, `.zip`, `.xlsx`). Mọi endpoint trừ `health`, `auth/*`, `config` yêu cầu phiên đăng nhập (S12). Lỗi trả dạng `{ "error": { "code": "...", "message": "..." } }`.

| Method | Path | Quyền yêu cầu | Mô tả |
|---|---|---|---|
| GET | `/api/health` | *(Công khai)* | `{ok:true}` |
| GET | `/api/config` | *(Công khai)* | `{ appEnv, facilityId, facilityName, baseUrlHost }` — **giữ nguyên đúng 4 trường**, không có bí mật/DB |
| POST · GET | `/api/auth/login` · `/api/auth/logout` · `/api/auth/me` · `/api/auth/change-password` | *(Đăng nhập / Cá nhân)* | Xác thực kết hợp `dbo.gksk_users` + dự phòng `.env`; `/login` (xóa/bypass cache quyền của user vừa login) & `/me` trả `{ authenticated, user: { username }, isSystemAdmin, isSuperAdmin, roles: [{ id, code, name }], permissions: PermissionCode[], expiresAt }` (`isSystemAdmin` tính động = có ≥ 1 quyền quản trị `system.*`/`users.manage`/`roles.manage`). **Cả `GET /api/auth/me` lẫn `POST /api/auth/change-password` bắt buộc kiểm tra `isActive` Realtime** (nếu tài khoản vừa bị khóa → thu hồi phiên + revoke CSLT best-effort + trả `401 ACCOUNT_DISABLED`). `POST /api/auth/change-password` luôn mở cho 100% user đang hoạt động |
| GET · POST | `/api/users` | `users.manage` | Danh sách tài khoản kèm danh sách nhóm quyền & số ghi đè (không trả `password_hash`) · Thêm mới hoặc cập nhật (upsert) tài khoản: hỗ trợ `roleIds?: number[]` (tạo mới chưa truyền → `[]` 0 quyền; **cập nhật user đã tồn tại mà không truyền `roleIds` → giữ nguyên nhóm hiện có**); **bắt buộc áp dụng luật chống leo thang đối xứng trên chính route upsert này** (Admin phụ không được đặt lại mật khẩu/cập nhật user có quyền vượt mình hay user `super_admin`) |
| PATCH | `/api/users/:id/password` · `/api/users/:id/status` | `users.manage` | Đặt lại mật khẩu · Khóa/Mở khóa tài khoản (chống tự khóa `CANNOT_DISABLE_SELF`, chống khóa `super_admin` cuối cùng `LAST_SUPER_ADMIN_PROTECTED`, luật chống leo thang đối xứng `PRIVILEGE_ESCALATION_DENIED`) |
| GET · PUT | `/api/users/:id/permissions` | `users.manage` | Xem & cập nhật danh sách `roleIds[]` + danh sách ghi đè `overrides: [{ permissionCode, effect: 'allow' \| 'deny' }]` kèm trả về `effectivePermissions[]`; **cấm gắn ghi đè trên user thuộc `super_admin` (`400 SUPER_ADMIN_OVERRIDES_NOT_ALLOWED`)**; thực thi đầy đủ anti-lockout & luật chống leo thang đối xứng (cả tập quyền trước lẫn sau sửa ⊆ tập quyền người sửa) |
| GET · POST · PUT · DELETE | `/api/roles` · `/api/roles/:id` | `roles.manage` *(riêng `GET /api/roles` mở cho cả `users.manage`)* | Quản trị nhóm quyền: xem danh sách kèm số thành viên & danh sách quyền · Tạo/sửa nhóm & danh sách quyền · Xóa nhóm (khóa cứng `super_admin` `is_system=1`; **luật chống leo thang đối xứng**: tập quyền của role cả trước lẫn sau sửa/xóa đều phải ⊆ tập quyền người sửa) |
| POST | `/api/system/check-connection` | `system.check_connection` | Chẩn đoán kết nối 2 bước: (1) Kiểm tra CSDL MSSQL (12 bảng `gksk_*`), (2) Kiểm tra xác thực tài khoản CSYT & quyền API GKSK (**không** trả về token/mật khẩu) |
| GET · PUT | `/api/system/gksk-config` | `system.config_gksk` | Xem tóm tắt cấu hình kết nối CSYT & cập nhật nóng RAM/file `.env` (hoặc `reload_env`) |
| GET · PUT | `/api/system/cslt-config` | `system.config_cslt` | Xem tóm tắt cấu hình HIS & CSLT cấp máy chủ & cập nhật nóng RAM/file `.env` (ép `https://` khi `production`, tự revoke phiên CSLT & xóa cache API 6–11 khi đổi env/URL/BasicAuth) |
| GET · POST | `/api/cslt/session` · `/api/cslt/session/login` · `/api/cslt/session/logout` | `cslt.view` | Xem thông tin môi trường CSLT (`csltEnv`, `csltBaseUrlHost`, `hisConfigured`, `csltConfigured`) & phiên OAuth2 CSLT cá nhân · Đăng nhập / Ngắt kết nối (API 3 Revoke) |
| POST | `/api/cslt/check-connection` | `cslt.view` | Kiểm tra kết nối 4 hạng mục: 3 bảng `gksk_cslt_*`, HIS/C#, Cổng BCA (API 10), phiên CSLT cá nhân & quyền `kbtt:create-3th` |
| GET | `/api/cslt/catalogs/:type` | `cslt.view` | Danh mục `departments` (32 mục) và 6 danh mục CSLT API 6–11 |
| POST | `/api/cslt/sync/his-preview` · `/api/cslt/sync/excel-preview` · `/api/cslt/sync/commit` | `cslt.sync` | Kéo HSBA từ API HIS (`khoaId = 0 \| null`) hoặc tải file Excel → Xem trước đối chiếu 4 chế độ → Lưu vào `gksk_cslt_*` |
| GET | `/api/cslt/batches` · `/api/cslt/cases` · `/api/cslt/cases/:id` | `cslt.view` | Danh sách đợt lấy, truy vấn phân trang HSBA kèm bộ đếm 6 tab, xem chi tiết + payload JSON + lịch sử gửi |
| PATCH · POST | `/api/cslt/cases/:id` · `/api/cslt/cases/bulk-expected-departure` | `cslt.edit` | Sửa nhanh HSBA (`invalid \| unsent \| failed`) & Đặt ngày đi dự kiến hàng loạt (`manual_edited = true`) |
| DELETE | `/api/cslt/cases/:id` | `cslt.delete` | Xóa cục bộ HSBA (`invalid \| unsent \| failed`; khóa `409 CSLT_CASE_LOCKED` nếu đã đẩy/`sending`) |
| POST | `/api/cslt/cases/:id/manual-confirm` | `cslt.manual_confirm` | Xác nhận thủ công HSBA đã có trên cổng BCA (ghi audit `manual-sync`) |
| POST | `/api/cslt/submit` | `cslt.submit` | Quy trình gửi 2 bước (`dryRun: true \| false`) cho `declare`, `checkout` (`TS`), `extend` (`GH`) |
| GET | `/api/cslt/export/bca-excel` · `/api/cslt/export/reconcile-excel` | `cslt.export` | Xuất Excel chuẩn mẫu Cổng BCA (`qt=291\|0`) & Xuất Excel Đối soát nội bộ |
| GET · POST | `/api/import/template` · `/api/import/excel` · `/api/import/commit` | `gksk.import` | Tải mẫu Excel GKSK · Xem trước đối chiếu `SO` · Lưu/ghi đè vào DB |
| GET | `/api/batches` · `/api/certificates` · `/api/certificates/:id` · `/api/certificates/:id/submissions` | `gksk.view` | Danh sách đợt import, danh sách đối soát 4 tab (ẩn 4 trường nhạy cảm), chi tiết chỉ đọc 25 trường + lịch sử gửi *(Tab 2 Drawer vẫn cho xem & sao chép XML chỉ đọc; chỉ ẩn nút tải `.xml`/`.zip`/Excel khi thiếu `gksk.export`)* |
| GET · POST | `/api/certificates/export-excel` · `/api/certificates/xml-zip` · `/api/certificates/:id/xml` | `gksk.export` | Xuất Excel đối soát 29 cột · Tải gói `.zip` XML · Tải lẻ `<SO>.xml` |
| DELETE | `/api/certificates/:id` | `gksk.delete` | Xóa cục bộ giấy GKSK khỏi DB |
| POST · GET | `/api/certificates/:id/send` · `/api/send` · `/api/jobs/:jobId` · `/api/submissions/:id/refresh` | `gksk.send` | Đẩy 1 giấy / hàng loạt lên Sở Y tế · Xem tiến độ job · Tra lại trạng thái theo `msg_id` |

> **Lưu ý 1 (Phân hệ 1 — GKSK):** Không có các endpoint `POST /api/certificates` (tạo tay) hay `PUT /api/certificates/:id` (sửa tay) trong giai đoạn v1 vì toàn bộ dữ liệu GKSK đi qua luồng Import Excel.
> **Lưu ý 2 (Phân quyền động RBAC — gắn theo từng route handler):** Thay vì dùng middleware `adminOnlyApi` hardcode `['admin', 'thangnh', 'kienvd']`, mọi endpoint nghiệp vụ & quản trị trong `protectedApi` đều được bảo vệ bằng middleware `requirePermission('<permission_code>')` (hoặc `requireAnyPermission([...])`) **gắn trực tiếp trên từng route handler** (TUYỆT ĐỐI không dùng `router.use(requirePermission(...))` trên router không có prefix vì sẽ chặn lây các router gắn phía sau). Thiếu quyền trả thống nhất **HTTP `403`** với mã **`FORBIDDEN_PERMISSION`** (kèm thông báo tiếng Việt rõ quyền thiếu và `requiredPermission`). Nếu tài khoản bị khóa (`isActive = false`) trong lúc đang đăng nhập, kiểm tra **Realtime** ở mọi route nghiệp vụ lẫn `GET /api/auth/me` và `POST /api/auth/change-password` sẽ thu hồi phiên & chặn ngay bằng **HTTP `401`** (`ACCOUNT_DISABLED`).
> **Lưu ý 3 (`GET /api/config`):** Giữ nguyên đúng 4 trường công khai `{ appEnv, facilityId, facilityName, baseUrlHost }` (khóa bởi `server/src/routes/auth.test.ts`); thông tin môi trường CSLT (`csltEnv`, `csltBaseUrlHost`) trả từ `GET /api/cslt/session`.

### 4.1. Danh mục 17 mã quyền chuẩn & 5 nhóm mặc định (`@gksk/shared/src/rbac/permissions.ts`)

| Nhóm | Mã quyền (`PermissionCode`) | Nhãn tiếng Việt |
|---|---|---|
| **GKSK Lái xe (5)** | `gksk.view`, `gksk.import`, `gksk.export`, `gksk.send`, `gksk.delete` | Xem danh sách & chi tiết · Import Excel · Xuất XML/ZIP/Excel đối soát · Đẩy cổng SYT & tra trạng thái · Xóa giấy cục bộ |
| **Lưu trú CSLT (7)** | `cslt.view`, `cslt.sync`, `cslt.edit`, `cslt.submit`, `cslt.manual_confirm`, `cslt.export`, `cslt.delete` | Xem HSBA & kết nối CSLT · Kéo HIS / Import Excel · Sửa nhanh & đặt ngày đi · Đẩy cổng BCA (Mới/TS/GH) · Xác nhận thủ công · Xuất Excel BCA & đối soát · Xóa HSBA cục bộ |
| **Hệ thống & Quản trị (5)** | `system.check_connection`, `system.config_gksk`, `system.config_cslt`, `users.manage`, `roles.manage` | Kiểm tra kết nối SYT & DB · Cấu hình nóng CSYT · Cấu hình nóng HIS/CSLT · Quản trị người dùng & phân quyền · Quản trị nhóm quyền |

**5 nhóm quyền mặc định (`DEFAULT_ROLE_SEEDS`):**

| Mã nhóm (`code`) | Tên hiển thị | `is_system` | Danh sách quyền mặc định |
|---|---|---|---|
| `super_admin` | Quản trị hệ thống | `1` *(khóa cứng)* | Toàn bộ **17/17 `ALL_PERMISSIONS`** (luôn tự đồng bộ đủ mọi mã quyền kể cả quyền bổ sung sau này; không thể xóa, không thể sửa mã/quyền, cấm gắn ghi đè cá nhân) |
| `staff_all` | Nhân viên nghiệp vụ (GKSK + CSLT) | `0` *(tùy chỉnh/xóa được)* | **12 quyền nghiệp vụ**: 5 quyền `gksk.*` + 7 quyền `cslt.*` (không có 5 quyền Hệ thống/Admin) |
| `gksk_staff` | Nhân viên GKSK Lái xe | `0` *(tùy chỉnh/xóa được)* | **5 quyền GKSK**: `gksk.view`, `gksk.import`, `gksk.export`, `gksk.send`, `gksk.delete` |
| `cslt_staff` | Nhân viên Lưu trú CSLT | `0` *(tùy chỉnh/xóa được)* | **7 quyền CSLT**: `cslt.view`, `cslt.sync`, `cslt.edit`, `cslt.submit`, `cslt.manual_confirm`, `cslt.export`, `cslt.delete` |
| `viewer` | Chỉ xem & Xuất đối soát | `0` *(tùy chỉnh/xóa được)* | **4 quyền chỉ đọc & xuất**: `gksk.view`, `gksk.export`, `cslt.view`, `cslt.export` |

**Công thức giải quyết quyền hiệu lực (`resolveEffectivePermissions`):**
1. Nếu user thuộc nhóm hệ thống `super_admin` (`isSuperAdmin === true`) → trả thẳng **100% `ALL_PERMISSIONS` (17/17)** (không áp dụng `overrides`; API `PUT /api/users/:id/permissions` từ chối HTTP `400 SUPER_ADMIN_OVERRIDES_NOT_ALLOWED` nếu gửi kèm ghi đè trên tài khoản `super_admin`, muốn giới hạn quyền phải gỡ khỏi `super_admin` trước).
2. Với user không thuộc `super_admin`:
   - Tập quyền từ Nhóm (`roleSet`) = hợp (`UNION`) toàn bộ `permission_code` của các nhóm mà user tham gia trong `gksk_user_roles`.
   - Áp dụng ghi đè cá nhân trong `gksk_user_permissions` theo thứ tự ưu tiên **`User Deny > User Allow > Role Grants`**:
     - Với mỗi bản ghi `effect = 'allow'` → thêm vào tập quyền hiệu lực.
     - Với mỗi bản ghi `effect = 'deny'` → loại bỏ khỏi tập quyền hiệu lực (thắng cả Role lẫn Allow).

### 4.2. Quy tắc bổ sung RBAC (chốt sau rà soát lần 3 — bắt buộc tuân thủ)

1. **Tài khoản `.env` (`APP_LOGIN_USER`) = `super_admin` ngầm định (break-glass):** luôn được coi là `super_admin` (17/17 quyền, cấm ghi đè) **dù `gksk_users` có dòng hay không và dù dòng đó có nhóm hay không** (vì `POST /api/auth/change-password` tự upsert tài khoản `.env` vào DB với 0 nhóm — nếu chỉ dựa vào nhóm sẽ bị lockout). Vẫn tuân theo `isActive` (dòng DB `is_active = 0` → `401 ACCOUNT_DISABLED`), **được tính vào bộ đếm `LAST_SUPER_ADMIN_PROTECTED`**, và không thể gỡ quyền qua UI/API (chỉ thể hiện badge `super_admin`/`Tài khoản dự phòng .env`). So khớp `username` không phân biệt hoa/thường. `getUserAuthContext` phải xét điều kiện này **trước** khi đọc nhóm từ DB.
2. **Phụ thuộc giữa mã quyền (`PERMISSION_DEPENDENCIES`, đặt tại `@gksk/shared/rbac`):** mọi mã `gksk.*` khác `gksk.view` yêu cầu `gksk.view`; mọi mã `cslt.*` khác `cslt.view` yêu cầu `cslt.view`; các mã `system.*`, `users.manage`, `roles.manage` không có phụ thuộc. Hàm thuần `validatePermissionDependencies(effectivePermissions)` trả danh sách vi phạm. **Server** (`POST/PUT /api/roles`, `PUT /api/users/:id/permissions`, `POST /api/users` có `roleIds`) tính tập quyền hiệu lực **sau sửa** của đối tượng bị tác động (role: tập quyền role; user: kết quả `resolveEffectivePermissions` với nhóm + ghi đè mới) và từ chối `400 PERMISSION_DEPENDENCY_VIOLATION` nếu vi phạm (vd: role có `gksk.send` mà thiếu `gksk.view`, hoặc user bị `deny gksk.view` trong khi vẫn còn `gksk.send` từ nhóm). Nhóm `super_admin` miễn trừ. **UI** `PermissionMatrix` tự tick `*.view` khi tick quyền khác và tự bỏ các quyền phụ thuộc khi bỏ `*.view`. Bộ 5 nhóm seed phải thỏa phụ thuộc này.
3. **Anti-lockout mở rộng cho thao tác Role:** ngoài `CANNOT_DISABLE_SELF`, bất kỳ thao tác nào (sửa/xóa Role, gán/gỡ nhóm, ghi đè user, đổi trạng thái) mà khiến **tập quyền hiệu lực của chính người đang thực hiện** mất `users.manage` hoặc `roles.manage` (so với trước khi sửa) đều bị chặn `400 CANNOT_REVOKE_OWN_ADMIN` (áp dụng cho cả route Role lẫn route User; ngoại lệ không có vì `super_admin` luôn full quyền).
4. **Nhật ký thao tác quản trị (không thêm bảng):** ghi bằng `pino` các sự kiện `rbac_role_created`, `rbac_role_updated`, `rbac_role_deleted`, `rbac_user_access_updated`, `rbac_bootstrap_completed` với trường `actorUsername`, `targetUsername`/`roleCode`, `addedPermissions[]`, `removedPermissions[]`, `roleIdsBefore/After` — **tuyệt đối không log mật khẩu/hash/họ tên/PII**. Không tạo bảng audit mới (giữ đúng 12 bảng `gksk_*`).
5. **Mã lỗi RBAC chuẩn (tổng hợp):** `401 ACCOUNT_DISABLED`; `403 FORBIDDEN_PERMISSION` (kèm `requiredPermission`); `403 PRIVILEGE_ESCALATION_DENIED`; `400 CANNOT_DISABLE_SELF`; `400 CANNOT_REVOKE_OWN_ADMIN`; `400 LAST_SUPER_ADMIN_PROTECTED`; `400 SYSTEM_ROLE_IMMUTABLE`; `400 SUPER_ADMIN_OVERRIDES_NOT_ALLOWED`; `400 PERMISSION_DEPENDENCY_VIOLATION`; `409 ROLE_CODE_EXISTS`; `409 ROLE_IN_USE` *(xóa role đang có thành viên: cho phép xóa nhưng phải được xác nhận — mặc định **chặn** `409 ROLE_IN_USE` nếu còn thành viên, Admin phải gỡ thành viên trước)*; `400 INVALID_ROLE_CODE` *(`code` chỉ `[a-z0-9_]`, 2–64 ký tự; cấm trùng mã hệ thống `super_admin`)*; `400 UNKNOWN_PERMISSION_CODE` *(mã quyền ngoài 17 mã chuẩn)*.

## 5. Schema DB (MSSQL) — migrations `001_init.sql`, `002_users.sql`, `003_cslt.sql` & `004_rbac.sql`

Tất cả **12 bảng** dùng tiền tố **`gksk_`** để an toàn khi dùng chung Database trên MSSQL Server hiện tại hoặc tạo Database riêng. Migration tự động kiểm tra và tạo bảng nếu chưa tồn tại (`IF OBJECT_ID(...) IS NULL`).

```sql
CREATE TABLE gksk_schema_migrations (
  version       NVARCHAR(64) NOT NULL PRIMARY KEY,
  applied_at    DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);

CREATE TABLE gksk_users (
  id            INT IDENTITY(1,1) PRIMARY KEY,
  username      NVARCHAR(64) NOT NULL,
  password_hash NVARCHAR(255) NOT NULL,          -- Chuỗi băm bcrypt (cost=10)
  full_name     NVARCHAR(128) NOT NULL DEFAULT N'',
  is_active     BIT NOT NULL DEFAULT 1,
  created_at    DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  updated_at    DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT ux_gksk_users_username UNIQUE (username)
);

CREATE TABLE gksk_import_batches (
  id            INT IDENTITY(1,1) PRIMARY KEY,
  filename      NVARCHAR(255) NOT NULL,
  row_count     INT NOT NULL,
  created_at    DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);

CREATE TABLE gksk_certificates (
  id                    INT IDENTITY(1,1) PRIMARY KEY,
  so                    NVARCHAR(64) NOT NULL,           -- Mã số giấy từ Excel (bắt buộc có để lưu & đối soát)
  fields_json           NVARCHAR(MAX) NOT NULL,          -- 25 trường đã chuẩn hóa (CHỨA DỮ LIỆU CÁ NHÂN)
  data_sha256           CHAR(64) NOT NULL,               -- SHA-256 của Base64 XML để nhận biết dữ liệu có đổi không
  status                VARCHAR(20) NOT NULL,            -- invalid|ready|sending|accepted|rejected|error
  batch_id              INT NULL REFERENCES gksk_import_batches(id),
  excel_row_number      INT NULL,                        -- Số dòng trong file Excel của lần import gần nhất
  server_certificate_id NVARCHAR(64) NULL,               -- certificate_id từ Hệ thống Sở
  created_at            DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  updated_at            DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT ux_gksk_cert_so UNIQUE (so)
);

CREATE TABLE gksk_submissions (
  id                    INT IDENTITY(1,1) PRIMARY KEY,
  certificate_id        INT NOT NULL REFERENCES gksk_certificates(id) ON DELETE CASCADE,
  msg_id                VARCHAR(64) NOT NULL,
  send_datetime         BIGINT NOT NULL,                 -- ms epoch, đã dùng trong header
  data_sha256           CHAR(64) NOT NULL,               -- băm của `data` lúc gửi
  attempts              INT NOT NULL DEFAULT 0,
  http_status           INT NULL,
  res_code              VARCHAR(64) NULL,
  result_status         VARCHAR(20) NULL,                -- accepted|rejected|NULL (chưa có kết quả)
  server_submission_id  NVARCHAR(64) NULL,
  errors_json           NVARCHAR(MAX) NULL,              -- [{code,field}]
  warnings_json         NVARCHAR(MAX) NULL,              -- [{code,field}]
  last_error            NVARCHAR(500) NULL,              -- mã lỗi nội bộ/mạng, KHÔNG chứa dữ liệu giấy
  created_at            DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  finished_at           DATETIME2 NULL,
  CONSTRAINT ux_gksk_sub_msg_id UNIQUE (msg_id)
);

CREATE INDEX ix_gksk_cert_status ON gksk_certificates(status);
CREATE INDEX ix_gksk_cert_batch ON gksk_certificates(batch_id);
CREATE INDEX ix_gksk_sub_cert ON gksk_submissions(certificate_id, id DESC);

-- Phân hệ 2: Khai báo Lưu trú & Tạm trú CSLT Bộ Công An (003_cslt.sql — chi tiết tại docs/CSLT-SPEC.md §4)
CREATE TABLE gksk_cslt_batches (
  id             INT IDENTITY(1,1) PRIMARY KEY,
  cslt_env       VARCHAR(16) NOT NULL,                 -- demo | production
  source_type    VARCHAR(24) NOT NULL,                 -- his | excel_bca | excel_reconcile
  source_label   NVARCHAR(255) NOT NULL,
  qt             INT NOT NULL,                         -- 291 (VN) | 0 (NNN)
  fetched_count  INT NOT NULL DEFAULT 0,
  inserted_count INT NOT NULL DEFAULT 0,
  updated_count  INT NOT NULL DEFAULT 0,
  skipped_count  INT NOT NULL DEFAULT 0,
  created_by     NVARCHAR(64) NOT NULL,
  created_at     DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);

CREATE TABLE gksk_cslt_cases (
  id               INT IDENTITY(1,1) PRIMARY KEY,
  cslt_env         VARCHAR(16) NOT NULL,               -- demo | production
  record_key       NVARCHAR(80) NOT NULL,              -- SoBenhAn hoặc hash:<20hex>
  so_benh_an       NVARCHAR(64) NULL,
  qt               INT NOT NULL,                       -- 291 (VN) | 0 (NNN)
  ho_ten           NVARCHAR(255) NOT NULL,
  so_giay_to       NVARCHAR(32) NOT NULL DEFAULT N'',
  khoa_id          INT NULL,
  ten_khoa         NVARCHAR(255) NOT NULL DEFAULT N'',
  ngay_den_date    CHAR(10) NULL,                      -- YYYY-MM-DD (phục vụ lọc khoảng ngày)
  ngay_di_date     CHAR(10) NULL,                      -- YYYY-MM-DD
  case_fields_json NVARCHAR(MAX) NOT NULL,             -- Dữ liệu chuẩn hóa VN/NNN + giờ HH:mm:ss gốc
  data_sha256      CHAR(64) NOT NULL,
  status           VARCHAR(20) NOT NULL,               -- invalid|unsent|sending|sent|failed|checked_out|extended
  previous_status  VARCHAR(20) NULL,                   -- Trạng thái trước khi chuyển sang sending (dùng để recoverCsltOnStartup)
  manual_edited    BIT NOT NULL DEFAULT 0,             -- Cờ đã sửa tay trong Drawer / đặt ngày đi hàng loạt (bảo vệ Non-empty Merge)
  last_action      VARCHAR(24) NULL,                   -- declare|checkout|extend|manual_confirm
  last_extended_to VARCHAR(32) NULL,
  last_message     NVARCHAR(500) NULL,
  cslt_id          NVARCHAR(40) NULL,
  batch_id         INT NULL REFERENCES gksk_cslt_batches(id),
  first_sent_at    DATETIME2 NULL,
  updated_by       NVARCHAR(64) NOT NULL,
  created_at       DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  updated_at       DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT ux_gksk_cslt_case_env_key UNIQUE (cslt_env, record_key)
);

CREATE TABLE gksk_cslt_submissions (
  id               INT IDENTITY(1,1) PRIMARY KEY,
  case_id          INT NOT NULL REFERENCES gksk_cslt_cases(id) ON DELETE CASCADE,
  cslt_env         VARCHAR(16) NOT NULL,
  action           VARCHAR(24) NOT NULL,               -- declare|checkout|extend|manual_confirm
  operation        VARCHAR(32) NOT NULL,               -- vn-stay|foreign-stay|vn-checkout|foreign-checkout|manual-sync
  http_status      INT NULL,
  api_code         VARCHAR(32) NULL,
  result_status    VARCHAR(20) NOT NULL,               -- sent|failed|skipped
  cslt_id          NVARCHAR(40) NULL,
  cslt_username    NVARCHAR(64) NULL,
  actor_username   NVARCHAR(64) NOT NULL,
  extended_to      VARCHAR(32) NULL,
  response_message NVARCHAR(500) NULL,                 -- Không chứa PII
  created_at       DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);

CREATE INDEX ix_gksk_cslt_case_env_qt_status ON gksk_cslt_cases(cslt_env, qt, status);
CREATE INDEX ix_gksk_cslt_case_env_ngayden ON gksk_cslt_cases(cslt_env, ngay_den_date);
CREATE INDEX ix_gksk_cslt_case_env_soba ON gksk_cslt_cases(cslt_env, so_benh_an);
CREATE INDEX ix_gksk_cslt_sub_case ON gksk_cslt_submissions(case_id, id DESC);

-- Phân quyền theo Nhóm & Ghi đè từng User (004_rbac.sql — 4 bảng mới, nâng tổng lên 12 bảng gksk_*)
CREATE TABLE gksk_roles (
  id          INT IDENTITY(1,1) PRIMARY KEY,
  code        VARCHAR(64) NOT NULL,                    -- super_admin, staff_all, gksk_staff, cslt_staff, viewer, hoặc mã tùy chỉnh
  name        NVARCHAR(128) NOT NULL,
  description NVARCHAR(500) NOT NULL DEFAULT N'',
  is_system   BIT NOT NULL DEFAULT 0,                  -- 1 cho super_admin (cấm xóa, cấm đổi code, luôn full quyền)
  created_at  DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  updated_at  DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT ux_gksk_roles_code UNIQUE (code)
);

CREATE TABLE gksk_role_permissions (
  role_id         INT NOT NULL REFERENCES gksk_roles(id) ON DELETE CASCADE,
  permission_code VARCHAR(64) NOT NULL,
  CONSTRAINT pk_gksk_role_permissions PRIMARY KEY (role_id, permission_code)
);

CREATE TABLE gksk_user_roles (
  user_id INT NOT NULL REFERENCES gksk_users(id) ON DELETE CASCADE,
  role_id INT NOT NULL REFERENCES gksk_roles(id) ON DELETE CASCADE,
  CONSTRAINT pk_gksk_user_roles PRIMARY KEY (user_id, role_id)
);

CREATE TABLE gksk_user_permissions (
  user_id         INT NOT NULL REFERENCES gksk_users(id) ON DELETE CASCADE,
  permission_code VARCHAR(64) NOT NULL,
  effect          VARCHAR(8) NOT NULL,                 -- 'allow' | 'deny'
  CONSTRAINT pk_gksk_user_permissions PRIMARY KEY (user_id, permission_code),
  CONSTRAINT ck_gksk_user_permissions_effect CHECK (effect IN ('allow', 'deny'))
);

CREATE INDEX ix_gksk_user_roles_role ON gksk_user_roles(role_id);
```

- **Bootstrap 2 pha (An toàn khi khởi động lại & sau khi xóa role/gỡ admin):**
  - *Pha 1 — Invariant (luôn chạy idempotent):* đảm bảo nhóm hệ thống `super_admin` (`is_system = 1`) luôn tồn tại và có đủ toàn bộ 17/17 `ALL_PERMISSIONS`.
  - *Pha 2 — One-time bootstrap (chỉ chạy DUY NHẤT 1 lần, ghi dấu `'rbac_bootstrap_v1'` vào `dbo.gksk_schema_migrations`):* seed 4 nhóm mẫu (`staff_all`, `gksk_staff`, `cslt_staff`, `viewer` = `gksk.view`, `gksk.export`, `cslt.view`, `cslt.export`) và gán nhóm `super_admin` cho các tài khoản đang tồn tại trong `dbo.gksk_users` thuộc tập `['admin', 'thangnh', 'kienvd', APP_LOGIN_USER]` (chạy **sau** bước seed tài khoản `.env` ở `server/src/index.ts`). **Các tài khoản nhân viên thường đã có sẵn (và tài khoản tạo mới chưa chọn nhóm) giữ nguyên 0 nhóm / 0 quyền** để Admin chủ động phân nhóm. Khi đã có dấu `'rbac_bootstrap_v1'`, các lần khởi động sau tuyệt đối không tạo lại role mẫu đã xóa và không tự cấp lại `super_admin` cho tài khoản đã bị gỡ hoặc mới tạo tên trùng `thangnh`/`kienvd`.
  - Trong `server/src/app.ts` (`createApp()` là hàm đồng bộ), `rbacService` sử dụng cơ chế **lazy single-flight `ensureReady()`** để tự chạy bootstrap ngay lần truy cập đầu tiên (và tự chạy lại sau `InMemoryRepositories.resetAll()` ở E2E).
- Không lưu XML/`data`/token/mật khẩu. XML dựng lại từ `fields_json` khi cần; vì dựng **xác định (deterministic)**, `data_sha256` giống nhau ⇔ dữ liệu giống nhau.
- Mọi truy vấn MSSQL bắt buộc đi qua `pool.request().input('name', sql.NVarChar, value)` — **tuyệt đối cấm** ghép chuỗi SQL.

## 6. Máy trạng thái (Import ghi đè & Gửi cổng)

```
[Import Excel (dòng có SO)]
   ├──► invalid (có lỗi chặn dữ liệu) ──► khóa nút Đẩy cổng / Xuất XML
   └──► ready   (hợp lệ, chờ đẩy)
          │
          ▼ (send)
       sending ──► accepted  | rejected (HTTP 200, data.status)
             └──► error      (hết retry / lỗi cấu hình)

[Import lại file Excel có trùng SO]
   ├── Nếu bản ghi cũ đang invalid|ready|rejected|error:
   │     mặc định tick chọn → ghi đè fields_json, tính lại trạng thái (ready hoặc invalid) [msg_id cũ bỏ nếu dữ liệu đổi]
   └── Nếu bản ghi cũ đang accepted:
         ├── data_sha256 KHÔNG đổi → đánh dấu "Đã đẩy thành công (không đổi)", mặc định BỎ CHỌN (bỏ qua)
         └── data_sha256 CÓ đổi   → cảnh báo LOCAL_SO_ACCEPTED_MODIFIED, mặc định BỎ CHỌN;
                                     nếu người dùng chủ động tick chọn → ghi đè và chuyển về ready (hoặc invalid) để đẩy đè lên Sở

[Khi đang ở error]
   └── bấm "Gửi lại" ──► sending (giữ nguyên msg_id nếu data_sha256 không đổi)
```

Các bước trong `sendCertificate(id)`:
1. Kiểm tra lại bằng `validateRecord`; có **lỗi chặn** (mirror mục R ở DATA-SPEC §1) → không gọi API, cập nhật/trả `invalid`.
2. Dựng XML → Base64 → tìm submission **chưa có kết quả** cùng `data_sha256` (giữ `msg_id`, `send_datetime`) hoặc tạo mới (`newMsgId`).
3. `status` trước nếu đây là lần gửi lại (API-CONTRACT §8).
4. `push` qua `withRetry`; ghi `attempts`, `http_status`, `res_code`.
5. Phân loại: HTTP 200 + `PS_SYNC_SUCCESS` → ghi `result_status`, `errors/warnings`, `server_certificate_id`; ngược lại → map theo bảng §8 của API-CONTRACT.
6. Cập nhật `gksk_certificates.status`. Mọi bước ghi DB đảm bảo nhất quán; **không** để giấy kẹt ở `sending` khi tiến trình chết: khi server khởi động (`recoverOnStartup`), giấy `sending` → `error` (người dùng gửi lại sẽ tự `status` kiểm tra).

## 7. Bảo mật

| Chủ đề | Quy định |
|---|---|
| Bí mật | `.env` chỉ ở server; `/api/config` không trả bí mật hay thông tin DB; client không bao giờ nhận token CSYT, `AccessToken`/`RefreshToken` CSLT, `CSLT_BASIC_AUTH_*` hay `HIS_API_KEY`; phiên OAuth2 CSLT giữ trên RAM theo từng user đăng nhập, tự Refresh có mutex và tự Revoke API 3 khi đăng xuất/tắt server |
| Phiên ứng dụng | cookie `httpOnly`, `sameSite=lax`, `secure` khi `APP_ENV=production` (trừ khi bật `ALLOW_INSECURE_COOKIE=true` cho mạng LAN HTTP nội bộ) hoặc sau HTTPS; hết hạn 8 giờ; xác thực kết hợp bảng `dbo.gksk_users` (băm `bcrypt`) và tài khoản dự phòng `.env` (`APP_LOGIN_USER` + `APP_LOGIN_PASSWORD_HASH` hoặc `APP_LOGIN_PASSWORD` tự băm lúc khởi động); tự động seed tài khoản `.env` vào `dbo.gksk_users` khi khởi động |
| Chống thử mật khẩu | giới hạn 10 lần đăng nhập sai / 15 phút / IP |
| CSRF | API chỉ nhận `application/json` hoặc `multipart` kèm header tùy biến `X-Requested-With: gksk` do client gắn; từ chối thiếu header với các method ghi |
| Upload | `multer` bộ nhớ, ≤ 5 MB, chỉ `.xlsx` (kiểm magic bytes `PK`), không ghi đĩa |
| Header | `helmet`: mặc định bật đầy đủ HSTS, COOP, Origin-Agent-Cluster và CSP `upgrade-insecure-requests`; khi bật `ALLOW_INSECURE_COOKIE=true` (mạng LAN HTTP nội bộ như `http://192.168.1.140/KSKLaiXe`), tự động tắt `upgrade-insecure-requests`, `hsts`, `crossOriginOpenerPolicy` và `originAgentCluster` để trình duyệt không ép nâng cấp tài nguyên `.js`/`.css` sang `https://` gây lỗi `ERR_CERT_AUTHORITY_INVALID` / màn hình trắng, trong khi vẫn giữ nguyên mọi rule CSP chống XSS khác |
| Log | `pino` có `redact`; không bao giờ log `fields_json`, `case_fields_json`, giá trị từ Excel/HIS, `Authorization`, mật khẩu, `AccessToken`/`RefreshToken`, `CSLT_BASIC_AUTH_*`, `HIS_API_KEY`, `data` Base64, ảnh Base64, `DB_PASSWORD`. **Riêng API 2 & API 3 CSLT:** cấm log full URL hoặc query string vì `refresh_token` / `access_token` nằm trên URL |
| PII ở DB | Bảo mật kết nối MSSQL bằng tài khoản riêng; ghi chú phân quyền và sao lưu trong hướng dẫn vận hành (S19) |
| Hiển thị | Bảng danh sách đối soát không hiện `MATUY`, `NONGDOCON`, `LYDO`, `TINHTRANGBENH`; chỉ hiện trong Drawer xem chi tiết 1 giấy |
| Môi trường | GKSK: `APP_ENV=production` → banner đỏ + hộp xác nhận mỗi lần gửi. **CSLT (`/cslt`):** banner đỏ & hộp xác nhận phụ thuộc độc lập vào **`CSLT_ENV === 'production'`**; khi **`CSLT_ENV === 'demo'`** backend chặn cứng gửi thật (`dryRun=false`) mọi hồ sơ không phải dữ liệu giả (`TESTBA*` / `TEST*`) |
| Phân quyền RBAC & Chống leo thang | Mô hình Nhiều Nhóm + Ghi đè cá nhân (`User Deny > User Allow > Role Grants`) trên 17 mã quyền chuẩn; riêng tài khoản thuộc `super_admin` luôn có đủ 17/17 quyền và cấm gắn ghi đè (`400 SUPER_ADMIN_OVERRIDES_NOT_ALLOWED`). Kiểm tra quyền & `isActive` **Realtime** với cache RAM có **TTL 30 giây** + tự xóa cache tức thì khi API sửa quyền/trạng thái + xóa/bypass cache của user lúc `POST /api/auth/login` (cả `GET /api/auth/me` lẫn `POST /api/auth/change-password` đều kiểm tra `isActive` → `401 ACCOUNT_DISABLED`). Bảo vệ chống tự khóa (`CANNOT_DISABLE_SELF`, `CANNOT_REVOKE_OWN_ADMIN`), chống mất `super_admin` hoạt động cuối cùng (`LAST_SUPER_ADMIN_PROTECTED`), và **luật chống leo thang đối xứng (`PRIVILEGE_ESCALATION_DENIED`)**: áp dụng cho **mọi** thao tác ghi User (gồm cả `POST /api/users` upsert, reset mật khẩu, đổi trạng thái, cập nhật nhóm/ghi đè — kể cả gỡ `deny`) và **mọi** thao tác Role (`POST/PUT/DELETE`): Admin phụ không được tác động lên `super_admin`, và tập quyền của User/Role **cả trước lẫn sau khi sửa** đều phải là tập con (⊆) của tập quyền người sửa. Hỗ trợ cứu hộ khẩn cấp qua CLI `npm run user:set -- <user> <pass> ["Họ tên"] --super-admin` (có hiệu lực ngay khi đăng nhập lại hoặc tối đa 30s) |

## 8. Phân nhóm trạng thái trên màn hình Danh sách & Đối soát

Màn hình Danh sách & Đối soát có 4 tab lọc nhanh kèm thẻ đếm số lượng trực tiếp, và mỗi dòng hiển thị huy hiệu (`StatusBadge`) rõ ràng:

| Tab đối soát | Trạng thái (`status`) | Huy hiệu hiển thị | Hành động cho phép |
|---|---|---|---|
| **Chưa đẩy (Sẵn sàng)** | `ready` | 🟦 Chờ đẩy cổng | Đẩy cổng, Xuất XML (`.xml` / `.zip`), Xem chi tiết |
| **Đã đẩy thành công** | `accepted` | ✅ Đã đẩy thành công | Xuất XML, Tra lại trạng thái, Xem chi tiết (liệt kê cảnh báo, `GKSK_UNSIGNED` là thông tin) |
| **Cần xử lý** (nhóm 1) | `invalid` | ⛔ Lỗi dữ liệu Excel | Không cho đẩy/xuất XML; sửa trên file Excel rồi Import đè lại theo `SO` |
| **Cần xử lý** (nhóm 2) | `rejected` | ⛔ Cổng Sở từ chối | Liệt kê mã lỗi từ chối tiếng Việt; sửa trên file Excel rồi Import đè lại theo `SO` |
| **Cần xử lý** (nhóm 3) | `error` | ⚠️ Lỗi mạng / 🔧 Lỗi cấu hình | Nút "Gửi lại" (giữ nguyên `msg_id`) hoặc kiểm tra cấu hình |
| *(Đang xử lý)* | `sending` | ⏳ Đang đẩy... | Spinner |
