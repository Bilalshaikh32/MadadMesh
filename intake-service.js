import {parseLocalIntake} from './intake.js';
import {parseGeminiIntake,DEFAULT_GEMINI_MODEL} from './gemini-handler.js';
export const MAX_INTAKE_BYTES=2048;
export function intakeStatus(env,allowGemini=true){const configured=allowGemini&&!!env.GEMINI_API_KEY;return {geminiConfigured:configured,model:env.GEMINI_MODEL||DEFAULT_GEMINI_MODEL,mode:configured?'gemini-with-local-fallback':'local',apiVersion:1};}
export function validateIntakeRequest(value){return value&&typeof value==='object'&&!Array.isArray(value)&&typeof value.text==='string'&&value.text.trim()&&value.text.length<=400;}
export async function resolveIntake(text,{env={},fetcher=globalThis.fetch,allowGemini=true,localNotice}={}){
 if(allowGemini&&env.GEMINI_API_KEY){try{return await parseGeminiIntake(text,env,fetcher)}catch{return {...parseLocalIntake(text),notice:'Gemini unavailable; used local rules.'}}}
 return {...parseLocalIntake(text),...(localNotice?{notice:localNotice}:{})};
}
