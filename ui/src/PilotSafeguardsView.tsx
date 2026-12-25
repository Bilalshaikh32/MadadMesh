import {type FormEvent,type ReactNode} from 'react';

type Act=(name:string,payload:Record<string,unknown>)=>Promise<boolean>;
type Hub={id:string;name:string;zone:string;placeType:string;status:string};
type Verification={status:string;displayStatus?:string;organizationName:string;organizationType:string;evidenceReference:string;additionalEvidenceReferences?:string[];contactName?:string;contactEmail?:string;reviewedAt?:string;expiresAt?:string|null;reviewReference?:string};
type BatchEvent={event:string;recordedAt:string;batchId:string;safeQuantity:number;condition:string;pickedUpQuantity?:number;onHand?:number};
type Batch={batchId:string;sourceReference:string;condition:string;expiryAt?:string|null;confirmedAt:string;onHand:number;reservedQuantity:number;pickedUpQuantity:number;remainingSafeQuantity:number;eligibleQuantity:number|null;history:BatchEvent[]};
type ProviderRow={providerId:string;providerName:string;verification:Verification|null;history?:Verification[];stockQuality?:Record<string,Batch>;stockHistory?:Record<string,BatchEvent[]>};
type Intake={id:string;status:string;hubId:string;category:string;quantity:number;submissionReference:string};
export type PilotData={enabled:boolean;hubs:Hub[];verifications:ProviderRow[];intakes:Intake[];workerAuthorized:boolean;workers?:string[]};
type Member={id:string;role:string;displayName?:string;name?:string};
const zones=['Lyari','Saddar','Gulshan','Korangi','North Nazimabad','Orangi'];
const categories=['ration packs','bottled water','hygiene kits','blankets','school kits'];
const types=['community-centre','municipal-centre','clinic','school','registered-charity','public-market'];
const organizationTypes=['charity','government','business','community-organization','institution'];
const str=(d:FormData,k:string)=>String(d.get(k)||'').trim();
const human=(s:string)=>s.replaceAll('-',' ');
const asDate=(s:string)=>s?new Date(s).toISOString():null;
function Section({title,description,children}:{title:string;description?:string;children:ReactNode}){return <section className="card"><header className="card-head"><div><h2>{title}</h2>{description&&<p>{description}</p>}</div></header><div className="card-body">{children}</div></section>}
function Field({label,children}:{label:string;children:ReactNode}){return <label className="field"><span>{label}</span>{children}</label>}
function Ref({name='reference'}:{name?:string}){return <input name={name} required minLength={3} maxLength={80} pattern="[-A-Za-z0-9_.]{3,80}" placeholder="e.g. review-104" autoComplete="off"/>}
function Choices({name,values}:{name:string;values:string[]}){return <select name={name} required><option value="">Select…</option>{values.map(v=><option key={v} value={v}>{human(v)}</option>)}</select>}
function Form({act,action,payload,children,busy,label}:{act:Act;action:string;payload:(d:FormData)=>Record<string,unknown>;children:ReactNode;busy:boolean;label:string}){async function handle(e:FormEvent<HTMLFormElement>){e.preventDefault();const form=e.currentTarget;if(await act(action,payload(new FormData(form))))form.reset()}return <form className="form-grid" onSubmit={handle}>{children}<button type="submit" className="button primary" disabled={busy}>{label}</button></form>}
export default function PilotSafeguardsView({pilot,role,members=[],entityId,act,busy=false}:{pilot?:PilotData;role:string;members?:Member[];entityId?:string|null;act:Act;busy?:boolean}){
 const d=pilot||{enabled:false,hubs:[],verifications:[],intakes:[],workerAuthorized:role==='admin',workers:[]};
 const admin=role==='admin',hubs=d.hubs.filter(h=>h.status==='approved'),ownProvider=d.verifications.find(p=>p.providerId===entityId);
 return <div className="stack">
  <Section title="Pilot safeguards" description={d.enabled?'Strict controls are enabled for new requests and matching.':'Legacy mode is active. Existing records have not been independently verified.'}>
   <p>Use approved non-residential handoff sites, coordinator-reviewed provider evidence, physically confirmed stock and recipient-controlled receipt confirmation.</p>
   {admin&&!d.enabled&&<button type="button" className="button primary" disabled={busy} onClick={()=>{if(window.confirm('Enable strict pilot mode? Resolve outstanding legacy requests and reservations first.'))void act('pilot.enable',{})}}>Enable strict pilot safeguards</button>}
  </Section>
  <Section title="Approved public handoff hubs" description="No residential addresses or beneficiary contact details. Only approved hubs may receive new strict-pilot requests.">
   {d.hubs.length===0&&<p>No registered hubs.</p>}
   {d.hubs.map(h=><div key={h.id} className="card-body"><strong>{h.name}</strong> · {h.zone} · {human(h.placeType)} <span className="tag neutral">{h.status}</span>
    {admin&&<Form act={act} action="pilot.hub.review" busy={busy} label="Save hub decision" payload={f=>({hubId:h.id,decision:str(f,'decision'),publicAccessConfirmed:f.has('confirmed'),reviewReference:str(f,'reference')})}>
     <Field label="Decision"><Choices name="decision" values={['approved','rejected','suspended'].filter(x=>x!==h.status)}/></Field>
     <Field label="Facility permission reference"><Ref/></Field>
     <Field label="Approval confirmation"><input name="confirmed" type="checkbox"/> Lawful public access and non-residential handoff confirmed</Field>
    </Form>}</div>)}
   {admin&&<Form act={act} action="pilot.hub.create" busy={busy} label="Register pending hub" payload={f=>({name:str(f,'name'),zone:str(f,'zone'),placeType:str(f,'placeType')})}>
     <Field label="Public facility name"><input name="name" maxLength={80} required placeholder="Community centre name"/></Field>
     <Field label="Neighborhood"><Choices name="zone" values={zones}/></Field>
     <Field label="Facility type"><Choices name="placeType" values={types}/></Field>
   </Form>}
  </Section>
  {(admin||role==='provider')&&<Section title="Provider evidence review" description="Account approval is separate. A coordinator records an independent evidence review; this is not an external certificate or independently inspected inventory.">
   {(admin?d.verifications:ownProvider?[ownProvider]:[]).map(p=><div key={p.providerId} className="card-body"><strong>{p.providerName}</strong> · {p.verification?human(p.verification.displayStatus||p.verification.status):'Not submitted'}
    {p.verification&&<><p>{p.verification.organizationName} · {human(p.verification.organizationType)} · Evidence reference: {p.verification.evidenceReference}{p.verification.expiresAt?' · Expires '+new Date(p.verification.expiresAt).toLocaleDateString():''}</p>{p.verification.contactName&&<p>Authorized contact: {p.verification.contactName} · {p.verification.contactEmail}</p>}{!!p.verification.additionalEvidenceReferences?.length&&<p>Additional evidence references: {p.verification.additionalEvidenceReferences.join(', ')}</p>}</>}
    {!!p.history?.length&&<details><summary>Previous evidence reviews</summary><ul>{p.history.map((v,i)=><li key={i}>{human(v.status)} · {v.reviewReference||v.evidenceReference}{v.reviewedAt?' · '+new Date(v.reviewedAt).toLocaleString():''}</li>)}</ul></details>}
    {Object.entries(p.stockQuality||{}).map(([category,q])=><div key={category}><h3>{human(category)} · declared batch {q.batchId}</h3><p>Source reference: {q.sourceReference} · {q.condition} packaging · Earliest expiry: {q.expiryAt?new Date(q.expiryAt).toLocaleDateString():'Not applicable'}</p><p>On hand: {q.onHand} · Reserved: {q.reservedQuantity} · Recorded pickup: {q.pickedUpQuantity} · Remaining declared safe: {q.remainingSafeQuantity} · Eligible now: {q.eligibleQuantity??'Legacy mode'}</p><details><summary>Recent stock declarations and pickups</summary><ul>{q.history.map((entry,i)=><li key={i}>{new Date(entry.recordedAt).toLocaleString()} · {human(entry.event)} · {entry.batchId} · safe {entry.safeQuantity}{entry.pickedUpQuantity?' · picked up '+entry.pickedUpQuantity:''}</li>)}</ul></details></div>)}
    {Object.entries(p.stockHistory||{}).filter(([category])=>!p.stockQuality?.[category]).map(([category,history])=><details key={category}><summary>{human(category)} · retired batch history</summary><ul>{history.map((entry,i)=><li key={i}>{new Date(entry.recordedAt).toLocaleString()} · {human(entry.event)} · {entry.batchId} · safe {entry.safeQuantity}</li>)}</ul></details>)}
    {admin&&p.verification&&p.verification.status!=='suspended'&&<Form act={act} action="pilot.provider.review" busy={busy} label="Record coordinator review" payload={f=>({providerId:p.providerId,decision:str(f,'decision'),reviewReference:str(f,'reference'),evidenceReviewed:f.has('reviewed'),expiresAt:asDate(str(f,'expiry'))})}>
     <Field label="Review decision"><Choices name="decision" values={p.verification.status==='pending'?['approved','rejected','suspended']:['suspended']}/></Field>
     <Field label="Independent review reference"><Ref/></Field>
     <Field label="Approval expiry (required for approval)"><input type="date" name="expiry"/></Field>
     <Field label="Evidence confirmation"><input name="reviewed" type="checkbox"/> Evidence actually reviewed by coordinator</Field>
    </Form>}
   </div>)}
   {role==='provider'&&entityId&&ownProvider?.verification?.status!=='pending'&&<Form act={act} action="pilot.provider.submit" busy={busy} label="Submit verification evidence reference" payload={f=>({providerId:entityId,organizationName:str(f,'name'),organizationType:str(f,'type'),contactName:str(f,'contactName'),contactEmail:str(f,'contactEmail'),evidenceReference:str(f,'reference'),additionalEvidenceReferences:str(f,'additional').split(',').map(v=>v.trim()).filter(Boolean)})}>
     <Field label="Organization name"><input name="name" required maxLength={100}/></Field>
     <Field label="Organization type"><Choices name="type" values={organizationTypes}/></Field>
     <Field label="Authorized organization contact name"><input name="contactName" required maxLength={100} autoComplete="name"/></Field>
     <Field label="Authorized contact professional email (private to coordinator and provider)"><input type="email" name="contactEmail" required maxLength={254} autoComplete="email"/></Field>
     <Field label="Evidence reference (no identity numbers or raw documents)"><Ref/></Field>
     <Field label="Up to four additional internal references (comma separated, optional)"><input name="additional" maxLength={323}/></Field>
   </Form>}
  </Section>}
  {admin&&<Section title="Assisted intake authorization" description="Authorize members to help recipients submit a minimal intake. Workers cannot issue receipt codes or claim their own intake.">
   <Form act={act} action="pilot.worker.authorize" busy={busy} label="Save member permission" payload={f=>({memberId:str(f,'member'),authorized:str(f,'decision')==='authorize'})}>
    <Field label="Eligible worker"><select name="member" required><option value="">Select…</option>{members.filter(m=>['citizen','observer','provider'].includes(m.role)).map(m=><option key={m.id} value={m.id}>{m.displayName||m.name||m.id} ({m.role}){d.workers?.includes(m.id)?' — authorized':''}</option>)}</select></Field>
    <Field label="Permission"><Choices name="decision" values={['authorize','revoke']}/></Field>
   </Form>
  </Section>}
  {d.workerAuthorized&&<Section title="Assisted intake desk" description="Record only the item, quantity and approved hub. A private one-time reference is provided for the actual signed-in recipient. Intake does not dispatch aid until recipient claim.">
    <Form act={act} action="pilot.intake.create" busy={busy||hubs.length===0} label="Create pending intake" payload={f=>({hubId:str(f,'hub'),category:str(f,'category'),quantity:Number(f.get('quantity')),submissionReference:str(f,'reference'),neededBy:asDate(str(f,'deadline'))})}>
      <Field label="Approved hub"><select name="hub" required><option value="">Select…</option>{hubs.map(h=><option key={h.id} value={h.id}>{h.name} · {h.zone}</option>)}</select></Field>
      <Field label="Item"><Choices name="category" values={categories}/></Field>
      <Field label="Quantity"><input type="number" name="quantity" min={1} max={1000} required/></Field>
      <Field label="Unique intake reference"><Ref/></Field>
      <Field label="Needed by (optional)"><input name="deadline" type="datetime-local"/></Field>
    </Form>
  </Section>}
  {d.intakes.length>0&&<Section title="Assisted intake records">
    {d.intakes.map(i=><div key={i.id} className="card-body"><strong>{i.submissionReference}</strong> · {i.quantity} {i.category} · {human(i.status)} {i.status==='pending-recipient'&&<button className="button secondary" disabled={busy} type="button" onClick={()=>void act('pilot.intake.cancel',{intakeId:i.id})}>Cancel intake</button>}</div>)}
  </Section>}
  {role==='citizen'&&!d.workerAuthorized&&<Section title="Claim an assisted request" description="Enter the private reference provided by the intake worker. This is not a receipt code. Only you can verify receipt after genuine pickup.">
   <Form act={act} action="pilot.intake.claim" busy={busy} label="Claim my request" payload={f=>({claimReference:str(f,'reference')})}>
    <Field label="Private claim reference"><input required name="reference" minLength={72} maxLength={72} autoComplete="off" spellCheck={false}/></Field>
   </Form>
  </Section>}
 </div>;
}
