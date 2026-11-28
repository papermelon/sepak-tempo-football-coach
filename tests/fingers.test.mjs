import {test} from 'node:test';
import assert from 'node:assert/strict';
import {learnBends,bendProgress,FingerTriggers,measureFingers} from '../dist/client/lib/fingers.js';
test('learns a small extension and cancels the neighbouring finger motion measured during warm-up',()=>{
  const learned=learnBends([90,95],[110,101],[97,117]);assert.equal(learned.error,undefined);
  assert.deepEqual(bendProgress([90,95],learned),[0,0]);assert.deepEqual(bendProgress([110,101],learned),[1,0]);assert.deepEqual(bendProgress([97,117],learned),[0,1]);
  assert.deepEqual(bendProgress([100,98],learned),[.5,0]);
});
test('calibration rejects invisible or indistinguishable bends',()=>{
  assert.ok(learnBends([160,165],[158,165],[160,140]).error);
  assert.ok(learnBends([160,165],[140,145],[130,135]).error);
  assert.equal(measureFingers(null),null);assert.equal(measureFingers(Array.from({length:21},()=>({x:0,y:0,z:0}))),null);
});
test('a bend fires once and needs release; correlated movements do not kick both feet',()=>{
  const t=new FingerTriggers();t.update([0,0],0);t.update([0,0],120);
  t.update([.7,.05],200);assert.deepEqual(t.update([.8,.1],240),{side:0,time:200});
  for(const time of [320,400,480,560])assert.equal(t.update([.8,.1],time),null);
  t.update([0,0],600);t.update([0,0],720);assert.equal(t.update([.8,.8],780),null);
  t.update([0,.8],840);assert.deepEqual(t.update([0,.8],880),{side:1,time:840});
});
test('single-frame spikes, stale frames and reacquisition cannot create phantom bends',()=>{
  const t=new FingerTriggers();t.update([0,0],0);t.update([0,0],120);t.update([1,0],200);assert.equal(t.update([0,0],220),null);
  t.update([null,null],240);assert.equal(t.update([1,0],300),null);assert.equal(t.update([1,0],360),null);assert.equal(t.update([0,1],200),null);
});
