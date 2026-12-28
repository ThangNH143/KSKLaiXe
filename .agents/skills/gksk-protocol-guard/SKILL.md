---
name: gksk-protocol-guard
description: >-
  Reference rules and golden vectors for GKSK Lái Xe XML generation (25 BHXH tags),
  msg_id UTC+7 formatting, SHA256/RSA envelope signature, API response handling,
  smart Excel import/reconciliation, and CSLT Bộ Công An v1.5 API/Excel/security pitfalls.
  Activate when implementing or reviewing S2-S11, CSLT-S1 to CSLT-S5, or debugging API/XML/Excel issues.
---

# GKSK Protocol & Data Specification Guard

Use this skill when implementing or verifying domain logic in `packages/shared` and `server/src/` (`S2`–`S11` and `CSLT-S1`–`CSLT-S5`) to avoid the 20 known protocol, Excel, and data pitfalls across both modules.

## 1. 25 XML Tags — Strict BHXH Order (`DATA-SPEC.md §1`)

The XML root is `<root>`. Always output all 25 tags in this exact order (empty optional tags must be output as `<TAG></TAG>`, never omitted):

1. `SO` (Sở required, max 20 BHXH / ≤ 30 Sở; >30 is blocking error `GKSK_SO_TOO_LONG`, 21–30 is info `LOCAL_SO_OVER_20`)
2. `NGAYKHAM` (`dd/MM/yyyy`, max 10)
3. `HOTEN` (Sở required, 1–255 chars)
4. `GIOITINHVAL` (`0` Nam, `1` Nữ, max 20; Excel import accepts both `GIOITINHVAL` and alias `GIOITINH`, XML always outputs `<GIOITINHVAL>`)
5. `NGAYSINH` (Sở required, `dd/MM/yyyy`, valid calendar date, year `1900..currentYear`)
6. `DIACHITHUONGTRU` (max 255)
7. `MATINH_THUONGTRU` (max 10)
8. `MAHUYEN_THUONGTRU` (max 10)
9. `MAXA_THUONGTRU` (max 10)
10. `SOCMND_PASSPORT` (Sở required, max 12; preserve leading zeros; 9 or 12 digits triggers `LOCAL_ID_CREATES_PERSON`)
11. `NGAYTHANGNAMCAP` (`dd/MM/yyyy`, max 10)
12. `NOICAP` (max 30)
13. `HANGBANGLAI` (max 10)
14. `IDBENHVIEN` (Sở required, max 255; always populated from server config `GKSK_FACILITY_ID`)
15. `BENHVIEN` (max 255; always populated from server config `GKSK_FACILITY_NAME`)
16. `NGAYKETLUAN` (Sở required, `dd/MM/yyyy`, max 10)
17. `NONGDOCON` (number with `.` or `,` — **SENSITIVE**)
18. `DVINONGDOCON` (`0` or `1`, max 1)
19. `MATUY` (`0` or `1`, max 1 — **SENSITIVE**)
20. `BACSYKETLUAN` (max 255)
21. `KETLUAN` (Sở required, `A0-1`, `A0-2`, `A0-3`, max 10)
22. `NGAYKHAMLAI` (`dd/MM/yyyy`, max 10, BHXH nullable)
23. `LYDO` (max 255, BHXH nullable — **SENSITIVE**)
24. `TINHTRANGBENH` (max 255, BHXH nullable — **SENSITIVE**)
25. `STATE` (`ADD` or `EDIT`, defaults to `ADD`, max 5)

- **XML rules**: Start with `<?xml version="1.0" encoding="UTF-8"?>\n<root>\n`. No UTF-8 BOM (`0xFEFF`), no `DOCTYPE`, no XML comments, no `<Signature>`, no extra tags (`UUID`, `STATUS`, `SIGNDATA`). Escape `& < > " '` and strip invalid XML 1.0 control chars (`\x00-\x08`, `\x0B`, `\x0C`, `\x0E-\x1F`, `\uFFFE`, `\uFFFF`).

## 2. Envelope Header Order, `msg_id` (UTC+7), and Golden Vector (`API-CONTRACT.md §3–5`)

