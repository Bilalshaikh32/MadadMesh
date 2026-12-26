import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  Globe2,
  HeartHandshake,
  RefreshCw,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { api, collectPages, type Workspace } from './api';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  StatusBadge,
} from './components/ui';

const roles = ['citizen', 'provider', 'rider', 'sponsor', 'observer'] as const;
type ApplicantRole = (typeof roles)[number];
type Application = {
  id: string;
  role: ApplicantRole;
  displayName: string;
  zone: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  createdAt: string;
  reviewedAt?: string;
  memberId?: string;
};
type ApplicationStatus = {
  registrationOpen: boolean;
  application: Application | null;
  memberRole: ApplicantRole | 'admin' | null;
};
type PublicWorkspace = { id: string; name: string };
type OwnApplication = {
  workspaceId: string;
  workspaceName: string;
  registrationOpen: boolean;
  application: Application | null;
  memberRole: ApplicantRole | 'admin' | null;
};
type AdminData = { registrationOpen: boolean; applications: Application[] };

const roleLabels: Record<ApplicantRole, string> = {
  citizen: 'Citizen / aid recipient',
  provider: 'Provider / organization',
  rider: 'Delivery rider',
  sponsor: 'Sponsor',
  observer: 'Impact observer',
};

const roleDescriptions: Record<ApplicantRole, string> = {
  citizen: 'Submit your own essential aid requests and verify receipt.',
  provider: 'Confirm your organization’s actual stock and accept reservations.',
  rider: 'Accept assigned missions, coordinate collection, and verify handoff. Fee quotes are not guaranteed earnings.',
  sponsor: 'Review eligible delivery quotes and record unpaid sponsorship commitments.',
  observer: 'Review aggregate impact and shortage reports without individual participant information.',
};

const zones = ['Lyari', 'Saddar', 'Gulshan', 'Korangi', 'North Nazimabad', 'Orangi'];
const humanDate = (s: string) => new Date(s).toLocaleString();
const roleFromUrl = (): ApplicantRole => {
  const selected = new URLSearchParams(window.location.search).get('apply');
  return roles.includes(selected as ApplicantRole) ? (selected as ApplicantRole) : 'citizen';
};
const workspaceFromUrl = (): string => new URLSearchParams(window.location.search).get('workspace') || '';
const applicationUrl = (id: string) => `/api/network/workspaces/${encodeURIComponent(id)}/application`;
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');
const memoryKey = 'madadmesh-last-application-workspace';

function rememberedWorkspace() {
  try {
    return localStorage.getItem(memoryKey) || '';
  } catch {
    return '';
  }
}
function rememberWorkspace(id: string) {
  try {
    localStorage.setItem(memoryKey, id);
  } catch {
    /* optional */
  }
}

