// Clicking Start never spends playing time while the user returns from the trackpad.
export class ReadyGate {
  constructor(){this.reset();}
  reset(){this.since=null;}
  update(time,visible,atRest){
    if(!visible||!atRest){this.reset();return false;}
    this.since??=time;
    return time-this.since>=600;
  }
}
