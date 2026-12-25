import test from 'node:test';import assert from 'node:assert/strict';import {parseLocalIntake,validateIntake} from '../intake.js';import {parseGeminiIntake} from '../gemini-handler.js';
test('Roman Urdu request produces complete reviewed fields',()=>{const x=parseLocalIntake('Lyari mein 30 ration packs chahiye 04:30 tak');assert.equal(x.category,'Ration packs');assert.equal(x.quantity,30);assert.equal(x.zone,'Lyari');assert.equal(x.deadline,'04:30');assert.equal(x.needsClarification,false);assert.equal(x.source,'local')});
test('Urdu numerals and English time work',()=>{const x=parseLocalIntake('لیاری میں ۳۰ راشن پیک 04:30 تک');assert.equal(x.quantity,30);assert.equal(x.zone,'Lyari');assert.equal(x.needsClarification,false)});
test('missing fields are never guessed',()=>{const x=parseLocalIntake('We need ration in Saddar');assert.equal(x.quantity,null);assert.equal(x.deadline,null);assert.deepEqual(x.missingFields,['quantity','deadline']);});
test('ambiguous locations and invalid values require clarification',()=>{const x=parseLocalIntake('Lyari or Saddar 12 ration packs 19:30');assert.equal(x.zone,null);assert.equal(x.needsClarification,true);assert.equal(validateIntake({category:'Water',quantity:1001,zone:'Unknown',deadline:'26:00'}).missingFields.length,4)});
test('time is not confused for quantity and PM converts',()=>{const x=parseLocalIntake('Gulshan at 4:30 pm need 20 ration packs');assert.equal(x.quantity,20);assert.equal(x.deadline,'16:30')});
test('Gemini adapter validates response from mocked fetch',async()=>{const f=async()=>({ok:true,json:async()=>({candidates:[{content:{parts:[{thought:true,text:'internal thought'}, {text:JSON.stringify({category:'Ration packs',quantity:20,zone:'Korangi',deadline:'06:30',description:'Need 20 ration packs'})}]}}]})});const x=await parseGeminiIntake('Korangi needs 20 ration packs at 06:30',{GEMINI_API_KEY:'test-only'},f);assert.equal(x.source,'gemini');assert.equal(x.quantity,20);assert.equal(x.needsClarification,false)});
test('Gemini adapter refuses missing credential and invalid output',async()=>{await assert.rejects(()=>parseGeminiIntake('ration',{}));const f=async()=>({ok:true,json:async()=>({candidates:[{content:{parts:[{text:'not-json'}]}}]})});await assert.rejects(()=>parseGeminiIntake('ration',{GEMINI_API_KEY:'test-only'},f))});
test('validation rejects coercible booleans and strings as quantities',()=>{assert.equal(validateIntake({quantity:true}).quantity,null);assert.equal(validateIntake({quantity:'30'}).quantity,null)});
test('Gemini conflict and multiple locations require human clarification',async()=>{const fetcher=async()=>({ok:true,json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify({category:'Ration packs',quantity:25,zone:'Saddar',deadline:'04:30'})}]}}]})});const x=await parseGeminiIntake('Lyari or Saddar 30 ration packs chahiye 04:30 tak',{GEMINI_API_KEY:'test-only'},fetcher);assert.equal(x.zone,null);assert.equal(x.quantity,null);assert.equal(x.needsClarification,true)});
test('redacts contact and ID information before send and in returned description',async()=>{let outbound;const fetcher=async(_url,options)=>{outbound=options.body;return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify({category:'Ration packs',quantity:20,zone:'Korangi',deadline:'06:30'})}]}}]})}};const input='Korangi 20 ration packs 06:30 03001234567 contact@example.com 12345-1234567-1';const x=await parseGeminiIntake(input,{GEMINI_API_KEY:'test-only'},fetcher);for(const privateText of ['03001234567','contact@example.com','12345-1234567-1']){assert.ok(!outbound.includes(privateText));assert.ok(!x.description.includes(privateText));assert.ok(!parseLocalIntake(input).description.includes(privateText))}});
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
test('Gemini sees only normalized evidence and cannot supply missing or conflicting values',async()=>{
 let outbound;
 const mocked=async(_url,options)=>{outbound=JSON.parse(options.body).contents[0].parts[0].text;return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify({category:'Ration packs',quantity:50,zone:'Korangi',deadline:'06:30',description:'personal invented note'})}]}}]})}};
 const x=await parseGeminiIntake('Ayesha Fatima House 12 Street 4 needs support, medical diagnosis private',{GEMINI_API_KEY:'test-only'},mocked);
 for(const privateText of ['Ayesha','House 12','Street 4','medical diagnosis','personal invented note'])assert.ok(!outbound.includes(privateText));
 assert.deepEqual([x.category,x.quantity,x.zone,x.deadline],[null,null,null,null]);assert.equal(x.description,'');
 assert.equal(parseLocalIntake('private name, house number and 10 blankets').description,'');
});
