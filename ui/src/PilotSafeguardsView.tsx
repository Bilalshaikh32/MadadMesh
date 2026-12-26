import {t,useLocale,tm} from "./i18n/index";
import { type FormEvent, type ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  StatusBadge,
} from './components/ui';

type Act = (name: string, payload: Record<string, unknown>) => Promise<boolean>;
type Hub = { id: string; name: string; zone: string; placeType: string; status: string };
type Verification = {
  status: string;
  displayStatus?: string;
  organizationName: string;
  organizationType: string;
  evidenceReference: string;
  additionalEvidenceReferences?: string[];
  contactName?: string;
  contactEmail?: string;
  reviewedAt?: string;
  expiresAt?: string | null;
  reviewReference?: string;
};
type BatchEvent = {
  event: string;
  recordedAt: string;
  batchId: string;
  safeQuantity: number;
  condition: string;
  pickedUpQuantity?: number;
  onHand?: number;
};
type Batch = {
  batchId: string;
  sourceReference: string;
  condition: string;
  expiryAt?: string | null;
  confirmedAt: string;
  onHand: number;
  reservedQuantity: number;
  pickedUpQuantity: number;
  remainingSafeQuantity: number;
  eligibleQuantity: number | null;
  history: BatchEvent[];
};
type ProviderRow = {
  providerId: string;
  providerName: string;
  verification: Verification | null;
  history?: Verification[];
  stockQuality?: Record<string, Batch>;
  stockHistory?: Record<string, BatchEvent[]>;
};
type Intake = {
  id: string;
  status: string;
  hubId: string;
  category: string;
  quantity: number;
  submissionReference?: string;
  submittedBy?: string;
  referenceStatus?: string;
  recovery?: { id: string; verifierMemberId: string; requestedAt: string; attestedAt?: string; consumedAt?: string } | null;
};
export type PilotData = {
  enabled: boolean;
  hubs: Hub[];
  verifications: ProviderRow[];
  intakes: Intake[];
  workerAuthorized: boolean;
  workers?: string[];
  readiness?:{asOf:string;strictEnabled:boolean;approvedHubs:number;verifiedProviders:number;providersWithSafeStock:number;availableRiders:number;citizenMembers:number;openIncidents:number;overdueReservations:number;overdueOffers:number;legacyOffers:number;fieldReadiness:string;softwareSignalsSatisfied:boolean};
};
type Member = { id: string; role: string; displayName?: string; name?: string };

const zones = ['Lyari', 'Saddar', 'Gulshan', 'Korangi', 'North Nazimabad', 'Orangi'];
const categories = ['ration packs', 'bottled water', 'hygiene kits', 'blankets', 'school kits'];
const types = ['community-centre', 'municipal-centre', 'clinic', 'school', 'registered-charity', 'public-market'];
const organizationTypes = ['charity', 'government', 'business', 'community-organization', 'institution'];
const str = (d: FormData, k: string) => String(d.get(k) || '').trim();
const human = (s: string) => t(s.replaceAll('-', ' '));
const asDate = (s: string) => (s ? new Date(s).toISOString() : null);

function Ref({ name = 'reference' }: { name?: string }) {
  useLocale();
  return (
    <Input
      name={name}
      required
      minLength={3}
      maxLength={80}
      pattern="[-A-Za-z0-9_.]{3,80}"
      placeholder={t("e.g. review-104")}
      autoComplete="off"
    />
  );
}

function Choices({ name, values }: { name: string; values: string[] }) {
  useLocale();
  return (
    <select name={name} className="mm-select" required>
      <option value="">{t("Select…")}</option>
      {values.map((v) => (
        <option key={v} value={v}>
          {human(v)}
        </option>
      ))}
    </select>
  );
}

function PilotForm({
  act,
  action,
  payload,
  children,
  busy,
  label,
}: {
  act: Act;
  action: string;
  payload: (d: FormData) => Record<string, unknown>;
  children: ReactNode;
  busy: boolean;
  label: string;
}) {
  useLocale();
  async function handle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (await act(action, payload(new FormData(form)))) form.reset();
  }
  return (
    <form className="mm-form" onSubmit={handle}>
      <div className="mm-form-grid">{children}</div>
      <div>
        <Button type="submit" disabled={busy}>
          {label}
        </Button>
      </div>
    </form>
  );
}