### Exact `header` Key Order
```json
{
  "version": "1.0.6",
  "sender_id": "75001",
  "receiver_id": "TTYQG",
  "txn_type": "sync_gksk_lai_xe",
  "msg_id": "75001261123a3f1c2e4b5d44e7f8a9b0c1d2e3f4a5b",
  "msg_type": "101",
  "data_type": "xml/base64",
  "send_datetime": 1781084650736
}
```

### `msg_id` Formula
- `msg_id = sender_id + YYMMDD_VN + uuidV4SansDash`
- Always compute `YYMMDD_VN` in **UTC+7**:
  ```ts
  const vnIso = new Date(nowMs + 7 * 3600 * 1000).toISOString(); // YYYY-MM-DDTHH:mm:ss.sssZ
  const yymmdd = vnIso.slice(2, 4) + vnIso.slice(5, 7) + vnIso.slice(8, 10);
  ```

### Signature Formula & Golden Vector
1. `headerJson = JSON.stringify(header)` (compact, exact 8-key order above).
2. `H = sha256HexUpper(headerJson)`
3. `D = sha256HexUpper(data.trim())` (hash the UTF-8 Base64 string, NOT the decoded bytes).
4. `signed = `${H}.${D}``
5. With RSA private key: `signature = crypto.sign('sha256', Buffer.from(signed, 'utf8'), privateKeyPem).toString('base64')`
6. Without RSA private key: `signature = "CHUA-KY-" + signed.slice(0, 16)`
7. **Golden Vector Check**:
   - `xml = '<root><SO>TEST.75001.1</SO></root>'`
   - `data = 'PHJvb3Q+PFNPPlRFU1QuNzUwMDEuMTwvU08+PC9yb290Pg=='`
   - `H = '6A618CAF5E36F31A4A779636EB2C34E9C4FCE1FFF20BE0A29D39CC9C0F04EC8F'`
   - `D = '2D626275B6434A748DCF1A2A4A535C556C1C52EDDA981FE16967F937D599C11E'`
   - `signature (no key) = 'CHUA-KY-6A618CAF5E36F31A'`

## 3. Smart Excel Import Overwrite & 29-Column Reconciliation Excel (`DATA-SPEC.md §5`)

- **Template (`GKSK_mau_nhap_lieu.xlsx`)**: 23 columns (25 tags minus `IDBENHVIEN` and `BENHVIEN`), formatted as Text (`numFmt = '@'`).
- **Conflict Modes against DB by `SO`**:
  - `new`: `SO` not in DB → `defaultSelected = true` (saves both `ready` and `invalid` rows so reconciliation count matches 100% of rows with a valid `SO`).
  - `overwrite_pending`: `SO` exists in DB with status `invalid | ready | rejected | error` → `defaultSelected = true` + info `LOCAL_SO_EXISTS`.
  - `accepted_unchanged`: `SO` exists in DB with status `accepted` and same `data_sha256` → `defaultSelected = false` + info `LOCAL_SO_ACCEPTED_UNCHANGED`.
  - `accepted_modified`: `SO` exists in DB with status `accepted` and different `data_sha256` → `defaultSelected = false` + warning `LOCAL_SO_ACCEPTED_MODIFIED` (user may manually check to overwrite and reset to `ready`/`invalid`).
  - `missing_so`: `SO` is empty or > 30 chars → `canCommit = false`, `defaultSelected = false`.
- **Reconciliation Excel (`GKSK_doi_soat_*.xlsx`)**: 23 original columns (Text format) + 6 reconciliation columns (`TRANG_THAI_DOI_SOAT`, `DOT_IMPORT`, `THOI_GIAN_DAY`, `MSG_ID`, `CERTIFICATE_ID_SO`, `CHI_TIET_LOI_CANH_BAO`). When re-imported, those 6 trailing columns are treated as ignored extra columns so the user can fix errors directly inside the reconciliation file and re-import it.

## 4. CSLT Bộ Công An v1.5 Protocol & Data Guard (`docs/CSLT-SPEC.md`)

Check every single pitfall below when implementing or reviewing `CSLT-S1`–`CSLT-S7`:

