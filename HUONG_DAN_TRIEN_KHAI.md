# Hướng dẫn triển khai: Neon (cơ sở dữ liệu) + Render (máy chủ)

Cần: tài khoản GitHub, Neon (neon.com), Render (render.com), Node.js 22.18 trở lên trên máy.

## Bước 1. Tạo cơ sở dữ liệu trên Neon
Dùng một database RIÊNG, rỗng cho ứng dụng này. Không dùng chung với database của ứng dụng khác (xem mục Lỗi thường gặp).

1. Đăng nhập Neon, bấm **New Project**, đặt tên (ví dụ `bieu-mau-phap-ly`), chọn vùng gần bạn (ví dụ Singapore).
2. Vào **SQL Editor**, mở file `database/schema.sql`, dán toàn bộ nội dung, bấm **Run**. Kết quả: 5 bảng
   `users`, `sessions`, `template_bundles`, `templates`, `template_runs`. Chạy lại nhiều lần cũng an toàn.
3. Ở trang chủ project bấm **Connect**, chọn Database/Role mặc định, copy **connection string** dạng
   `postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require`. Giữ kín chuỗi này như mật khẩu.

## Bước 2. Chạy thử trên máy
1. Giải nén zip, mở terminal trong thư mục dự án.
2. `npm install` (dự án đã có `.npmrc` nên không cần thêm cờ).
3. Sao chép `.env.example` thành `.env`, điền:
   ```
   DATABASE_URL=<chuỗi kết nối ở bước 1>
   ADMIN_EMAIL=<email của bạn>
   ```
4. `npm run dev`, mở http://localhost:3000, đăng ký bằng đúng email `ADMIN_EMAIL`:
   tài khoản này tự thành Quản trị viên đã duyệt. Thử tạo hồ sơ, tải một biểu mẫu .docx để kiểm tra.
   (Nếu để `DATABASE_URL` trống, máy chủ dùng SQLite trong thư mục `data/`: chỉ để chạy thử, không dùng khi deploy.)

## Bước 3. Đưa mã nguồn lên GitHub
1. Tạo repository mới (nên để Private).
2. Trong thư mục dự án: `git init`, `git add .`, `git commit -m "Biểu Mẫu Pháp Lý"`, rồi `git remote add origin <link repo>` và `git push -u origin main`.
   File `.env` đã được `.gitignore` loại trừ nên chuỗi kết nối sẽ không bị đưa lên.

## Bước 4. Deploy trên Render
1. Render: **New** > **Blueprint** (hoặc **Web Service**), chọn repository vừa tạo. Render đọc file `render.yaml`.
   Nếu tạo Web Service thủ công: Runtime `Node`, Build Command `npm install --include=dev && npm run build`,
   Start Command `npm start`, Health Check Path `/healthz`.
2. Khi Render hỏi các biến môi trường, điền:
   - `DATABASE_URL` = chuỗi kết nối Neon
   - `ADMIN_EMAIL` = email quản trị viên
   (`NODE_VERSION=22` và `NODE_ENV=production` đã có sẵn trong `render.yaml`.)
3. Bấm Deploy, chờ trạng thái **Live**, mở địa chỉ `https://<tên>.onrender.com`.
4. Đăng ký bằng email `ADMIN_EMAIL` để vào với quyền Quản trị viên, rồi duyệt các tài khoản khác ở tab Người dùng.

## Lưu ý
- Gói Free của Render tự ngủ sau khoảng 15 phút không có truy cập, lần mở đầu sau đó chậm vài chục giây.
  Dữ liệu nằm ở Neon nên không mất.
- Bắt buộc đặt `DATABASE_URL` khi deploy. Không đặt thì máy chủ dùng SQLite trên ổ đĩa tạm của Render và mất dữ liệu mỗi lần deploy lại.
- Vercel: không khuyến nghị cho phiên bản này. Máy chủ giữ kết quả quét tệp .docx trong bộ nhớ giữa hai lần gọi
  (quét, rồi lưu), điều này không hoạt động trên serverless; Vercel còn giới hạn tệp gửi lên khoảng 4,5 MB.
- Muốn cập nhật: sửa code, `git push`, Render tự deploy lại. Cấu trúc bảng mới (nếu có) được máy chủ tự thêm khi khởi động.

## Lỗi thường gặp
- **`foreign key constraint ... incompatible types: text and uuid`** hoặc thông báo
  "Database này đang chứa các bảng (users, templates) của một ứng dụng khác": database Neon bạn trỏ tới đã có bảng
  `users`/`templates` của ứng dụng khác, cấu trúc khác nên không dùng chung được. Cách xử lý:
  1. Neon > project > **Branches** > **Databases** > **New database** (đặt tên `bieu_mau`), hoặc tạo một project mới.
  2. Lấy chuỗi kết nối của database mới (cuối chuỗi là `/bieu_mau`), đặt lại `DATABASE_URL`.
  3. Chạy `database/schema.sql` trong SQL Editor, chọn đúng database mới ở ô chọn database.
  4. Chạy lại `npm run dev`.

- **Đổi `DATABASE_URL` trong `.env` mà máy chủ vẫn nối database cũ**: trên Windows có thể đang tồn tại biến môi trường hệ thống
  `DATABASE_URL` (của dự án khác). Bản này đã đặt `.env` luôn thắng; nếu vẫn nghi ngờ, trong PowerShell chạy `echo $env:DATABASE_URL`
  và xóa biến đó trong *Edit environment variables for your account*. Khi lỗi, thông báo sẽ in rõ host/database đang kết nối.
