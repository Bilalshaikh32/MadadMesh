import {useEffect,useRef,useState} from 'react';
import {MapPin,Navigation,LocateFixed,ShieldCheck,Clock,CheckCircle2,Truck,ExternalLink,StopCircle,AlertCircle,RefreshCw} from 'lucide-react';
import './tracking.css';
type Fix={lat:number;lon:number;accuracyM:number;capturedAt:string;receivedAt:string;expiresAt:string};
type Handoff={allocationId:string;quantity:number;category:string;providerName:string;confirmedAt:string|null;canConfirm:boolean};
type IncidentAllocation={allocationId:string;quantity:number;category:string;providerName:string;collected:boolean;returnConfirmed:number;canConfirmReturn:boolean;outcome:{allocationId:string;returned:number;lost:number;collected:number}|null};
type Incident={status:'open'|'resolved';reportedAt:string;resolvedAt:string|null;reason?:string;canReconcile:boolean;allocations:IncidentAllocation[]};
type MissionTrack={canIssueReceipt?:boolean;receiptVerifiedQty?:number;receiptVerifiedAt?:string|null;partialResolvedAt?:string|null;incident?:Incident|null;canReportIncident?:boolean;handoffRequired?:boolean;locationAuthorized?:boolean;id:string;status:string;zone:string|null;category:string|null;quantity:number|null;publicHub?:string;createdAt?:string;acceptedAt:string|null;pickedUpAt:string|null;deliveredAt:string|null;cancelledAt:string|null;location:Fix|null;sharing?:boolean;canShare:boolean;handoffs:Handoff[];confirmedHandoffs:number;totalHandoffs:number};
type Tracking={missions:MissionTrack[];access:'aggregate'|'progress'|'mission';aggregate:{activeMissions:number;currentlySharing:number;pickedUp:number;verifiedDelivered:number}|null};
type Act=(action:string,payload:Record<string,unknown>)=>Promise<boolean>;
type Props={w:{id:string;member:{role:string};tracking?:Tracking};act:Act;busy:boolean;refresh?:()=>Promise<unknown>};
const format=(v?:string|null)=>v?new Date(v).toLocaleString():'Awaiting event';
const label=(v:string)=>v.replace(/-/g,' ');
const pointURL=(fix:Fix)=>'https://www.openstreetmap.org/?mlat='+encodeURIComponent(fix.lat)+'&mlon='+encodeURIComponent(fix.lon)+'#map=16/'+fix.lat+'/'+fix.lon;
const embedURL=(fix:Fix)=>{
 const d=.018;
 const bbox=[Math.max(-180,fix.lon-d),Math.max(-85,fix.lat-d),Math.min(180,fix.lon+d),Math.min(85,fix.lat+d)].join(',');
 return 'https://www.openstreetmap.org/export/embed.html?'+new URLSearchParams({bbox,layer:'mapnik',marker:fix.lat+','+fix.lon});
};
function LocationCard({fix,now}:{fix:Fix|null;now:number}){
 const [mapSnapshot,setMapSnapshot]=useState<Fix|null>(null);
 const fresh=fix&&Date.parse(fix.expiresAt)>now;
 const current=fresh?fix:null;
 const recentMap=mapSnapshot&&Date.parse(mapSnapshot.expiresAt)>now?mapSnapshot:null;
 useEffect(()=>{if(!current||(mapSnapshot&&Date.parse(mapSnapshot.expiresAt)<=now))setMapSnapshot(null)},[current,mapSnapshot,now]);
 if(!current)return <div className="track-empty"><LocateFixed size={22}/><div><strong>No current rider location</strong><p>Waiting for the assigned rider to share a recent device GPS fix. Stale locations are hidden.</p></div></div>;
 return <div className="track-location"><div className="track-location-head"><span className="track-live"><span/> Rider GPS available</span><span>±{Math.ceil(current.accuracyM)} m accuracy</span></div><div className="track-coordinate"><MapPin size={25}/><div><strong>{current.lat.toFixed(5)}°, {current.lon.toFixed(5)}°</strong><p>Device captured {format(current.capturedAt)} · Received {format(current.receivedAt)}</p></div></div><p className="track-note">Device-reported point, not independently verified presence. This is visible only to authorized participants of the mission.</p>
 <div className="track-actions"><button className="button secondary" onClick={()=>setMapSnapshot(current)}><MapPin size={16}/> {recentMap?'Refresh map at latest point':'Show street map'}</button><a className="button secondary" target="_blank" rel="noreferrer noopener" href={pointURL(current)}><ExternalLink size={16}/> OpenStreetMap</a>{recentMap&&<button className="button secondary" onClick={()=>setMapSnapshot(null)}>Close map</button>}</div><p className="track-note">Showing or opening the map sends this location point to OpenStreetMap. No map request is made until you choose it.</p>
 {recentMap&&<><iframe className="track-map" title="Rider GPS point on OpenStreetMap" src={embedURL(recentMap)} referrerPolicy="no-referrer" loading="lazy"/><p className="track-note">Map snapshot from {format(recentMap.capturedAt)}. Use refresh map to show a newer fix. © OpenStreetMap contributors.</p></>}
 </div>;
}
function RiderControls({mission,act,busy,workspaceId,refresh}:{mission:MissionTrack;act:Act;busy:boolean;workspaceId:string;refresh?:()=>Promise<unknown>}){
 const [sharing,setSharing]=useState(false),[message,setMessage]=useState(''),[inFlight,setInFlight]=useState(false),[consent,setConsent]=useState(false);
 const current=useRef({mission,act,busy,refresh,workspaceId});current.current={mission,act,busy,refresh,workspaceId};
 const active=useRef(false),generation=useRef(0),timer=useRef<number|null>(null),sending=useRef(false);
 const clear=()=>{active.current=false;generation.current++;if(timer.current!==null){window.clearInterval(timer.current);timer.current=null}};
 useEffect(()=>()=>{clear()},[workspaceId,mission.id]);
 useEffect(()=>{if(!mission.canShare&&active.current){clear();setSharing(false);setConsent(false)}},[mission.canShare]);
 async function sample(){
   if(!active.current||sending.current||current.current.busy||document.hidden||!current.current.mission.canShare)return;
   const token=generation.current;
   sending.current=true;setInFlight(true);
   try{
     if(!navigator.geolocation)throw new Error('Geolocation is not available in this browser.');
     const position=await new Promise<GeolocationPosition>((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,maximumAge:0,timeout:15_000}));
     if(!active.current||token!==generation.current||!current.current.mission.canShare||document.hidden)return;
     const {latitude,longitude,accuracy}=position.coords;
     if(!Number.isFinite(accuracy)||accuracy>2000){setMessage('GPS accuracy is too low. Move to an open area and try again.');return}
     const ok=await current.current.act('tracking.location',{missionId:current.current.mission.id,consent:true,lat:latitude,lon:longitude,accuracyM:accuracy,capturedAt:new Date(position.timestamp).toISOString()});
     if(active.current&&token===generation.current)setMessage(ok?'Location saved. Next update will be attempted in 30 seconds while this panel is open.':'Location was not saved. The next cycle will retry.');
   }catch(e){if(active.current&&token===generation.current){const code=typeof e==='object'&&e!==null&&'code'in e?Number(e.code):0;setMessage(code===1?'Browser permission denied. Enable location access and start again.':code===2?'GPS signal unavailable. Try again in an open area.':code===3?'GPS fix timed out; next cycle will retry.':e instanceof Error?e.message:'GPS unavailable.');if(code===1){clear();setSharing(false);setConsent(false)}}}
   finally{sending.current=false;if(token===generation.current)setInFlight(false)}
 }
 function start(){
   if(!consent||!mission.canShare||active.current)return;
   if(!window.isSecureContext||!navigator.geolocation){setMessage('Open MadadMesh directly in a secure HTTPS browser tab with location support.');return}
   active.current=true;generation.current++;setSharing(true);setMessage('Requesting your current location…');void sample();
   timer.current=window.setInterval(()=>void sample(),30_000);
 }
 async function stop(){
   clear();setSharing(false);setConsent(false);setInFlight(false);setMessage('GPS sampling stopped.');
   if(!current.current.busy){const ok=await current.current.act('tracking.stop',{missionId:current.current.mission.id});setMessage(ok?'Location sharing stopped and the saved point cleared.':'GPS sampling stopped; any last saved point is hidden within 90 seconds of capture.');}
   else setMessage('GPS sampling stopped; any last saved point is hidden within 90 seconds of capture.');
 }
 return <div className="track-controls"><h4><Navigation size={17}/> Rider location sharing</h4><p>Share only while carrying out this mission. Current GPS is saved, not a route history. Updates pause while the tab is hidden and stop when you leave this panel, end the mission, or press stop. A point expires from other views 90 seconds after capture and is removed on the next saved action. Expiration is not an independent background purge.</p>
 {!sharing&&<label className="track-consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I consent to sharing my device’s current GPS with this mission’s coordinator, recipient and allocated provider(s) until their handoff is confirmed.</label>}
 <div className="track-actions">{sharing?<button type="button" className="button danger" onClick={()=>void stop()}><StopCircle size={17}/> Stop and clear sharing</button>:<button type="button" className="button primary" onClick={start} disabled={busy||!consent}><LocateFixed size={17}/> Start GPS sharing</button>}{!sharing&&mission.sharing&&<button type="button" className="button secondary" disabled={busy} onClick={()=>void stop()}>Clear saved location</button>}{sharing&&<button className="button secondary" disabled={busy||inFlight} onClick={()=>void sample()}><RefreshCw size={16}/> Update point</button>}</div>
 {(message||inFlight)&&<p role="status" className="track-note">{inFlight?'Requesting a fresh GPS fix…':message}</p>}</div>;
}
function MissionTimeline({m}:{m:MissionTrack}){
 return <div className="track-timeline">{[{label:'Dispatched',time:m.createdAt},{label:'Rider accepted',time:m.acceptedAt},{label:'Rider recorded pickup',time:m.pickedUpAt},{label:m.status==='cancelled'?'Cancelled':m.receiptVerifiedQty&&m.receiptVerifiedQty>0&&m.status!=='delivered'?'Partial receipt verified':'Recipient code verified',time:m.cancelledAt||m.deliveredAt||m.receiptVerifiedAt}].map(x=><div key={x.label} className={'track-step '+(x.time?'complete':'')}><span>{x.time?<CheckCircle2 size={18}/>:<Clock size={18}/>}</span><div><strong>{x.label}</strong><small>{format(x.time)}</small></div></div>)}</div>;
}
const incidentReasons=[['partial-receipt','Partial receipt; residual goods unresolved'],['recipient-unavailable','Recipient unavailable'],['rider-unavailable','Rider unavailable'],['unsafe-handoff','Unsafe handoff'],['goods-damaged-or-lost','Goods damaged or lost'],['handoff-dispute','Handoff dispute'],['other','Other operational issue']];
function IncidentPanel({m,act,busy}:{m:MissionTrack;act:Act;busy:boolean}){
 const [reason,setReason]=useState('recipient-unavailable');
 const [returnQty,setReturnQty]=useState<Record<string,string>>({});
 const [confirmed,setConfirmed]=useState(false);
 const incident=m.incident;
 if(!incident&&!m.canReportIncident)return null;
 if(!incident)return <div className="track-incident"><h4><AlertCircle size={18}/> Delivery exception</h4><p>If delivery cannot safely proceed, report an incident. This freezes normal pickup/receipt verification and does not mark goods delivered.</p><div className="track-actions"><label>Reason <select value={reason} onChange={e=>setReason(e.target.value)}>{incidentReasons.filter(([value])=>value!=='partial-receipt').map(([value,text])=><option key={value} value={value}>{text}</option>)}</select></label><button className="button danger" disabled={busy} onClick={()=>{if(window.confirm('Report this incident and pause normal mission operations?'))void act('mission.incident',{missionId:m.id,reason})}}>Report incident</button></div></div>;
 return <div className="track-incident"><h4><AlertCircle size={18}/> {incident.status==='open'?'Incident review open':'Incident reconciled'} <span className="tag neutral">{format(incident.status==='resolved'?incident.resolvedAt:incident.reportedAt)}</span></h4>{incident.reason&&<p>Reason: {incidentReasons.find(([value])=>value===incident.reason)?.[1]||label(incident.reason)}</p>}
 {incident.status==='open'?<><p>Normal pickup and receipt verification are paused. Physical returns require original-provider confirmation. Stock is not automatically restored.</p>
 {incident.allocations.map(a=><div className="track-handoff" key={a.allocationId}><div><strong>{a.quantity} {a.category} · {a.providerName}</strong><p>{a.collected?'Physical collection recorded':'No physical collection recorded'} · {a.returnConfirmed} returned / provider-confirmed</p></div>{a.canConfirmReturn&&<div className="track-return"><label>Actually returned<input type="number" min={1} max={a.quantity} value={returnQty[a.allocationId]??''} onChange={e=>setReturnQty(v=>({...v,[a.allocationId]:e.target.value}))}/></label><button className="button secondary" disabled={busy||!Number.isInteger(Number(returnQty[a.allocationId]))||Number(returnQty[a.allocationId])<1||Number(returnQty[a.allocationId])>a.quantity} onClick={()=>{if(window.confirm('Confirm this quantity was physically returned to your care?'))void act('mission.confirmReturn',{missionId:m.id,allocationId:a.allocationId,quantity:Number(returnQty[a.allocationId]),confirmed:true})}}>Confirm physical return</button></div>}</div>)}
 {incident.canReconcile&&<div className="track-reconcile"><h4>Coordinator reconciliation</h4><p>Review actual quantities with each provider. The outstanding collected balance is recorded as lost/unreturned, never as delivered. Previously receipt-verified units remain recorded. Remaining request units reopen for fresh matching; provider inventory requires physical recount.</p>{incident.allocations.map(a=><p key={a.allocationId}><strong>{a.providerName} · {a.category}:</strong> {a.collected?a.quantity:0} collected, {a.returnConfirmed} attested returned, {a.collected?a.quantity-a.returnConfirmed:0} lost/unreturned.</p>)}<label className="track-consent"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I have reviewed actual returned and lost quantities, and authorize incident resolution without claiming delivery.</label><button className="button danger" disabled={busy||!confirmed} onClick={()=>void act('mission.reconcile',{missionId:m.id,confirmed:true,outcomes:incident.allocations.map(a=>({allocationId:a.allocationId,returned:a.returnConfirmed,lost:a.collected?a.quantity-a.returnConfirmed:0}))})}>Reconcile recorded outcomes</button></div>}</>:<><p>Incident resolved without claiming unverified goods delivered. Inventory must be physically recounted before rematching.</p>{incident.allocations.map(a=>a.outcome&&<p key={a.allocationId}>{a.providerName}: {a.outcome.returned} returned, {a.outcome.lost} lost/unreturned.</p>)}</>}
 </div>;
}
function QuantityReceiptPanel({m,act,busy}:{m:MissionTrack;act:Act;busy:boolean}){
 const [received,setReceived]=useState<Record<string,string>>({});
 const [confirmed,setConfirmed]=useState(false);
 if(!m.canIssueReceipt||!m.handoffs.length)return null;
 const quantities=m.handoffs.map(h=>({allocationId:h.allocationId,quantity:Number(received[h.allocationId])}));
 const total=quantities.reduce((n,x)=>n+x.quantity,0);
 const valid=quantities.every((x,i)=>received[x.allocationId]?.trim()&&Number.isInteger(x.quantity)&&x.quantity>=0&&x.quantity<=m.handoffs[i].quantity)&&total>0;
 return <div className="track-controls"><h4><ShieldCheck size={18}/> Confirm actual received quantities</h4><p>Only enter units physically received and whose provider allocation you can identify. Enter zero for an allocation not received. If you cannot identify the source, ask your coordinator to review the discrepancy; do not guess. Your receipt code will authorize exactly these quantities, not the entire mission.</p>{m.handoffs.map(h=><div className="track-handoff" key={h.allocationId}><div><strong>{h.providerName} · {h.category}</strong><p>{h.quantity} units collected by rider</p></div><label className="track-return">Received units<input type="number" required min={0} max={h.quantity} value={received[h.allocationId]??''} onChange={e=>setReceived(v=>({...v,[h.allocationId]:e.target.value}))}/></label></div>)}<p><strong>{Number.isFinite(total)?total:0} units selected for receipt verification.</strong> Unreceived goods require an incident review before rematching.</p><label className="track-consent"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I physically received these exact quantities.</label><button className="button primary" disabled={busy||!confirmed||!valid} onClick={()=>void act('delivery.issueCode',{missionId:m.id,receiptQuantities:quantities})}>Issue quantity-bound receipt code</button></div>;
}
export default function TrackingView({w,act,busy,refresh}:Props){
 const tracking=w.tracking;
 const [now,setNow]=useState(Date.now());
 useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),5000);return()=>window.clearInterval(timer)},[]);
 if(!tracking)return null;
 if(tracking.access==='aggregate'){
  const a=tracking.aggregate;
  return <section className="card track-section"><header className="card-head"><div><h2>Delivery oversight</h2><p>Observer access is aggregate only: no personal records, coordinates or tracking links.</p></div></header><div className="card-body"><div className="track-metrics">{a&&[['Active missions',a.activeMissions],['Current GPS sharing',a.currentlySharing],['Picked up',a.pickedUp],['Receipt verified',a.verifiedDelivered]].map(([name,value])=><div key={name}><span>{name}</span><strong>{value}</strong></div>)}</div></div></section>;
 }
 return <section className="card track-section"><header className="card-head"><div><h2><Navigation size={22}/> Mission tracking & handoff verification</h2><p>{tracking.access==='progress'?'Your funded mission progress only. Precise rider location and participant details are private.':'Current mission records only. GPS is optional and never substitutes physical handoff or recipient verification.'}</p></div>{refresh&&<button className="button secondary" disabled={busy} onClick={()=>void refresh()}><RefreshCw size={16}/> Refresh</button>}</header><div className="card-body">{tracking.missions.length===0?<div className="track-empty"><Truck size={25}/><div><strong>No authorized missions yet</strong><p>Dispatch and join a real mission to see live status here. No sample routes or fabricated location.</p></div></div>:tracking.missions.map(m=><article className="track-mission" key={m.id}><div className="track-mission-head"><div><strong>{m.quantity??''} {m.category??'Essential delivery'}</strong><p><MapPin size={15}/> {m.zone||'Assigned zone'}{m.publicHub?' · '+m.publicHub:''}</p></div><span className="tag neutral">{label(m.status)}</span></div>
 <MissionTimeline m={m}/>
 {m.canShare&&<RiderControls key={w.id+'/'+m.id} workspaceId={w.id} mission={m} act={act} busy={busy} refresh={refresh}/>}
 {tracking.access!=='progress'&&m.locationAuthorized!==false&&m.incident?.status!=='open'&&['accepted','picked-up'].includes(m.status)&&<LocationCard fix={m.location} now={now}/>}
 {m.locationAuthorized===false&&tracking.access!=='progress'&&m.incident?.status!=='open'&&['accepted','picked-up'].includes(m.status)&&<p className="track-note">Precise rider location is no longer authorized after your provider handoff.</p>}
 <div className="track-attest"><h4><ShieldCheck size={18}/> Provider handoff attestations <span>{m.confirmedHandoffs}/{m.totalHandoffs}</span></h4><p>{m.handoffRequired?'All allocated providers must attest their physical handoff before pickup.':'Legacy mission: handoff attestations may be absent; no confirmation is inferred.'} Provider attestations are distinct from recipient code verification.</p>{m.handoffs.map(h=><div className="track-handoff" key={h.allocationId}><div><strong>{h.quantity} {h.category} · {h.providerName}</strong><p>{h.confirmedAt?'Provider confirmed '+format(h.confirmedAt):'Provider confirmation not recorded'}</p></div>{h.canConfirm&&<button className="button secondary" disabled={busy} onClick={()=>{if(window.confirm('Confirm that you physically handed these supplies to the assigned rider?'))void act('tracking.providerConfirm',{missionId:m.id,allocationId:h.allocationId,confirmed:true})}}>Confirm handoff</button>}</div>)}</div>
 <QuantityReceiptPanel key={w.id+'/'+m.id+'/receipt'} m={m} act={act} busy={busy}/>
 <IncidentPanel key={w.id+'/'+m.id} m={m} act={act} busy={busy}/>
 {(m.receiptVerifiedQty||0)>0&&m.status!=='delivered'&&<div className="track-terminal"><CheckCircle2 size={18}/> {m.receiptVerifiedQty} units verified by recipient. Remaining goods are not marked delivered.</div>}{m.status==='partially-delivered'&&<div className="track-terminal"><AlertCircle size={18}/> Partial receipt retained; residual incident reconciled. GPS is no longer shared.</div>}
 {m.status==='delivered'&&<div className="track-terminal"><CheckCircle2 size={18}/> Recipient verification recorded. GPS is no longer shared.</div>}{m.status==='cancelled'&&<div className="track-terminal"><AlertCircle size={18}/> {m.incident?.status==='resolved'?'Incident reconciled; this is not a verified delivery.':'Mission cancelled.'} GPS is no longer shared.</div>}</article>)}</div></section>;
}
