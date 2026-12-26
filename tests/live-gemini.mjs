// Explicit operator-only smoke test using a synthetic request. Never run as
// part of npm test or CI; may incur provider cost if authorized and enabled.
import assert from 'node:assert/strict';
import {parseGeminiIntake} from '../gemini-handler.js';
import {prepareGeminiPreview,restrictedGeminiConfigured} from '../intake-privacy.js';
if(!restrictedGeminiConfigured(process.env)||process.env.GEMINI_SMOKE_ENABLED!=='1'){
 console.error('Restricted paid-project and provider-terms gates plus GEMINI_SMOKE_ENABLED must be explicitly set for synthetic smoke.');process.exit(2);
}
try{
 const text='Lyari ration packs quantity 30 at 04:30';
 const parsed=await parseGeminiIntake(text,process.env,globalThis.fetch,{approvedPreview:prepareGeminiPreview(text).preview});
 assert.equal(parsed.source,'gemini');assert.equal(parsed.category,'Ration packs');assert.equal(parsed.quantity,30);assert.equal(parsed.zone,'Lyari');assert.equal(parsed.deadline,'04:30');
 console.log('PASS: synthetic Gemini response parsed and validated.');
}catch{console.error('FAIL: synthetic Gemini smoke failed; check approved paid-project configuration and provider availability.');process.exitCode=1;}
