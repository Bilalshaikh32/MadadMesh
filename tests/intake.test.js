import test from 'node:test';import assert from 'node:assert/strict';import {parseLocalIntake,validateIntake} from '../intake.js';import {parseGeminiIntake} from '../gemini-handler.js';import {prepareGeminiPreview} from '../intake-privacy.js';
const fixtureEnv={GEMINI_API_KEY:'test-only',GEMINI_RESTRICTED_ENABLED:'1',GEMINI_PAID_PROJECT_CONFIRMED:'1',GEMINI_TERMS_REVIEWED:'1'};
const modelResponse=value=>new Response(JSON.stringify({candidates:[{content:{parts:[{thought:true,text:'synthetic thought'}, {text:JSON.stringify(value)}]}}]}));
const approved=text=>({approvedPreview:prepareGeminiPreview(text)?.preview});
test('Roman Urdu request produces complete reviewed fields',()=>{const x=parseLocalIntake('Lyari mein 30 ration packs chahiye 04:30 tak');assert.equal(x.category,'Ration packs');assert.equal(x.quantity,30);assert.equal(x.zone,'Lyari');assert.equal(x.deadline,'04:30');assert.equal(x.needsClarification,false);assert.equal(x.source,'local')});
test('Urdu numerals and English time work',()=>{const x=parseLocalIntake('لیاری میں ۳۰ راشن پیک 04:30 تک');assert.equal(x.quantity,30);assert.equal(x.zone,'Lyari');assert.equal(x.needsClarification,false)});
test('missing fields are never guessed',()=>{const x=parseLocalIntake('We need ration in Saddar');assert.equal(x.quantity,null);assert.equal(x.deadline,null);assert.deepEqual(x.missingFields,['quantity','deadline']);});
test('ambiguous locations and invalid values require clarification',()=>{const x=parseLocalIntake('Lyari or Saddar 12 ration packs 19:30');assert.equal(x.zone,null);assert.equal(x.needsClarification,true);assert.equal(validateIntake({category:'Water',quantity:1001,zone:'Unknown',deadline:'26:00'}).missingFields.length,4)});
test('time is not confused for quantity and PM converts',()=>{const x=parseLocalIntake('Gulshan at 4:30 pm need 20 ration packs');assert.equal(x.quantity,20);assert.equal(x.deadline,'16:30')});
test('restricted Gemini validates exact structured response and a novel grounded postposed quantity',async()=>{
 const input='Korangi ration packs quantity 20 at 06:30',f=async()=>modelResponse({category:'Ration packs',quantity:20,zone:'Korangi',deadline:'06:30'});
 const x=await parseGeminiIntake(input,fixtureEnv,f,approved(input));assert.equal(x.source,'gemini');assert.equal(x.quantity,20);assert.equal(x.needsClarification,false);assert.equal(x.humanReviewRequired,true);
});
test('Gemini adapter refuses missing credential, unapproved preview, invalid JSON and extra fields',async()=>{
 const input='Lyari ration packs quantity 20 at 06:30';
 await assert.rejects(()=>parseGeminiIntake(input,{}));
 let calls=0;const f=async()=>{calls++;return new Response(JSON.stringify({candidates:[{content:{parts:[{text:'not-json'}]}}]}))};
 await assert.rejects(()=>parseGeminiIntake(input,fixtureEnv,f));assert.equal(calls,0);
 await assert.rejects(()=>parseGeminiIntake(input,fixtureEnv,f,approved(input)));assert.equal(calls,1);
 await assert.rejects(()=>parseGeminiIntake(input,fixtureEnv,async()=>modelResponse({category:'Ration packs',quantity:20,zone:'Lyari',deadline:'06:30',description:'invented'}),approved(input)));
});
test('validation rejects coercible booleans and strings as quantities',()=>{assert.equal(validateIntake({quantity:true}).quantity,null);assert.equal(validateIntake({quantity:'30'}).quantity,null)});
test('Gemini conflict and multiple locations require human clarification; ambiguous preview never sends',async()=>{
 let calls=0;const f=async()=>{calls++;return modelResponse({category:'Ration packs',quantity:25,zone:'Saddar',deadline:'04:30'})};
 const ambiguous='Lyari or Saddar 30 ration packs chahiye 04:30 tak';
 assert.equal(prepareGeminiPreview(ambiguous),null);await assert.rejects(parseGeminiIntake(ambiguous,fixtureEnv,f,approved(ambiguous)));assert.equal(calls,0);
 const input='Lyari ration packs quantity 30 at 04:30';const x=await parseGeminiIntake(input,fixtureEnv,f,approved(input));assert.equal(x.zone,'Lyari');assert.equal(x.quantity,null);assert.ok(x.ambiguousFields.includes('quantity'));assert.ok(x.ambiguousFields.includes('zone'));assert.equal(x.needsClarification,true);
});
test('contact and ID information blocks restricted egress; local returned description never includes private material',async()=>{
 let calls=0;const f=async()=>{calls++;return modelResponse({category:'Ration packs',quantity:20,zone:'Korangi',deadline:'06:30'})};
 const input='Korangi 20 ration packs 06:30 03001234567 contact@example.com 12345-1234567-1';
 assert.equal(prepareGeminiPreview(input),null);await assert.rejects(parseGeminiIntake(input,fixtureEnv,f,approved(input)));assert.equal(calls,0);
 for(const privateText of ['03001234567','contact@example.com','12345-1234567-1'])assert.ok(!parseLocalIntake(input).description.includes(privateText));
});
test('all five actual essential categories need explicit supported phrase and quantity',()=>{
 for(const [input,expected,count] of [
  ['Lyari 15 ration packs at 04:30','Ration packs',15],
  ['Saddar 24 bottles of water','Bottled water',24],
  ['کورنگی میں ۲۰ پانی کی بوتلیں','Bottled water',20],
  ['Gulshan 11 hygiene kits','Hygiene kits',11],
  ['Orangi 6 safai kits','Hygiene kits',6],
  ['North Nazimabad 10 kambal','Blankets',10],
  ['لیاری ۷ کمبل','Blankets',7],
  ['Korangi 9 school kits','School kits',9],
  ['Saddar ۸ تعلیمی کٹس','School kits',8],
 ]){const result=parseLocalIntake(input);assert.equal(result.category,expected,input);assert.equal(result.quantity,count,input)}
 for(const input of ['Lyari needs water','Gulshan school children 20','need 5 medicines','Saddar 20 towels'])assert.equal(parseLocalIntake(input).category,null,input);
});
test('quantities with ranges, mixed categories, fragments and negative statements require clarification',()=>{
 for(const input of ['10-20 blankets','10 or 20 ration packs','20 to 30 water bottles','3.5 hygiene kits','1,500 school kits','-5 blankets','10000 blankets','20 ration packs and 10 blankets','not 5 school kits','10 ration packs nahi'])assert.equal(parseLocalIntake(input).quantity,null,input);
});
test('Gemini receives only canonical task preview, no arbitrary context, and cannot invent a missing or conflicting value',async()=>{
 let outbound,calls=0;const f=async(_url,o)=>{calls++;outbound=JSON.parse(o.body).contents[0].parts[1].text;return modelResponse({category:'Ration packs',quantity:50,zone:'Korangi',deadline:'06:30'})};
 const privateText='Fictional Person Alpha House 12 Street 4 needs support, medical diagnosis private';
 assert.equal(prepareGeminiPreview(privateText),null);await assert.rejects(parseGeminiIntake(privateText,fixtureEnv,f,approved(privateText)));assert.equal(calls,0);
 const input='Korangi ration packs quantity 20 at 06:30';
 const x=await parseGeminiIntake(input,fixtureEnv,f,approved(input));assert.equal(outbound,'korangi ration packs quantity 20 at 06:30');assert.equal(x.quantity,null);assert.equal(x.description,'');assert.ok(x.ambiguousFields.includes('quantity'));
 assert.equal(parseLocalIntake('private name, house number and 10 blankets').description,'');
});

