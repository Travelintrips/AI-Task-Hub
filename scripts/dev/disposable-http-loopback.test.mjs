import test from 'node:test';
import assert from 'node:assert/strict';
import {findFixtureLoopbackPort,isDisposableLoopbackPortCollision} from './disposable-http-loopback.mjs';

test('fixture port is selected by OS loopback binder, not a guessed high port',async()=>{
 const p=await findFixtureLoopbackPort();
 assert.ok(Number.isInteger(p)&&p>0&&p<=65535);
 // Never require the port to stay free after the discovery socket closes:
 // another process may bind before the child, which is why retry exists.
});

test('retry only child EADDRINUSE and never hide unrelated startup errors',()=>{
 const conflict='Error listening on port: listen EADDRINUSE: address already in use 127.0.0.1:41576';
 assert.equal(isDisposableLoopbackPortCollision({exitCode:1,log:conflict}),true);
 for(const input of [
  {exitCode:null,log:conflict},
  {exitCode:1,log:'authentication failed'},
  {exitCode:1,log:'listen EADDRINUSE: address already in use 0.0.0.0:41576'},
  {exitCode:1,log:'listen EADDRINUSE: address already in use ::1:41576'}
 ])assert.equal(isDisposableLoopbackPortCollision(input),false);
});
