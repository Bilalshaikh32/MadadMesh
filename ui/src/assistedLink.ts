// Bearer references belong in a fragment and a POST body, never an HTTP URL.
// Capture once before loading the lazy route, remove immediately from history.
export type AssistedLink={network:string;reference:string};
const networkPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const referencePattern=/^[-a-f0-9]{72}$/;
let initial:AssistedLink|null=null;
export function captureAssistedLink(){
 if(location.pathname.replace(/\/$/,'')!=='/assisted')return;
 const q=new URLSearchParams(location.search);
 const f=new URLSearchParams(location.hash.slice(1));
 const network=f.get('network')||'',reference=f.get('reference')||'';
 if(location.hash||q.has('reference')||q.has('claimReference')){
  // Query secrets may already have reached the server. Never adopt them.
  history.replaceState(null,'',location.pathname);
 }
 initial=f.getAll('network').length===1&&f.getAll('reference').length===1&&[...f.keys()].every(k=>k==='network'||k==='reference')&&!q.has('reference')&&!q.has('claimReference')&&networkPattern.test(network)&&referencePattern.test(reference)?{network,reference}:null;
}
export function peekAssistedLink(){return initial;}
export function forgetAssistedLink(){initial=null;}
export function assistedURL(network:string,reference:string){
 if(!networkPattern.test(network)||!referencePattern.test(reference))throw new Error('Invalid private reference.');
 return location.origin+'/assisted#'+new URLSearchParams({network,reference}).toString();
}
