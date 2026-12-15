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
const {buildRows,scanChapter,scanSpot,boostedRate,raidStreak,clientFor} = vm.runInNewContext(
  source.slice(0,stop)+'return {buildRows,scanChapter,scanSpot,boostedRate,raidStreak,clientFor};})();',
  {window:{},document:{getElementById:()=>null}}, {timeout:4000});
const latest = '/bundle/app.0858e68d80.js';
const prior = '/bundle/app.b2c3cb2405.js';
const save = () => ({
  trainer:{id:'unit',since:123},adv:{unlocked:101,badges:['Maître Kalos']},
  mons:[],team:[],mega:{g:{},s:{},q:{},r:{}},under:{opened:[0,0,0,0,1]}
});

test('新构建启用进化石保底，旧构建继续沿用原掉率，精英独立校验',()=>{
  for (const build of [latest, '/bundle/app.f62bce8f30.js']) {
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
