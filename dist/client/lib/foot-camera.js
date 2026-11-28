import {FootInput} from './feet.js';

export const MAX_FOOT_FRAME_AGE_MS=350;
const FRAME_TIMEOUT_MS=1500;
export const FOOT_VIDEO = {facingMode:'user',width:{ideal:640},height:{ideal:480},frameRate:{ideal:30,max:30}};
const blankState=(calibration=null,issue=null,capturing=false)=>({events:[],progress:[null,null],visible:[false,false],readySides:[false,false],issue,calibration,capturing});
const connections=[[11,12],[11,23],[12,24],[23,24],[23,25],[25,27],[27,29],[29,31],[27,31],[24,26],[26,28],[28,30],[30,32],[28,32]];

export class FootCamera {
  constructor(video,canvas,onStatus,onGesture,onFrame){
    Object.assign(this,{video,canvas,onStatus,onGesture,onFrame});
    this.input=new FootInput();this.epoch=0;this.ready=false;this.lastSeen=0;this.frameAspect=4/3;
    this.busy=false;this.pendingTimestamp=null;this.lastFrameTimestamp=-Infinity;this.minimumTimestamp=-Infinity;this.lastVideo=-1;this.lastCaptureAt=null;
    this.state=blankState();
    const geometryChanged=()=>this.syncVideoGeometry();
    video.addEventListener?.('loadedmetadata',geometryChanged);video.addEventListener?.('resize',geometryChanged);
  }
  get calibrated(){return this.input.calibrated;}
  get calibration(){return this.input.calibration;}
  syncVideoGeometry(){
    const width=this.video.videoWidth,height=this.video.videoHeight;
    if(!(width>0&&height>0))return false;
    const aspect=width/height,changed=Math.abs(aspect/this.frameAspect-1)>.01;
    this.frameAspect=aspect;if(this.canvas.width!==640)this.canvas.width=640;
    const canvasHeight=Math.round(640/aspect);if(this.canvas.height!==canvasHeight)this.canvas.height=canvasHeight;
    if(this.video.parentElement)this.video.parentElement.style.aspectRatio=width+'/'+height;
    if(changed&&this.calibrated){this.fail('Camera view changed. Enable the camera and set your resting feet again.');return true;}
    return false;
  }
  disarm(){
    this.minimumTimestamp=performance.now();this.input.reset();
    this.state=blankState(this.calibration);this.onFrame(this.state);
  }
  captureRest(){
    if(!this.ready)return false;
    this.disarm();this.input.captureRest();this.state=blankState(null,'Stand comfortably with both feet visible and still.',true);this.onFrame(this.state);return true;
  }
  fail(message){this.stop();this.onStatus('error',message);}
  async attachVideo(stream, epoch) {
    const previous = this.stream;
    this.stream = stream;
    this.video.srcObject = stream;
    const track = stream.getVideoTracks()[0];
    track?.addEventListener('ended', () => {
      if (epoch === this.epoch && this.stream === stream && !this.switchingInput) this.fail('Camera disconnected. Enable it again to continue.');
    });
    previous?.getTracks().forEach(old => old.stop());
    this.lastVideo = -1;
    this.lastCaptureAt = performance.now();
    await this.video.play();
  }
  async start(requestStream = () => navigator.mediaDevices.getUserMedia({audio:false,video:FOOT_VIDEO})){
    this.stop();const epoch=this.epoch;
    this.onStatus('loading','Starting foot camera…');
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw Error('Webcam needs localhost or HTTPS. You can continue the drill with the on-screen controls.');
      const stream=await requestStream();
      if(epoch!==this.epoch){stream.getTracks().forEach(track=>track.stop());return;}
      await this.attachVideo(stream,epoch);if(epoch!==this.epoch)return;
      this.syncVideoGeometry();
      const worker=new Worker(new URL('./foot-worker.js',import.meta.url),{type:'module'});this.worker=worker;
      const armTimeout=()=>{clearTimeout(this.startupTimer);this.startupTimer=setTimeout(()=>{if(epoch===this.epoch)this.fail('The foot tracker stopped loading. Check the connection and retry.');},90000);};
      armTimeout();
      worker.onerror=()=>{if(epoch===this.epoch)this.fail('Foot tracking could not start in this browser. You can continue the drill or retry the camera.');};
      worker.onmessage=({data})=>{
        if(epoch!==this.epoch||this.worker!==worker)return;
        if(data.type==='loading'){armTimeout();this.onStatus('loading',data.message);}
        else if(data.type==='ready'){
          if(this.ready)return;clearTimeout(this.startupTimer);this.ready=true;this.lastCaptureAt=performance.now();
          this.onStatus('ready','Show your full body and both feet, then set your standing position.');this.loop(epoch);
        }else if(data.type==='error')this.fail(data.message||'The foot tracker stopped. Retry the camera.');
        else if(data.type==='result')this.receiveFrame(data);
      };
      worker.postMessage({type:'init'});
    }catch(error){
      if(epoch!==this.epoch)return;
      this.fail(error.name==='NotAllowedError'?'Camera permission wasn’t granted. You can continue the drill or retry the camera.':error.name==='NotFoundError'?'No webcam found. You can continue the drill using the on-screen controls.':error.message||'Camera unavailable. You can continue the drill or retry the camera.');
    }
  }
  loop(epoch){
    if(epoch!==this.epoch||!this.ready)return;
    this.timer=setTimeout(()=>this.loop(epoch),33);
    if(this.switchingInput || this.syncVideoGeometry())return;
    const now=performance.now();
    if(this.busy){if(now-this.pendingTimestamp>FRAME_TIMEOUT_MS)this.fail('Foot tracking stopped responding. Enable the camera again.');return;}
    if(this.video.readyState<2||this.video.currentTime===this.lastVideo){if(now-this.lastCaptureAt>FRAME_TIMEOUT_MS)this.fail('Camera frames stopped. Enable the camera again.');return;}
    this.lastVideo=this.video.currentTime;this.lastCaptureAt=now;this.busy=true;this.pendingTimestamp=now;
    // Capture time belongs to the source frame, before asynchronous bitmap creation.
    Promise.resolve().then(()=>createImageBitmap(this.video)).then(bitmap=>{
      if(epoch!==this.epoch){bitmap.close();return;}
      try{this.worker.postMessage({type:'frame',bitmap,timestamp:now},[bitmap]);}
      catch(error){bitmap.close();throw error;}
    }).catch(()=>{if(epoch===this.epoch)this.fail('This browser could not read camera frames. You can continue the drill or retry the camera.');});
  }
  receiveFrame(data){
    if(!this.ready||!Number.isFinite(data.timestamp)||data.timestamp!==this.pendingTimestamp)return;
    this.busy=false;this.pendingTimestamp=null;
    if(data.timestamp<=this.lastFrameTimestamp)return;
    this.lastFrameTimestamp=data.timestamp;
    if(this.syncVideoGeometry())return;
    if(data.timestamp<=this.minimumTimestamp)return;
    const age=performance.now()-data.timestamp;
    if(age<0||age>MAX_FOOT_FRAME_AGE_MS){
      this.input.update({poses:[],timestamp:data.timestamp,aspectRatio:this.frameAspect});
      this.state=blankState(this.calibration,'Tracking is delayed. Pause and try the camera again.');
      this.draw([]);this.onFrame(this.state);return;
    }
    const poses=Array.isArray(data.poses)?data.poses:[];
    this.state=this.input.update({poses,timestamp:data.timestamp,aspectRatio:this.frameAspect});
    const shoulders = poses.length === 1 && poses[0]?.landmarks?.slice(11,13);
    if (shoulders?.length === 2 && shoulders.every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y) && (p.visibility ?? 0) >= .65 && (p.presence ?? 1) >= .65)) {
      const [left,right] = shoulders;
      const span = Math.abs(left.x - right.x) * this.frameAspect;
      if (span > .06) this.state = {...this.state, torso:{
        x:Math.max(-.22,Math.min(.22,.5 - (left.x + right.x)/2)),
        tilt:Math.max(-12,Math.min(12,Math.atan2(right.y-left.y,span)*180/Math.PI)),
      }};
    }
    if(this.state.visible.every(Boolean)&&!this.state.issue)this.lastSeen=data.timestamp;
    const epoch=this.epoch;this.draw(poses);this.onFrame(this.state);
    for(const event of this.state.events){
      if(epoch!==this.epoch||!this.ready||data.timestamp<=this.minimumTimestamp)return;
      if([0,1].includes(event.side)&&Number.isFinite(event.time)&&event.time>this.minimumTimestamp&&event.time<=data.timestamp)this.onGesture(event.side,event.time);
    }
  }
  draw(poses){
    const canvas=this.canvas,ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.lineWidth=2;ctx.font='bold 14px Arial';ctx.textAlign='center';ctx.textBaseline='middle';
    for(const pose of poses.slice(0,2)){
      const points=pose?.landmarks;if(!Array.isArray(points))continue;
      const usable=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1;
      const confident=p=>(p.visibility??0)>=.7&&(p.presence??1)>=.7;
      const xy=p=>[(1-p.x)*canvas.width,p.y*canvas.height];
      for(const [a,b] of connections){
        if(!usable(points[a])||!usable(points[b]))continue;
        ctx.strokeStyle=poses.length===1&&confident(points[a])&&confident(points[b])?'#fff8e9cc':'#bfc3c077';
        ctx.beginPath();ctx.moveTo(...xy(points[a]));ctx.lineTo(...xy(points[b]));ctx.stroke();
      }
      for(const [side,ids] of [[0,[23,25,27,29,31]],[1,[24,26,28,30,32]]]){
        for(const id of ids){const point=points[id];if(!usable(point))continue;ctx.fillStyle=poses.length===1&&confident(point)?(side===0?'#f67b43':'#76c4c1'):'#aeb7b9';ctx.beginPath();ctx.arc(...xy(point),id===27||id===28?8:4,0,Math.PI*2);ctx.fill();}
        const foot=points[side===0?27:28];if(usable(foot)){const [x,y]=xy(foot);ctx.fillStyle='#fff8e9';ctx.fillText(side===0?'L':'R',x,y-18);}
      }
    }
  }
  stop(){
    this.epoch++;clearTimeout(this.timer);clearTimeout(this.startupTimer);
    this.worker?.terminate();this.worker=null;this.stream?.getTracks().forEach(track=>track.stop());this.stream=null;this.video.srcObject=null;
    this.ready=false;this.busy=false;this.pendingTimestamp=null;this.lastVideo=-1;this.lastCaptureAt=null;this.lastSeen=0;this.lastFrameTimestamp=-Infinity;this.minimumTimestamp=-Infinity;
    this.input.reset({clearCalibration:true});this.state=blankState();
    this.canvas.getContext('2d').clearRect(0,0,this.canvas.width,this.canvas.height);
  }
}
