import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { createLatestRequest, validateReceiptQuantities } from './safetyHelpers.mjs';
import { Banner, BrandMark, Button, Field, Input, StatusBadge } from './components/ui';
import './auth/auth.css';

type GuestStatus = {
  status: string;
  approvalStatus?: 'approved'|'pending';
  category: string;
  quantity: number;
  zone?: string;
  publicHub?: string;
  allocated?: number;
  delivered?: number;
  missionStatus?: string | null;
  canIssueCode?: boolean;
  receiptAllocations?: { allocationId: string; quantity: number; providerName: string }[];
  receiptQuantity?: number;
  deliveryCode?: string;
  expiresAt?: string;
};

export default function AssistedGuestPage() {
  const [network, setNetwork] = useState('');
  const [reference, setReference] = useState('');
  const [data, setData] = useState<GuestStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [quantities, setQuantities] = useState<Record<string, string>>({});

  const requests = useRef(createLatestRequest());
  useEffect(() => () => requests.current.cancel(), []);
  const receipt = validateReceiptQuantities(data?.receiptAllocations, quantities);
  function resetPrivate() {
    requests.current.cancel();
    setData(null); setBusy(false); setError(''); setConfirmed(false); setQuantities({});
  }
  function clearPrivate() { resetPrivate(); setReference(''); setNetwork(''); }

  async function run(action: 'status' | 'activate' | 'issue-receipt') {
    if (busy) return;
    if (action === 'issue-receipt' && (!receipt || !confirmed || !data?.canIssueCode)) {
      setError('Enter and confirm the actual quantity received for every allocated provider.');
      return;
    }
    const request = requests.current.begin();
    setBusy(true); setError('');
    if (action === 'status') { setData(null); setQuantities({}); setConfirmed(false); }
    try {
      const response = await fetch('/api/network/public/' + encodeURIComponent(network.trim()) + '/assisted', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: request.signal,
        headers: {'Content-Type':'application/json'},
        body: JSON.stringify({claimReference:reference.trim(),action,...(action==='issue-receipt'?{receiptQuantities:receipt!.quantities}:{})}),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result) throw new Error(result?.error || 'Unable to check the request. Try again.');
      if (!request.isCurrent()) return;
      setData(result as GuestStatus); setQuantities({}); setConfirmed(false);
    } catch (e) {
      if (request.isCurrent()) setError(e instanceof Error ? e.message : 'Unable to check the request.');
    } finally {
      if (request.isCurrent()) setBusy(false);
      request.finish();
    }
  }

  return (
    <div className="auth-page">
      <header className="auth-topbar">
        <a className="auth-brand" href="/">
          <BrandMark size={34} />
          <span>
            <strong>
              Madad<span>Mesh</span>
            </strong>
            <small>Assisted Intake Lookup</small>
          </span>
        </a>
        <a className="mm-btn mm-btn--secondary mm-btn--sm" href="/">
          <ArrowLeft size={14} aria-hidden="true" />
          Public website
        </a>
      </header>

      <main className="auth-centered">
        <section className="auth-panel">
          <div className="auth-panel-icon">
            <ShieldCheck size={20} aria-hidden="true" />
          </div>
          <h1 className="auth-center-title">Assisted aid request</h1>
          <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--ink-secondary)' }}>
            No email account or personal smartphone required. Enter the private printed reference provided by an
            authorized community worker on a trusted shared device.
          </p>

          <form
            className="mm-form"
            onSubmit={(e: FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              void run('status');
            }}
          >
            <Field label="Network ID">
              <Input
                required
                maxLength={36}
                autoComplete="off" spellCheck={false}
                value={network}
                onChange={(e) => {
                  resetPrivate();
                  setNetwork(e.target.value);
                }}
              />
            </Field>
            <Field label="Private recipient reference">
              <Input
                type="password"
                required
                minLength={72}
                maxLength={72}
                autoComplete="off" spellCheck={false}
                value={reference}
                onChange={(e) => {
                  resetPrivate();
                  setReference(e.target.value);
                }}
              />
            </Field>
            <Button type="submit" variant="primary" full disabled={busy}>
              {busy ? 'Checking…' : 'Check request'}
            </Button>
          </form>

          {data && (
            <div className="mm-item-panel" role="status">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <strong>
                  {data.quantity} {data.category}
                </strong>
                <StatusBadge value={data.status} />
                {data.status==='open' && data.approvalStatus==='pending' && <StatusBadge value="pending" label="Awaiting coordinator approval" />}
              </div>
              {data.publicHub && (
                <p className="mm-field-hint" style={{ margin: 0 }}>
                  Approved handoff: {data.publicHub} · {data.zone}
                </p>
              )}

              {data.status === 'pending-recipient' ? (
                <Button variant="primary" full disabled={busy} onClick={() => void run('activate')}>
                  Activate my aid request
                </Button>
              ) : (
                <p className="mm-field-hint" style={{ margin: 0 }}>
                  {data.allocated || 0} allocated · {data.delivered || 0} recorded delivered
                </p>
              )}

              {data.canIssueCode &&
                (!data.deliveryCode ? (
                  <div className="mm-stack" style={{ gap: '0.75rem' }}>
                    <p className="mm-field-hint" style={{ margin: 0 }}>
                      Enter the actual received quantity for each provider, including zero where none arrived. Do not guess the source of supplies;
                      ask the coordinator if uncertain.
                    </p>
                    {data.receiptAllocations?.map((a) => (
                      <Field key={a.allocationId} label={`${a.providerName} (up to ${a.quantity})`}>
                        <Input
                          type="number"
                          min={0}
                          max={a.quantity}
                          step={1}
                          inputMode="numeric" required disabled={busy}
                          placeholder="Actual quantity"
                          value={quantities[a.allocationId] ?? ''}
                          onChange={(e) => {
                            setQuantities((old) => ({ ...old, [a.allocationId]: e.target.value }));
                            setConfirmed(false);
                          }}
                        />
                      </Field>
                    ))}
                    {!data.receiptAllocations?.length && <p>Receipt allocations are not available. Ask your coordinator to review the delivery.</p>}
                    {receipt && <p role="status">Total physically received: {receipt.total} units.</p>}
                    <label className="mm-check-row">
                      <input
                        type="checkbox"
                        checked={confirmed}
                        disabled={busy || !receipt}
                        onChange={(e) => setConfirmed(e.target.checked)}
                      />
                      <span>I have actually received these supplies and reviewed the exact quantities.</span>
                    </label>
                    <Button
                      variant="primary"
                      full
                      disabled={busy || !receipt || !confirmed}
                      onClick={() => void run('issue-receipt')}
                    >
                      Generate my receipt code
                    </Button>
                  </div>
                ) : (
                  <Banner tone="good" title={`Receipt code for ${data.receiptQuantity ?? 'confirmed'} units`}>
                    <code className="mm-secret-code" style={{ marginBlock: '0.5rem' }}>
                      {data.deliveryCode}
                    </code>
                    <p style={{ margin: 0 }}>
                      Share this code privately with the assigned rider only after physically receiving those
                      supplies.{data.expiresAt ? ' Expires ' + new Date(data.expiresAt).toLocaleString() + '.' : ''}
                    </p>
                  </Banner>
                ))}
            </div>
          )}

          {error && (
            <Banner tone="error" role="alert">
              {error}
            </Banner>
          )}

          <p className="mm-field-hint">
            A printed reference scopes access to this single request only. It does not certify identity. Always
            clear this screen on a shared device. Clearing the screen does not reverse a request already accepted by the server.
          </p>

          <Button
            variant="secondary"
            full
            onClick={clearPrivate}
          >
            Clear private information
          </Button>
        </section>
      </main>
    </div>
  );
}
