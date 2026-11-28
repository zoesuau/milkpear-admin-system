// Legacy VM fixtures extract functions from HTML. Expand only the content-hashed
// app/style references for those fixtures; browsers still load the actual files.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {syncBuiltinESMExports} from 'node:module';
const read=fs.readFileSync;
fs.readFileSync=function(file,...args){
 const name=file instanceof URL?fileURLToPath(file):String(file);
 const value=read.call(this,file,...args);
 if(path.basename(name)!=='index.html')return value;
 let html=value.toString();
 html=html.replace(/<script src="\.\/(admin-app\.[a-f0-9]{16}\.js)"><\/script>/g,(_,asset)=>'<script>'+read(path.join(path.dirname(name),asset),'utf8')+'</script>');
 html=html.replace(/<link rel="stylesheet" href="\.\/(admin-style\.[a-f0-9]{16}\.css)" \/>/g,(_,asset)=>'<style>'+read(path.join(path.dirname(name),asset),'utf8')+'</style>');
 return typeof value==='string'?html:Buffer.from(html);
};
syncBuiltinESMExports();
