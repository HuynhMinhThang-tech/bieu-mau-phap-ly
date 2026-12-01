# Cập nhật: Màn bên trong bộ hồ sơ, tự đóng sau khi xuất, Excel mẫu xếp khối theo chiều dọc

- **Bộ hồ sơ**: ở màn hình chính, mỗi bộ hồ sơ là một thẻ; bấm vào sẽ mở màn bên trong liệt kê các biểu mẫu của bộ
  (có nút "Quay lại Hồ sơ biểu mẫu"). Trạng thái bộ đang mở giữ ở `App.tsx` (`openBundleId`).
- **Xuất xong thì đóng**: sau khi xuất .docx/.zip thành công (nhập tay hoặc hàng loạt), màn nhập tự đóng và quay về màn hình chính
  (`onFinished`). Nút "quay lại" thường vẫn trở về đúng chỗ đã vào (ví dụ màn bên trong bộ hồ sơ).
- **Excel mẫu theo khối ("Ngắt khoảng")**: khi biểu mẫu có từ 2 khối trở lên, mỗi khối là một bảng riêng xếp từ trên xuống dưới
  (tên khối, dòng tiêu đề, 10 dòng nhập). Cột A là "STT hồ sơ": hồ sơ số n = dòng số n của mọi khối. Ô "STT hồ sơ" là dấu nhận biết
  đầu mỗi khối khi đọc lại tệp (`STT_HEADER` trong `server/batchEngine.ts`). Biểu mẫu chỉ có 1 khối giữ bố cục cũ
  (một dòng tiêu đề, mỗi hồ sơ một dòng); tệp Excel kiểu cũ vẫn đọc được.

# Cập nhật: Thẻ dài, mỗi vị trí thẻ là một thuộc tính, dùng chung ô nhập

- **Thẻ dài**: giới hạn độ dài nội dung trong `{...}` / `[...]` tăng từ 120 lên 1500 ký tự (hằng số `PLACEHOLDER_MAX_LEN`
  trong `shared/vn.ts`), nên cả đoạn dài như mục 3.1, 3.2 của giấy ủy quyền nay được nhận diện.
- **Mỗi cặp ngoặc là một thuộc tính riêng**: không còn tự gộp các thẻ giống hệt nhau. Mỗi vị trí có `seq` (thứ tự trong tệp Word)
  và `context` (đoạn chữ đứng trước thẻ, hiện ở cột "Thuộc tính" để phân biệt). Mặc định tên gọi ánh xạ của mọi vị trí là `-`.
- **Dùng chung ô nhập**: ở cột "Tên gọi ánh xạ", ô vừa nhập tay vừa chọn từ danh sách các tên đã đặt. Gõ/chọn đúng tên đã có
  ⇒ vị trí đó dùng chung dữ liệu (`sameAsId`), người dùng chỉ nhập một lần; tên khác ⇒ thuộc tính riêng như cũ.
  Vị trí dùng chung có thể chọn "Định dạng chữ" riêng (ví dụ cùng tên công ty nhưng một chỗ IN HOA) và nút "Bỏ dùng chung".
- Người dùng: chỉ thấy một ô nhập cho mỗi nhóm dùng chung; xem trước tô nổi mọi vị trí của ô đang chọn;
  Excel/CSV mẫu có đúng một cột cho mỗi ô nhập.
- Biểu mẫu đã lưu từ phiên bản trước (không có `seq`) vẫn xuất bình thường theo cách cũ; muốn tách từng vị trí thì tải lại tệp .docx
  và lưu thành biểu mẫu mới.

# Cập nhật: Bộ hồ sơ, Ngắt khoảng, Xem trước nhiều trang

## 1. Bộ hồ sơ (bộ tài liệu)
- CSDL: bảng mới `template_bundles`, cột mới `templates.bundle_id` (null = biểu mẫu riêng).
  SQLite cũ được tự nâng cấp khi khởi động; PostgreSQL dùng `add column if not exists`.
- API: `GET /api/bundles` (mọi người dùng), `POST/PUT/DELETE /api/admin/bundles[/:id]` (admin).
  `POST /api/admin/templates` và `PUT /api/admin/templates/:id` nhận thêm `bundleId` (null = riêng).
  Danh sách/chi tiết biểu mẫu trả thêm `bundleId`, `bundleName`.
- Admin (Biên dịch biểu mẫu): panel "Bộ hồ sơ" (tạo, đổi tên, xóa; xóa bộ không xóa biểu mẫu),
  cột "Bộ hồ sơ" để gán từng biểu mẫu, và ô "Thuộc bộ hồ sơ" trong màn tải/biên dịch. Mặc định: Riêng.
