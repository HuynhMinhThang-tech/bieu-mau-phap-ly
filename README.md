# Biểu Mẫu Pháp Lý

Hệ thống quản lý và tự động điền biểu mẫu pháp lý từ tệp Word (.docx) có thẻ `{thuộc_tính}` hoặc `[thuộc_tính]`.
Quản trị viên tải biểu mẫu lên, biên dịch (đặt tên gọi, kiểu dữ liệu, ngắt khoảng), có thể gom nhiều biểu mẫu thành bộ hồ sơ.
Người dùng nhập tay hoặc nhập hàng loạt bằng Excel/CSV, xem trước văn bản và xuất .docx / .zip.

- Giao diện: React + Vite (PWA). Máy chủ: Node.js + Express.
- Cơ sở dữ liệu: PostgreSQL (Neon) khi có `DATABASE_URL`; không có thì dùng SQLite cục bộ để chạy thử.

## Chạy thử trên máy

```
npm install
cp .env.example .env     # điền DATABASE_URL (hoặc để trống để dùng SQLite) và ADMIN_EMAIL
npm run dev
```

Mở http://localhost:3000, đăng ký bằng email trùng `ADMIN_EMAIL` để thành Quản trị viên.

Hướng dẫn đưa lên Neon và Render: xem `HUONG_DAN_TRIEN_KHAI.md`. Cấu trúc bảng: `database/schema.sql`.
"# bieu-mau-phap-ly" 
