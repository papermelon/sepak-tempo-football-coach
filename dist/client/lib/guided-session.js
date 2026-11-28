// Authored guidance only. No perception, rep counting or reward input.
export const DRILL = Object.freeze({id:'inside-touches', name:'Alternating inside touches'});
export const PACES = Object.freeze([
  Object.freeze({id:'slow', label:'Slow', bpm:40}),
  Object.freeze({id:'comfortable', label:'Comfortable', bpm:60}),
  Object.freeze({id:'quicker', label:'Quicker', bpm:80}),
]);

// One five-second count-in and one short work interval for between-round coaching.
export function practicePlan({pace='comfortable'}={}) {
  const selected = PACES.find(item => item.id === pace) ?? PACES[1];
  return {drill: DRILL, pace: selected, workSeconds: 15, seconds: 20, intervals: [
    {id: 'ready', seconds: 5, work: false},
    {id: 'practice', seconds: 15, work: true},
  ]};
}

export function sessionAt(seconds, plan=practicePlan()) {
  const elapsed = Math.max(0, Math.min(plan.seconds, seconds));
  let start=0, practiceSeconds=0, interval=plan.intervals.at(-1), remaining=0, intervalElapsed=0;
  for (const step of plan.intervals) {
    const spent=Math.max(0,Math.min(step.seconds,elapsed-start));
    if (step.work) practiceSeconds+=spent;
    if (elapsed >= start && elapsed < start+step.seconds) { interval=step; remaining=step.seconds-spent; intervalElapsed=spent; }
    start+=step.seconds;
  }
  const complete=elapsed >= plan.seconds;
  const cue=plan.pace.bpm>0 && interval.work && !complete ? (Math.floor(intervalElapsed*plan.pace.bpm/60)%2 === 0 ? 'Left' : 'Right') : null;
  return {elapsed, interval, remaining, practiceSeconds, complete, cue};
}

// Future authored cue times in a half-open window; never replay missed beats.
export function paceBeatsBetween(plan, from, to) {
  if(!plan.pace.bpm)return [];
  const beats=[], period=60/plan.pace.bpm;
  let start=0;
  for (const interval of plan.intervals) {
    if (interval.work) {
      const first=Math.max(0,Math.ceil((from-start)/period));
      for (let n=first; n*period < interval.seconds; n++) {
        const time=start+n*period;
        if (time >= to) break;
        if (time >= from) beats.push({time, side:n%2 === 0 ? 'Left' : 'Right'});
      }
    }
    start+=interval.seconds;
  }
  return beats;
}

export function adjacentPace(id, direction) {
  const index=Math.max(0,PACES.findIndex(pace=>pace.id === id));
  return PACES[Math.max(0,Math.min(PACES.length-1,index+direction))];
}

export class GuidedSession {
  constructor(clock, plan=practicePlan()) { this.clock=clock; this.plan=plan; this.elapsed=0; this.since=null; }
  start() { if (this.since === null && this.elapsed < this.plan.seconds) this.since=this.clock.currentTime; }
  snapshot() { return sessionAt(this.elapsed+(this.since === null ? 0 : Math.max(0,this.clock.currentTime-this.since)),this.plan); }
  pause() { this.elapsed=this.snapshot().elapsed; this.since=null; }
}
