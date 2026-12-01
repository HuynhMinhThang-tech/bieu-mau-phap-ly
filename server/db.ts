import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import initSqlJs, { type Database as SqlJsDatabase } from 'sql.js';

export interface DbQueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

/** Bỏ tham số sslmode khỏi chuỗi kết nối (SSL đã được cấu hình trực tiếp bên dưới) để tránh cảnh báo của thư viện pg. */
function stripSslMode(url: string): string {
  return url
    .replace(/([?&])sslmode=[^&]*(&|$)/, (_m, sep: string, tail: string) => (tail === '&' ? sep : ''))
    .replace(/[?&]$/, '');
}

class UnifiedDb {
  private pgPool: Pool | null = null;
  private sqliteDb: SqlJsDatabase | null = null;
  private sqliteFilePath: string = '';
  public isPostgres = false;
  private initPromise: Promise<void> | null = null;

  async init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this._initInternal();
    return this.initPromise;
  }

  private async _initInternal(): Promise<void> {
    const dbUrl = (process.env.DATABASE_URL || '').trim();
    if (dbUrl) {
      this.isPostgres = true;
      this.pgPool = new Pool({
        connectionString: stripSslMode(dbUrl),
        max: 8,
        idleTimeoutMillis: 30000,
        ssl: dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1') ? false : { rejectUnauthorized: false },
      });
      await this.initPostgresSchema();
      console.log('[DB] Connected to PostgreSQL (DATABASE_URL).');
    } else {
      this.isPostgres = false;
      const dataDir = path.resolve(process.cwd(), 'data');
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }
      this.sqliteFilePath = path.join(dataDir, 'legal_forms.sqlite');
      const SQL = await initSqlJs();
      if (fs.existsSync(this.sqliteFilePath)) {
        const fileBuf = fs.readFileSync(this.sqliteFilePath);
        this.sqliteDb = new SQL.Database(fileBuf);
      } else {
        this.sqliteDb = new SQL.Database();
      }
      this.sqliteDb.run('PRAGMA foreign_keys = ON;');
      this.initSqliteSchema();
      this.persistSqlite();
      console.log('[DB] Using local SQLite storage at', this.sqliteFilePath);
    }
  }

  private persistSqlite(): void {
    if (!this.sqliteDb || !this.sqliteFilePath) return;
    const data = this.sqliteDb.export();
    const tmpPath = `${this.sqliteFilePath}.tmp`;
    fs.writeFileSync(tmpPath, Buffer.from(data));
    fs.renameSync(tmpPath, this.sqliteFilePath);
  }

  private async initPostgresSchema(): Promise<void> {
    if (!this.pgPool) return;

    // Phát hiện database đang dùng chung với ứng dụng khác (bảng trùng tên nhưng khác cấu trúc).
    const existing = await this.pgPool.query<{ table_name: string; column_name: string; data_type: string }>(
      `select table_name, column_name, data_type from information_schema.columns
        where table_schema = current_schema() and table_name in ('users', 'templates')`
    );
    const usersId = existing.rows.find((c) => c.table_name === 'users' && c.column_name === 'id');
    const hasTemplates = existing.rows.some((c) => c.table_name === 'templates');
    const hasTemplateConfig = existing.rows.some((c) => c.table_name === 'templates' && c.column_name === 'config_json');
    if ((usersId && usersId.data_type !== 'text') || (hasTemplates && !hasTemplateConfig)) {
      const where = (() => {
        try {
          const u = new URL((process.env.DATABASE_URL || '').trim());
          return `${u.host}${u.pathname}`;
        } catch {
          return '(không đọc được DATABASE_URL)';
        }
      })();
      throw new Error(
        `Database đang kết nối (${where}) chứa các bảng (users, templates) của một ứng dụng khác nên không dùng chung được. ` +
          'Hãy tạo một database mới (rỗng) trong Neon cho ứng dụng này rồi đặt lại DATABASE_URL.'
      );
    }

    await this.pgPool.query(`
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
      create table if not exists template_bundles (
        id text primary key,
        name text not null,
        description text not null default '',
        created_at timestamptz not null default now()
      );
      create table if not exists templates (
        id text primary key,
        name text not null,
        description text not null default '',
        filename text not null,
        file_blob bytea not null,
        config_json text not null default '{}',
        active boolean not null default true,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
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
    `);
    await this.pgPool.query(
      'alter table templates add column if not exists bundle_id text references template_bundles(id) on delete set null'
    );
  }

  private initSqliteSchema(): void {
    if (!this.sqliteDb) return;
    this.sqliteDb.run(`
      create table if not exists users (
        id text primary key,
        display_name text not null,
        email text not null unique,
        password_hash text not null,
        role text not null default 'user' check (role in ('user','admin')),
        status text not null default 'pending' check (status in ('pending','approved')),
        created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );
      create table if not exists sessions (
        token_hash text primary key,
        user_id text not null references users(id) on delete cascade,
        expires_at text not null
      );
      create index if not exists sessions_user_idx on sessions (user_id);
      create table if not exists template_bundles (
        id text primary key,
        name text not null,
        description text not null default '',
        created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );
      create table if not exists templates (
        id text primary key,
        name text not null,
        description text not null default '',
        filename text not null,
        file_blob blob not null,
        config_json text not null default '{}',
        active integer not null default 1,
        created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );
      create table if not exists template_runs (
        id integer primary key autoincrement,
        template_id text references templates(id) on delete set null,
        template_name text not null default '',
        user_id text references users(id) on delete set null,
        user_name text not null default '',
        row_count integer not null,
        format text not null,
        created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );
    `);

    // Migration: add bundle_id to databases created before "bộ hồ sơ" existed.
    const cols = this.sqliteDb.exec("select name from pragma_table_info('templates')");
    const hasBundleCol = cols[0]?.values.some((v) => v[0] === 'bundle_id');
    if (!hasBundleCol) {
      this.sqliteDb.run(
        'alter table templates add column bundle_id text references template_bundles(id) on delete set null'
      );
    }
  }

  private convertSqlForSqlite(sql: string, params: unknown[]): { sql: string; params: (string | number | Uint8Array | null)[] } {
    const orderedParams: (string | number | Uint8Array | null)[] = [];
    const converted = sql.replace(/\$(\d+)/g, (_match, numStr) => {
      const idx = Number(numStr) - 1;
      const val = params[idx];
      if (val === undefined || val === null) {
        orderedParams.push(null);
      } else if (typeof val === 'boolean') {
        orderedParams.push(val ? 1 : 0);
      } else if (Buffer.isBuffer(val)) {
        orderedParams.push(new Uint8Array(val));
      } else if (val instanceof Uint8Array) {
        orderedParams.push(val);
      } else if (typeof val === 'number' || typeof val === 'string') {
        orderedParams.push(val);
      } else {
        orderedParams.push(String(val));
      }
      return '?';
    });
    return { sql: converted, params: orderedParams };
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<DbQueryResult<T>> {
    await this.init();

    if (this.isPostgres && this.pgPool) {
      const res = await this.pgPool.query(sql, params);
      return {
        rows: res.rows as T[],
        rowCount: res.rowCount ?? res.rows.length,
      };
    }

    if (!this.sqliteDb) {
      throw new Error('SQLite database not initialized');
    }

    const { sql: sqliteSql, params: sqliteParams } = this.convertSqlForSqlite(sql, params);
    const trimmed = sqliteSql.trim().toLowerCase();
    const isSelect = trimmed.startsWith('select') || trimmed.includes(' returning ');

    if (isSelect) {
      const stmt = this.sqliteDb.prepare(sqliteSql);
      stmt.bind(sqliteParams);
      const rows: T[] = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as T);
      }
      stmt.free();
      if (!trimmed.startsWith('select')) {
        this.persistSqlite();
      }
      return { rows, rowCount: rows.length };
    } else {
      this.sqliteDb.run(sqliteSql, sqliteParams);
      const changes = this.sqliteDb.getRowsModified();
      this.persistSqlite();
      return { rows: [], rowCount: changes };
    }
  }
}

export const db = new UnifiedDb();
