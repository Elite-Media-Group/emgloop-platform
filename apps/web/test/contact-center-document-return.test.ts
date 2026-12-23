import assert from "node:assert/strict";
import {test} from "node:test";
import {credentials,digestToken,matchesPin,sealDocument,unsealDocument,returnKey,validToken,boundedBytes} from "../src/app/contact-center/document-return-policy";
const key=returnKey("11".repeat(32));
test("capability token and separate PIN are independently verified; wrong key rejected",()=>{
  const c=credentials(key);
  assert.ok(validToken(c.token));assert.equal(digestToken(c.token),c.digest);
  assert.ok(matchesPin(c.digest,c.pin,c.pinMac,key));
  assert.equal(matchesPin(c.digest,c.pin==="00000000"?"11111111":"00000000",c.pinMac,key),false);
  assert.equal(matchesPin(c.digest,c.pin,c.pinMac,returnKey("22".repeat(32))),false);
});
test("authenticated encryption binds ciphertext to exact record and request",()=>{
  const b=Buffer.from("%PDF-1.7 fictional");
  const c=sealDocument(b,key,"firm","contact","request");
  assert.notDeepEqual(c,b);assert.deepEqual(unsealDocument(c,key,"firm","contact","request"),b);
  assert.throws(()=>unsealDocument(c,key,"other","contact","request"));
  assert.throws(()=>unsealDocument(c,key,"firm","other","request"));
  c[c.length-1]=c[c.length-1]!^1;
  assert.throws(()=>unsealDocument(c,key,"firm","contact","request"));
});
test("bounds body even with no content length",async()=>{
  assert.equal((await boundedBytes(new Request("https://example.test",{method:"POST",body:"test"}))).toString(),"test");
  await assert.rejects(boundedBytes(new Request("https://example.test",{method:"POST",body:new Uint8Array(2097153)})));
});