- Người dùng (Hồ sơ biểu mẫu): mục "Bộ hồ sơ" liệt kê biểu mẫu trong bộ, mục "Biểu mẫu riêng" cho phần còn lại.
  Mỗi biểu mẫu trong bộ được mở, nhập và xuất riêng, không bắt buộc dùng cả bộ.

## 2. Ngắt khoảng
Mã nguồn đã có sẵn (`sectionBreak` / `sectionTitle`, nút "Ngắt khoảng ở đây" / "Bỏ ngắt" trong
AdminTemplatesView). Tên khối admin đặt là tiêu đề khối nhập liệu của người dùng. Không đổi gì thêm.

## 3. Xem trước nhiều trang, bám theo ô đang chọn
- `DocumentPreview` chia văn bản thành các "trang" (ngắt trang thật trong .docx, và tự chia theo độ dài nếu không có),
  hiển thị "Trang x/y".
- Chọn một ô nhập: khung xem trước tự cuộn tới vị trí trường (kể cả sang trang khác) và tô nổi đoạn văn chứa nó.
  Ô "tiền bằng chữ" được tô cùng ô số tiền liên kết.
- Máy chủ nay ghi nhận ngắt trang trong .docx khi quét. Biểu mẫu đã tải từ trước chưa có thông tin này
  (vẫn tự chia trang); tải lại tệp .docx và lưu để lấy ngắt trang thật.

File thay đổi: shared/types.ts, server/db.ts, server/docxEngine.ts, server.ts,
src/components/{DocumentPreview,FormsLibraryView,FormWorkspaceView,AdminTemplatesView}.tsx

---

# Đợt cập nhật 2

## Người dùng
- Quản trị viên có nút "Cấp Admin" / "Gỡ Admin" cho tài khoản đã duyệt (đã có), và thêm nút
  "Duyệt và cấp Admin" cho tài khoản đang chờ duyệt (duyệt rồi cấp quyền trong một bước).

## Quản lý biểu mẫu và bộ hồ sơ (trước đây là "Biên dịch biểu mẫu")
- Đổi tên tab thành "Quản lý biểu mẫu và bộ hồ sơ"; giao diện giống tab "Hồ sơ biểu mẫu"
  (thanh tìm kiếm, thẻ "Bộ hồ sơ", thẻ "Biểu mẫu riêng"). Tab "Hồ sơ biểu mẫu" dùng để chọn dùng;
  tab quản lý dùng để Biên dịch / Chỉnh sửa / Xóa.
- Nút "Tạo mới hồ sơ": tạo một bộ hồ sơ (tên + mô tả). Bấm vào thẻ hồ sơ để xem các biểu mẫu bên trong,
  chỉnh sửa/xóa hồ sơ, hoặc tạo mới biểu mẫu thẳng vào hồ sơ đó.
- Nút "Tạo mới biểu mẫu": chọn 1 trong 2 là "Biểu mẫu riêng biệt" hoặc "Nằm trong hồ sơ".
  Nếu nằm trong hồ sơ thì bắt buộc chọn bộ hồ sơ trước khi tiếp tục sang bước tải file .docx.
- Mỗi biểu mẫu có 3 thao tác: Biên dịch (ánh xạ trường), Chỉnh sửa (tên, mô tả, vị trí, bật/ẩn), Xóa.
- Xóa các dòng giải thích phụ ở tab quản lý biểu mẫu và màn biên dịch.

File thay đổi thêm: src/App.tsx, src/components/AdminTemplatesView.tsx, src/components/AdminUsersView.tsx

---

# Đợt cập nhật 3

- Gỡ các thư viện, biến môi trường, tệp cấu hình và thư mục không thuộc ứng dụng (kể cả thư mục `public/assets/` chứa tệp của một dự án khác, trước đây bị phát công khai cùng ứng dụng).
- Gỡ `bun.lock` (tránh nền tảng deploy dùng nhầm bun), thêm `package-lock.json` và `.npmrc` (`legacy-peer-deps`) để `npm install` không báo lỗi xung đột phiên bản.
- Bỏ biến `APP_SECRET` (mã nguồn không dùng).
- Thêm `database/schema.sql`, `HUONG_DAN_TRIEN_KHAI.md`, viết lại `README.md`, `.env.example`, `render.yaml`.
- Sửa đường dẫn trả về giao diện khi mở thẳng một địa chỉ con (trước đó trả 404 trên Express 4) và tắt dòng log của dotenv.
- Máy chủ phát hiện database đang dùng chung với ứng dụng khác (bảng users/templates khác cấu trúc) và báo lỗi rõ ràng bằng tiếng Việt; bỏ tham số `sslmode` khỏi chuỗi kết nối để hết cảnh báo SSL của thư viện pg.
