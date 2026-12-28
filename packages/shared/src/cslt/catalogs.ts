import type {
  CsltCatalogOption,
  CsltDepartmentItem,
  CsltDocumentTypeOption,
} from './types.js';

/** Tùy chọn gọi toàn viện (1 lần gọi API HIS với `khoa_id = 0` hoặc `null`). */
export const DEPARTMENT_ALL_OPTION: CsltDepartmentItem = {
  khoaId: 0,
  name: 'Tất cả khoa (Toàn viện)',
};

/**
 * Danh mục 31 Khoa/Phòng theo `docs/CSLT-SPEC.md §3.3`.
 */
export const DEPARTMENT_ITEMS: readonly CsltDepartmentItem[] = [
  { khoaId: 15, name: 'Khoa Liên chuyên khoa (Mắt-TMH-RMH)' },
  { khoaId: 20, name: 'Khoa Ngoại tổng hợp' },
  { khoaId: 22, name: 'Khoa Nội tổng hợp' },
  { khoaId: 23, name: 'Khoa Nhi' },
  { khoaId: 25, name: 'Khoa Truyền nhiễm' },
  { khoaId: 26, name: 'Khoa Sản phụ' },
  { khoaId: 28, name: 'Khoa Y học cổ truyền' },
  { khoaId: 37, name: 'Khoa Hồi sức tích cực và chống độc' },
  { khoaId: 39, name: 'Khoa Chẩn đoán hình ảnh' },
  { khoaId: 40, name: 'Khoa Xét nghiệm' },
  { khoaId: 48, name: 'Khoa Phẫu thuật - Gây mê hồi sức' },
  { khoaId: 126, name: 'Khoa Khám bệnh' },
  { khoaId: 133, name: 'Khoa Vật lí trị liệu - Phục hồi chức năng' },
  { khoaId: 169, name: 'MRI' },
  { khoaId: 172, name: 'Phòng Khám Gây Mê Nội Soi' },
  { khoaId: 155, name: 'Khoa Chấn thương chỉnh hình' },
  { khoaId: 164, name: 'Khoa Nội thần kinh' },
  { khoaId: 173, name: 'Khoa Ngoại thận - Tiết niệu' },
  { khoaId: 286, name: 'Khoa Cấp cứu' },
  { khoaId: 287, name: 'Khoa Nội tim mạch - Lão học' },
  { khoaId: 142, name: 'Phòng Chạy Thận Nhân Tạo' },
  { khoaId: 41, name: 'X-Quang' },
  { khoaId: 42, name: 'Siêu âm thường' },
  { khoaId: 43, name: 'Siêu âm màu' },
  { khoaId: 44, name: 'Siêu âm tim' },
  { khoaId: 45, name: 'CT- Scanner' },
  { khoaId: 46, name: 'Đo điện não' },
  { khoaId: 47, name: 'Đo điện tim' },
  { khoaId: 123, name: 'Phòng Nội Soi' },
  { khoaId: 170, name: 'Phòng Đo loãng xương' },
  { khoaId: 840, name: 'Phòng khám ngoài giờ' },
] as const;

/**
 * Danh mục đầy đủ 32 mục: `0 = Tất cả khoa (Toàn viện)` + 31 Khoa/Phòng.
 */
export const DEPARTMENT_LIST: readonly CsltDepartmentItem[] = [
  DEPARTMENT_ALL_OPTION,
  ...DEPARTMENT_ITEMS,
];

/**
 * Bảng ánh xạ đầy đủ 63 tỉnh GSO 2 chữ số cũ -> 34 `maTT` 3 chữ số mới sau sáp nhập.
 * Nguồn đối chiếu: `docs/CSLT-SPEC.md §3.3` & sheet `TINH_THANH` của `tblt_vn_import.xlsx`.
 */
