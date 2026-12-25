'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const file = process.env.WORKER_SOURCE || require('node:path').join(__dirname,'..','static','sw.js');
const source = fs.readFileSync(file, 'utf8');
const origin = 'https://example.invalid';

function setup(headers={}, opts={}){
 const listeners = {};
 const writes=[];const deletes=[];const requests=[];
 const response = {ok:true,type:'basic',headers:new Headers(headers),clone(){return this}};
 const cache = {async put(request){if(opts.cacheFailure)throw new Error('quota');writes.push(request.url||request)},async addAll(){},async delete(request){deletes.push(request.url);return true}};
 const request = {method:'GET',url:origin+(opts.path||'/about/'),destination:'',mode:'navigate',headers:new Headers(opts.requestHeaders||{})};
 const context = {URL, self:{location:{origin},addEventListener(k,f){listeners[k]=f},skipWaiting(){}},caches:{async open(){return cache},async match(){return undefined}},fetch:async(path,options)=>{requests.push({path,options});return response}, Response:{error(){return {error:true}}}};
 vm.runInNewContext(source,context);
 let result;
 listeners.fetch({request,respondWith(value){result=value},waitUntil(){}});
 return {writes,deletes,requests,response,result,listeners};
}
test('public response stays available and caches normally',async()=>{const x=setup({'Cache-Control':'public, max-age=60'});assert.equal(await x.result,x.response);assert.equal(x.writes.length,1)});
test('private and no-store responses are not persisted',async()=>{for(const headers of [{'Cache-Control':'private'},{'Cache-Control':'no-store'},{'Cache-Control':'PUBLIC, NO-STORE'},{Vary:'Cookie'},{Vary:'Authorization'},{Vary:'*'}]){const x=setup(headers);assert.equal(await x.result,x.response);assert.deepEqual(x.writes,[],JSON.stringify(headers));assert.equal(x.deletes.length,2,"Old cached copies are discarded");}});
test('authorized and query requests bypass shared cache',async()=>{for(const opts of [{requestHeaders:{Authorization:'Bearer synthetic'}},{path:'/about/?preview=synthetic'}]){const x=setup({},opts);assert.equal(x.result,undefined);assert.deepEqual(x.writes,[]);}});
test('cache write failure does not replace a successful network response',async()=>{const x=setup({}, {cacheFailure:true});assert.equal(await x.result,x.response)});

test('first install omits credentials and only precaches public responses',async()=>{
 for(const headers of [{'Cache-Control':'public'},{'Cache-Control':'private, no-store'}]){
  const x=setup(headers);let install;
  x.listeners.install({waitUntil(value){install=value}});
  await install;
  const coreRequests=x.requests.filter(r=>typeof r.path==='string');
  assert.equal(coreRequests.length,4);
  assert.ok(coreRequests.every(r=>r.options.credentials==='omit'));
  assert.equal(x.writes.filter(path=>path.startsWith('/')).length,headers['Cache-Control']==='public'?4:0);
 }
});
