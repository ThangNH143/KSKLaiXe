# TÀI LIỆU HƯỚNG DẪN SỬ DỤNG API: KHAI BÁO TẠM TRÚ & THÔNG BÁO LƯU TRÚ (CSLT)

> Dành cho Cơ sở lưu trú (3rd Party) — Phiên bản 1.5 | Tháng 10/2026 (Trích xuất từ `HD_Tichhop-API-CSLT-v1.3.docx.pdf`)

## 1. Tổng quan

Tài liệu mô tả các API của hệ thống **Khai báo tạm trú cho người nước ngoài và Thông báo lưu trú cho công dân Việt Nam (KBTT)** dành cho cơ sở lưu trú (CSLT) tích hợp qua bên thứ ba.

| Nhóm API | Các chức năng chính |
| :--- | :--- |
| **Nhóm Xác thực** | Get Token (API 1), Refresh Token (API 2), Revoke Token (API 3) |
| **Nhóm Nghiệp vụ** | Khai báo tạm trú NNN (API 4), Khai báo lưu trú VN (API 5), Đổi ngày đi VN (API 12), Đổi ngày đi NNN (API 13) |
| **Nhóm Danh mục** | Quốc tịch (API 6), Tỉnh/TP (API 7), Phường/Xã (API 8), Lý do cư trú (API 9), Loại giấy tờ (API 10), Nơi cư trú (API 11) |

- **Base URL (Production):** `https://api-tbltkbtt.bocongan.gov.vn`
- **Kiểu xác thực:** OAuth 2.0 - Bearer Token

> **Lưu ý:** Để gọi các API Khai báo (API 4, 5, 12, 13) bắt buộc phải có `AccessToken` từ **API 1 (Get Token)**. Khi token hết hạn dùng **API 2 (Refresh Token)**. Kết thúc phiên dùng **API 3 (Revoke Token)**.

### Thông tin môi trường Demo

| Thuộc tính | Giá trị |
| :--- | :--- |
| **Demo URL** | `https://api-kbtt.ai-vlab.com` |
| **Demo username** | `demo_tich_hop` |
| **Demo password** | `Demo@#$12345` |

---

## 2. API 1 – Lấy Token (Get Token)

### 2.1. Thông tin endpoint

| Thuộc tính | Giá trị |
| :--- | :--- |
| **URL** | `https://api-tbltkbtt.bocongan.gov.vn/authorization-service/oauth/token` |
| **Phương thức** | `POST` |
| **Content-Type** | `application/x-www-form-urlencoded` |
| **Authorization** | `Basic QVBJX0NTTFQ6aTJuVnhCZEdGcjdqMTNkT3FJ` |

### 2.2. Header

| Tên trường | Kiểu | Bắt buộc | Mô tả |
| :--- | :--- | :---: | :--- |
| `Authorization` | `string` | Có | Giá trị: `"Basic QVBJX0NTTFQ6aTJuVnhCZEdGcjdqMTNkT3FJ"` (Base64 của `"API_CSLT:i2nVxBdGFr7j13dOqI"`) |
| `Content-Type` | `string` | Có | Bắt buộc là `application/x-www-form-urlencoded` |

### 2.3. Body (Form Parameters)

| Tên trường | Kiểu | Bắt buộc | Mô tả |
| :--- | :--- | :---: | :--- |
| `username` | `string` | Có | Tên đăng nhập tài khoản CSLT. Ví dụ: `toantestcslt1` |
| `password` | `string` | Có | Mật khẩu tài khoản. Ví dụ: `Abc@1234` |
| `grant-type` | `string` | Có | Loại grant, giá trị cố định: `"api_cslt"` |

### 2.4. Ví dụ Request

```bash
curl --location 'https://api-tbltkbtt.bocongan.gov.vn/authorization-service/oauth/token' \
  --header 'Authorization: Basic QVBJX0NTTFQ6aTJuVnhCZEdGcjdqMTNkT3FJ' \
  --header 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'username=toantestcslt1' \
  --data-urlencode 'password=Abc@1234' \
  --data-urlencode 'grant-type=api_cslt'
```

### 2.5. Response thành công (`200`)

```json
{
  "code": "200",
  "message": "Thành công",
  "data": {
    "AccessToken": "87c19dcf-xxxx-4c46-b1b7-288feb8cb9a2",
    "RefreshToken": "74d3214e-xxxx-49d2-88b3-4cfb698fe463",
    "TokenType": "bearer",
    "Exp": 1775631277,
    "Authorities": ["kbtt:create-3th", "CLIENT_API_CSLT"],
    "ClientId": 7,
    "LoaiTK": "CSLT",
    "CsltId": "1000227",
    "CsltKhuVuc": 86,
    "CsltDonVi": 1332,
    "MaTTCuaCslt": "101",
    "MaPxCuaCslt": "101900256",
    "IsCsltChinh": true
  }
}
```

### 2.6. Mô tả trường `data`