export const GSO2_TO_MATT: Readonly<Record<string, string>> = {
  '01': '101', // TP. Hà Nội
  '02': '211', // Hà Giang -> Tuyên Quang
  '04': '203', // Cao Bằng
  '06': '215', // Bắc Kạn -> Thái Nguyên
  '08': '211', // Tuyên Quang
  '10': '205', // Lào Cai
  '11': '302', // Điện Biên
  '12': '301', // Lai Châu
  '14': '303', // Sơn La
  '15': '205', // Yên Bái -> Lào Cai
  '17': '217', // Hòa Bình -> Phú Thọ
  '19': '215', // Thái Nguyên
  '20': '209', // Lạng Sơn
  '22': '225', // Quảng Ninh
  '24': '223', // Bắc Giang -> Bắc Ninh
  '25': '217', // Phú Thọ
  '26': '217', // Vĩnh Phúc -> Phú Thọ
  '27': '223', // Bắc Ninh
  '30': '103', // Hải Dương -> TP. Hải Phòng
  '31': '103', // TP. Hải Phòng
  '33': '109', // Hưng Yên
  '34': '109', // Thái Bình -> Hưng Yên
  '35': '117', // Hà Nam -> Ninh Bình
  '36': '117', // Nam Định -> Ninh Bình
  '37': '117', // Ninh Bình
  '38': '401', // Thanh Hóa
  '40': '403', // Nghệ An
  '42': '405', // Hà Tĩnh
  '44': '409', // Quảng Bình -> Quảng Trị
  '45': '409', // Quảng Trị
  '46': '411', // TP. Huế
  '48': '501', // TP. Đà Nẵng
  '49': '501', // Quảng Nam -> TP. Đà Nẵng
  '51': '505', // Quảng Ngãi
  '52': '603', // Bình Định -> Gia Lai
  '54': '605', // Phú Yên -> Đắk Lắk
  '56': '511', // Khánh Hòa
  '58': '511', // Ninh Thuận -> Khánh Hòa
  '60': '703', // Bình Thuận -> Lâm Đồng
  '62': '505', // Kon Tum -> Quảng Ngãi
  '64': '603', // Gia Lai
  '66': '605', // Đắk Lắk
  '67': '703', // Đắk Nông -> Lâm Đồng
  '68': '703', // Lâm Đồng
  '70': '713', // Bình Phước -> Đồng Nai
  '72': '709', // Tây Ninh
  '74': '701', // Bình Dương -> TP. Hồ Chí Minh
  '75': '713', // Đồng Nai
  '77': '701', // Bà Rịa - Vũng Tàu -> TP. Hồ Chí Minh
  '79': '701', // TP. Hồ Chí Minh
  '80': '709', // Long An -> Tây Ninh
  '82': '803', // Tiền Giang -> Đồng Tháp
  '83': '809', // Bến Tre -> Vĩnh Long
  '84': '809', // Trà Vinh -> Vĩnh Long
  '86': '809', // Vĩnh Long
  '87': '803', // Đồng Tháp
  '89': '805', // An Giang
  '91': '805', // Kiên Giang -> An Giang
  '92': '815', // TP. Cần Thơ
  '93': '815', // Hậu Giang -> TP. Cần Thơ
  '94': '815', // Sóc Trăng -> TP. Cần Thơ
  '95': '823', // Bạc Liêu -> Cà Mau
  '96': '823', // Cà Mau
};

/** Tên hiển thị dự phòng của 34 Tỉnh/TP mới theo `maTT` (ưu tiên API 7 / file mẫu gốc BCA trước). */
export const MATT_NAME_MAP: Readonly<Record<string, string>> = {
  '101': 'TP. Hà Nội',
  '103': 'TP. Hải Phòng',
  '109': 'Hưng Yên',
  '117': 'Ninh Bình',
  '203': 'Cao Bằng',
  '205': 'Lào Cai',
  '209': 'Lạng Sơn',
  '211': 'Tuyên Quang',
  '215': 'Thái Nguyên',
  '217': 'Phú Thọ',
  '223': 'Bắc Ninh',
  '225': 'Quảng Ninh',
  '301': 'Lai Châu',
  '302': 'Điện Biên',
  '303': 'Sơn La',
  '401': 'Thanh Hóa',
  '403': 'Nghệ An',
  '405': 'Hà Tĩnh',
  '409': 'Quảng Trị',
  '411': 'TP. Huế',
  '501': 'TP. Đà Nẵng',
  '505': 'Quảng Ngãi',
  '511': 'Khánh Hòa',
  '603': 'Gia Lai',
  '605': 'Đắk Lắk',
  '701': 'TP. Hồ Chí Minh',
  '703': 'Lâm Đồng',
  '709': 'Tây Ninh',
  '713': 'Đồng Nai',
  '803': 'Đồng Tháp',
  '805': 'An Giang',
  '809': 'Vĩnh Long',
  '815': 'TP. Cần Thơ',
  '823': 'Cà Mau',
};

