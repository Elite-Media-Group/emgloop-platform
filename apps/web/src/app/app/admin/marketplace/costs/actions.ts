'use server';
import { prisma } from '@emgloop/database';
import { requirePermission } from '../../../../../auth/guard';
import { authorize } from './access';
import { validate } from './model';
export async function save(period:string,company:string,agent:string,revision:number,raw:unknown){
  const s=await authorize();
  await requirePermission('intelligence','update');
  if(!/^20\d\d-(0[1-9]|1[012])$/.test(period)||![company,agent].every(x=>typeof x==='string'&&/^[a-z0-9][a-z0-9_. -]{0,59}$/.test(x))||!Number.isSafeInteger(revision)||revision<0) throw Error('Invalid reference');
  const data=JSON.stringify(validate(raw));
  const n=await prisma.$executeRaw`
    INSERT INTO loop_costs.seat_revision(org,period,company,agent,revision,data,editor)
    SELECT ${s.organizationId},${period},${company},${agent},${revision}::int+1,${data}::jsonb,${s.userId}
    WHERE (SELECT coalesce(max(revision),0) FROM loop_costs.seat_revision
      WHERE org=${s.organizationId} AND period=${period} AND company=${company} AND agent=${agent})=${revision}
    ON CONFLICT DO NOTHING`;
  return n===1;
}
