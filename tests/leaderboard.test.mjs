import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readBoardData,addBoardRun} from '../dist/client/lib/leaderboard.js';
const run=score=>({key:'exact-a',label:'Keyboard · Easy · Football · 30s',score,combo:2,accuracy:50});
test('corrupt or unsupported leaderboard data safely becomes an empty board',()=>{
  for(const value of [null,'bad','{}','{"version":2,"boards":[]}','{"version":1,"boards":[null,{}]}'])assert.deepEqual(readBoardData(value),[]);
});
test('top ten sorts descending and scopes different setups separately',()=>{
  let boards=[];for(let i=0;i<15;i++)boards=addBoardRun(boards,run(i*100),'2026-10-24T00:00:00Z');
  boards=addBoardRun(boards,{...run(9000),key:'exact-b'},'2026-10-24T00:00:00Z');
  assert.equal(boards.length,2);const a=boards.find(board=>board.key==='exact-a');assert.equal(a.runs.length,10);assert.equal(a.runs[0].score,1400);assert.equal(a.runs[9].score,500);
  assert.deepEqual(readBoardData(JSON.stringify({version:1,boards})),boards);
});
test('invalid numeric records are rejected while labels remain plain data',()=>{
  const board=addBoardRun([],{...run(5),label:'<img src=x onerror=alert(1)>'},'2026-10-24T00:00:00Z');
  assert.equal(board[0].label,'<img src=x onerror=alert(1)>');
  for(const bad of [{score:NaN},{score:-1},{combo:1.5},{accuracy:101}])assert.equal(addBoardRun(board,{...run(5),...bad}),board);
  const damaged={version:1,boards:[{...board[0],runs:[...board[0].runs,{score:1,combo:0,accuracy:50,date:'bad'}]}]};assert.equal(readBoardData(JSON.stringify(damaged))[0].runs.length,1);
});
