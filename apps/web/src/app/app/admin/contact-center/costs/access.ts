import 'server-only';
import { notFound } from 'next/navigation';
import { requireWorkspacePermission } from '../../../../../workspaces/guard';
export function allowed(s:{systemRole:string;organizationId:string}){
  return s.organizationId==='demo-org-0001' && ['OWNER','ADMIN'].includes(s.systemRole);
}
export async function authorize(){
  const session=await requireWorkspacePermission('ADMIN','intelligence','view');
  if(!allowed(session)) notFound();
  return session;
}
export const eastern=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(new Date());
