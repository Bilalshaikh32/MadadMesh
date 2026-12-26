import {parseLocalIntake} from './intake.js';
import {parseGeminiIntake,DEFAULT_GEMINI_MODEL} from './gemini-handler.js';
import {prepareGeminiPreview,restrictedGeminiConfigured} from './intake-privacy.js';
export const MAX_INTAKE_BYTES=2048;
export const MAX_RESTRICTED_INTAKE_BYTES=4096;
export function intakeStatus(env,allowGemini=false){const configured=allowGemini&&restrictedGeminiConfigured(env);return {geminiConfigured:configured,model:configured?(env.GEMINI_MODEL||DEFAULT_GEMINI_MODEL):null,mode:configured?'restricted-opt-in-gemini':'local',apiVersion:2};}
export function validateIntakeRequest(value){return value&&typeof value==='object'&&!Array.isArray(value)&&typeof value.text==='string'&&value.text.trim()&&value.text.length<=400;}
export async function resolveIntake(text,{env={},fetcher=globalThis.fetch,allowGemini=false,approvedPreview,offerPreview=false,localNotice}={}){
 const local=parseLocalIntake(text),safe=prepareGeminiPreview(text);
 if(allowGemini&&restrictedGeminiConfigured(env)&&safe?.canImprove&&approvedPreview===safe.preview){
  try{return await parseGeminiIntake(text,env,fetcher,{approvedPreview})}catch{return {...local,notice:'Gemini unavailable or returned invalid fields; used local rules. Review manually.'};}
 }
 return {...local,...(offerPreview&&restrictedGeminiConfigured(env)&&safe?.canImprove?{geminiPreview:safe.preview}:{}),...(localNotice?{notice:localNotice}:{})};
}
