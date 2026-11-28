import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FingerTriggers,learnSingleMove,bendProgress} from '../dist/client/lib/fingers.js';

test('Auto foot accepts one coupled extension, but never repeats while it is held',()=>{
  const trigger=new FingerTriggers(),hits=[];
  for(const [time,progress] of [[0,[0,0]],[60,[0,0]],[120,[0,0]],[180,[.8,.8]],[240,[.9,.85]],[300,[1,1]],[600,[1,1]]]){
    const hit=trigger.update(progress,time,.55,true);if(hit)hits.push(hit);
  }
  assert.equal(hits.length,1);
  assert.equal(trigger.update([0,0],660,.55,true),null);
  trigger.update([0,0],780,.55,true);trigger.update([.9,.9],840,.55,true);
  assert.ok(trigger.update([.9,.9],900,.55,true));
});

test('one comfortable movement calibrates both fingers without trying to separate them',()=>{
  const learned=learnSingleMove([60,65],[80,84]);assert.equal(learned.kind,'single');
  assert.deepEqual(bendProgress([80,84],learned),[1,.95]);
  assert.deepEqual(bendProgress([60,65],learned),[0,0]);
  assert.ok(learnSingleMove([60,65],[62,68]).error);
  const trigger=new FingerTriggers();trigger.update([0,0],0,.55,true);trigger.update([0,0],120,.55,true);trigger.update([1,.8],180,.55,true);assert.ok(trigger.update([.8,1],240,.55,true));
});

test('Auto foot chooses the unresolved note but still requires a timed gesture to score',async()=>{
  const {makeChart,rulesFor,nextFoot}=await import('../dist/client/lib/chart.js');
  const {createRun,evaluateRun}=await import('../dist/client/legacy/game-core/index.js');
  const run=createRun('assist',makeChart(),rulesFor('camera'));
  const noInput=evaluateRun(run,[],60000);assert.equal(noInput.score,0);assert.equal(nextFoot(run.map.notes,noInput.judgements),null);
  assert.equal(nextFoot(run.map.notes,[]),0);assert.equal(nextFoot(run.map.notes,[{noteId:run.map.notes[0].id}]),1);
});
