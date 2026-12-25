// Guest contribution intentions are never credited as completed donations.
// This module stores only voluntarily provided email, purpose and integer PKR amounts.
import {NetworkError,liveImpact} from './network-engine.js';
export const DONATION_PURPOSES=['ration packs','bottled water','hygiene kits','blankets','school kits','delivery fees','general operations'];
function donationError(status,message){throw new NetworkError(status,message)}
const donationOpen=s=>s.onboarding?.registrationOpen===true;
export function donationPublic(s){
 if(!donationOpen(s))return null;
 const i=liveImpact(s);
 return {id:s.id,name:s.name,impact:{requests:i.requests,verifiedDeliveries:i.verifiedDeliveries,categories:i.categories.map(c=>({category:c.category,delivered:c.delivered}))},paymentProcessing:false};
}
export function donationPrune(s,now=Date.now()){
 if(Array.isArray(s.donationIntents))s.donationIntents=s.donationIntents.filter(d=>now-Date.parse(d.createdAt)<30*86400000);
}
// New guests send an opaque random UUID per intended submission. Keep only its
// hash and a keyed proof of the payload; never store a second copy of contact
// details or an unsalted contact digest. Legacy clients without a key still work.
const donationUUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const donationHex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const donationEncoder=new TextEncoder();
async function donationKeyHash(key){return donationHex(await crypto.subtle.digest('SHA-256',donationEncoder.encode(key)))}
async function donationPayloadProof(key,allocations,contact){
 const secret=await crypto.subtle.importKey('raw',donationEncoder.encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const canonical=JSON.stringify({allocations:[...allocations].sort((a,b)=>DONATION_PURPOSES.indexOf(a.category)-DONATION_PURPOSES.indexOf(b.category)),contact:contact||null,consent:true});
 return donationHex(await crypto.subtle.sign('HMAC',secret,donationEncoder.encode(canonical)));
}
export async function donationCreate(s,input,now=Date.now()){
 const hasKey=input?.submissionId!==undefined;
 if(hasKey&&(typeof input.submissionId!=='string'||!donationUUID.test(input.submissionId)))donationError(donationOpen(s)?400:404,donationOpen(s)?'Submission ID must be an opaque UUIDv4.':'This network is not accepting public contribution intentions.');
 const key=hasKey?input.submissionId.toLowerCase():null;
 const submissionHash=key?await donationKeyHash(key):null;
 // The original receipt remains recoverable by the same key during the existing
 // 30-day retention window, even if new public contributions have since closed.
 const prior=submissionHash?(s.donationIntents||[]).find(d=>d.submissionHash===submissionHash&&now-Date.parse(d.createdAt)<30*86400000):null;
 if(!prior&&!donationOpen(s))donationError(404,'This network is not accepting public contribution intentions.');
 if(input?.consent!==true)donationError(400,'Confirm that this is a voluntary intention, not a payment.');
 if(!Array.isArray(input.allocations)||input.allocations.length===0||input.allocations.length>DONATION_PURPOSES.length)donationError(400,'Choose one or more supported purposes.');
 const seen=new Set();let total=0;
 const allocations=input.allocations.map(a=>{
  if(!a||!DONATION_PURPOSES.includes(a.category)||seen.has(a.category)||!Number.isInteger(a.amountPkr)||a.amountPkr<1||a.amountPkr>1000000)donationError(400,'Use unique supported purposes and positive whole PKR amounts.');
  seen.add(a.category);total+=a.amountPkr;return {category:a.category,amountPkr:a.amountPkr};
 });
 if(total>1000000)donationError(400,'The total intention cannot exceed PKR 1,000,000.');
 if(input.contact!==undefined&&input.contact!==null&&typeof input.contact!=='string')donationError(400,'Provide a valid email or leave contact blank.');
 const contact=typeof input.contact==='string'?input.contact.trim():'';
 if(contact&&(contact.length>120||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)))donationError(400,'Provide a valid email or leave contact blank.');
 const submissionProof=key?await donationPayloadProof(key,allocations,contact):null;
 if(prior){
  if(prior.submissionProof!==submissionProof)donationError(409,'Submission ID is already associated with different contribution details. Do not reuse it for a new intention.');
  return {id:prior.id,amountPkr:prior.amountPkr,status:'intent-recorded',paymentProcessing:false,replayed:true};
 }
 s.donationIntents??=[];
 // Keep records bounded and expire intent/contact and the replay proof together
 // after 30 days. Replays do not consume inbox capacity or the new-intent limit.
 donationPrune(s,now);
 if(s.donationIntents.length>=200)donationError(429,'The workspace intention inbox is full. Try again later.');
 if(s.donationIntents.filter(d=>now-Date.parse(d.createdAt)<60000).length>=8)donationError(429,'Please try again in a minute.');
 const d={id:crypto.randomUUID(),allocations,amountPkr:total,contact:contact||null,status:'intent-recorded',createdAt:new Date(now).toISOString(),...(key?{submissionHash,submissionProof}:{})};
 s.donationIntents.unshift(d);
 return {id:d.id,amountPkr:total,status:d.status,paymentProcessing:false,...(key?{replayed:false}:{})};
}
export function donationAdmin(s,uid){
 if(!s.members.some(m=>m.userId===uid&&m.role==='admin'))return [];
 const now=Date.now();return (s.donationIntents||[]).filter(d=>now-Date.parse(d.createdAt)<30*86400000).map(({submissionHash,submissionProof,...d})=>({...d}));
}
export function donationReview(s,uid,payload){
 const m=s.members.find(m=>m.userId===uid&&m.role==='admin');if(!m)donationError(403,'Only a coordinator may review guest intentions.');
 const d=(s.donationIntents||[]).find(d=>d.id===payload.id);if(!d)donationError(404,'Intention not found.');
 if(!['acknowledged','closed'].includes(payload.status))donationError(400,'Choose acknowledge or close. These are not payments.');
 if(d.status==='closed')donationError(409,'Intention is already closed.');
 d.status=payload.status;if(d.status==='closed')d.contact=null;
 s.events.unshift({id:crypto.randomUUID(),time:new Date().toISOString(),actorRole:'admin',actorMemberId:m.id,action:'donation.'+d.status,reference:d.id});if(s.events.length>500)s.events.length=500;
 return {id:d.id,status:d.status,paymentProcessing:false};
}
