import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {FootCamera,MAX_FOOT_FRAME_AGE_MS} from '../dist/client/lib/foot-camera.js';

const flush=async()=>{for(let i=0;i<6;i++)await Promise.resolve();};
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
function setup(t,{permission,play,bitmap}={}){
  const clock={now:100},workers=[],statuses=[],frames=[],gestures=[],bitmaps=[],calls={permission:0,bitmap:0};
  t.mock.method(performance,'now',()=>clock.now);t.mock.timers.enable({apis:['setTimeout']});
  const track=new EventTarget();track.stops=0;track.stop=()=>track.stops++;
  const stream={getTracks:()=>[track],getVideoTracks:()=>[track]};
  const video=new EventTarget();Object.assign(video,{videoWidth:640,videoHeight:480,currentTime:0,readyState:2,srcObject:null,parentElement:{style:{}},play:play||(async()=>{})});
  const ctx=new Proxy({},{get:(object,key)=>object[key]??(()=>{})});
  const canvas={width:0,height:0,getContext:()=>ctx};
  const replace=(name,value)=>{const descriptor=Object.getOwnPropertyDescriptor(globalThis,name);Object.defineProperty(globalThis,name,{configurable:true,writable:true,value});t.after(()=>descriptor?Object.defineProperty(globalThis,name,descriptor):delete globalThis[name]);};
  class Worker {
    constructor(url,options){Object.assign(this,{url,options,messages:[],terminated:false});workers.push(this);}
    postMessage(message,transfer){this.messages.push({message,transfer});}
    terminate(){this.terminated=true;}
    emit(data){this.onmessage?.({data});}
  }
  replace('Worker',Worker);
  replace('navigator',{mediaDevices:{getUserMedia:async options=>{calls.permission++;return permission?permission(options,stream):stream;}}});
  replace('createImageBitmap',async source=>{calls.bitmap++;if(bitmap)return bitmap(source);const image={closed:0,close(){this.closed++;}};bitmaps.push(image);return image;});
  const camera=new FootCamera(video,canvas,(...args)=>statuses.push(args),(...args)=>gestures.push(args),result=>frames.push(result));
  const input={calibration:null,captures:0,resets:[],updates:[],get calibrated(){return !!this.calibration;},captureRest(){this.captures++;this.calibration=null;},reset(options){this.resets.push(options);if(options?.clearCalibration)this.calibration=null;},update(frame){this.updates.push(frame);return {events:frame.poses.length?[{side:0,time:frame.timestamp}]:[],progress:[0,0],visible:[!!frame.poses.length,!!frame.poses.length],readySides:[false,false],issue:null,calibration:this.calibration,capturing:false};}};
  camera.input=input;t.after(()=>camera.stop());
  return {camera,input,video,canvas,stream,track,clock,workers,statuses,frames,gestures,bitmaps,calls};
}
async function ready(env){await env.camera.start();env.workers.at(-1).emit({type:'ready'});await flush();return env.workers.at(-1);}
const pose={landmarks:[],worldLandmarks:[]};

test('camera is opt-in; capture timestamp precedes async bitmap work and survives the worker round trip',async t=>{
  const pending=deferred(),env=setup(t,{bitmap:()=>pending.promise});
  assert.equal(env.calls.permission,0);assert.equal(env.camera.ready,false);
  const worker=await ready(env);assert.equal(env.calls.permission,1);assert.equal(env.calls.bitmap,1);
  assert.deepEqual(worker.messages[0].message,{type:'init'});assert.equal(worker.options.type,'module');
  env.clock.now=220;const bitmap={close(){}};pending.resolve(bitmap);await flush();
  const sent=worker.messages[1];assert.equal(sent.message.timestamp,100);assert.equal(sent.transfer[0],bitmap);
  worker.emit({type:'result',timestamp:100,poses:[pose]});
  assert.equal(env.input.updates[0].timestamp,100);assert.deepEqual(env.gestures,[[0,100]]);assert.equal(env.camera.lastSeen,100);
});

test('a permission result arriving after stop closes its tracks without creating a worker',async t=>{
  const pending=deferred(),env=setup(t,{permission:()=>pending.promise});
  const start=env.camera.start();env.camera.stop();pending.resolve(env.stream);await start;
  assert.equal(env.track.stops,1);assert.equal(env.workers.length,0);assert.equal(env.video.srcObject,null);assert.equal(env.camera.ready,false);
});

