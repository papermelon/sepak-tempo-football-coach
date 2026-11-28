import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BALLS,COURTS,readEquipment,bestScoreKey} from '../dist/client/lib/equipment.js';
import {TRACKS} from '../dist/client/lib/tracks.js';
import {makeChart,rulesFor,bufferedKickTime,DURATIONS,DIFFICULTIES} from '../dist/client/lib/chart.js';
import {ballFlight} from '../dist/client/lib/ball-flight.js';
import {createRun,evaluateRun} from '../dist/client/legacy/game-core/index.js';

const event=(run,note,sequence,offset=0)=>({event:{schemaVersion:1,sessionId:run.sessionId,sequence,action:note.action,eventTime:100000+note.timeMs+offset,confidence:1,source:'manual'},gameTimeMs:note.timeMs+offset});

test('ball timing changes actual scoring, not just the animation',()=>{
  const score=(ball,offset)=>{const run=createRun('ball-score',makeChart(),rulesFor('keyboard',ball,'intermediate'));return evaluateRun(run,[event(run,run.map.notes[0],0,offset)],3400).score;};
  assert.equal(score(BALLS[0],270),0);assert.equal(score(BALLS[1],270),600);
  assert.equal(score(BALLS[0],200),600);assert.equal(score(BALLS[2],200),0);
  assert.equal(score(BALLS[0],220),600);assert.equal(score(BALLS[3],220),0);
});

for(const ball of BALLS)test(`${ball.name} stays scoreable on every track, difficulty and input`,()=>{
  for(const track of TRACKS)for(const {id:mode} of DIFFICULTIES)for(const source of ['keyboard','camera'])for(const duration of DURATIONS){
    const run=createRun('ball-grid',makeChart(mode,track,duration),rulesFor(source,ball,mode));
    const result=evaluateRun(run,run.map.notes.map((note,i)=>event(run,note,i)),run.map.durationMs);
    assert.equal(result.counts.MISS,0);assert.equal(result.score,run.map.notes.length*1000);
    const first=run.map.notes[0],at=first.timeMs-run.rules.greatMs-100;
    const due=bufferedKickTime(run.map.notes,[],0,at,run.rules);
    assert.ok(due-at<=175);assert.equal(evaluateRun(run,[event(run,first,0,due-first.timeMs)],due).score,600);
  }
});

test('every ball lands on the beat, falls on a miss and keeps early-hit flight continuous',()=>{
  const notes=[{id:'a',timeMs:3000,action:'LEFT_SOLE'},{id:'b',timeMs:4500,action:'RIGHT_SOLE'}];
  const heights=[];
  for(const ball of BALLS){
    const window=rulesFor('camera',ball).missMs;
    assert.equal(ballFlight(notes,[],3000,window,ball).height,0);
    assert.ok(ballFlight(notes,[],3100,window,ball).height<0);
    const before=ballFlight(notes,[],2800,window,ball),after=ballFlight(notes,[{noteId:'a',judgement:'GREAT',judgedAtMs:2800}],2800,window,ball);
    assert.equal(after.height,before.height);assert.equal(after.x,before.x);
    const flight=ballFlight(notes,[{noteId:'a',judgement:'PERFECT',judgedAtMs:3000}],3750,window,ball);
    heights.push(flight.height);assert.equal(flight.target.id,'b');
    const miss=ballFlight(notes,[{noteId:'a',judgement:'MISS',judgedAtMs:3000+window}],3100+window,window,ball);
    assert.equal(miss.state,'miss');assert.ok(miss.height<0);
  }
  assert.ok(heights[1]>heights[0]);assert.ok(heights[3]<heights[0]);
});

test('saved choices are validated and best scores separate balls, durations and input assistance',()=>{
  assert.deepEqual(readEquipment({court:'toa-payoh',ball:'takraw'}),{court:COURTS[2],ball:BALLS[1]});
  for(const saved of [null,{},'bad',{court:'unknown',ball:'../../other'}])assert.deepEqual(readEquipment(saved),{court:COURTS[0],ball:BALLS[0]});
  const keys=BALLS.map(ball=>bestScoreKey('track','camera','easy',ball.id));
  assert.equal(keys[0],'sepak-clay-best-v4-track-camera-easy-football-60s');assert.equal(new Set(keys).size,4);
  assert.notEqual(bestScoreKey('track','camera','easy','football',15),keys[0]);
  assert.notEqual(bestScoreKey('track','camera-auto','easy','football',60),keys[0]);
});

test('short rounds end on the chosen duration and difficulty changes both rhythm and timing',()=>{
  for(const seconds of DURATIONS){const easy=makeChart('easy',TRACKS[0],seconds),mid=makeChart('intermediate',TRACKS[0],seconds),hard=makeChart('hard',TRACKS[0],seconds);assert.equal(easy.durationMs,seconds*1000);assert.equal(easy.notes.length,mid.notes.length);assert.ok(hard.notes.length>easy.notes.length);assert.ok(easy.notes.every(n=>n.timeMs+rulesFor('camera',BALLS[1],'easy').missMs<easy.durationMs));}
  for(const source of ['camera','keyboard']){assert.ok(rulesFor(source,BALLS[0],'easy').greatMs>rulesFor(source,BALLS[0],'intermediate').greatMs);assert.ok(rulesFor(source,BALLS[0],'intermediate').greatMs>rulesFor(source,BALLS[0],'hard').greatMs);}
  assert.throws(()=>makeChart('easy',TRACKS[0],20));
});
