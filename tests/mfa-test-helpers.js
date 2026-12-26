import assert from 'node:assert/strict';
import {mfaTotp} from '../app-mfa.js';
export function decodeTestBase32(text){const abc='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let n=0,b=0,out=[];for(const c of text){n=(n<<5)|abc.indexOf(c);b+=5;if(b>=8){out.push((n>>>(b-8))&255);b-=8}}return Uint8Array.from(out)}
export async function enrollTestMfa(send,cookie,password){
 const start=await send('/api/auth/mfa/start',{password},cookie);assert.equal(start.status,200,await start.clone().text());
 const {secret}=await start.json(),code=await mfaTotp(decodeTestBase32(secret),Math.floor(Date.now()/30000));
 const confirmed=await send('/api/auth/mfa/confirm',{code},cookie);assert.equal(confirmed.status,200,await confirmed.clone().text());
 return confirmed.json();
}
