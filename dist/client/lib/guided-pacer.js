import {paceBeatsBetween} from './guided-session.js';

// Schedule a short window on the same Web Audio clock as the practice timer.
// Pending cues are cancelled immediately on pause, mute, reset or navigation.
export class GuidedPacer {
  constructor() { this.spoken = new Map(); this.nodes=new Set(); this.session=null; this.cursor=0; }
  reset(session=null) { this.stop(); this.session=session; this.cursor=session?.snapshot().elapsed ?? 0; }
  stop() {
    for (const oscillator of this.nodes) { try { oscillator.stop(); } catch {} oscillator.disconnect(); }
    this.nodes.clear(); this.session=null;
  }
  tick(session, enabled=true, speakSides=true) {
    if (!enabled || session.since === null || session.clock.state !== 'running') { this.stop(); return; }
    if (this.session !== session) this.reset(session);
    const now=session.snapshot().elapsed;
    const from=Math.max(this.cursor,now+.01), to=now+.12;
    for (const beat of paceBeatsBetween(session.plan,from,to)) {
      const clock=session.clock, time=session.since+beat.time-session.elapsed;
      const clip = speakSides && this.spoken.get(beat.side);
      if (clip) {
        const source = clock.createBufferSource();
        source.buffer = clip;
        source.connect(this.output || clock.destination);
        source.onended = () => { this.nodes.delete(source); source.disconnect(); };
        this.nodes.add(source);
        source.start(time);
        continue;
      }
      const oscillator=clock.createOscillator(), gain=clock.createGain();
      oscillator.frequency.value=beat.side === 'Left' ? 520 : 650;
      gain.gain.setValueAtTime(0,time); gain.gain.linearRampToValueAtTime(.06,time+.008);
      gain.gain.linearRampToValueAtTime(0,time+.07);
      oscillator.connect(gain); gain.connect(this.output || clock.destination);
      oscillator.onended=()=>{this.nodes.delete(oscillator);oscillator.disconnect();gain.disconnect();};
      this.nodes.add(oscillator); oscillator.start(time); oscillator.stop(time+.08);
    }
    this.cursor=Math.max(this.cursor,to);
  }
}
