import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ballFlight} from '../dist/client/lib/ball-flight.js';
const notes=[{id:'a',timeMs:3000,action:'LEFT_SOLE'},{id:'b',timeMs:4500,action:'RIGHT_SOLE'}];
test('an unhit ball keeps falling past contact instead of bouncing on the beat',()=>{
  const contact=ballFlight(notes,[],3000,380),late=ballFlight(notes,[],3200,380);
  assert.equal(contact.height,0);assert.ok(late.height<0);assert.equal(late.target.id,'a');assert.equal(late.x,0);
});
test('a scored hit launches the ball toward the next foot',()=>{
  const j=[{noteId:'a',judgement:'PERFECT',judgedAtMs:3000}];
  const flight=ballFlight(notes,j,3750,380);assert.equal(flight.state,'flight');assert.equal(flight.x,.5);assert.equal(flight.height,.36);assert.equal(flight.target.id,'b');
});
test('misses drop and fade before a separate new ball feeds the next note',()=>{
  const j=[{noteId:'a',judgement:'MISS',judgedAtMs:3380}];
  const fall=ballFlight(notes,j,3500,380);assert.equal(fall.state,'miss');assert.ok(fall.height<0);assert.ok(fall.opacity<1);assert.equal(fall.target,null);
  const feed=ballFlight(notes,j,3700,380);assert.equal(feed.state,'feed');assert.equal(feed.x,1);assert.ok(feed.height>0);
});

test('an early hit launches from the ball’s current location without teleporting to the floor',()=>{
  const at=2750,before=ballFlight(notes,[],at,380),after=ballFlight(notes,[{noteId:'a',judgement:'GREAT',judgedAtMs:at}],at,380);
  assert.equal(after.height,before.height);assert.equal(after.x,before.x);
});
