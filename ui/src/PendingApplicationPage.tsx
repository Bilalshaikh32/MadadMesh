import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock, RefreshCw, XCircle } from 'lucide-react';
import { classifyApplication, createLatestRequest } from './safetyHelpers.mjs';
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
  const [loading, setLoading] = useState(true);
  const requests = useRef(createLatestRequest());
  const polling = useRef(false);
  const refresh = useCallback(async () => {
    if (polling.current) return;
    polling.current = true;
    const request = requests.current.begin();
    setLoading(true);
    try {
      const response = await fetch('/api/network/workspaces/' + encodeURIComponent(workspaceId) + '/application',
        { credentials: 'same-origin', cache: 'no-store', signal: request.signal });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) throw new Error(data?.error || 'Unable to refresh status.');
      if (request.isCurrent()) { setStatus(data as OwnStatus); setFailure(''); }
    } catch (e) {
      if (request.isCurrent()) setFailure(e instanceof Error ? e.message : 'Unable to refresh status.');
    } finally {
      if (request.isCurrent()) { setLoading(false); polling.current = false; }
      request.finish();
    }
  }, [workspaceId]);
  useEffect(() => {
    requests.current.cancel(); polling.current = false; setStatus(null); setFailure(''); setLoading(true);
    void refresh();
    const t = window.setInterval(() => { if (!document.hidden) void refresh(); }, 12000);
    return () => { requests.current.cancel(); polling.current = false; clearInterval(t); };
  }, [workspaceId, refresh]);

  const result = classifyApplication(status, loading, failure);
  const expired = result === 'missing' && status?.application?.status === 'expired';
  const approved = result === 'approved', declined = result === 'declined', pending = result === 'pending';
  const titles = {
    approved: 'Your application is approved.', declined: 'Your application was declined.',
    pending: 'Your application is pending.', loading: 'Checking your application…',
    error: 'Unable to check your application.', missing: 'No active application found.',
  };
  const retry = <Button variant="secondary" full disabled={loading} onClick={() => void refresh()}>
    <RefreshCw size={15} /> {loading ? 'Checking…' : 'Refresh status'}
  </Button>;
  function back() { requests.current.cancel(); polling.current = false; onBack(); }

  return (
    <div className="auth-page">
      <header className="auth-topbar">
        <a className="auth-brand" href="/">
          <BrandMark size={34} />
          <span><strong>Madad<span>Mesh</span></strong><small>Application Status</small></span>
        </a>
        <Button size="sm" variant="secondary" onClick={() => {
          requests.current.cancel(); polling.current = false;
          void signOutAccount().then(() => location.assign('/')).catch(() => setFailure('Could not sign out.'));
        }}>Sign out</Button>
      </header>
      <main className="auth-centered">
        <section className="auth-panel">
          <div className="auth-panel-icon">
            {approved ? <CheckCircle2 size={20} aria-hidden="true" /> : declined || expired ? <XCircle size={20} aria-hidden="true" /> : <Clock size={20} aria-hidden="true" />}
          </div>
          <div>
            <StatusBadge value={approved ? 'approved' : declined ? 'rejected' : pending ? 'pending' : 'neutral'}
              label={approved ? 'Approved' : declined ? 'Declined' : pending ? 'Awaiting coordinator review' : expired ? 'Expired' : result === 'loading' ? 'Checking status' : 'Status unavailable'} />
          </div>
          <h1 className="auth-center-title" role="status">{expired ? 'Your application expired.' : titles[result]}</h1>
          {approved ? (
            <>
              <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--ink-secondary)' }}>
                You now have authorized access as <strong>{status!.memberRole}</strong>.
              </p>
              <a className="mm-btn mm-btn--primary mm-btn--full" href={'/portal?' + new URLSearchParams({ apply: status!.memberRole!, workspace: workspaceId })}>Open workspace</a>
            </>
          ) : declined ? (
            <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--ink-secondary)' }}>The coordinator reviewed and declined this application.</p>
          ) : pending ? (
            <>
              <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--ink-secondary)' }}>
                Access is never granted automatically. This page refreshes every 12 seconds while open.
              </p>
              {retry}
            </>
          ) : result === 'error' ? retry : result === 'missing' ? (
            <>
              <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--ink-secondary)' }}>
                {expired ? 'The application is no longer pending. Return to apply again if registration is open.' : 'Your access may have been removed, or no application was submitted for this network.'}
              </p>
              {retry}
            </>
          ) : <p>Retrieving your current application status.</p>}
          <Button variant="secondary" full onClick={back}>Return to application desk</Button>
          {failure && <Banner tone="error" role="alert">{failure}</Banner>}
        </section>
      </main>
    </div>
  );
}