- **HIS Gender Code (`Q15`)**: Numeric gender from HIS `/api/baocaobv/soluutru` follows **BHXH** convention: **`0`/`"0"` = Nam (`M`), `1`/`"1"` = Nữ (`F`)** (plus `"Nam"`/`"M"`/`"Male"`, `"Nữ"`/`"F"`/`"Female"`). Do **NOT** copy the reversed `1=Nam, 0/2=Nữ` mapping from `BVLK_Report`.
- **API 4 vs API 13 passport field mismatch & `NgaySinhDungDen` `"M"`**: API 4 (`/client-service/kbtt/kbtt-3th`) uses **`soHoChieu`**, whereas API 13 (`/client-service/kbtt/kbtt-3th/doi-ngay-tra-phong`) uses **`soHc`**. For API 4, `NgaySinhDungDen = "M - Tháng"` maps to `loaiNgayThangNamSinh = "Y"` with `ngayThangNamSinhStr = "<YYYY>-01-01"`.
- **Two separate Basic Auth headers**: API 1 (`oauth/token`) uses `CSLT_BASIC_AUTH_TOKEN`; API 2 (`oauth/refresh-token`) and API 3 (`oauth/revoke`) use `CSLT_BASIC_AUTH_REFRESH` (normalize missing `"Basic "` prefix). Never hardcode either secret.
- **Response envelope trap**: Check **both** HTTP status (`res.ok`) **and** `String(body.code) === "200"` (if `code` is present). CSLT can return HTTP 200 with `{ "code": "400" }`.
- **NEVER log full URL or query string for API 2 / API 3**: `refresh_token` and `access_token` travel in query parameters; log static endpoint path constants only. Redact `AccessToken`, `RefreshToken`, `refresh_token`, `access_token`, `CSLT_BASIC_AUTH_*`, `HIS_API_KEY`, `x-api-key`, `case_fields_json`, Base64 image fields, and CSLT PII fields (`hoTen`, `soGiayTo`, `soHoChieu`, `soHc`, `soDienThoai`, `diaChi`).
- **Batching & no retry on network errors**: Batch max `batchSize=50`; on HTTP/biz `400` with `chunk.length > 1`, split single (`fallbackSingleOn400`). On **timeout, network error, or `5xx`**, **STOP immediately — never retry or split** to avoid duplicate stay declarations.
- **Checkout (`TS`), Extend (`GH`) & Mixing VN/NNN (`Q16`, `Q22`, `Q23`)**:
  - Allowed **only** when `status ∈ {'sent', 'extended'}`. Records submitted outside the app via Excel must go through `manual_confirm` (audited) first.
  - Mixed VN + NNN selections: `declare` and `checkout` (`TS`) auto-split into VN and NNN calls; `extend` (`GH`) rejects with `400 CSLT_MIXED_QT_NOT_ALLOWED`.
  - Extend (`GH`) requires `thoiGianStr > ngayDiDuKienStr`. For **VN (API 12)**: calendar date `YYYY-MM-DD` of `thoiGianStr <= addDays(ngayDenDate, 30)`. For **NNN (API 13)**: `thoiHanTamTruVnStr` is **required** if prior record had no VN temporary stay expiry, and when supplied must be `>= today (UTC+7)` **and** `>= previously declared thoiHanTamTruStr`. On successful `GH`, synchronously update `last_extended_to`, `ngay_di_date`, `case_fields_json.ngayDiDuKienStr` (and `thoiHanTamTruStr` for NNN if sent).
