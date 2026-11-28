import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TRACKS} from '../dist/client/lib/tracks.js';
import {makeChart,rulesFor} from '../dist/client/lib/chart.js';
import {createRun,evaluateRun} from '../dist/client/legacy/game-core/index.js';

const timed=(run,note,sequence,offset=0)=>({event:{schemaVersion:1,sessionId:run.sessionId,sequence,action:note.action,eventTime:100000+note.timeMs+offset,confidence:1,source:'manual'},gameTimeMs:note.timeMs+offset});
for(const mode of ['easy','intermediate','hard'])test(`${mode} chart is on the 80 BPM grid and every note is scoreable`,()=>{
  const run=createRun('test',makeChart(mode),rulesFor('keyboard',undefined,'intermediate'));
  assert.ok(run.map.notes.every(n=>n.timeMs%750===0));
  const events=run.map.notes.map((n,i)=>timed(run,n,i));
  const result=evaluateRun(run,events,60000);
  assert.equal(result.score,run.map.notes.length*1000);assert.equal(result.maxCombo,run.map.notes.length);assert.equal(result.counts.MISS,0);
});
test('duplicate event delivery does not inflate score; missed notes resolve at full time',()=>{
  const run=createRun('test',makeChart(),rulesFor('keyboard',undefined,'intermediate'));
  const event=timed(run,run.map.notes[0],0),result=evaluateRun(run,[event,event],60000);
  assert.equal(result.score,1000);assert.equal(result.counts.PERFECT,1);assert.equal(result.counts.MISS,run.map.notes.length-1);
});
test('wrong finger is a miss; camera timings allow natural gesture latency',()=>{
  const keyboard=createRun('test',makeChart(),rulesFor('keyboard',undefined,'intermediate'));
  const wrong=timed(keyboard,keyboard.map.notes[0],0);wrong.event.action='RIGHT_SOLE';
  assert.equal(evaluateRun(keyboard,[wrong],3400).counts.MISS,1);
  const camera=createRun('test',makeChart(),rulesFor('camera',undefined,'intermediate'));
  assert.equal(evaluateRun(camera,[timed(camera,camera.map.notes[0],0,270)],3400).score,600);
  assert.equal(evaluateRun(keyboard,[timed(keyboard,keyboard.map.notes[0],0,270)],3400).score,0);
});

for(const track of TRACKS)for(const mode of ['easy','intermediate','hard'])test(`${track.title} ${mode} uses its BPM and all notes score`,()=>{
  const map=makeChart(mode,track),beat=60000/track.bpm;
  assert.equal(map.trackId,track.id);assert.equal(map.title,track.title);
  assert.ok(Math.abs(map.notes[0].timeMs-4*beat)<.001);
  assert.ok(Math.abs(map.notes[1].timeMs-map.notes[0].timeMs-beat*(mode==='hard'?1:2))<.001);
  const run=createRun('track-test',map,rulesFor('camera',undefined,'intermediate'));
  const result=evaluateRun(run,map.notes.map((n,i)=>timed(run,n,i)),60000);
  assert.equal(result.score,map.notes.length*1000);assert.equal(result.counts.MISS,0);
});

test('the early input buffer only helps the next correct-foot note and still earns Great',async()=>{
  const {bufferedKickTime}=await import('../dist/client/lib/chart.js');const run=createRun('buffer',makeChart(),rulesFor('camera',undefined,'intermediate'));
  const due=bufferedKickTime(run.map.notes,[],0,2550,run.rules);assert.equal(due,2705);
  const event=timed(run,run.map.notes[0],0,due-3000);assert.equal(evaluateRun(run,[event],due).score,600);
  assert.equal(bufferedKickTime(run.map.notes,[],1,2550,run.rules),null);assert.equal(bufferedKickTime(run.map.notes,[],0,2400,run.rules),null);
});