| Trường | Kiểu | Mô tả |
| :--- | :--- | :--- |
| `AccessToken` | `string` | Token truy cập (Bearer). Dùng để gọi API Khai báo |
| `RefreshToken` | `string` | Token gia hạn. Dùng cho API Refresh Token |
| `TokenType` | `string` | Loại token, luôn là `"bearer"` |
| `Exp` | `int64` | Thời điểm hết hạn (Unix timestamp, giây) |
| `Authorities` | `string[]` | Danh sách quyền. Cần có `"kbtt:create-3th"` để khai báo |
| `ClientId` | `integer` | ID client trong hệ thống |
| `LoaiTK` | `string` | Loại tài khoản, giá trị: `"CSLT"` |
| `CsltId` | `string` | Mã định danh cơ sở lưu trú |
| `CsltKhuVuc` | `integer` | Mã khu vực CSLT |
| `CsltDonVi` | `integer` | Mã đơn vị hành chính CSLT |
| `MaTTCuaCslt` | `string` | Mã tỉnh/thành phố |
| `MaPxCuaCslt` | `string` | Mã phường/xã |
| `IsCsltChinh` | `boolean` | `true` = cơ sở chính (không phải chi nhánh) |

---

## 3. API 2 – Làm mới Token (Refresh Token)

Gọi API này khi `AccessToken` hết hạn (kiểm tra trường `Exp`). Không cần đăng nhập lại bằng username/password.

### 3.1. Thông tin endpoint

| Thuộc tính | Giá trị |
| :--- | :--- |
| **URL** | `https://api-tbltkbtt.bocongan.gov.vn/authorization-service/oauth/refresh-token?refresh_token={RefreshToken}` |
| **Phương thức** | `POST` |
| **Authorization** | `Basic QVBJX0MwNjp4aGhtUWE2eVZJbGZDRHA=` |

### 3.2. Header

| Tên trường | Kiểu | Bắt buộc | Mô tả |
| :--- | :--- | :---: | :--- |
| `Authorization` | `string` | Có | Giá trị: `"Basic QVBJX0MwNjp4aGhtUWE2eVZJbGZDRHA="` |

### 3.3. Query Parameter

| Tên trường | Kiểu | Bắt buộc | Mô tả |
| :--- | :--- | :---: | :--- |
| `refresh_token` | `string` | Có | `RefreshToken` lấy từ API Get Token (API 1) |

### 3.4. Ví dụ Request

```bash
curl --location --request POST 'https://api-tbltkbtt.bocongan.gov.vn/authorization-service/oauth/refresh-token?refresh_token=43d208e7-xxxx-47e6-be44-9714651ae190' \
  --header 'Authorization: Basic QVBJX0MwNjp4aGhtUWE2eVZJbGZDRHA='
```

### 3.5. Response thành công (`200`)

```json
{
  "code": "200",
  "message": "Thành công",
  "data": {
    "AccessToken": "87c19dcf-xxxx-4c46-b1b7-288feb8cb9a2",
    "RefreshToken": "74d3214e-xxxx-49d2-88b3-4cfb698fe463",
    "TokenType": "bearer",
    "Exp": 1775631277,
    "Authorities": ["kbtt:create-3th", "CLIENT_API_CSLT"],
    "ClientId": 7,
    "LoaiTK": "CSLT",
    "CsltId": "1000227",
    "CsltKhuVuc": 86,
    "CsltDonVi": 1332,
    "MaTTCuaCslt": "101",
    "MaPxCuaCslt": "101900256",
    "IsCsltChinh": true
  }
}
```

### 3.6. Mô tả trường `data`

| Trường | Kiểu | Mô tả |
| :--- | :--- | :--- |
| `AccessToken` | `string` | `AccessToken` mới để thay thế token cũ |
| `TokenType` | `string` | Loại token, luôn là `"bearer"` |
| `Exp` | `int64` | Thời điểm hết hạn `AccessToken` (Unix timestamp) |
| `RefreshToken` | `string` | `RefreshToken` mới (dùng cho lần refresh tiếp theo) |
| `Authorities` | `string[]` | Danh sách quyền được cấp |

---

## 4. API 3 – Xóa phiên đăng nhập (Revoke Token)

Gọi API này để vô hiệu hóa `AccessToken` khi đăng xuất hoặc không còn cần phiên làm việc.

### 4.1. Thông tin endpoint

| Thuộc tính | Giá trị |
| :--- | :--- |
| **URL** | `https://api-tbltkbtt.bocongan.gov.vn/authorization-service/oauth/revoke?access_token={AccessToken}` |
| **Phương thức** | `DELETE` |
| **Authorization** | `Basic QVBJX0MwNjp4aGhtUWE2eVZJbGZDRHA=` |

### 4.2. Header

| Tên trường | Kiểu | Bắt buộc | Mô tả |
| :--- | :--- | :---: | :--- |
| `Authorization` | `string` | Có | Giá trị: `"Basic QVBJX0MwNjp4aGhtUWE2eVZJbGZDRHA="` |

### 4.3. Query Parameter