test('stopping while video playback starts cannot resurrect the worker',async t=>{
  const playing=deferred(),env=setup(t,{play:()=>playing.promise});
  const start=env.camera.start();await flush();assert.equal(env.video.srcObject,env.stream);
  env.camera.stop();playing.resolve();await start;
  assert.equal(env.track.stops,1);assert.equal(env.workers.length,0);assert.equal(env.video.srcObject,null);
});

test('permission denial is retryable and does not leave ready state or a live stream',async t=>{
  let attempts=0;const env=setup(t,{permission:(_options,stream)=>{if(++attempts===1)throw Object.assign(Error('denied'),{name:'NotAllowedError'});return stream;}});
  await env.camera.start();assert.equal(env.camera.ready,false);assert.equal(env.video.srcObject,null);assert.match(env.statuses.at(-1)[1],/permission wasn’t granted/);
  await ready(env);assert.equal(env.camera.ready,true);assert.equal(env.calls.permission,2);env.camera.stop();assert.equal(env.track.stops,1);
});

test('one frame stays in flight; unexpected, stale and duplicate results cannot emit gestures',async t=>{
  const env=setup(t),worker=await ready(env);
  env.video.currentTime=1;env.clock.now=150;env.camera.loop(env.camera.epoch);await flush();assert.equal(env.calls.bitmap,1);
  worker.emit({type:'result',timestamp:99,poses:[pose]});assert.equal(env.camera.busy,true);assert.equal(env.input.updates.length,0);
  env.clock.now=100+MAX_FOOT_FRAME_AGE_MS+1;worker.emit({type:'result',timestamp:100,poses:[pose]});
  assert.equal(env.camera.busy,false);assert.deepEqual(env.input.updates[0].poses,[]);assert.equal(env.gestures.length,0);assert.match(env.frames.at(-1).issue,/delayed/);
  env.clock.now=600;env.camera.loop(env.camera.epoch);await flush();assert.equal(env.calls.bitmap,2);
  worker.emit({type:'result',timestamp:600,poses:[pose]});worker.emit({type:'result',timestamp:600,poses:[pose]});
  assert.deepEqual(env.gestures,[[0,600]]);assert.equal(env.input.updates.length,2);
});

test('disarm preserves learned rest but excludes frames captured before the practice boundary',async t=>{
  const env=setup(t),worker=await ready(env),calibration={kind:'foot'};env.input.calibration=calibration;
  env.clock.now=200;env.camera.disarm();assert.equal(env.camera.calibration,calibration);assert.equal(env.camera.calibrated,true);assert.deepEqual(env.frames.at(-1).readySides,[false,false]);
  worker.emit({type:'result',timestamp:100,poses:[pose]});assert.equal(env.input.updates.length,0);assert.equal(env.gestures.length,0);
  env.clock.now=250;env.video.currentTime=1;env.camera.loop(env.camera.epoch);await flush();worker.emit({type:'result',timestamp:250,poses:[pose]});
  assert.deepEqual(env.gestures,[[0,250]]);
  assert.equal(env.camera.captureRest(),true);assert.equal(env.input.captures,1);assert.equal(env.camera.calibrated,false);assert.equal(env.frames.at(-1).capturing,true);
  env.camera.stop();assert.equal(env.camera.captureRest(),false);
});

test('orientation change invalidates calibration, stops tracks and ignores the old worker',async t=>{
  const env=setup(t),worker=await ready(env);env.input.calibration={kind:'foot'};
  env.video.videoWidth=480;env.video.videoHeight=640;env.video.dispatchEvent(new Event('resize'));
  assert.equal(env.camera.ready,false);assert.equal(env.camera.calibrated,false);assert.equal(env.track.stops,1);assert.equal(worker.terminated,true);assert.match(env.statuses.at(-1)[1],/Camera view changed/);
  worker.emit({type:'ready'});worker.emit({type:'result',timestamp:100,poses:[pose]});assert.equal(env.camera.ready,false);assert.equal(env.gestures.length,0);
  await ready(env);assert.equal(env.camera.ready,true);assert.equal(env.canvas.height,853);assert.equal(env.video.parentElement.style.aspectRatio,'480/640');
});

