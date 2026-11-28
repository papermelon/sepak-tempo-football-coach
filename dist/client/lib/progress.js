import {TRACKS} from './tracks.js';

const STORAGE='sepak-clay-progress-v1';
const TRACK_IDS=new Set(TRACKS.map(track=>track.id));
const UNLOCKS=['esplanade'];
const qualifies=(trackId,accuracy)=>TRACK_IDS.has(trackId)&&Number.isFinite(accuracy)&&accuracy>=50&&accuracy<=100;

export function readProgress(raw){
  try{
    const data=JSON.parse(raw);if(data?.version!==1||!Array.isArray(data.completed))return [];
    const seen=new Set(),completed=[];
    for(const entry of data.completed){
      if(!entry||!qualifies(entry.trackId,entry.accuracy)||seen.has(entry.trackId))continue;
      seen.add(entry.trackId);completed.push({trackId:entry.trackId,accuracy:entry.accuracy});
      if(completed.length===TRACK_IDS.size)break;
    }
    return completed;
  }catch{return [];}
}

// The optional storage argument keeps persistence testable; the UI calls this with no arguments.
export function initProgress(storage){
  let storageAvailable=true,completed=[];
  if(arguments.length===0){try{storage=globalThis.localStorage;}catch{storageAvailable=false;}}
  if(!storage)storageAvailable=false;
  try{if(storage)completed=readProgress(storage.getItem(STORAGE));}catch{storageAvailable=false;}
  function getProgress(){return {completedTracks:completed.map(entry=>entry.trackId),completedCount:completed.length,unlockedCourts:['singapore','jalan-besar','toa-payoh',...UNLOCKS.slice(0,completed.length)],storageAvailable};}
  function isUnlocked(courtId){return getProgress().unlockedCourts.includes(courtId);}
  function recordSong(trackId,accuracy){
    if(!qualifies(trackId,accuracy)||completed.some(entry=>entry.trackId===trackId))return {unlockedCourtId:null,earned:false,completedCount:completed.length};
    completed.push({trackId,accuracy});
    try{if(storage){storage.setItem(STORAGE,JSON.stringify({version:1,completed}));storageAvailable=true;}}catch{storageAvailable=false;}
    return {unlockedCourtId:UNLOCKS[completed.length-1]??null,earned:completed.length===1,completedCount:completed.length};
  }
  return {isUnlocked,recordSong,getProgress};
}
