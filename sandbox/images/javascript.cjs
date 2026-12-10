#!/usr/local/bin/node
'use strict';
// Runs only INSIDE an individually isolated container. This file is not a sandbox boundary.
const fs=require('node:fs');
let size=0,chunks=[];
process.stdin.on('data',chunk=>{size+=chunk.length;if(size>32768)process.exit(2);chunks.push(chunk);});
process.stdin.on('end',async()=>{
 try{
  const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if(input.protocol!==1||typeof input.code!=='string'||input.code.length>3500||!Array.isArray(input.args)||input.args.length>4)process.exit(2);
  fs.writeFileSync('/work/solution.cjs',input.code+'\nmodule.exports = solve;\n',{mode:0o600,flag:'wx'});
  const solve=require('/work/solution.cjs');if(typeof solve!=='function')process.exit(2);
  const value=await solve(...input.args);
  const result=JSON.stringify({protocol:1,value});if(result===undefined)process.exit(2);
  process.stdout.write(result);
 }catch{process.stderr.write('Candidate program failed.');process.exitCode=1;}
});
