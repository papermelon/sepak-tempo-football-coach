const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const valid=points=>Array.isArray(points)&&points.length===21&&points.every(p=>p&&[p.x,p.y,p.z??0].every(Number.isFinite));
function angle(a,b,c){const u=[a.x-b.x,a.y-b.y,(a.z??0)-(b.z??0)],v=[c.x-b.x,c.y-b.y,(c.z??0)-(b.z??0)],length=Math.hypot(...u)*Math.hypot(...v);return length<1e-8?null:Math.acos(clamp(u.reduce((sum,n,i)=>sum+n*v[i],0)/length,-1,1))*180/Math.PI;}
export function measureFingers(points,worldPoints,separateFingers=true){
  if(!valid(points))return null;
  // World landmarks use the same units on all axes, avoiding camera-aspect distortion.
  const geometry=valid(worldPoints)?worldPoints:points.map(p=>({...p,y:p.y*.75}));
  const values=[[5,6,8],[9,10,12]].map(([base,joint,tip])=>{const a=angle(geometry[0],geometry[base],geometry[joint]),b=angle(geometry[base],geometry[joint],geometry[tip]);return a===null||b===null?null:clamp(a+b-180,0,180);});
  if(values.some(v=>v===null))return null;
  const distance=(a,b)=>Math.hypot(a.x-b.x,(a.y-b.y)*.75),scale=(distance(points[0],points[9])+distance(points[5],points[17]))/2;
  const viewIssue=scale<.015?'Bring your hand a little closer':separateFingers&&distance(points[8],points[12])/scale<.2?'Separate your two fingertips slightly':null;
  return {values,points,x:1-points[0].x,y:points[0].y,viewIssue};
}
export function validateExtension(rest,pose,finger){
  const name=finger===0?'index':'middle',delta=pose[finger]-rest[finger],other=pose[1-finger]-rest[1-finger];
  if(delta<8)return `Straighten your ${name} finger from its curled rest, then try again.`;
  if(other>delta*.9)return `The other finger extended too. Keep it curled while you straighten your ${name}.`;
  return null;
}
export function learnBends(rest,index,middle){
  const left=rest.map((v,i)=>v-index[i]),right=rest.map((v,i)=>v-middle[i]);
  const determinant=left[0]*right[1]-left[1]*right[0];
  const error=validateExtension(rest,index,0)||validateExtension(rest,middle,1);if(error)return {error};
  if(Math.abs(determinant)/(Math.hypot(...left)*Math.hypot(...right))<.3)return {error:'Those movements looked too similar. Keep the other finger curled and try again.'};
  return {rest,left,right,determinant};
}
export function learnSingleMove(rest,extended){
  const range=Math.max(...extended.map((v,i)=>v-rest[i]));
  return range<8?{error:'Extend either finger a little farther from rest, then try again.'}:{kind:'single',rest,range};
}
export function captureCalibrationPose(poses,step,values){
  // A new rest or index pose invalidates the following poses that depended on it.
  return [...poses.slice(0,step),[...values]];
}
export function rebaseRest(calibration,rest,threshold=.55){
  if(!calibration||rest.length!==2||rest.some(v=>!Number.isFinite(v)))return {error:'Set your finger movement first.'};
  const room=rest.map(v=>180-v);
  if(calibration.kind==='single'?Math.max(...room)<Math.max(8,calibration.range*threshold):room.some((r,i)=>r<Math.max(8,Math.abs(i===0?calibration.left[0]:calibration.right[1])*threshold)))return {error:'Curl a little more so there is room to extend, then retry.'};
  return {...calibration,rest:[...rest]};
}
export function bendProgress(values,calibration){
  if(values&&calibration?.kind==='single')return values.map((v,i)=>Math.max(0,(v-calibration.rest[i])/calibration.range));
  if(!values||!calibration?.determinant)return [null,null];
  const [x,y]=calibration.rest.map((v,i)=>v-values[i]),{left,right,determinant}=calibration;
  // Unmix the small accompanying movement of the neighbouring finger learned in warm-up.
  const progress=[(x*right[1]-y*right[0])/determinant,(left[0]*y-left[1]*x)/determinant];
  return progress.map((p,i)=>values[i]<=calibration.rest[i]?Math.min(0,p):p);
}
export class FingerTriggers {
  get atRest(){return this.armed&&this.restSince!==null;}
  constructor(){this.reset();}
  reset(){this.previous=-Infinity;this.armed=false;this.restSince=null;this.candidate=null;this.last=-Infinity;}
  update(progress,time,threshold=.55,autoFoot=false){
    if(!Number.isFinite(time)||time<=this.previous)return null;
    if(time-this.previous>300){this.armed=false;this.restSince=null;this.candidate=null;}
    this.previous=time;
    if(!progress||progress.some(p=>p===null||!Number.isFinite(p))){this.armed=false;this.restSince=null;this.candidate=null;return null;}
    if(progress.every(p=>p<.23)){this.restSince??=time;if(time-this.restSince>=100)this.armed=true;}else this.restSince=null;
    const side=progress[0]>=progress[1]?0:1,other=1-side;
    const distinct=progress[side]>=threshold&&(autoFoot||progress[side]-progress[other]>.22);
    const candidateSide=autoFoot?0:side;
    if(this.armed&&distinct){if(this.candidate?.side!==candidateSide)this.candidate={side:candidateSide,time};}else this.candidate=null;
    if(this.candidate&&time-this.candidate.time>=35&&time-this.last>=200){const hit=this.candidate;this.armed=false;this.candidate=null;this.last=time;return hit;}
    return null;
  }
}
