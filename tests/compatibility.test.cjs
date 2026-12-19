// 只用合成片段验证兼容边界，不加载或运行游戏。
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {webcrypto,createHash}=require('node:crypto');
const src=fs.readFileSync(path.join(__dirname,'..','PokeCatch-Mega.user.js'),'utf8');
const stop=src.lastIndexOf('  try { loadCfg()');
assert(stop>0);
const api=vm.runInNewContext(src.slice(0,stop)+
  'return {ruleText,canonical,matchRule,gemPriceTable,RULE_DIGESTS};})();',
  {window:{crypto:webcrypto},document:{getElementById:()=>null}});
const normalized=(k,s)=>api.canonical(api.ruleText(k,s));
const digest=s=>createHash('sha256').update(s).digest('hex').slice(0,24);

test('仅忽略绑定到无关导出的方法，嵌套语句、字符串及注释中的大括号不会吞掉战斗逻辑',()=>{
  const game='function aa(x){return x+1}function bb(x){return x*4}w.Game={tradeBlock:aa,statsOf:bb}}(),a';
  const first=normalized('game',game);
  assert(first.includes('*4'));
  const next=game.replace('return x+1','if(x){/* } */return {name:"}",value:`test${x}`}}// }\nreturn 4');
  assert.equal(first,normalized('game',next));
  assert.notEqual(first,normalized('game',next.replace('x*4','x*5')));
  assert.notEqual(first,normalized('game',next.replace('tradeBlock:aa','tradeBlock:bb')));
  assert.notEqual(first,normalized('game',next+';a.Game.statsOf=other'));
  assert.throws(()=>api.canonical('{/* unfinished',true));
});

test('精英通关时间的对象简写等价，层数、记录值和战斗改动仍可识别',()=>{
  const sample='function a(k,at){return {t:k,at,ats:{...p?.ats,[k]:at},team:q}}function b(){return 42}w.Adventure={step:b}}(),a';
  const norm=s=>normalized('adventure',s);
  const expected=norm(sample.replace(',at,',',at:at,'));
  assert(expected.includes('at:'));
  assert.equal(norm(sample),expected);
  for(const s of [sample.replace('t:k','t:2'),sample.replace('[k]:at','[k]:0'),sample.replace('42','43'),sample.replace(',at,',',time,')]){
    assert.notEqual(norm(s),expected);
  }
});

test('天气预报的展示可变，昼夜判定和当前天气仍需完全一致',()=>{
  const clock='.DAYTIME=function(){return{from:8}}(),a.WEATHER=function(){function a(){return 1}function b(){return 24}return{current:a,hours:b}}(),a';
  const plain=normalized('clock',clock);
  assert(plain.includes('from:8'));
  assert.equal(plain,normalized('clock',clock.replace('return 24','return [12,24]')));
  assert.notEqual(plain,normalized('clock',clock.replace('from:8','from:9')));
  assert.notEqual(plain,normalized('clock',clock.replace('return 1','return 0')));
});

test('训练家和场景图片可变，地区、道路、室内标志和遇敌数据仍参与校验',()=>{
  const story='.STORY={TRAINER_CLASSES:[{name:"A"}],REGIONS:[1],CHAPTERS:[{name:"route",wild:3}]},a.SCENES={src:"assets/bg/scenes/a.png",indoor:!0}';
  const plain=normalized('world',story);
  assert(plain.includes('route'));
  assert.equal(plain,normalized('world',story.replace('"A"','"B"').replace('a.png','b.webp')));
  assert.equal(plain,normalized('world',story.replace('wild:3','wild:3,color:"#d8709a",home:"#3b6fe0"')));
  for(const [old,v]of [['route','other'],['wild:3','wild:5'],['!0','!1'],['[1]','[2]']]){
    assert.notEqual(plain,normalized('world',story.replace(old,v)));
  }
});

test('宝石价格仅接受五档正整数，升阶倍率与晶洞概率不能被价格变化掩盖',()=>{
  const section=',GEM_PRICE:[120,170,400,1e3,5e3],RANK_STAT:1.15,MEGA_STONES:{RATE:.1}';
  assert.deepEqual(Array.from(api.gemPriceTable(section)),[120,170,400,1000,5000]);
  for(const x of ['0','4/2','1.1','5e99','1,2','-12','price()']){
    const edited=section.replace('120',x);
    assert.equal(api.gemPriceTable(edited),null);
    assert.equal(api.ruleText('rank',edited),'');
  }
  assert.equal(api.gemPriceTable(section+section),null);
  const first=normalized('rank',section);
  assert.equal(first,normalized('rank',section.replace('120','80')));
  assert.notEqual(first,normalized('rank',section.replace('1.15','1.5')));
  assert.notEqual(first,normalized('rank',section.replace('RATE:.1','RATE:.2')));
});

test('只有第二次摘要匹配才复用规则，改名同时改威力仍会被拒绝',async()=>{
  const a='.MOVES={a:{name:"Attack",power:10,acc:90}}';
  const b=a.replace('Attack','Another');
  const hash=s=>digest(api.canonical(s));
  api.RULE_DIGESTS.moves=[hash(a),digest(normalized('moves',a))];
  const check=s=>api.matchRule('moves',hash(s),s,new TextEncoder());
  assert.equal(await check(b),hash(a));
  for(const s of [b.replace('10','20'),b.replace('90','80'),b.slice(0,-1)]){
    assert.notEqual(await check(s),hash(a));
  }
});
