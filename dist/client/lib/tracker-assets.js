const CACHE='sepak-tracker-1.1.1-float16-v1';
const valid=(bytes,wasm)=>bytes.length>0&&(!wasm||(bytes[0]===0&&bytes[1]===97&&bytes[2]===115&&bytes[3]===109));
export async function trackerAsset(url,{name='Hand model',wasm=false,report=()=>{},cacheStorage=globalThis.caches,fetcher=globalThis.fetch}={}){
  let cache;
  try{cache=await cacheStorage?.open(CACHE);const hit=await cache?.match(url);if(hit){const bytes=new Uint8Array(await hit.arrayBuffer());if(valid(bytes,wasm)){report(bytes.length);return bytes;}await cache.delete(url);}}catch{/* Storage can be disabled; network loading still works. */}
  const response=await fetcher(url);if(!response.ok)throw Error(`${name} download failed (${response.status}).`);
  if(response.headers.get('content-type')?.includes('text/html'))throw Error(`${name} file was not found.`);
  let bytes;
  if(!response.body){bytes=new Uint8Array(await response.arrayBuffer());report(bytes.length);}
  else{
    const reader=response.body.getReader(),chunks=[];let length=0;
    while(true){const {done,value}=await reader.read();if(done)break;chunks.push(value);length+=value.length;report(length);}
    bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  }
  if(!valid(bytes,wasm))throw Error(`${name} download was incomplete or invalid.`);
  // A quota/storage failure must never prevent camera startup.
  if(cache)cache.put(url,new Response(bytes,{headers:{'Content-Type':wasm?'application/wasm':'application/octet-stream'}})).catch(()=>{});
  return bytes;
}
