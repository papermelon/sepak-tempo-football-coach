import {measureFingers,bendProgress,FingerTriggers} from './fingers.js';
import {measurePunches,punchProgress,PunchTriggers} from './punches.js';
export class HandCamera {
  constructor(video,canvas,onStatus,onGesture,onFrame){Object.assign(this,{video,canvas,onStatus,onGesture,onFrame});this.epoch=0;this.gesture='fingers';this.triggers=new FingerTriggers();this.calibration=null;this.sensitivity=55;this.lastSeen=0;}
  async start(){
    this.stop();const epoch=this.epoch;this.triggers=this.gesture==='punches'?new PunchTriggers():new FingerTriggers();
    this.onStatus('loading','Waking up the hand tracker…');
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw new Error('Camera needs a secure browser tab. Open this game in Chrome or Safari.');
      const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:'user',width:{ideal:640},height:{ideal:480},frameRate:{ideal:30,max:30}}});
      if(epoch!==this.epoch){stream.getTracks().forEach(t=>t.stop());return;}
      this.stream=stream;this.video.srcObject=stream;await this.video.play();
      if(epoch!==this.epoch)return;
      this.onStatus('loading','Camera connected. Loading hand tracker…');
      stream.getVideoTracks()[0].addEventListener('ended',()=>{if(epoch===this.epoch){this.stop();this.onStatus('error','Camera disconnected. Reconnect and try again.');}});
      this.worker=new Worker(new URL('./hand-worker.js',import.meta.url),{type:'module'});
      let timeout;const armTimeout=()=>{clearTimeout(timeout);timeout=setTimeout(()=>{if(epoch===this.epoch){this.stop();this.onStatus('error','The hand tracker download stopped responding. Check your connection and retry, or play with A / L.');}},90000);};armTimeout();
      this.worker.onerror=()=>{if(epoch===this.epoch){clearTimeout(timeout);this.stop();this.onStatus('error','Hand tracking could not start in this browser. Try Chrome, or use A / L.');}};
      this.worker.onmessage=({data})=>{
        if(epoch!==this.epoch)return;
        if(data.type==='loading'){armTimeout();this.onStatus('loading',data.message);}
        if(data.type==='ready'){clearTimeout(timeout);this.ready=true;this.onStatus('ready',this.gesture==='punches'?'Sit comfortably and show both fists low in view.':'Show one hand. Keep your forearm comfortably supported.');this.loop(epoch);}
        if(data.type==='error'){clearTimeout(timeout);this.stop();this.onStatus('error',data.message||'The hand tracker stopped. Try the camera again, or use A / L.');}
        if(data.type==='result'){
          this.busy=false;const punching=this.gesture==='punches',hand=punching?measurePunches(data.hands,this.calibration):measureFingers(data.hands?.[0]?.landmarks,data.hands?.[0]?.worldLandmarks,!this.autoFoot);
          if(hand&&!hand.viewIssue)this.lastSeen=performance.now();
          this.filteredValues=hand&&!hand.viewIssue?hand.values.map((v,i)=>this.filteredValues?this.filteredValues[i]+.55*(v-this.filteredValues[i]):v):null;
          const rawProgress=punching?punchProgress(hand,this.calibration):null;
          this.filteredPunch=punching&&rawProgress.every(Number.isFinite)?rawProgress.map((v,i)=>this.filteredPunch?this.filteredPunch[i]+.65*(v-this.filteredPunch[i]):v):null;
          const progress=punching?(this.filteredPunch??[null,null]):bendProgress(this.filteredValues,this.calibration);
          const side=(progress[1]??0)>(progress[0]??0)?1:0;
          const hit=this.triggers.update(progress,data.timestamp,this.sensitivity/100,this.autoFoot);
          for(const move of punching?hit:hit?[hit]:[])this.onGesture(move.side,move.time);
          this.draw(hand,side);this.onFrame(progress,hand,side);
        }
      };
      this.worker.postMessage({type:'init',numHands:this.gesture==='punches'?2:1});
    }catch(error){if(epoch!==this.epoch)return;this.stop();this.onStatus('error',error.name==='NotAllowedError'?'Camera permission wasn’t granted. You can retry or play with A / L.':error.name==='NotFoundError'?'No webcam found. Connect one, or play with A / L.':error.message||'Camera unavailable. Try A / L instead.');}
  }
  async loop(epoch){
    if(epoch!==this.epoch)return;
    if(!this.busy && this.video.readyState>=2 && this.video.currentTime!==this.lastVideo){
      this.lastVideo=this.video.currentTime;this.busy=true;const timestamp=performance.now();
      try{const bitmap=await createImageBitmap(this.video);if(epoch!==this.epoch){bitmap.close();return;}this.worker.postMessage({type:'frame',bitmap,timestamp},[bitmap]);}catch{if(epoch===this.epoch){this.stop();this.onStatus('error','This browser could not read camera frames. Try Chrome, or play with A / L.');}return;}
    }
    this.timer=setTimeout(()=>this.loop(epoch),20);
  }
  draw(hand,side){
    const c=this.canvas,ctx=c.getContext('2d');ctx.clearRect(0,0,c.width,c.height);

    if(this.gesture==='punches'){
      ctx.lineWidth=2;ctx.font='bold 16px Arial';ctx.textAlign='center';ctx.textBaseline='middle';
      if(this.calibration?.kind==='punch')for(const [i,anchor] of this.calibration.anchors.entries()){
        ctx.strokeStyle=i===0?'#f67b4399':'#76c4c199';ctx.setLineDash([5,4]);ctx.beginPath();ctx.arc(anchor.x*c.width,anchor.y*c.height,22,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);
        ctx.beginPath();ctx.moveTo(anchor.x*c.width,anchor.y*c.height-25);ctx.lineTo(anchor.x*c.width,(anchor.y-anchor.scale*this.sensitivity/100)*c.height);ctx.stroke();
      }
      if(hand)for(const [i,center] of hand.centers.entries()){
        const x=center.x*c.width,y=center.y*c.height;ctx.fillStyle=hand.viewIssue?'#bfc3c0':i===0?'#f67b43':'#76c4c1';ctx.beginPath();ctx.arc(x,y,20,0,Math.PI*2);ctx.fill();ctx.fillStyle='#173341';ctx.fillText(i===0?'L':'R',x,y);
      }
      return;
    }

    if(!hand)return;
    const points=hand.points;ctx.lineWidth=3;ctx.lineCap='round';
    for(const ids of [[0,1,2,3,4],[0,5,6,7,8],[0,9,10,11,12],[0,13,14,15,16],[0,17,18,19,20],[5,9,13,17]]){ctx.strokeStyle=ids.includes(8)?'#f67b43':ids.includes(12)?'#76c4c1':'#ffffff70';ctx.beginPath();ids.forEach((id,i)=>{const p=points[id];i?ctx.lineTo((1-p.x)*c.width,p.y*c.height):ctx.moveTo((1-p.x)*c.width,p.y*c.height);});ctx.stroke();}
    for(const [finger,id] of [[0,8],[1,12]]){const point=points[id],tipX=(1-point.x)*c.width,tipY=point.y*c.height,x=tipX+(finger===0?-24:24),y=tipY-22;ctx.strokeStyle=finger===0?'#f67b43':'#76c4c1';ctx.beginPath();ctx.moveTo(tipX,tipY);ctx.lineTo(x,y);ctx.stroke();ctx.fillStyle=finger===0?'#f67b43':'#76c4c1';ctx.beginPath();ctx.arc(x,y,18,0,Math.PI*2);ctx.fill();ctx.fillStyle='#173341';ctx.font='bold 15px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(this.autoFoot?(finger===0?'I':'M'):(finger===0?'L':'R'),x,y);}
  }
  stop(){this.epoch++;clearTimeout(this.timer);this.worker?.terminate();this.worker=null;this.stream?.getTracks().forEach(t=>t.stop());this.stream=null;this.video.srcObject=null;this.ready=false;this.busy=false;this.lastVideo=-1;this.lastSeen=0;this.calibration=null;this.filteredValues=null;this.filteredPunch=null;this.triggers.reset();this.canvas.getContext('2d').clearRect(0,0,this.canvas.width,this.canvas.height);}
}
