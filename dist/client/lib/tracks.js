export const TRACKS=[
  {id:'sneaky-snitch',title:'Sneaky Snitch',bpm:87,isrc:'USUAN1100772',trimStart:.03},
  {id:'life-of-riley',title:'Life of Riley',bpm:102,isrc:'USUAN1400054',trimStart:.03},
  {id:'monkeys-spinning-monkeys',title:'Monkeys Spinning Monkeys',bpm:144,isrc:'USUAN1400011',trimStart:.048}
].map(track=>({...track,url:`./audio/${track.id}.mp3`,artist:'Kevin MacLeod',license:'CC BY 4.0',source:`https://incompetech.com/music/royalty-free/index.html?isrc=${track.isrc}`}));
export const DEFAULT_TRACK=TRACKS.find(track=>track.id==='life-of-riley');
