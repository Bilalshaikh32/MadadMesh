import test from 'node:test';
import assert from 'node:assert/strict';
import {createFrameScheduler} from '../ui/src/components/sceneScheduler.mjs';
test('paused or reduced-motion scene only renders once per explicit visible invalidation',()=>{
 let i=0,draws=0,visible=true,continuous=false;const frames=new Map();
 const s=createFrameScheduler({request:cb=>{frames.set(++i,cb);return i},cancel:id=>frames.delete(id),draw:()=>draws++,isVisible:()=>visible,isContinuous:()=>continuous});
 const tick=()=>{const first=frames.entries().next().value;assert.ok(first);frames.delete(first[0]);first[1](100)};
 s.invalidate();s.invalidate();assert.equal(frames.size,1);tick();assert.equal(draws,1);assert.equal(frames.size,0);
 s.invalidate();tick();assert.equal(draws,2);assert.equal(frames.size,0);
 visible=false;s.visibilityChanged();s.invalidate();assert.equal(frames.size,0);
 visible=true;s.visibilityChanged();tick();assert.equal(draws,3);
 s.dispose();s.invalidate();assert.equal(frames.size,0);
});
test('continuous animation stops immediately when hidden; resume and dispose do not leak callbacks',()=>{
 let i=0,draws=0,visible=true,continuous=true;const frames=new Map();
 const s=createFrameScheduler({request:cb=>{frames.set(++i,cb);return i},cancel:id=>frames.delete(id),draw:()=>draws++,isVisible:()=>visible,isContinuous:()=>continuous});
 const tick=()=>{const [id,cb]=frames.entries().next().value;frames.delete(id);cb(100)};
 s.invalidate();tick();assert.equal(frames.size,1);
 visible=false;s.visibilityChanged();assert.equal(frames.size,0);
 visible=true;s.visibilityChanged();tick();assert.equal(draws,2);assert.equal(frames.size,1);
 continuous=false;tick();assert.equal(frames.size,0);assert.equal(draws,3);
 s.dispose();s.visibilityChanged();assert.equal(frames.size,0);
});
