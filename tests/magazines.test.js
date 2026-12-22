const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ReleaseDate=require('../release-date');
const {coverQuality,dimensions}=require('../cover-quality');
function pngHeader(width,height){const b=Buffer.alloc(33);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.write('IHDR',12);b.writeUInt32BE(width,16);b.writeUInt32BE(height,20);return b}
test('use native cover dimensions; accept small portraits; reject malformed and landscape images',()=>{
 assert.equal(coverQuality(pngHeader(477,700),'image/png').ok,true);
 assert.equal(coverQuality(pngHeader(250,300),'image/png').preferred,false);
 assert.equal(coverQuality(pngHeader(1024,640),'image/png').ok,false);
 assert.equal(coverQuality(Buffer.from([1,2,3]),'image/png').ok,false);
 assert.deepEqual(dimensions(pngHeader(720,1000),'image/png'),{width:720,height:1000});
 assert.equal(coverQuality(pngHeader(480,640),'image/png').ok,true);
});

test('release dates exclude issue months, update dates, invalid dates and ambiguous archives',()=>{
  assert.equal(ReleaseDate.extract('発売日：2026年11月13日'),'2026-11-13');
  assert.equal(ReleaseDate.extract('2026.11.12（木）発売'),'2026-11-12');
  for(const value of ['2026年12月号','更新日 2026-11-13','発売日 2026-02-30','2026-11-13発売 / 2026-11-06発売'])assert.equal(ReleaseDate.extract(value),'');
});
test('NEW uses Tokyo calendar days and different weekly/monthly windows',()=>{
  const now=new Date('2026-11-12T15:00:00Z');
  assert.equal(ReleaseDate.isNew('2026-11-13',now,3),true);
  assert.equal(ReleaseDate.isNew('2026-11-11',now,3),true);
  assert.equal(ReleaseDate.isNew('2026-11-10',now,3),false);
  assert.equal(ReleaseDate.isNew('2026-11-07',now,7),true);
  assert.equal(ReleaseDate.isNew('2026-11-06',now,7),false);
  assert.equal(ReleaseDate.isNew('2026-11-14',now,7),false);
});

// A small DOM model verifies element identity, filtering and storage-independent loading.
class Element{
  constructor(){this.children=[];this.value='';this.dataset={};this.classList={toggle(){}};}
  setAttribute(){}
  append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node)}}
  replaceChildren(...nodes){this.children=[];this.append(...nodes)}
  insertBefore(node,before){if(node.parent){const i=node.parent.children.indexOf(node);if(i>=0)node.parent.children.splice(i,1)}const i=before?this.children.indexOf(before):-1;this.children.splice(i<0?this.children.length:i,0,node);node.parent=this}
  remove(){this.parent.children.splice(this.parent.children.indexOf(this),1)}
  get lastElementChild(){return this.children.at(-1)}
  set innerHTML(value){this.children=[];if(value)this.append(new Element())}
}
function browser(){
  const elements=new Map();
  const context=vm.createContext({console,ReleaseDate,AbortSignal,Date,Intl,JSON,Set,Map,Promise,
    document:{getElementById(id){if(!elements.has(id))elements.set(id,new Element());return elements.get(id)},createElement(){return new Element()},querySelectorAll(){return []}},
    localStorage:{getItem(){return null}},indexedDB:{open(){throw Error('disabled')}},
    setTimeout(){},requestAnimationFrame(){},fetch:async()=>({ok:true,json:async()=>({image:'data:image/png;base64,AA==',releaseDate:'2026-11-13',verifiedLatest:true,width:720,height:1000,qualityVersion:1})})});
  vm.runInContext(fs.readFileSync(require.resolve('../app.js'),'utf8').replace(/Promise\.race[\s\S]*$/, ''),context);
  return {context,elements,run:code=>vm.runInContext(code,context)};
}
test('unchanged cards retain their DOM nodes, including when filters change',()=>{
  const b=browser(),grid=b.elements.get('grid'),first=grid.children[0];
  b.run('render()');assert.equal(grid.children[0],first);
  b.run("cat='comic';render();cat='all';render()");assert.equal(grid.children[0],first);
  b.run("data[1].cover='image';data[1].status='found';render()");assert.equal(grid.children[0],first);
});
test('failed refresh retains an existing image and hides its NEW badge',async()=>{
  const b=browser();
  b.run("data[0].cover='saved';data[0].releaseDate='2026-11-13';fetch=async()=>{throw Error('offline')}");
  await b.run('lookup(data[0])');
  assert.equal(b.run('data[0].cover'),'saved');assert.equal(b.run('data[0].stale'),true);
  assert.equal(b.run('isNewIssue(data[0])'),false);
});
test('fresh saved covers skip requests; a forced refresh keeps them visible',async()=>{
  const b=browser();
  b.run("let calls=0;data.forEach(x=>{x.cover='saved';x.status='found';x.cachedAt=Date.now()});fetch=async()=>{calls++;return {ok:true,json:async()=>({image:'updated',verifiedLatest:true,width:720,height:1000,qualityVersion:1})}}");
  await b.run('load()');assert.equal(b.run('calls'),0);
  const loading=b.run('load(true)');assert.equal(b.run('data[0].cover'),'saved');
  await loading;assert.equal(b.run('calls'),b.run('data.length'));
  assert.equal(b.run('data[0].cover'),'updated');assert.equal(b.run('busy'),false);
});

