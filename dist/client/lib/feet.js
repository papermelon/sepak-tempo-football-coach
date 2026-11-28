// Experimental in-place foot lifts. These landmarks do not establish ball contact
// or movement quality. Thresholds are candidate controller settings, not a tested
// estimate of recognition accuracy on a physical camera.
const FEET=[[27,29,31],[28,30,32]];
const BODY=[0,11,12,23,24,25,26,...FEET.flat()];
const CONFIDENCE=.7;
const LIFT=.13,RELEASE=.045,REST_MS=200,CONFIRM_MS=45,MAX_GAP_MS=250;
const distance=(a,b,aspect)=>Math.hypot((a.x-b.x)*aspect,a.y-b.y);
const center=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
const finitePoint=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
const certain=p=>finitePoint(p)&&Number.isFinite(p.visibility)&&p.visibility>=CONFIDENCE&&(p.presence===undefined||(Number.isFinite(p.presence)&&p.presence>=CONFIDENCE));
const framed=p=>certain(p)&&p.x>=.015&&p.x<=.985&&p.y>=.015&&p.y<=.985;
const fresh=()=>({armed:false,candidate:null,sample:null,last:-Infinity});

function measure(poses,aspect){
  if(!Array.isArray(poses)||poses.length!==1)return {issue:poses?.length>1?'Keep just one person in view.':'Step into view with your whole body visible.',visible:[false,false]};
  const p=poses[0]?.landmarks;
  if(!Array.isArray(p)||p.length!==33)return {issue:'Keep your whole body and both feet in view.',visible:[false,false]};
  const visible=FEET.map(ids=>ids.every(i=>framed(p[i])));
  if(BODY.some(i=>!framed(p[i])))return {issue:'Show your head, hips and both whole feet clearly.',visible};
  const hip=center(p[23],p[24]),shoulder=center(p[11],p[12]);
  const legs=[distance(p[23],p[25],aspect)+distance(p[25],p[27],aspect),distance(p[24],p[26],aspect)+distance(p[26],p[28],aspect)];
  const scale=(legs[0]+legs[1])/2,torso=distance(hip,shoulder,aspect);
  if(scale<.15||torso<.08||p[0].y>=shoulder.y||shoulder.y>=hip.y)return {issue:'Stand upright with your full body in view.',visible};
  // Positive anatomical spans distinguish front-facing from back-facing landmarks.
  // Width also rejects a side-on torso, where left/right feet are easily occluded.
  if((p[11].x-p[12].x)*aspect<torso*.5||(p[23].x-p[24].x)*aspect<torso*.3||(p[27].x-p[28].x)*aspect<scale*.12)
    return {issue:'Face the camera with your feet slightly apart.',visible};
  return {points:p.map(q=>finitePoint(q)?{x:q.x,y:q.y}:null),hip,shoulder,scale,torso,aspectRatio:aspect,visible};
}

function neutral(m){
  const p=m.points,s=m.scale,a=m.aspectRatio;
  if(Math.abs(p[27].y-p[28].y)>s*.08||Math.abs(p[29].y-p[30].y)>s*.09||Math.abs(p[31].y-p[32].y)>s*.09)return false;
  return [0,1].every(side=>{
    const h=p[23+side],k=p[25+side],ankle=p[27+side];
    return ankle.y-h.y>s*.78&&k.y-h.y>s*.2&&ankle.y-k.y>s*.2&&Math.abs(k.x-(h.x+ankle.x)/2)*a<s*.18;
  });
}

function stable(a,b){
  return Math.abs(a.scale/b.scale-1)<.05&&BODY.every(i=>distance(a.points[i],b.points[i],a.aspectRatio)<b.scale*.045);
}

function average(samples){
  const count=samples.length,last=samples[count-1].measurement;
  const points=last.points.map((p,i)=>p?{
    x:samples.reduce((sum,s)=>sum+s.measurement.points[i].x,0)/count,
    y:samples.reduce((sum,s)=>sum+s.measurement.points[i].y,0)/count
  }:null);
  return {kind:'feet',points,hip:center(points[23],points[24]),shoulder:center(points[11],points[12]),
    scale:samples.reduce((sum,s)=>sum+s.measurement.scale,0)/count,
    torso:samples.reduce((sum,s)=>sum+s.measurement.torso,0)/count,
    aspectRatio:last.aspectRatio};
}