/** Danh mục Loại giấy tờ (VN): 1..8 hợp lệ API 5/12; 9 chỉ dùng cho Excel mẫu VN. */
export const CSLT_DOCUMENT_TYPES: readonly CsltDocumentTypeOption[] = [
  { id: 1, name: 'Thẻ CCCD', display: '1 - Thẻ CCCD', apiAllowed: true },
  { id: 2, name: 'Thẻ CMND', display: '2 - Thẻ CMND', apiAllowed: true },
  { id: 3, name: 'Giấy phép lái xe', display: '3 - Giấy phép lái xe', apiAllowed: true },
  { id: 4, name: 'Hộ chiếu', display: '4 - Hộ chiếu', apiAllowed: true },
  { id: 5, name: 'Giấy khai sinh', display: '5 - Giấy khai sinh', apiAllowed: true },
  { id: 6, name: 'Thẻ BHYT', display: '6 - Thẻ BHYT', apiAllowed: true },
  {
    id: 7,
    name: 'Thông báo số định danh cá nhân',
    display: '7 - Thông báo số định danh cá nhân',
    apiAllowed: true,
  },
  { id: 8, name: 'Thẻ Căn Cước', display: '8 - Thẻ Căn Cước', apiAllowed: true },
  { id: 9, name: 'Giấy Tờ Khác', display: '9 - Giấy Tờ Khác', apiAllowed: false },
] as const;

export const CSLT_DOCUMENT_TYPE_BY_ID: Readonly<Record<number, CsltDocumentTypeOption>> =
  Object.fromEntries(CSLT_DOCUMENT_TYPES.map((item) => [item.id, item]));

/** Danh mục Nơi cư trú hiện nay (VN): 1..3. */
export const CSLT_RESIDENCE_TYPES: readonly CsltCatalogOption[] = [
  { id: 1, name: 'Thường trú', display: '1 - Thường trú' },
  { id: 2, name: 'Tạm trú', display: '2 - Tạm trú' },
  { id: 3, name: 'Khác', display: '3 - Khác' },
] as const;

export const CSLT_RESIDENCE_TYPE_BY_ID: Readonly<Record<number, CsltCatalogOption>> =
  Object.fromEntries(CSLT_RESIDENCE_TYPES.map((item) => [item.id, item]));

export const CSLT_DEFAULT_STAY_REASON_ID = 18;
export const CSLT_OTHER_STAY_REASON_ID = 20;

/** Danh mục Lý do cư trú (VN), mặc định 18 - Chữa bệnh. */
export const CSLT_STAY_REASONS: readonly CsltCatalogOption[] = [
  { id: 1, name: 'Du lịch', display: '1 - Du lịch' },
  { id: 2, name: 'Công tác', display: '2 - Công tác' },
  { id: 3, name: 'Học tập', display: '3 - Học tập' },
  { id: 4, name: 'Thăm viếng', display: '4 - Thăm viếng' },
  { id: 5, name: 'Hội nghị', display: '5 - Hội nghị' },
  { id: 6, name: 'Thăm thân', display: '6 - Thăm thân' },
  { id: 7, name: 'Từ thiện', display: '7 - Từ thiện' },
  { id: 18, name: 'Chữa bệnh', display: '18 - Chữa bệnh' },
  { id: 19, name: 'Lao động', display: '19 - Lao động' },
  { id: 20, name: 'Mục đích khác', display: '20 - Mục đích khác' },
] as const;

export const CSLT_STAY_REASON_BY_ID: Readonly<Record<number, CsltCatalogOption>> =
  Object.fromEntries(CSLT_STAY_REASONS.map((item) => [item.id, item]));

/** Bí danh mã quốc tịch phổ biến từ HIS -> mã chuẩn Cổng BCA (API 6). */
export const CSLT_NATIONALITY_ALIASES: Readonly<Record<string, string>> = {
  VN: 'VNM',
  VIETNAM: 'VNM',
  'VIET NAM': 'VNM',
  'VIỆT NAM': 'VNM',
  DEU: 'D',
  GER: 'D',
  DE: 'D',
  UK: 'GBR',
  GB: 'GBR',
  SCO: 'SC-',
};