| Tên trường | Kiểu | Bắt buộc | Mô tả |
| :--- | :--- | :---: | :--- |
| `access_token` | `string` | Có | `AccessToken` cần xóa |

### 4.4. Ví dụ Request

```bash
curl --location --request DELETE 'https://api-tbltkbtt.bocongan.gov.vn/authorization-service/oauth/revoke?access_token=cd7869c5-xxxx-46f7-ac75-10992bb7915e' \
  --header 'Authorization: Basic QVBJX0MwNjp4aGhtUWE2eVZJbGZDRHA='
```

### 4.5. Response thành công (`200`)

```json
{
  "code": "200",
  "message": "Thành công",
  "data": null
}
```

---

## 5. API 4 – Khai báo tạm trú cho người nước ngoài

Bắt buộc phải có `AccessToken` hợp lệ từ API 1. Token được truyền qua `Authorization` Bearer header.

### 5.1. Thông tin endpoint

| Thuộc tính | Giá trị |
| :--- | :--- |
| **URL** | `https://api-tbltkbtt.bocongan.gov.vn/client-service/kbtt/kbtt-3th` |
| **Phương thức** | `POST` |
| **Content-Type** | `application/json` |
| **Xác thực** | `Authorization: Bearer {AccessToken}` |

### 5.2. Header

| Tên trường | Kiểu | Bắt buộc | Mô tả |
| :--- | :--- | :---: | :--- |
| `Content-Type` | `string` | Có | `application/json` |
| `Authorization` | `string` | Có | `Bearer {AccessToken}`. Ví dụ: `"Bearer eyJhbGci..."` |

### 5.3. Body (mảng JSON khai báo)

| Tên trường | Kiểu | Bắt buộc | Mô tả |
| :--- | :--- | :---: | :--- |
| `hoTen` | `string` | Có | Họ và tên đầy đủ của khách |
| `quocTich` | `string` | Có | Mã quốc tịch (lấy từ API 6). Ví dụ: `"RUS"` |
| `soHoChieu` | `string` | Có | Số hộ chiếu / giấy tờ tùy thân |
| `gioiTinh` | `string` | Có | Giới tính: `"M"` = Nam, `"F"` = Nữ |
| `loaiNgayThangNamSinh` | `string` | Có | `"D"` = đầy đủ ngày/tháng/năm; `"Y"` = chỉ năm sinh (ví dụ năm 2000 -> gửi `ngayThangNamSinhStr = "2000-01-01"`) |
| `ngayThangNamSinhStr` | `string` | Có | Ngày sinh – định dạng: `YYYY-MM-DD` |
| `ngayDenCsltStr` | `string` | Có | Ngày giờ đến CSLT – định dạng: `YYYY-MM-DD HH:mm:ss` |
| `ngayDiDuKienStr` | `string` | Có | Ngày giờ đi dự kiến – định dạng: `YYYY-MM-DD HH:mm:ss` |
| `soPhong` | `string` | Không (*) | Số phòng lưu trú |
| `anhHoChieuB64` | `string` | Không | Ảnh hộ chiếu Base64 (JPEG/PNG). Nên gửi để xác minh tốt hơn |
| `thoiHanTamTruStr` | `string` | Có | Thời hạn tạm trú – định dạng: `YYYY-MM-DD HH:mm:ss` |

> **(*) Lưu ý:** CSLT thuộc loại hình `'Khách sạn, nhà trọ'`, `'Khu công nghiệp, chế xuất'`, `'Chung cư, cơ sở y tế, kí túc xá'`, `'Chung cư'` thì `soPhong` là **bắt buộc**.

### 5.4. Ví dụ Request

```bash
curl --location 'https://api-tbltkbtt.bocongan.gov.vn/client-service/kbtt/kbtt-3th' \
  --header 'Content-Type: application/json' \
  --header 'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...' \
  --data '[
    {
      "hoTen": "Nguyen Van A",
      "quocTich": "RUS",
      "soHoChieu": "B12345678",
      "gioiTinh": "M",
      "loaiNgayThangNamSinh": "D",
      "ngayThangNamSinhStr": "1990-05-15",
      "ngayDenCsltStr": "2026-04-07 14:00:00",
      "ngayDiDuKienStr": "2026-04-10 12:00:00",
      "soPhong": "101",
      "anhHoChieuB64": "/9j/4AAQ...",
      "thoiHanTamTruStr": "2026-07-30 23:59:59"
    }
  ]'
```

### 5.5. Response

- **Thành công (`200`):**
```json
{ "code": "200", "message": "Thành công", "data": null }
```

- **Lỗi nghiệp vụ (`400`) – ví dụ:**
```json
{
  "code": "400",
  "message": "Bản khai báo 1: Ngày đi dự kiến phải lớn hoặc bằng ngày hôm qua, Bản khai báo 1: Số hộ chiếu đang tạm trú tại CSLT và chưa checkout",
  "data": null
}
```

### 5.6. Các lỗi nghiệp vụ thường gặp