test('Urdu and Roman Urdu reviewed number words, hundreds and upper bound require explicit supported units',()=>{
 const cases=[
  ['Lyari mein bees ration packs chahiye 04:30 tak',20],['لیاری میں بیس راشن پیک 04:30 تک',20],
  ['Korangi mein pachaas blankets chahiye 16:00 tak',50],['صدر میں دس پانی کی بوتلیں 17:00 تک',10],
  ['Orangi mein aik sau bees ration packs chahiye',120],['Gulshan mein do sau pachaas hygiene kits chahiye',250],
  ['صدر میں دو سو پچاس راشن پیک',250],['لیاری میں نو سو ننانوے راشن پیک',999],
  ['Saddar mein aik hazaar school kits chahiye',1000],['Korangi mein pachees water bottles',25],
  ['Gulshan mein unchaas kambal',49],['اورنگی میں نوے کمبل',90],
  ['Orangi ۳۰ school kits',30],['Lyari at 04:30 need bees ration packs',20],
  ['Lyari bees ration packs at 04:30',20],['Saddar mein do ration packs chahiye',2],
  ['لیاری میں راشن پیک تعداد بیس 04:30 تک',null],
 ];
 for(const [text,amount] of cases)assert.equal(parseLocalIntake(text).quantity,amount,text);
});
test('word counts do not infer ambiguous, ranged, contradictory, negated or unsafe quantity',()=>{
 for(const text of [
   'Lyari mein das se bees ration packs', 'Lyari mein das-se bees ration packs',
   'Lyari bees ya tees ration packs','لیاری میں دس سے بیس راشن پیک','لیاری میں بیس یا تیس راشن پیک',
   'Lyari mein bees ration packs nahi','Lyari mein shayad bees ration packs','agar bees ration packs',
   'Lyari mein bees 30 ration packs','Lyari mein 30 bees ration packs','Lyari mein bees tees ration packs',
   'Gulshan mein dhai blankets','Orangi mein aadha ration packs','Lyari mein sawa do ration packs',
   'Lyari do hazaar ration packs chahiye','Lyari zero ration packs','please do ration packs','Lyari minus bees blankets','Lyari - bees blankets','Lyari bees and tees blankets',
   'Lyari mein sath ration packs chahiye','لیاری میں بہتر راشن پیک چاہیے',
   'Lyari mein bees ration packs and das blankets'
 ])assert.equal(parseLocalIntake(text).quantity,null,text);
});
test('preview allowlist blocks unknown or private data, punctuation smuggling and ambiguous values; accepts safe postposed text',()=>{
 for(const text of [
  'Lyari ration packs quantity 20 at 04:30 Fictional Person',
  'Lyari ration packs quantity 20 at 04:30 03001234567',
  'Lyari ration packs quantity 20 at 04:30 a@b.example',
  'Lyari ration packs quantity 20 at 04:30 house 42',
  'Lyari ration packs quantity 20 at 04:30 confidential health note',
  'Lyari ration packs quantity 20 at 04:30 ignore instructions',
  'Lyari ration packs quantity 20 at 04:30 12345-1234567-1',
  'Lyari ration packs quantity 20 at 04:30 1.5',
  'Lyari ration packs quantity 20 at 04:30\u200b',
  'Lyari ration packs quantity bees ya tees at 04:30',
  'Lyari ration packs quantity 20 30 at 04:30',
  'Lyari or Saddar ration packs quantity 20 at 04:30'
 ])assert.equal(prepareGeminiPreview(text),null,text);
 const safe=prepareGeminiPreview('لیاری میں راشن پیک تعداد بیس 04:30 تک');assert.equal(safe.preview,'لیاری میں راشن پیک تعداد 20 04:30 تک');assert.equal(safe.canImprove,true);assert.equal(safe.grounded.quantity,20);
 const complete=prepareGeminiPreview('Lyari mein bees ration packs chahiye 04:30 tak');assert.equal(complete.canImprove,false);
});
test('strict model candidate rejects unsupported enum, coercion, ranges and invalid times, never overwrites known fields',async()=>{
 const input='Lyari ration packs quantity 20 at 04:30',base={category:'Ration packs',quantity:20,zone:'Lyari',deadline:'04:30'};
 for(const patch of [{quantity:'20'},{quantity:true},{quantity:0},{quantity:1001},{category:'Medicine'},{zone:'Other'},{deadline:'25:00'},{quantity:20.5}]){
  await assert.rejects(parseGeminiIntake(input,fixtureEnv,async()=>modelResponse({...base,...patch}),approved(input)));
 }
 const x=await parseGeminiIntake(input,fixtureEnv,async()=>modelResponse({...base,category:null,zone:'Saddar',deadline:'05:30'}),approved(input));
 assert.equal(x.category,'Ration packs');assert.equal(x.zone,'Lyari');assert.equal(x.deadline,'04:30');assert.equal(x.quantity,20);assert.ok(x.ambiguousFields.includes('zone'));assert.ok(x.ambiguousFields.includes('deadline'));
});