function motion(m,rest,allowSideSteps){
  const p=m.points,s=rest.scale,a=m.aspectRatio;
  const rise=FEET.map(ids=>ids.map(i=>(rest.points[i].y-p[i].y)/s));
  const progress=rise.map(values=>Math.min(...values));
  const down=rise.map(values=>values.every(value=>Math.abs(value)<RELEASE));
  // Rally steers from the mirrored hip displacement. Measure kicks relative to
  // that displacement so a grounded sidestep cannot fire either foot.
  const shiftX=allowSideSteps ? m.hip.x-rest.hip.x : 0;
  const lateral=-(shiftX*a/s);
  const lateralPosition=Math.abs(lateral)<.035 ? 0 : Math.max(-.75,Math.min(.75,lateral*1.9));
  let issue=null;
  if(Math.abs(m.torso/rest.torso-1)>.12||Math.abs(m.scale/s-1)>.16)
    issue='Keep the camera fixed and stay at your standing distance.';
  // Vertical body translation can imitate two raised feet. Sideways translation
  // and changed foot lanes are repositioning, not this in-place controller.
  if(Math.abs(m.hip.y-rest.hip.y)>s*.075||Math.abs(m.shoulder.y-rest.shoulder.y)>s*.10||
    Math.abs(m.hip.x-rest.hip.x)*a>s*(allowSideSteps ? .75 : .18)||Math.abs(m.shoulder.x-rest.shoulder.x-shiftX)*a>s*.20)
    issue='Return to your standing markers or set your rest again.';
  if(FEET.flat().some(i=>Math.abs(p[i].x-rest.points[i].x-shiftX)*a>s*.16))
    issue='Lift in place; return your feet to their standing markers.';
  if(progress.every(value=>value>RELEASE))issue='Lift one foot at a time; keep the other foot down.';
  return {progress,down,issue,lateralPosition};
}

function touchPose(m,rest,progress,previous) {
    // The mirror also follows low, sideways inside touches. These visual poses
    // do not emit kicks or claim that the player made contact with the ball.
    
    const displacement = progress.map((rise,side) => {
      const ankle = 27 + side;
      const lateral = (m.points[ankle].x-m.hip.x) - (rest.points[ankle].x-rest.hip.x);
      return Math.max(0,rise,Math.abs(lateral)*m.aspectRatio/rest.scale);
    });
    const lead = displacement[0] >= displacement[1] ? 0 : 1;
    const threshold = previous === lead ? RELEASE : .075;
    const mirrorValid = Math.abs(m.scale/rest.scale-1)<.18 && Math.abs(m.torso/rest.torso-1)<.18;
    const mirroredFoot = mirrorValid && displacement[lead] >= threshold && displacement[lead]-displacement[1-lead] > .025 ? lead : null;
    return {tracking:mirrorValid,mirroredFoot};
}

