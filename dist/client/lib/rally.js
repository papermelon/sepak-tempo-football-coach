const DIFFICULTY={easy:{window:450,reach:.42,pace:1,returns:2,variation:2},intermediate:{window:300,reach:.32,pace:.91,returns:3,variation:3},hard:{window:200,reach:.24,pace:.82,returns:5,variation:3}};
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const footX=foot=>foot===0?-.32:.32;
const copy=value=>value?{...value}:null;

// A small arcade rally, driven only by the caller's elapsed match clock.
// Pause by ceasing to advance that clock; no timers or wall-clock reads live here.
export class RallyMatch {
  constructor({difficulty='easy',ball={},winningScore=5,startTime=0,seed=1}={}){
    if(!DIFFICULTY[difficulty])throw new Error('Unknown rally difficulty.');
    if(!Number.isFinite(startTime)||!Number.isInteger(winningScore)||winningScore<1)throw new Error('Invalid rally settings.');
    this.rules=DIFFICULTY[difficulty];this.windowMs=Math.round(this.rules.window*clamp(ball.timingScale??1,.5,1.5));
    this.flightMs=1800*this.rules.pace/Math.sqrt(clamp(ball.hang??1,.6,1.5));
    this.arc=Math.max(.38,(ball.arc??.36)*1.4);this.winningScore=winningScore;
    this.randomState=seed>>>0;this.time=startTime;this.score=[0,0];this.winner=null;this.rally=0;this.longestRally=0;this.serial=0;
    this.lastEvent=null;this.lastContact=null;this.pointIndex=0;this.feeds=0;this.aiReturns=0;this.playerX=0;
    this.phase='serve';this.serveAt=startTime+1800;this.message='Computer serves. Get ready.';
    this.parked={x:0,z:.86,height:.16};this._preparePoint();
  }
  _random(){this.randomState=(Math.imul(this.randomState,1664525)+1013904223)>>>0;return this.randomState/4294967296;}
  _preparePoint(){this.aiReturns=0;this.aiLimit=this.rules.returns+Math.floor(this._random()*this.rules.variation);this.rally=0;}
  _event(type,side,time,details={}){
    const event={serial:++this.serial,type,side,time,...details};this.lastEvent=event;
    if(type==='hit'||type==='serve')this.lastContact=event;
    return event;
  }
  setPlayerX(x){if(Number.isFinite(x))this.playerX=clamp(x,-.75,.75);return this.playerX;}
  _humanFoot(){return this.flight.to.x<=this.playerX?0:1;}
  _inReach(foot){return Math.abs(this.flight.to.x-(this.playerX+footX(foot)))<=this.rules.reach;}
  _launch(receiver,from,time,foot,targetX=footX(foot)){
    const duration=this.flightMs*(.94+this._random()*.12);
    this.flight={from:{...from},to:{x:clamp(targetX,-.9,.9),z:receiver===0?.12:.86,height:.16},startAt:time,contactAt:time+duration,receiver,foot};
    this.phase=receiver===0?'to-human':'to-ai';this.message=receiver===0?(foot===0?'Left foot next':'Right foot next'):'Computer is returning';
  }
  _serve(time){
    this._event('serve',1,time,{foot:0});
    this._launch(0,{x:0,z:.86,height:.16},time,this.feeds++%2);
  }
  _ballAt(time){
    if(this.phase==='serve'||this.phase==='finished')return {...this.parked,state:this.phase};
    if(this.phase==='human-miss'||this.phase==='ai-miss'){
      const t=clamp((time-this.missAt)/450,0,1);
      return {x:this.missFrom.x,z:this.missFrom.z+(this.missedSide===0?-.04:.04)*t,height:this.missFrom.height*(1-t),state:this.phase};
    }
    const f=this.flight,u=clamp((time-f.startAt)/(f.contactAt-f.startAt),0,1);
    const late=f.receiver===0?clamp((time-f.contactAt)/this.windowMs,0,1):0;
    return {x:f.from.x+(f.to.x-f.from.x)*u,z:f.from.z+(f.to.z-f.from.z)*u-late*.035,height:Math.max(0,(f.from.height+(f.to.height-f.from.height)*u+Math.sin(Math.PI*u)*this.arc)*(1-late)),state:this.phase};
  }
  _miss(side,time){
    this.missFrom=this._ballAt(time);this.missAt=time;this.missedSide=side;this.phase=side===0?'human-miss':'ai-miss';
    this.message=side===0?'Missed. Computer point.':'Computer missed. Your point!';
    this._event('miss',side,time,{foot:side===0?this._humanFoot():this.flight.foot,reason:side===0?'no-return':'computer-miss'});
  }
  _point(time){
    const side=1-this.missedSide;this.score[side]++;this.pointIndex++;this.parked=this._ballAt(time);
    if(this.score[side]>=this.winningScore){this.winner=side;this.phase='finished';this.message=side===0?'You win!':'Computer wins';this._event('finish',side,time,{score:[...this.score]});return;}
    this._event('point',side,time,{score:[...this.score]});this.phase='serve';this.serveAt=time+1700;
    this.message=side===0?'Your point! Computer serves next.':'Computer point. Next serve.';this.parked={x:0,z:.86,height:.16};this._preparePoint();
  }
  _boundary(){
    if(this.phase==='serve')return this.serveAt;
    if(this.phase==='to-human')return this.flight.contactAt+this.windowMs;
    if(this.phase==='to-ai')return this.flight.contactAt;
    if(this.phase==='human-miss'||this.phase==='ai-miss')return this.missAt+450;
    return Infinity;
  }
  update(timeMs){
    if(!Number.isFinite(timeMs))throw new Error('Rally time must be finite.');
    if(timeMs<this.time)return this.snapshot();
    let boundary;
    while((boundary=this._boundary())<=timeMs){
      this.time=boundary;
      if(this.phase==='serve')this._serve(boundary);
      else if(this.phase==='to-human')this._miss(0,boundary);
      else if(this.phase==='to-ai'){
        if(this.aiReturns>=this.aiLimit)this._miss(1,boundary);
        else{const from=this._ballAt(boundary);this.aiReturns++;this.rally++;this.longestRally=Math.max(this.longestRally,this.rally);this._event('hit',1,boundary,{foot:this.flight.foot,quality:'good'});const foot=this.feeds++%2,targetX=(foot===0?-1:1)*(.25+this._random()*.65);this._launch(0,from,boundary,foot,targetX);}
      }else this._point(boundary);
    }
    this.time=timeMs;return this.snapshot();
  }
  kick(side,timeMs=this.time,aim=0){
    if(side!==0&&side!==1)return {accepted:false,reason:'invalid-foot',snapshot:this.snapshot()};
    if(!Number.isFinite(timeMs))return {accepted:false,reason:'invalid-time',snapshot:this.snapshot()};
    this.update(Math.max(this.time,timeMs));
    const reject=reason=>({accepted:false,reason,snapshot:this.snapshot()});
    if(this.winner!==null)return reject('finished');
    if(this.phase!=='to-human')return reject('not-your-turn');
    if(timeMs<this.flight.startAt)return reject('stale-time');
    const delta=timeMs-this.flight.contactAt;
    if(delta < -this.windowMs)return reject('too-early');
    if(delta>=this.windowMs)return reject('too-late');
    if(side!==this._humanFoot())return reject('wrong-foot');
    if(!this._inReach(side))return reject('out-of-reach');
    const from=this._ballAt(this.time),quality=Math.abs(delta)<=this.windowMs*.35?'perfect':'good';
    const direction=Number.isFinite(aim)?clamp(aim,-1,1):0,targetX=clamp((this.flight.to.x-this.playerX)*.9+direction*.55,-.9,.9);
    this.rally++;this.longestRally=Math.max(this.longestRally,this.rally);
    const event=this._event('hit',0,this.time,{foot:side,quality,deltaMs:delta});
    this._launch(1,from,this.time,targetX<=0?0:1,targetX);
    return {accepted:true,reason:'hit',quality,event:{...event},snapshot:this.snapshot()};
  }
  snapshot(){
    const f=this.phase==='to-human'?this.flight:null;
    const foot=f?this._humanFoot():null,inReach=f?this._inReach(foot):false;
    const opponent=this.phase==='serve'||!this.flight?{x:0,foot:0}:this.flight.receiver===1?{x:this.flight.to.x,foot:this.flight.foot}:{x:this.flight.from.x,foot:this.lastContact?.side===1?this.lastContact.foot:0};
    return {time:this.time,phase:this.phase,ball:this._ballAt(this.time),target:f?{foot,x:f.to.x,inReach,contactAt:f.contactAt,untilContact:f.contactAt-this.time,windowMs:this.windowMs,canHit:inReach&&this.time>=f.contactAt-this.windowMs&&this.time<f.contactAt+this.windowMs}:null,
      player:{x:this.playerX},opponent,score:[...this.score],serve:this.phase==='serve'?{at:this.serveAt,inMs:Math.max(0,this.serveAt-this.time),side:1}:null,message:this.message,winner:this.winner,rally:this.rally,longestRally:this.longestRally,lastContact:copy(this.lastContact),lastEvent:copy(this.lastEvent)};
  }
}

export const createRally=options=>new RallyMatch(options);
