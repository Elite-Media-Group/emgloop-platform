import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculate,validate,initial,type Seat} from '../src/app/app/admin/marketplace/costs/model';
const calc=(s:Partial<Seat>)=>calculate(validate({...initial,...s}),'2026-12-16');
for(const [tier,expected,tw] of [[0,417.98,457.62],[1,611.92,658.29],[2,738.92,785.29]] as const){
  test('high use tier '+tier,()=>{
    const usage={tier,input:tier===2?100:40,output:tier===2?10:4};
    assert.equal(calc(usage).cost.toFixed(2),expected.toFixed(2));
    assert.equal(calc({...usage,carrier:'Twilio'}).cost.toFixed(2),tw.toFixed(2));
    assert.equal(calc(usage).revenue.toFixed(2),(677.42+200*tier).toFixed(2));
  });
}
test('incomplete ledger stays unknown',()=>{
  assert.equal(calc({billed:'100'}).profit,null);
  assert.equal(calc({billed:'100',gridActual:'0',voiceActual:'1',infraActual:'2',aiActual:'3'}).profit,94);
});
test('trial expires after 30 days, no trial overage',()=>{
  assert.equal(calc({trialStart:'2026-11-16'}).level,0);
  assert.equal(calc({trialStart:'2026-11-17'}).level,2);
  assert.equal(calc({trialStart:'2026-11-17',overages:true,enterpriseCap:1}).extra,0);
});
test('no routing charge on direct, no phantom margin, reject malformed costs',()=>{
  assert.equal(calc({viaGrid:false}).grid,0);
  assert.equal(calc({minutes:0,assistance:0,transcription:0,subscription:'0'}).margin,null);
  assert.throws(()=>calc({tier:9}));
  assert.throws(()=>calc({gridActual:'-10'}));
  assert.throws(()=>calc({elapsed:0}));
});
test('overages and monthly forecast',()=>{
  assert.equal(calc({tier:1,overages:true}).extra.toFixed(2),'243.80');
  assert.equal(calc({elapsed:15}).cost.toFixed(2),'800.95');
});