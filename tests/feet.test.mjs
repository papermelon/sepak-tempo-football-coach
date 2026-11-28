import test from 'node:test';
import assert from 'node:assert/strict';
import {FootInput} from '../dist/client/lib/feet.js';

const LEFT=[27,29,31],RIGHT=[28,30,32];
function pose({lift=[0,0],shiftX=0,shiftY=0,footShift=[0,0],visibility=1,aspectRatio=4/3}={}){
  const p=Array.from({length:33},()=>({x:.5,y:.4,z:0,visibility,presence:1}));
  const place=(i,x,y)=>Object.assign(p[i],{x:.5+(x-.5)*(4/3)/aspectRatio+shiftX,y:y+shiftY});
  place(0,.5,.12);place(11,.62,.30);place(12,.38,.30);
  place(23,.56,.52);place(24,.44,.52);place(25,.56,.70);place(26,.44,.70);
  place(27,.56,.88);place(28,.44,.88);place(29,.555,.90);place(30,.445,.90);place(31,.58,.90);place(32,.42,.90);
  [LEFT,RIGHT].forEach((ids,side)=>ids.forEach(i=>{p[i].y-=lift[side];p[i].x+=footShift[side];}));
  return {landmarks:p};
}
const frame=(input,t,options={})=>input.update({poses:[pose(options)],timestamp:t,aspectRatio:options.aspectRatio??4/3});
function calibrated(options={}){
  const input=new FootInput();input.captureRest();
  for(let time=0;time<=700;time+=50)frame(input,time,options);
  assert.equal(input.calibrated,true);assert.deepEqual(input.readySides,[true,true]);
  return input;
}
test('capture is click-first, averages at least 450ms, and does not credit calibration',()=>{
  const input=new FootInput();input.captureRest();
  assert.equal(input.update({poses:[],timestamp:0}).capturing,true);
  for(let t=50;t<500;t+=50){const s=frame(input,t);assert.equal(s.events.length,0);assert.equal(input.calibrated,false);}
  const result=frame(input,500);assert.equal(input.calibrated,true);assert.equal(result.events.length,0);
  assert.equal(result.calibration.kind,'feet');assert.deepEqual(result.readySides,[false,false]);
});
test('neutral movement, slight sway and held rest never kick',()=>{
  const input=calibrated();
  for(let t=750;t<2000;t+=50)assert.deepEqual(frame(input,t,{shiftY:Math.sin(t)*.003,shiftX:Math.sin(t)*.003}).events,[]);
});
test('anatomical left and right emit once, with captured threshold-crossing time',()=>{
  for(const side of [0,1]){
    const input=calibrated(),lift=[0,0];lift[side]=.08;
    assert.deepEqual(frame(input,750,{lift}).events,[]);
    const hit=frame(input,800,{lift}).events;
    assert.equal(hit.length,1);assert.equal(hit[0].side,side);
    assert.ok(hit[0].time>700&&hit[0].time<750,`crossing ${hit[0].time}`);
    for(let t=850;t<=1500;t+=50)assert.deepEqual(frame(input,t,{lift}).events,[]);
    for(let t=1550;t<=1750;t+=50)frame(input,t);
    frame(input,1800,{lift});assert.equal(frame(input,1850,{lift}).events.length,1);
  }
});
test('one-frame tracking spikes do not produce a kick',()=>{
  const input=calibrated();assert.deepEqual(frame(input,750,{lift:[.12,0]}).events,[]);
  assert.deepEqual(frame(input,800).events,[]);
});
test('whole foot must rise; lifting only heel or toe does not count',()=>{
  for(const moved of [[29],[31],[27,29]]){
    const input=calibrated();
    for(let t=750;t<1100;t+=50){const p=pose();for(const id of moved)p.landmarks[id].y-=.1;
      assert.deepEqual(input.update({poses:[p],timestamp:t,aspectRatio:4/3}).events,[]);}
  }
});
test('loss/reacquisition while lifted cannot invent a kick; fresh rest rearms',()=>{
  const input=calibrated();input.update({poses:[],timestamp:750,aspectRatio:4/3});
  for(let t=800;t<=1100;t+=50)assert.deepEqual(frame(input,t,{lift:[0,.09]}).events,[]);
  for(let t=1150;t<=1400;t+=50)frame(input,t);
  frame(input,1450,{lift:[0,.09]});assert.equal(frame(input,1500,{lift:[0,.09]}).events[0].side,1);
});
test('stale/duplicate frames and long frame gaps cannot replay kicks',()=>{
  const input=calibrated();frame(input,750,{lift:[.08,0]});assert.equal(frame(input,800,{lift:[.08,0]}).events.length,1);
  assert.deepEqual(frame(input,800,{lift:[.08,0]}).events,[]);
  assert.deepEqual(frame(input,600).events,[]);
  for(let t=1100;t<=1400;t+=50)assert.deepEqual(frame(input,t,{lift:[.08,0]}).events,[]);
  assert.deepEqual(input.readySides,[false,false]);
});
test('multiple people, cropped feet, low certainty, side/back view disarm',()=>{
  const invalid=[
    ()=>[pose(),pose()],
    ()=>{const p=pose();p.landmarks[31].y=1.02;return [p];},
    ()=>{const p=pose();p.landmarks[27].visibility=.3;return [p];},
    ()=>{const p=pose();p.landmarks[0].visibility=.2;return [p];},
    ()=>{const p=pose();for(const i of [11,12,23,24])p.landmarks[i].x=.5;return [p];},
    ()=>{const p=pose();for(const l of p.landmarks)l.x=1-l.x;return [p];}
  ];
  for(const make of invalid){const input=calibrated();const state=input.update({poses:make(),timestamp:750,aspectRatio:4/3});
    assert.deepEqual(state.events,[]);assert.deepEqual(state.readySides,[false,false]);assert.ok(state.issue);}
});
test('calibration rejects motion, one lifted foot, and too few observations',()=>{
  const moving=new FootInput();moving.captureRest();
  for(let t=0;t<=1000;t+=50)frame(moving,t,{shiftX:t%100===0?-.025:.025});
  assert.equal(moving.calibrated,false);
  const lifted=new FootInput();lifted.captureRest();
  for(let t=0;t<=1000;t+=50)frame(lifted,t,{lift:[.09,0]});
  assert.equal(lifted.calibrated,false);
  const sparse=new FootInput();sparse.captureRest();frame(sparse,0);frame(sparse,500);assert.equal(sparse.calibrated,false);
});
test('body translation, sideways steps and both feet lifted do not count',()=>{
  for(const change of [{shiftY:-.09},{shiftX:.10},{footShift:[.10,0],lift:[.09,0]},{lift:[.09,.09]}]){
    const input=calibrated();for(let t=750;t<=1100;t+=50){const state=frame(input,t,change);assert.deepEqual(state.events,[]);assert.ok(state.issue);}
    for(let t=1150;t<=1400;t+=50)frame(input,t);
    frame(input,1450,{lift:[.09,0]});assert.equal(frame(input,1500,{lift:[.09,0]}).events.length,1);
  }
});
test('actual image aspect preserves progress and rotation clears old calibration',()=>{
  const wide=calibrated(),portrait=calibrated({aspectRatio:3/4});
  const a=frame(wide,750,{lift:[.08,0]}),b=frame(portrait,750,{lift:[.08,0],aspectRatio:3/4});
  assert.ok(Math.abs(a.progress[0]-b.progress[0])<1e-9);
  const rotated=frame(wide,800,{aspectRatio:3/4});assert.equal(wide.calibrated,false);assert.ok(rotated.issue);assert.deepEqual(rotated.events,[]);
});
test('reset preserves calibration but requires rest; recapture cannot reuse a held lift',()=>{
  const input=calibrated();input.reset();assert.equal(input.calibrated,true);
  for(let t=750;t<=1000;t+=50)assert.deepEqual(frame(input,t,{lift:[.09,0]}).events,[]);
  input.captureRest();assert.equal(input.calibrated,false);
  for(let t=1050;t<=1550;t+=50)frame(input,t,{lift:[.09,0]});assert.equal(input.calibrated,false);
  input.reset({clearCalibration:true});assert.equal(input.calibrated,false);
});
test('a changed camera distance disarms even if one whole foot appears to rise',()=>{
  const input=calibrated();
  for(let t=750;t<=1000;t+=50){const p=pose({lift:[.05,0]});
    for(const point of p.landmarks){point.x=.5+(point.x-.5)*.8;point.y=.5+(point.y-.5)*.8;}
    const result=input.update({poses:[p],timestamp:t,aspectRatio:4/3});
    assert.deepEqual(result.events,[]);assert.ok(result.issue);assert.deepEqual(result.readySides,[false,false]);}
});
test('uncertain, malformed and repositioned candidates cannot finish after recovery',()=>{
  for(const invalidate of [
    p=>{p.landmarks[29].presence=.2;},
    p=>{p.landmarks[31].presence=NaN;},
    p=>{p.landmarks[25].x=NaN;},
    p=>{p.landmarks[29].visibility=undefined;},
    p=>{for(const id of LEFT)p.landmarks[id].x+=.15;}
  ]){
    const input=calibrated();frame(input,750,{lift:[.09,0]});
    const p=pose({lift:[.09,0]});invalidate(p);
    const bad=input.update({poses:[p],timestamp:800,aspectRatio:4/3});assert.deepEqual(bad.events,[]);assert.ok(bad.issue);
    for(let t=850;t<=1200;t+=50)assert.deepEqual(frame(input,t,{lift:[.09,0]}).events,[]);
  }
});
test('reported hit time is the threshold crossing, not the confirmation or delivery time',()=>{
  const input=calibrated();frame(input,730,{lift:[.02,0]});frame(input,770,{lift:[.08,0]});
  const hit=frame(input,820,{lift:[.08,0]}).events[0];
  const expected=730+40*(.13-.02/.36)/(.08/.36-.02/.36);
  assert.ok(Math.abs(hit.time-expected)<1e-8);assert.equal(hit.side,0);
});

