import {BALLS} from './equipment.js';
export const DURATIONS=[15,30,60];
export const DIFFICULTIES=[
  {id:'easy',name:'Easy',spacing:2,hint:'Wide hit window · one kick every 2 beats',camera:[240,450,550],keyboard:[200,360,450]},
  {id:'intermediate',name:'Intermediate',spacing:2,hint:'Standard timing · one kick every 2 beats',camera:[170,310,380],keyboard:[110,230,300]},
  {id:'hard',name:'Hard',spacing:1,hint:'Tight timing · one kick every beat',camera:[140,240,300],keyboard:[90,170,240]},
];
export function makeChart(mode='easy',track={id:'terracotta-80',title:'Terracotta groove',bpm:80},durationSeconds=60) {
  if(!DURATIONS.includes(durationSeconds))throw new Error('Choose a 15, 30 or 60 second round.');
  const difficulty=DIFFICULTIES.find(d=>d.id===mode);
  if(!difficulty)throw new Error('Unknown difficulty.');
  const durationMs=durationSeconds*1000;
  const notes=[];
  const beat=60000/track.bpm,spacing=beat*difficulty.spacing;
  for(let time=4*beat,i=0;time<durationMs-1500;time=4*beat+(++i)*spacing) {
    const side=mode==='hard'?[0,1,0,1,0,0,1,1][i%8]:i%2;
    notes.push({id:`touch-${i}`,timeMs:time,action:side===0?'LEFT_SOLE':'RIGHT_SOLE'});
  }
  return {schemaVersion:1,id:`clay-${track.id}-${mode}-${durationSeconds}-v3`,trackId:track.id,title:track.title,difficulty:mode,durationMs,notes};
}
export function rulesFor(source,ball=BALLS[0],mode='easy') {
  const scale=ball.timingScale;
  const difficulty=DIFFICULTIES.find(d=>d.id===mode);if(!difficulty)throw new Error('Unknown difficulty.');
  const [perfect,great,miss]=difficulty[source==='camera'?'camera':'keyboard'];
  return {perfectMs:Math.round(perfect*scale),greatMs:Math.round(great*scale),missMs:Math.round(miss*scale),perfectPoints:1000,greatPoints:600,minimumConfidence:0.5};
}

export function nextFoot(notes,judgements){
  const resolved=new Set(judgements.map(j=>j.noteId)),next=notes.find(n=>!resolved.has(n.id));
  return next?next.action==='LEFT_SOLE'?0:1:null;
}

// Easy webcam mode holds a slightly early gesture for at most 175 ms.
// It still earns Great, never Perfect, and cannot select a different foot.
export function bufferedKickTime(notes,judgements,foot,time,rules){
  const resolved=new Set(judgements.map(j=>j.noteId)),next=notes.find(n=>!resolved.has(n.id));
  if(!next||next.action!==(foot===0?'LEFT_SOLE':'RIGHT_SOLE'))return null;
  const early=next.timeMs-time;
  return early>rules.greatMs&&early<=rules.greatMs+160?next.timeMs-rules.greatMs+15:null;
}
