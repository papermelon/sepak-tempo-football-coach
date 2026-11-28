export const COURTS = [
  {id:'singapore',name:'Neighbourhood',place:'SINGAPORE',image:'./assets/clay-court.png'},
  {id:'jalan-besar',name:'Jalan Besar Stadium',place:'JALAN BESAR',image:'./assets/clay-jalan-besar.png'},
  {id:'toa-payoh',name:'Toa Payoh',place:'TOA PAYOH',image:'./assets/clay-toa-payoh.png'},
  {id:'esplanade',name:'Esplanade',place:'ESPLANADE',image:'./assets/clay-esplanade.png'},
];

// Arcade profiles: all flights land on the music grid; these are not real-world physics.
export const BALLS = [
  {id:'football',name:'Football',tag:'Balanced',image:'./assets/ball.svg',description:'A familiar arc and standard timing. A good place to start.',timingScale:1,size:58,arc:.36,hang:1,feedHeight:.52,dropPower:2,spin:1,tone:520},
  {id:'takraw',name:'Sepak takraw',tag:'Forgiving',image:'./assets/ball-takraw.svg',description:'A floaty, high arc. 20% more timing leeway for each kick.',timingScale:1.2,size:50,arc:.45,hang:.75,feedHeight:.56,dropPower:2.5,spin:.7,tone:780},
  {id:'tennis',name:'Tennis ball',tag:'Precise',image:'./assets/ball-tennis.svg',description:'Small, lively and fast-spinning. 25% less timing leeway.',timingScale:.75,size:40,arc:.4,hang:1.3,feedHeight:.52,dropPower:1.7,spin:1.9,tone:1100},
  {id:'basketball',name:'Basketball',tag:'Heavy',image:'./assets/ball-basketball.svg',description:'A heavy thud and a low arc. 10% less timing leeway.',timingScale:.9,size:70,arc:.24,hang:1.1,feedHeight:.42,dropPower:1.35,spin:.55,tone:240},
];

export function readEquipment(saved){
  return {court:COURTS.find(c=>c.id===saved?.court)??COURTS[0],ball:BALLS.find(b=>b.id===saved?.ball)??BALLS[0]};
}

export function bestScoreKey(trackId,source,mode,ballId,duration=60){
  // New timing rules use a new board; older records stay untouched in local storage.
  return `sepak-clay-best-v4-${trackId}-${source}-${mode}-${ballId}-${duration}s`;
}
