import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, RefreshCw, XCircle } from 'lucide-react';
import { api } from './api';
import { signOutAccount } from './AuthPage';
import { Banner, BrandMark, Button, StatusBadge } from './components/ui';
import './auth/auth.css';

type OwnStatus = {
  registrationOpen: boolean;
  memberRole: string | null;
  application: { status: string; role: string } | null;
};

export default function PendingApplicationPage({
  workspaceId,
  onBack,
}: {
  workspaceId: string;
  onBack: () => void;
}) {
  const [status, setStatus] = useState<OwnStatus | null>(null);
  const [failure, setFailure] = useState('');

  const refresh = async () => {
    try {
      setStatus(await api<OwnStatus>('/api/network/workspaces/' + encodeURIComponent(workspaceId) + '/application'));
      setFailure('');
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Unable to refresh status.');
    }
  };

  useEffect(() => {
    void refresh();
    const t = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 12000);
    return () => clearInterval(t);
  }, [workspaceId]);

  const approved = !!status?.memberRole && status.memberRole !== 'admin';
  const declined = status?.application?.status === 'rejected';

  return (
    <div className="auth-page">
      <header className="auth-topbar">
        <a className="auth-brand" href="/">
          <BrandMark size={34} />
          <span>
            <strong>
              Madad<span>Mesh</span>
            </strong>
            <small>Application Status</small>
          </span>
        </a>
        <Button
          size="sm"
          variant="secondary"
          onClick={() =>
            void signOutAccount()
              .then(() => location.assign('/'))
              .catch(() => setFailure('Could not sign out.'))
          }
        >
          Sign out
        </Button>
      </header>

      <main className="auth-centered">
        <section className="auth-panel">
          <div className="auth-panel-icon">
            {approved ? (
              <CheckCircle2 size={20} aria-hidden="true" />
            ) : declined ? (
              <XCircle size={20} aria-hidden="true" />
            ) : (
              <Clock size={20} aria-hidden="true" />
            )}
          </div>
          <div>
            <StatusBadge
              value={approved ? 'approved' : declined ? 'rejected' : 'pending'}
              label={approved ? 'Approved' : declined ? 'Declined' : 'Awaiting coordinator review'}
            />
          </div>
          <h1 className="auth-center-title" role="status">
            {approved
              ? 'Your application is approved.'
              : declined
                ? 'Your application was declined.'
                : 'Your application is pending.'}
          </h1>

          {approved ? (
            <>
              <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--ink-secondary)' }}>
                You now have authorized access as <strong>{status.memberRole}</strong>.
              </p>
              <a
                className="mm-btn mm-btn--primary mm-btn--full"
                href={'/portal?' + new URLSearchParams({ apply: status.memberRole!, workspace: workspaceId })}
              >
                Open workspace
              </a>
            </>
          ) : declined ? (
            <>
              <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--ink-secondary)' }}>
                The coordinator reviewed and declined this application.
              </p>
              <Button variant="secondary" full onClick={onBack}>
                Return to application desk
              </Button>
            </>
          ) : (
            <>
              <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--ink-secondary)' }}>
                Access is never granted automatically. This page refreshes every 12 seconds while open.
              </p>
              <Button variant="secondary" full onClick={() => void refresh()}>
                <RefreshCw size={15} />
                Refresh status
              </Button>
            </>
          )}

          {failure && (
            <Banner tone="error" role="alert">
              {failure}
            </Banner>
          )}
        </section>
      </main>
    </div>
  );
}
