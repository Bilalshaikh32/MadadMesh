// Design-specific reproductions against Phase 2. All messages are synthetic.
import test from 'node:test';import assert from 'node:assert/strict';import {Readable} from 'node:stream';
import {createHandler} from './fixtures/legacy-node-handler.js';import {parseGeminiIntake} from '../gemini-handler.js';
function mockResult(quantity=20){return new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({category:'Ration packs',quantity,zone:'Lyari',deadline:'04:30'})}]}}]}),{status:200});}
test('RED: legacy unauthenticated Node intake must never implicitly invoke an external model',async()=>{
 let calls=0;const handler=createHandler({env:{GEMINI_API_KEY:'synthetic-test'},fetcher:async()=>{calls++;return mockResult()}});
 const req=Readable.from([Buffer.from(JSON.stringify({text:'Lyari 20 ration packs at 04:30'}))]);Object.assign(req,{method:'POST',url:'/api/intake',headers:{'content-type':'application/json',host:'localhost'}});
 let response;await handler(req,{writeHead(){},end(data){response=JSON.parse(String(data));}});
 assert.equal(calls,0);assert.equal(response.source,'local');
});
test('RED: grounded postposed quantity can add meaning only after locally reviewed safe preview',async()=>{
 let outgoing;const answer=await parseGeminiIntake('Lyari ration packs quantity 20 at 04:30',{GEMINI_API_KEY:'synthetic-test'},async(_url,opts)=>{outgoing=JSON.parse(opts.body).contents[0].parts[0].text;return mockResult();});
 assert.equal(answer.quantity,20);assert.match(outgoing,/quantity 20/);
});
test('RED: unsafe or unknown private-context input must be blocked before invoking restricted adapter',async()=>{
 let calls=0;await assert.rejects(parseGeminiIntake('Fictional Person Alpha house 42 confidential health note Lyari 20 ration packs at 04:30',{GEMINI_API_KEY:'synthetic-test'},async()=>{calls++;return mockResult();}));assert.equal(calls,0);
});
