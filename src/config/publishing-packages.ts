export const publishingPackages = [
  { id: "basic", name: "Basic", price: 129000, validity: "90 ngày", photoLimit: 20, features: ["Một thiệp", "Mẫu cơ bản", "Nhạc nền và album ảnh", "Lịch cưới và bản đồ"] },
  { id: "premium", name: "Premium", price: 249000, validity: "365 ngày", photoLimit: 50, features: ["Tất cả quyền lợi Basic", "Mẫu cao cấp và hiệu ứng nâng cao", "RSVP và quản lý khách mời", "Mã QR mừng cưới", "Ẩn dấu Cardora"] },
  { id: "luxury", name: "Luxury", price: 349000, validity: "3 năm", photoLimit: 100, features: ["Tất cả quyền lợi Premium", "Đường dẫn thiệp riêng", "Thêm dung lượng ảnh", "Hiệu ứng mở thiệp độc quyền", "Thiệp cưới song ngữ Anh – Việt", "Ưu tiên hỗ trợ thiết kế"] },
] as const;