| Thông báo lỗi | Nguyên nhân & Cách xử lý |
| :--- | :--- |
| Ngày đi dự kiến phải lớn hoặc bằng ngày hôm qua | `ngayDiDuKienStr` là ngày quá khứ. Điều chỉnh lại. |
| Ngày đến Cslt phải là ngày hiện tại hoặc hôm qua | `ngayDenCsltStr` không hợp lệ. Chỉ chấp nhận hôm nay hoặc hôm qua. |
| Số hộ chiếu đang tạm trú tại CSLT và chưa checkout | Khách chưa checkout. Cần xử lý checkout trước khi khai báo mới. |
| Đã tồn tại khai báo trùng thời gian tại CSLT | Trùng khoảng thời gian khai báo cho cùng số hộ chiếu. |
| Ngày đi dự kiến phải lớn hoặc bằng ngày đến Cslt | Điều chỉnh `ngayDiDuKienStr` lớn hơn `ngayDenCsltStr`. |
| Thời hạn tạm trú phải lớn hoặc bằng hôm nay | Điều chỉnh `thoiHanTamTruStr`. |

---

## 6. API 5 – Khai báo lưu trú cho người Việt Nam

### 6.1. Thông tin endpoint

| Thuộc tính | Giá trị |
| :--- | :--- |
| **URL** | `https://api-tbltkbtt.bocongan.gov.vn/client-service/kbtt-vn/kbtt-3th` |
| **Phương thức** | `POST` |
| **Content-Type** | `application/json` |
| **Xác thực** | `Authorization: Bearer {AccessToken}` |

### 6.2. Header

| Tên trường | Kiểu | Bắt buộc | Mô tả |
| :--- | :--- | :---: | :--- |
| `Content-Type` | `string` | Có | `application/json` |
| `Authorization` | `string` | Có | `Bearer {AccessToken}`. Ví dụ: `"Bearer eyJhbGci..."` |

### 6.3. Body (mảng JSON khai báo)

| Tên trường | Kiểu | Bắt buộc | Mô tả |
| :--- | :--- | :---: | :--- |
| `hoTen` | `string` | Có | Họ và tên đầy đủ của khách |
| `gioiTinh` | `string` | Có | Giới tính: `"M"` = Nam, `"F"` = Nữ |
| `soDienThoai` | `string` | Không | Số điện thoại của khách |
| `ngayThangNamSinhStr` | `string` | Có | Ngày sinh – định dạng: `YYYY-MM-DD` |
| `ghiChu` | `string` | Không | Ghi chú |
| `noiCuTru` | `int64` | Không | Giá trị lấy tại danh mục Nơi cư trú (API 11) |
| `maTT` | `string` | Không | Mã tỉnh thành lấy tại danh mục Tỉnh thành (API 7) |
| `maPX` | `string` | Không | Mã phường xã lấy tại danh mục Phường Xã (API 8) |
| `diaChi` | `string` | Không | Địa chỉ chi tiết |
| `ngayDenCsltStr` | `string` | Có | Ngày giờ đến CSLT – định dạng: `YYYY-MM-DD HH:mm:ss` |
| `ngayDiDuKienStr` | `string` | Có | Ngày giờ đi dự kiến – định dạng: `YYYY-MM-DD HH:mm:ss` |
| `soPhong` | `string` | Không (*) | Số phòng lưu trú |
| `lyDoCuTru` | `int64` | Có | Lý do cư trú lấy tại danh mục lý do cư trú (API 9) |
| `lyDoChiTiet` | `string` | Không | Lý do cư trú chi tiết, chỉ có giá trị khi `lyDoCuTru = 20` |
| `loaiGiayTo` | `int64` | Có | Loại giấy tờ lấy tại danh mục loại giấy tờ (API 10) |
| `soGiayTo` | `string` | Có | Số giấy tờ |
| `anhTruocB64` | `string` | Không | Ảnh giấy tờ mặt trước Base64 (JPEG/PNG). Với `loaiGiayTo = 4` (Hộ chiếu), nếu có ảnh đưa vào trường này |
| `anhSauB64` | `string` | Không | Ảnh giấy tờ mặt sau Base64 (JPEG/PNG). Nên gửi để xác minh tốt hơn |

> **(*) Lưu ý:**
> - CSLT thuộc loại hình `'Khách sạn, nhà trọ'`, `'Khu công nghiệp, chế xuất'`, `'Chung cư, cơ sở y tế, kí túc xá'`, `'Chung cư'` thì `soPhong` là **bắt buộc**.
> - **Quy tắc validate `soGiayTo`:**
>   - **Thẻ CCCD / Thẻ Căn Cước:** phải gồm đúng `12` chữ số.
>   - **CMND:** phải gồm `9` hoặc `12` chữ số.
>   - **Giấy phép lái xe:** chỉ chứa chữ và số, tối đa `20` ký tự.
>   - **Hộ chiếu:** chỉ chứa chữ cái và số, tối đa `10` ký tự.
>   - **Thẻ BHYT:** chỉ chứa chữ và số, tối đa `20` ký tự.
>   - Số giấy tờ **không được** có ký tự đặc biệt hoặc khoảng trắng.

