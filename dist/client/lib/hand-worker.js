import {FilesetResolver,HandLandmarker} from '../vendor/vision_bundle.mjs';
let detector;
const loading=message=>self.postMessage({type:'loading',message});
async function download(url,name,report){
  const response=await fetch(url);if(!response.ok)throw Error(`${name} download failed (${response.status}).`);
  if(response.headers.get('content-type')?.includes('text/html'))throw Error(`${name} file was not found.`);
  if(!response.body){const bytes=new Uint8Array(await response.arrayBuffer());report(bytes.length);return bytes;}
  const reader=response.body.getReader(),chunks=[];let length=0;
  while(true){const {done,value}=await reader.read();if(done)break;chunks.push(value);length+=value.length;report(length);}
  const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}return bytes;
}
self.onmessage=async({data})=>{
  if(data.type==='init'){
    try{
      const files=await FilesetResolver.forVisionTasks(new URL('../vendor/wasm',import.meta.url).href,true);
      const received=[0,0];let lastReport=0;
      loading('Camera connected. Downloading hand tracker…');
      const report=i=>length=>{received[i]=length;const now=performance.now();if(now-lastReport>400){lastReport=now;loading(`Downloading hand tracker · ${((received[0]+received[1])/1048576).toFixed(1)} / 20.4 MB`);}};
      // Fetch both large assets together, and report real network progress. The
      // packaged loader otherwise fetches WASM and the model in sequence.
      const [wasmBinary,modelAssetBuffer]=await Promise.all([download(files.wasmBinaryPath,'Hand tracker',report(0)),download(new URL('../models/hand_landmarker.task',import.meta.url).href,'Hand model',report(1))]);
      if(wasmBinary[0]!==0||wasmBinary[1]!==97||wasmBinary[2]!==115||wasmBinary[3]!==109)throw Error('Hand tracker download was not a valid WASM file.');
      loading('Downloads complete. Starting hand tracking…');
      const wasmModule=await WebAssembly.compile(wasmBinary);
      self.Module={instantiateWasm(imports,receive){const instance=new WebAssembly.Instance(wasmModule,imports);receive(instance);return instance.exports;}};
      detector=await HandLandmarker.createFromOptions(files,{baseOptions:{modelAssetBuffer,delegate:'CPU'},runningMode:'VIDEO',numHands:data.numHands===2?2:1,minHandDetectionConfidence:0.5,minHandPresenceConfidence:0.5,minTrackingConfidence:0.5});
      self.postMessage({type:'ready'});
    }catch(error){self.postMessage({type:'error',message:String(error.message??error)});}
  }else if(data.type==='frame'){
    try{
      const result=detector.detectForVideo(data.bitmap,data.timestamp);
      self.postMessage({type:'result',timestamp:data.timestamp,hands:result.landmarks.map((landmarks,i)=>({landmarks,worldLandmarks:result.worldLandmarks[i],handedness:result.handedness[i]?.[0]}))});
    }catch(error){self.postMessage({type:'error',message:String(error.message??error)});}
    finally{data.bitmap.close();}
  }
};
