// node --test tests/stones.test.cjs
// 在独立上下文使用虚构存档，不启动页面。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname,'..','PokeCatch-Mega.user.js'),'utf8');
const stop = source.lastIndexOf('  try { loadCfg()');
assert(stop > 0);
const {buildRows,scanChapter,scanSpot,boostedRate,raidStreak,clientFor,chapterConfig,spotConfig,stoneSupport,PITY_RULES} = vm.runInNewContext(
  source.slice(0,stop)+'return {buildRows,scanChapter,scanSpot,boostedRate,raidStreak,clientFor,chapterConfig,spotConfig,stoneSupport,PITY_RULES};})();',
  {window:{},document:{getElementById:()=>null}}, {timeout:4000});
const latest = '/bundle/app.0858e68d80.js';
const prior = '/bundle/app.b2c3cb2405.js';
const current = '/bundle/app.21515a1bca.js';
const configText = ',MEGA_CHAPTER:{GEM:.03,SHINY:.1,POWER:.6,HP:4,EVENT:.075,PITY:{FROM:30,STEP:.005,SHINY_FROM:5,SHINY_STEP:.01}}';
const save = () => ({
  trainer:{id:'unit',since:123},adv:{unlocked:101,badges:['Maître Kalos']},
  mons:[],team:[],mega:{g:{},s:{},q:{},r:{}},under:{opened:[0,0,0,0,1]}
});

test('新构建启用进化石保底，旧构建继续沿用原掉率，精英独立校验',()=>{
  for (const build of [latest, '/bundle/app.f62bce8f30.js',current,'/bundle/app.784c82c0ab.js','/bundle/app.c76e4027d8.js']) {
    const client = clientFor(build);
    assert(client.prediction && client.pity && client.elite && client.modern);
  }
  assert(clientFor(prior).prediction && !clientFor(prior).pity && clientFor(prior).elite);
  const chapter={key:'test'};
  const sample=(_,key,step,column)=>column===0?.6:.001;
  const streak=[0,0];
  const r=scanChapter(chapter,0,sample,false,false,streak);
  assert.equal(r.n,1);
  assert.equal(r.s,2);
  assert.equal(scanChapter(chapter,0,sample,false,false).s,undefined);
  assert.deepEqual(streak,[0,0]);
});

test('v0.6.248 普通第 31 场为 3.5%，闪光第 6 场仍为 4%，提示和预测同源',()=>{
  const cfg=clientFor(current).config;
  assert.deepEqual(cfg,chapterConfig(configText));
  const roll=(_,k,i,col)=>col===0?.8:.037;
  const scan=b=>scanChapter({key:'test'},30,roll,false,false,[30,5],clientFor(b).config);
  assert.equal(scan(latest).n,31);
  assert.equal(scan(current).n,32);
  assert.equal(scanChapter({key:'test'},5,roll,true,false,[30,5],cfg).s,6);
  const s=save();
  s.mega.dry=Object.fromEntries(buildRows(s,current).ch.map(r=>[r.key,{n:30,s:5}]));
  const rows=buildRows(s,current).ch;
  const r=rows.find(x=>x.hint.includes('普通首领'));
  assert.match(r.hint,/掉率 3\.5%/);
  s.mega.g[r.key]=[1,0];
  assert.match(buildRows(s,current).ch.find(x=>x.key===r.key).hint,/掉率 4%/);
});

test('接受合法平衡调整，公式、重复字段、非整数门槛和越界概率均不能当数值使用',()=>{
  const cfg=chapterConfig(configText.replace('STEP:.005','STEP:2e-3').replace('SHINY:.1','SHINY:.2'));
  assert.equal(cfg.step,.002);
  assert.equal(raidStreak({},'test',40,cfg)[1],8);
  for(const x of ['STEP:1.1','STEP:-.01','STEP:a()','STEP:.01,STEP:.01','STEP:NaN','STEP:.01+1']) {
    assert.equal(chapterConfig(configText.replace('STEP:.005',x)),null);
  }
  assert.equal(chapterConfig(configText.replace('FROM:30','FROM:1.5')),null);
  const spot=spotConfig('const x=.02,y=20,z={FROM:4,STEP:.003};doCheck()');
  assert.equal(spot.reference,'const x=.01,y=15,z={FROM:30,STEP:.005};doCheck()');
  assert.equal(scanSpot({key:'test'},6,(_,k,i,col)=>col===0?.028:.8,false,false,6,spot.values).n,7);
  assert.equal(spotConfig('const x=.02,y=20,z={FROM:4,STEP:foo()}'),null);
});

