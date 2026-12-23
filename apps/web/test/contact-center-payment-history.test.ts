import { test } from "node:test";
import assert from "node:assert/strict";
import { invoicePayments, type Invoice } from "../src/app/app/admin/accounting/model";
const invoice=(id:string,customer:string):Invoice=>({id,customer,name:"",num:id,date:"2026-12-01",due:"2026-12-15",total:100,open:25,lines:[]});
const line=(id:string,amount:number,kind="Invoice")=>({Amount:amount,LinkedTxn:[{TxnId:id,TxnType:kind}]});
const payment=(Id:string,customer:string,Line:ReturnType<typeof line>[],TotalAmt=100)=>({Id,CustomerRef:{value:customer},TxnDate:"2026-12-10",TotalAmt,Line});
test("only actual unambiguous invoice allocations, with correct customer and no duplicate payments",()=>{
  const a=payment("payment-a","cust-a",[line("invoice-a",30),line("invoice-a",45),line("invoice-b",25)]);
  const results=invoicePayments([a,a,payment("payment-b","cust-b",[line("invoice-a",10)]),payment("credit","cust-a",[line("credit-memo",5,"CreditMemo")]),payment("over","cust-a",[line("invoice-a",110)]),payment("unapplied","cust-a",[])],[invoice("invoice-a","cust-a"),invoice("invoice-b","cust-b")]);
  assert.deepEqual(results,[{id:"payment-a",customer:"cust-a",invoice:"invoice-a",date:"2026-12-10",amount:75}]);
});
test("credit-linked or multi-transaction lines are never interpreted as invoice cash receipts",()=>{
  const p=payment("ambiguous","cust-a",[line("invoice-a",25)]);
  p.Line[0]!.LinkedTxn.push({TxnId:"credit-memo",TxnType:"CreditMemo"});
  assert.deepEqual(invoicePayments([p],[invoice("invoice-a","cust-a")]),[]);
});
