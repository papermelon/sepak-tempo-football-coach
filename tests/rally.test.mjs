import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RallyMatch} from '../dist/client/lib/rally.js';
import {BALLS} from '../dist/client/lib/equipment.js';

const incoming=match=>match.update(match.snapshot().serve.at);
function returnHuman(match){const s=match.snapshot();match.setPlayerX(s.target.x-(s.target.foot===0?-.32:.32));return match.kick(match.snapshot().target.foot,s.target.contactAt);}
function finishHumanPoint(match){
  while(match.winner===null&&match.snapshot().phase!=='serve'){
    const s=match.snapshot();
    if(s.target)returnHuman(match);
    else if(s.phase==='to-ai')match.update(match.flight.contactAt);
    else match.update(match.missAt+450);
  }
}

test('serve countdown uses only the supplied clock and produces an incoming target',()=>{
  const game=new RallyMatch({startTime:100});const initial=game.snapshot();
  assert.equal(initial.phase,'serve');assert.equal(initial.serve.inMs,1800);
  assert.deepEqual(game.update(100),initial);assert.deepEqual(game.update(99),initial);
  const s=game.update(1900);assert.equal(s.phase,'to-human');assert.equal(s.target.foot,0);assert.equal(s.lastContact.type,'serve');
  const halfway=game.update((1900+s.target.contactAt)/2);assert.ok(halfway.ball.height>.3);assert.ok(halfway.ball.z>.12&&halfway.ball.z<.86);
});

test('matching foot returns once; early/wrong-foot attempts do not consume the ball',()=>{
  const game=new RallyMatch();const s=incoming(game),at=s.target.contactAt,foot=s.target.foot;
  assert.equal(game.kick(foot,at-451).reason,'too-early');
  assert.equal(game.kick(1-foot,at-100).reason,'wrong-foot');
  const result=game.kick(foot,at);assert.equal(result.accepted,true);assert.equal(result.snapshot.phase,'to-ai');assert.equal(result.quality,'perfect');
  assert.deepEqual(result.snapshot.opponent,{x:-.32*.9,foot:0});
  const serial=result.event.serial;
  assert.equal(game.kick(foot,at).accepted,false);assert.equal(game.snapshot().lastEvent.serial,serial);
  game.update(game.flight.contactAt);assert.equal(game.snapshot().lastContact.side,1);assert.equal(game.snapshot().phase,'to-human');assert.deepEqual(game.snapshot().opponent,{x:-.32*.9,foot:0});
});

test('a human miss drops, scores exactly once, and starts a fresh serve',()=>{
  const game=new RallyMatch();const s=incoming(game),deadline=s.target.contactAt+s.target.windowMs;
  const miss=game.update(deadline);assert.equal(miss.phase,'human-miss');assert.equal(miss.ball.height,0);assert.deepEqual(miss.score,[0,0]);
  assert.equal(game.kick(s.target.foot,deadline).accepted,false);
  const point=game.update(deadline+450);assert.deepEqual(point.score,[0,1]);assert.equal(point.phase,'serve');
  assert.deepEqual(game.update(deadline+450).score,[0,1]);assert.equal(game.update(point.serve.at).phase,'to-human');
});

test('computer returns, eventually misses, and five human points finish the match',()=>{
  const game=new RallyMatch({seed:17});
  for(let point=1;point<=5;point++){incoming(game);finishHumanPoint(game);assert.equal(game.snapshot().score[0],point);}
  const s=game.snapshot();assert.equal(s.winner,0);assert.equal(s.phase,'finished');assert.equal(s.lastEvent.type,'finish');assert.ok(s.longestRally>=5);
  assert.equal(game.kick(0,s.time+1000).reason,'finished');assert.deepEqual(game.update(s.time+100000).score,[5,0]);
});

test('five missed serves award the computer the match without any automatic return',()=>{
  const game=new RallyMatch();const s=game.update(1000000);assert.deepEqual(s.score,[0,5]);assert.equal(s.winner,1);assert.equal(s.phase,'finished');
});

