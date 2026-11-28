import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initProgress,readProgress} from '../dist/client/lib/progress.js';

function memory(initial=null){let value=initial;return {getItem:()=>value,setItem:(key,next)=>{assert.equal(key,'sepak-clay-progress-v1');value=next;}};}
const tracks=['life-of-riley','sneaky-snitch','monkeys-spinning-monkeys'];

test('demo courts are free and one successful song unlocks only Esplanade',()=>{
  const storage=memory(),progress=initProgress(storage);
  for(const court of ['singapore','jalan-besar','toa-payoh'])assert.equal(progress.isUnlocked(court),true);
  assert.equal(progress.isUnlocked('esplanade'),false);
  assert.deepEqual(progress.recordSong(tracks[0],50),{unlockedCourtId:'esplanade',earned:true,completedCount:1});
  assert.deepEqual(progress.recordSong(tracks[1],80),{unlockedCourtId:null,earned:false,completedCount:2});
  assert.deepEqual(initProgress(storage).getProgress(),progress.getProgress());assert.equal(progress.isUnlocked('unknown'),false);
});
test('duplicates, failures, invalid accuracy and unknown songs cannot earn another venue',()=>{
  const progress=initProgress(memory());
  for(const accuracy of [-1,49.99,101,NaN,Infinity,'75'])assert.equal(progress.recordSong(tracks[0],accuracy).earned,false);
  assert.equal(progress.recordSong('unknown',100).earned,false);progress.recordSong(tracks[0],75);
  assert.deepEqual(progress.recordSong(tracks[0],100),{unlockedCourtId:null,earned:false,completedCount:1});assert.equal(progress.isUnlocked('esplanade'),true);
});
test('corrupt persistence only restores distinct qualifying whitelisted records',()=>{
  for(const raw of ['bad',null,'{}','{"version":2,"completed":[]}'])assert.deepEqual(readProgress(raw),[]);
  const raw=JSON.stringify({version:1,completed:[null,{trackId:'unknown',accuracy:100},{trackId:tracks[0],accuracy:30},{trackId:tracks[0],accuracy:60},{trackId:tracks[0],accuracy:90},{trackId:tracks[1],accuracy:'100'}],unlockedCourts:['esplanade']});
  const progress=initProgress(memory(raw));assert.deepEqual(progress.getProgress().unlockedCourts,['singapore','jalan-besar','toa-payoh','esplanade']);assert.equal(progress.getProgress().completedCount,1);
});
test('blocked storage keeps progress in memory without throwing',()=>{
  const progress=initProgress({getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}});
  assert.equal(progress.getProgress().storageAvailable,false);assert.equal(progress.recordSong(tracks[0],50).earned,true);assert.equal(progress.isUnlocked('toa-payoh'),true);assert.equal(progress.getProgress().storageAvailable,false);
  const unavailable=initProgress(null);assert.equal(unavailable.recordSong(tracks[0],80).earned,true);assert.equal(unavailable.getProgress().storageAvailable,false);
});
