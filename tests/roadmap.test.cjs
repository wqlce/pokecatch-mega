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

test('普通Ⅴ阶接异色首胜和捕获，已捕获不再排队，联盟止于Ⅴ阶', () => {
  const s=sample([243,484,150,384]);
  for (const m of s.mons) s.dex[m.id]={caught:1};
  s.elite={
    243:{r:{t:5},cx:{won:123}},484:{r:{t:5}},
    150:{r:{t:5},cx:{won:123,caught:456}},384:{t:5,r:{t:4}}
  };
  s.eliteLeague={kanto:{t:5}};
  const raw=JSON.stringify(s);
  const p=sim.read(s,{night:false});
  const cx=sim.read(s,{scope:'chroma'});
  assert.deepEqual(Array.from(cx.targets,f=>f.key),['zone:243/cx2','zone:484/cx1']);
  assert(cx.targets.every(f=>f.t===5&&f.tag==='zone'));
  assert.equal(p.targets[0].key,'zone:243/cx2');
  assert(!p.targets.some(f=>f.id===150||f.id==='kanto'));
  const future=sim.agenda(p,{mode:'long'}).filter(f=>f.parent&&f.chroma);
  assert.equal(future.length,1);
  assert.equal(future[0].parent,'zone:384/5');
  assert.equal(future[0].key,'zone:384/cx1');
  assert(!sim.agenda(sim.read(s,{scope:'regular'}),{scope:'regular',mode:'long'}).some(f=>f.chroma));
  s.elite[73841]={r:{t:5}};
  assert.equal(sim.read(s,{scope:'chroma'}).targets.find(f=>f.id===73841).chroma,2);
  delete s.elite[73841];
  assert.equal(JSON.stringify(s),raw);
});

test('异色首领使用固定加成，与玩家图鉴无关。雷公和帕路奇亚的面板与客户端一致', () => {
  for(const [id,hp,values,damage] of [
    [243,36777,[641,387,342,519,453,519],1.5],
    [484,17436,[641,542,453,674,542,453],.66]
  ]){
    const [factor,power]=db.chroma.knobs[id];
    assert.equal(power,damage);
    for(const bonus of [0,.2]){
      const p={bonus:{[db.mons[id].reg]:bonus}};
      const v=sim.stats(p,{id,lv:100,r:5,chroma:true},{tag:'zone',t:5},4.5*factor);
      assert.deepEqual(Array.from(v.values),values);
      assert.equal(v.hp,hp);
    }
  }
});

test('异色实战使用存档队伍、优先尝试免费替换，复算后核对 95% 门槛', async () => {
  const s=sample([103,589,464,609,64602,72481,243,445]);
  for(const m of s.mons)Object.assign(m,{level:100,rank:5});
  for(let i=1;i<=721;i++)s.dex[i]={caught:1,shiny:i!==243};
  s.elite={243:{r:{t:5},cx:{won:1}}};
  const raw=JSON.stringify(s);
  const p=sim.read(s,{scope:'chroma',night:false});
  const r=await sim.plan(p,{mode:'long',threshold:.95,quality:'fast',limit:1,merit:guide.cxMerit});
  const row=r.rows[0];
  assert.equal(r.rows.length,1);
  assert.equal(r.future.length,0);
  assert(row.current.win<.9 && row.before.win>=.95);
  assert.equal(r.before,1);
  assert.equal(r.steps.length,0);
  assert.equal(JSON.stringify(s),raw);
});

test('异色图鉴排序及对局独立计算，轮换组合在 71 个形态中均合法', () => {
  const list=guide.lookup({order:'cx'});
  assert.equal(list.length,908);
  assert(list.every((v,i)=>Number.isFinite(v.cx)&&(!i||v.cx<=list[i-1].cx)));
  const fights=guide.fights.filter(f=>f.foe);
  assert.equal(fights.length,71);
  assert.equal(new Set(fights.map(f=>f.id)).size,68);
  for(const f of fights){
    const cx={...f,chroma:2};
    assert(db.chroma.knobs[f.foe]);
    for(const night of [false,true])for(let n=6;n<=14;n++){
      const pick=guide.match(cx,n,night);
      assert.equal(pick.team.length,6);
      assert(pick.team.every(id=>guide.book.slice(0,n).includes(id)));
      assert(sim.valid({side:'all'},pick.team.map(id=>({id,u:id,side:'all'}))));
      assert(pick.win>=0&&pick.win<=1);
    }
    const dark=cx.when==='night';
    const pick=guide.match(cx,8,dark);
    assert.equal(guide.trySwap(cx,dark,8,null,'full',{}).win,pick.win);
  }
});

test('只读发布版没有旧挂机控制器、模拟点击或游戏存档写入',()=>{
  assert.doesNotMatch(source,/runAuto\b|gameClick\b|syncLoops\b|startAutoRaid\b|syncSpotTeam\b|considerFruit\b|CFG\.auto\b/);
  assert.doesNotMatch(source,/\.click\s*\(|\.dispatchEvent\s*\(|\.(?:setItem|removeItem|clear)\s*\(\s*['"]gachamon/);
  assert.doesNotMatch(source,/(?:localStorage|sessionStorage)\s*\.\s*(?:setItem|clear|removeItem)/);
  assert.match(source,/window\.localStorage\.getItem\("gachamon-save-v1"\)/);
});
