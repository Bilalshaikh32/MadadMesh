// Opt-in smoke test. Real Gemini API; sends only fictional demo text.
// Requires GEMINI_API_KEY configured privately; never prints credentials.
import assert from 'node:assert/strict';
import {parseGeminiIntake} from '../gemini-handler.js';
if(!process.env.GEMINI_API_KEY){console.error('Set GEMINI_API_KEY privately first.');process.exit(2)}
try {
 const parsed=await parseGeminiIntake('Lyari mein 30 ration packs chahiye 04:30 tak');
 assert.equal(parsed.source,'gemini');
 assert.equal(parsed.category,'Ration packs');
 assert.equal(parsed.quantity,30);
 assert.equal(parsed.zone,'Lyari');
 assert.equal(parsed.deadline,'04:30');
 assert.equal(parsed.needsClarification,false);
 console.log('PASS: real Gemini response parsed and validated (30 packs, Lyari, 04:30).');
} catch(err) {
 console.error('FAIL: Gemini request or structured validation failed. Check the private server configuration, network access and free-tier quota.');
 process.exitCode=1;
}
