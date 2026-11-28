import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
const html=await readFile(new URL('./index.html',import.meta.url),'utf8');
test('small HTML references intact, content-addressed assets and preloads them early',async()=>{
 assert.ok(Buffer.byteLength(html)<100000);
 for(const [kind,extension] of [['app','js'],['style','css']]){
  const matches=[...html.matchAll(new RegExp('admin-'+kind+'\\.([a-f0-9]{16})\\.'+extension,'g'))];
  assert.equal(matches.length,2);
  const asset=matches[0][0],source=await readFile(new URL('./'+asset,import.meta.url),'utf8');
  assert.equal(createHash('sha256').update(source).digest('hex').slice(0,16),matches[0][1]);
  assert.ok(html.indexOf('href="./'+asset+'"')<html.indexOf('<script src="./customer-config.js'));
  if(kind==='app')new vm.Script(source);
 }
});
test('classic app executes after the complete DOM and session adapter, before optional modules',()=>{
 const main=html.match(/<script src="\.\/admin-app\.[a-f0-9]+\.js"><\/script>/)?.[0];
 assert.ok(main);
 const at=html.indexOf(main);
 assert.ok(at>html.indexOf('id="adminAuthOverlay"'));
 assert.ok(at>html.indexOf('<script src="./admin-session-storage.js'));
 assert.ok(at<html.indexOf('<script src="./blackcat-pdf-layout.js'));
 assert.ok(at<html.indexOf('mountOrderBadgeVisibility'));
});
