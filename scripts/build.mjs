import { mkdir, readFile, writeFile, cp, rm, rename } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
for (const part of ['game-core', 'protocol']) {
  const source = await readFile(`src/legacy/${part}/index.ts`, 'utf8');
  const js = stripTypeScriptTypes(source).replaceAll('../protocol/index.ts', '../protocol/index.js');
  await mkdir(`dist/client/legacy/${part}`, { recursive: true });
  await writeFile(`dist/client/legacy/${part}/index.js`, js);
}
await mkdir('dist/client/vendor', { recursive: true });
await cp('node_modules/@mediapipe/tasks-vision/vision_bundle.mjs', 'dist/client/vendor/vision_bundle.mjs');
await mkdir('dist/client/vendor/wasm',{recursive:true});
// This app uses a module worker; the classic-script and non-SIMD builds are unused.
for(const ext of ['js','wasm']){
  await cp(`node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_module_internal.${ext}`,`dist/client/vendor/wasm/vision_wasm_module_internal.${ext}`);
  for(const name of ['vision_wasm_internal','vision_wasm_nosimd_internal'])await rm(`dist/client/vendor/wasm/${name}.${ext}`,{force:true});
}
// Fetch the same versioned model files served by the recorded release.
const models = [
  ['hand_landmarker', 'hand_landmarker', 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'],
  ['pose_landmarker', 'pose_landmarker_lite', '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a'],
];
const sha256 = data => createHash('sha256').update(data).digest('hex');
await mkdir('dist/client/models', { recursive: true });
for (const [task, name, expected] of models) {
  const path = `dist/client/models/${name}.task`;
  const cached = await readFile(path).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (cached && sha256(cached) === expected) continue;
  const url = `https://storage.googleapis.com/mediapipe-models/${task}/${name}/float16/1/${name}.task`;
  const bytes = execFileSync('curl', ['--fail', '--silent', '--show-error', '--location', '--retry', '2', '--max-time', '120', url], { maxBuffer: 32 * 1024 * 1024 });
  if (sha256(bytes) !== expected) throw new Error(`Unexpected checksum for ${name}.task`);
  const temporary = path + '.' + randomUUID();
  try {
    await writeFile(temporary, bytes);
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

await mkdir('dist/server', {recursive:true});
await cp('worker/index.js', 'dist/server/index.js');
await writeFile('dist/server/wrangler.json', JSON.stringify({
  name:'sepak-tempo-football-coach', main:'index.js', compatibility_date:'2026-09-30',
  assets:{directory:'../client', binding:'ASSETS'},
}, null, 2) + '\n');
console.log('Arcade and Football Coach ready in dist/client, voice Worker in dist/server.');