test('API deduplicates requests, caches successful images and preserves them on refresh failure',async()=>{
  let requests=0,offline=false;
  const context=vm.createContext({require:require('node:module').createRequire(require.resolve('../api/cover')),module:{exports:{}},process,Buffer,TextDecoder,URL,AbortSignal,Date,Map,
    fetch:async url=>{requests++;if(offline)throw Error('offline');
      if(String(url).endsWith('.jpg'))return new Response(pngHeader(720,1000),{headers:{'content-type':'image/png'}});
      const html='<article><img src="/_next/image?url=https%3A%2F%2Fimages.microcms-assets.io%2Fassets%2Ftest%2Fitem%2Fmagazine_cover_1.jpg&amp;w=128&amp;q=75" alt="週刊少年チャンピオン"><time dateTime="2026-11-13">発売</time><h3>週刊少年チャンピオン</h3><a href="https://magazines.akitashoten.co.jp/w-champion">公式サイト</a></article>';
      return {ok:true,url:String(url),headers:new Headers({'content-type':'text/html;charset=utf-8'}),arrayBuffer:async()=>Buffer.from(html)};
    }});
  vm.runInContext(fs.readFileSync(require.resolve('../api/cover'),'utf8'),context);
  async function request(refresh=false){const res={headers:{},setHeader(k,v){this.headers[k]=v},status(code){this.code=code;return this},json(value){this.value=value},send(){}};await context.module.exports({method:'GET',url:'/api/cover?name='+encodeURIComponent('週刊少年チャンピオン')+(refresh?'&refresh=1':'')},res);return res}
  const [a,b]=await Promise.all([request(),request()]);
  assert.equal(requests,2);assert.equal(a.value.image,b.value.image);
  assert.equal(a.value.releaseDate,'2026-11-13');
  assert.equal(a.value.width,720);
  assert.equal(a.value.originalImage,'https://images.microcms-assets.io/assets/test/item/magazine_cover_1.jpg');
  await request();assert.equal(requests,2);
  offline=true;const stale=await request(true);
  assert.equal(stale.value.image,a.value.image);assert.equal(stale.value.stale,true);
  assert.equal(stale.headers['Cache-Control'],'no-store');
});

test('a small verified current cover can replace an old one, while an unverified cover cannot',async()=>{
 const b=browser();
 b.run("data[0].cover='verified';data[0].verifiedLatest=true;fetch=async()=>({ok:true,json:async()=>({image:'thumbnail',width:250,height:300,qualityVersion:1,verifiedLatest:true})})");
 await b.run('lookup(data[0])');
 assert.equal(b.run('data[0].cover'),'thumbnail');
 assert.equal(b.run('data[0].stale'),false);
 assert.equal(b.run('isNewIssue(data[0])'),false);
 b.run("fetch=async()=>({ok:true,json:async()=>({image:'older-issue',width:900,height:1300,qualityVersion:1,verifiedLatest:false})})");
 await b.run('lookup(data[0])');
 assert.equal(b.run('data[0].cover'),'thumbnail');
 assert.match(b.run('coverLabel(data[0])'),/前回取得/);
});

test('publisher search excludes future PARADE and digital editions, and validates edition date',()=>{
 const context=vm.createContext({require:require('node:module').createRequire(require.resolve('../api/cover')),module:{exports:{}},process,Buffer,TextDecoder,URL,AbortSignal,Date,Intl,Map});
 vm.runInContext(fs.readFileSync(require.resolve('../api/cover'),'utf8')+'\nmodule.exports.select=shogakukanProducts;',context);
 const records=[
  {document:{title:'ＰＡＲＡＤＥ　２０２６年１２月号',url:'/books/09103245',publish_date:'2026-12-02 00:00:00'}},
  {document:{title:'ＰＡＲＡＤＥ　２０２７年２月号',url:'/books/09103246',publish_date:'2027-02-02 00:00:00'}},
  {document:{title:'PARADE Digital Photobook',url:'/books/09103247',publish_date:'2026-12-12 00:00:00'}},
  {document:{title:'ＰＡＲＡＤＥ　２０２６年１０月号',url:'/books/09103244',publish_date:'2026-10-01 00:00:00'}},
 ];
 const html='<div data-page="'+JSON.stringify({props:{records}}).replaceAll('"','&quot;')+'"></div>';
 const result=context.module.exports.select(html,'2026-12-22');
 assert.equal(result.length,2);
 assert.equal(result[0].url,'/books/09103245');
});
