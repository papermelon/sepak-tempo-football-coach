import {BALLS} from './equipment.js';
const clamp=v=>Math.min(1,Math.max(0,v));
const sideOf=note=>note.action==='LEFT_SOLE'?0:1;
// The scored ledger owns the flight: no successful judgement, no upward bounce.
export function ballFlight(notes,judgements,time,missWindow,ball=BALLS[0]){
  const resolved=new Set(judgements.map(j=>j.noteId));
  const target=notes.find(n=>!resolved.has(n.id));
  const last=judgements.at(-1),previous=last&&notes.find(n=>n.id===last.noteId);
  const elapsed=last?Math.max(0,time-last.judgedAtMs):0;
  if(last?.judgement==='MISS'&&elapsed<260)return {side:sideOf(previous),x:sideOf(previous),height:-.22*(elapsed/260)**2,opacity:1-elapsed/350,state:'miss',target:null};
  if(!target)return {side:previous?sideOf(previous):0,x:previous?sideOf(previous):0,height:last?.judgement==='MISS'?-.3:.28*Math.sin(Math.PI*clamp(elapsed/550)),opacity:last?.judgement==='MISS'?0:1,state:'finished',target:null};
  const side=sideOf(target),hit=last&&last.judgement!=='MISS';
  const start=hit?last.judgedAtMs:last?last.judgedAtMs+260:Math.max(0,target.timeMs-1500);
  const launch=hit?ballFlight(notes,judgements.slice(0,-1),last.judgedAtMs,missWindow,ball):null;
  const p=clamp((time-start)/Math.max(1,target.timeMs-start));
  const late=Math.max(0,time-target.timeMs)/missWindow;
  return {side,x:hit?launch.x+(side-launch.x)*p:side,height:late>0?-.055*late:hit?launch.height*(1-p)+ball.arc*Math.sin(Math.PI*p)**ball.hang:ball.feedHeight*(1-p**ball.dropPower),opacity:1,state:late>0?'contact':hit?'flight':'feed',target};
}
