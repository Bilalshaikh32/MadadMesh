// Gemini server adapter. Never import this module from browser code.
import {intakeEvidence, validateIntake} from './intake.js';
export const DEFAULT_GEMINI_MODEL='gemini-3.8-flash';
const fields={
 category:{type:['string','null']},
 quantity:{type:['integer','null']},
 zone:{type:['string','null']},
 deadline:{type:['string','null']}
};
const schema={type:'object',properties:fields,required:Object.keys(fields)};
export async function parseGeminiIntake(text,env=process.env,fetcher=globalThis.fetch){
 if(!env.GEMINI_API_KEY)throw new Error('Gemini is not configured.');
 if(typeof text!=='string'||!text.trim()||text.length>400)throw new Error('Request description must be 1–400 characters.');
 const model=env.GEMINI_MODEL||DEFAULT_GEMINI_MODEL;
 if(!/^gemini-[a-z0-9.-]+$/i.test(model))throw new Error('Invalid Gemini model.');
 // Only the four normalized, bounded fields are sent. Raw text, names, addresses,
 // phone/identity numbers, descriptions and free-form model instructions never leave.
 const evidence=intakeEvidence(text);
 const local=validateIntake(evidence,'local');
 const safe={category:local.category,quantity:local.quantity,zone:local.zone,deadline:local.deadline};
 const prompt='Check the following minimized structured local evidence for a supported essential aid request. Categories: Ration packs, Bottled water, Hygiene kits, Blankets, School kits. Return only the explicitly provided category, integer quantity, supported zone and HH:MM deadline unchanged, or null if uncertain. Never infer any missing value, describe an individual, or decide eligibility. Evidence: '+JSON.stringify(safe);
 const timeout=Math.min(25000,Math.max(1000,Number(env.GEMINI_TIMEOUT_MS)||25000));
 const response=await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,{
  method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':env.GEMINI_API_KEY},
  body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{responseMimeType:'application/json',responseJsonSchema:schema,thinkingConfig:{thinkingLevel:'LOW'}}}),
  signal:AbortSignal.timeout(timeout)
 });
 if(!response.ok)throw new Error('Gemini service unavailable.');
 const data=await response.json();
 const output=(data.candidates?.[0]?.content?.parts||[]).filter(p=>!p.thought&&typeof p.text==='string').map(p=>p.text).join('');
 const candidate=JSON.parse(output);
 if(!candidate||Array.isArray(candidate)||typeof candidate!=='object')throw new Error('Invalid structured response.');
 const parsed=validateIntake(candidate,'gemini');
 // Every non-null model field must equal explicit local evidence; unknown,
 // unsupported, disputed or ambiguous values require human clarification.
 const conflicts=[];
 for(const f of Object.keys(fields)){
  if(evidence.ambiguousFields.includes(f)||safe[f]!==parsed[f]){if(safe[f]!==parsed[f])conflicts.push(f);parsed[f]=null;}
 }
 return {...validateIntake(parsed,'gemini'),ambiguousFields:[...new Set([...evidence.ambiguousFields,...conflicts])],notice:'Gemini checked only normalized local evidence. Review every field; no beneficiary text was sent.'};
}
