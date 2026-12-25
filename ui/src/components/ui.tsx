import { useState, type ReactNode, type FormEvent, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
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
import { toast } from 'sonner';

/* Custom geometric architectural brand mark for MadadMesh
 * Represents interconnected community aid nodes within a steady frame.
 */
export function BrandMark({ size = 36, dark = false }: { size?: number; dark?: boolean }) {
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
  s.replace(/(^|\s|[-._])\w/g, (m) => m.replace(/[-._]/, ' ').toUpperCase());

export const formatDate = (s?: string | null) =>
  s ? new Date(s).toLocaleString() : 'Not specified';

export const formatMoney = (n: number) =>
  new Intl.NumberFormat('en-PK', {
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
      aria-label={ariaLabel}
    >
      {children}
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
  return (
    <button
      type="button"
      ref={buttonRef}
      aria-expanded={expanded}
      aria-controls={controls}
      className={`mm-icon-btn ${className}`.trim()}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
    >
      {children}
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
      <span>{label || formatTitle(value)}</span>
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
  return (
    <section
      id={id}
      className={`mm-card ${tone ? `mm-card--${tone}` : ''} ${className}`.trim()}
    >
      {(title || subtitle || action || kicker) && (
        <header className="mm-card-head">
          <div className="mm-card-head-text">
            {kicker && <p className="mm-card-kicker">{kicker}</p>}
            {title && (
              <h2 className="mm-card-title">
                {icon}
                <span>{title}</span>
              </h2>
            )}
            {subtitle && <p className="mm-card-subtitle">{subtitle}</p>}
          </div>
          {action && <div className="mm-card-action">{action}</div>}
        </header>
      )}
      <div className="mm-card-body">{children}</div>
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
  return (
    <div className="mm-page-header">
      <div>
        {kicker && <p className="mm-page-kicker">{kicker}</p>}
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action && <div className="mm-actions">{action}</div>}
    </div>
  );
}

export function Breadcrumb({ items }: { items: string[] }) {
  return (
    <nav className="mm-breadcrumb" aria-label="Breadcrumb">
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
  return (
    <div className={`mm-stat-cell ${alert ? 'mm-stat-cell--alert' : ''}`}>
      <div className="mm-stat-label">
        {icon}
        <span>{label}</span>
      </div>
      <strong className="mm-stat-value">{value}</strong>
      {note && <span className="mm-stat-note">{note}</span>}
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
  return (
    <label className={`mm-field ${className}`.trim()}>
      <span className="mm-field-label">{label}</span>
      {children}
      {hint && <span className="mm-field-hint">{hint}</span>}
    </label>
  );
}

export function Input({
  className = '',
  autoComplete = 'off',
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`mm-input ${className}`.trim()} autoComplete={autoComplete} {...props} />;
}

export function Textarea({
  className = '',
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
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
  return (
    <div className="mm-search">
      <Search size={16} aria-hidden="true" />
      <input
        type="search"
        className="mm-input"
        aria-label={label}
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
  async function handle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (await submit(new FormData(form))) form.reset();
  }
  return (
    <form className="mm-form" onSubmit={handle}>
      {children}
      <div>
        <Button type="submit" disabled={busy} variant={variant} full={full}>
          {button}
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
        {title && <strong>{title}</strong>}
        <div>{children}</div>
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
  return (
    <div className="mm-empty">
      {icon || <PackageCheck size={28} aria-hidden="true" />}
      {title && <strong>{title}</strong>}
      <p>{children}</p>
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
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div
      className={`mm-progress ${tone ? `mm-progress--${tone}` : ''}`}
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label || `${pct}% complete`}
    >
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

export function SkeletonBlock({ height = 24, width = '100%' }: { height?: number; width?: string | number }) {
  return <div className="mm-skeleton" style={{ height, width }} aria-hidden="true" />;
}

/* Confirmation Dialog (Radix UI) */
export function ConfirmDialog({
  label,
  title,
  body,
  confirmLabel = 'Confirm',
  cancelLabel = 'Keep record',
  onConfirm,
  busy,
  variant = 'danger',
  size,
}: {
  label: string;
  title?: string;
  body: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  busy: boolean;
  variant?: ButtonVariant;
  size?: 'sm' | 'lg';
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button variant={variant} size={size} disabled={busy}>
          {label}
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="mm-dialog-overlay" />
        <Dialog.Content className="mm-dialog">
          <Dialog.Title className="mm-dialog-title">{title || `${label}?`}</Dialog.Title>
          <Dialog.Description className="mm-dialog-desc">{body}</Dialog.Description>
          <div className="mm-actions" style={{ justifyContent: 'flex-end' }}>
            <Dialog.Close asChild>
              <Button variant="secondary">{cancelLabel}</Button>
            </Dialog.Close>
            <Button
              variant={variant === 'danger' ? 'danger' : 'primary'}
              onClick={() => {
                setOpen(false);
                onConfirm();
              }}
            >
              {confirmLabel}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/* One-time Secret Dialog (Invitation / Assisted Claim / Receipt OTP) */
export function SecretDialog({
  secret,
  onClose,
}: {
  secret: { title: string; value: string; note: string } | null;
  onClose: () => void;
}) {
  return (
    <Dialog.Root
      open={!!secret}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="mm-dialog-overlay" />
        <Dialog.Content className="mm-dialog">
          <Dialog.Title className="mm-dialog-title">{secret?.title}</Dialog.Title>
          <Dialog.Description className="mm-dialog-desc">{secret?.note}</Dialog.Description>
          <code className="mm-secret-code">{secret?.value}</code>
          <div className="mm-actions" style={{ justifyContent: 'flex-end' }}>
            <Button
              onClick={() => {
                if (!secret) return;
                void navigator.clipboard
                  .writeText(secret.value)
                  .then(() => toast.success('Copied. Share privately.'))
                  .catch(() => toast.error('Copy the displayed code manually.'));
              }}
            >
              <Copy size={15} />
              Copy code
            </Button>
            <Dialog.Close asChild>
              <Button variant="secondary">Done</Button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/* Accessible Slide-over Drawer */
export function Drawer({
  open,
  onOpenChange,
  title,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="mm-dialog-overlay" />
        <Dialog.Content className="mm-drawer">
          <div className="mm-drawer-head">
            <Dialog.Title className="mm-dialog-title" style={{ fontSize: '1.25rem' }}>
              {title}
            </Dialog.Title>
            <Dialog.Close asChild>
              <IconButton label="Close drawer">
                <X size={18} />
              </IconButton>
            </Dialog.Close>
          </div>
          <div className="mm-drawer-body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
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
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (totalPages <= 1) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);
  return (
    <div className="mm-pagination">
      <span>
        Showing {start}–{end} of {total}
      </span>
      <div className="mm-actions">
        <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <span className="mono">
          {page} / {totalPages}
        </span>
        <Button
          size="sm"
          variant="secondary"
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
