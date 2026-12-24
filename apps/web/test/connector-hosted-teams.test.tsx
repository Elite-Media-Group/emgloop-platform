import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hostedTeamsViewer} from '../src/connector/hosted-teams-config';
const a={organizationId:'org',userId:'owner-a',systemRole:'OWNER'},b={...a,userId:'owner-b'};
const ea={organizationId:'org',userId:'owner-a',viewerUrl:'https://alpha.teams-browser.emgloop.com/'},eb={...ea,userId:'owner-b',viewerUrl:'https://beta.teams-browser.emgloop.com/'};
const env={LOOP_HOSTED_TEAMS_ENABLED:'true',LOOP_CONNECT_ALLOWED_USER_IDS:'owner-a,owner-b',LOOP_HOSTED_TEAMS_VIEWERS:JSON.stringify([ea,eb])};
test('hosted browser is opt-in and bound to exact organization, owner and unique viewer',()=>{
 assert.equal(hostedTeamsViewer(a,{}),null);
 assert.deepEqual(hostedTeamsViewer(a,env),ea);assert.deepEqual(hostedTeamsViewer(b,env),eb);
 for(const person of [{...a,systemRole:'ADMIN'},{...a,organizationId:'other'},{...a,userId:'outsider'}])assert.equal(hostedTeamsViewer(person,env),null);
 for(const entries of [[ea,{...eb,viewerUrl:ea.viewerUrl}],[ea,{...eb,userId:ea.userId}],[ea,{...eb,userId:'outsider'}]])assert.equal(hostedTeamsViewer(a,{...env,LOOP_HOSTED_TEAMS_VIEWERS:JSON.stringify(entries)}),null);
});
test('no bearer links, untrusted origin, alternate port, path, userinfo or subdomain confusion',()=>{
 for(const viewerUrl of ['http://alpha.teams-browser.emgloop.com/','https://alpha.teams-browser.emgloop.com:9090/','https://alpha.teams-browser.emgloop.com/?token=secret','https://alpha.teams-browser.emgloop.com/#x','https://alpha.teams-browser.emgloop.com/admin','https://alpha.teams-browser.emgloop.com.evil.example/','https://evil.example/','https://user:pass@alpha.teams-browser.emgloop.com/','https://teams-browser.emgloop.com/','https://a.b.teams-browser.emgloop.com/','https://alpha.teams-browser.emgloop.com'])assert.equal(hostedTeamsViewer(a,{...env,LOOP_HOSTED_TEAMS_VIEWERS:JSON.stringify([{...ea,viewerUrl}])}),null,viewerUrl);
});
test('embedded page uses only server-derived owner viewer, independent permission, isolated frame and no token input',()=>{
 const page=readFileSync(new URL('../src/app/app/chats/teams-browser/page.tsx',import.meta.url),'utf8');
 assert.match(page,/await requirePermission\('sourceConnections','view'\)/);
 assert.match(page,/const viewer=hostedTeamsViewer\(session\);\s*if\(!viewer\)notFound\(\)/);
 assert.match(page,/src=\{viewer.viewerUrl\} sandbox="allow-scripts allow-same-origin allow-forms" referrerPolicy="no-referrer"/);
 assert.doesNotMatch(page,/searchParams|allow-top-navigation|allow-popups|allow-downloads/);
});
