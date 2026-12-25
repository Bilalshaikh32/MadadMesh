// Transactional email transport. Never use browser-visible credentials or personal mailbox APIs.
// Brevo confirms API acceptance, not inbox delivery.
export class MailTransportError extends Error {
 constructor(outcome){super(outcome==='definitive'?'Transactional message was rejected.':'Transactional delivery outcome is uncertain.');this.mailOutcome=outcome;}
}
export function mailOutcomeOf(error){return error?.mailOutcome==='definitive'?'definitive':'uncertain'}
export function createTransactionalMailer(env={},fetcher=globalThis.fetch){
 const key=env.BREVO_API_KEY,from=env.BREVO_FROM_EMAIL,name=env.BREVO_FROM_NAME||'MadadMesh';
 if(typeof key!=='string'||key.length<12||typeof from!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from))return null;
 return async ({to,subject,text,idempotencyKey})=>{
  if(typeof to!=='string'||to.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)||typeof subject!=='string'||subject.length>150||typeof text!=='string'||text.length>4000||!idempotencyKey)throw new MailTransportError('definitive');
  let response;try{response=await fetcher('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json','api-key':key},body:JSON.stringify({sender:{name,email:from},to:[{email:to}],subject,textContent:text,headers:{IdempotencyKey:String(idempotencyKey).slice(0,128)}}),signal:AbortSignal.timeout(6000)});}catch{throw new MailTransportError('uncertain')}
  let result;try{result=await response.json()}catch{throw new MailTransportError('uncertain')}
  if(!response.ok){
   // Duplicate means a prior attempt may have been accepted. Server faults and
   // request timeouts can occur after acceptance. Never claim rejection.
   if(result?.code==='duplicate_parameter'||response.status>=500||response.status===408||response.status===409)throw new MailTransportError('uncertain');
   if(response.status>=400&&response.status<500)throw new MailTransportError('definitive');
   throw new MailTransportError('uncertain');
  }
  if(typeof result?.messageId!=='string'||!result.messageId)throw new MailTransportError('uncertain');
  return {accepted:true,messageId:result.messageId};
 }
}
export function mailPublicOrigin(env){
 try{const u=new URL(env.APP_AUTH_PUBLIC_ORIGIN);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)return null;return u.origin}catch{return null}
}
