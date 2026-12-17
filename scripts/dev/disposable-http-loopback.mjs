// For disposable HTTP fixtures only. No production listener or network request.
import {createServer} from 'node:net';

/** Reserve an OS-selected local port briefly, releasing it before the fixture
 * child binds. A simultaneous contender is handled by a bounded retry. */
export function findFixtureLoopbackPort(){
 return new Promise((resolve,reject)=>{
  const socket=createServer();
  socket.once('error',reject);
  socket.listen(0,'127.0.0.1',()=>{
   const addr=socket.address();
   socket.close(error=>error?reject(error):resolve(addr.port));
  });
 });
}

/** Retry only an explicit child bind conflict, not auth, database or app errors. */
export function isDisposableLoopbackPortCollision({exitCode,log}){
 return exitCode!==null&&Number.isInteger(exitCode)&&
  typeof log==='string'&&
  /listen EADDRINUSE: address already in use 127\.0\.0\.1:\d+/.test(log);
}
