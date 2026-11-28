import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ReadyGate} from '../dist/client/lib/readiness.js';
import {FingerTriggers} from '../dist/client/lib/fingers.js';
test('a partial finger extension cannot pass the ready gate even while the kick latch is armed',()=>{
  const input=new FingerTriggers(),gate=new ReadyGate();
  input.update([0,0],0);input.update([0,0],120);assert.equal(input.atRest,true);
  gate.update(120,true,input.atRest);
  for(let t=160;t<=960;t+=40){input.update([.4,0],t);assert.equal(input.armed,true);assert.equal(gate.update(t,true,input.atRest),false);}
});
test('starting waits for visible hands to settle at rest, regardless of how long the trackpad takes',()=>{
  const gate=new ReadyGate();assert.equal(gate.update(0,false,false),false);assert.equal(gate.update(20000,false,false),false);
  assert.equal(gate.update(21000,true,false),false);assert.equal(gate.update(22000,true,true),false);assert.equal(gate.update(22599,true,true),false);assert.equal(gate.update(22600,true,true),true);
  assert.equal(gate.update(22650,false,true),false);assert.equal(gate.update(22700,true,true),false);assert.equal(gate.update(23300,true,true),true);
});
