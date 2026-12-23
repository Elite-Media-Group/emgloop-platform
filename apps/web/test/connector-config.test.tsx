import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connectConfig,parseAuthorization,authorizationMetadata,resourceMetadata,REDIRECT_URI,CONNECT_SCOPE} from '../src/connector/config';
const env={LOOP_CONNECT_ENABLED:'true',LOOP_CONNECT_ORIGIN:'https://loop.example.test',LOOP_CONNECT_CLIENT_ID:'example-client-01',LOOP_CONNECT_ALLOWED_USER_IDS:'owner-a,owner-b'};
const config=connectConfig(env)!;
const params=()=>new URLSearchParams({client_id:config.clientId,redirect_uri:REDIRECT_URI,resource:config.resource,response_type:'code',code_challenge_method:'S256',state:'state',code_challenge:'a'.repeat(43),scope:CONNECT_SCOPE});
test('deployment is disabled by default and without explicit owners',()=>{
  assert.equal(connectConfig({}),null);
  assert.equal(connectConfig({...env,LOOP_CONNECT_ALLOWED_USER_IDS:''}),null);
  assert.equal(connectConfig({...env,LOOP_CONNECT_ORIGIN:'http://loop.example.test'}),null);
  assert.equal(connectConfig({...env,LOOP_CONNECT_ORIGIN:'https://loop.example.test/unexpected'}),null);
  assert.deepEqual(config.allowedUsers,['owner-a','owner-b']);
});
test('exact redirect, client, audience, PKCE and state required',()=>{
  assert.ok(parseAuthorization(params(),config));
  for(const [key,value] of [['redirect_uri','https://evil.example'],['client_id','other-client'],['resource','https://evil.example'],['code_challenge_method','plain'],['state',''],['scope','other']]){
    const p=params();p.set(key!,value!);assert.equal(parseAuthorization(p,config),null);
  }
  const duplicate=params();duplicate.append('redirect_uri',REDIRECT_URI);assert.equal(parseAuthorization(duplicate,config),null);
});
test('metadata binds resource to issuer and advertises S256 and refresh',()=>{
  const a=authorizationMetadata(config),r=resourceMetadata(config);
  assert.equal(a.authorization_response_iss_parameter_supported,true);
  assert.deepEqual(a.code_challenge_methods_supported,['S256']);
  assert.ok(a.grant_types_supported.includes('refresh_token'));
  assert.equal(r.resource,config.resource);
  assert.deepEqual(r.authorization_servers,[config.issuer]);
});
