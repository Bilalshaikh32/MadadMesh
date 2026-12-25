import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLatestRequest,validateReceiptQuantities,classifyApplication,memberLabel} from '../ui/src/safetyHelpers.mjs';

test('clearing private state invalidates an outstanding response, including one that resolves after abort',()=>{
 const latest=createLatestRequest();
 const before=latest.begin();
 latest.cancel();
 assert.equal(before.signal.aborted,true);
 assert.equal(before.isCurrent(),false);
 const after=latest.begin();
 before.finish();
 assert.equal(after.isCurrent(),true);
 after.finish();
 assert.equal(after.isCurrent(),false);
});
test('a new private lookup supersedes any older lookup',()=>{
 const latest=createLatestRequest(),a=latest.begin(),b=latest.begin();
 assert.equal(a.signal.aborted,true);assert.equal(a.isCurrent(),false);
 assert.equal(b.isCurrent(),true);a.finish();assert.equal(b.isCurrent(),true);
});
test('assisted receipt quantities require explicit per-provider whole counts and positive total',()=>{
 const allocations=[{allocationId:'a',quantity:5},{allocationId:'b',quantity:2}];
 for(const values of [{},{a:'5'},{a:'5',b:''},{a:'  ',b:'2'},{a:'0',b:'0'},{a:'6',b:'0'},{a:'1.5',b:'2'},{a:'-1',b:'2'},{a:'1e0',b:'0'}])assert.equal(validateReceiptQuantities(allocations,values),null);
 assert.deepEqual(validateReceiptQuantities(allocations,{a:'3',b:'0'}),{quantities:[{allocationId:'a',quantity:3},{allocationId:'b',quantity:0}],total:3});
 assert.equal(validateReceiptQuantities([{allocationId:'a',quantity:2},{allocationId:'a',quantity:2}],{a:'1'}),null);
});
test('pending application status is not inferred from loading, missing, or failed lookup',()=>{
 const pending={memberRole:null,application:{status:'pending'}};
 assert.equal(classifyApplication(null,true,''),'loading');
 assert.equal(classifyApplication(null,false,''),'missing');
 assert.equal(classifyApplication({memberRole:null,application:{status:'approved'}},false,''),'missing');
 assert.equal(classifyApplication(pending,false,'Network failed'),'error');
 assert.equal(classifyApplication(pending,false,''),'pending');
 assert.equal(classifyApplication({memberRole:'citizen',application:{status:'approved'}},false,''),'approved');
 assert.equal(classifyApplication({memberRole:null,application:{status:'rejected'}},false,''),'declined');
});
test('member label uses only organization or consented display name and distinguishes anonymous members',()=>{
 const a={id:'12345678-aaaa-aaaa-aaaa-123456789012',entityId:null};
 const b={id:'12345678-bbbb-bbbb-bbbb-123456789013',entityId:null};
 assert.notEqual(memberLabel(a,[],[],[]).reference,memberLabel(b,[],[],[]).reference);
 const approved=[{memberId:a.id,status:'approved',displayName:'Community helper'}];
 assert.equal(memberLabel(a,approved,[],[]).name,'Community helper');
 assert.equal(memberLabel(b,approved,[],[]).name,'Workspace member');
 assert.equal(memberLabel({...a,entityId:'p'},approved,[{id:'p',name:'Community provider'}],[]).name,'Community provider');
});

test('late delayed response is suppressed even if the underlying request ignores cancellation',async()=>{
 const latest=createLatestRequest();let resolveOld;let screen=null;
 const old=latest.begin();
 const settle=new Promise(resolve=>{resolveOld=resolve}).then(data=>{if(old.isCurrent())screen=data;old.finish()});
 latest.cancel();screen=null;
 resolveOld({deliveryCode:'private-code'});
 await settle;
 assert.equal(screen,null);
});