### 6.4. Ví dụ Request

```bash
curl --location 'https://api-tbltkbtt.bocongan.gov.vn/client-service/kbtt-vn/kbtt-3th' \
  --header 'Content-Type: application/json' \
  --header 'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...' \
  --data '[
    {
      "hoTen": "NGƯỜI VIỆT 1",
      "gioiTinh": "M",
      "soDienThoai": "01235142",
      "ngayThangNamSinhStr": "2006-01-02",
      "ghiChu": "",
      "noiCuTru": 1,
      "maTT": "101",
      "maPX": "101900319",
      "diaChi": "121212",
      "ngayDenCsltStr": "2026-04-08 00:00:00",
      "ngayDiDuKienStr": "2026-04-08 23:59:59",
      "soPhong": "1123",
      "lyDoCuTru": 1,
      "lyDoChiTiet": "",
      "loaiGiayTo": 1,
      "soGiayTo": "15247854",
      "anhTruocB64": "/9j/4AAQ...",
      "anhSauB64": "/9j/4AAQ..."
    }
  ]'
```

### 6.5. Response

- **Thành công (`200`):**
```json
{ "code": "200", "message": "Thành công", "data": null }
```

- **Lỗi nghiệp vụ (`400`) – ví dụ:**
```json
{
  "code": "400",
  "message": "Bản khai báo 1: Ngày đi dự kiến phải lớn hoặc bằng ngày hôm qua, Bản khai báo 1: Số hộ chiếu đang tạm trú tại CSLT và chưa checkout",
  "data": null
}
```

### 6.6. Các lỗi nghiệp vụ thường gặp

| Thông báo lỗi | Nguyên nhân & Cách xử lý |
| :--- | :--- |
| Ngày đi dự kiến phải lớn hoặc bằng ngày hôm qua | `ngayDiDuKienStr` là ngày quá khứ. Điều chỉnh lại. |
| Ngày đến Cslt phải là ngày hiện tại hoặc hôm qua | `ngayDenCsltStr` không hợp lệ. Chỉ chấp nhận hôm nay hoặc hôm qua. |
| Số hộ chiếu đang tạm trú tại CSLT và chưa checkout | Khách chưa checkout. Cần xử lý checkout trước khi khai báo mới. |
| Đã tồn tại khai báo trùng thời gian tại CSLT | Trùng khoảng thời gian khai báo cho cùng số hộ chiếu. |
| Ngày đi dự kiến phải lớn hoặc bằng ngày đến Cslt | Điều chỉnh `ngayDiDuKienStr` lớn hơn `ngayDenCsltStr`. |

---

## 7. API 6 – Danh mục Quốc tịch

API công khai, **không cần token**. Dùng để lấy danh sách quốc tịch và điền vào trường `quocTich` khi khai báo.

- **URL:** `https://api-tbltkbtt.bocongan.gov.vn/cms-backend/public/dm-qt/3th/get-all`
- **Phương thức:** `GET`
- **Xác thực:** Không yêu cầu

```bash
curl --location 'https://api-tbltkbtt.bocongan.gov.vn/cms-backend/public/dm-qt/3th/get-all'
```

### Response thành công (`200`)

```json
{
  "code": "200",
  "message": "Thành công",
  "data": [
    { "maQT": "VN", "tenQT": "Việt Nam", "tenQTEn": "VIETNAM" },
    { "maQT": "D", "tenQT": "Đức", "tenQTEn": "GERMANY" }
  ]
}
```

| Trường | Kiểu | Mô tả |
| :--- | :--- | :--- |
| `maQT` | `string` | Mã quốc tịch – dùng điền vào trường `quocTich` |
| `tenQT` | `string` | Tên quốc tịch tiếng Việt |
| `tenQTEn` | `string` | Tên quốc tịch tiếng Anh |

---

## 8. API 7 – Danh mục Tỉnh/Thành phố

API công khai, **không cần token**. Dùng để lấy danh sách tỉnh/thành phố (cần cho việc tra cứu phường/xã ở API 8).

- **URL:** `https://api-tbltkbtt.bocongan.gov.vn/cms-backend/public/dm-tinh-tp/get-all`
- **Phương thức:** `GET`
- **Xác thực:** Không yêu cầu

```bash
curl --location 'https://api-tbltkbtt.bocongan.gov.vn/cms-backend/public/dm-tinh-tp/get-all'
```

### Response thành công (`200`)

```json
{
  "code": "200",
  "message": "Thành công",
  "data": [
    { "maTT": "805", "tenTT": "An Giang", "tenTTEn": "AN GIANG" },
    { "maTT": "201", "tenTT": "Hà Nội", "tenTTEn": "HA NOI" }
  ]
}
```

