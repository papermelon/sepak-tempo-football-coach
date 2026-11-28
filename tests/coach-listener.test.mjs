import test from 'node:test';
import assert from 'node:assert/strict';
import {LiveCoach} from '../dist/client/lib/coach-live.js';

test('muting stops the microphone and invalidates commands heard before mute', async () => {
  const track = {enabled:false};
  const words = [], actions = [];
  const live = new LiveCoach({
    onWords:text => words.push(text),
    onAction:action => { actions.push(action); return {status:'paused'}; },
  });
  live.stream = {getAudioTracks:() => [track]};
  live.ready = true;
  live.setWindow(1);
  const delegation = id => live.handle({type:'session.delegation.created',delegation:{id,target:'responses'}});
  const command = id => live.handle({type:'response.event',delegation_id:id,event:{
    type:'response.output_item.done',item:{type:'function_call',call_id:id,name:'drill_control',arguments:'{"action":"pause"}'}
  }});
  await delegation('early');
  live.setMuted(true);
  assert.equal(track.enabled,false);
  await live.handle({type:'session.input_transcript.delta',delta:'pause'});
  await delegation('muted');
  live.setWindow(2);
  assert.equal(track.enabled,false);
  live.setMuted(false);
  assert.equal(track.enabled,true);
  await command('early'); await command('muted');
  assert.deepEqual(actions,[]); assert.deepEqual(words,[]);
  await delegation('fresh'); await command('fresh');
  assert.deepEqual(actions,['pause']);
  live.setWindow(null);
  live.setMuted(true); live.setMuted(false);
  assert.equal(track.enabled,false);
});
