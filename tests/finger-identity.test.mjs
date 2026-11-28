import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HandCamera} from '../dist/client/lib/camera.js';
import {learnBends,bendProgress} from '../dist/client/lib/fingers.js';
test('warm-up overlay keeps the middle finger teal before calibration exists',()=>{
  const strokes=[],ctx={clearRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){strokes.push(this.strokeStyle);},arc(){},fill(){},fillText(){}};
  const camera=new HandCamera({}, {width:640,height:480,getContext:()=>ctx},()=>{},()=>{},()=>{});
  camera.draw({points:Array.from({length:21},(_,i)=>({x:.3+i*.01,y:.5})),x:.3,y:.5},0);
  assert.ok(strokes.includes('#76c4c1'),'middle finger must be teal, not index-orange, during warm-up');
});
test('an index calibration cannot teach a further curl when the action is extension',()=>{
  const learned=learnBends([90,90],[60,85],[95,125]);assert.ok(learned.error,'curling the index must be rejected');
});
test('calibration rejects a pose where the other finger extended more',()=>{
  const learned=learnBends([90,90],[105,125],[125,105]);assert.ok(learned.error,'swapped/dominant-neighbour demonstrations must be rejected');
});
test('extending middle while index relaxes farther cannot become an index kick',()=>{
  const learned=learnBends([90,90],[120,100],[100,125]);
  const progress=bendProgress([75,125],learned);assert.ok(progress[0]<=0);assert.ok(progress[1]>.55);
});

test('overlapping fingertip projections are flagged instead of treated as distinguishable fingers',async()=>{
  const {measureFingers}=await import('../dist/client/lib/fingers.js');
  const points=Array.from({length:21},()=>({x:.5,y:.6,z:0}));
  const set=(i,x,y)=>points[i]={x,y,z:0};set(0,.5,.85);set(5,.43,.65);set(6,.43,.5);set(8,.43,.28);set(9,.55,.65);set(10,.55,.49);set(12,.435,.28);set(17,.7,.66);
  assert.ok(measureFingers(points).viewIssue,'nearly coincident tips must be flagged');
  set(12,.55,.23);assert.equal(measureFingers(points).viewIssue,null);
});
