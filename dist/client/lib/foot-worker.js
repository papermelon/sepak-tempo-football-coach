import {FilesetResolver,PoseLandmarker} from '../vendor/vision_bundle.mjs';
import {trackerAsset} from './tracker-assets.js';

let detector,initializing=false,lastTimestamp=-Infinity;
const loading=message=>self.postMessage({type:'loading',message});
self.onmessage=async({data})=>{
  if(data.type==='init'){
    if(initializing||detector)return;
    initializing=true;
    try{
      const files=await FilesetResolver.forVisionTasks(new URL('../vendor/wasm',import.meta.url).href,true);
      const received=[0,0];let lastReport=0;
      loading('Camera connected. Loading foot tracker…');
      const report=i=>length=>{received[i]=length;const now=performance.now();if(now-lastReport>400){lastReport=now;loading(`Loading foot tracker · ${((received[0]+received[1])/1048576).toFixed(1)} MB received`);}};
      const [wasmBinary,modelAssetBuffer]=await Promise.all([
        trackerAsset(files.wasmBinaryPath,{name:'Foot tracker',wasm:true,report:report(0)}),
        trackerAsset(new URL('../models/pose_landmarker_lite.task',import.meta.url).href,{name:'Pose model',report:report(1)})
      ]);
      loading('Downloads complete. Starting the foot tracker…');
      const wasmModule=await WebAssembly.compile(wasmBinary);
      self.Module={instantiateWasm(imports,receive){const instance=new WebAssembly.Instance(wasmModule,imports);receive(instance);return instance.exports;}};
      detector=await PoseLandmarker.createFromOptions(files,{
        baseOptions:{modelAssetBuffer,delegate:'CPU'},runningMode:'VIDEO',numPoses:2,
        minPoseDetectionConfidence:.5,minPosePresenceConfidence:.5,minTrackingConfidence:.5,
        outputSegmentationMasks:false
      });
      self.postMessage({type:'ready'});
    }catch(error){self.postMessage({type:'error',message:String(error.message??error)});}
    finally{initializing=false;}
  }else if(data.type==='frame'){
    try{
      if(!detector||!Number.isFinite(data.timestamp)||data.timestamp<=lastTimestamp)return;
      lastTimestamp=data.timestamp;
      const result=detector.detectForVideo(data.bitmap,data.timestamp);
      try{
        self.postMessage({type:'result',timestamp:data.timestamp,poses:result.landmarks.map((landmarks,i)=>({landmarks,worldLandmarks:result.worldLandmarks[i]}))});
      }finally{result.close?.();}
    }catch(error){self.postMessage({type:'error',message:String(error.message??error)});}
    finally{data.bitmap?.close();}
  }
};