test('a stuck bitmap capture is bounded and its late bitmap is closed',async t=>{
  const pending=deferred(),env=setup(t,{bitmap:()=>pending.promise}),worker=await ready(env);
  env.clock.now=1701;t.mock.timers.tick(33);assert.equal(env.camera.ready,false);assert.equal(worker.terminated,true);assert.equal(env.track.stops,1);assert.match(env.statuses.at(-1)[1],/stopped responding/);
  const bitmap={closed:0,close(){this.closed++;}};pending.resolve(bitmap);await flush();assert.equal(bitmap.closed,1);assert.equal(worker.messages.length,1);
});

test('worker failure and track end stop camera resources and permit a clean restart',async t=>{
  const env=setup(t),worker=await ready(env);worker.emit({type:'error',message:'Synthetic inference failure'});
  assert.equal(env.camera.ready,false);assert.equal(env.track.stops,1);assert.equal(worker.terminated,true);assert.equal(env.video.srcObject,null);
  await ready(env);env.track.dispatchEvent(new Event('ended'));
  assert.equal(env.camera.ready,false);assert.equal(env.track.stops,2);assert.match(env.statuses.at(-1)[1],/disconnected/);
});

test('a stalled video feed is bounded even when no inference is in flight',async t=>{
  const env=setup(t),worker=await ready(env);worker.emit({type:'result',timestamp:100,poses:[]});
  assert.equal(env.camera.busy,false);env.clock.now=1701;t.mock.timers.tick(33);
  assert.equal(env.camera.ready,false);assert.equal(env.track.stops,1);assert.match(env.statuses.at(-1)[1],/Camera frames stopped/);
});

test('a frame callback that stops or disarms the camera cannot leak that frame’s gestures',async t=>{
  const env=setup(t),worker=await ready(env);env.camera.onFrame=()=>env.camera.stop();
  worker.emit({type:'result',timestamp:100,poses:[pose]});assert.deepEqual(env.gestures,[]);
  env.camera.onFrame=()=>{};const next=await ready(env);env.camera.onFrame=()=>{env.camera.onFrame=()=>{};env.camera.disarm();};
  next.emit({type:'result',timestamp:100,poses:[pose]});assert.deepEqual(env.gestures,[]);
});

test('pose worker requests two CPU poses without masks and returns the original frame timestamp',async()=>{
  const messages=[],detections=[];let options,closed=0;
  const source=(await readFile(new URL('../dist/client/lib/foot-worker.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replaceAll('import.meta.url',JSON.stringify('https://local.test/lib/foot-worker.js'));
  const self={postMessage:message=>messages.push(message)};
  runInNewContext(source,{self,URL,performance:{now:()=>1000},
    FilesetResolver:{forVisionTasks:async()=>({wasmBinaryPath:'https://local.test/runtime.wasm'})},
    trackerAsset:async()=>new Uint8Array([0,97,115,109]),
    WebAssembly:{compile:async()=>({})},
    PoseLandmarker:{createFromOptions:async(_files,value)=>{options=value;return {detectForVideo:(bitmap,timestamp)=>{detections.push({bitmap,timestamp});return {landmarks:[[{x:.4,y:.7}],[{x:.7,y:.6}]],worldLandmarks:[[],[]],close(){closed++;}};}};}}
  });
  await self.onmessage({data:{type:'init'}});
  assert.equal(options.baseOptions.delegate,'CPU');assert.equal(options.runningMode,'VIDEO');assert.equal(options.numPoses,2);assert.equal(options.outputSegmentationMasks,false);assert.equal(messages.at(-1).type,'ready');
  const bitmap={closed:0,close(){this.closed++;}};await self.onmessage({data:{type:'frame',bitmap,timestamp:123.456}});
  assert.equal(detections[0].timestamp,123.456);assert.equal(messages.at(-1).timestamp,123.456);assert.equal(messages.at(-1).poses.length,2);assert.equal(bitmap.closed,1);assert.equal(closed,1);
  await self.onmessage({data:{type:'frame',bitmap,timestamp:123.456}});assert.equal(detections.length,1);assert.equal(bitmap.closed,2);
});
