import { lazy, Suspense, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Copy, X } from 'lucide-react';
import {toast} from 'sonner';
import {Button,IconButton,type ButtonVariant} from './ui';
import {t,useLocale} from '../i18n';
const AssistedTicket=lazy(()=>import('./AssistedTicket'));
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
  useLocale();
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button variant={variant} size={size} disabled={busy}>
          {t(label)}
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="mm-dialog-overlay" />
        <Dialog.Content className="mm-dialog">
          <Dialog.Title className="mm-dialog-title">{t(title) || `${t(label)}?`}</Dialog.Title>
          <Dialog.Description className="mm-dialog-desc">{t(body)}</Dialog.Description>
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
              {t(confirmLabel)}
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
  secret: { title: string; value: string; note: string; assisted?:{network:string;expires?:string} } | null;
  onClose: () => void;
}) {
  useLocale();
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
          <Dialog.Title className="mm-dialog-title">{t(secret?.title)}</Dialog.Title>
          <Dialog.Description className="mm-dialog-desc">{t(secret?.note)}</Dialog.Description>
          <code className="mm-secret-code" dir="ltr">{secret?.value}</code>
          {secret?.assisted&&<Suspense fallback={<p>{t("Preparing private QR…")}</p>}><AssistedTicket network={secret.assisted.network} reference={secret.value} expires={secret.assisted.expires}/></Suspense>}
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
              <Copy size={15} />{t("Copy code")+" "}</Button>
            <Dialog.Close asChild>
              <Button variant="secondary">{t("Done")}</Button>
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
  useLocale();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="mm-dialog-overlay" />
        <Dialog.Content className="mm-drawer">
          <div className="mm-drawer-head">
            <Dialog.Title className="mm-dialog-title" style={{ fontSize: '1.25rem' }}>
              {t(title)}
            </Dialog.Title>
            <Dialog.Close asChild>
              <IconButton label={t("Close drawer")}>
                <X size={18} />
              </IconButton>
            </Dialog.Close>
          </div>
          <div className="mm-drawer-body">{t(children)}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
