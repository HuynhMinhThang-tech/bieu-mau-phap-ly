-- Biểu Mẫu Pháp Lý: cấu trúc cơ sở dữ liệu PostgreSQL (Neon).
-- Chạy toàn bộ file này trong SQL Editor của Neon. An toàn khi chạy lại nhiều lần.
-- (Máy chủ cũng tự chạy các lệnh tương đương mỗi lần khởi động, nên file này chỉ để bạn chủ động tạo trước.)

create table if not exists users (
  id text primary key,
  display_name text not null,
  email text not null unique,
  password_hash text not null,
  role text not null default 'user' check (role in ('user','admin')),
  status text not null default 'pending' check (status in ('pending','approved')),
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  token_hash text primary key,
  user_id text not null references users(id) on delete cascade,
  expires_at timestamptz not null
);
create index if not exists sessions_user_idx on sessions (user_id);

-- Bộ hồ sơ: nhóm nhiều biểu mẫu. Biểu mẫu không thuộc bộ nào (bundle_id rỗng) là biểu mẫu riêng.
create table if not exists template_bundles (
  id text primary key,
  name text not null,
  description text not null default '',
  created_at timestamptz not null default now()
);

-- Biểu mẫu: tệp Word gốc lưu trong file_blob, cấu hình trường/xem trước lưu trong config_json.
create table if not exists templates (
  id text primary key,
  name text not null,
  description text not null default '',
  filename text not null,
  file_blob bytea not null,
  config_json text not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  bundle_id text references template_bundles(id) on delete set null
);
-- Dành cho CSDL tạo từ phiên bản cũ chưa có bộ hồ sơ:
alter table templates add column if not exists bundle_id text references template_bundles(id) on delete set null;
create index if not exists templates_bundle_idx on templates (bundle_id);

-- Lịch sử xuất file: chỉ ghi ai xuất biểu mẫu nào, bao nhiêu dòng. KHÔNG lưu dữ liệu người dùng nhập.
create table if not exists template_runs (
  id serial primary key,
  template_id text references templates(id) on delete set null,
  template_name text not null default '',
  user_id text references users(id) on delete set null,
  user_name text not null default '',
  row_count integer not null,
  format text not null,
  created_at timestamptz not null default now()
);
