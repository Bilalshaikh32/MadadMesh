// Transactional email transport. Never use browser-visible credentials or personal mailbox APIs.
// Brevo confirms API acceptance, not inbox delivery.
export function createTransactionalMailer(env={},fetcher=globalThis.fetch){
 const key=env.BREVO_API_KEY,from=env.BREVO_FROM_EMAIL,name=env.BREVO_FROM_NAME||'MadadMesh';
 if(typeof key!=='string'||key.length<12||typeof from!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from))return null;
 return async ({to,subject,text,idempotencyKey})=>{
  if(typeof to!=='string'||to.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)||typeof subject!=='string'||subject.length>150||typeof text!=='string'||text.length>4000||!idempotencyKey)throw Error('Invalid mail request');
  const response=await fetcher('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json','api-key':key},body:JSON.stringify({sender:{name,email:from},to:[{email:to}],subject,textContent:text,headers:{IdempotencyKey:String(idempotencyKey).slice(0,128)}}),signal:AbortSignal.timeout(6000)});
  if(!response.ok)throw Error('Transactional provider rejected request');
  const result=await response.json();if(typeof result.messageId!=='string'||!result.messageId)throw Error('Provider did not return acceptance');
  return {accepted:true,messageId:result.messageId};
 }
}
export function mailPublicOrigin(env){
 try{const u=new URL(env.APP_AUTH_PUBLIC_ORIGIN);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)return null;return u.origin}catch{return null}
}
