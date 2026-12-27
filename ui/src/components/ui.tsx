import {t,useLocale,tm} from "../i18n/index";
import { useState, type ReactNode, type FormEvent, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Info,
  PackageCheck,
  Search,
  X,
} from 'lucide-react';


/* Custom geometric architectural brand mark for MadadMesh
 * Represents interconnected community aid nodes within a steady frame.
 */
export function BrandMark({ size = 36, dark = false }: { size?: number; dark?: boolean }) {
  useLocale();
  const bg = dark ? '#162a3d' : '#0f1f2e';
  const stroke = dark ? '#8ec9bf' : '#8ec9bf';
  const accent = '#e4b56a';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0, display: 'block' }}
    >
      <rect width="40" height="40" rx="6" fill={bg} stroke={dark ? '#294359' : 'none'} strokeWidth="1" />
      <path
        d="M11 26L20 12L29 26M11 26H29M20 12V20M11 26L20 20L29 26"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx="20" cy="12" r="2.6" fill={accent} />
      <circle cx="11" cy="26" r="2.6" fill="#f4f2eb" />
      <circle cx="29" cy="26" r="2.6" fill="#f4f2eb" />
      <circle cx="20" cy="20" r="2.4" fill={stroke} />
    </svg>
  );
}

/* Formatters */
export const formatTitle = (s: string) =>
  t(s.replace(/(^|\s|[-._])\w/g, (m) => m.replace(/[-._]/, ' ').toUpperCase()));

export const formatDate = (s?: string | null) =>
  s ? new Date(s).toLocaleString(document.documentElement.lang==='ur'?'ur-PK':undefined) : t('Not specified');

export const formatMoney = (n: number) =>
  new Intl.NumberFormat(document.documentElement.lang==='ur'?'ur-PK':'en-PK', {
    style: 'currency',
    currency: 'PKR',
    maximumFractionDigits: 0,
  }).format(n);

/* Buttons */
export type ButtonVariant =
  | 'primary'
  | 'ink'
  | 'secondary'
  | 'subtle'
  | 'danger'
  | 'light'
  | 'ghost-dark'
  | 'link';

export function Button({
  children,
  onClick,
  disabled = false,
  variant = 'primary',
  size,
  full = false,
  type = 'button',
  className = '',
  'aria-label': ariaLabel,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: ButtonVariant;
  size?: 'sm' | 'lg';
  full?: boolean;
  type?: 'button' | 'submit' | 'reset';
  className?: string;
  'aria-label'?: string;
}) {
  useLocale();
  const classes = [
    'mm-btn',
    `mm-btn--${variant}`,
    size ? `mm-btn--${size}` : '',
    full ? 'mm-btn--full' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button
      className={classes}
      type={type}
      disabled={disabled}
      onClick={onClick}
      aria-label={t(ariaLabel)}
    >
      {t(children)}
    </button>
  );
}

export function IconButton({
  children,
  onClick,
  disabled = false,
  label,
  className = '',
  buttonRef, expanded, controls,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  label: string;
  className?: string;
  buttonRef?: React.Ref<HTMLButtonElement>;
  expanded?: boolean;
  controls?: string;
}) {
  useLocale();
  return (
    <button
      type="button"
      ref={buttonRef}
      aria-expanded={expanded}
      aria-controls={controls}
      className={`mm-icon-btn ${className}`.trim()}
      onClick={onClick}
      disabled={disabled}
      aria-label={t(label)}
      title={t(label)}
    >
      {t(children)}
    </button>
  );
}

/* Status Badge — NEVER relies on color alone (always pairs icon + label) */
export type BadgeTone = 'good' | 'warn' | 'bad' | 'info' | 'neutral';

const goodValues = new Set([
  'approved', 'accepted', 'delivered', 'picked-up', 'active', 'pledged',
  'connected', 'fresh', 'resolved', 'sent', 'open-reg',
]);
const badValues = new Set([
  'cancelled', 'declined', 'rejected', 'inactive', 'overdue', 'suspended', 'failed',
]);
const warnValues = new Set([
  'stale', 'unknown', 'unreported', 'due-soon', 'pending', 'pending approval',
  'pending-recipient', 'partially-delivered', 'open', 'intent-recorded',
]);

