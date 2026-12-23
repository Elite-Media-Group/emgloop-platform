import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{inventory,operation} from './worker.mjs';
test('four explicit read-only tools; no arbitrary methods',()=>{
 assert.equal(inventory.length,4);assert.ok(inventory.every(t=>t.annotations.readOnlyHint));
 for(const [name,args] of [['loop_search_customers',{}],['loop_team_count',{organizationId:'other'}],['loop_marketplace_totals',{start:'2026-01-01T00:00:00Z',end:'2026-12-01T00:00:00Z'}]])assert.throws(()=>operation(name,args));
 assert.deepEqual(operation('loop_team_count',{}),{operation:'team_counts'});
});
test('anonymous requests denied before any configuration or IO',async()=>{
 const response=await worker.fetch(new Request('https://test.example/mcp',{method:'POST'}),{});
 assert.equal(response.status,401);
});
