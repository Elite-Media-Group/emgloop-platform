import {build} from 'esbuild';
import {isBuiltin} from 'node:module';
const names=['creator-payout-sync','tto-creator-sync'];
for(const name of names){
 const result=await build({
  entryPoints:[`netlify/jobs/${name}.mts`],
  outfile:`netlify/jobs/dist/${name}.mjs`,
  bundle:true,platform:'node',target:'node22',format:'esm',
  external:['@prisma/client'],
  banner:{js:"import { createRequire as __jobCreateRequire } from 'node:module'; const require = __jobCreateRequire(import.meta.url);"},
  metafile:true,
 });
 for(const output of Object.values(result.metafile.outputs)){
  for(const item of output.imports){
   if(item.external&&!isBuiltin(item.path)&&item.path!=='@prisma/client')throw Error(`Unbundled dependency in ${name}: ${item.path}`);
  }
 }
 console.log(`Bundled ${name} with only Node built-ins and Prisma external`);
}