export default function PilotSafeguardsView({
  pilot,
  role,
  members = [],
  entityId,
  memberId,
  act,
  busy = false,
}: {
  pilot?: PilotData;
  role: string;
  members?: Member[];
  entityId?: string | null;
  memberId?: string;
  act: Act;
  busy?: boolean;
}) {
  useLocale();
  const d = pilot || {
    enabled: false,
    hubs: [],
    verifications: [],
    intakes: [],
    workerAuthorized: role === 'admin',
    workers: [],
  };
  const admin = role === 'admin';
  const hubs = d.hubs.filter((h) => h.status === 'approved');
  const ownProvider = d.verifications.find((p) => p.providerId === entityId);

  return (
    <div className="mm-stack">
      {admin&&d.readiness&&<Card title={t("Controlled pilot readiness")} subtitle={t("Actual workspace records only. These software indicators do not certify organizations, stock, consent, or field operations.")}>
        <Banner tone={d.readiness.softwareSignalsSatisfied?'info':'warn'}>{d.readiness.softwareSignalsSatisfied?t("Minimum software signals present; field sign-off is still required."):t("Operational signals need attention before a field pilot.")}</Banner>
        <div className="mm-stack">
          <p>{t("Strict safeguards:")+" "}<strong>{d.readiness.strictEnabled?t("enabled"):t("not enabled")}</strong></p>
          <p>{t("Approved public hubs:")+" "}<strong>{d.readiness.approvedHubs}</strong>{t("· Reviewed active providers:")+" "}<strong>{d.readiness.verifiedProviders}</strong></p>
          <p>{t("Providers with fresh safe allocatable stock:")+" "}<strong>{d.readiness.providersWithSafeStock}</strong>{t("· Available riders:")+" "}<strong>{d.readiness.availableRiders}</strong></p>
          <p>{t("Citizen members:")+" "}<strong>{d.readiness.citizenMembers}</strong>{t("· Open incidents:")+" "}<strong>{d.readiness.openIncidents}</strong></p>
          <p>{t("Overdue reservations:")+" "}<strong>{d.readiness.overdueReservations}</strong>{t("· Overdue rider offers:")+" "}<strong>{d.readiness.overdueOffers}</strong>{t("· Legacy offers requiring review:")+" "}<strong>{d.readiness.legacyOffers}</strong></p>
        </div>
        <p className="mm-field-hint">{t("Field sign-off remains independent: named partner and hub authorization, physical stock inspection, rider briefing, participant consent, privacy/retention, incident escalation and tested recovery. Do not use unpaid pledges as a funding guarantee.")}</p>
      </Card>}
      <Card
        title={t("Pilot safeguards")}
        icon={<ShieldCheck size={19} aria-hidden="true" />}
        subtitle={
          d.enabled
            ? t("Strict pilot controls are enabled for new requests and matching.")
            : t("Legacy mode is active. Existing records have not been independently verified.")
        }
        action={
          <StatusBadge
            value={d.enabled ? 'active' : 'unknown'}
            tone={d.enabled ? 'good' : 'warn'}
            label={d.enabled ? t("Strict mode") : t("Legacy mode")}
          />
        }
      >
        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--ink-secondary)' }}>{t("Enforces approved non-residential handoff sites, coordinator-reviewed provider evidence, physically confirmed stock batches, and recipient-controlled receipt verification.")+" "}</p>
        {admin && !d.enabled && (
          <div>
            <Button
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    'Enable strict pilot mode? Resolve outstanding legacy requests and reservations first.',
                  )
                ) {
                  void act('pilot.enable', {});
                }
              }}
            >{t("Enable strict pilot safeguards")+" "}</Button>
          </div>
        )}
      </Card>

      <Card
        title={t("Approved public handoff hubs")}
        subtitle={t("No residential addresses or beneficiary contact details. Only approved hubs receive new strict-pilot requests. Suspend an unsafe site immediately; coordinate a safe relocation or incident for affected existing requests.")}
      >
        {d.hubs.length === 0 ? (
          <EmptyState>{t("No registered hubs yet.")}</EmptyState>
        ) : (
          <div className="mm-stack">
            {d.hubs.map((h) => (
              <div key={h.id} className="mm-item-panel">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <div>
                    <strong>{h.name}</strong>
                    <p className="mm-record-meta" style={{ marginTop: '0.15rem' }}>
                      {h.zone} · {human(h.placeType)}
                    </p>
                  </div>
                  <StatusBadge value={h.status} />
                </div>
                {admin && (
                  <PilotForm
                    act={act}
                    action="pilot.hub.review"
                    busy={busy}
                    label={t("Save hub decision")}
                    payload={(f) => ({
                      hubId: h.id,
                      decision: str(f, 'decision'),
                      publicAccessConfirmed: f.has('confirmed'),
                      reviewReference: str(f, 'reference'),
                    })}
                  >
                    <Field label={t("Decision")}>
                      <Choices name="decision" values={['approved', 'rejected', 'suspended'].filter((x) => x !== h.status)} />
                    </Field>
                    <Field label={t("Facility permission reference")}>
                      <Ref />
                    </Field>
                    <label className="mm-check-row mm-form-span">
                      <input name="confirmed" type="checkbox" />
                      <span>{t("Lawful public access and non-residential handoff confirmed")}</span>
                    </label>
                  </PilotForm>
                )}
              </div>
            ))}
          </div>
        )}

        {admin && (
          <div className="mm-item-divider">
            <p className="mm-card-kicker" style={{ marginBottom: '0.6rem' }}>{t("Register new hub")+" "}</p>
            <PilotForm
              act={act}
              action="pilot.hub.create"
              busy={busy}
              label={t("Register pending hub")}
              payload={(f) => ({
                name: str(f, 'name'),
                zone: str(f, 'zone'),
                placeType: str(f, 'placeType'),
              })}
            >
              <Field label={t("Public facility name")}>
                <Input name="name" maxLength={80} required placeholder={t("Community centre name")} />
              </Field>
              <Field label={t("Neighborhood")}>
                <Choices name="zone" values={zones} />
              </Field>
              <Field label={t("Facility type")}>
                <Choices name="placeType" values={types} />
              </Field>
            </PilotForm>
          </div>
        )}
      </Card>

      {(admin || role === 'provider') && (
        <Card
          title={t("Provider evidence review")}
          subtitle={t("Account approval is separate. A coordinator records an independent evidence review—not external certification or independently inspected inventory.")}
        >
          {(admin ? d.verifications : ownProvider ? [ownProvider] : []).map((p) => (
            <div key={p.providerId} className="mm-item-panel">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <strong>{p.providerName}</strong>
                <StatusBadge
                  value={p.verification ? p.verification.displayStatus || p.verification.status : 'unknown'}
                  label={p.verification ? human(p.verification.displayStatus || p.verification.status) : t("Not submitted")}
                />
              </div>
              {p.verification && (
                <div className="mm-field-hint" style={{ display: 'grid', gap: '0.2rem' }}>
                  <span>
                    {p.verification.organizationName} · {human(p.verification.organizationType)}{t("· Ref:")}{' '}
                    {p.verification.evidenceReference}
                    {p.verification.expiresAt
                      ? tm(" · Expires {0}",[new Date(p.verification.expiresAt).toLocaleDateString()])
                      : ''}
                  </span>
                  {p.verification.contactName && (
                    <span>{t("Authorized contact:")+" "}{p.verification.contactName} · {p.verification.contactEmail}
                    </span>
                  )}
                  {!!p.verification.additionalEvidenceReferences?.length && (
                    <span>{t("Additional refs:")+" "}{p.verification.additionalEvidenceReferences.join(', ')}</span>
                  )}
                </div>
              )}

              {!!p.history?.length && (
                <details className="mm-field-hint">
                  <summary style={{ cursor: 'pointer', fontWeight: 650 }}>{t("Previous evidence reviews")}</summary>
                  <ul style={{ margin: '0.4rem 0 0', paddingInlineStart: '1.25rem' }}>
                    {p.history.map((v, i) => (
                      <li key={i}>
                        {human(v.status)} · {v.reviewReference || v.evidenceReference}
                        {v.reviewedAt ? ` · ${new Date(v.reviewedAt).toLocaleString()}` : ''}
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {Object.entries(p.stockQuality || {}).map(([category, q]) => (
                <div key={category} className="mm-item-divider" style={{ display: 'grid', gap: '0.25rem' }}>
                  <strong style={{ fontSize: 'var(--text-sm)' }}>
                    {human(category)}{t("· Batch")+" "}<span className="mono">{q.batchId}</span>
                  </strong>
                  <p className="mm-field-hint" style={{ margin: 0 }}>{t("Source:")+" "}{q.sourceReference} · {q.condition}{t("packaging · Expiry:")}{' '}
                    {q.expiryAt ? new Date(q.expiryAt).toLocaleDateString() : 'N/A'}
                  </p>
                  <p className="mm-field-hint mono" style={{ margin: 0 }}>{t("On hand:")+" "}{q.onHand}{t("· Reserved:")+" "}{q.reservedQuantity}{t("· Picked up:")+" "}{q.pickedUpQuantity}{t("· Safe remaining:")+" "}{q.remainingSafeQuantity}{t("· Eligible:")+" "}{q.eligibleQuantity ?? t("Legacy")}
                  </p>
                  <details className="mm-field-hint">
                    <summary style={{ cursor: 'pointer', fontWeight: 650 }}>{t("Recent batch declarations")}</summary>
                    <ul style={{ margin: '0.35rem 0 0', paddingInlineStart: '1.25rem' }}>
                      {q.history.map((entry, i) => (
                        <li key={i}>
                          {new Date(entry.recordedAt).toLocaleString()} · {human(entry.event)} · {entry.batchId}{t("· safe")+" "}{entry.safeQuantity}
                          {entry.pickedUpQuantity ? tm(" · picked up {0}",[entry.pickedUpQuantity]) : ''}
                        </li>
                      ))}
                    </ul>
                  </details>
                </div>
              ))}

              {Object.entries(p.stockHistory||{}).filter(([category])=>!p.stockQuality?.[category]).map(([category,history])=>(
                <details className="mm-field-hint" key={category}>
                  <summary style={{cursor:'pointer',fontWeight:650}}>{human(category)}{t("· retired batch history")}</summary>
                  <ul style={{margin:'0.35rem 0 0',paddingInlineStart:'1.25rem'}}>{history.map((entry,i)=><li key={i}>{new Date(entry.recordedAt).toLocaleString()} · {human(entry.event)} · {entry.batchId}{t("· safe")+" "}{entry.safeQuantity}</li>)}</ul>
                </details>
              ))}
              {admin && p.verification && p.verification.status !== 'suspended' && (
                <div className="mm-item-divider">
                  <PilotForm
                    act={act}
                    action="pilot.provider.review"
                    busy={busy}
                    label={t("Record coordinator review")}
                    payload={(f) => ({
                      providerId: p.providerId,
                      decision: str(f, 'decision'),
                      reviewReference: str(f, 'reference'),
                      evidenceReviewed: f.has('reviewed'),
                      expiresAt: asDate(str(f, 'expiry')),
                    })}
                  >
                    <Field label={t("Review decision")}>
                      <Choices
                        name="decision"
                        values={p.verification.status === 'pending' ? ['approved', 'rejected', 'suspended'] : ['suspended']}
                      />
                    </Field>
                    <Field label={t("Independent review reference")}>
                      <Ref />
                    </Field>
                    <Field label={t("Approval expiry (for approval)")}>
                      <Input type="date" name="expiry" />
                    </Field>
                    <label className="mm-check-row mm-form-span">
                      <input name="reviewed" type="checkbox" />
                      <span>{t("Evidence actually reviewed by coordinator")}</span>
                    </label>
                  </PilotForm>
                </div>
              )}
            </div>
          ))}

          {role === 'provider' && entityId && ownProvider?.verification?.status !== 'pending' && (
            <div className="mm-item-divider">
              <p className="mm-card-kicker" style={{ marginBottom: '0.6rem' }}>{t("Submit evidence reference")+" "}</p>
              <PilotForm
                act={act}
                action="pilot.provider.submit"
                busy={busy}
                label={t("Submit verification evidence reference")}
                payload={(f) => ({
                  providerId: entityId,
                  organizationName: str(f, 'name'),
                  organizationType: str(f, 'type'),
                  contactName: str(f, 'contactName'),
                  contactEmail: str(f, 'contactEmail'),
                  evidenceReference: str(f, 'reference'),
                  additionalEvidenceReferences: str(f, 'additional')
                    .split(',')
                    .map((v) => v.trim())
                    .filter(Boolean),
                })}
              >
                <Field label={t("Organization name")}>
                  <Input name="name" required maxLength={100} />
                </Field>
                <Field label={t("Organization type")}>
                  <Choices name="type" values={organizationTypes} />
                </Field>
                <Field label={t("Authorized contact name")}>
                  <Input name="contactName" required maxLength={100} autoComplete="name" />
                </Field>
                <Field label={t("Authorized contact email (private)")}>
                  <Input type="email" name="contactEmail" required maxLength={254} autoComplete="email" />
                </Field>
                <Field label={t("Evidence reference (no raw IDs)")}>
                  <Ref />
                </Field>
                <Field label={t("Additional refs (comma separated, optional)")}>
                  <Input name="additional" maxLength={323} />
                </Field>
              </PilotForm>
            </div>
          )}
        </Card>
      )}

      {admin && (
        <Card
          title={t("Assisted intake authorization")}
          subtitle={t("Authorize workspace members to help recipients submit a minimal intake. Workers cannot issue receipt codes or claim their own intake.")}
        >
          <PilotForm
            act={act}
            action="pilot.worker.authorize"
            busy={busy}
            label={t("Save member permission")}
            payload={(f) => ({
              memberId: str(f, 'member'),
              authorized: str(f, 'decision') === 'authorize',
            })}
          >
            <Field label={t("Eligible worker")}>
              <select name="member" className="mm-select" required>
                <option value="">{t("Select…")}</option>
                {members
                  .filter((m) => ['citizen', 'observer', 'provider'].includes(m.role))
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName || m.name || m.id} ({m.role})
                      {d.workers?.includes(m.id) ? t(" — authorized") : ''}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label={t("Permission")}>
              <Choices name="decision" values={['authorize', 'revoke']} />
            </Field>
          </PilotForm>
        </Card>
      )}

      {d.workerAuthorized && (
        <Card
          title={t("Assisted intake desk")}
          subtitle={t("Record only item, quantity, and approved hub. A private reference is generated for the actual recipient. They can activate without an email on /assisted or claim through an eligible account. Intake alone does not dispatch aid.")}
        >
          {hubs.length === 0 && (
            <Banner tone="warn">{t("Approve at least one public handoff hub before creating an assisted intake.")}</Banner>
          )}
          <PilotForm
            act={act}
            action="pilot.intake.create"
            busy={busy || hubs.length === 0}
            label={t("Create pending intake")}
            payload={(f) => ({
              hubId: str(f, 'hub'),
              category: str(f, 'category'),
              quantity: Number(f.get('quantity')),
              submissionReference: str(f, 'reference'),
              neededBy: asDate(str(f, 'deadline')),
            })}
          >
            <Field label={t("Approved hub")}>
              <select name="hub" className="mm-select" required>
                <option value="">{t("Select…")}</option>
                {hubs.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} · {h.zone}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("Item")}>
              <Choices name="category" values={categories} />
            </Field>
            <Field label={t("Quantity")}>
              <Input type="number" name="quantity" min={1} max={1000} required />
            </Field>
            <Field label={t("Unique intake reference")}>
              <Ref />
            </Field>
            <Field label={t("Needed by (optional)")}>
              <Input name="deadline" type="datetime-local" />
            </Field>
          </PilotForm>
        </Card>
      )}

      {d.intakes.length > 0 && (
        <Card title={t("Assisted intake records")}>
          {d.intakes.map((i) => {
            const recoverable=['pending-recipient','expired','guest-claimed'].includes(i.status);
            const attested=!!i.recovery?.attestedAt&&!i.recovery?.consumedAt;
            return <div className="mm-item-panel" key={i.id}>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:'0.5rem',flexWrap:'wrap'}}>
                <strong><span className="mono">{i.submissionReference||t("Assigned recipient recovery")}</span> · {i.quantity} {i.category}</strong>
                <div className="mm-actions">
                  <StatusBadge value={i.status}/>
                  {i.referenceStatus&&<StatusBadge value={i.referenceStatus} label={tm("Reference: {0}",[human(i.referenceStatus)])}/>}
                  {['pending-recipient','expired'].includes(i.status)&&(admin||i.submittedBy===memberId)&&(
                    <Button size="sm" variant="secondary" disabled={busy} onClick={()=>{if(window.confirm('Cancel this unclaimed intake and invalidate the reference?'))void act('pilot.intake.cancel',{intakeId:i.id})}}>{t("Cancel intake")}</Button>
                  )}
                </div>
              </div>
              {recoverable&&admin&&(
                <details className="mm-item-divider">
                  <summary style={{cursor:'pointer',fontWeight:650}}>{t("Recipient reference recovery and revocation")}</summary>
                  <p className="mm-field-hint">{t("Use an independently authorized worker who was not the original submitter. They must verify the actual recipient in person under the offline procedure. Do not enter identity document information.")}</p>
                  {i.recovery&&<Banner tone="info">{t("Recovery:")+" "}{attested?t("attested; renewal available"):i.recovery.consumedAt?t("completed"):t("awaiting independent attestation")}</Banner>}
                  <PilotForm act={act} action="pilot.intake.recoveryRequest" busy={busy} label={t("Assign independent verifier")} payload={f=>({intakeId:i.id,verifierMemberId:str(f,'verifier')})}>
                    <Field label={t("Authorized worker")}><select className="mm-select" name="verifier" required><option value="">{t("Select…")}</option>{members.filter(m=>m.id!==i.submittedBy&&m.role!=='admin'&&d.workers?.includes(m.id)).map(m=><option key={m.id} value={m.id}>{m.displayName||m.name||m.role+' · '+m.id.slice(0,8)}</option>)}</select></Field>
                  </PilotForm>
                  {attested&&<Button disabled={busy} onClick={()=>{if(window.confirm('Independent in-person attestation recorded. Confirm private transfer of a fresh reference to the actual recipient; the previous reference and outstanding receipt code will be invalidated.'))void act('pilot.intake.renew',{intakeId:i.id,confirmed:true})}}>{t("Renew private reference")}</Button>}
                  {i.referenceStatus!=='revoked'&&<PilotForm act={act} action="pilot.intake.revokeReference" busy={busy} label={t("Revoke existing reference")} payload={f=>({intakeId:i.id,reason:str(f,'reason')})}>
                    <Field label={t("Revocation reason")}><Choices name="reason" values={['lost-or-exposed','recipient-request','security-concern','other']}/></Field>
                    <label className="mm-check-row mm-form-span"><input type="checkbox" required/><span>{t("I understand access and outstanding code will be invalidated.")}</span></label>
                  </PilotForm>}
                </details>
              )}
              {!admin&&i.recovery?.verifierMemberId===memberId&&!i.recovery?.attestedAt&&(
                <PilotForm act={act} action="pilot.intake.recoveryAttest" busy={busy} label={t("Attest actual in-person recovery")} payload={f=>({intakeId:i.id,verifiedInPerson:f.has('verified'),verificationReference:str(f,'reference')})}>
                  <Field label={t("Internal offline verification reference")}><Ref/></Field>
                  <label className="mm-check-row mm-form-span"><input name="verified" type="checkbox" required/><span>{t("I independently checked the actual recipient in person using the coordinator’s offline procedure; no identity document is entered here.")}</span></label>
                </PilotForm>
              )}
            </div>;
          })}
        </Card>
      )}

      {role === 'citizen' && !d.workerAuthorized && (
        <Card
          title={t("Claim an assisted request")}
          subtitle={t("Enter the private reference handed to you by an intake worker. This is not a receipt code.")}
        >
          <PilotForm
            act={act}
            action="pilot.intake.claim"
            busy={busy}
            label={t("Claim my request")}
            payload={(f) => ({ claimReference: str(f, 'reference') })}
          >
            <Field label={t("Private claim reference")} className="mm-form-span">
              <Input type="password" required name="reference" minLength={72} maxLength={72} autoComplete="off" spellCheck={false} />
            </Field>
          </PilotForm>
        </Card>
      )}
    </div>
  );
}