export class FootInput {
  constructor(){
    this.allowSideSteps=false;this._calibration=null;this._lastTime=-Infinity;this._capturing=false;this._samples=[];
    this._state={events:[],progress:[null,null],visible:[false,false],readySides:[false,false],issue:'Set your standing position first.',calibration:null,capturing:false};
    this._disarm();
  }
  get calibrated(){return this._calibration!==null;}
  get calibration(){return this._calibration;}
  get readySides(){return this._state.readySides.slice();}
  get capturing(){return this._capturing;}
  _disarm(){this._slots=[fresh(),fresh()];this._restSince=null;}
  _publish(fields={}){
    this._state={...this._state,events:[],tracking:false,mirroredFoot:null,lateralPosition:0,...fields,calibration:this._calibration,capturing:this._capturing};
    return this._state;
  }
  reset({clearCalibration=false}={}){
    this._disarm();this._samples=[];this._capturing=false;
    if(clearCalibration)this._calibration=null;
    return this._publish({progress:[null,null],visible:[false,false],readySides:[false,false],issue:this.calibrated?'Stand with both feet down to get ready.':'Set your standing position first.'});
  }
  captureRest(){
    this.reset({clearCalibration:true});this._capturing=true;
    return this._publish({issue:'Stand still with both feet down and your whole body in view.'});
  }
  update({poses,timestamp,aspectRatio=4/3}={}){
    if(!Number.isFinite(timestamp)||timestamp<=this._lastTime)return {...this._state,events:[]};
    const gap=timestamp-this._lastTime;this._lastTime=timestamp;
    if(gap>MAX_GAP_MS){this._disarm();this._samples=[];}
    if(!Number.isFinite(aspectRatio)||aspectRatio<=0){
      this._disarm();this._samples=[];
      return this._publish({progress:[null,null],visible:[false,false],readySides:[false,false],issue:'Camera dimensions are not ready.'});
    }
    if(this.calibrated&&Math.abs(aspectRatio/this._calibration.aspectRatio-1)>.01){
      this.reset({clearCalibration:true});
      return this._publish({issue:'Camera view changed. Set your standing position again.'});
    }
    const m=measure(poses,aspectRatio);
    if(m.issue){
      this._disarm();this._samples=[];
      return this._publish({progress:[null,null],visible:m.visible,readySides:[false,false],issue:m.issue});
    }
    if(this._capturing){
      if(!neutral(m)){
        this._samples=[];
        return this._publish({progress:[null,null],visible:m.visible,readySides:[false,false],issue:'Put both feet down and stand comfortably upright.'});
      }
      const first=this._samples[0],previous=this._samples.at(-1);
      if(first&&(Math.abs(m.aspectRatio/first.measurement.aspectRatio-1)>.01||!stable(m,first.measurement)||timestamp-previous.timestamp>180))this._samples=[];
      this._samples.push({measurement:m,timestamp});
      if(timestamp-this._samples[0].timestamp>=450&&this._samples.length>=8){
        this._calibration=average(this._samples);this._capturing=false;this._samples=[];this._disarm();
        return this._publish({progress:[0,0],visible:m.visible,readySides:[false,false],issue:'Standing position set. Keep both feet down briefly.'});
      }
      return this._publish({progress:[null,null],visible:m.visible,readySides:[false,false],issue:'Hold still while we learn your standing position.'});
    }
    if(!this.calibrated)return this._publish({progress:[null,null],visible:m.visible,readySides:[false,false],issue:'Set your standing position first.'});
    const movement=motion(m,this._calibration,this.allowSideSteps),{progress,down}=movement;
    const visual = this.mirrorTouches ? touchPose(m,this._calibration,progress,this._state.mirroredFoot) : {};
    if(movement.issue){
      this._disarm();
      return this._publish({progress,visible:m.visible,readySides:[false,false],...visual,issue:movement.issue});
    }
    if(down.every(Boolean)){
      this._restSince??=timestamp;
      if(timestamp-this._restSince>=REST_MS)this._slots.forEach(slot=>{slot.armed=true;});
    }else this._restSince=null;
    const events=[];
    for(let side=0;side<2;side++){
      const slot=this._slots[side],amount=progress[side],prior=slot.sample;
      if(slot.armed&&amount>=LIFT&&down[1-side]){
        if(!slot.candidate){
          const time=prior&&prior.amount<LIFT&&amount>prior.amount
            ?prior.time+(timestamp-prior.time)*(LIFT-prior.amount)/(amount-prior.amount):timestamp;
          slot.candidate={time,seenAt:timestamp};
        }
        if(timestamp-slot.candidate.seenAt>=CONFIRM_MS&&timestamp-slot.last>=300){
          events.push({side,time:slot.candidate.time});slot.last=timestamp;slot.armed=false;slot.candidate=null;
        }
      }else slot.candidate=null;
      slot.sample={amount,time:timestamp};
    }
    events.sort((a,b)=>a.time-b.time||a.side-b.side);
    const readySides=this._slots.map((slot,side)=>slot.armed&&down[side]);
    // Mirror a visible lift through its hold and release, independently of kick events.
    const mirroredFoot = progress.findIndex((height, side) =>
      down[1-side] && height >= (this._state.mirroredFoot === side ? RELEASE : .075));
    return this._publish({events,progress,visible:m.visible,readySides,tracking:true,lateralPosition:movement.lateralPosition,
      mirroredFoot:mirroredFoot < 0 ? null : mirroredFoot,...visual,
      issue:readySides.every(Boolean)?null:events.length?null:'Lower both feet to get ready for the next lift.'});
  }
}