export function resolveBadgeTone(value: string): BadgeTone {
  const v = value.toLowerCase();
  if (goodValues.has(v)) return 'good';
  if (badValues.has(v)) return 'bad';
  if (warnValues.has(v)) return 'warn';
  if (['admin', 'coordinator', 'acknowledged', 'scheduled'].includes(v)) return 'info';
  return 'neutral';
}

export function StatusBadge({
  value,
  label,
  tone,
}: {
  value: string;
  label?: string;
  tone?: BadgeTone;
}) {
  useLocale();
  const resolved = tone || resolveBadgeTone(value);
  const Icon =
    resolved === 'good'
      ? CheckCircle2
      : resolved === 'bad'
        ? AlertCircle
        : resolved === 'warn'
          ? AlertTriangle
          : resolved === 'info'
            ? Info
            : Clock;
  return (
    <span className={`mm-badge mm-badge--${resolved}`}>
      <Icon size={12} aria-hidden="true" />
      <span>{t(label || formatTitle(value))}</span>
    </span>
  );
}

/* Card & Headers */
export function Card({
  title,
  kicker,
  subtitle,
  icon,
  action,
  tone,
  children,
  className = '',
  id,
}: {
  title?: string;
  kicker?: string;
  subtitle?: string;
  icon?: ReactNode;
  action?: ReactNode;
  tone?: 'ink' | 'cream';
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  useLocale();
  return (
    <section
      id={id}
      className={`mm-card ${tone ? `mm-card--${tone}` : ''} ${className}`.trim()}
    >
      {(title || subtitle || action || kicker) && (
        <header className="mm-card-head">
          <div className="mm-card-head-text">
            {kicker && <p className="mm-card-kicker">{t(kicker)}</p>}
            {title && (
              <h2 className="mm-card-title">
                {icon}
                <span>{t(title)}</span>
              </h2>
            )}
            {subtitle && <p className="mm-card-subtitle">{t(subtitle)}</p>}
          </div>
          {action && <div className="mm-card-action">{action}</div>}
        </header>
      )}
      <div className="mm-card-body">{t(children)}</div>
    </section>
  );
}

export function PageHeader({
  kicker,
  title,
  subtitle,
  action,
}: {
  kicker?: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  useLocale();
  return (
    <div className="mm-page-header">
      <div>
        {kicker && <p className="mm-page-kicker">{t(kicker)}</p>}
        <h1>{t(title)}</h1>
        {subtitle && <p>{t(subtitle)}</p>}
      </div>
      {action && <div className="mm-actions">{action}</div>}
    </div>
  );
}

export function Breadcrumb({ items }: { items: string[] }) {
  useLocale();
  return (
    <nav className="mm-breadcrumb" aria-label={t("Breadcrumb")}>
      {items.map((item, idx) => {
        const last = idx === items.length - 1;
        return (
          <span key={idx} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
            {idx > 0 && <ChevronRight size={14} className="mm-breadcrumb-sep" aria-hidden="true" />}
            {last ? (
              <strong aria-current="page">{item}</strong>
            ) : (
              <span className="mm-breadcrumb-root">{item}</span>
            )}
          </span>
        );
      })}
    </nav>
  );
}

/* Stat Strip */
export function StatTile({
  label,
  value,
  note,
  icon,
  alert = false,
}: {
  label: string;
  value: string | number;
  note?: string;
  icon?: ReactNode;
  alert?: boolean;
}) {
  useLocale();
  return (
    <div className={`mm-stat-cell ${alert ? 'mm-stat-cell--alert' : ''}`}>
      <div className="mm-stat-label">
        {icon}
        <span>{t(label)}</span>
      </div>
      <strong className="mm-stat-value">{value}</strong>
      {note && <span className="mm-stat-note">{t(note)}</span>}
    </div>
  );
}

/* Form Controls */
export function Field({
  label,
  hint,
  children,
  className = '',
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  useLocale();
  return (
    <label className={`mm-field ${className}`.trim()}>
      <span className="mm-field-label">{t(label)}</span>
      {t(children)}
      {hint && <span className="mm-field-hint">{t(hint)}</span>}
    </label>
  );
}

export function Input({
  className = '',
  autoComplete = 'off',
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  useLocale();
  return <input className={`mm-input ${className}`.trim()} autoComplete={autoComplete} {...props} />;
}

export function Textarea({
  className = '',
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  useLocale();
  return <textarea className={`mm-textarea ${className}`.trim()} {...props} />;
}

export function Select({
  name,
  options,
  required = true,
  placeholder = 'Select…',
  className = '',
  ...props
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'children'> & {
  options: { id: string; label: string }[];
  placeholder?: string;
}) {
  useLocale();
  return (
    <select
      name={name}
      required={required}
      className={`mm-select ${className}`.trim()}
      {...props}
    >
      <option value="">{placeholder}</option>
      {options.map((o) => (
        <option value={o.id} key={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function SearchField({
  value,
  onChange,
  placeholder = 'Search…',
  label = 'Search',
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
}) {
  useLocale();
  return (
    <div className="mm-search">
      <Search size={16} aria-hidden="true" />
      <input
        type="search"
        className="mm-input"
        aria-label={t(label)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  );
}

export function Form({
  children,
  submit,
  button,
  busy = false,
  variant = 'primary',
  full = false,
}: {
  children: ReactNode;
  submit: (fd: FormData) => Promise<boolean>;
  button: ReactNode;
  busy?: boolean;
  variant?: ButtonVariant;
  full?: boolean;
}) {
  useLocale();
  async function handle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (await submit(new FormData(form))) form.reset();
  }
  return (
    <form className="mm-form" onSubmit={handle}>
      {t(children)}
      <div>
        <Button type="submit" disabled={busy} variant={variant} full={full}>
          {t(button)}
        </Button>
      </div>
    </form>
  );
}

/* Feedback States */
export function Banner({
  tone = 'info',
  title,
  children,
  role,
}: {
  tone?: 'warn' | 'error' | 'good' | 'info';
  title?: string;
  children: ReactNode;
  role?: 'alert' | 'status';
}) {
  useLocale();
  const Icon =
    tone === 'good'
      ? CheckCircle2
      : tone === 'error'
        ? AlertCircle
        : tone === 'warn'
          ? AlertTriangle
          : Info;
  return (
    <div className={`mm-banner mm-banner--${tone}`} role={role}>
      <Icon size={18} aria-hidden="true" />
      <div>
        {title && <strong>{t(title)}</strong>}
        <div>{t(children)}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon?: ReactNode;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  useLocale();
  return (
    <div className="mm-empty">
      {icon || <PackageCheck size={28} aria-hidden="true" />}
      {title && <strong>{t(title)}</strong>}
      <p>{t(children)}</p>
      {action && <div style={{ marginTop: '0.35rem' }}>{action}</div>}
    </div>
  );
}

export function ProgressBar({
  value,
  max,
  tone,
  label,
}: {
  value: number;
  max: number;
  tone?: 'amber' | 'sage';
  label?: string;
}) {
  useLocale();
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div
      className={`mm-progress ${tone ? `mm-progress--${tone}` : ''}`}
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label || tm("{0}% complete",[pct])}
    >
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

export function SkeletonBlock({ height = 24, width = '100%' }: { height?: number; width?: string | number }) {
  useLocale();
  return <div className="mm-skeleton" style={{ height, width }} aria-hidden="true" />;
}

/* Client Pagination helper */
export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  useLocale();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (totalPages <= 1) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);
  return (
    <div className="mm-pagination">
      <span>{t("Showing")+" "}{start}–{end}{t("of")+" "}{total}
      </span>
      <div className="mm-actions">
        <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>{t("Previous")+" "}</Button>
        <span className="mono">
          {page} / {totalPages}
        </span>
        <Button
          size="sm"
          variant="secondary"
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
        >{t("Next")+" "}</Button>
      </div>
    </div>
  );
}
