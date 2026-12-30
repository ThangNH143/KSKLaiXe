# STEP-PROMPTS.md — Bộ Prompt Chuẩn, Cẩm Nang Chọn Model / Thinking / Lệnh `/` & Playbook Mở Rộng Phân Hệ API (`v2.0`)

> **Cập nhật lần cuối:** 30/12/2026 · **Áp dụng cho:** Hệ thống hiện tại **`v1.3`** (**GKSK Lái xe** + **Lưu trú CSLT Bộ Công An v1.5** + **Phân quyền RBAC 17 mã quyền / 12 bảng `gksk_*`** + `473+` bài test) **và mọi Phân hệ tích hợp API mới trong tương lai** (Phân hệ 3, 4, ...).
>
> **Cách dùng nhanh:**
> - **Bảo trì / thêm sửa tính năng / sửa lỗi / kiểm toán / go-live trên hệ thống hiện tại (hoặc các phân hệ tương lai)** → đi thẳng tới **[PHẦN 1](#phần-1--bộ-prompt-chỉnh-sửa-bảo-trì-sửa-lỗi-rbac-kiểm-toán--go-live-hệ-thống-v13-và-các-phân-hệ-sau-này)**.
> - **Thiết kế & xây dựng mới hoàn toàn một Phân hệ tích hợp API khác** (ví dụ: Cổng BHXH, Liên thông Đơn thuốc Quốc gia, Báo cáo BYT, Giấy chứng sinh/báo tử, API HIS mới...) → đi thẳng tới **[PHẦN 2](#phần-2--playbook--bộ-prompt-chuẩn-xây-dựng-phân-hệ-api-mới-tái-sử-dụng-cho-tương-lai)**.
> - **Tra cứu lại các prompt lịch sử đã chạy xong (`S0`–`S19`, `CSLT-S1`–`CSLT-S7`, `RBAC-S1`–`RBAC-S3`)** → xem **[PHẦN 3](#phần-3--lưu-trữ-tham-khảo-bộ-prompt-lịch-sử-các-bước-đã-hoàn-thành)**.

---

## Mục lục nhanh

- [PHẦN 0 — Cẩm nang Chọn Model, Mức Thinking & Lệnh `/` trên Antigravity](#phần-0--cẩm-nang-chọn-model-mức-thinking--lệnh--trên-antigravity)
- [PHẦN 1 — Bộ Prompt Chỉnh sửa, Bảo trì, Sửa lỗi, RBAC, Kiểm toán & Go-live (Hệ thống v1.3+ và các phân hệ sau này)](#phần-1--bộ-prompt-chỉnh-sửa-bảo-trì-sửa-lỗi-rbac-kiểm-toán--go-live-hệ-thống-v13-và-các-phân-hệ-sau-này)
- [PHẦN 2 — Playbook & Bộ Prompt Chuẩn Xây Dựng Phân Hệ API Mới (Tái sử dụng cho tương lai)](#phần-2--playbook--bộ-prompt-chuẩn-xây-dựng-phân-hệ-api-mới-tái-sử-dụng-cho-tương-lai)
- [PHẦN 3 — Lưu trữ Tham khảo: Bộ Prompt Lịch sử các bước đã hoàn thành](#phần-3--lưu-trữ-tham-khảo-bộ-prompt-lịch-sử-các-bước-đã-hoàn-thành)

---

## PHẦN 0 — Cẩm nang Chọn Model, Mức Thinking & Lệnh `/` trên Antigravity

> **Lưu ý nâng cấp hệ Model:** Dòng `Gemini 4 Argon` cũ đã ngừng cung cấp trong danh sách model chuẩn trên giao diện Antigravity, và hạn chế "không dùng Carbon" trước đây đã được gỡ bỏ. Toàn bộ bảng chọn dưới đây sử dụng **đúng tên Model, mức Thinking và lệnh `/` hiện hành của Antigravity**.

### 0.1. Bảng Model & Mức Thinking hỗ trợ trên giao diện Antigravity

| Model trên UI | Mức Thinking hỗ trợ | Thế mạnh & Khi nào nên chọn |
|---|---|---|
| **`Gemini Carbon`** | `Low`, `Medium` *(mặc định)*, `High` *(không có `XHigh`)* | **Suy luận sâu nhất cho bài toán kiến trúc & rủi ro cao:** thiết kế phân hệ API mới, rà soát hợp đồng/bảo mật/RBAC lõi, máy trạng thái & retry/concurrency phức tạp, truy gốc lỗi khó xuyên tầng, kiểm toán toàn hệ thống. |
| **`Gemini Neon`** | `Low`, `Medium`, `High` *(mặc định)*, **`XHigh`** *(Extra High)* | **Model chủ lực cân bằng tốt nhất cho lập trình hằng ngày:** code backend/frontend đa bước, tích hợp API ngoài, Excel/XML, migration DB, viết test & E2E. Mức **`XHigh`** cho độ sâu suy luận rất cao khi cần giải quyết bẫy giao thức hoặc nhiều ca biên. |
| **`Gemini Helium`** | `Low`, `Medium`, `High`, `XHigh` | **Siêu nhanh & tiết kiệm hạn mức (quota):** sửa lỗi cục bộ đã rõ nguyên nhân, bổ sung unit test, cập nhật nhỏ theo đặc tả cố định, chạy nhiều luồng/subagent song song. |
| **`Gemini Hydrogen`** | `Low`, `Medium`, `High`, `XHigh` | **Tốc độ cao, có mặt trên mọi gói (kể cả Free/Starter):** sửa nhãn tiếng Việt/CSS nhẹ, dựng khung ban đầu, cập nhật tài liệu `DEPLOY.md` / `USER-GUIDE.md`, chỉnh cấu hình đơn giản. |
| **`Orchestrator (Neon)`** | *(Tự điều phối Planner `Neon` + Executor `Hydrogen`/`Helium`)* | **Tối ưu tốc độ & hạn mức cho bước dài nhiều file đã chốt rõ đặc tả:** tự dùng `Neon` để khảo sát/lập kế hoạch rồi giao model nhanh viết code & chạy test trong cùng 1 phiên chat. |
| **`Orchestrator (Carbon)`** | *(Tự điều phối Planner `Carbon` + Executor `Hydrogen`/`Helium`)* | **Tối ưu cho bước lớn xuyên suốt `shared` + `server` + `client`:** giữ độ sâu kiến trúc của `Carbon` ở pha lập kế hoạch & gỡ vướng, nhưng tăng tốc đáng kể ở pha sửa nhiều file và chạy bộ test. |

### 0.2. Hướng dẫn chọn Mức Thinking (Effort Level)

| Mức Thinking | Khi nào chọn |
|---|---|
| **`Low`** | Đổi câu chữ, chỉnh nhẹ giao diện/CSS, tra cứu nhanh 1–2 file, không đụng logic nghiệp vụ hay bảo mật. |
| **`Medium`** | Sửa vừa phải có đặc tả rõ ràng: thêm bộ lọc/cột bảng, viết tài liệu, dựng khung cấu hình `.env`, tạo migration đơn giản, viết thêm test cho ca rõ ràng. |
| **`High`** | **Mức chuẩn mặc định cho đa số bước triển khai thực chiến:** xử lý dữ liệu nhiều ca biên, đọc/ghi Excel/XML, repository đồng bộ `InMemory`/`Mssql`, frontend nhiều trạng thái, viết và chạy E2E. |
| **`XHigh`** *(trên `Neon` / `Helium` / `Hydrogen`)* | Khi bài toán có nhiều bẫy giao thức API ngoài, chữ ký/mã hóa, đồng thời/mutex/retry, phân quyền RBAC chống leo thang, hoặc điều tra nguyên nhân gốc lỗi khó mà không chuyển sang `Carbon (High)`. |

### 0.3. Bảng Lệnh `/` (Slash Commands) kèm theo

> **Quy tắc bắt buộc:** Lệnh `/` là phím tắt **do người dùng gõ trực tiếp ở đầu tin nhắn chat** (Agent không thể tự kích hoạt lệnh `/`). Bạn có thể ghép nhiều lệnh ở đầu dòng cách nhau bởi dấu cách (ví dụ: `/plan /grill-me ...`). Trong các khối prompt bên dưới, lệnh `/` khuyên dùng đã được đặt sẵn ở đầu khối để copy-paste ngay; nếu không cần dùng bạn chỉ việc xóa phần `/...` ở đầu dòng.

| Lệnh `/` | Tác dụng | Khi nào nên gắn vào đầu prompt |
|---|---|---|
| **`/grill-me`** | Phỏng vấn tương tác từng câu (kèm phương án gợi ý) để làm rõ yêu cầu, ca biên & bẫy nghiệp vụ trước khi làm | Khởi đầu phân hệ API mới, chốt yêu cầu tính năng lớn, hoặc khi tài liệu gốc còn điểm mơ hồ |
| **`/plan`** | Bắt buộc Agent nghiên cứu mã nguồn và trình kế hoạch chi tiết để bạn duyệt trước khi sửa file | Mọi thay đổi ảnh hưởng nhiều tầng (`shared`/`server`/`client`/`db`), viết đặc tả phân hệ mới, hoặc sửa logic quan trọng |
| **`/plan /grill-me`** | Kết hợp phỏng vấn chốt quyết định + lập kế hoạch kiến trúc đồng thời | **Bộ đôi vàng** cho Bước 0 khi thêm một Phân hệ API mới hoặc thay đổi kiến trúc lớn |
| **`/boost`** | Kích hoạt tư duy sâu đa góc nhìn, lập kế hoạch chiến lược & kiểm chứng nghiêm ngặt | Bước lõi bảo mật/RBAC, giao thức API phức tạp (chữ ký, retry, mutex, idempotency), sửa bug khó, rà soát hợp đồng tài liệu trước khi code |
| **`/goal`** | Chạy tự chủ bền bỉ tới đích không dừng giữa chừng cho tới khi mọi cổng kiểm chứng đạt 100% | Bước dài nhiều đầu việc liên hoàn: code UI + viết test + chụp nhiều ảnh Playwright + cập nhật `USER-GUIDE.md` + chạy toàn bộ bộ test/E2E/audit |
| **`/teamwork`** | Phối hợp đội agent tự chủ chạy song song trên nhiều góc nhìn/phân khu độc lập | Kiểm toán toàn hệ thống nhiều phân hệ, rà soát chéo toàn bộ bộ tài liệu cho phân hệ mới, hoặc refactor quy mô lớn |
| **`/browser`** | Tập trung thao tác, kiểm thử trực quan hoặc xác minh trực tiếp trên trình duyệt web | Khi cần kiểm tra lỗi hiển thị/Network/Console trên giao diện hoặc chụp bộ ảnh nghiệm thu trực quan |
| **`/compact`** | Tóm gọn & nén ngữ cảnh phiên chat hiện tại *(gõ riêng giữa phiên, không đặt đầu prompt)* | Khi phiên chat kéo dài qua nhiều vòng sửa lỗi/chụp ảnh để giải phóng bộ nhớ ngữ cảnh mà không mất mạch việc |
| **`/learn`** | Đúc kết lỗi đã sửa hoặc bẫy kỹ thuật vừa phát hiện thành quy tắc/skill bền vững cho các phiên sau | Ngay sau khi xử lý xong 1 sự cố thực tế hóc búa (như bẫy Excel, bẫy cổng API thật, bẫy IIS/MSSQL) để ghi bền vào `AGENTS.md` / Skills |
| **`/schedule`** | Thiết lập lịch chạy định kỳ hoặc hẹn giờ tự động | Chỉ dùng khi muốn hẹn giờ kiểm tra tự động/nhắc việc theo lịch |

### 0.4. Lưu ý kỹ thuật dùng chung trên môi trường Windows của dự án

- **Shell Windows PowerShell 5.1:** tách các lệnh nối tiếp bằng `;` và kiểm tra `$LASTEXITCODE` (không dùng `&&`).
- **Chạy script TypeScript chuẩn:** `node node_modules/tsx/dist/cli.mjs scripts/<ten-script>.ts`.
- **Cô lập dữ liệu & tiến trình người dùng:**
  - `npm test` mặc định chạy trên `InMemoryRepositories` (hiện `33` file / `473` ca test), tuyệt đối không đụng MSSQL thật.
  - `npm run test:mssql` chạy bộ kiểm thử `MssqlRepositories` (Stateful T-SQL Emulator khi không có `TEST_MSSQL_*`, hoặc DB test khi có cấu hình riêng).
  - `npm run test:e2e` tự chọn 3 cổng loopback trống (`reuseExistingServer: false`) để không xung đột phiên `npm run dev` (`3001`/`5173`).
  - `node scripts/verify-full-system.mjs` chạy đủ **7 cổng kiểm toán** toàn hệ thống mà không làm gián đoạn `npm run dev` hay chạm MSSQL thật.

---

## PHẦN 1 — Bộ Prompt Chỉnh sửa, Bảo trì, Sửa lỗi, RBAC, Kiểm toán & Go-live (Hệ thống `v1.3+` và các phân hệ sau này)

> Mọi chỉnh sửa trên hệ thống hiện tại (**GKSK Lái xe**, **Lưu trú CSLT**, **RBAC**) và **mọi Phân hệ API mới xây dựng sau này** đều tuân thủ **Quy trình Thay đổi An toàn 6 bước (Safe Change Loop)**:
> 1. **Không sửa lan man** ngoài phạm vi yêu cầu, không phá vỡ các phân hệ khác đang ổn định.
> 2. **Tài liệu đi trước (`docs/PROJECT-RULES.md §1.2`)** khi đổi hợp đồng API/schema/quyền/màn hình.
> 3. **Không làm gãy `473+` bài test hiện có** và không vi phạm 20 điều cấm trong `docs/PROJECT-RULES.md` & `AGENTS.md`.
> 4. **Luôn sinh bằng chứng thực tế** vào `docs/evidence/CR-<YYYYMMDD>-<slug>/` (chỉ dùng dữ liệu giả `TEST*`) và **báo cáo đủ 5 mục bắt buộc**.

### Bảng tra nhanh Model, Mức Thinking & Lệnh `/` cho tác vụ hằng ngày

| Mã mẫu | Loại công việc | Model & Thinking khuyên dùng | Phương án tiết kiệm quota | Lệnh `/` kèm theo |
|---|---|---|---|---|
| **1.1** | Thêm / Sửa chức năng đa năng (vừa phải) | **`Gemini Neon (High)`** | `Orchestrator (Neon)` hoặc `Gemini Helium (High)` | *(không bắt buộc; thêm `/plan` nếu sửa ≥ 3 file)* |
| **1.1** | Thêm / Sửa chức năng đa năng (xuyên tầng / phức tạp) | **`Gemini Neon (XHigh)`** hoặc **`Gemini Carbon (High)`** | `Orchestrator (Carbon)` | **`/plan`** *(hoặc `/boost`)* |
| **1.2** | Sửa nhỏ UI / nhãn tiếng Việt / CSS nhẹ | **`Gemini Hydrogen (Medium)`** hoặc **`Gemini Neon (Medium)`** | `Gemini Helium (Medium)` | *(không cần; `/browser` nếu cần soi kỹ giao diện)* |
| **1.2** | Thêm / Sửa màn hình UI phức tạp (Drawer, Modal, lọc, RBAC UI, chụp ảnh) | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | **`/goal`** *(nếu có nhiều trạng thái & nhiều ảnh chụp)* |
| **1.3** | Sửa / Thêm Backend, API ngoài, Excel/XML, DB MSSQL (`shared` + `server`) | **`Gemini Neon (XHigh)`** hoặc **`Gemini Carbon (Medium)`** | `Gemini Neon (High)` | **`/boost`** *(khi đụng giao thức/DB/retry)* |
| **1.4** | Điều tra & Sửa lỗi khó / Bug sản xuất / Flaky test / Lỗi đồng thời | **`Gemini Carbon (High)`** hoặc **`Gemini Neon (XHigh)`** | `Gemini Neon (High)` | **`/boost`** |
| **1.5** | Mở rộng / Tinh chỉnh Phân quyền RBAC (thêm mã quyền, nhóm, ma trận UI) | **`Gemini Carbon (High)`** hoặc **`Gemini Neon (XHigh)`** | `Orchestrator (Carbon)` | **`/boost`** *(hoặc `/plan`)* |
| **1.6** | Kiểm toán & Kiểm chứng toàn diện hệ thống (`verify-full-system.mjs`, `npm audit`) | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | **`/goal`** *(hoặc `/teamwork` cho audit sâu)* |
| **1.7** | Đối chiếu & Nghiệm thu môi trường thật / Go-live Production | **`Gemini Neon (High)`** | `Gemini Neon (Medium)` | **`/plan`** |
| **1.8** | Khảo sát & Phỏng vấn chốt phương án cho thay đổi lớn *(khoan viết code)* | **`Gemini Carbon (High)`** hoặc **`Gemini Neon (XHigh)`** | `Gemini Carbon (Medium)` | **`/plan /grill-me`** |
| **1.9** | Rút kinh nghiệm & cập nhật quy tắc vào `AGENTS.md` / Skills sau khi gỡ bẫy | **`Gemini Neon (Medium)`** | `Gemini Helium (Medium)` | **`/learn`** |

---

### Mẫu 1.1 — Prompt Đa Năng: Thêm / Sửa Chức năng hoặc Sửa Code (Áp dụng cho mọi phân hệ hiện tại & tương lai)
- **Model & Mức Thinking khuyên dùng**:
  - Thay đổi vừa phải (UI, bộ lọc, validate, xuất file): **`Gemini Neon (High)`** *(tiết kiệm quota: `Orchestrator (Neon)` hoặc `Gemini Helium (High)`)*
  - Thay đổi phức tạp xuyên tầng (`shared` + `server` + `client` + DB/API ngoài): **`Gemini Neon (XHigh)`** hoặc **`Gemini Carbon (High)`** *(tiết kiệm quota: `Orchestrator (Carbon)`)*
- **Lệnh `/` kèm theo**:
  - Thay đổi nhỏ/rõ ràng: *(không bắt buộc)*
  - Thay đổi vừa–lớn (≥ 3 file): gắn **`/plan`** ở đầu prompt
  - Thay đổi chạm lõi giao thức/bảo mật/RBAC: gắn **`/boost`** ở đầu prompt

```text
/plan Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard` (nếu liên quan XML/API/Excel/CSLT), đồng thời đọc `AGENTS.md`, `project_context.md`, `docs/PROJECT-RULES.md`, tài liệu đặc tả của phân hệ liên quan (`docs/DATA-SPEC.md`, `docs/API-CONTRACT.md`, `docs/CSLT-SPEC.md`, `docs/ARCHITECTURE.md` hoặc `docs/<MOD>-SPEC.md` nếu là phân hệ mới) và mục mới nhất của `CHANGELOG.md`.

Tôi cần thực hiện yêu cầu thêm/sửa sau đây trong dự án:
- **Phân hệ tác động:** [GKSK Lái xe / Lưu trú CSLT / Phân quyền RBAC / Toàn hệ thống / Phân hệ mới: <TÊN>]
- **Mô tả chi tiết yêu cầu:**
"""
[MÔ TẢ CHI TIẾT YÊU CẦU THÊM / SỬA CHỨC NĂNG HOẶC LỖI CẦN SỬA Ở ĐÂY]
"""

Yêu cầu bạn thực hiện nghiêm ngặt theo **Quy trình Thay đổi An toàn 6 bước** sau (TUYỆT ĐỐI không bỏ bước, không sửa lan man ngoài phạm vi):

1. **Phân tích phạm vi & Kiểm tra xung đột trước khi sửa**:
   - Liệt kê chính xác các file sẽ sửa và các phân hệ/chức năng hiện có có thể bị ảnh hưởng.
   - Đối chiếu với tài liệu đặc tả liên quan, `docs/ARCHITECTURE.md` (RBAC 17+ mã quyền & schema `gksk_*`) và 20 điều cấm ở `docs/PROJECT-RULES.md §3`. Nếu có điểm chưa rõ hoặc có nguy cơ phá vỡ hợp đồng API ngoài, an toàn MSSQL `gksk_*` hay quy tắc RBAC, hãy **dừng lại hỏi tôi trước khi sửa code**.
2. **Tài liệu đi trước (`docs/PROJECT-RULES.md §1.2`)**:
   - Nếu thay đổi làm đổi quy tắc dữ liệu, API nội bộ, mã quyền RBAC, biến `.env`, schema DB hay luồng màn hình, hãy cập nhật các file tương ứng trong `docs/` trước.
3. **Thực thi code tối thiểu & Đúng trọng tâm**:
   - Chỉ sửa đúng hàm/route/component cần thiết; giữ nguyên hành vi mọi phân hệ khác đang hoạt động (đặc biệt: giữ nguyên quy tắc Chỉ-đọc không form nhập liệu ở GKSK Lái xe; giữ nguyên 4 khóa của `GET /api/config`; gắn `requirePermission(...)` trực tiếp trên từng route handler — không dùng `router.use(requirePermission(...))` không prefix).
   - Tuân thủ tuyệt đối: TypeScript `strict` (không `any`), 100% bảng DB có tiền tố `gksk_*` và truy vấn MSSQL dùng `.input()` tham số hóa (đồng bộ cả `InMemoryRepositories` lẫn `MssqlRepositories`), không dùng `window.alert`/`window.confirm`/`dangerouslySetInnerHTML`, không log PII/token/API key/URL query chứa token, không lộ trường nhạy cảm ra danh sách.
4. **Viết Test mới / Test hồi quy & Chạy Cổng chất lượng**:
   - Nếu là sửa lỗi: viết test tái hiện lỗi trước, rồi sửa code để test xanh.
   - Nếu là thêm/sửa chức năng: bổ sung test cho cả ca chuẩn, ca biên và phân quyền RBAC tương ứng.
   - Chạy đầy đủ cổng chất lượng (trên Windows PowerShell 5.1 tách lệnh bằng `;` và kiểm tra `$LASTEXITCODE`): `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` (và `npm run test:mssql` nếu sửa DB/Repo). Bắt buộc xanh 100%, 0 test cũ bị gãy, 0 `skip`/`only`.
5. **Sinh bằng chứng thực tế (`docs/evidence/CR-<YYYYMMDD>-<slug>/`, 100% dữ liệu giả `TEST*`)**:
   - Nếu sửa Giao diện (`client/`): chạy trên `dev:mock` (cô lập cổng, không tắt phiên `npm run dev` của người dùng), dùng Browser Subagent / Playwright thao tác trực tiếp, xác nhận 0 lỗi console, không lộ bí mật trong Network, và **chụp ảnh màn hình thực tế** lưu vào `docs/evidence/CR-<YYYYMMDD>-<slug>/`.
   - Nếu sửa Backend / API / Excel / XML / DB: viết và chạy script kiểm chứng độc lập sinh file mẫu/biên bản thực tế vào `docs/evidence/CR-<YYYYMMDD>-<slug>/`.
6. **Cập nhật `CHANGELOG.md` & Báo cáo 5 mục bắt buộc**:
   - Ghi mục CR mới lên đầu `CHANGELOG.md` (và ghi dòng vào bảng `Thay đổi tài liệu` nếu có sửa `docs/`).
   - Báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc** (1. 📦 File tạo/sửa kèm link; 2. 🛠️ Script/lệnh kiểm chứng & kết quả; 3. 📸 Ảnh chụp màn hình / file mẫu thực tế; 4. 🧪 Kết quả toàn bộ test tự động; 5. 🚦 Bảng xác nhận qua cổng & 0 hồi quy).
```

---

### Mẫu 1.2 — Chuyên biệt: Sửa / Thêm Tính năng Giao diện Web (`client/`)
- **Model & Mức Thinking khuyên dùng**:
  - Sửa nhỏ nhãn/CSS/bố cục nhẹ: **`Gemini Hydrogen (Medium)`** hoặc **`Gemini Neon (Medium)`** *(tiết kiệm quota: `Gemini Helium (Medium)`)*
  - Thêm/sửa tính năng UI hoàn chỉnh (Modal, Drawer, bộ lọc, ẩn/hiện theo RBAC, chụp ảnh): **`Gemini Neon (High)`** *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**:
  - Sửa nhỏ: *(không cần)*
  - Thay đổi lớn cần chụp nhiều ảnh & chạy E2E: **`/goal`** *(hoặc **`/browser`** nếu trọng tâm là soi/kiểm thử trực tiếp trên trình duyệt)*

```text
/goal Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `docs/PROJECT-RULES.md`, `docs/ARCHITECTURE.md` (§4, §4.1, §4.2, §7) và `CHANGELOG.md` (mục mới nhất).

Tôi muốn chỉnh sửa / bổ sung trên giao diện Web (`client/`) nội dung sau:
- **Màn hình / Phân hệ:** [GKSK Danh sách / GKSK Import / Lưu trú CSLT / Quản trị RBAC & Hệ thống / Phân hệ mới: <TÊN>]
- **Yêu cầu chi tiết:**
"""
[MÔ TẢ YÊU CẦU GIAO DIỆN CẦN THÊM / SỬA Ở ĐÂY]
"""

Hãy thực hiện theo đúng quy chuẩn dự án:
1. Chỉ chỉnh sửa các component/page/api client liên quan yêu cầu; giữ nguyên mọi luồng đang ổn định của các phân hệ khác (không tự thêm form nhập liệu cho GKSK Lái xe; banner môi trường của mỗi phân hệ phụ thuộc đúng biến môi trường riêng như `APP_ENV`, `CSLT_ENV` hoặc `<MOD>_ENV`).
2. Tuân thủ chặt bảo mật & RBAC phía giao diện:
   - Ẩn hẳn menu/tab/nút/khối thao tác khi tài khoản thiếu mã quyền tương ứng từ `@gksk/shared/src/rbac` (tuyệt đối không hardcode username admin).
   - Không hiển thị 4 trường nhạy cảm GKSK (`NONGDOCON`, `MATUY`, `LYDO`, `TINHTRANGBENH`) trên bảng danh sách ngoài Drawer chi tiết.
   - Không dùng `window.alert()`, `window.confirm()`, `dangerouslySetInnerHTML`; mọi request ghi đi qua `client/src/api/http.ts` có gắn `X-Requested-With: gksk`.
3. Cập nhật hoặc viết thêm component test (Vitest + Testing Library) bao gồm cả ca ẩn/hiện theo quyền RBAC; chạy cổng `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` (tách bằng `;` trên PowerShell 5.1) xanh 100%.
4. Khởi chạy `dev:mock` cô lập (không tắt tiến trình `npm run dev` trên cổng `3001`/`5173` nếu đang chạy), dùng Browser Subagent / Playwright kiểm tra trực quan giao diện vừa sửa (0 lỗi console, 0 lộ token/bí mật trong Network, chỉ dùng dữ liệu giả `TEST*`) và **chụp ảnh màn hình thực tế** lưu vào `docs/evidence/CR-<YYYYMMDD>-ui-<slug>/`.
5. Nếu thay đổi luồng sử dụng cho người dùng cuối, cập nhật mục tương ứng trong `docs/USER-GUIDE.md`.
6. Cập nhật `CHANGELOG.md` và gửi báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc** kèm link ảnh chụp màn hình thực tế.
```

---

### Mẫu 1.3 — Chuyên biệt: Sửa / Thêm Backend, Giao thức API ngoài, Excel/XML hoặc DB MSSQL (`shared/` + `server/`)
- **Model & Mức Thinking khuyên dùng**: **`Gemini Neon (XHigh)`** hoặc **`Gemini Carbon (Medium)`** *(tiết kiệm quota: `Gemini Neon (High)`)*
- **Lệnh `/` kèm theo**: **`/boost`** *(khi đụng giao thức API ngoài, retry/concurrency, ký số/hash, hoặc migration MSSQL; có thể đổi sang `/plan` nếu chỉ là chỉnh sửa nhẹ)*

```text
/boost Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `docs/PROJECT-RULES.md`, `docs/ARCHITECTURE.md` (§3–§7), và tài liệu đặc tả liên quan (`docs/DATA-SPEC.md`, `docs/API-CONTRACT.md`, `docs/CSLT-SPEC.md`, hoặc `docs/<MOD>-SPEC.md`).

Tôi muốn điều chỉnh / bổ sung ở tầng Nghiệp vụ / Backend (`packages/shared` hoặc `server/`) nội dung sau:
- **Phân hệ / Tầng tác động:** [GKSK / CSLT / RBAC / DB MSSQL / Phân hệ mới: <TÊN>]
- **Yêu cầu chi tiết:**
"""
[MÔ TẢ YÊU CẦU BACKEND / API / EXCEL / XML / DB CẦN THÊM HOẶC SỬA Ở ĐÂY]
"""

Hãy thực hiện cẩn trọng theo đúng hàng rào kỹ thuật của dự án:
1. **Bảo vệ hợp đồng giao thức & dữ liệu**:
   - **GKSK:** giữ nguyên thứ tự 25 thẻ XML BHXH, công thức `msg_id` giờ VN (`UTC+7`), thứ tự 8 khóa `header`, chữ ký Golden Vector, retry giữ nguyên `msg_id`, và round-trip file đối soát 29 cột.
   - **CSLT:** giữ nguyên 2 khóa Basic Auth tách biệt, `soHoChieu` (API 4) vs `soHc` (API 13), kiểm `res.ok && String(body.code) === "200"`, `sanitizeXlsxDataValidations` (`1048576→2000`), không retry khi timeout/5xx, chặn dữ liệu thật ở `CSLT_ENV=demo`, cấm log URL query token API 2/3.
   - **Phân hệ API khác (nếu có):** kiểm tra đúng hợp đồng trong `docs/<MOD>-SPEC.md`, không rò rỉ dữ liệu bệnh nhân thật hay token/API key vào log (`logger.ts`).
2. **Bảo vệ CSDL MSSQL (`gksk_*`) & Repository Parity**:
   - Nếu sửa/thêm bảng: tạo migration mới tuần tự `server/src/db/migrations/00X_<slug>.sql` bọc `IF OBJECT_ID(..., N'U') IS NULL`, 100% tên bảng bắt đầu bằng `gksk_`, 0 `DROP TABLE` / `TRUNCATE`.
   - 100% truy vấn MSSQL dùng `.input('param', sql.Type, value)` (cấm ghép chuỗi SQL); đồng bộ hoàn toàn `InMemoryRepositories` và `MssqlRepositories`; cập nhật `server/src/db/repo.test.ts` và `scripts/test-mssql.ts`.
   - `npm test` mặc định vẫn chỉ chạy trên `InMemoryRepositories`.
3. **Bảo vệ phân quyền RBAC**:
   - Gắn `requirePermission(...)` trực tiếp trên từng route handler (cấm `router.use(requirePermission(...))` không prefix), giữ nguyên đúng 4 khóa của `GET /api/config`.
4. **Tài liệu, Test & Bằng chứng**:
   - Cập nhật file đặc tả trong `docs/` nếu hành vi/schema/API thay đổi.
   - Viết unit test + integration test bao phủ ca chuẩn, ca biên, 2 múi giờ `TZ` (nếu có xử lý ngày/giờ), và spy logger xác nhận 0 rò rỉ PII/bí mật.
   - Viết & chạy script kiểm chứng sinh đầu ra thực tế (`.xml`, `.xlsx`, `.zip`, `.json` hoặc biên bản kiểm tra) vào `docs/evidence/CR-<YYYYMMDD>-backend-<slug>/`.
   - Chạy trọn cổng (tách bằng `;` trên PowerShell 5.1): `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:mssql` (nếu sửa DB/Repo), `npm run build` — xanh 100%, 0 `skip`/`only`.
5. Cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**.
```

---

### Mẫu 1.4 — Chuyên biệt: Điều tra & Sửa Lỗi Khó / Bug Sản Xuất (Root-Cause + Regression Test)
- **Model & Mức Thinking khuyên dùng**: **`Gemini Carbon (High)`** hoặc **`Gemini Neon (XHigh)`** *(tiết kiệm quota: `Gemini Neon (High)`)*
- **Lệnh `/` kèm theo**: **`/boost`**

```text
/boost Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `docs/PROJECT-RULES.md` và mục mới nhất của `CHANGELOG.md`.

Hệ thống đang gặp sự cố / lỗi sau đây (cần truy tận gốc và vá dứt điểm, không vá tạm):
- **Phân hệ / Môi trường gặp lỗi:** [GKSK / CSLT / RBAC / IIS / MSSQL / E2E / Phân hệ mới: <TÊN>] · [Dev / Mock / Production]
- **Triệu chứng, thông báo lỗi & cách tái hiện:**
"""
[DÁN THÔNG BÁO LỖI, MÃ HTTP, BƯỚC THAO TÁC HOẶC ĐOẠN LOG ĐÃ ẨN PII Ở ĐÂY]
"""

Yêu cầu quy trình điều tra & sửa lỗi chuẩn:
1. **Truy nguyên nhân gốc (Root-Cause Analysis)**: đọc thẳng mã nguồn, cấu hình và tài liệu liên quan để chỉ rõ nguyên nhân kỹ thuật thực sự (không đoán mò, không sửa triệu chứng bề mặt). Nếu nguyên nhân liên quan đến dữ liệu/môi trường thật cần xác nhận thêm, dừng lại hỏi tôi trước.
2. **Viết test tái hiện lỗi TRƯỚC khi sửa**: thêm ca test (unit / integration / Playwright) fail đúng triệu chứng trên, khẳng định tái hiện được lỗi một cách ổn định.
3. **Sửa lỗi gọn & an toàn**: áp dụng bản vá sạch nhất, kiểm tra xem cùng mẫu lỗi đó có xuất hiện ở các phân hệ khác trong repo không để vá đồng bộ nếu thuộc phạm vi, và giữ nguyên 100% quy tắc bảo mật/RBAC/MSSQL `gksk_*`.
4. **Xác minh không hồi quy & không đụng môi trường người dùng**:
   - Chạy `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` (và `npm run test:mssql` / `npm run test:e2e` / `node scripts/verify-full-system.mjs` nếu liên quan) — tách bằng `;` trên PowerShell 5.1, xanh 100%, 0 `skip`/`only`.
   - Không tắt phiên `npm run dev` (`3001`/`5173`) của người dùng và tuyệt đối không chạy truy vấn ghi lên MSSQL thật.
5. **Sinh bằng chứng (`docs/evidence/CR-<YYYYMMDD>-fix-<slug>/`)**: viết & chạy script kiểm chứng xác nhận tình huống lỗi đã hết 100% (kèm ảnh chụp màn hình nếu là lỗi UI). Nếu là sự cố triển khai IIS/NSSM/MSSQL đáng lưu ý, cập nhật thêm mục Troubleshooting trong `docs/DEPLOY.md`.
6. Cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. *(Sau khi xong, tôi có thể dùng `/learn` nếu cần lưu bài học lâu dài.)*
```

---

### Mẫu 1.5 — Chuyên biệt: Mở rộng / Tinh chỉnh Hệ thống Phân quyền RBAC
- **Model & Mức Thinking khuyên dùng**: **`Gemini Carbon (High)`** hoặc **`Gemini Neon (XHigh)`** *(tiết kiệm quota: `Orchestrator (Carbon)`)*
- **Lệnh `/` kèm theo**: **`/boost`** *(hoặc **`/plan`** trước khi code nếu thay đổi lớn)*

```text
/boost Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `docs/ARCHITECTURE.md` (§4, §4.1, §4.2, §5), `docs/TEST-PLAN.md` (§9), `docs/PROJECT-RULES.md` và `CHANGELOG.md` (mục mới nhất).

Tôi cần mở rộng / điều chỉnh hệ thống phân quyền RBAC như sau:
"""
[MÔ TẢ MÃ QUYỀN MỚI / NHÓM QUYỀN MỚI / QUY TẮC PHÂN QUYỀN MỚI CẦN THÊM HOẶC SỬA]
"""

Yêu cầu bắt buộc (tuyệt đối không phá vỡ các chốt bảo mật RBAC hiện có):
1. **Đồng bộ Nguồn sự thật duy nhất (`@gksk/shared/src/rbac`)**:
   - Cập nhật `ALL_PERMISSIONS`, `PERMISSION_GROUPS`, `PERMISSION_DEPENDENCIES` (quyền `*.view` là điều kiện của mọi quyền cùng phân hệ), `SYSTEM_ADMIN_PERMISSIONS` (nếu có quyền quản trị mới), `DEFAULT_ROLE_SEEDS` (đảm bảo `super_admin` luôn tự đồng bộ đủ 100% `ALL_PERMISSIONS`).
2. **Bảo toàn 100% chốt bảo mật Backend (`rbacService` & routes)**:
   - Không hardcode username admin ở middleware/UI (chỉ tồn tại duy nhất trong one-time bootstrap `rbac_bootstrap_v1`).
   - Giữ nguyên: tài khoản `.env` (`APP_LOGIN_USER`) là `super_admin` ngầm định (break-glass), cấm gắn ghi đè trên `super_admin` (`400 SUPER_ADMIN_OVERRIDES_NOT_ALLOWED`), kiểm tra `isActive` Realtime ở mọi route nghiệp vụ lẫn `/api/auth/me` & `/api/auth/change-password` (`401 ACCOUNT_DISABLED`), cache TTL 30s + invalidate tức thì + bypass khi login.
   - Giữ nguyên Anti-Lockout (`CANNOT_DISABLE_SELF`, `CANNOT_REVOKE_OWN_ADMIN` cho cả Role lẫn User, `LAST_SUPER_ADMIN_PROTECTED`) và **luật chống leo thang đối xứng** (`PRIVILEGE_ESCALATION_DENIED` trên tập quyền trước & sau sửa cho mọi thao tác User/Role kể cả `POST /api/users` upsert).
   - Gắn `requirePermission(...)` trực tiếp từng route handler, thiếu quyền trả `403 FORBIDDEN_PERMISSION`.
3. **Đồng bộ Giao diện & Tài liệu**:
   - Cập nhật `PermissionMatrix`, `RolesAdminTab`, `UserPermissionsModal`, `SystemAdminModal`, điều hướng `App.tsx` và các nút ẩn/hiện trên phân hệ liên quan.
   - Cập nhật `docs/ARCHITECTURE.md` (§4, §4.1), `docs/TEST-PLAN.md` (§9) và `docs/USER-GUIDE.md`.
4. **Kiểm chứng & Bằng chứng**:
   - Bổ sung test trong `packages/shared/src/rbac/`, `server/src/routes/rbac.test.ts` và `client/src/components/rbac/RbacAdmin.test.tsx`.
   - Chạy `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:mssql`, `npm run build`, `node scripts/verify-RBAC-S3.mjs` (và chụp ảnh bổ sung vào `docs/evidence/CR-<YYYYMMDD>-rbac-<slug>/` nếu có đổi UI).
5. Cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**.
```

---

### Mẫu 1.6 — Chuyên biệt: Kiểm toán & Kiểm chứng Toàn diện Hệ thống (Full-System Audit)
- **Model & Mức Thinking khuyên dùng**: **`Gemini Neon (High)`** *(hoặc **`Gemini Carbon (High)`** nếu kiểm toán bảo mật chuyên sâu)* · *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: **`/goal`** *(hoặc **`/teamwork`** nếu muốn song song hóa rà soát bảo mật + hiệu năng + test + tài liệu trên nhiều phân hệ)*

```text
/goal Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `docs/PROJECT-RULES.md`, `docs/SECURITY-CHECKLIST.md`, `scripts/verify-full-system.mjs` và mục mới nhất của `CHANGELOG.md`.

Hãy thực hiện **Kiểm toán & Kiểm chứng Toàn diện Hệ thống** hiện tại (bao phủ toàn bộ các phân hệ đã có trong repo) mà **tuyệt đối không chạm MSSQL thật trong `.env`** và **không làm gián đoạn phiên `npm run dev` (`3001`/`5173`) nếu đang mở**:

1. **Rà soát & cập nhật `scripts/verify-full-system.mjs`** (nếu có phân hệ mới hoặc script kiểm chứng mới chưa được đưa vào cổng kiểm toán tổng hợp).
2. **Chạy toàn bộ các cổng kiểm chứng độc lập**:
   - Quét tĩnh mã nguồn (0 `dangerouslySetInnerHTML`, 0 `TODO`/`FIXME` mồ côi, 0 `.skip`/`.only`, 0 hardcode admin, 0 `window.alert`/`window.confirm`, 0 `DROP`/`TRUNCATE`, 0 `.env` trong git).
   - Chạy `npm audit --omit=dev` và ghi nhận minh bạch toàn bộ cảnh báo `critical`/`high`/`moderate` (TUYỆT ĐỐI không tự ý chạy `npm audit fix --force`).
   - Chạy `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:mssql` (cô lập bằng env giả), `npm run test:e2e`, `node scripts/verify-full-system.mjs`.
   - Mở và kiểm tra trực quan các ảnh chụp màn hình đại diện mới nhất của từng phân hệ.
3. **Báo cáo & Lưu bằng chứng**:
   - Lưu biên bản và JSON tổng hợp tại `docs/evidence/CR-<YYYYMMDD>-full-system-audit/`.
   - Liệt kê rõ các hạng mục PASS, cảnh báo/nợ kỹ thuật cần theo dõi (nếu có), và đề xuất hướng xử lý an toàn.
   - Cập nhật `CHANGELOG.md` và gửi báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**.
```

---

### Mẫu 1.7 — Chuyên biệt: Đối chiếu & Nghiệm thu Môi trường Thật / Go-live Production
- **Model & Mức Thinking khuyên dùng**: **`Gemini Neon (High)`** *(tiết kiệm quota: `Gemini Neon (Medium)`)*
- **Lệnh `/` kèm theo**: **`/plan`**

```text
/plan Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `docs/DEPLOY.md`, `docs/OPEN-QUESTIONS.md`, `docs/TEST-PLAN.md` và biên bản nghiệm thu gần nhất của phân hệ cần go-live (`docs/evidence/CSLT-S7/CSLT-S7-report.md` hoặc `docs/evidence/<MOD>-S7/`).

Tôi muốn chuẩn bị / thực hiện **Đối chiếu thực tế & Nghiệm thu trước Go-live Production** cho phân hệ:
- **Phân hệ:** [GKSK Lái xe / Lưu trú CSLT (`Q14`, `Q15`, `TEST_MSSQL_*`) / RBAC v1.3 trên MSSQL thật / Phân hệ mới: <TÊN>]
- **Thông tin môi trường / kết quả đối chiếu tôi cung cấp (đã ẩn danh PII thật):**
"""
[DÁN MẪU JSON ẨN DANH, MÃ DANH MỤC THẬT, HOẶC KẾT QUẢ CHẠY `test:mssql` / CHECK-CONNECTION Ở ĐÂY]
"""

Yêu cầu thực hiện an toàn tuyệt đối:
1. **Không gửi dữ liệu thật lên môi trường demo/test** và **không lưu bất kỳ dữ liệu bệnh nhân thật hay bí mật/token/mật khẩu nào** vào mã nguồn, `docs/evidence/`, hay git.
2. Đối chiếu các câu hỏi mở trong `docs/OPEN-QUESTIONS.md` (ví dụ `Q14` mã tỉnh API 7 thật, `Q15` mã giới tính HIS thật, hoặc câu hỏi mở của phân hệ mới):
   - Nếu có điểm khác biệt so với mock/đặc tả hiện tại → đề xuất kế hoạch cập nhật tài liệu + code + test hồi quy tối thiểu.
3. Kiểm tra danh sách trước go-live theo `docs/DEPLOY.md` (quyền SQL Server `db_ddladmin` tạm thời khi chạy migration mới, tạo đủ bảng `gksk_*`, cấu hình `.env` production ép `https://`, tài khoản break-glass `.env`, backup DB & kế hoạch rollback).
4. Tổng hợp biên bản nghiệm thu tại `docs/evidence/CR-<YYYYMMDD>-golive-<slug>/report.md`, cập nhật `docs/OPEN-QUESTIONS.md`, `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**.
```

---

### Mẫu 1.8 — Khảo sát & Phỏng vấn Chốt Phương Án (Dùng cho thay đổi lớn — KHOAN VIẾT CODE)
- **Model & Mức Thinking khuyên dùng**: **`Gemini Carbon (High)`** hoặc **`Gemini Neon (XHigh)`** *(tiết kiệm quota: `Gemini Carbon (Medium)`)*
- **Lệnh `/` kèm theo**: **`/plan /grill-me`**

```text
/plan /grill-me Hãy đọc `AGENTS.md`, `project_context.md`, `docs/PROJECT-RULES.md`, `docs/ARCHITECTURE.md`, `CHANGELOG.md` (mục mới nhất) và các tài liệu đặc tả liên quan.

Tôi đang dự định thêm / sửa chức năng lớn sau đây:
"""
[MÔ TẢ Ý TƯỞNG HOẶC THAY ĐỔI LỚN BẠN MUỐN LÀM]
"""

**KHOAN VIẾT CODE VÀ KHOAN SỬA FILE.** Trong phiên này, hãy giúp tôi:
1. Khảo sát mã nguồn hiện tại và chỉ rõ chính xác các phân hệ, bảng DB `gksk_*`, mã quyền RBAC, endpoint API và màn hình UI bị ảnh hưởng.
2. Phỏng vấn tôi từng câu ngắn gọn (kèm phương án khuyên dùng) để chốt dứt điểm mọi quyết định thiết kế, ca biên, bẫy giao thức API ngoài, phân quyền RBAC và cách xử lý tương thích ngược.
3. Sau khi chốt hết các câu hỏi, lập phương án kiến trúc & kế hoạch chia nhỏ từng bước (mỗi bước có đầu ra, test, bằng chứng `docs/evidence/` và điều kiện qua cổng) để tôi duyệt trước khi bắt đầu sửa tài liệu và viết code.
```

---

### Mẫu 1.9 — Đúc kết Bài học & Cập nhật Quy tắc bền vững sau sự cố / bẫy kỹ thuật mới
- **Model & Mức Thinking khuyên dùng**: **`Gemini Neon (Medium)`** *(tiết kiệm quota: `Gemini Helium (Medium)`)*
- **Lệnh `/` kèm theo**: **`/learn`**

```text
/learn Từ lỗi / bẫy kỹ thuật / quy ước triển khai chúng ta vừa giải quyết xong, hãy rà soát xem cần bổ sung ngắn gọn, không trùng lặp vào các tệp quy tắc nào của dự án (`AGENTS.md`, `docs/PROJECT-RULES.md`, `.agents/skills/gksk-protocol-guard/SKILL.md`, `.agents/skills/gksk-step-runner/SKILL.md`, hoặc `docs/DEPLOY.md`) để mọi phiên làm việc sau (và mọi phân hệ API về sau) tự động tránh lặp lại lỗi này. Trình bày rõ phần đề xuất thêm trước khi áp dụng và ghi nhận vào bảng `Thay đổi tài liệu` của `CHANGELOG.md`.
```

---

## PHẦN 2 — Playbook & Bộ Prompt Chuẩn Xây Dựng Phân Hệ API Mới (Tái sử dụng cho tương lai)

> **Mục đích:** Khi bệnh viện/đơn vị cần tích hợp thêm **Phân hệ API thứ 3, thứ 4, ...** vào cùng nền tảng webapp này (ví dụ: **Liên thông Đơn thuốc Quốc gia**, **Cổng BHXH / XML 130**, **Giấy chứng sinh / Giấy báo tử**, **Báo cáo Sở/Bộ Y tế**, **Tích hợp API HIS/LIS/RIS mới**...), bạn chỉ cần áp dụng đúng **Lộ trình 10 bước chuẩn** dưới đây (đã được kiểm chứng thành công tuyệt đối qua GKSK `S0`–`S19`, CSLT `CSLT-S1`–`CSLT-S7` và RBAC `RBAC-S1`–`RBAC-S3`).

### 2.1. Kiến trúc nền tảng dùng chung mọi Phân hệ API mới phải bám theo

1. **Độc lập nghiệp vụ, dùng chung hạ tầng cốt lõi:**
   - Dùng chung xác thực đa người dùng (`dbo.gksk_users` + dự phòng `.env`), **RBAC động** (`@gksk/shared/src/rbac` + `rbacService` + `requirePermission(...)` gắn trực tiếp từng route handler), `logger.ts` (`pino` redact), `errorHandler.ts`, `SystemAdminModal`, `tools/mock-gksk-api`, `scripts/dev-mock.mjs` và `scripts/verify-full-system.mjs`.
   - Không sửa vỡ `GET /api/config` (giữ đúng 4 khóa gốc); thông tin môi trường riêng của phân hệ mới (`<mod>Env`, `<mod>BaseUrlHost`, trạng thái cấu hình) trả qua endpoint riêng `/api/<mod>/session` hoặc `/api/<mod>/config-status`.
2. **An toàn CSDL MSSQL (`gksk_<mod>_*`):**
   - Mọi bảng mới đều mang tiền tố `gksk_<mod>_*` trong file migration tuần tự `server/src/db/migrations/00X_<mod>.sql` (`IF OBJECT_ID(..., N'U') IS NULL`, 0 `DROP`/`TRUNCATE`, 100% `.input()` tham số hóa).
   - Đồng bộ tuyệt đối `InMemoryRepositories` (cho `npm test`) + `MssqlRepositories` + `repo.test.ts` + `scripts/test-mssql.ts`.
3. **An toàn Môi trường & Dữ liệu bệnh nhân:**
   - Biến môi trường riêng `<ENV_PREFIX>_ENV=demo|production` **độc lập với `APP_ENV`**.
   - Bắt buộc `https://` khi `<ENV_PREFIX>_ENV=production` (chỉ miễn `http://` loopback `127.0.0.1`/`localhost`/`::1` khi `APP_ENV=test` để chụp ảnh banner production trên `dev:mock`).
   - Chặn cứng gửi dữ liệu thật ở môi trường `demo`/`test` (chỉ nhận bản ghi có tiền tố giả `TEST*`); mọi ảnh/log/file trong `docs/evidence/<MOD>-*` **100% chỉ chứa dữ liệu giả**.
4. **Hàng rào giao thức API ngoài (kiểm tra bắt buộc khi thiết kế):**
   - Cơ chế xác thực (Bearer / OAuth2 per-user RAM vs tài khoản máy chủ `.env` / Basic Auth / API Key / chữ ký RSA-HMAC) & cơ chế Refresh Mutex / Revoke / cache token.
   - Quy ước phản hồi (HTTP 200 nhưng body chứa `code !== 200` hoặc `status === 'rejected'`).
   - Chính sách lỗi mạng / timeout / `5xx`: **Có `msg_id` idempotent** (được gọi `status` trước rồi retry giữ nguyên `msg_id`) **hay KHÔNG idempotent** (như CSLT — dừng ngay, cấm tự retry/tách lẻ khi timeout/5xx để tránh ghi đúp).
   - Giới hạn tốc độ (`rate limit` / `batchSize` / `Retry-After`) & khôi phục trạng thái `sending` khi khởi động lại server (`recover<Mod>OnStartup()`).
   - Cô lập trường nội bộ (không gửi mã nội bộ HIS/DB ra cổng ngoài hoặc file mẫu cổng ngoài) & che tuyệt đối PII/bí mật/URL query token trong `logger.ts`.

### 2.2. Bảng Biến thay thế nhanh trước khi Copy-Paste

Trước khi dán các prompt ở mục `2.4`, bạn chỉ cần thay nhanh các biến trong ngoặc vuông `[...]` sau:

| Biến thay thế | Ý nghĩa | Ví dụ minh họa (Liên thông Đơn thuốc QG) |
|---|---|---|
| `[TEN_PHAN_HE]` | Tên hiển thị tiếng Việt của phân hệ mới | `Liên thông Đơn thuốc Quốc gia` |
| `[MA_PHAN_HE]` | Mã viết tắt chữ HOA dùng đặt tên bước & tài liệu | `DTQG` |
| `[MOD]` | Mã viết thường dùng cho thư mục, route, tiền tố bảng & mã quyền | `dtqg` |
| `[ENV_PREFIX]` | Tiền tố biến môi trường trong `.env` | `DTQG` (`DTQG_ENV`, `DTQG_BASE_URL`...) |
| `[CONG_API_NGOAI]` | Tên hệ thống/cổng API đích & tài liệu đặc tả gốc | `Cổng Đơn thuốc Quốc gia Bộ Y tế v2.x` |
| `[NGUON_DU_LIEU]` | Nguồn nạp dữ liệu (API HIS, file Excel/XML, hoặc cả hai) | `API HIS (/api/baocaobv/donthuoc) & Import Excel` |
| `[TAI_LIEU_GOC]` | Đường dẫn file tài liệu/Postman/mẫu Excel gốc chép vào `docs/reference/` | `docs/reference/tai_lieu_api_dtqg_v2.md` |
| `[MIGRATION_SO]` | Số thứ tự file migration SQL kế tiếp (sau `004_rbac.sql` là `005`) | `005` (`005_dtqg.sql`) |
| `[ROUTE_CLIENT]` | Đường dẫn trang mới trên React Router | `/dtqg` |

### 2.3. Bảng tổng hợp Lộ trình 10 bước chuẩn cho Phân hệ API Mới (`M0a`–`M0c` & `S1`–`S7`)

| Giai đoạn | Bước | Nội dung cốt lõi | Model & Thinking khuyên dùng | Phương án tiết kiệm quota | Lệnh `/` kèm theo |
|---|---|---|---|---|---|
| **A. Thiết kế & Khóa hợp đồng** | **`[MA_PHAN_HE]-M0a`** | Nạp tài liệu gốc vào `docs/reference/` & Phỏng vấn chốt toàn bộ kiến trúc, bẫy API, DB & RBAC | **`Gemini Carbon (High)`** | `Gemini Neon (XHigh)` | **`/plan /grill-me`** |
| **A. Thiết kế & Khóa hợp đồng** | **`[MA_PHAN_HE]-M0b`** | Tài liệu đi trước: viết `docs/[MA_PHAN_HE]-SPEC.md` & đồng bộ toàn bộ bộ tài liệu dự án (`ARCHITECTURE`, `IMPLEMENTATION-PLAN`, `TEST-PLAN`, `AGENTS`, Skills...) | **`Gemini Neon (High)`** | `Gemini Carbon (Medium)` | **`/plan`** |
| **A. Thiết kế & Khóa hợp đồng** | **`[MA_PHAN_HE]-M0c`** | Rà soát chéo & Khóa hợp đồng tài liệu trước khi code (Doc Audit — vá toàn bộ mâu thuẫn & bẫy tích hợp) | **`Gemini Carbon (High)`** | `Gemini Neon (XHigh)` | **`/boost`** *(hoặc `/teamwork`)* |
| **B. Triển khai từng bước** | **`[MA_PHAN_HE]-S1`** | Cấu hình `.env` (`[ENV_PREFIX]_*`), Logger redact PII/bí mật, Shared core (`shared/src/[MOD]/`) & Mở rộng mã quyền RBAC (`[MOD].*`) | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | *(không bắt buộc; `/plan` nếu nhiều ca biên)* |
| **B. Triển khai từng bước** | **`[MA_PHAN_HE]-S2`** | CSDL MSSQL (`[MIGRATION_SO]_[MOD].sql` bảng `gksk_[MOD]_*`), Đồng bộ `InMemory`/`Mssql`, `repo.test.ts` & `scripts/test-mssql.ts` | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | *(không bắt buộc)* |
| **B. Triển khai từng bước** | **`[MA_PHAN_HE]-S3`** | Mở rộng `mock-gksk-api`, Cô lập `scripts/dev-mock.mjs`, API Client(s) (Auth, Token/Mutex, Timeout, Retry/Idempotency, Cấm log bí mật) | **`Gemini Carbon (High)`** hoặc **`Gemini Neon (XHigh)`** | `Orchestrator (Carbon)` | **`/boost`** |
| **B. Triển khai từng bước** | **`[MA_PHAN_HE]-S4`** | Đồng bộ Nguồn dữ liệu (API HIS nội bộ / Đọc-Xuất Excel hoặc XML, chống OOM, chuẩn hóa, chống trùng / Merge, cô lập trường nội bộ) | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | *(tùy chọn `/plan`)* |
| **B. Triển khai từng bước** | **`[MA_PHAN_HE]-S5`** | Business Service (máy trạng thái, `dryRun`/`confirmProduction`, khóa demo, `recoverOnStartup`), Routes `/api/[MOD]/*` gắn `requirePermission` từng route & Cấu hình nóng | **`Gemini Carbon (Medium)`** hoặc **`Gemini Neon (XHigh)`** | `Gemini Neon (High)` | **`/boost`** |
| **B. Triển khai từng bước** | **`[MA_PHAN_HE]-S6`** | Frontend phân hệ (`[ROUTE_CLIENT]`, Banner `[ENV_PREFIX]_ENV`, Ẩn/hiện UI theo RBAC, Drawer chi tiết, `SystemAdminModal`, chụp đủ ảnh Playwright `TEST*`) | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | **`/goal`** |
| **B. Triển khai từng bước** | **`[MA_PHAN_HE]-S7`** | E2E toàn trình trên `dev:mock` (`scripts/verify-[MA_PHAN_HE]-S7.mjs`), Quét log 0 rò rỉ, Ghép vào `verify-full-system.mjs`, Cập nhật `USER-GUIDE.md` & `DEPLOY.md`, Checklist Go-live | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | **`/goal`** |

> **Lưu ý linh hoạt:** Nếu phân hệ API mới **không có Excel/XML và không có nguồn kéo HIS phức tạp**, có thể gộp hoặc tinh giản Bước `S4` ngay trong giai đoạn chốt kế hoạch `M0a`–`M0b`. Tuyệt đối **không bỏ qua** các bước `M0a`–`M0c` (Khóa tài liệu đi trước) và `S7` (E2E + Quét bảo mật + Ghép cổng kiểm toán tổng).

---

### 2.4. Bộ 10 Prompt Copy-Paste Chuẩn cho Phân Hệ API Mới

#### Bước `[MA_PHAN_HE]-M0a` — Khảo sát Tài liệu gốc & Phỏng vấn Chốt Kiến trúc Phân hệ API mới
- **Model & Mức Thinking khuyên dùng**: **`Gemini Carbon (High)`** *(tiết kiệm quota: `Gemini Neon (XHigh)`)*
- **Lệnh `/` kèm theo**: **`/plan /grill-me`**

```text
/plan /grill-me Hãy đọc `AGENTS.md`, `project_context.md`, `docs/PROJECT-RULES.md`, `docs/ARCHITECTURE.md`, `CHANGELOG.md` (mục mới nhất) và toàn bộ tài liệu gốc tôi đã đặt tại `[TAI_LIEU_GOC]`.

Tôi muốn thiết kế và tích hợp thêm một **Phân hệ API mới** vào hệ thống hiện tại:
- **Tên phân hệ:** `[TEN_PHAN_HE]` (mã: `[MA_PHAN_HE]` / `[MOD]`)
- **Cổng API đích:** `[CONG_API_NGOAI]`
- **Nguồn dữ liệu vào:** `[NGUON_DU_LIEU]`
- **Mục tiêu nghiệp vụ & phạm vi mong muốn:**
"""
[MÔ TẢ NGẮN GỌN LUỒNG NGHIỆP VỤ: NẠP DỮ LIỆU → KIỂM TRA/ĐỐI SOÁT → ĐẨY CỔNG / TRA TRẠNG THÁI / HỦY / CẬP NHẬT → XUẤT FILE BÁO CÁO]
"""

**KHOAN VIẾT CODE VÀ KHOAN SỬA FILE TÀI LIỆU.** Hãy:
1. Đọc kỹ tài liệu gốc `[TAI_LIEU_GOC]`, phân tích toàn bộ endpoint, payload, cơ chế xác thực, mã lỗi/cảnh báo, giới hạn kích thước/tốc độ và các **bẫy giao thức tiềm ẩn** (HTTP 200 nhưng body lỗi, lệch tên trường giữa các API, idempotency vs cấm retry khi timeout/5xx, định dạng ngày giờ UTC+7, múi giờ, ký số/hash, file mẫu Excel/XML).
2. Phỏng vấn tôi từng câu (mỗi câu kèm phương án khuyên dùng) để chốt dứt điểm các quyết định thiết kế:
   - Phạm vi v1 (chỉ-đọc sửa qua Excel/nguồn hay cho sửa nhanh trong Drawer đối với bản ghi chưa đẩy?).
   - Cơ chế xác thực cổng ngoài (tài khoản hệ thống trong `.env` hay phiên đăng nhập từng nhân viên trên RAM?).
   - Quy tắc định danh & chống trùng bản ghi (`record_key`, ghi đè thông minh hay Non-empty Merge?).
   - Bảng MSSQL mới (`gksk_[MOD]_*`) và các mã quyền RBAC mới (`[MOD].view`, `[MOD].*`, `system.config_[MOD]`) + cập nhật nhóm quyền mặc định.
   - Quy tắc an toàn môi trường `[ENV_PREFIX]_ENV=demo|production` (chặn dữ liệu thật ở `demo`, dấu hiệu nhận diện bản ghi giả `TEST*`).
   - Những điểm còn thiếu/mâu thuẫn trong tài liệu gốc cần đưa vào `docs/OPEN-QUESTIONS.md`.
3. Sau khi tôi trả lời xong tất cả câu hỏi, tóm tắt lại bảng Quyết định đã chốt và đề xuất lộ trình chia bước `[MA_PHAN_HE]-S1` → `[MA_PHAN_HE]-S7` để tôi phê duyệt trước khi sang bước viết đặc tả `[MA_PHAN_HE]-M0b`.
```

---

#### Bước `[MA_PHAN_HE]-M0b` — Tài liệu đi trước: Viết Đặc tả & Đồng bộ Bộ Tài liệu Dự án
- **Model & Mức Thinking khuyên dùng**: **`Gemini Neon (High)`** *(tiết kiệm quota: `Gemini Carbon (Medium)`)*
- **Lệnh `/` kèm theo**: **`/plan`**

```text
/plan Hãy đọc `AGENTS.md`, `project_context.md`, `docs/PROJECT-RULES.md`, `docs/ARCHITECTURE.md`, `docs/IMPLEMENTATION-PLAN.md`, `docs/TEST-PLAN.md`, `docs/CSLT-SPEC.md` (để tham khảo chuẩn trình bày đặc tả phân hệ) và bảng quyết định đã chốt ở bước `[MA_PHAN_HE]-M0a`.

Thực hiện **Tài liệu đi trước (`docs/PROJECT-RULES.md §1.2`)** cho phân hệ **`[TEN_PHAN_HE]` (`[MA_PHAN_HE]`)** — **CHƯA VIẾT CODE NGHIỆP VỤ**:
1. Đảm bảo tài liệu/mẫu gốc được giữ nguyên chỉ-đọc trong `docs/reference/` (và file mẫu Excel/XML runtime nếu có được đặt tại `server/assets/[MOD]-templates/`).
2. Tạo mới **`docs/[MA_PHAN_HE]-SPEC.md`** đặc tả trọn vẹn: mục tiêu & phạm vi, nguồn dữ liệu & luật chuẩn hóa/kiểm tra/chống trùng, schema bảng MSSQL `gksk_[MOD]_*`, hợp đồng chi tiết từng API ngoài (URL, Auth, payload, mã lỗi, retry/idempotency, bẫy giao thức), hợp đồng endpoint nội bộ `/api/[MOD]/*`, luồng UI (`[ROUTE_CLIENT]`), quy tắc bảo mật/redact log và môi trường `[ENV_PREFIX]_ENV`.
3. Cập nhật đồng bộ các tài liệu dự án:
   - `docs/ARCHITECTURE.md` (sơ đồ phân hệ, cây thư mục, bảng endpoint + mã quyền RBAC mới `[MOD].*`, cập nhật tổng số bảng `gksk_*`).
   - `docs/IMPLEMENTATION-PLAN.md` (bổ sung chi tiết từng bước `[MA_PHAN_HE]-S1` → `[MA_PHAN_HE]-S7` có đủ `📦`, `🧪`, `📸` và `🚦`).
   - `docs/TEST-PLAN.md` (bổ sung ma trận kiểm thử chi tiết cho phân hệ `[MA_PHAN_HE]`).
   - `docs/OPEN-QUESTIONS.md` (ghi rõ mọi điểm cần đối chiếu thực tế trước go-live).
   - `AGENTS.md`, `project_context.md`, `docs/PROJECT-RULES.md`, `.agents/skills/gksk-step-runner/SKILL.md`, `.agents/skills/gksk-protocol-guard/SKILL.md`, `.env.example`, `docs/DEPLOY.md`.
   - `CHANGELOG.md` (ghi dòng đầy đủ vào bảng `Thay đổi tài liệu`).
4. Trình bày danh sách toàn bộ file tài liệu đã tạo/cập nhật kèm các điểm cần tôi rà soát lại trước khi chạy bước Doc Audit `[MA_PHAN_HE]-M0c`.
```

---

#### Bước `[MA_PHAN_HE]-M0c` — Rà soát Chéo & Khóa Hợp đồng Tài liệu trước khi Code (Pre-code Doc Audit)
- **Model & Mức Thinking khuyên dùng**: **`Gemini Carbon (High)`** *(tiết kiệm quota: `Gemini Neon (XHigh)`)*
- **Lệnh `/` kèm theo**: **`/boost`** *(hoặc **`/teamwork`** nếu muốn nhiều agent rà song song theo 4 góc: Giao thức API, DB/MSSQL, RBAC/Bảo mật, UI/Test)*

```text
/boost Hãy đọc toàn bộ bộ tài liệu vừa cập nhật cho phân hệ **`[TEN_PHAN_HE]` (`[MA_PHAN_HE]`)** gồm `docs/[MA_PHAN_HE]-SPEC.md`, `docs/ARCHITECTURE.md`, `docs/IMPLEMENTATION-PLAN.md`, `docs/TEST-PLAN.md`, `docs/OPEN-QUESTIONS.md`, `AGENTS.md`, `docs/PROJECT-RULES.md`, `.agents/skills/*/SKILL.md` và đối chiếu trực tiếp với tài liệu gốc `[TAI_LIEU_GOC]` cùng mã nguồn hiện tại (`server/src/app.ts`, `server/src/db/repo.test.ts`, `server/src/routes/auth.test.ts`, `packages/shared/src/rbac/`).

Thực hiện **Kiểm toán & Khóa Hợp đồng Tài liệu trước khi bắt đầu code (`[MA_PHAN_HE]-M0c`)** — **CHƯA VIẾT CODE NGHIỆP VỤ**:
1. Soát từng trường dữ liệu, tên khóa JSON, mã danh mục, kiểu dữ liệu, cấu trúc file Excel/XML mẫu (nếu có, kiểm tra cả nguy cơ OOM `exceljs` / dòng trống / tên sheet) với tài liệu gốc `[TAI_LIEU_GOC]`.
2. Soát các bẫy tích hợp với hệ thống hiện tại:
   - `GET /api/config` vẫn giữ nguyên đúng 4 khóa gốc?
   - Quyền RBAC mới có tuân thủ `PERMISSION_DEPENDENCIES` (`[MOD].*` → `[MOD].view`), tự đồng bộ `super_admin`, gắn `requirePermission` trực tiếp từng route handler, và luật chống leo thang đối xứng?
   - `server/src/db/repo.test.ts` (số file migration, danh sách `GKSK_TABLE_NAMES`, số chỉ mục, kiểm tra `DELETE WHERE`) và `scripts/test-mssql.ts` có được ghi chú cập nhật rõ trong `S2`?
   - `scripts/dev-mock.mjs` có cô lập tuyệt đối `[ENV_PREFIX]_BASE_URL` & bí mật giả để không chạm cổng thật khi dev/test?
   - `logger.ts` có liệt kê đủ khóa bí mật & PII mới (gồm cả chống log URL query chứa token)?
3. Lập bảng tất cả lỗ hổng / mâu thuẫn / thiếu sót phát hiện được; sửa dứt điểm trong bộ tài liệu (nếu rõ ràng) hoặc liệt kê câu hỏi cần tôi chốt (nếu là quyết định nghiệp vụ).
4. Cập nhật `CHANGELOG.md` xác nhận trạng thái **Sẵn sàng bắt đầu code `[MA_PHAN_HE]-S1`**.
```

---

#### Bước `[MA_PHAN_HE]-S1` — Cấu hình `.env`, Logger Redact, Shared Core & Mở rộng Mã quyền RBAC
- **Model & Mức Thinking khuyên dùng**: **`Gemini Neon (High)`** *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: *(Không bắt buộc; thêm `/plan` ở đầu nếu logic chuẩn hóa/validate có nhiều ca biên)*

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `project_context.md`, `CHANGELOG.md`, `docs/[MA_PHAN_HE]-SPEC.md`, `docs/ARCHITECTURE.md` (§4.1, §4.2), `docs/IMPLEMENTATION-PLAN.md` (mục `[MA_PHAN_HE]-S1`) và `docs/TEST-PLAN.md`.

Thực hiện DUY NHẤT bước **`[MA_PHAN_HE]-S1` — Cấu hình (`[ENV_PREFIX]_*`), Logger Redact, Shared Core & Mở rộng RBAC**:
1. Mở rộng `server/src/config.ts` và `.env.example` đọc đầy đủ biến tùy chọn `[ENV_PREFIX]_*` (bằng `zod`, fail-fast rõ tên biến sai; khi `[ENV_PREFIX]_ENV=production` bắt buộc `https://`, chỉ miễn `http://` loopback `127.0.0.1`/`localhost`/`::1` khi `APP_ENV=test` để chạy `dev:mock`). Khi bỏ trống biến phân hệ mới, toàn bộ phân hệ cũ (GKSK, CSLT, RBAC) vẫn khởi động và xanh 100%.
2. Mở rộng `REDACT_PATHS` trong `server/src/logger.ts` che toàn bộ bí mật (API key, Basic Auth, token, khóa ký, mật khẩu) và trường PII của `[TEN_PHAN_HE]` theo `docs/[MA_PHAN_HE]-SPEC.md`.
3. Tạo `packages/shared/src/[MOD]/{types,catalogs,normalize,validate,index}.ts` và re-export tại `packages/shared/src/index.ts` (hàm thuần không I/O, xử lý ngày giờ theo `UTC+7`, nhận `now`/`today` qua tham số để test ổn định ở nhiều múi giờ `TZ`, hàm kiểm tra bản ghi giả an toàn cho môi trường demo `isDemoSafe...`).
4. Mở rộng `packages/shared/src/rbac/permissions.ts`: bổ sung các mã quyền chuẩn `[MOD].*` (và `system.config_[MOD]` nếu có), bổ sung `PERMISSION_DEPENDENCIES` (`[MOD].*` → `[MOD].view`), cập nhật `PERMISSION_GROUPS`, `SYSTEM_ADMIN_PERMISSIONS` và `DEFAULT_ROLE_SEEDS` (đảm bảo `super_admin` tự động đủ 100% `ALL_PERMISSIONS`).
5. Viết bộ unit test data-driven bao phủ toàn bộ ma trận `S1` (chạy xanh ở cả 2 múi giờ `TZ=Asia/Ho_Chi_Minh` và `TZ=America/Los_Angeles`) + test redact logger + test RBAC mới.
6. Viết & chạy script kiểm chứng `node node_modules/tsx/dist/cli.mjs scripts/verify-[MA_PHAN_HE]-S1.ts` lưu vào `docs/evidence/[MA_PHAN_HE]-S1/verify-output.txt`.
7. Chạy cổng chất lượng (tách bằng `;` trên Windows PowerShell 5.1): `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` — xanh 100% (0 `skip`/`only`). Cập nhật `CHANGELOG.md` và báo cáo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang `[MA_PHAN_HE]-S2`.
```

---

#### Bước `[MA_PHAN_HE]-S2` — CSDL MSSQL (`[MIGRATION_SO]_[MOD].sql`) & Đồng bộ Repository
- **Model & Mức Thinking khuyên dùng**: **`Gemini Neon (High)`** *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: *(Không bắt buộc)*

```text
Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md` (§3), `CHANGELOG.md`, `docs/[MA_PHAN_HE]-SPEC.md`, `docs/ARCHITECTURE.md` (§5), `docs/IMPLEMENTATION-PLAN.md` (mục `[MA_PHAN_HE]-S2`) và `server/src/db/repo.test.ts`.

Thực hiện DUY NHẤT bước **`[MA_PHAN_HE]-S2` — CSDL MSSQL (`[MIGRATION_SO]_[MOD].sql`) & Đồng bộ Repository**:
1. Tạo `server/src/db/migrations/[MIGRATION_SO]_[MOD].sql` với 100% bảng mới mang tiền tố `gksk_[MOD]_*`, bọc `IF OBJECT_ID(..., N'U') IS NULL`, khóa ngoại `ON DELETE CASCADE` phù hợp, chỉ mục `ix_gksk_[MOD]_*`, tuyệt đối 0 câu lệnh `DROP`/`TRUNCATE`.
2. Mở rộng `server/src/db/types.ts` (cập nhật `GKSK_TABLE_NAMES` đúng thứ tự tạo bảng và bổ sung repository interface mới vào `DbRepositories`, gồm cả hàm khôi phục `sending` lúc khởi động nếu có) và cài đặt đồng bộ 100% trên cả `InMemoryRepositories` (bao gồm `resetAll()` cho E2E) lẫn `MssqlRepositories` (100% câu SQL dùng `.input('param', sql.Type, value)`, cấm ghép chuỗi SQL).
3. Gắn gọi hàm khôi phục trạng thái lúc khởi động vào `server/src/index.ts` (nếu có) và cập nhật log tổng số bảng `gksk_*`.
4. Cập nhật `server/src/db/repo.test.ts` (số file migration, danh sách `GKSK_TABLE_NAMES`, số chỉ mục, kiểm tra an toàn `DELETE WHERE` tham số hóa, cộng thêm contract test cho toàn bộ repo mới) và cập nhật `scripts/test-mssql.ts` (Stateful T-SQL Emulator hỗ trợ đầy đủ tổng số bảng `gksk_*` mới).
5. Viết & chạy script kiểm chứng `node node_modules/tsx/dist/cli.mjs scripts/verify-[MA_PHAN_HE]-S2.ts` (quét tĩnh SQL + chạy contract test) lưu vào `docs/evidence/[MA_PHAN_HE]-S2/verify-output.txt`.
6. Chạy cổng chất lượng (PowerShell 5.1 tách bằng `;`): `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:mssql`, `npm run build` — xanh 100%, không chạm MSSQL thật. Cập nhật `CHANGELOG.md` và báo cáo 5 mục bắt buộc. Không làm sang `[MA_PHAN_HE]-S3`.
```

---

#### Bước `[MA_PHAN_HE]-S3` — Mock API Server, Cô lập `dev:mock` & Client gọi API ngoài
- **Model & Mức Thinking khuyên dùng**: **`Gemini Carbon (High)`** hoặc **`Gemini Neon (XHigh)`** *(tiết kiệm quota: `Orchestrator (Carbon)`)*
- **Lệnh `/` kèm theo**: **`/boost`**

```text
/boost Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/[MA_PHAN_HE]-SPEC.md`, `[TAI_LIEU_GOC]`, `docs/IMPLEMENTATION-PLAN.md` (mục `[MA_PHAN_HE]-S3`) và `docs/TEST-PLAN.md`.

Thực hiện DUY NHẤT bước **`[MA_PHAN_HE]-S3` — Mock API Server, Cô lập `dev:mock` & Client gọi API ngoài (`[CONG_API_NGOAI]`)**:
1. Mở rộng `tools/mock-gksk-api` giả lập đầy đủ các endpoint nguồn/đích của `[TEN_PHAN_HE]` theo đúng hợp đồng `docs/[MA_PHAN_HE]-SPEC.md` (gồm cả kịch bản HTTP 200 kèm mã lỗi nghiệp vụ trong body, kiểm xác thực, giả lập lỗi `timeout`/`5xx`/`429`/`401`/`403`/`400`, và kiểm tra đúng từng tên trường nhạy bẫy).
2. Cập nhật `scripts/dev-mock.mjs` tự động ghi đè `[ENV_PREFIX]_BASE_URL` (và URL nguồn HIS nếu có) về `http://127.0.0.1:<mockPort>`, đặt `[ENV_PREFIX]_ENV=demo` mặc định (cho phép ghi đè `production` khi chụp ảnh banner ở `S6`) và gán khóa bí mật giả — đảm bảo `npm run dev:mock` tuyệt đối không bao giờ chạm máy chủ thật dù `.env` đang trỏ thật.
3. Xây dựng lớp giao tiếp `server/src/[MOD]/*Client.ts` (và `SessionStore` RAM có Refresh Mutex + Auto Revoke nếu dùng phiên theo user):
   - Timeout bằng `AbortController`, kiểm tra đồng thời `res.ok` và mã kết quả trong body JSON/XML.
   - Cài đặt chính xác chính sách Retry / Idempotency / Batching / Rate-limit theo `docs/[MA_PHAN_HE]-SPEC.md` (phân biệt rõ giữa API idempotent được retry giữ nguyên mã giao dịch vs API không idempotent buộc dừng ngay khi timeout/5xx).
   - **TUYỆT ĐỐI không log token, Basic Auth, API key, payload chứa PII hay full URL/query string chứa bí mật.**
4. Viết bộ integration test với Mock Server phủ toàn bộ kịch bản bình thường & lỗi mạng/xác thực/rate-limit (dùng đồng hồ/`sleep` giả cho test nhanh) + spy logger khẳng định 0 rò rỉ bí mật/PII.
5. Viết & chạy `node node_modules/tsx/dist/cli.mjs scripts/verify-[MA_PHAN_HE]-S3.ts` xuất biên bản kiểm chứng giao thức lưu tại `docs/evidence/[MA_PHAN_HE]-S3/verify-output.txt`.
6. Chạy cổng chất lượng (PowerShell 5.1 tách bằng `;`): `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` — xanh 100%. Cập nhật `CHANGELOG.md` và báo cáo 5 mục bắt buộc. Không làm sang `[MA_PHAN_HE]-S4`.
```

---

#### Bước `[MA_PHAN_HE]-S4` — Đồng bộ Nguồn dữ liệu (HIS / Import & Export Excel hoặc XML)
- **Model & Mức Thinking khuyên dùng**: **`Gemini Neon (High)`** *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: *(Không bắt buộc; thêm `/plan` nếu xử lý nhiều định dạng file mẫu phức tạp)*

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/[MA_PHAN_HE]-SPEC.md`, `docs/IMPLEMENTATION-PLAN.md` (mục `[MA_PHAN_HE]-S4`) và `docs/TEST-PLAN.md`.

Thực hiện DUY NHẤT bước **`[MA_PHAN_HE]-S4` — Đồng bộ Nguồn dữ liệu & Xử lý Biểu mẫu (`[NGUON_DU_LIEU]`)**:
1. Xây dựng lớp đọc/xuất biểu mẫu tại `server/src/[MOD]/` (nếu có Excel dùng **`exceljs`** — cấm gói `xlsx` npm; kiểm giới hạn dung lượng, số dòng, magic bytes `PK`; bảo vệ chống OOM `DataValidation` nếu nạp file mẫu gốc; giữ số 0 đầu của CCCD/SĐT/mã số; làm sạch tên file tải xuống; cô lập tuyệt đối trường nội bộ khỏi file mẫu cổng ngoài).
2. Xây dựng service đồng bộ `server/src/services/[MOD]SyncService.ts`:
   - Xem trước (`preview`) từ nguồn `[NGUON_DU_LIEU]` và đối chiếu với DB theo khóa định danh (`record_key`) để phân loại rõ các chế độ tránh lấy lại / ghi đè thông minh / bảo vệ bản ghi đã đẩy thành công.
   - Lưu đồng bộ (`commit`), tôn trọng luật bảo vệ dữ liệu sửa tay (`Non-empty Merge` nếu áp dụng) và khóa sửa/xóa (`409`) cho bản ghi đang gửi hoặc đã đẩy thành công theo đặc tả.
3. Viết đầy đủ unit & integration test: round-trip import/export, bảo toàn số 0 đầu, chống ghi đè bản ghi đã gửi, đối chiếu danh mục chuẩn với file mẫu gốc (nếu có), và đo thời gian xử lý đạt ngưỡng hiệu năng.
4. Viết & chạy `node node_modules/tsx/dist/cli.mjs scripts/verify-[MA_PHAN_HE]-S4.ts` sinh các file mẫu thực tế (`.xlsx` / `.xml` / `.zip` / `.json`) cùng `verify-output.txt` vào `docs/evidence/[MA_PHAN_HE]-S4/` (100% dữ liệu giả `TEST*`).
5. Chạy cổng chất lượng (PowerShell 5.1 tách bằng `;`): `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` — xanh 100%. Cập nhật `CHANGELOG.md` và báo cáo 5 mục bắt buộc. Không làm sang `[MA_PHAN_HE]-S5`.
```

---

#### Bước `[MA_PHAN_HE]-S5` — Business Service, Routes `/api/[MOD]/*` (RBAC per-route) & Cấu hình nóng
- **Model & Mức Thinking khuyên dùng**: **`Gemini Carbon (Medium)`** hoặc **`Gemini Neon (XHigh)`** *(tiết kiệm quota: `Gemini Neon (High)`)*
- **Lệnh `/` kèm theo**: **`/boost`**

```text
/boost Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/[MA_PHAN_HE]-SPEC.md`, `docs/ARCHITECTURE.md` (§4, §4.1, §4.2), `docs/IMPLEMENTATION-PLAN.md` (mục `[MA_PHAN_HE]-S5`), `server/src/app.ts` và `server/src/routes/system.ts`.

Thực hiện DUY NHẤT bước **`[MA_PHAN_HE]-S5` — Business Service, Routes `/api/[MOD]/*` & Cấu hình nóng**:
1. Xây dựng `server/src/services/[MOD]PortalService.ts` (máy trạng thái gửi/tra cứu/cập nhật/hủy):
   - Hỗ trợ `dryRun` (nếu đặc tả yêu cầu), khóa chống gửi trùng song song (`in-flight lock 409`), yêu cầu `confirmProduction === true` khi `[ENV_PREFIX]_ENV === 'production'`.
   - **Chặn cứng gửi dữ liệu thật khi `[ENV_PREFIX]_ENV !== 'production'`** (chỉ cho phép bản ghi giả `TEST*`).
   - Lưu đầy đủ lịch sử `submissions` (mã giao dịch, HTTP status, kết quả, lỗi/cảnh báo — không lưu/log PII dư thừa) và bảo toàn trạng thái thành công cũ nếu thao tác lặp/bổ sung bị lỗi.
2. Tạo `server/src/routes/[MOD].ts` cài đặt toàn bộ endpoint nội bộ theo `docs/[MA_PHAN_HE]-SPEC.md`:
   - **BẮT BUỘC gắn `requirePermission('<mã_quyền>')` trực tiếp trên từng route handler** (TUYỆT ĐỐI không dùng `router.use(requirePermission(...))` trên router không có prefix; thiếu quyền trả `403 FORBIDDEN_PERMISSION`).
   - Trả trạng thái môi trường phân hệ (`[MOD]Env`, `[MOD]BaseUrlHost`...) qua endpoint riêng của phân hệ — **TUYỆT ĐỐI giữ nguyên đúng 4 khóa của `GET /api/config`**.
   - Nếu phân hệ dùng phiên đăng nhập riêng theo user trên RAM, nối hook thu hồi phiên vào `POST /api/auth/logout` (đọc session **TRƯỚC** khi revoke cookie) và shutdown hook `SIGINT`/`SIGTERM` tại `server/src/index.ts`.
3. Mở rộng `server/src/routes/system.ts` thêm `GET / PUT /api/system/[MOD]-config` (bảo vệ bởi `requirePermission('system.config_[MOD]')`, cập nhật nóng RAM + `.env`, ép `https://` ở production trừ loopback khi `APP_ENV=test`, tự xóa cache/phiên liên quan khi đổi cấu hình kết nối) và nối kết nối phân hệ vào kiểm tra sức khỏe khi cần.
4. Viết bộ Supertest integration test đầy đủ (luồng đẩy thành công/thất bại, chặn dữ liệu thật ở `demo`, bắt xác nhận ở `production`, khóa `409`, kiểm tra đủ `401` khi chưa đăng nhập & `403 FORBIDDEN_PERMISSION` khi thiếu từng mã quyền `[MOD].*`) + cập nhật `server/src/routes/auth.test.ts` & `rbac.test.ts` nếu tổng số route/quyền thay đổi.
5. Viết & chạy `node node_modules/tsx/dist/cli.mjs scripts/verify-[MA_PHAN_HE]-S5.ts` lưu biên bản tại `docs/evidence/[MA_PHAN_HE]-S5/verify-output.txt`.
6. Chạy cổng chất lượng (PowerShell 5.1 tách bằng `;`): `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` — xanh 100%. Cập nhật `CHANGELOG.md` và báo cáo 5 mục bắt buộc. Không làm sang `[MA_PHAN_HE]-S6`.
```

---

#### Bước `[MA_PHAN_HE]-S6` — Frontend Phân hệ (`[ROUTE_CLIENT]`), Ẩn UI theo RBAC & Cấu hình nóng
- **Model & Mức Thinking khuyên dùng**: **`Gemini Neon (High)`** *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: **`/goal`**

```text
/goal Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/[MA_PHAN_HE]-SPEC.md`, `docs/ARCHITECTURE.md` (§4, §4.1, §4.2), `docs/IMPLEMENTATION-PLAN.md` (mục `[MA_PHAN_HE]-S6`) và `client/src/App.tsx`.

Thực hiện DUY NHẤT bước **`[MA_PHAN_HE]-S6` — Frontend Phân hệ (`[ROUTE_CLIENT]`) & Cấu hình nóng**:
1. Tạo `client/src/api/[MOD].ts` (100% request qua `client/src/api/http.ts` tự gắn `X-Requested-With: gksk`), cập nhật `client/src/api/system.ts` và thêm điều hướng `[TEN_PHAN_HE]` (`[ROUTE_CLIENT]`) vào `client/src/App.tsx` (chỉ hiển thị khi user có quyền `[MOD].view`, tự redirect nếu truy cập tay không đủ quyền).
2. Xây dựng `client/src/pages/[TenTrang]Page.tsx` và các component trong `client/src/components/[MOD]/` đồng bộ thiết kế tổng thể của app (tuyệt đối không dùng `window.alert()`/`window.confirm()`/`dangerouslySetInnerHTML`):
   - Thanh trạng thái kết nối & Banner cảnh báo môi trường đỏ phụ thuộc độc lập vào **`[ENV_PREFIX]_ENV === 'production'`** (không phụ thuộc `APP_ENV`).
   - Bảng danh sách & đối soát đa tab kèm bộ đếm, bộ lọc, phân trang; ẩn trường nhạy cảm ngoài Drawer (nếu có).
   - Luồng nạp nguồn (HIS / Excel), Drawer chi tiết + lịch sử giao dịch, luồng đẩy cổng có hộp xác nhận production, xuất file báo cáo/đối soát.
   - Ẩn hẳn từng nút/tab thao tác khi tài khoản thiếu mã quyền `[MOD].*` tương ứng.
3. Cập nhật `client/src/components/SystemAdminModal.tsx`: bổ sung khối **Cấu hình nóng `[TEN_PHAN_HE]`** hiển thị độc lập theo quyền `system.config_[MOD]` (và tự động hiển thị nhóm quyền mới trong `PermissionMatrix` của tab Nhóm quyền & Phân quyền User).
4. Viết component test (Vitest + Testing Library) gồm cả ca ẩn/hiện theo quyền RBAC & banner môi trường.
5. Khởi chạy `dev:mock` cô lập (và chạy thêm phiên `[ENV_PREFIX]_ENV=production` vẫn trỏ mock loopback để chụp ảnh banner production — không chạm cổng thật và không tắt `npm run dev` của người dùng), dùng Browser Subagent / Playwright thao tác toàn bộ trạng thái và **chụp đủ bộ ảnh màn hình thực tế** lưu vào `docs/evidence/[MA_PHAN_HE]-S6/` (xác nhận 0 lỗi console, 0 lộ bí mật trong Network, **100% dữ liệu giả `TEST*`**).
6. Chạy cổng chất lượng (PowerShell 5.1 tách bằng `;`): `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` — xanh 100%. Cập nhật `CHANGELOG.md` và báo cáo 5 mục bắt buộc kèm ảnh chụp màn hình. Không làm sang `[MA_PHAN_HE]-S7`.
```

---

#### Bước `[MA_PHAN_HE]-S7` — E2E Toàn trình, Quét Bảo mật, Ghép Cổng Kiểm toán & Tài liệu Vận hành
- **Model & Mức Thinking khuyên dùng**: **`Gemini Neon (High)`** *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: **`/goal`**

```text
/goal Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục `[MA_PHAN_HE]-S7`), `docs/TEST-PLAN.md`, `docs/OPEN-QUESTIONS.md` và `scripts/verify-full-system.mjs`.

Thực hiện DUY NHẤT bước **`[MA_PHAN_HE]-S7` — E2E Toàn trình, Quét Bảo mật, Ghép Kiểm toán & Tài liệu Vận hành**:
1. Viết & chạy kịch bản E2E tự động cô lập cổng `scripts/verify-[MA_PHAN_HE]-S7.mjs` trên `dev:mock` (tự cấp phát cổng trống, không đụng `3001`/`5173`): chạy trọn luồng người dùng nghiệp vụ (được gán đúng nhóm quyền RBAC) từ đăng nhập → kiểm tra kết nối → nạp dữ liệu → kiểm tra/đối soát → đẩy cổng (thành công + lỗi + retry/xử lý lỗi) → xuất file đối soát → kiểm tra `403 FORBIDDEN_PERMISSION` với user thiếu quyền → đăng xuất (thu hồi phiên nếu có).
2. Quét 100% file log lượt chạy khẳng định **0** rò rỉ dữ liệu cá nhân giả, token, Basic Auth, API key, khóa ký hay URL query chứa token.
3. Tích hợp cổng kiểm chứng mới của `[MA_PHAN_HE]` vào **`scripts/verify-full-system.mjs`** để mọi lần kiểm toán toàn hệ thống về sau tự động chạy kiểm tra hồi quy cho cả GKSK, CSLT, RBAC lẫn `[MA_PHAN_HE]`.
4. Cập nhật `docs/USER-GUIDE.md` (thêm phần hướng dẫn sử dụng tiếng Việt kèm ảnh chụp màn hình thực tế từ `docs/evidence/[MA_PHAN_HE]-S6/` & `S7/`) và `docs/DEPLOY.md` (cấu hình `.env`, quyền DB, checklist triển khai & bảng Troubleshooting cho `[TEN_PHAN_HE]`).
5. Lập biên bản nghiệm thu `docs/evidence/[MA_PHAN_HE]-S7/[MA_PHAN_HE]-S7-report.md` (100% dữ liệu giả `TEST*`), liệt kê rõ các hạng mục đối chiếu thực tế cần phối hợp với tôi trước khi go-live production (nếu còn trong `docs/OPEN-QUESTIONS.md`).
6. Chạy trọn bộ cổng kiểm chứng (PowerShell 5.1 tách bằng `;`): `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:mssql`, `npm run build`, `node scripts/verify-[MA_PHAN_HE]-S7.mjs`, `node scripts/verify-full-system.mjs` — bắt buộc xanh 100% (0 hồi quy trên các phân hệ cũ). Cập nhật `CHANGELOG.md` và báo cáo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**.
```

---

## PHẦN 3 — Lưu trữ Tham khảo: Bộ Prompt Lịch sử các bước đã hoàn thành

> **Ghi chú:** Toàn bộ các bước bên dưới đã hoàn thành trên hệ thống `v1.3` (`S0`–`S19` ✅ · `CSLT-S1`–`CSLT-S7` ✅ trên `dev:mock` · `RBAC-S1`–`RBAC-S3` ✅). Các prompt được giữ lại đầy đủ để làm tài liệu đối chiếu/tái lập, đồng thời **đã cập nhật toàn bộ cột Model, Mức Thinking & Lệnh `/`** sang hệ Antigravity hiện hành (thay thế dòng `Argon` cũ và bỏ skill không còn tồn tại).

---

### PHẦN 3A — Phân hệ 1: GKSK Lái xe — Sở Y tế Đồng Nai (`S0`–`S19` · ✅ Hoàn thành `v1.0.0`)

#### Bảng tổng hợp Model, Mức Thinking & Lệnh `/` (`S0`–`S19`)

| Bước | Tên bước | Model & Thinking khuyên dùng | Phương án tiết kiệm quota | Lệnh `/` kèm theo | Lý do chọn |
|---|---|---|---|---|---|
| **S0** | Khởi tạo monorepo | **`Gemini Neon (Medium)`** | `Gemini Hydrogen (High)` | *(không cần)* | Dựng khung workspace, cấu hình TS/ESLint/Vitest và trang khung cơ bản theo cấu trúc có sẵn |
| **S1** | Cấu hình và logger | **`Gemini Neon (Medium)`** | `Gemini Helium (High)` | *(không cần)* | Đọc `.env` bằng `zod` (MSSQL + CSYT) và cấu hình `pino` redact theo danh sách trường đã chốt |
| **S2** | `shared`: đặc tả trường và kiểu | **`Gemini Neon (Medium)`** | `Gemini Helium (High)` | *(không cần)* | Khai báo bảng 25 trường BHXH và bảng mã thông điệp tiếng Việt theo đặc tả `DATA-SPEC.md §1–2` |
| **S3** | `shared`: chuẩn hóa & kiểm tra dữ liệu | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | *(tùy chọn `/plan`)* | Xử lý > 60 ca biên (ngày nhuận, serial Excel UTC, số 0 đầu CCCD, độ dài BHXH, 2 múi giờ `TZ`) |
| **S4** | Server: dựng XML | **`Gemini Neon (High)`** | `Gemini Helium (High)` | *(không cần)* | Hàm thuần dựng XML 25 thẻ đúng thứ tự BHXH, escape chặt, đối chiếu với `gksk_mau_ky_so_root.xml` |
| **S5** | Server: `msg_id`, envelope, chữ ký | **`Gemini Neon (XHigh)`** | `Gemini Neon (High)` | **`/boost`** | Thuật toán ký gói tin SHA-256 viết hoa, RSA, `msg_id` giờ VN (UTC+7), bắt buộc khớp từng ký tự Golden Vector |
| **S6** | Mock API server | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | *(tùy chọn `/plan`)* | Dựng "Hệ thống Sở giả" độc lập, tái hiện đầy đủ kịch bản Postman `1.1 → 4.6`, idempotent `msg_id`, chế độ giả lập lỗi |
| **S7** | GKSK client (login, push, status, retry) | **`Gemini Carbon (High)`** | `Gemini Neon (XHigh)` | **`/boost`** | Logic bất đồng bộ phức tạp: cache token, status-trước-khi-retry, giữ nguyên `msg_id`, xử lý 429 `Retry-After` & 403 relogin |
| **S8** | DB (MSSQL `gksk_*` & Repository Interface) | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | *(không cần)* | Thiết kế `DbRepositories` interface, `InMemoryRepositories` cho test và `MssqlRepositories` tham số hóa an toàn |
| **S9** | Dịch vụ gửi (máy trạng thái) & gửi hàng loạt | **`Gemini Carbon (Medium)`** | `Gemini Neon (XHigh)` | **`/boost`** | Máy trạng thái gửi giấy, hàng đợi batch ≤ 2 song song / nghỉ 250ms (< 300 gói/phút), khôi phục khi khởi động |
| **S10** | API Đối soát, Chi tiết, Xuất XML/ZIP & Excel | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | *(không cần)* | Truy vấn 4 tab đối soát, ẩn trường nhạy cảm, đóng gói `.zip` nhiều XML và xuất Excel đối soát 29 cột |
| **S11** | Excel: mẫu và import ghi đè thông minh | **`Gemini Neon (XHigh)`** | `Orchestrator (Neon)` | **`/boost`** *(hoặc `/plan`)* | Đọc Excel đa định dạng, nhận diện 5 chế độ xung đột `SO`, lưu 100% quân số có `SO`, round-trip với file đối soát 29 cột |
| **S12** | Xác thực ứng dụng (server) | **`Gemini Neon (High)`** | `Gemini Helium (High)` | *(không cần)* | Cookie session `HttpOnly`, middleware `requireAuth`, CSRF header `X-Requested-With`, rate-limit đăng nhập |
| **S13** | Client: khung, đăng nhập, API layer | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | **`/goal`** | Dựng khung React Router 2 trang (`Danh sách & Đối soát`, `Import Excel`), `LoginPage`, `EnvBanner` và chụp 3 ảnh UI |
| **S14** | Client: trang Import Excel (ghi đè thông minh) | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | **`/goal`** | Bảng xem trước Import nhiều trạng thái đối chiếu DB, bộ lọc nhanh, mặc định chọn thông minh và chụp 4 ảnh UI |
| **S15** | Client: trang Danh sách & Đối soát + Xuất file | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | **`/goal`** | 4 tab đối soát, thẻ đếm trực tiếp, lọc theo đợt Excel/ngày/từ khóa, tải XML lẻ/ZIP, xuất Excel đối soát, chụp 4 ảnh UI |
| **S16** | Client: Đẩy cổng hàng loạt & Drawer Chi tiết | **`Gemini Neon (XHigh)`** | `Orchestrator (Neon)` | **`/goal`** | Polling tiến độ batch, hộp xác nhận production, Drawer 3 tab (25 trường chỉ đọc + XML preview + lịch sử gửi), chụp 5 ảnh UI |
| **S17** | Hardening và E2E trên mock | **`Gemini Carbon (Medium)`** | `Gemini Neon (XHigh)` | **`/goal`** | Viết Playwright E2E 3 luồng toàn trình, kiểm hiệu năng 1000 dòng, quét rò rỉ PII trong log, hoàn tất `SECURITY-CHECKLIST.md` |
| **S18** | Kiểm thử trên máy chủ kiểm thử thật & MSSQL | **`Gemini Neon (High)`** | `Gemini Neon (Medium)` | **`/plan`** | Phối hợp chạy 14 bước nghiệm thu trên MSSQL thật & cổng kiểm thử Sở, tổng hợp biên bản `S18-report.md` |
| **S19** | Đóng gói và hướng dẫn vận hành | **`Gemini Neon (Medium)`** | `Gemini Hydrogen (High)` | **`/goal`** | Cấu hình Express phục vụ `client/dist` một cổng, viết `DEPLOY.md` (MSSQL + PM2/NSSM) và `USER-GUIDE.md` kèm ảnh |

---

#### Bước S0 — Khởi tạo monorepo *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (Medium)` *(tiết kiệm quota: `Gemini Hydrogen (High)`)*
- **Lệnh `/` kèm theo**: *(Không cần)*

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

#### Bước S1 — Cấu hình và logger *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (Medium)` *(tiết kiệm quota: `Gemini Helium (High)`)*
- **Lệnh `/` kèm theo**: *(Không cần)*

```text
Hãy kích hoạt skill `gksk-step-runner` và đọc `AGENTS.md`, `project_context.md` (§7), `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S1) và `docs/ARCHITECTURE.md` (§7).

Thực hiện DUY NHẤT bước **S1 — Cấu hình và logger**:
1. Tạo `.env.example` đầy đủ các biến theo `project_context.md §7` (gồm cấu hình MSSQL `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_ENCRYPT`, `DB_TRUST_SERVER_CERT`, cấu hình CSYT `GKSK_*`, và đăng nhập nội bộ `APP_LOGIN_*`, `SESSION_SECRET`).
2. Viết `server/src/config.ts` đọc và kiểm tra cấu hình bằng `zod` theo cơ chế fail-fast (báo rõ tên biến thiếu/sai, không in giá trị bí mật; chuẩn hóa `GKSK_BASE_URL` bỏ dấu `/` cuối; bắt buộc `https://` khi `APP_ENV=production`; `GKSK_SENDER_ID` mặc định bằng `GKSK_FACILITY_ID`).
3. Viết `server/src/logger.ts` bằng `pino` với cấu hình `redact` che toàn bộ `authorization`, `password`, `dbPassword`, `token`, `fields`, `data` ở mọi cấp.
4. Viết đầy đủ unit test cho `config.ts` và `logger.ts`, chạy cổng `npm run lint`, `npm run typecheck`, `npm test` xanh 100%.
5. Viết và chạy script kiểm chứng `scripts/verify-S1.ts` (thử cấu hình thiếu biến để chứng minh fail-fast và thử ghi log chứa mật khẩu/PII để chứng minh đầu ra bị che thành `[Redacted]`), lưu vào `docs/evidence/S1/verify-output.txt`.
6. Cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S2.
```

---

#### Bước S2 — `shared`: đặc tả trường và kiểu *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (Medium)` *(tiết kiệm quota: `Gemini Helium (High)`)*
- **Lệnh `/` kèm theo**: *(Không cần)*

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S2), `docs/DATA-SPEC.md` (§1, §2) và `docs/API-CONTRACT.md` (§9, §10).

Thực hiện DUY NHẤT bước **S2 — `shared`: đặc tả trường và kiểu**:
1. Tạo `packages/shared/src/fields.ts` mô tả chính xác 25 trường theo đúng thứ tự bảng BHXH ở `DATA-SPEC.md §1` (bắt đầu `SO`, `NGAYKHAM`, `HOTEN`, `GIOITINHVAL`... kết thúc `STATE`), gồm đầy đủ thuộc tính: `tag`, `label`, `type`, `maxLength`, `bhxhRequired`, `soRequired`, `enumValues`, `sensitive`, `inTemplate`, `readOnly`.
2. Tạo `packages/shared/src/types.ts` (`GkskRecord`, `Issue`, `ConflictMode`, v.v.) và `packages/shared/src/messages.ts` ánh xạ toàn bộ mã lỗi/cảnh báo ở `API-CONTRACT.md §9–10` và `LOCAL_*` ở `DATA-SPEC.md §2` (gồm cả `LOCAL_SO_EXISTS`, `LOCAL_SO_ACCEPTED_UNCHANGED`, `LOCAL_SO_ACCEPTED_MODIFIED`) sang thông điệp tiếng Việt có dấu.
3. Viết unit test kiểm tra chặt chẽ thứ tự 25 trường, `maxLength`, 3 trường `bhxhRequired=false`, 7 trường Sở bắt buộc, 4 trường nhạy cảm (`SENSITIVE_TAGS`), và đảm bảo 100% mã lỗi/cảnh báo có thông điệp tiếng Việt.
4. Viết và chạy script `scripts/verify-S2.ts` để xuất bảng Markdown đối chiếu toàn bộ 25 trường và bảng mã thông điệp tiếng Việt ra file `docs/evidence/S2/fields-and-messages-report.md`.
5. Chạy cổng `npm run lint`, `npm run typecheck`, `npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S3.
```

---

#### Bước S3 — `shared`: chuẩn hóa và kiểm tra dữ liệu *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (High)` *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: *(Không bắt buộc; tùy chọn `/plan`)*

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

#### Bước S4 — Server: dựng XML *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (High)` *(tiết kiệm quota: `Gemini Helium (High)`)*
- **Lệnh `/` kèm theo**: *(Không cần)*

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S4), `docs/DATA-SPEC.md` (§4, §6) và `docs/reference/gksk_mau_ky_so_root.xml`.

Thực hiện DUY NHẤT bước **S4 — Server: dựng XML**:
1. Viết `server/src/gksk/xml.ts` gồm hàm thuần `buildGkskXml(record): string` và `toBase64Utf8(xml): string` theo đúng `DATA-SPEC.md §4`: khai báo `<?xml version="1.0" encoding="UTF-8"?>`, gốc `<root>`, xuất đủ 25 thẻ theo đúng thứ tự BHXH ở `DATA-SPEC.md §1`, thẻ rỗng ghi `<TAG></TAG>`, escape `& < > " '`, xóa ký tự điều khiển cấm của XML 1.0, tuyệt đối không có BOM (`0xFEFF`), không `DOCTYPE`, không comment, không `Signature`.
2. Viết unit test kiểm tra: snapshot XML bản ghi mẫu, round-trip bằng `fast-xml-parser` (kể cả ký tự `& < > " '`, tiếng Việt có dấu, xuống dòng), tính xác định (2 lần gọi ra chuỗi y hệt), và giải mã Base64 khớp byte UTF-8.
3. Viết và chạy script `scripts/verify-S4.ts` sinh ra 2 file XML thật `docs/evidence/S4/sample-gksk.xml` và `docs/evidence/S4/special-chars-gksk.xml`, đồng thời đối chiếu danh sách 25 thẻ với `docs/reference/gksk_mau_ky_so_root.xml` ghi vào `docs/evidence/S4/verify-output.txt`.
4. Chạy cổng `npm run lint`, `npm run typecheck`, `npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc** (nhúng nội dung `sample-gksk.xml` và dẫn link file). Không làm sang bước S5.
```

---

#### Bước S5 — Server: `msg_id`, envelope, chữ ký *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (XHigh)` *(tiết kiệm quota: `Gemini Neon (High)`)*
- **Lệnh `/` kèm theo**: **`/boost`**

```text
/boost Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S5) và `docs/API-CONTRACT.md` (§3, §4, §5).

Thực hiện DUY NHẤT bước **S5 — Server: `msg_id`, envelope, chữ ký**:
1. Viết `server/src/gksk/envelope.ts`:
   - `newMsgId(senderId, nowMs)`: tính `YYMMDD` theo giờ Việt Nam (`UTC+7` cố định, không phụ thuộc múi giờ máy) + UUID v4 viết liền không gạch.
   - `buildEnvelope({ senderId, xml, msgId, sendDatetime, privateKeyPem? })`: dựng `header` giữ chính xác thứ tự 8 khóa (`version, sender_id, receiver_id, txn_type, msg_id, msg_type, data_type, send_datetime`), `data` (Base64 UTF-8 của XML) và `signature`.
2. Viết `server/src/gksk/signature.ts`: tính `H = SHA256_UPPER(JSON.stringify(header))`, `D = SHA256_UPPER(data.trim())`, `signed = H + "." + D`; nếu có `privateKeyPem` thì ký RSA-PKCS1v1.5-SHA256 ra Base64, nếu không có khóa thì trả `"CHUA-KY-" + signed.slice(0, 16)`.
3. Viết unit test kiểm tra khớp từng ký tự với **Golden Vector** ở `API-CONTRACT.md §5`, test `newMsgId` ở mốc giao thừa giờ VN (`16:59:59Z` vs `17:30:00Z`) trên nhiều `TZ`, test 10.000 `msg_id` không trùng, và test ký/verify RSA 2048-bit.
4. Viết và chạy script `scripts/verify-S5.ts` xuất gói tin mẫu `docs/evidence/S5/sample-envelope.json` và bảng đối chiếu từng dòng Golden Vector (`Expected` vs `Actual`) ra `docs/evidence/S5/verify-output.txt`.
5. Chạy cổng `npm run lint`, `npm run typecheck`, `npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S6.
```

---

#### Bước S6 — Mock API server *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (High)` *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: *(Không bắt buộc; tùy chọn `/plan`)*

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
5. Chạy cổng `npm run lint`, `npm run typecheck`, `npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S7.
```

---

#### Bước S7 — GKSK client (login, push, status, retry) *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Carbon (High)` *(tiết kiệm quota: `Gemini Neon (XHigh)`)*
- **Lệnh `/` kèm theo**: **`/boost`**

```text
/boost Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S7), `docs/API-CONTRACT.md` (§2, §6, §7, §8) và `docs/TEST-PLAN.md` (§3.3).

Thực hiện DUY NHẤT bước **S7 — GKSK client (login, push, status, retry)**:
1. Viết `server/src/gksk/client.ts`, `errors.ts` và `retry.ts`:
   - `login()` cache token tới `now + duration - 5 phút`.
   - `push(envelope)` và `status(msgId)` có timeout bằng `AbortController`, parse khoan dung 3 dạng phản hồi khác nhau (`login`, `push`, `status`), kiểm tra `header.ref_msg_id === msg_id`.
   - Phân loại kết quả thành `{ kind: 'accepted' | 'rejected' | 'transient' | 'config', ... }`.
   - Chính sách retry đúng `API-CONTRACT.md §8`: tối đa 3 lần thử lại (5s → 15s → 45s; gặp 429 chờ theo `Retry-After`), **trước mỗi lần gửi lại sau timeout/5xx bắt buộc gọi `status(msgId)` trước** (nếu status 200 thì lấy kết quả luôn, không push lại; nếu 404 mới push lại với **cùng `msg_id`, `send_datetime`, `data`, `signature`**). Gặp 403 thì login lại đúng 1 lần.
2. Viết đầy đủ bộ test tích hợp với Mock Server cho toàn bộ 13 kịch bản ở `TEST-PLAN.md §3.3` (dùng đồng hồ/`sleep` giả để test chạy nhanh) + spy logger khẳng định không bao giờ log token/`Authorization`.
3. Viết và chạy script `scripts/verify-S7.ts` chạy thực tế qua 6 tình huống retry/timeout/status-recovery/429/403 trên Mock Server và xuất nhật ký dòng thời gian (`timeline`) ra `docs/evidence/S7/retry-timeline-report.md`.
4. Chạy cổng `npm run lint`, `npm run typecheck`, `npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S8.
```

---

#### Bước S8 — DB (MSSQL `gksk_*` & Repository Interface) *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (High)` *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: *(Không cần)*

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
6. Chạy cổng `npm run lint`, `npm run typecheck`, `npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S9.
```

---

#### Bước S9 — Dịch vụ gửi (máy trạng thái) và gửi hàng loạt *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Carbon (Medium)` *(tiết kiệm quota: `Gemini Neon (XHigh)`)*
- **Lệnh `/` kèm theo**: **`/boost`**

```text
/boost Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S9) và `docs/ARCHITECTURE.md` (§4, §6).

Thực hiện DUY NHẤT bước **S9 — Dịch vụ gửi (máy trạng thái) và gửi hàng loạt**:
1. Viết `server/src/services/sendService.ts` cài đặt máy trạng thái gửi 1 giấy `sendCertificate(id)` và tra lại trạng thái `refreshSubmission(submissionId)` theo đúng `ARCHITECTURE.md §6`:
   - Kiểm tra lại bằng `validateRecord`; nếu có lỗi chặn thì cập nhật trạng thái `invalid` và không gọi API.
   - Dựng XML → Base64 → tính `data_sha256`; tái sử dụng submission chưa có kết quả có cùng `data_sha256` (giữ nguyên `msg_id`, `send_datetime`) hoặc tạo mới khi dữ liệu đã thay đổi.
   - Lưu đầy đủ `attempts`, `http_status`, `res_code`, `result_status`, `server_submission_id`, `server_certificate_id`, `errors_json`, `warnings_json`, `last_error` (không chứa PII).
2. Viết `server/src/services/jobService.ts` quản lý hàng đợi gửi hàng loạt trong bộ nhớ (tối đa 2 request song song, nghỉ 250ms giữa các lần gửi để luôn dưới 300 gói/phút, tạm dừng hàng đợi khi gặp 429).
3. Tạo routes `server/src/routes/send.ts`: `POST /api/certificates/:id/send`, `POST /api/send`, `GET /api/jobs/:jobId`, `POST /api/submissions/:id/refresh`.
4. Viết bộ test tích hợp với Mock Server (gửi đơn, chặn giấy `invalid`, retry giữ `msg_id`, cập nhật dữ liệu sinh `msg_id` mới ghi đè cùng `certificate_id`, gửi batch 25 giấy và test giới hạn tốc độ batch 400 giấy với đồng hồ giả, spy logger cấm log PII).
5. Viết và chạy script `scripts/verify-S9.ts` chạy thật batch 25 giấy (gồm giấy hợp lệ, giấy bị từ chối và giấy lỗi mạng tạm thời) qua Mock Server, ghi nhật ký tiến độ và lịch sử submissions ra `docs/evidence/S9/batch-send-report.md`.
6. Chạy cổng `npm run lint`, `npm run typecheck`, `npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S10.
```

---

#### Bước S10 — API Danh sách đối soát, Chi tiết chỉ đọc, Xuất XML (`.xml` & `.zip`) và Xuất Excel đối soát *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (High)` *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: *(Không cần)*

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
5. Chạy cổng `npm run lint`, `npm run typecheck`, `npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc** (dẫn link trực tiếp tới 3 file `.xml`, `.zip`, `.xlsx` vừa sinh). Không làm sang bước S11.
```

---

#### Bước S11 — Excel: mẫu và import ghi đè thông minh *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (XHigh)` *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: **`/boost`** *(hoặc `/plan`)*

```text
/boost Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S11), `docs/DATA-SPEC.md` (§5.1–§5.4) và `docs/TEST-PLAN.md` (§2.1).

Thực hiện DUY NHẤT bước **S11 — Excel: mẫu và import ghi đè thông minh**:
1. Viết `tests/fixtures/make-fixtures.ts` sinh bộ file Excel kiểm thử theo `TEST-PLAN.md §2.1`.
2. Viết `server/src/services/importService.ts` và `server/src/routes/import.ts` (`GET /api/import/template`, `POST /api/import/excel`, `POST /api/import/commit` dùng `multer` bộ nhớ ≤ 5 MB, kiểm tra magic bytes `PK`):
   - `buildTemplate()`: tạo `GKSK_mau_nhap_lieu.xlsx` có sheet `GKSK` (23 cột thứ tự BHXH, định dạng Text `@` 2000 dòng đầu, freeze dòng 1, dropdown validation) và sheet `HuongDan` sinh từ `FIELDS`.
   - `previewImport(buffer)`: đọc Excel (hỗ trợ bí danh `GIOITINH` → `GIOITINHVAL`, công thức, rich-text, serial date, giữ số 0 đầu; từ chối nếu thiếu cột bắt buộc hoặc > 1000 dòng), đối chiếu từng dòng với DB theo mã `SO` để phân loại đúng 5 chế độ `conflictMode` (`new`, `overwrite_pending`, `accepted_unchanged`, `accepted_modified`, `missing_so`) và gán `defaultSelected` theo `DATA-SPEC.md §5.2`.
   - `commitImport(payload)`: lưu/ghi đè cả các dòng hợp lệ (`ready`) lẫn dòng có lỗi dữ liệu (`invalid`, có `SO` ≤ 30 ký tự) được chọn vào DB gắn với đợt import `gksk_import_batches` để khớp 100% quân số đối soát.
3. Viết đầy đủ test cho toàn bộ fixtures ở `TEST-PLAN.md §2.1` + test **round-trip với file Excel đối soát 29 cột của S10** (sửa dòng lỗi ngay trên file Excel đối soát 29 cột rồi đưa vào `previewImport` → 6 cột đối soát cuối tự động được bỏ qua và dòng lỗi sau khi sửa trở thành `ready`).
4. Viết và chạy script `scripts/verify-S11.ts` để sinh file mẫu thật `docs/evidence/S11/GKSK_mau_nhap_lieu.xlsx` và biên bản kiểm chứng luồng ghi đè thông minh + round-trip file đối soát ra `docs/evidence/S11/smart-import-report.md`.
5. Chạy cổng `npm run lint`, `npm run typecheck`, `npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S12.
```

---

#### Bước S12 — Xác thực ứng dụng (server) *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (High)` *(tiết kiệm quota: `Gemini Helium (High)`)*
- **Lệnh `/` kèm theo**: *(Không cần)*

```text
Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S12) và `docs/ARCHITECTURE.md` (§4, §7).

Thực hiện DUY NHẤT bước **S12 — Xác thực ứng dụng (server)**:
1. Cài đặt `server/src/routes/auth.ts` (`POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`) và `GET /api/config` (chỉ trả `{ appEnv, facilityId, facilityName, baseUrlHost }`, tuyệt đối không chứa mật khẩu/token/DB).
2. Cài đặt `server/src/middleware/requireAuth.ts`, `rateLimit.ts` (giới hạn 10 lần đăng nhập sai / 15 phút / IP → trả 429), kiểm tra CSRF header `X-Requested-With: gksk` cho mọi method ghi (`POST`, `PUT`, `DELETE` → thiếu trả 403), cookie phiên `HttpOnly`, `SameSite=Lax`, `Secure` khi production, và `helmet`.
3. Viết test tự động quét toàn bộ router của Express app để khẳng định 100% endpoint nghiệp vụ đều trả `401` khi chưa đăng nhập, kiểm tra `403` khi thiếu `X-Requested-With`, kiểm tra `429` khi sai mật khẩu quá 10 lần, và cập nhật các test tích hợp S9–S11 dùng phiên đăng nhập hợp lệ.
4. Viết và chạy script `scripts/verify-S12.ts` xuất bảng quét bảo mật toàn bộ route ra `docs/evidence/S12/auth-security-report.md`.
5. Chạy cổng `npm run lint`, `npm run typecheck`, `npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S13.
```

---

#### Bước S13 — Client: khung, đăng nhập, API layer *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (High)` *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: **`/goal`**

```text
/goal Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S13) và `docs/ARCHITECTURE.md` (§1, §2, §4).

Thực hiện DUY NHẤT bước **S13 — Client: khung, đăng nhập, API layer**:
1. Xây dựng tầng gọi API `client/src/api/{http,auth,certificates,import,send}.ts` (tự động gắn header `X-Requested-With: gksk`, chuẩn hóa lỗi, tự chuyển về trang đăng nhập khi gặp `401`).
2. Xây dựng `LoginPage.tsx`, `EnvBanner.tsx` (hiển thị banner đỏ nổi bật khi `appEnv === 'production'`, hiển thị mã & tên CSYT) và khung điều hướng chính trong `App.tsx` gồm đúng 2 trang: **Danh sách & Đối soát** (`/`) và **Import Excel** (`/import`) — tuyệt đối không có trang Nhập liệu.
3. Viết component test bằng Vitest + Testing Library cho luồng đăng nhập, xử lý 401 và hiển thị `EnvBanner`.
4. Khởi chạy ứng dụng thật (`npm run dev:mock`), dùng Browser Subagent mở trình duyệt thao tác và **chụp đủ 3 ảnh màn hình thực tế** theo yêu cầu:
   - `docs/evidence/S13/01-login-page.png`
   - `docs/evidence/S13/02-app-shell-test-env.png`
   - `docs/evidence/S13/03-app-shell-prod-banner.png`
   đồng thời xác nhận 0 lỗi console và không lộ token CSYT trong tab Network.
5. Chạy cổng `npm run lint`, `npm run typecheck`, `npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc** (đính kèm cả 3 ảnh chụp màn hình). Không làm sang bước S14.
```

---

#### Bước S14 — Client: trang Import Excel (ghi đè thông minh) *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (High)` *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: **`/goal`**

```text
/goal Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S14) và `docs/DATA-SPEC.md` (§5.1–§5.3).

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
4. Chạy cổng `npm run lint`, `npm run typecheck`, `npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc** (đính kèm cả 4 ảnh chụp màn hình). Không làm sang bước S15.
```

---

#### Bước S15 — Client: trang Danh sách & Đối soát, Xuất XML (`.xml`/`.zip`) và Xuất Excel đối soát *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (High)` *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: **`/goal`**

```text
/goal Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S15) và `docs/ARCHITECTURE.md` (§4, §8).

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
4. Chạy cổng `npm run lint`, `npm run typecheck`, `npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc** (đính kèm cả 4 ảnh chụp màn hình). Không làm sang bước S16.
```

---

#### Bước S16 — Client: Đẩy cổng hàng loạt & Ngăn trượt (Drawer) Chi tiết chỉ đọc *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (XHigh)` *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: **`/goal`**

```text
/goal Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S16) và `docs/ARCHITECTURE.md` (§4, §6, §8).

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
5. Chạy cổng `npm run lint`, `npm run typecheck`, `npm test` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc** (đính kèm cả 5 ảnh chụp màn hình). Không làm sang bước S17.
```

---

#### Bước S17 — Hardening và E2E trên mock *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Carbon (Medium)` *(tiết kiệm quota: `Gemini Neon (XHigh)`)*
- **Lệnh `/` kèm theo**: **`/goal`**

```text
/goal Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S17), `docs/TEST-PLAN.md` (§1, §6, §7) và `docs/ARCHITECTURE.md` (§7).

Thực hiện DUY NHẤT bước **S17 — Hardening và E2E trên mock**:
1. Cài đặt và viết bộ test Playwright E2E (`tests/e2e/*`, chạy qua `npm run test:e2e` với `dev:mock`) cho 3 luồng toàn trình:
   - Luồng 1: Đăng nhập → Tải mẫu Excel → Import file có cả dòng hợp lệ và dòng lỗi → Kiểm tra số đếm 4 tab đối soát.
   - Luồng 2: Xem Drawer chi tiết 25 trường & Xem trước XML → Tải XML lẻ & `.zip` → Đẩy cổng hàng loạt → Xuất file Excel đối soát 29 cột.
   - Luồng 3: Sửa dòng lỗi ngay trên file Excel đối soát 29 cột → Import đè lại (kiểm chứng tự bỏ chọn dòng `accepted` không đổi và tự tick dòng ghi đè) → Đẩy cổng dòng vừa sửa thành công + kịch bản lỗi mạng tạm thời → bấm Gửi lại giữ nguyên `msg_id`.
2. Kiểm tra hiệu năng: import `big_1000.xlsx` (1000 dòng) < 10 giây; gửi 1000 giấy tới mock không treo UI.
3. Rà soát toàn bộ mục bảo mật ở `TEST-PLAN.md §6`, quét log E2E đảm bảo 0 kết quả cho `TEST NGUYEN`, `TESTGKSK`, `Bearer`, `eyJ`, `DB_PASSWORD`, chạy `npm audit --omit=dev`, và tạo `docs/SECURITY-CHECKLIST.md` đã tick đủ kèm bằng chứng.
4. Viết và chạy script `scripts/verify-S17.ts` chạy E2E 3 lần liên tiếp để khẳng định không flaky, chụp ảnh kết quả các luồng E2E lưu vào `docs/evidence/S17/e2e-*.png` và xuất báo cáo tổng hợp vào `docs/evidence/S17/e2e-and-security-report.md`.
5. Chạy cổng `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e` xanh, cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S18.
```

---

#### Bước S18 — Kiểm thử trên máy chủ kiểm thử thật & MSSQL thật *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (High)` *(tiết kiệm quota: `Gemini Neon (Medium)`)*
- **Lệnh `/` kèm theo**: **`/plan`**

```text
/plan Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S18), `docs/TEST-PLAN.md` (§5) và `docs/OPEN-QUESTIONS.md`.

Thực hiện bước **S18 — Kiểm thử trên máy chủ kiểm thử thật & MSSQL thật**:
1. Hướng dẫn và kiểm tra kết nối MSSQL thật trên server hiện tại (`npm run test:mssql` / khởi động server tạo 4 bảng `gksk_*` an toàn).
2. Chuẩn bị sẵn bộ file Excel dữ liệu giả kiểm thử (`SO` bắt đầu bằng `TEST.`, `HOTEN` bắt đầu bằng `TEST`, `SOCMND_PASSPORT` là `TESTGKSK01...`, kèm ca kiểm tra thẻ rỗng Q2 và ca kiểm tra độ dài 30 ký tự tiếng Việt có dấu Q13) để thực hiện tuần tự 14 bước nghiệm thu trong `TEST-PLAN.md §5` với môi trường kiểm thử của Sở Y tế.
3. Ghi nhận đầy đủ kết quả thực tế (`msg_id`, `submission_id`, `certificate_id`, mã phản hồi, ảnh chụp màn hình bảng `gksk_*` và giao diện đối soát) vào `docs/evidence/S18/S18-report.md`, chốt các câu hỏi còn lại trong `docs/OPEN-QUESTIONS.md` và cập nhật `DATA-SPEC.md` nếu server thật có điểm khác biệt.
4. Cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang bước S19 khi chưa chốt xong S18.
```

---

#### Bước S19 — Đóng gói và hướng dẫn vận hành *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (Medium)` *(tiết kiệm quota: `Gemini Hydrogen (High)`)*
- **Lệnh `/` kèm theo**: **`/goal`**

```text
/goal Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục S19) và `docs/ARCHITECTURE.md`.

Thực hiện DUY NHẤT bước **S19 — Đóng gói và hướng dẫn vận hành**:
1. Cấu hình `server` khi chạy ở chế độ production phục vụ luôn thư mục tĩnh `client/dist` (một tiến trình Node/Express duy nhất, một cổng duy nhất cho cả giao diện React và `/api/*`).
2. Viết `docs/DEPLOY.md` chi tiết cho Windows Server: yêu cầu Node ≥ 20 LTS, cấu hình tài khoản & quyền MSSQL cho các bảng `gksk_*`, cấu hình `.env`, chạy dịch vụ nền bằng PM2 hoặc NSSM, cấu hình reverse proxy HTTPS, sao lưu DB, xoay vòng log, đổi mật khẩu/khóa RSA.
3. Viết `docs/USER-GUIDE.md` bằng tiếng Việt dễ hiểu cho nhân viên y tế, có nhúng ảnh chụp màn hình thực tế từ `docs/evidence/` cho toàn bộ quy trình: Đăng nhập → Tải mẫu Excel → Import Excel → Kiểm tra 4 tab Đối soát & Xem Drawer chi tiết → Xuất XML (`.xml` / `.zip`) → Đẩy cổng → Xuất Excel đối soát → Sửa lỗi trên file Excel đối soát & Import đè lại.
4. Viết và chạy script `scripts/verify-S19.mjs` chạy `npm run build`, khởi chạy tiến trình đơn `server/dist/index.js`, kiểm tra truy cập giao diện tĩnh + `/api/health` + `/api/config` trên cùng 1 cổng, lưu log vào `docs/evidence/S19/verify-output.txt` và chụp ảnh màn hình `docs/evidence/S19/production-single-port.png`.
5. Cập nhật `CHANGELOG.md` lên phiên bản `1.0.0`, đặt thẻ git `v1.0.0` và báo cáo nghiệm thu tổng kết theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**.
```

---

### PHẦN 3B — Phân hệ 2: Lưu Trú & Tạm Trú CSLT Bộ Công An (`CSLT-S1`–`CSLT-S7` · ✅ Hoàn thành trên `dev:mock`)

#### Bảng tổng hợp Model, Mức Thinking & Lệnh `/` (`CSLT-S1`–`CSLT-S7`)

| Bước | Tên bước | Model & Thinking khuyên dùng | Phương án tiết kiệm quota | Lệnh `/` kèm theo | Lý do chọn |
|---|---|---|---|---|---|
| **CSLT-S1** | Cấu hình (`HIS_*`, `CSLT_*`), Logger redact & Shared core CSLT | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | *(tùy chọn `/plan`)* | Nhiều ca biên chuẩn hóa (giới tính BHXH `0=Nam/1=Nữ`, 31 khoa, 63→34 tỉnh, mốc 30 ngày dương lịch `GH`, `thoiHanTamTruVnStr`, 2 múi giờ `TZ`) |
| **CSLT-S2** | CSDL MSSQL `003_cslt.sql` (3 bảng `gksk_cslt_*`) & Đồng bộ Repo | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | *(không cần)* | Đảm bảo 100% SQL `.input()` tham số hóa, đồng bộ `InMemory`/`Mssql`, `recoverCsltOnStartup()`, cập nhật đúng test tĩnh `repo.test.ts` |
| **CSLT-S3** | Mock HIS/CSLT, `hisClient`, `csltSessionStore` & `csltClient` (13 API) | **`Gemini Carbon (High)`** | `Gemini Neon (XHigh)` | **`/boost`** | Nhiều bẫy giao thức & concurrency: 2 Basic Auth, `soHoChieu` vs `soHc`, Refresh Mutex, Auto Revoke, `fallbackSingleOn400`, dừng ngay timeout/5xx, cấm log URL query token |
| **CSLT-S4** | Excel Templates CSLT (chống OOM `1048576→2000`) & `csltSyncService` | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | *(tùy chọn `/plan`)* | Xử lý bẫy `exceljs` 8,38M DataValidation, đọc/xuất 2 mẫu BCA (sheet `KBTT` ở vị trí 2, 653 dòng style sẵn) + Đối soát, Non-empty Merge `Q18` |
| **CSLT-S5** | `csltPortalService`, Routes `/api/cslt/*` & `/api/system/cslt-config` | **`Gemini Carbon (Medium)`** | `Gemini Neon (XHigh)` | **`/boost`** | Thứ tự gắn router, giữ nguyên 4 khóa `/api/config`, tách VN/NNN khi `declare`/`TS` & chặn trộn `GH`, khóa `DELETE 409`, dọn phiên/cache khi đổi nóng cấu hình |
| **CSLT-S6** | Frontend phân hệ Lưu trú (`/cslt`) & Cấu hình nóng HIS/CSLT | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | **`/goal`** | Giao diện đa trạng thái (6 tab, banner theo `CSLT_ENV`, Drawer sửa nhanh/`manual_confirm`, đặt ngày đi hàng loạt, hộp xác nhận 2 bước, chụp đủ 7 ảnh UI) |
| **CSLT-S7** | Kiểm thử toàn trình trên Mock, Quét bảo mật & Nghiệm thu (`Q14`) | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | **`/goal`** | Kiểm thử E2E toàn trình, quét 0 rò rỉ PII/token/URL query, đối chiếu API 7 thật (`Q14`), chạy `test:mssql` |

---

#### Bước CSLT-S1 — Cấu hình (`HIS_*`, `CSLT_*`), Logger redact & Shared core CSLT *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (High)` *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: *(Không bắt buộc; tùy chọn `/plan`)*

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
5. Chạy `npm run lint`, `npm run typecheck`, `npm test` xanh 100%, cập nhật `CHANGELOG.md` và báo cáo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**. Không làm sang `CSLT-S2`.
```

---

#### Bước CSLT-S2 — CSDL MSSQL (`003_cslt.sql`) & Đồng bộ Repository *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (High)` *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: *(Không cần)*

```text
Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/CSLT-SPEC.md` (§4), `docs/ARCHITECTURE.md` (§5), `docs/IMPLEMENTATION-PLAN.md` (mục CSLT-S2) và `server/src/db/repo.test.ts`.

Thực hiện DUY NHẤT bước **CSLT-S2 — CSDL MSSQL (`003_cslt.sql`) & Đồng bộ Repository**:
1. Tạo `server/src/db/migrations/003_cslt.sql` (`IF OBJECT_ID(..., N'U') IS NULL`, tuyệt đối không `DROP`/`TRUNCATE`) cho 3 bảng `dbo.gksk_cslt_batches`, `dbo.gksk_cslt_cases` (đủ cột `manual_edited`, `previous_status`, `UNIQUE (cslt_env, record_key)`), `dbo.gksk_cslt_submissions` (`ON DELETE CASCADE`) và 4 chỉ mục `ix_gksk_cslt_*`.
2. Mở rộng `server/src/db/types.ts` (`GKSK_TABLE_NAMES` đủ 8 bảng, thêm `csltBatches`, `csltCases`, `csltSubmissions`) và cài đặt đồng bộ 100% trên cả `InMemoryRepositories` lẫn `MssqlRepositories` (100% truy vấn dùng `.input()` tham số hóa), gồm `recoverCsltOnStartup()`.
3. Gọi `repos.csltCases.recoverCsltOnStartup()` trong `server/src/index.ts` lúc khởi động và cập nhật log khởi động thành `8 bảng gksk_*`.
4. Cập nhật `server/src/db/repo.test.ts` (đọc động toàn bộ `migrations/*.sql` thay vì chỉ 2 file, kiểm tra `deleteMatches.length >= 2` và mọi `DELETE` đều có `WHERE id = @id`) cùng contract test cho 3 repo CSLT và cập nhật `scripts/test-mssql.ts` hỗ trợ kiểm tra đủ 8 bảng `gksk_*`.
5. Viết & chạy `scripts/verify-CSLT-S2.ts` quét tĩnh SQL + chạy contract test lưu `docs/evidence/CSLT-S2/verify-output.txt`.
6. Chạy `npm run lint`, `npm run typecheck`, `npm test` xanh 100% (chỉ chạy `InMemoryRepositories`, không chạm MSSQL thật), cập nhật `CHANGELOG.md` và báo cáo 5 mục bắt buộc. Không làm sang `CSLT-S3`.
```

---

#### Bước CSLT-S3 — Mock HIS/CSLT, `hisClient`, `csltSessionStore` & `csltClient` (13 API) *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Carbon (High)` *(tiết kiệm quota: `Gemini Neon (XHigh)`)*
- **Lệnh `/` kèm theo**: **`/boost`**

```text
/boost Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/CSLT-SPEC.md` (§2.1, §5, §8), `docs/reference/huong_dan_tich_hop_api_cslt_v1_3_v1_5.md`, `docs/reference/his_soluutru_sample.json`, `docs/IMPLEMENTATION-PLAN.md` (mục CSLT-S3) và `docs/TEST-PLAN.md` (§8.3).

Thực hiện DUY NHẤT bước **CSLT-S3 — Mock HIS/CSLT, `hisClient`, `csltSessionStore` & `csltClient` (13 API)**:
1. Mở rộng `tools/mock-gksk-api` giả lập đầy đủ `POST /api/baocaobv/soluutru` (`khoa_id=0|null`, `qt=291|0`, giới tính `0=Nam/1=Nữ`, dữ liệu giả `TESTBA*`) và đủ **13 API CSLT v1.5** (kiểm riêng 2 khóa Basic Auth, hỗ trợ HTTP 200 kèm `code:"400"`, tách lẻ 400, giả lập timeout/5xx, kiểm đúng `soHc` ở API 13 & `soHoChieu` ở API 4).
2. Tạo `server/src/cslt/hisClient.ts` (dùng `fetch` Node 20, `HIS_TIMEOUT_MS`, header `X-Api-Key` / `X-Report-User`, hàm kiểm tra thông mạng HIS).
3. Tạo `server/src/cslt/csltSessionStore.ts` (RAM theo `ownerKey = "u:<username>"`, không lưu mật khẩu, **Refresh Mutex** theo từng user khi `Exp - nowSec <= 60`, kiểm quyền `kbtt:create-3th`, tự Revoke API 3 khi ngắt kết nối/đổi tài khoản/logout/idle/shutdown, hỗ trợ `clearAllWithRevoke()` khi đổi nóng cấu hình).
4. Tạo `server/src/cslt/csltClient.ts`: đủ 13 API, chuẩn hóa tiền tố `"Basic "` nếu thiếu, kiểm tra đồng thời `res.ok && String(body.code) === "200"`, cache TTL API 6–11 + tách cache API 8 theo `maTT` + `clearCatalogCache()`, chia lô `batchSize=50` + `fallbackSingleOn400`, **tuyệt đối KHÔNG retry/tách lẻ khi timeout hoặc `5xx`**, và **TUYỆT ĐỐI không log full URL / query string ở API 2 & API 3**.
5. Tạo `scripts/dev-mock.mjs` (chạy chuẩn Windows) và cập nhật `package.json` `"dev:mock": "node scripts/dev-mock.mjs"` để tự động ghi đè biến môi trường: `APP_ENV=test`, `GKSK_USE_IN_MEMORY_DB=1`, `GKSK_BASE_URL`/`HIS_API_SERVER_URL`/`CSLT_BASE_URL` = `http://127.0.0.1:4010`, `CSLT_ENV` mặc định `demo` (cho phép ghi đè `CSLT_ENV=production` khi chụp ảnh S6), và 2 khóa Basic Auth giả — đảm bảo `dev:mock` tuyệt đối không chạm HIS/CSLT/MSSQL thật dù `.env` đang trỏ thật. Mọi bằng chứng trong `docs/evidence/CSLT-*` chỉ được chứa dữ liệu giả `TEST*`/`TESTBA*`.
6. Viết integration test phủ toàn bộ `TEST-PLAN.md §8.3` (kèm quét log xác nhận 0 `refresh_token=`, 0 `access_token=`, 0 `AccessToken`/`RefreshToken`/`Basic `), viết & chạy `scripts/verify-CSLT-S3.ts` lưu `docs/evidence/CSLT-S3/verify-output.txt`.
7. Chạy `npm run lint`, `npm run typecheck`, `npm test` xanh 100%, cập nhật `CHANGELOG.md` và báo cáo 5 mục bắt buộc. Không làm sang `CSLT-S4`.
```

---

#### Bước CSLT-S4 — Excel Templates CSLT & `csltSyncService` *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (High)` *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: *(Không bắt buộc; tùy chọn `/plan`)*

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
5. Chạy `npm run lint`, `npm run typecheck`, `npm test` xanh 100%, cập nhật `CHANGELOG.md` và báo cáo 5 mục bắt buộc. Không làm sang `CSLT-S5`.
```

---

#### Bước CSLT-S5 — `csltPortalService`, Routes `/api/cslt/*` & `/api/system/cslt-config` *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Carbon (Medium)` *(tiết kiệm quota: `Gemini Neon (XHigh)`)*
- **Lệnh `/` kèm theo**: **`/boost`**

```text
/boost Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/CSLT-SPEC.md` (§4, §5.4, §7, §8), `docs/ARCHITECTURE.md` (§4), `docs/IMPLEMENTATION-PLAN.md` (mục CSLT-S5), `server/src/app.ts` và `server/src/routes/auth.ts`.

Thực hiện DUY NHẤT bước **CSLT-S5 — `csltPortalService`, Routes `/api/cslt/*` & `/api/system/cslt-config`**:
1. Tạo `server/src/services/csltPortalService.ts`:
   - `submitCases`: `dryRun: true|false`, `in-flight lock 409`, bắt buộc `confirmProduction === true` khi `CSLT_ENV === 'production'`, **chặn cứng dữ liệu thật lên `CSLT_ENV=demo` (`400 CSLT_DEMO_REAL_DATA_BLOCKED`)**, `TS`/`GH` chỉ cho `sent`/`extended` (`400 CSLT_INVALID_STATUS_FOR_CHECKOUT`), tự tách VN/NNN khi `declare`/`checkout` nhưng trả `400 CSLT_MIXED_QT_NOT_ALLOWED` khi `extend` trộn lẫn (`Q23`), chuyển `previous_status` → `sending` trước HTTP, cập nhật đồng bộ `ngay_di_date` + `case_fields_json.ngayDiDuKienStr` (+ `thoiHanTamTruStr` NNN) khi `GH` thành công (`Q22`), bảo toàn trạng thái thành công khi thao tác lặp/gia hạn lỗi.
   - `manualConfirmCase`: chỉ cho `unsent|invalid|failed`, bắt buộc `note ≥ 5` ký tự, ghi audit vào `gksk_cslt_submissions`.
2. Tạo `server/src/routes/cslt.ts` đủ toàn bộ endpoint `CSLT-SPEC.md §7`:
   - `GET /api/cslt/session` trả `{ csltEnv, csltBaseUrlHost, hisConfigured, csltConfigured, authenticated, session }` (**TUYỆT ĐỐI giữ nguyên 4 khóa của `GET /api/config`**).
   - `DELETE /api/cslt/cases/:id` khóa `409 CSLT_CASE_LOCKED` cho `sending|sent|checked_out|extended`.
   - `GET /api/cslt/export/bca-excel` bắt buộc `qt=291|0`.
   - `POST /api/cslt/check-connection` mở cho **mọi user có quyền `cslt.view`**.
3. Cập nhật `server/src/routes/system.ts` thêm `GET / PUT /api/system/cslt-config` (cập nhật nóng RAM + `.env`, ép `https://` khi `production` — chỉ cho `http://` loopback khi `APP_ENV=test`, khi đổi `csltEnv`/`csltBaseUrl`/`BasicAuth` tự thu hồi & xóa toàn bộ phiên trong `csltSessionStore` + xóa cache danh mục API 6–11).
4. Cập nhật `server/src/routes/auth.ts`: trong `POST /api/auth/logout`, đọc `sessionStore.getSessionFromRequest(req)` **TRƯỚC** `sessionStore.revokeSignedToken(existingToken)` rồi gọi `csltSessionStore.revokeByOwner('u:' + username)` (best-effort `try/catch`).
5. Cập nhật `server/src/app.ts` (gắn router CSLT đúng thứ tự & gắn middleware phân quyền trực tiếp theo từng route); gắn shutdown hook `SIGINT`/`SIGTERM` revoke phiên CSLT trên `server/src/index.ts`.
6. Viết Supertest integration test cho toàn bộ ca ở `CSLT-S5` & `TEST-PLAN.md §8.4`, chạy `scripts/verify-CSLT-S5.ts` lưu `docs/evidence/CSLT-S5/verify-output.txt`.
7. Chạy `npm run lint`, `npm run typecheck`, `npm test` xanh 100%, cập nhật `CHANGELOG.md` và báo cáo 5 mục bắt buộc. Không làm sang `CSLT-S6`.
```

---

#### Bước CSLT-S6 — Frontend Phân Hệ Lưu Trú (`/cslt`) & Cấu Hình Nóng HIS/CSLT *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (High)` *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: **`/goal`**

```text
/goal Hãy kích hoạt skill `gksk-step-runner`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/CSLT-SPEC.md`, `docs/USER-GUIDE.md` (Phần II), `docs/IMPLEMENTATION-PLAN.md` (mục CSLT-S6) và `client/src/App.tsx`.

Thực hiện DUY NHẤT bước **CSLT-S6 — Frontend Phân Hệ Lưu Trú (`/cslt`) & Cấu Hình Nóng HIS/CSLT**:
1. Tạo `client/src/api/cslt.ts` (mọi request qua `http.ts` gắn `X-Requested-With: gksk`), cập nhật `client/src/api/system.ts` và thêm mục điều hướng **`Lưu trú (CSLT)`** (`/cslt`) trên `client/src/App.tsx`.
2. Xây dựng `client/src/pages/CsltPage.tsx` và các component trong `client/src/components/cslt/` (nhất quán giao diện GKSK, không dùng `alert()`/`confirm()`):
   - `CsltConnectionBar.tsx`: lấy `csltEnv` từ `GET /api/cslt/session`, hiển thị badge `[DEMO]`/`[PRODUCTION]`, banner đỏ cảnh báo khi `CSLT_ENV === 'production'` (độc lập `APP_ENV`), form đăng nhập/đổi tài khoản/ngắt kết nối CSLT cá nhân (xóa trắng ô mật khẩu sau submit), nút **🔌 Kiểm tra kết nối HIS & CSLT**.
   - `CsltSyncModal.tsx`: 2 tab (Kéo từ HIS có `Tất cả khoa (Toàn viện)` & Import Excel 2 mẫu), bảng Preview mặc định chỉ chọn HSBA mới, nút chọn hồ sơ có cập nhật, checkbox *"Ghi đè toàn bộ theo nguồn"*.
   - `CsltPage.tsx`: 6 tab trạng thái kèm bộ đếm, lọc theo Quốc tịch (`VN`/`NNN`), Khoa, ngày đến, đợt lấy, tìm kiếm; nút **📅 Đặt ngày đi dự kiến hàng loạt**; nút **📄 Xuất mẫu Cổng BCA** (theo `qt`) & **📊 Xuất Excel Đối soát**; nút `TS`/`GH` chỉ bật khi các dòng đã chọn đều `sent`/`extended` (và `GH` khóa nếu chọn trộn VN + NNN); nút Xóa chỉ hiện cho `invalid|unsent|failed`.
   - `CsltCaseDrawer.tsx`: xem đủ trường + payload JSON đã cô lập `SoBenhAn` + lịch sử gửi; sửa nhanh khi `invalid|unsent|failed` (khóa khi đã đẩy/`sending`); nút **✅ Xác nhận đã có trên cổng (`manual_confirm`)** bắt buộc nhập lý do ≥ 5 ký tự.
   - `CsltSubmitModal.tsx`: quy trình 2 bước (`dryRun` → gửi thật, checkbox xác nhận bắt buộc theo `CSLT_ENV === 'production'`, cảnh báo rõ ở `demo`).
3. Cập nhật `client/src/components/SystemAdminModal.tsx`: thêm khung **Cấu hình nóng HIS & Cổng CSLT Bộ Công An** *(sau RBAC-S3 điều khiển hiển thị theo quyền `system.config_cslt`)*.
4. Viết component test (Vitest + Testing Library), khởi chạy `npm run dev:mock` (và chạy `$env:CSLT_ENV='production'; npm run dev:mock` cho ảnh `06-cslt-prod-env-banner.png` — vẫn trỏ mock `http://127.0.0.1:4010`, không chạm cổng thật), dùng **Browser Subagent** thao tác thực tế và chụp đủ 7 ảnh tại `docs/evidence/CSLT-S6/` (`01-cslt-main-list.png` .. `07-system-admin-cslt-config.png`, xác nhận 0 lỗi console, 0 lộ token, **100% ảnh & log chỉ chứa dữ liệu giả `TEST*`/`TESTBA*`**).
5. Chạy `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` xanh 100%, cập nhật `CHANGELOG.md` và báo cáo 5 mục bắt buộc. Không làm sang `CSLT-S7`.
```

---

#### Bước CSLT-S7 — Kiểm Thử Toàn Trình Trên Mock, Quét Bảo Mật & Nghiệm Thu *(✅ Đã hoàn thành trên `dev:mock`)*
- **Model & Mức Thinking**: `Gemini Neon (High)` *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: **`/goal`**

```text
/goal Hãy kích hoạt skill `gksk-step-runner` và `gksk-protocol-guard`, đọc `AGENTS.md`, `CHANGELOG.md`, `docs/IMPLEMENTATION-PLAN.md` (mục CSLT-S7), `docs/TEST-PLAN.md` (§8) và `docs/OPEN-QUESTIONS.md` (`Q14`).

Thực hiện DUY NHẤT bước **CSLT-S7 — Kiểm Thử Toàn Trình Trên Mock, Quét Bảo Mật & Nghiệm Thu**:
1. Viết & chạy kịch bản kiểm thử toàn trình `scripts/verify-CSLT-S7.mjs` trên `dev:mock` (và `npm run test:mssql` nếu cấu hình `TEST_MSSQL_*`): đăng nhập user nghiệp vụ → Kiểm tra kết nối → Đăng nhập CSLT → Kéo HIS (`khoa_id=0`) → Lưu HSBA mới → Kéo lại xác nhận bỏ qua trùng → Đặt ngày đi dự kiến hàng loạt / sửa nhanh Drawer → Đẩy cổng 2 bước (`fallbackSingleOn400`) → `TS`/`GH` trên `sent`/`extended` → `manual_confirm` → Xuất mẫu Cổng BCA & Xuất Excel Đối soát → Đăng xuất app xác nhận tự Revoke API 3.
2. Quét toàn bộ file log lượt chạy khẳng định **0** kết quả chứa họ tên/CCCD/hộ chiếu giả, `AccessToken`, `RefreshToken`, `refresh_token=`, `access_token=`, `CSLT_BASIC_AUTH`, `HIS_API_KEY`.
3. Phối hợp người dùng đối chiếu thực tế trước khi go-live production: (a) mã tỉnh TP. Hà Nội trên API 7 thật (`/cms-backend/public/dm-tinh-tp/get-all`) để chốt `Q14`, và (b) 1 mẫu phản hồi JSON thật từ API HIS `/api/baocaobv/soluutru` để xác nhận lại quy ước giới tính `Q15` (`0=Nam, 1=Nữ`) — tuyệt đối không lưu dữ liệu bệnh nhân thật vào repo hay `docs/evidence/CSLT-S7/`.
4. Lưu biên bản `docs/evidence/CSLT-S7/CSLT-S7-report.md` (chỉ chứa dữ liệu giả `TEST*`), log quét bảo mật và ảnh chụp màn hình luồng toàn trình vào `docs/evidence/CSLT-S7/`.
5. Chạy `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` xanh 100% (0 hồi quy GKSK), cập nhật `CHANGELOG.md` và báo cáo theo đúng **Mẫu Báo cáo bàn giao 5 mục bắt buộc**.
```

---

### PHẦN 3C — Phân Quyền Theo Nhóm & Chi Tiết Theo User (`RBAC-S1`–`RBAC-S3` · ✅ Hoàn thành `v1.3`)

#### Bảng tổng hợp Model, Mức Thinking & Lệnh `/` (`RBAC-S1`–`RBAC-S3`)

| Bước | Tên bước | Model & Thinking khuyên dùng | Phương án tiết kiệm quota | Lệnh `/` kèm theo | Lý do chọn |
|---|---|---|---|---|---|
| **RBAC-S1** | Shared RBAC Catalog, Migration `004_rbac.sql` (12 bảng `gksk_*`), Repository Parity & CLI `--super-admin` | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | *(không bắt buộc; tùy chọn `/plan`)* | Đặc tả & schema đã khóa 100%, phạm vi tập trung ở `shared/rbac`, `db/`, `test-mssql.ts` và `set-user.ts` |
| **RBAC-S2** | Backend `rbacService` (Realtime, Anti-Lockout, Chống leo thang đối xứng), `requirePermission`, Routes `/api/roles*` & Nâng cấp toàn bộ Routes/Tests | **`Gemini Carbon (High)`** | `Gemini Neon (XHigh)` | **`/boost`** | Bước lõi bảo mật phức tạp nhất: đụng toàn bộ 7 router, chống leo thang đối xứng, break-glass `.env`, phụ thuộc quyền & toàn bộ test backend |
| **RBAC-S3** | Frontend Quản lý Nhóm quyền & Phân quyền User (`SystemAdminModal`), Ẩn UI theo 17 quyền, `USER-GUIDE.md` & E2E trên `dev:mock` | **`Gemini Neon (High)`** | `Orchestrator (Neon)` | **`/goal`** | Bước dài nhiều đầu việc (UI ma trận 17 quyền + ẩn nút toàn app + chụp 7 ảnh Playwright + cập nhật `USER-GUIDE.md` + `test:e2e` + `verify-CSLT-S7`), cần chạy tới đích không dừng giữa chừng |

---

#### Bước RBAC-S1 — Shared RBAC Catalog, Migration `004_rbac.sql` & Repository Parity *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (High)` *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: *(Không bắt buộc; tùy chọn `/plan`)*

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

#### Bước RBAC-S2 — Backend `rbacService`, Middleware `requirePermission`, Routes `/api/roles*` & Nâng cấp toàn bộ Routes/Tests *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Carbon (High)` *(tiết kiệm quota: `Gemini Neon (XHigh)`)*
- **Lệnh `/` kèm theo**: **`/boost`**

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

#### Bước RBAC-S3 — Frontend Quản lý Nhóm quyền & Phân quyền User (`SystemAdminModal`), Ẩn UI theo 17 Quyền & E2E *(✅ Đã hoàn thành)*
- **Model & Mức Thinking**: `Gemini Neon (High)` *(tiết kiệm quota: `Orchestrator (Neon)`)*
- **Lệnh `/` kèm theo**: **`/goal`**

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
