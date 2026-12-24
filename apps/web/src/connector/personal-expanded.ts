import { z } from 'zod';
import { workspaceChange } from './workspace-changes';
const pagination={page:z.number().int().min(1).max(10000).default(1),limit:z.number().int().min(1).max(50).default(25)};
const id=z.string().min(1).max(128);
export const expandedRequest=z.discriminatedUnion('operation',[
 z.object({operation:z.literal('connection_status')}).strict(),
 z.object({operation:z.literal('team_counts')}).strict(),
 z.object({operation:z.literal('integration_counts')}).strict(),
 z.object({operation:z.literal('marketplace_totals'),start:z.string().datetime(),end:z.string().datetime()}).strict(),
 z.object({operation:z.literal('team_roster'),...pagination}).strict(),
 z.object({operation:z.literal('crm_customers'),...pagination}).strict(),
 z.object({operation:z.literal('integrations'),...pagination}).strict(),
 z.object({operation:z.literal('creators'),...pagination}).strict(),
 z.object({operation:z.literal('work_types'),...pagination}).strict(),
 z.object({operation:z.literal('my_work'),...pagination}).strict(),
 z.object({operation:z.literal('work_detail'),id}).strict(),
 z.object({operation:z.literal('workflows'),...pagination}).strict(),
 z.object({operation:z.literal('contact_center'),...pagination}).strict(),
 z.object({operation:z.literal('own_booking')}).strict(),
 z.object({operation:z.literal('own_meetings'),limit:pagination.limit}).strict(),
 z.object({operation:z.literal('own_accounting'),...pagination}).strict(),
 z.object({operation:z.literal('chat_connections')}).strict(),
 z.object({operation:z.literal('telegram_followups'),limit:z.number().int().min(1).max(25).default(10)}).strict(),
 z.object({operation:z.literal('prepare_change'),change:workspaceChange}).strict(),
 z.object({operation:z.literal('apply_change'),change:workspaceChange,approvalId:id}).strict(),
]);
