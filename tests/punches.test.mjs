import {test} from 'node:test';
import assert from 'node:assert/strict';
import {measurePunches,learnPunchRest,punchProgress,PunchTriggers} from '../dist/client/lib/punches.js';

function hand(x,y){
  const points=Array.from({length:21},()=>({x:1-x,y,z:0}));
  for(const [i,dx,dy] of [[0,0,.06],[5,-.04,-.01],[9,0,-.035],[13,.025,-.02],[17,.045,.005]])points[i]={x:1-x+dx,y:y+dy,z:0};
  return {landmarks:points};
}
const rest=()=>measurePunches([hand(.3,.68),hand(.7,.68)]);

test('punch feet follow mirrored calibrated lanes, independent of detector order',()=>{
  const calibration=learnPunchRest(rest());
  assert.equal(calibration.kind,'punch');
  const leftLift=measurePunches([hand(.7,.68),hand(.3,.61)],calibration);
  const progress=punchProgress(leftLift,calibration);
  assert.ok(progress[0]>.6);assert.ok(Math.abs(progress[1])<1e-8);
  const reversed=punchProgress(measurePunches([hand(.3,.61),hand(.7,.68)],calibration),calibration);
  assert.deepEqual(progress,reversed);
  const rightLift=punchProgress(measurePunches([hand(.7,.61),hand(.3,.68)],calibration),calibration);
  assert.ok(rightLift[1]>.6);assert.ok(Math.abs(rightLift[0])<1e-8);
});

test('missing hands, overlapping fists and crossing the center lanes cannot produce punch progress',()=>{
  const calibration=learnPunchRest(rest());
  assert.equal(measurePunches([hand(.3,.68)],calibration),null);
  for(const hands of [[hand(.48,.6),hand(.52,.61)],[hand(.65,.6),hand(.82,.61)]]){
    const measured=measurePunches(hands,calibration);assert.ok(measured.viewIssue);
    assert.deepEqual(punchProgress(measured,calibration),[null,null]);
  }
  assert.deepEqual(punchProgress(null,calibration),[null,null]);
});

test('rest calibration uses the averaged height and can be redone without retaining old anchors',()=>{
  const measured=rest(),averaged=[-.7*180,-.72*180],calibration=learnPunchRest(measured,averaged);
  assert.equal(calibration.anchors[0].y,.7);assert.equal(calibration.anchors[1].y,.72);
  const newer=learnPunchRest(measurePunches([hand(.25,.74),hand(.75,.75)]));
  assert.ok(newer.anchors[0].x<calibration.anchors[0].x);assert.ok(newer.anchors[1].y>calibration.anchors[1].y);
  assert.ok(learnPunchRest(null).error);
});

test('each hand fires once per lift and rearms independently only after returning',()=>{
  const triggers=new PunchTriggers();
  triggers.update([0,0],0);triggers.update([0,0],120);assert.equal(triggers.armed,true);
  assert.deepEqual(triggers.update([.8,0],180),[]);assert.equal(triggers.armed,false);
  assert.deepEqual(triggers.update([.9,0],240),[{side:0,time:180}]);
  for(const time of [300,360,420,480,540,600])assert.deepEqual(triggers.update([.9,0],time),[]);
  triggers.update([.9,.8],660);assert.deepEqual(triggers.update([.9,.9],720),[{side:1,time:660}]);
  triggers.update([0,.9],780);triggers.update([0,.9],920);
  triggers.update([.8,.9],980);assert.deepEqual(triggers.update([.9,.9],1040),[{side:0,time:980}]);
});

test('loss and reacquisition require a new rest; stale frames and spikes do not kick',()=>{
  const triggers=new PunchTriggers();triggers.update([0,0],0);triggers.update([0,0],120);
  triggers.update([.9,0],180);assert.deepEqual(triggers.update([0,0],210),[]);
  triggers.update([null,null],240);assert.equal(triggers.armed,false);
  assert.deepEqual(triggers.update([.9,.9],300),[]);assert.deepEqual(triggers.update([.9,.9],360),[]);
  triggers.update([0,0],420);triggers.update([0,0],540);assert.equal(triggers.armed,true);
  assert.deepEqual(triggers.update([.9,0],500),[]);
  triggers.update([.9,0],600);assert.deepEqual(triggers.update([.9,0],660),[{side:0,time:600}]);
  assert.deepEqual(triggers.update([.9,0],1100),[]);assert.equal(triggers.armed,false);
});

test('both hands must settle at rest for the ready gate',()=>{
  const triggers=new PunchTriggers();triggers.update([0,.9],0);triggers.update([0,.9],120);assert.equal(triggers.armed,false);
  triggers.update([0,0],180);triggers.update([0,0],300);assert.equal(triggers.armed,true);
  triggers.reset();assert.equal(triggers.armed,false);
});