| Trường | Kiểu | Mô tả |
| :--- | :--- | :--- |
| `maTT` | `string` | Mã tỉnh/thành phố – dùng làm tham số `trucThuocTinh` của API Phường/Xã |
| `tenTT` | `string` | Tên tỉnh/thành phố tiếng Việt |
| `tenTTEn` | `string` | Tên tỉnh/thành phố tiếng Anh |
| `maTTChu` | `string` | Mã viết tắt (ví dụ: `HN`, `HCM`, `AG`) |

---

## 9. API 8 – Danh mục Phường/Xã theo Tỉnh/Thành

API công khai, **không cần token**. Dùng để lấy danh sách phường/xã theo mã tỉnh (`maTT` lấy từ API 7).

- **URL:** `https://api-tbltkbtt.bocongan.gov.vn/cms-backend/public/dm-phuong-xa?trucThuocTinh={maTT}`
- **Phương thức:** `GET`
- **Xác thực:** Không yêu cầu

| Query Parameter | Kiểu | Bắt buộc | Mô tả |
| :--- | :--- | :---: | :--- |
| `trucThuocTinh` | `string` | Có | Mã tỉnh/thành phố (trường `maTT` từ API 7) |

```bash
curl --location 'https://api-tbltkbtt.bocongan.gov.vn/cms-backend/public/dm-phuong-xa?trucThuocTinh=223'
```

### Response thành công (`200`)

```json
{
  "code": "200",
  "message": "Thành công",
  "data": [
    {
      "maPhuongXa": "223907210",
      "tenPhuongXa": "Phường Bắc Giang",
      "tenPhuongXaEn": "BAC GIANG WARD",
      "trucThuocTinh": "223"
    }
  ]
}
```

| Trường | Kiểu | Mô tả |
| :--- | :--- | :--- |
| `maPhuongXa` | `string` | Mã phường/xã |
| `tenPhuongXa` | `string` | Tên phường/xã tiếng Việt |
| `tenPhuongXaEn` | `string` | Tên phường/xã tiếng Anh |
| `trucThuocTinh` | `string` | Mã tỉnh/thành phố trực thuộc |

---

## 10. API 9 – Danh mục lý do cư trú

API công khai, **không cần token**.

- **URL:** `https://api-tbltkbtt.bocongan.gov.vn/cms-backend/public/ly-do-cu-tru/get-all`
- **Phương thức:** `GET`
- **Xác thực:** Không yêu cầu

```bash
curl --location 'https://api-tbltkbtt.bocongan.gov.vn/cms-backend/public/ly-do-cu-tru/get-all'
```

### Response thành công (`200`)

```json
{
  "code": "200",
  "message": "Thành công",
  "data": [
    { "id": 1, "name": "Du lịch" }
  ]
}
```

| Trường | Kiểu | Mô tả |
| :--- | :--- | :--- |
| `id` | `int64` | Số ID |
| `name` | `string` | Tên lý do cư trú |

---

## 11. API 10 – Danh mục loại giấy tờ

API công khai, **không cần token**.

- **URL:** `https://api-tbltkbtt.bocongan.gov.vn/cms-backend/public/loai-giay-to/get-all`
- **Phương thức:** `GET`
- **Xác thực:** Không yêu cầu

```bash
curl --location 'https://api-tbltkbtt.bocongan.gov.vn/cms-backend/public/loai-giay-to/get-all'
```

### Response thành công (`200`)

```json
{
  "code": "200",
  "message": "Thành công",
  "data": [
    { "id": 1, "name": "Thẻ CCCD" }
  ]
}
```

| Trường | Kiểu | Mô tả |
| :--- | :--- | :--- |
| `id` | `int64` | Số ID |
| `name` | `string` | Tên loại giấy tờ |

---

## 12. API 11 – Danh mục nơi cư trú

API công khai, **không cần token**.

- **URL:** `https://api-tbltkbtt.bocongan.gov.vn/cms-backend/public/noi-cu-tru/get-all`
- **Phương thức:** `GET`
- **Xác thực:** Không yêu cầu

```bash
curl --location 'https://api-tbltkbtt.bocongan.gov.vn/cms-backend/public/noi-cu-tru/get-all'
```

### Response thành công (`200`)

```json
{
  "code": "200",
  "message": "Thành công",
  "data": [
    { "id": 1, "name": "Thường trú" }
  ]
}
```

| Trường | Kiểu | Mô tả |
| :--- | :--- | :--- |
| `id` | `int64` | Số ID |
| `name` | `string` | Tên nơi cư trú |

---

## 13. Luồng tích hợp khuyến nghị

### 13.1. Sơ đồ tổng quan

```text
[Khởi động ứng dụng]
   │
   ├─► Tải danh mục (1 lần, cache):
   │     • API 6: Quốc tịch
   │     • API 7: Tỉnh/Thành
   │     • API 8: Phường/Xã (theo tỉnh)
   │     • API 9: Lý do cư trú
   │     • API 10: Loại giấy tờ
   │     • API 11: Nơi cư trú
   │
   └─► API 1: Get Token ──► Lưu AccessToken + Exp + RefreshToken

[Mỗi lần khai báo / đổi ngày đi]
   │
   ├─► Kiểm tra AccessToken (Exp)
   │     └─► Nếu còn < 60 giây hoặc hết hạn ──► API 2: Refresh Token
   │
   └─► Gọi API 4 / 5 / 12 / 13 (kèm header Authorization: Bearer {AccessToken})

[Kết thúc phiên]
   └─► API 3: Revoke Token
```

