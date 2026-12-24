import { DERIVED_WORK_SUBJECT_PREFIXES } from '@emgloop/shared';
import type { ChatsDigest } from '../daily-loop/chats-intelligence';
import type { NeedsYouItem } from '../daily-loop/needs-you';

// Pure bounded projection. Unknown or stale digest coverage never grants a
// business classification; no raw message, IDs or opaque conversation keys leave.
export function projectTelegramFollowups(digests:readonly Pick<ChatsDigest,'status'|'expiresAt'|'content'|'subjectRef'>[],items:readonly NeedsYouItem[],now:Date,limit:number) {
 const prefix=DERIVED_WORK_SUBJECT_PREFIXES.TELEGRAM;
 const keys=new Set(digests.filter(d=>d.subjectRef.startsWith(prefix)&&d.status==='CURRENT'&&d.expiresAt>now&&d.content.relevance==='BUSINESS')
  .map(d=>d.subjectRef.slice(prefix.length)));
 const business=items.filter(i=>i.provider==='TELEGRAM'&&i.conversationKey&&keys.has(i.conversationKey));
 return {currentBusinessConversationCount:keys.size,truncated:business.length>limit||items.length>=200,
  items:business.slice(0,limit).map(i=>({lane:i.lane,title:i.title.slice(0,300),counterparty:i.counterparty,topic:i.topic,nextStep:i.nextStep,deadline:i.deadline,lastDetectedAt:i.at}))};
}