export function ApplicationDesk({
  onJoined,
  onPending,
}: {
  onJoined: (id: string, role: ApplicantRole | 'admin') => void;
  onPending?: (id: string) => void;
}) {
  const [directory, setDirectory] = useState<PublicWorkspace[]>([]);
  const [selected, setSelected] = useState(() => workspaceFromUrl() || rememberedWorkspace());
  const [role, setRole] = useState<ApplicantRole>(roleFromUrl);
  const fixedRole = roles.includes(new URLSearchParams(location.search).get('apply') as ApplicantRole);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<ApplicationStatus | null>(null);
  const [directoryError, setDirectoryError] = useState('');

  useEffect(() => {
    let active = true;
    const controller=new AbortController();
    Promise.allSettled([
      collectPages<PublicWorkspace>('/api/network/public','workspaces',controller.signal),
      collectPages<OwnApplication>('/api/network/applications','applications',controller.signal),
    ])
      .then(([publicResult, ownResult]) => {
        if (!active) return;
        const publicNetworks = publicResult.status === 'fulfilled' ? publicResult.value : [];
        const own = ownResult.status === 'fulfilled' ? ownResult.value : [];
        const merged = [...publicNetworks];
        for (const a of own) {
          if (!merged.some((x) => x.id === a.workspaceId)) {
            merged.push({ id: a.workspaceId, name: a.workspaceName });
          }
        }
        setDirectory(merged);
        if (publicResult.status === 'rejected' && ownResult.status === 'rejected') {
          setDirectoryError('Unable to discover networks or existing applications. Retry the page.');
        } else if (ownResult.status === 'rejected') {
          setDirectoryError('Existing applications could not be loaded. Public networks are still available.');
        } else if (publicResult.status === 'rejected') {
          setDirectoryError('Public discovery is temporarily unavailable. Existing applications remain available.');
        }
        const pending = own.filter((a) => a.application?.status === 'pending');
        setSelected(
          (current) =>
            workspaceFromUrl() ||
            (current && merged.some((x) => x.id === current) ? current : '') ||
            (pending.length === 1 ? pending[0].workspaceId : merged.length === 1 ? merged[0].id : ''),
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;controller.abort();
    };
  }, []);

  useEffect(() => {
    if (!selected) {
      setStatus(null);
      setError('');
      setChecking(false);
      return;
    }
    let active = true;
    setStatus(null);
    setChecking(true);
    setError('');
    api<ApplicationStatus>(applicationUrl(selected))
      .then((data) => {
        if (active) setStatus(data);
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [selected]);

  const refresh = useCallback(async () => {
    if (!selected) return;
    setChecking(true);
    setError('');
    try {
      setStatus(await api<ApplicationStatus>(applicationUrl(selected)));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setChecking(false);
    }
  }, [selected]);

  useEffect(() => {
    if (status?.application?.status !== 'pending' || !selected) return;
    let active = true;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        api<ApplicationStatus>(applicationUrl(selected))
          .then((s) => {
            if (active) setStatus(s);
          })
          .catch(() => {});
      }
    }, 15000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [selected, status?.application?.status]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const result = await api<ApplicationStatus>(applicationUrl(selected), {
        role,
        displayName: String(form.get('displayName') || '').trim(),
        zone: String(form.get('zone') || ''),
        consent: form.get('consent') === 'on',
      });
      rememberWorkspace(selected);
      setStatus(result);
      if (result.application?.status === 'pending') onPending?.(selected);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const application = status?.application;

  return (
    <Card
      id="apply"
      title="Apply for a community role"
      icon={<UserPlus size={19} aria-hidden="true" />}
      subtitle="Sign-in verifies your email account. The selected network coordinator independently approves access before you can enter a role panel."
    >
      {loading ? (
        <p className="mm-field-hint" role="status">
          Discovering participating networks…
        </p>
      ) : (
        <>
          {directoryError && (
            <Banner tone="error" role="alert">
              {directoryError}
            </Banner>
          )}

          {!directory.length && !selected && (
            <EmptyState
              icon={<Globe2 size={26} aria-hidden="true" />}
              title="No open registration networks currently listed"
            >
              A coordinator must enable public applications first. If you already received a private
              invitation code, use the invited participant panel.
            </EmptyState>
          )}

          {(directory.length > 0 || selected) && (
            <Field label="Community network">
              <select
                className="mm-select"
                value={selected}
                disabled={busy || checking}
                onChange={(e) => setSelected(e.target.value)}
              >
                <option value="">Select a participating network</option>
                {selected && !directory.some((w) => w.id === selected) && (
                  <option value={selected}>Previously selected network ({selected.slice(0, 8)})</option>
                )}
                {directory.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </Field>
          )}

          {selected && !checking && !status && error && (
            <div>
              <Button size="sm" variant="secondary" onClick={() => void refresh()}>
                <RefreshCw size={14} /> Retry status check
              </Button>
            </div>
          )}

          {checking && !status && (
            <p className="mm-field-hint" role="status">
              Checking your application…
            </p>
          )}

          {error && (
            <Banner tone="error" role="alert">
              {error}
            </Banner>
          )}

          {status?.memberRole ? (
            <Banner tone="good" title="Your request is approved" role="status">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                <span>Open your authorized {status.memberRole} workspace.</span>
                <Button size="sm" onClick={() => onJoined(selected, status.memberRole!)}>
                  Open workspace
                </Button>
              </div>
            </Banner>
          ) : application?.status === 'pending' ? (
            <Banner tone="info" title="Your application is pending review" role="status">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                <span>
                  <Clock size={13} style={{ display: 'inline', verticalAlign: 'middle', marginInlineEnd: 4 }} />
                  We refresh this automatically while open.
                </span>
                <Button size="sm" variant="secondary" disabled={checking} onClick={() => void refresh()}>
                  <RefreshCw size={14} /> Refresh status
                </Button>
              </div>
            </Banner>
          ) : (
            status &&
            selected && (
              <>
                {application?.status === 'expired' && (
                  <Banner tone="warn" role="status">
                    Your previous application expired. Submit a fresh application if public registration is open.
                  </Banner>
                )}
                {application?.status === 'rejected' && (
                  <Banner tone="warn" role="status">
                    Your previous request was declined. You may reapply if public registration is open.
                  </Banner>
                )}
                {application?.status === 'approved' && (
                  <Banner tone="info">
                    Your previous application was approved, but membership is no longer active. Contact the
                    coordinator or apply again.
                  </Banner>
                )}

                {status.registrationOpen ? (
                  <form className="mm-form" onSubmit={submit}>
                    <Field label="Apply as">
                      <select
                        name="role"
                        className="mm-select"
                        value={role}
                        required
                        disabled={fixedRole}
                        onChange={(e) => setRole(e.target.value as ApplicantRole)}
                      >
                        {roles.map((r) => (
                          <option key={r} value={r}>
                            {roleLabels[r]}
                          </option>
                        ))}
                      </select>
                    </Field>

                    <Banner tone="info" title="What this role does">
                      {roleDescriptions[role]}
                    </Banner>

                    <Field label={role === 'provider' ? 'Organization display name' : 'Public display name'}>
                      <Input
                        name="displayName"
                        required
                        maxLength={80}
                        placeholder={role === 'provider' ? 'Organization name' : 'Your preferred display name'}
                      />
                    </Field>

                    <Field label="Neighborhood">
                      <select name="zone" className="mm-select" required defaultValue="">
                        <option value="">Choose a neighborhood</option>
                        {zones.map((z) => (
                          <option key={z}>{z}</option>
                        ))}
                      </select>
                    </Field>

                    <p className="mm-field-hint">
                      Do not enter CNIC, phone numbers, private addresses, medical details, or financial data. Providers and riders must be checked by the coordinator before real operations.
                    </p>

                    <label className="mm-check-row">
                      <input type="checkbox" name="consent" required />
                      <span>
                        I agree that my submitted display name, role, and neighborhood can be reviewed by this
                        network’s coordinator.
                      </span>
                    </label>

                    <Button type="submit" disabled={busy}>
                      {busy ? 'Submitting…' : 'Submit application for approval'}
                    </Button>
                  </form>
                ) : (
                  <Banner tone="info" title="Registration closed">
                    New public applications are closed for this network. Existing application statuses remain
                    visible.
                  </Banner>
                )}
              </>
            )
          )}
        </>
      )}
    </Card>
  );
}

export function AdminApplications({
  w,
  act,
  busy,
}: {
  w: Workspace & { onboarding?: AdminData };
  act: (name: string, payload: Record<string, unknown>) => Promise<boolean>;
  busy: boolean;
}) {
  const data = w.onboarding || { registrationOpen: false, applications: [] };
  const pending = data.applications.filter((a) => a.status === 'pending');
  const reviewed = data.applications
    .filter((a) => a.status !== 'pending')
    .sort((a, b) => (b.reviewedAt || b.createdAt).localeCompare(a.reviewedAt || a.createdAt));
  const [copied, setCopied] = useState(false);
  const shareUrl = `${window.location.origin}/login?role=citizen&workspace=${encodeURIComponent(w.id)}`;

  return (
    <Card
      title="Registration & access review"
      icon={<ShieldCheck size={19} aria-hidden="true" />}
      subtitle="Approve or decline applications from authenticated accounts. Private invitations remain available below."
      action={
        <StatusBadge
          value={data.registrationOpen ? 'active' : 'neutral'}
          tone={data.registrationOpen ? 'good' : 'neutral'}
          label={data.registrationOpen ? 'Public open' : 'Invite only'}
        />
      }
    >
      <div className="mm-item-panel" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 260px' }}>
          <strong style={{ fontSize: 'var(--text-sm)' }}>Accept public applications</strong>
          <p className="mm-field-hint" style={{ marginTop: '0.2rem' }}>
            Opening registration publishes this network’s name and aggregate totals on the guest site. No one
            gains access until you approve their role.
          </p>
        </div>
        <Button
          variant={data.registrationOpen ? 'secondary' : 'primary'}
          disabled={busy}
          onClick={() => void act('onboarding.public', { open: !data.registrationOpen })}
        >
          {data.registrationOpen ? 'Close public registration' : 'Open public registration'}
        </Button>
      </div>

      {data.registrationOpen && (
        <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 260px' }}>
            <Field label="Public application link">
              <Input readOnly value={shareUrl} onFocus={(e) => e.currentTarget.select()} />
            </Field>
          </div>
          <Button
            variant="secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(shareUrl);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2000);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? <CheckCircle2 size={15} /> : <Copy size={15} />}
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
      )}

      <div>
        <p className="mm-card-kicker" style={{ marginBottom: '0.5rem' }}>
          Pending review ({pending.length})
        </p>
        {pending.length === 0 ? (
          <EmptyState icon={<HeartHandshake size={24} aria-hidden="true" />}>
            No pending public applications.
          </EmptyState>
        ) : (
          pending.map((a) => (
            <article className="mm-record" key={a.id}>
              <div className="mm-record-main">
                <strong>{a.displayName}</strong>
                <p className="mm-record-meta">
                  {roleLabels[a.role]} · {a.zone} · Applied {humanDate(a.createdAt)}
                </p>
              </div>
              <div className="mm-actions">
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => void act('onboarding.review', { applicationId: a.id, approve: true })}
                >
                  Approve role
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busy}
                  onClick={() => void act('onboarding.review', { applicationId: a.id, approve: false })}
                >
                  Decline
                </Button>
              </div>
            </article>
          ))
        )}
      </div>

      <p className="mm-field-hint">
        Verify real providers and riders offline before approving. Coordinator approval is workspace access,
        not external regulatory certification.
      </p>

      {reviewed.length > 0 && (
        <details className="mm-item-panel">
          <summary style={{ cursor: 'pointer', fontWeight: 650, fontSize: 'var(--text-sm)' }}>
            Reviewed applications ({reviewed.length})
          </summary>
          <div style={{ marginTop: '0.5rem' }}>
            {reviewed.map((a) => (
              <article className="mm-record" key={a.id}>
                <div className="mm-record-main">
                  <strong>{a.displayName}</strong>
                  <p className="mm-record-meta">
                    {roleLabels[a.role]} · {a.zone} {a.reviewedAt ? `· ${humanDate(a.reviewedAt)}` : ''}
                  </p>
                </div>
                <StatusBadge value={a.status} />
              </article>
            ))}
          </div>
        </details>
      )}
    </Card>
  );
}
