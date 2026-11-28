/**
 * @file generate-help-locales — Generate complete help pages from a shared structure and reviewed copy.
 * @module website/scripts
 */
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HELP_ROUTES, LOCALES, pagePath } from './i18n/manifest.mjs';
import { renderHelp } from './i18n/help.mjs';
const check=process.argv.includes('--check'),drift=[];
for(const {code} of LOCALES) for(const route of HELP_ROUTES) {
  const path=fileURLToPath(new URL('..'+pagePath(code,route)+'index.html',import.meta.url));
  const html=renderHelp(code,route);
  if(existsSync(path)&&readFileSync(path,'utf8')===html)continue;
  drift.push(pagePath(code,route));
  if(!check){mkdirSync(dirname(path),{recursive:true});writeFileSync(path,html);}
}
if(check&&drift.length){console.error('Help output is stale. Run npm run i18n:\n'+drift.join('\n'));process.exitCode=1;}
else console.log(check?'Help translations are up to date.':`Updated ${drift.length} help pages.`);
