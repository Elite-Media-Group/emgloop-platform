import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { ConnectorAuthRepository, connectorPkceChallenge } from '../src/repositories/connector-auth.repository';

const url=process.env.CONNECTOR_TEST_DATABASE_URL;
test('isolated PostgreSQL: independent owners, atomic exchanges, replay, revocation, approval and throttles', {skip:!url}, async()=>{
  const parsed=new URL(url!);
  // Never run a destructive seed against a remote database or a non-test name.
  assert.ok(['127.0.0.1','localhost'].includes(parsed.hostname)&&parsed.pathname==='/connector_test');
  const db=new PrismaClient({datasources:{db:{url}}});
  const repo=new ConnectorAuthRepository(db);
  const unique='conn-test-'+Date.now();
  const org=await db.organization.create({data:{name:'Synthetic Connector Test',slug:unique}});
  try {
    const create=async(suffix:string)=>{
      const user=await db.user.create({data:{organizationId:org.id,email:suffix+'@example.invalid',status:'ACTIVE',metadata:{systemRole:'OWNER'}}});
      await db.organizationMembership.create({data:{organizationId:org.id,userId:user.id,systemRole:'OWNER',status:'ACTIVE'}});
      return {organizationId:org.id,userId:user.id};
    };
    const a=await create('a'),b=await create('b'), allowed=[a.userId,b.userId];
    const client={clientId:'synthetic-client',resource:'https://loop.example.invalid/api/connector/mcp'};
    const uri='https://chatgpt.com/connector_platform_oauth_redirect', verifier='a'.repeat(43);
    const issue=async(p:typeof a)=>{
      const code=await repo.issueCode(p,{...client,redirectUri:uri,challenge:connectorPkceChallenge(verifier)});
      assert.ok(code);return {...client,code,redirectUri:uri,verifier};
    };
    const input=await issue(a);
    const exchanges=await Promise.all([repo.exchange(input,allowed),repo.exchange(input,allowed)]);
    assert.equal(exchanges.filter(Boolean).length,1);
    const token=exchanges.find(Boolean)!;
    const bToken=await repo.exchange(await issue(b),allowed);assert.ok(bToken);
    const pa=await repo.authenticate(token.access_token,client,allowed);
    const pb=await repo.authenticate(bToken.access_token,client,allowed);
    assert.equal(pa?.userId,a.userId);assert.equal(pb?.userId,b.userId);
    assert.ok(pa&&pb);
    const approval=await repo.requestApproval(pa,'test_write','hash-a','Synthetic preview');assert.ok(approval);
    assert.equal(await repo.approve(b,approval.id),false);
    assert.equal(await repo.approve(a,approval.id),true);
    assert.equal(await repo.consumeApproval(pb,'test_write','hash-a',approval.id),false);
    assert.equal(await repo.consumeApproval(pa,'test_write','different',approval.id),false);
    const consumed=await Promise.all([repo.consumeApproval(pa,'test_write','hash-a',approval.id),repo.consumeApproval(pa,'test_write','hash-a',approval.id)]);
    assert.equal(consumed.filter(Boolean).length,1);
    const refreshes=await Promise.all([repo.refresh({...client,token:token.refresh_token},allowed),repo.refresh({...client,token:token.refresh_token},allowed)]);
    assert.equal(refreshes.filter(Boolean).length,1);
    const renewed=refreshes.find(Boolean)!;
    assert.equal(await repo.authenticate(renewed.access_token,client,allowed),null);
    assert.ok(await repo.authenticate(bToken.access_token,client,allowed));
    assert.equal(await repo.revoke(a,pb.connectionId),false);
    assert.equal(await repo.revoke(b,pb.connectionId),true);
    assert.equal(await repo.authenticate(bToken.access_token,client,allowed),null);
    const key='test-throttle-'+unique;
    const permits=await Promise.all(Array.from({length:8},()=>repo.takeThrottle(key,3)));
    assert.equal(permits.filter(Boolean).length,3);
  } finally {
    await db.organization.delete({where:{id:org.id}});
    await db.$disconnect();
  }
});
