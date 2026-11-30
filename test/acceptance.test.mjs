import test from 'node:test';
import assert from 'node:assert/strict';
import { matchPhrase } from '../public/brain.mjs';
import { createRelayServer } from '../server.mjs';
test('the requested hi greeting replies Hi! How are you?',()=>{
 assert.equal(matchPhrase('hi').text.toLowerCase(),'hi! how are you?');
});
test('browser ES modules are served with a JavaScript MIME type',async()=>{
 const app=createRelayServer();
 await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
 try {
  const response=await fetch(`http://127.0.0.1:${app.server.address().port}/brain.mjs`);
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-type'),/(javascript|ecmascript)/);
 } finally { await app.close(); }
});
