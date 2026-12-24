import {test} from 'node:test';
import assert from 'node:assert/strict';
import {personalClients,registeredClient,registeredResourceClient,expandedPersonalClients,communicationsPersonalClients} from '../src/connector/personal-config';
import {parseAuthorization} from '../src/connector/config';
import {financialTotals,personalRequest,validWindow} from '../src/connector/personal-operations';
const entries=[{clientId:'owner-a-client-1234567890',redirectUri:'https://a.example.test/loop/callback',userId:'owner-a'},{clientId:'owner-b-client-1234567890',redirectUri:'https://b.example.test/loop/callback',userId:'owner-b'}] as const;
const env={LOOP_PERSONAL_BRIDGE_ENABLED:'true',LOOP_CONNECT_ORIGIN:'https://loop.example.test',LOOP_CONNECT_ALLOWED_USER_IDS:'owner-a,owner-b',LOOP_PERSONAL_BRIDGE_CLIENTS:JSON.stringify(entries)};
test('bridge disabled by default, allows one or two distinct explicitly registered owners and exact callbacks',()=>{
  assert.equal(personalClients({...env,LOOP_PERSONAL_BRIDGE_ENABLED:'false'}).length,0);
  assert.equal(personalClients(env).length,2);
  const single={...env,LOOP_PERSONAL_BRIDGE_CLIENTS:JSON.stringify([entries[0]])};
  assert.deepEqual(personalClients(single).map(c=>c.allowedUsers),[['owner-a']]);
  assert.equal(registeredClient(entries[1].clientId,single),null);
  for(const altered of [[],[...entries,entries[0]],[entries[0],{...entries[1],userId:'owner-a'}],[entries[0],{...entries[1],redirectUri:'https://b.example.test/loop/callback?x=1'}],[entries[0],{...entries[1],clientId:entries[0].clientId}],[entries[0],{...entries[1],userId:'outsider'}]]) assert.equal(personalClients({...env,LOOP_PERSONAL_BRIDGE_CLIENTS:JSON.stringify(altered)}).length,0);
});
test('personal client uses different resource, exact redirect and one owner',()=>{
  const a=registeredClient(entries[0].clientId,env)!;
  assert.deepEqual(a.allowedUsers,['owner-a']);assert.equal(a.resource,'https://loop.example.test/api/connector/personal');
  const p=new URLSearchParams({client_id:a.clientId,redirect_uri:a.redirectUri,resource:a.resource,response_type:'code',code_challenge_method:'S256',state:'state',code_challenge:'a'.repeat(43),scope:'loop:operate'});
  assert.ok(parseAuthorization(p,a,a.redirectUri));p.set('redirect_uri',entries[1].redirectUri);assert.equal(parseAuthorization(p,a,a.redirectUri),null);p.set('redirect_uri',a.redirectUri);p.set('resource','https://loop.example.test/api/connector/mcp');assert.equal(parseAuthorization(p,a,a.redirectUri),null);
});
test('only strict aggregate reads accepted, no extra fields or arbitrary operations',()=>{
  assert.ok(personalRequest.safeParse({operation:'team_counts'}).success);
  for(const a of [{operation:'loop_search_customers'},{operation:'team_counts',organizationId:'other'},{operation:'marketplace_totals',start:'bad',end:'bad'},{operation:'write'}])assert.equal(personalRequest.safeParse(a).success,false);
  assert.ok(validWindow('2026-12-01','2026-12-02'));assert.equal(validWindow('2026-10-01','2026-12-02'),false);
});
test('financial projection does not forward raw records',()=>{
  const input={calls:4,monetized:2,converted:1,revenueCents:1200,callsWithRevenue:2,payoutCents:0,callsWithPayout:0,costCents:4,callsWithCost:4,rawRecord:'private'};
  const result=financialTotals(input);assert.equal(result.revenue.coverage,'PARTIAL');assert.equal(result.payouts.reportedCents,null);assert.equal('rawRecord' in result,false);
});

test('expanded resource is disabled by default and requires the exact registered owner client and new audience',()=>{
 const legacy=registeredClient(entries[0].clientId,env)!;
 const expanded=legacy.resource+'/operations';
 assert.equal(registeredResourceClient(entries[0].clientId,expanded,env),null);
 const e={...env,LOOP_PERSONAL_OPERATIONS_ENABLED:'true'};
 assert.equal(expandedPersonalClients(e).length,2);
 assert.equal(registeredResourceClient(entries[0].clientId,legacy.resource,e)?.resource,legacy.resource);
 const x=registeredResourceClient(entries[0].clientId,expanded,e)!;
 assert.equal(x.expanded,true);assert.deepEqual(x.allowedUsers,['owner-a']);
 assert.equal(registeredResourceClient('stranger',expanded,e),null);
 assert.equal(expandedPersonalClients({...e,LOOP_PERSONAL_BRIDGE_ENABLED:'false'}).length,0);
});

test('communications requires separate feature flag, exact audience and owner registration',()=>{
 const e={...env,LOOP_PERSONAL_OPERATIONS_ENABLED:'true'};
 const resource='https://loop.example.test/api/connector/personal/communications';
 assert.equal(registeredResourceClient(entries[0].clientId,resource,e),null);
 const enabled={...e,LOOP_PERSONAL_COMMUNICATIONS_ENABLED:'true'};
 assert.equal(communicationsPersonalClients(enabled).length,2);
 assert.deepEqual(registeredResourceClient(entries[0].clientId,resource,enabled)?.allowedUsers,['owner-a']);
 assert.equal(registeredResourceClient(entries[0].clientId,resource,enabled)?.communications,true);
 assert.equal(registeredResourceClient(entries[0].clientId,resource.replace('communications','operations'),enabled)?.communications,undefined);
 assert.equal(registeredResourceClient('unknown',resource,enabled),null);
 assert.equal(communicationsPersonalClients({...enabled,LOOP_PERSONAL_OPERATIONS_ENABLED:'false'}).length,0);
});

import {projectTelegramFollowups} from '../src/connector/personal-communications-projection';
import {DERIVED_WORK_SUBJECT_PREFIXES} from '@emgloop/shared';
import type {NeedsYouItem} from '../src/daily-loop/needs-you';
import type {ChatsDigest} from '../src/daily-loop/chats-intelligence';
test('Telegram followups only expose projected, current business items',()=>{
 const now=new Date('2026-12-23T00:00:00Z'),expiresAt=new Date('2026-12-24T00:00:00Z');
 const digest=(key:string,relevance:string,status='CURRENT')=>({subjectRef:DERIVED_WORK_SUBJECT_PREFIXES.TELEGRAM+key,content:{relevance},status,expiresAt} as Pick<ChatsDigest,'status'|'expiresAt'|'content'|'subjectRef'>);
 const row=(key:string,provider='TELEGRAM')=>({id:'internal-secret',provider,title:key+' task',sourceLabel:'Telegram',category:null,counterparty:null,topic:null,nextStep:null,deadline:null,at:now,detectionCount:1,conversationKey:key,raw:'secret body'} as unknown as NeedsYouItem);
 const result=projectTelegramFollowups([digest('biz','BUSINESS'),digest('personal','NOT_BUSINESS'),digest('stale','BUSINESS','STALE')],[row('biz'),row('personal'),row('stale'),row('unknown'),row('biz','MICROSOFT_TEAMS')],now,10);
 assert.equal(result.items.length,1);assert.equal(result.items[0]?.title,'biz task');assert.doesNotMatch(JSON.stringify(result),/internal-secret|secret body|conversationKey|personal task|unknown task|stale task/);
});
