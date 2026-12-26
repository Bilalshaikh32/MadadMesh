// Phase 3 design-only reproductions. No real API calls or personal data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLocalIntake,redactPrivateDetails} from '../intake.js';
import {parseGeminiIntake} from '../gemini-handler.js';

for(const [text,expected] of [
 ['Lyari mein bees ration packs chahiye 04:30 tak',20],
 ['لیاری میں بیس راشن پیک 04:30 تک',20],
 ['Korangi mein pachaas blankets chahiye 16:00 tak',50],
 ['صدر میں دس پانی کی بوتلیں 17:00 تک',10],
])test('RED: recognize explicit number word: '+text,t=>{
 const x=parseLocalIntake(text);t.diagnostic(JSON.stringify({text,category:x.category,quantity:x.quantity,expected}));
 assert.equal(x.quantity,expected);
});

test('RED (design limitation): model cannot add correct missing quantity absent from normalized evidence',async t=>{
 const input='Lyari mein bees ration packs chahiye 04:30 tak';let outbound;
 const f=async(_url,options)=>{
  outbound=JSON.parse(options.body).contents[0].parts[0].text;
  return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify({category:'Ration packs',quantity:20,zone:'Lyari',deadline:'04:30'})}]}}]})};
 };
 const local=parseLocalIntake(input),result=await parseGeminiIntake(input,{GEMINI_API_KEY:'synthetic-test-only'},f);
 t.diagnostic(JSON.stringify({localQuantity:local.quantity,mockedCorrectQuantity:20,returnedQuantity:result.quantity,outboundIncludesOriginalWord:outbound.includes('bees'),ambiguousFields:result.ambiguousFields}));
 assert.equal(result.quantity,20);
});

test('RED (privacy limitation of regex-only redaction, NOT outbound exposure in current adapter)',t=>{
 const fixture='Fictional Person Alpha, house 42 Example Lane, confidential health note, Lyari 20 ration packs; contact@example.test';
 const redacted=redactPrivateDetails(fixture);
 // This is not an anonymizer. Synthetic name/address/health details still remain.
 t.diagnostic(JSON.stringify({obviousEmailRemoved:!redacted.includes('contact@example.test'),nameRemains:redacted.includes('Fictional Person Alpha'),addressRemains:redacted.includes('house 42 Example Lane'),healthNoteRemains:redacted.includes('confidential health note')}));
 assert.equal(redacted.includes('Fictional Person Alpha')||redacted.includes('house 42 Example Lane')||redacted.includes('confidential health note'),false);
});
