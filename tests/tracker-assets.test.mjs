import {test} from 'node:test';
import assert from 'node:assert/strict';
import {trackerAsset} from '../dist/client/lib/tracker-assets.js';
const bytes=new Uint8Array([0,97,115,109,1]);
function storage(){const map=new Map();return {open:async()=>({match:async url=>map.get(url)?.clone(),put:async(url,response)=>{map.set(url,response);},delete:async url=>map.delete(url)})};}
test('tracker assets cache successful bytes and avoid a second large download',async()=>{
 const cacheStorage=storage();let calls=0;const options={wasm:true,cacheStorage,fetcher:async()=>{calls++;return new Response(bytes);}};
 assert.deepEqual(await trackerAsset('https://test/model.wasm',options),bytes);assert.deepEqual(await trackerAsset('https://test/model.wasm',options),bytes);assert.equal(calls,1);
});
test('unavailable cache does not prevent network startup',async()=>{
 const result=await trackerAsset('https://test/model.wasm',{wasm:true,cacheStorage:{open:async()=>{throw Error('storage denied');}},fetcher:async()=>new Response(bytes)});assert.deepEqual(result,bytes);
});
test('bad response is not cached and the next attempt can recover',async()=>{
 const cacheStorage=storage();let calls=0;const options={wasm:true,cacheStorage,fetcher:async()=>new Response(++calls===1?'bad':bytes)};
 await assert.rejects(trackerAsset('https://test/model.wasm',options),/invalid/);assert.deepEqual(await trackerAsset('https://test/model.wasm',options),bytes);assert.equal(calls,2);
});