- **VN `lyDoCuTru === 20`**: Requires non-empty `lyDoChiTiet`; when `lyDoCuTru !== 20`, omit/clear `lyDoChiTiet` in API 5 payload.
- **Arrival, departure & delete lock rules (`Q17`, `Q24`)**: Do not fabricate `DenNgay` when pulling from HIS; provide explicit **bulk expected departure** action (`manual_edited = true`). Arrival date `< yesterday (UTC+7)` gets blocking error `CSLT_ARRIVAL_EXPIRED` for API 4/5. `DELETE /api/cslt/cases/:id` returns `409 CSLT_CASE_LOCKED` for `sending | sent | checked_out | extended` (local delete allowed only for `invalid | unsent | failed`).
- **Non-empty Merge (`Q18`) & `sending` recovery**: When re-syncing `manual_edited = true` pending records, do not overwrite filled values with empty source values (unless `overwriteEmpty = true`). Save `previous_status` and set `status = 'sending'` before HTTP send; `recoverCsltOnStartup()` restores `sent`/`extended` or sets `failed` with warning.
- **`exceljs` `1048576` DataValidation OOM Guard & Template Pitfalls (`Q21`, `Q25`)**: `server/assets/cslt-templates/tblt_vn_import.xlsx` has 8 `<dataValidation sqref="...1048576">` ranges (8.38M keys in `exceljs`). ALWAYS sanitize/clamp `1048576` → `2000` in `xl/worksheets/sheet*.xml` on the ZIP buffer in RAM before loading into `exceljs` (both Export & Import). In `tblt_nn_import.xlsx`, sheet 1 is `Lookup` and sheet 2 is `KBTT` (653 pre-styled rows) — select by name `'KBTT'` and write rows explicitly from row 4 (`getRow(r)`), NEVER `addRow()`. Export overwrites row 4 (VN) with `"1".."19"` / row 3 (NNN) with `"1".."12"`; Import scans from row 4 (VN) / row 3 (NNN) and skips index or `[EXAMPLE]`/`[TEST]` rows.
- **Demo/Prod safety, `/api/config` lock, `dev:mock` isolation & hot-config reset (`Q19`, `Q26`)**: When `CSLT_ENV === 'demo'`, **block real-data sends** (`dryRun=false`) unless `SoBenhAn` starts with `TESTBA` or `HoTen` starts with `TEST` / `[TEST]` (case-insensitive). Keep `GET /api/config` at exact 4 keys (locked by `auth.test.ts`); expose `csltEnv` via `GET /api/cslt/session`. Red banner & confirmation checkbox on `/cslt` depend on **`CSLT_ENV === 'production'`**, independent of `APP_ENV`. Require `https://` for `CSLT_BASE_URL` when `CSLT_ENV === 'production'`, EXCEPT allow `http://` loopback (`127.0.0.1` / `localhost` / `::1`) ONLY when `APP_ENV === 'test'` (for capturing the production banner on mock). `npm run dev:mock` (`scripts/dev-mock.mjs`) MUST override `GKSK_BASE_URL`/`HIS_API_SERVER_URL`/`CSLT_BASE_URL` → `http://127.0.0.1:4010`, `GKSK_USE_IN_MEMORY_DB=1`, `APP_ENV=test`, `CSLT_ENV=demo` (default) and fake Basic Auth keys; all screenshots/logs in `docs/evidence/CSLT-*` must contain `TEST*`/`TESTBA*` data only. When `PUT /api/system/cslt-config` changes `csltEnv`/`csltBaseUrl`/`BasicAuth`, revoke & clear all RAM CSLT sessions and clear API 6–11 catalog cache.
- **Province code priority (`Q14`)**: Prioritize live API 7 (`dm-tinh-tp`) / API 8 (`dm-phuong-xa`) → `server/assets/cslt-templates/tblt_vn_import.xlsx` (`TINH_THANH` has `101 - TP. Hà Nội`) → `GSO2_TO_MATT` fallback. Do not hardcode `101` vs `201`.
- **Per-route RBAC mounting & logout hook (`server/src/app.ts`, `routes/*.ts`, `auth.ts`)**: Attach `requirePermission(...)` directly to **each route handler** (never use `router.use(requirePermission(...))` on a root `/api` router without a path prefix, which would block subsequent routers mounted on `protectedApi`; missing permission returns unified `403 FORBIDDEN_PERMISSION`). In `POST /api/auth/logout`, read `getSessionFromRequest(req)` **BEFORE** `revokeSignedToken(...)` so `csltSessionStore.revokeByOwner(...)` receives the username.
- **Strict isolation**: Never include `SoBenhAn`, `recordKey`, or `PortalStatus` in API 4/5/12/13 payloads or in BCA Excel templates (`tblt_vn_import_*.xlsx` / `tblt_nn_import_*.xlsx`).
