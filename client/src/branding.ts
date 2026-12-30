/**
 * Nguồn sự thật duy nhất cho nhận diện thương hiệu chung của toàn bộ Webapp
 * (dùng chung cho mọi phân hệ API hiện tại: GKSK Lái xe, Lưu trú CSLT,
 * và các phân hệ API tích hợp mở rộng trong tương lai).
 */
export const APP_BRAND = {
  /** Tên hiển thị chính trên thanh điều hướng, trang đăng nhập và tiêu đề tab trình duyệt */
  name: 'Cổng Liên thông Y tế',
  /** Dòng mô tả ngắn (tagline) hiển thị trên banner trang đăng nhập */
  tagline: 'Nền tảng tích hợp & đối soát đa phân hệ API CSYT',
  /** Danh sách nhãn phân hệ hiển thị tóm tắt trên banner đăng nhập */
  moduleTags: ['KSK Lái xe (SYT)', 'Lưu trú CSLT (BCA)', 'Mở rộng API'],
  /** Ghi chú chân trang đăng nhập */
  loginFooter:
    'Tài khoản nội bộ do quản trị viên CSYT cấp. Thông tin kết nối các cổng API được lưu trữ và bảo vệ an toàn tại máy chủ.',
  /** Thông điệp hiển thị khi khởi tạo phiên làm việc */
  bootstrapMessage: 'Đang khởi tạo phiên làm việc Cổng Liên thông Y tế...',
} as const;