test('the player mirror holds a visible lift before a kick and clears on tracking loss',()=>{
  const input=calibrated();
  const small=frame(input,750,{lift:[.035,0]});
  assert.equal(small.tracking,true);
  assert.equal(small.mirroredFoot,0);
  assert.deepEqual(small.events,[]);
  assert.equal(frame(input,800,{lift:[.027,0]}).mirroredFoot,0);
  assert.equal(frame(input,850).mirroredFoot,null);
  assert.equal(frame(input,900,{lift:[0,.04]}).mirroredFoot,1);
  const lost=input.update({poses:[],timestamp:950});
  assert.equal(lost.mirroredFoot,null);
  assert.equal(lost.tracking,false);
});

test('rally side steps steer without kicking and both feet still kick independently',()=>{
  const input=calibrated();input.allowSideSteps=true;
  const shiftX=.08;
  const stepped=frame(input,750,{shiftX});
  assert.equal(stepped.tracking,true);
  assert.ok(stepped.lateralPosition<0);
  assert.deepEqual(stepped.events,[]);
  for(const [side,start] of [[0,800],[1,1200]]){
    const lift=[0,0];lift[side]=.08;
    frame(input,start,{shiftX,lift});
    assert.deepEqual(frame(input,start+50,{shiftX,lift}).events.map(event=>event.side),[side]);
    assert.deepEqual(frame(input,start+100,{shiftX,lift}).events,[]);
    for(let t=start+150;t<start+400;t+=50)frame(input,t,{shiftX});
  }
  const lost=input.update({poses:[],timestamp:1650,aspectRatio:4/3});
  assert.equal(lost.lateralPosition,0);assert.deepEqual(lost.events,[]);
});

test('a short grounded sideways inside touch mirrors without generating a lift event',()=>{
  const input=calibrated();input.mirrorTouches=true;
  let s=frame(input,750,{footShift:[-.032,0]});
  assert.equal(s.mirroredFoot,0);assert.deepEqual(s.events,[]);
  s=frame(input,800);assert.equal(s.mirroredFoot,null);
  s=frame(input,850,{footShift:[0,.032]});
  assert.equal(s.mirroredFoot,1);assert.deepEqual(s.events,[]);
});