### 13.2. Lưu ý quan trọng

- Không nhúng `username`/`password` trực tiếp vào source code. Sử dụng biến môi trường hoặc secret manager.
- Basic Auth chỉ là Base64, không phải mã hóa bảo mật – cần bảo vệ credentials riêng biệt.
- Kiểm tra trường `Exp` trước mỗi lần gọi API Khai báo. Gia hạn bằng Refresh Token khi còn `< 60 giây`.
- Cache token trong bộ nhớ ứng dụng, chỉ gọi Get Token khi thật sự cần (lần đầu hoặc Refresh hết hạn).
- API Khai báo dùng `Authorization: Bearer` – bắt buộc.
- API Danh mục (`6, 7, 8, 9, 10, 11`) nên được cache khi khởi động, không cần gọi lại thường xuyên.
- Luôn gọi Revoke Token khi kết thúc phiên để giải phóng tài nguyên và bảo mật.

---

## 14. API 12 – Đổi ngày đi của khách Việt Nam đang tạm trú

Bắt buộc phải có `AccessToken` hợp lệ từ API 1. Token được truyền qua `Authorization` Bearer header.

### 14.1. Thông tin endpoint

| Thuộc tính | Giá trị |
| :--- | :--- |
| **URL** | `https://api-tbltkbtt.bocongan.gov.vn/client-service/kbtt-vn/kbtt-3th/doi-ngay-tra-phong` |
| **Phương thức** | `POST` |
| **Content-Type** | `application/json` |
| **Xác thực** | `Authorization: Bearer {AccessToken}` |

### 14.2. Body (mảng JSON khai báo)

| Tên trường | Kiểu | Bắt buộc | Mô tả |
| :--- | :--- | :---: | :--- |
| `loai` | `string` | Có | `TS`: Trả sớm; `GH`: Gia hạn thời gian tạm trú |
| `soGiayTo` | `string` | Có | Số giấy tờ |
| `loaiGiayTo` | `int` | Có | `1`: Thẻ CCCD<br>`2`: Thẻ CMND<br>`3`: Giấy phép lái xe<br>`4`: Hộ chiếu<br>`5`: Giấy khai sinh<br>`6`: Thẻ BHYT<br>`7`: Thông báo số định danh cá nhân<br>`8`: Thẻ Căn Cước |
| `thoiGianStr` | `string` | Không (*) | Thời hạn tạm trú – `YYYY-MM-DD HH:mm:ss`. Với `loai = "GH"` thì **bắt buộc** |

### 14.3. Ví dụ Request

```bash
curl --location 'https://api-tbltkbtt.bocongan.gov.vn/client-service/kbtt-vn/kbtt-3th/doi-ngay-tra-phong' \
  --header 'Content-Type: application/json' \
  --header 'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...' \
  --data '[
    {
      "loai": "TS",
      "soGiayTo": "034112323232",
      "loaiGiayTo": 1
    },
    {
      "loai": "GH",
      "soGiayTo": "152069871",
      "loaiGiayTo": 2,
      "thoiGianStr": "2026-04-07 14:00:00"
    }
  ]'
```

### 14.4. Response

- **Thành công (`200`):**
```json
{ "code": "200", "message": "Thành công", "data": null }
```

- **Lỗi nghiệp vụ (`400`) – ví dụ:**
```json
{
  "code": "400",
  "message": "Bản ghi 1: Loại phải là GH hoặc TS, Bản ghi 1: Thẻ CCCD phải gồm đúng 12 chữ số",
  "data": null
}
```

### 14.5. Các lỗi nghiệp vụ thường gặp

| Thông báo lỗi | Nguyên nhân & Cách xử lý |
| :--- | :--- |
| Loại giấy tờ phải có giá trị từ 1 đến 8 | `loaiGiayTo` nằm ngoài khoảng `[1, 8]`. Điều chỉnh lại. |
| Loại phải là GH hoặc TS | `loai` không hợp lệ. Chỉ chấp nhận `TS` hoặc `GH`. |
| Thẻ CCCD phải gồm đúng 12 chữ số | `soGiayTo` không hợp lệ. Kiểm tra validate giấy tờ. |
| Số Giấy tờ xxx với loại giấy tờ là Thẻ CCCD đang không tồn tại trong hệ thống | `(soGiayTo, loaiGiayTo)` đang không tạm trú tại CSLT (có thể đã checkout hoặc tạo mới lỗi). |
| Bị trùng giấy tờ với bản ghi 1 | Body request tồn tại 2 bản ghi cùng `soGiayTo`. |
| Thời hạn tạm trú phải lớn ngày đi hiện tại | Điều chỉnh `thoiGianStr`. |
| Ngày gia hạn không được vượt quá 30 ngày kể từ ngày đến CSLT | Điều chỉnh `thoiGianStr`. |
| Danh sách đổi ngày trả phòng không được để trống | Mảng JSON body rỗng. |

