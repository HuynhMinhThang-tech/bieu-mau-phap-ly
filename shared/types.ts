export type UserRole = 'user' | 'admin';
export type UserStatus = 'pending' | 'approved';

export type FieldDataType =
  | 'text'
  | 'number'
  | 'money'
  | 'money_words'
  | 'percent'
  | 'date'
  | 'tax_id'
  | 'cccd';

export type TextTransform = 'none' | 'upper' | 'lower' | 'title';

export interface TemplateField {
  id: string;
  token: string;
  key: string;
  label: string;
  type: FieldDataType;
  required: boolean;
  min?: number | null;
  max?: number | null;
  integerOnly?: boolean;
  textTransform?: TextTransform;
  moneySuffix?: boolean;
  linkedMoneyFieldId?: string | null;
  example?: string;
  sectionBreak?: boolean;
  sectionTitle?: string;
  occurrences: number;
}

export type PreviewBlock =
  | { type: 'paragraph'; text: string; isHeading?: boolean }
  | { type: 'table'; rows: string[][] }
  | { type: 'pagebreak' };

export interface TemplateConfig {
  fields: TemplateField[];
  previewBlocks?: PreviewBlock[];
}

export interface TemplateSummary {
  id: string;
  name: string;
  description: string;
  filename: string;
  active: boolean;
  fieldCount: number;
  runCount: number;
  createdAt: string;
  updatedAt: string;
  /** Bộ hồ sơ mà biểu mẫu thuộc về; null/undefined = biểu mẫu riêng. */
  bundleId?: string | null;
  bundleName?: string | null;
}

export interface BundleSummary {
  id: string;
  name: string;
  description: string;
  templateCount: number;
  createdAt: string;
}

export interface TemplateDetail extends TemplateSummary {
  config: TemplateConfig;
}

export interface UserRecord {
  id: string;
  displayName: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
}

export interface RunRecord {
  id: number;
  templateId: string | null;
  templateName: string;
  userName: string;
  rowCount: number;
  format: string;
  createdAt: string;
}

export interface FieldValidationResult {
  valid: boolean;
  error?: string;
  formatted: string;
}
