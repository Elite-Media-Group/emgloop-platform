import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { connectConfig, CONNECT_SCOPE, protectedResourceMetadataUrl, TOKEN_SHAPE } from '../../../../connector/config';
import { connectorAuth } from '../../../../connector/runtime';
import { createLoopMcp } from '../../../../connector/mcp-tools';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function POST(request:Request) {
  const config=connectConfig();
  if(!config) return new Response(null,{status:404});
  const headers={'Cache-Control':'no-store'};
  const origin=request.headers.get('origin');
  if(origin && origin!=='https://chatgpt.com' && origin!==config.issuer) return new Response(null,{status:403,headers});
  // Credentials are accepted only as a bearer header, never browser cookie or query parameter.
  const bearer=/^Bearer ([A-Za-z0-9_-]+)$/i.exec(request.headers.get('authorization')??'')?.[1];
  const unauthorized=()=>new Response(null,{status:401,headers:{...headers,'WWW-Authenticate':`Bearer resource_metadata="${protectedResourceMetadataUrl(config)}", scope="${CONNECT_SCOPE}"`}});
  if(!bearer||!TOKEN_SHAPE.test(bearer)) return unauthorized();
  try {
    const principal=await connectorAuth.authenticate(bearer,config,config.allowedUsers);
    if(!principal) return unauthorized();
    if(!await connectorAuth.takeThrottle('mcp:'+principal.connectionId,120)) return new Response(null,{status:429,headers:{...headers,'Retry-After':'60'}});
    const server=createLoopMcp(config,bearer);
    const transport=new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true,maxRequestBodySize:65536});
    await server.connect(transport);
    try {
      const response=await transport.handleRequest(request);
      response.headers.set('Cache-Control','no-store');
      return response;
    } finally { await server.close(); }
  } catch { return new Response(null,{status:503,headers}); }
}
export function GET(){return new Response(null,{status:405,headers:{Allow:'POST','Cache-Control':'no-store'}});}
export function DELETE(){return GET();}
