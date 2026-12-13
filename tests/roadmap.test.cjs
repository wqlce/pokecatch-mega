// node --test tests/roadmap.test.cjs
// 只载入仓库中的纯计算函数和数值表，不启动页面、读取真实存档或联网。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'PokeCatch-Mega.user.js'), 'utf8');
function section(start, end) {
  const i = source.indexOf(start);
  const j = source.indexOf(end, i + start.length);
  assert(i >= 0 && j > i, '没有找到 ' + start);
  return source.slice(i, j);
}
const model = section('function createPlanner(', 'const Elite =');
const tables = section('function readRoadData()', 'try { loadCfg(); }');
const {createPlanner, db, sim, guide} = vm.runInNewContext(
  model + tables + '\n const db=readEliteData(),sim=createPlanner(db);' +
  '({createPlanner,db,sim,guide:createRoadmap(db,readRoadData(),sim)})', {}, { timeout: 5000 }
);

function sample(ids) {
  const mons = ids.map((id, i) => ({
    id, uid: 'test-' + i, shiny: true, level: 50, rank: 0, reg: db.mons[id].reg
  }));
  return {
    mons, team: mons.slice(0, 6).map(m => m.uid), dex: {},
    adv: {unlocked:101, badges:[db.open, db.region.kalos.badge]},
    mega: {g:{}, s:{}}, under: {gems:{}}, items:{}
  };
}

test('基准只算 74 项，轮换形态不重复计权，所有参考队伍合法', () => {
  assert.equal(new Set(guide.list.map(x => x.id)).size, Object.keys(db.mons).length);
  assert.equal(guide.list.length, 908);
  assert.equal(guide.fights.length, 77);
  assert.equal(guide.list.filter(x => x.reviewed).length, 91);
  for (const [size, avg, high] of [[6,67.1,44],[7,75.4,52],[8,81.8,59],[10,87.5,62],[12,90.3,65],[14,93.6,66]]) {
    const s = guide.summary(size);
    assert.equal(s.total,74);
    assert.equal(+s.avg.toFixed(1),avg);
    assert.equal(s.high,high);
  }
  for (let n=6; n<=14; n++) for (const f of guide.fights) for (const night of [false,true]) {
    const {team,win} = guide.match(f,n,night);
    assert.equal(team.length,6);
    assert(team.every(id => guide.book.slice(0,n).includes(id)));
    assert(sim.valid({side:'all'},team.map(id => ({id,u:id,side:'all'}))));
    assert(win>=0 && win<=1);
  }
});

test('可用前身、同名形态和交换出去后仅剩的图鉴记录分开看', () => {
  const s = sample([248,102,646,250]);
  s.dex[64602] = {shiny:1};
  s.mons[0].rank=3;
  s.mons[1].rank=1;
  s.mons[3].shiny=false;
  s.mega.g.tyranitarite=[1,0];
  const snapshot = JSON.stringify(s),p=sim.read(s);
  assert.equal(guide.lookup({q:'幼基拉斯',slot:'mega'},p)[0].id,72481);
  assert.equal(guide.inspect(72481,p).missing.join(','),'s.tyranitarite');
  assert.equal(guide.inspect(72481,p).need,9);
  assert.equal(guide.inspect(103,p).locked.id,102);
  assert.equal(guide.inspect(64602,p).shiny,null);
  assert.equal(guide.inspect(250,p).normal.id,250);
  for (const id of [103,464]) assert(guide.places(id,p).some(r => r.name.includes('粉红徽章 · 狩猎地带')));
  assert(guide.clues(74481).some(s => s.includes('钢铁岛')));
  assert.equal(JSON.stringify(s),snapshot);
});

test('双属性宝石允许混付，同一颗库存不能重复抵扣', () => {
  const p=sim.read(sample([437]));
  p.wallet={'psychic:1':15,'bug:1':15};
  assert.equal(guide.budget(10,p).used,30);
  p.wallet['grass:1']=15;
  const b=guide.budget(10,p);
  assert.equal(b.used,45);
  assert.equal(b.short,105);
  const spent={};
  for(const r of b.rows){
    assert.equal(Object.values(r.paid).reduce((a,x)=>a+x,0)+r.short,r.need);
    for(const [k,n] of Object.entries(r.paid))spent[k]=(spent[k]||0)+n;
  }
  assert.deepEqual(spent,p.wallet);
});

test('未完成进化时保留分支，队友进化须先有合适伙伴', () => {
  const s=sample([102,588]);
  s.under.gems=Object.fromEntries(Object.keys(db.gems).map(k=>[k,15]));
  const choices=i=>{const p=sim.read(s);return sim.choices(p,p.mons[i],{mode:'long',rankLimit:1})};
  assert(!choices(0).some(a=>a.to.r>0));
  assert(!choices(1).some(a=>a.to.id===589));
  s.items['leaf-stone']=1;
  s.mons.push({...s.mons[1],id:616,uid:'partner'});
  assert(choices(0).some(a=>a.to.id===103&&a.to.r===1&&a.spend['leaf-stone']===1));
  assert(choices(1).some(a=>a.to.id===589&&a.path[0].party===616));
});

test('换人复算遵守传说和 Mega 名额，日夜与固定月相使用相应对照', () => {
  const p=sim.read(sample([250]));
  const ray=guide.fights.find(x=>x.foe===384);
  const change=guide.trySwap(ray,false,6,64602,'full',p);
  assert.equal(change.out,250);
  assert(change.next>change.win);
  assert.equal(change.next,guide.match(ray,8,false).win);
  assert(guide.trySwap(ray,false,6,73821,'full',p).blocked);
  for(const id of [488,491,'kanto']) {
    const f=guide.fights.find(x=>x.id===id);
    for(const dark of [true,false]){
      const res=guide.trySwap(f,dark,8,null,'full',p);
      assert.equal(res.night,id==='kanto'?dark:true);
      assert.equal(res.win,guide.match(f,8,dark).win);
    }
  }
});
test('全图鉴仅辅助长期选材，不给胜率加分', async () => {
  // 为隔离选材偏好的影响，在测试副本里加入一个与骑士蜗牛相同的对照。
  const other=999999;
  const local=createPlanner({...db,mons:{...db.mons,[other]:{...db.mons[589]}}});
  const save=sample([150,248,589,442,103,435,687,589]);
  save.mons[2].id=other;
  save.mons.forEach((m,i)=>{
    m.shiny=i===2||i===7;
    m.level=m.shiny?40:100;
  });
  save.dex[150]={caught:1};
  const p=local.read(save,{scope:'zone',night:false});
  const plan=road=>local.plan(p,{mode:'long',limit:1,threshold:.95,quality:'fast',road,merit:guide.merit});
  const a=await plan(false),b=await plan(true);
  assert.equal(a.steps[0].to.id,other);
  assert.equal(b.steps[0].to.id,589);
  assert.equal(a.rows[0].after.win,b.rows[0].after.win);
  assert.equal(a.future[0].after.win,b.future[0].after.win);
});