test('独立规则异常只暂停对应来源，共用随机序列异常停止全部预测',()=>{
  const checks=['save','seed','stones','weather','clock','raidRoll','wildRoll','spotRoll','take','gems'];
  const hashes={...Object.fromEntries(checks.map(k=>[k,'known'])),...PITY_RULES,rank:'9d1c3a6cdca9e9ac5b9a9dfa'};
  const flags=(bad,raidConfig=configText)=>{
    const c=stoneSupport({raidConfig},hashes,new Set(bad));
    return [c.ch,c.wild,c.spot,c.geodes];
  };
  assert.deepEqual(flags([]),[true,true,true,true]);
  assert.deepEqual(flags([],configText.replace('STEP:.005','STEP:calc()')),[false,true,true,true]);
  assert.deepEqual(flags(['raidRoll']),[false,true,true,true]);
  assert.deepEqual(flags(['clock']),[false,true,true,true]);
  assert.deepEqual(flags(['weather']),[false,true,true,true]);
  assert.deepEqual(flags(['wildRoll']),[true,false,true,true]);
  assert.deepEqual(flags(['take']),[true,true,false,true]);
  assert.deepEqual(flags(['gems']),[true,true,true,false]);
  assert.deepEqual(flags(['seed']),[false,false,false,false]);
});

test('普通、闪光保底分别按同色连续未掉次数累加，路卡利欧维持首胜掉落',()=>{
  assert.equal(boostedRate(.03,29,30,.01),.03);
  assert.equal(boostedRate(.03,30,30,.01),.04);
  assert.equal(boostedRate(.03,4,5,.01),.03);
  assert.equal(boostedRate(.03,5,5,.01),.04);
  assert.equal(boostedRate(.03,200,5,.01),1);
  const roll=(_,key,i,col)=>col===0?(i===1?0:.8):.035;
  const hit=scanChapter({key:'test'},0,roll,false,false,[29,4]);
  assert.equal(hit.n,3);
  assert.equal(hit.s,4);
  assert.equal(scanChapter({key:'lucarionite',gem:1,shiny:true},10,()=>.999,true,false,[0,0]).s,11);
});

test('旧存档初始化与已用掉的普通石，异常计数不显示伪预测',()=>{
  const s=save(),key='gyaradosite';
  s.mega.g[key]=[0,1];
  s.mega.r[key]=59;
  assert.deepEqual(Array.from(raidStreak(s.mega,key,59)),[59,5]);
  const result=()=>buildRows(s,latest).ch.find(r=>r.key===key);
  assert.match(result().hint,/固定闪光首领.*4%/);
  s.mega.dry={[key]:{n:8,s:0}};
  assert.match(result().hint,/3%/);
  s.mega.dry[key].s=-1;
  assert.equal(result().remS,Infinity);
  assert.match(result().status,/计数异常/);
});

test('隐藏点第 31 次开始递增，生成后重置，等待拾取时暂停预测',()=>{
  const roll=(_,key,i,col)=>col===1?.8:.012;
  const result=scanSpot({key:'test'},29,roll,false,false,29);
  assert.equal(result.n,31);
  assert.equal(result.s,62);
  const s=save();
  s.mega.q.gengarite=88;
  s.mega.g.gengarite=[1,0];
  const read=()=>buildRows(s,latest).spot.find(r=>r.key==='gengarite');
  assert.match(read().hint,/下次判定 1%/);
  s.mega.qd={gengarite:30};
  assert.match(read().hint,/1.5%/);
  s.mega.wait={gengarite:1};
  assert.equal(read().s,'已生成，待拾取');
  assert.equal(read().remS,Infinity);
});

test('至尊晶洞的三颗石头共享抽取顺序，已获得的颜色移出，不修改存档',()=>{
  const s=save(),original=JSON.stringify(s);
  const read=()=>buildRows(s,latest).other.filter(r=>r.geode);
  const rows=read();
  assert.equal(JSON.stringify(s),original);
  assert.equal(rows.length,3);
  for(const [key,n,shiny] of [['steelixite',24,131],['aerodactylite',25,139],['sablenite',120,121]]){
    const row=rows.find(r=>r.key===key);
    assert.equal(row.remN,n);
    assert.equal(row.remS,shiny);
  }
  // 计数从 1 开始，第 24、25 个新增晶洞分别对应累计第 25、26 次。
  s.under.opened[4]=26;
  s.mega.g.steelixite=[0,1];
  s.mega.g.aerodactylite=[1,0];
  assert.equal(read().find(r=>r.key==='sablenite').remN,95);
  assert.equal(read().find(r=>r.key==='steelixite').remN,Infinity);
});
