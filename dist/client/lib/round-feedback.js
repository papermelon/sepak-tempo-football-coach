// Use only the pose displayed by the mirror. A held pose is not a ball contact.
export class RoundFeedback {
  constructor() {
    this.seen = new Set();
    this.lastSample = null;
    this.side = null;
    this.since = 0;
    this.delivered = false;
  }
  observe(elapsed, side, sample) {
    if (this.delivered) return null;
    if (sample !== this.lastSample) {
      this.lastSample = sample;
      if (side !== this.side) {
        this.side = side;
        this.since = elapsed;
      } else if (side && elapsed - this.since >= .15) {
        this.seen.add(side);
      }
    }
    if (elapsed < 5.5) return null;
    this.delivered = true;
    return this.seen.size === 2 ? 'mirrored' : 'steady';
  }
}
