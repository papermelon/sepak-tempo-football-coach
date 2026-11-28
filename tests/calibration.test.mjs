import {test} from 'node:test';
import assert from 'node:assert/strict';
import {captureCalibrationPose,rebaseRest,learnSingleMove,learnBends,bendProgress} from '../dist/client/lib/fingers.js';

test('redoing a calibration pose invalidates only the later dependent poses',()=>{
  const poses=[[60,65],[80,70],[65,90]];
  assert.deepEqual(captureCalibrationPose(poses,0,[62,64]),[[62,64]]);
  assert.deepEqual(captureCalibrationPose(poses,1,[84,69]),[[60,65],[84,69]]);
  assert.equal(poses.length,3);
});
test('resetting rest keeps movement size and makes the new relaxed pose neutral',()=>{
  const single=learnSingleMove([60,65],[80,85]),shifted=rebaseRest(single,[74,79]);
  assert.deepEqual(bendProgress([74,79],shifted),[0,0]);assert.deepEqual(bendProgress([94,99],shifted),[1,1]);assert.deepEqual(single.rest,[60,65]);
  const manual=rebaseRest(learnBends([60,65],[80,71],[67,87]),[70,75]);
  assert.deepEqual(bendProgress([70,75],manual),[0,0]);assert.deepEqual(bendProgress([90,81],manual),[1,0]);assert.deepEqual(bendProgress([77,97],manual),[0,1]);
});
test('a new rest must leave enough room for the learned extension',()=>{
  assert.ok(rebaseRest(learnSingleMove([60,65],[100,105]),[175,176]).error);
  assert.ok(rebaseRest(learnBends([60,65],[80,71],[67,87]),[175,75]).error);
});