---

## 15. API 13 – Đổi ngày đi của người nước ngoài đang tạm trú

Bắt buộc phải có `AccessToken` hợp lệ từ API 1. Token được truyền qua `Authorization` Bearer header.

### 15.1. Thông tin endpoint

| Thuộc tính | Giá trị |
| :--- | :--- |
| **URL** | `https://api-tbltkbtt.bocongan.gov.vn/client-service/kbtt/kbtt-3th/doi-ngay-tra-phong` |
| **Phương thức** | `POST` |
| **Content-Type** | `application/json` |
| **Xác thực** | `Authorization: Bearer {AccessToken}` |

### 15.2. Body (mảng JSON khai báo)

| Tên trường | Kiểu | Bắt buộc | Mô tả |
| :--- | :--- | :---: | :--- |
| `loai` | `string` | Có | `TS`: Trả sớm; `GH`: Gia hạn thời gian tạm trú |
| `soHc` | `string` | Có | Số hộ chiếu |
| `quocTich` | `string` | Có | Mã quốc tịch (lấy từ API 6). Ví dụ: `"RUS"` |
| `thoiGianStr` | `string` | Không (*) | Thời hạn tạm trú tại CSLT – `YYYY-MM-DD HH:mm:ss`. Với `loai = "GH"` thì **bắt buộc** |
| `thoiHanTamTruVnStr` | `string` | Không (*) | Thời hạn tạm trú tại Việt Nam – `YYYY-MM-DD HH:mm:ss`. Với `loai = "GH"` và bản ghi khai báo chưa có thời hạn tạm trú tại VN sẽ bắt buộc nhập |

### 15.3. Ví dụ Request

```bash
curl --location 'https://api-tbltkbtt.bocongan.gov.vn/client-service/kbtt/kbtt-3th/doi-ngay-tra-phong' \
  --header 'Content-Type: application/json' \
  --header 'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...' \
  --data '[
    {
      "loai": "TS",
      "soHc": "3265258",
      "quocTich": "D"
    },
    {
      "loai": "GH",
      "soHc": "152069871",
      "quocTich": "USA",
      "thoiGianStr": "2026-10-20 14:00:00"
    },
    {
      "loai": "GH",
      "soHc": "125R81251",
      "quocTich": "RUS",
      "thoiGianStr": "2026-10-20 14:00:00",
      "thoiHanTamTruVnStr": "2026-10-30 14:00:00"
    }
  ]'
```

> **Ghi chú ví dụ:**
> - **Bản ghi 1 (`TS`):** checkout ngay, không cần gửi ngày.
> - **Bản ghi 2 (`GH`):** gia hạn đến hết ngày `20/10/2026` và giữ nguyên thời hạn tạm trú (chỉ dùng được khi hồ sơ đã có thời hạn tạm trú).
> - **Bản ghi 3 (`GH`):** gia hạn và cập nhật thời hạn tạm trú tại Việt Nam đến `30/10/2026`.

### 15.4. Response

- **Thành công (`200`):**
```json
{ "code": "200", "message": "Thành công", "data": null }
```

- **Lỗi nghiệp vụ (`400`) – ví dụ:**
```json
{
  "code": "400",
  "message": "Bản ghi 1: Loại phải là GH hoặc TS, Bản ghi 1: Số hộ chiếu 3265258 với quốc tịch D không đang tạm trú tại cơ sở lưu trú",
  "data": null
}
```

### 15.5. Các lỗi nghiệp vụ thường gặp

| Thông báo lỗi | Nguyên nhân & Cách xử lý |
| :--- | :--- |
| Loại phải là GH hoặc TS | `loai` không hợp lệ. Chỉ chấp nhận `TS` hoặc `GH`. |
| Thẻ CCCD phải gồm đúng 12 chữ số | `soGiayTo` không hợp lệ. Kiểm tra validate giấy tờ. |
| Bị trùng giấy tờ với bản ghi 1 | Body request tồn tại 2 bản ghi trùng giấy tờ. |
| Thời hạn tạm trú phải lớn ngày đi hiện tại | Điều chỉnh `thoiGianStr`. |
| Thời hạn tạm trú tại Việt Nam không được để trống | Điều chỉnh `thoiHanTamTruVnStr` (khi bản ghi trước đó chưa có thời hạn tạm trú tại VN). |
| Thời hạn tạm trú tại Việt Nam phải lớn hơn hoặc bằng ngày hiện tại | Điều chỉnh `thoiHanTamTruVnStr`. |
| Thời hạn tạm trú tại Việt Nam mới phải lớn hơn hoặc bằng thời hạn tạm trú tại Việt Nam đã khai báo | Khi cập nhật thời gian tạm trú tại VN (gia hạn Visa), thời gian mới phải `>=` giá trị đã khai báo. |