test('determinism, pause-clock stability and ball/difficulty profiles',()=>{
  const a=new RallyMatch({seed:4}),b=new RallyMatch({seed:4});
  assert.deepEqual(incoming(a),incoming(b));assert.deepEqual(returnHuman(a),returnHuman(b));
  const paused=a.snapshot();for(let i=0;i<20;i++)assert.deepEqual(a.update(paused.time),paused);
  assert.equal(new RallyMatch({difficulty:'easy'}).windowMs,450);assert.equal(new RallyMatch({difficulty:'intermediate'}).windowMs,300);assert.equal(new RallyMatch({difficulty:'hard'}).windowMs,200);
  const takraw=new RallyMatch({ball:{timingScale:1.2,hang:.75,arc:.45}}),tennis=new RallyMatch({ball:{timingScale:.75,hang:1.3,arc:.4}});
  assert.equal(takraw.windowMs,540);assert.ok(takraw.flightMs>tennis.flightMs);assert.ok(takraw.arc>tennis.arc);
});

test('a delayed captured kick can use its original timestamp without rewinding match time',()=>{
  const game=new RallyMatch();const s=incoming(game),at=s.target.contactAt;
  game.update(at+80);const result=game.kick(s.target.foot,at);assert.equal(result.accepted,true);assert.equal(result.snapshot.time,at+80);assert.equal(result.quality,'perfect');
});

test('early, on-time and late human returns clear the net with every ball profile',()=>{
  for(const ball of BALLS)for(const difficulty of ['easy','intermediate','hard'])for(const timing of [-1,0,1]){
    const game=new RallyMatch({ball,difficulty}),s=incoming(game),at=s.target.contactAt+timing*(s.target.windowMs-1);
    assert.equal(game.kick(s.target.foot,at).accepted,true);
    const f=game.flight,crossing=(.5-f.from.z)/(f.to.z-f.from.z);
    assert.ok(crossing>0&&crossing<1);
    const net=game.update(f.startAt+(f.contactAt-f.startAt)*crossing);
    assert.ok(Math.abs(net.ball.z-.5)<1e-8);assert.ok(net.ball.height>.3,`${ball.id}/${difficulty}/${timing} should clear the net`);
  }
});

test('strafing changes the nearest foot and an unreachable ball requires movement',()=>{
  const game=new RallyMatch(),s=incoming(game);assert.equal(game.setPlayerX(10),.75);assert.equal(game.snapshot().player.x,.75);
  assert.equal(game.kick(0,s.target.contactAt).reason,'out-of-reach');assert.equal(game.snapshot().target.inReach,false);
  game.setPlayerX(-.6);assert.equal(game.snapshot().target.foot,1);assert.equal(game.kick(1,s.target.contactAt).accepted,true);
  assert.equal(game.setPlayerX(-10),-.75);assert.equal(game.setPlayerX(NaN),-.75);
});

test('aim direction and contact offset steer outgoing shots; AI sends varied returns',()=>{
  const left=new RallyMatch(),right=new RallyMatch();const a=incoming(left),b=incoming(right);
  left.kick(a.target.foot,a.target.contactAt,-1);right.kick(b.target.foot,b.target.contactAt,1);
  assert.ok(left.snapshot().opponent.x<0);assert.ok(right.snapshot().opponent.x>0);
  assert.ok(left.snapshot().opponent.x>=-.9&&right.snapshot().opponent.x<=.9);
  right.update(right.flight.contactAt);const target=right.snapshot().target;assert.ok(target.x>=-.9&&target.x<=.9);assert.notEqual(Math.abs(target.x),.32);
  const shifted=new RallyMatch(),s=incoming(shifted);shifted.setPlayerX(-.6);shifted.kick(1,s.target.contactAt);assert.ok(shifted.snapshot().opponent.x>0);
});
