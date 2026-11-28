const PALM=[0,5,9,13,17];
const distance=(a,b)=>Math.hypot((a.x-b.x)*4/3,a.y-b.y);

export function palmCenter(points){
  if(!Array.isArray(points)||points.length!==21||points.some(p=>!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)))return null;
  const scale=(distance(points[0],points[9])+distance(points[5],points[17]))/2;
  if(scale<.025)return null;
  return {x:1-PALM.reduce((sum,i)=>sum+points[i].x,0)/PALM.length,y:PALM.reduce((sum,i)=>sum+points[i].y,0)/PALM.length,scale};
}

export function measurePunches(hands,calibration){
  if(!Array.isArray(hands)||hands.length!==2)return null;
  const centers=hands.map(hand=>palmCenter(hand.landmarks));
  if(centers.some(c=>!c))return null;
  // Screen lanes, not detector order or handedness, determine the two feet.
  centers.sort((a,b)=>a.x-b.x);
  const [left,right]=centers,span=right.x-left.x;
  let viewIssue=span*4/3<Math.max(.14,(left.scale+right.scale)*.65)?'Keep your fists apart, one on each side':null;
  if(calibration?.kind==='punch'){
    const [a,b]=calibration.anchors,mid=(a.x+b.x)/2,margin=Math.min(.045,(b.x-a.x)*.15);
    if(left.x>=mid-margin||right.x<=mid+margin)viewIssue='Keep each fist on its own side';
    if(centers.some((c,i)=>Math.abs(c.x-calibration.anchors[i].x)>Math.max(.12,(b.x-a.x)*.45)))viewIssue='Bring your fists back near their resting markers';
    if(centers.some((c,i)=>c.scale/calibration.anchors[i].scale<.5||c.scale/calibration.anchors[i].scale>1.8))viewIssue='Keep your hands at the same distance from the camera';
  }
  return {centers,values:centers.map(c=>-c.y*180),viewIssue};
}

export function learnPunchRest(hand,averagedValues=hand?.values){
  if(!hand||hand.viewIssue||hand.centers?.length!==2||!averagedValues||averagedValues.some(v=>!Number.isFinite(v)))return {error:'Hold both fists low and apart in view, then try again.'};
  const anchors=hand.centers.map((c,i)=>({...c,y:-averagedValues[i]/180}));
  if(anchors.some(c=>c.y<c.scale*.8))return {error:'Lower your fists a little so there is room to punch upward.'};
  return {kind:'punch',anchors};
}

export function punchProgress(hand,calibration){
  if(!hand||hand.viewIssue||calibration?.kind!=='punch')return [null,null];
  return hand.centers.map((center,i)=>(calibration.anchors[i].y-center.y)/calibration.anchors[i].scale);
}

const fresh=()=>({armed:false,restSince:null,candidate:null,last:-Infinity});
export class PunchTriggers {
  constructor(){this.reset();}
  reset(){this.previous=-Infinity;this.slots=[fresh(),fresh()];}
  get armed(){return this.slots.every(s=>s.armed&&s.restSince!==null);}
  update(progress,time,threshold=.55){
    if(!Number.isFinite(time)||time<=this.previous)return [];
    if(time-this.previous>300)this.slots=[fresh(),fresh()];
    this.previous=time;
    const hits=[];
    for(let side=0;side<2;side++){
      const amount=progress?.[side];
      if(amount===null||!Number.isFinite(amount)){this.slots[side]=fresh();continue;}
      const state=this.slots[side];
      if(amount<.2){state.restSince??=time;if(time-state.restSince>=120)state.armed=true;}else state.restSince=null;
      if(state.armed&&amount>=threshold)state.candidate??=time;else state.candidate=null;
      if(state.candidate!==null&&time-state.candidate>=35&&time-state.last>=260){hits.push({side,time:state.candidate});state.armed=false;state.candidate=null;state.last=time;}
    }
    return hits;
  }
}
