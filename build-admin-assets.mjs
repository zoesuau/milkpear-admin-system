// Run after editing the referenced app or stylesheet. Keep prior assets so a
// cached HTML document can still finish loading across a Pages deployment.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const page=new URL('./index.html',import.meta.url);
let html=fs.readFileSync(page,'utf8');
for(const [kind,extension] of [['app','js'],['style','css']]){
 const names=[...new Set([...html.matchAll(new RegExp('admin-'+kind+'\\.[a-f0-9]{16}\\.'+extension,'g'))].map(m=>m[0]))];
 assert.equal(names.length,1,'one current '+kind+' asset required');
 const oldName=names[0],content=fs.readFileSync(new URL('./'+oldName,import.meta.url));
 const nextName='admin-'+kind+'.'+createHash('sha256').update(content).digest('hex').slice(0,16)+'.'+extension;
 if(nextName!==oldName){fs.writeFileSync(new URL('./'+nextName,import.meta.url),content);html=html.replaceAll(oldName,nextName);}
}
fs.writeFileSync(page,html);
