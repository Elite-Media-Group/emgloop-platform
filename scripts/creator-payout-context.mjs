import {writeFileSync} from 'node:fs';
// Netlify CONTEXT is build-only, not a reliable runtime variable. Bake these nonsecret deploy facts
// into the Next server and the scheduled functions, never into client configuration: the creator
// payment fence, the trend collector's fence, and the GA4 connection's trusted callback origin.
const context=['production','deploy-preview','branch-deploy'].includes(process.env.CONTEXT)?process.env.CONTEXT:'local';
writeFileSync(new URL('../packages/database/src/creator/payments/deploy-context.ts',import.meta.url),`// Generated at Netlify build time; contains no credentials. Local default is fail-closed.\nexport const PLAID_DEPLOY_CONTEXT = ${JSON.stringify(context)};\n`);
// The public trend collector uses the same deploy boundary; this contains no account data.
writeFileSync(new URL('../apps/web/src/trends/deploy-context.ts',import.meta.url),`// Generated at Netlify build time; local default cannot write production data.\nexport const TREND_DEPLOY_CONTEXT: string = ${JSON.stringify(context)};\n`);
// The GA4 OAuth callback origin for this deploy (Owned Media). Netlify's own deploy facts, validated to a
// strict shape so nothing but an alias, an id and a branch can reach the bundle. Never a request Host.
const shape=(value,re)=>typeof value==='string'&&re.test(value)?value:null;
const gaMetadata={
  context,
  primeUrl:shape(process.env.DEPLOY_PRIME_URL,/^https:\/\/[a-z0-9-]{1,63}--[a-z0-9-]{1,63}\.netlify\.app\/?$/),
  deployId:shape(process.env.DEPLOY_ID,/^[a-f0-9]{24}$/),
  branch:shape(process.env.BRANCH,/^[A-Za-z0-9._\/-]{1,200}$/),
  siteName:shape(process.env.SITE_NAME,/^[a-z0-9-]{1,63}$/),
};
writeFileSync(new URL('../apps/web/src/google-analytics/deploy-metadata.ts',import.meta.url),`// Generated at Netlify build time by scripts/creator-payout-context.mjs; contains no credentials.\n// This committed copy is the local default: context 'local', no alias, so a preview callback fails closed.\nimport type { GoogleAnalyticsDeployMetadata } from '@emgloop/shared';\nexport const GOOGLE_ANALYTICS_DEPLOY_METADATA: GoogleAnalyticsDeployMetadata = ${JSON.stringify(gaMetadata)};\n`);
