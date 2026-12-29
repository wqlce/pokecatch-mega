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

test('单关独立复算少人和满编，等胜率可省行动，不能为省行动牺牲胜率',async()=>{
  const s=sample([103,589,464,609,64602,72481,145,250]);
  for(const m of s.mons)Object.assign(m,{level:100,rank:5});
  for(let i=1;i<=721;i++)s.dex[i]={caught:1,shiny:1};
  const p=sim.read(s,{night:false});
  const saved=JSON.stringify(p);
  const result=await sim.plan({...p,targets:p.targets.filter(f=>[145,250].includes(f.id))},
    {mode:'free',quality:'normal',single:true});
  assert.equal(result.rows.length,2);
  for(const {f,before,alternate,current} of result.rows){
    assert.equal(before.n,288);
    assert.equal(before.n,alternate.n);
    assert(before.win>=current.win);
    for(const x of [before,alternate]){
      assert(sim.valid(f,x.team));
      const replay=sim.sim(p,f,x.team,x.n,750000);
      assert.equal(replay.actions,x.actions);
      assert.equal(replay.win,x.win);
    }
    if(f.id===145){
      assert(before.team.length<6);
      assert.equal(alternate.team.length,6);
      assert.equal(before.win,alternate.win);
      assert(before.actions<=alternate.actions*0.95);
    }else{
      assert.equal(before.team.length,6);
      assert(alternate.team.length<6);
      assert(before.win>alternate.win);
      assert(before.actions>alternate.actions);
    }
  }
  assert.equal(JSON.stringify(p),saved);
});

test('可用成员不足六只时不复制宝可梦，也不会生成虚构满编对照',async()=>{
  const s=sample([145]);
  s.dex[145]={caught:1};
  const p=sim.read(s,{night:false});
  const result=await sim.plan({...p,targets:p.targets.filter(f=>f.id===145)},
    {mode:'free',quality:'fast',single:true});
  const row=result.rows[0];
  assert.equal(row.before.team.length,1);
  assert.equal(row.alternate,undefined);
  assert(row.before.actions>0);
});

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

// v0.6.246 起的周团战、异色形态和新版全图鉴。
const {db: modern, sim: raids, guide: revised} = vm.runInNewContext(
  model + tables + '\n const db=eliteRules(true),sim=createPlanner(db);' +
  '({db,sim,guide:createRoadmap(db,readRoadData(),sim)})', {}, {timeout:5000}
);
const tuesday = Date.parse('2026-12-15T04:00Z');
test('v0.6.354 倒下的低等级队员不再拖慢首领怒气，单人队不变',()=>{
  const s=sample([103,589,464,609,248,437,250]);
  for(const [i,m] of s.mons.entries()){
    Object.assign(m,{level:i===0||i===6?100:1,rank:i===0?5:0});
    s.dex[m.id]={caught:1,shiny:1};
  }
  s.elite={250:{r:{t:4}}};
  const data=vm.runInNewContext(model+tables+'\neliteRules(true,true,true,true,true,true,true)');
  // 两边固定相同首领数值与随机序列，仅改变怒气规则。
  const run=(rev354,count)=>{
    const engine=createPlanner({...data,rev354}),p=engine.read(s,{night:false,now:tuesday});
    const f=p.targets.find(x=>x.id===250);
    const r=engine.sim(p,f,p.mons.slice(0,count),128);
    assert.equal(r.n,128);
    return [r.win,r.progress,r.actions];
  };
  assert.deepEqual(run(true,1),run(false,1));
  assert.notDeepEqual(run(true,6),run(false,6));
});

test('v0.6.312 少人怒气加速，满编不变，电系首领免疫麻痹',()=>{
  const s=sample([103,589,464,609,248,437,145,250]);
  for(const m of s.mons) {
    Object.assign(m,{level:100,rank:3});
    s.dex[m.id]={caught:1,shiny:1};
  }
  s.elite={145:{r:{t:2}},250:{r:{t:2}}};
  const run=(latest,foe,count,paralyze=false)=>{
    const data=vm.runInNewContext(model+tables+'\neliteRules(true,true,true,'+latest+')');
    // 只改变我方招式的附加效果，比较同一随机序列下的战斗结果。
    for(const m of data.moves)if(m){m.fx=null;m.chance=0;}
    for(const m of s.mons.slice(0,count)){
      const idx=data.moves.push({type:'normal',p:90,phys:true,acc:1,fx:paralyze?'paralysis':null,chance:1})-1;
      data.mons[m.id].moves=[[1,idx]];
    }
    const engine=createPlanner(data),p=engine.read(s,{night:false,now:tuesday});
    const f=p.targets.find(x=>x.id===foe);
    const result=engine.sim(p,f,p.mons.slice(0,count),24);
    assert.equal(result.n,24);
    return [result.win,result.progress,result.actions];
  };
  assert.deepEqual(run(true,250,6),run(false,250,6));
  assert.notDeepEqual(run(true,250,3),run(false,250,3));
  assert.deepEqual(run(true,145,6,true),run(true,145,6));
  assert.notDeepEqual(run(false,145,6,true),run(false,145,6));
});
test('v0.6.292 普通Ⅴ阶后直接异色捕获，未捕获保留投球进度，规划不再多算首胜',()=>{
  const direct=vm.runInNewContext(model+tables+'\ncreatePlanner(eliteRules(true,true,true))',{}, {timeout:5000});
  const s=sample([144,145,146,150]);
  for(const m of s.mons)s.dex[m.id]={caught:1};
  s.elite={144:{r:{t:4}},145:{r:{t:5}},146:{r:{t:5},cx:{won:1,tries:7}},
    150:{r:{t:5},cx:{caught:1}}};
  const p=direct.read(s,{now:tuesday,night:false}), rows=direct.remaining(p);
  const stages=id=>Array.from(rows.filter(f=>f.id===id),f=>f.key);
  assert.deepEqual(stages(144),['zone:144/5','zone:144/cx2']);
  assert.equal(rows.find(f=>f.key==='zone:144/cx2').parent,'zone:144/5');
  assert.deepEqual(stages(145),['zone:145/cx2']);
  assert.equal(p.targets.find(f=>f.id===145).key,'zone:145/cx2');
  assert.equal(rows.find(f=>f.id===146).attempts,7);
  assert.deepEqual(stages(150),[]);
  assert.equal(direct.agenda(p,{mode:'long'}).find(f=>f.parent==='zone:144/5').key,'zone:144/cx2');
});
test('未通关列表逐阶展开，按当前进度过滤，区分异色首胜、捕获和联盟',()=>{
  const s=sample([144,145,146,150,250]);
  for(const m of s.mons)s.dex[m.id]={caught:1};
  s.elite={144:{t:3,r:{t:2}},145:{r:{t:5}},146:{r:{t:5},cx:{won:1}},
    150:{r:{t:5},cx:{caught:1}},250:{t:4}};
  s.eliteLeague={kanto:{t:3},johto:{t:5}};
  const p=raids.read(s,{now:tuesday,night:false});
  const raw=JSON.stringify(p), rows=raids.remaining(p);
  const stages=key=>Array.from(rows.filter(f=>f.key.startsWith(key+'/')),f=>f.key.split('/')[1]);
  assert.deepEqual(stages('zone:144'),['3','4','5','cx1','cx2']);
  assert.deepEqual(stages('zone:145'),['cx1','cx2']);
  assert.deepEqual(stages('zone:146'),['cx2']);
  assert.deepEqual(stages('zone:150'),[]);
  assert.deepEqual(stages('zone:250'),['5','cx1','cx2']);
  assert.deepEqual(stages('league:kanto'),['4','5']);
  assert.deepEqual(stages('league:johto'),[]);
  assert.equal(new Set(rows.map(x=>x.key)).size,rows.length);
  assert.equal(rows.filter(f=>f.id===144&&f.now).length,1);
  assert.equal(rows.find(f=>f.key==='zone:144/cx2').parent,'zone:144/cx1');
  assert.equal(rows.find(f=>f.key==='league:kanto/5').parent,'league:kanto/4');
  assert.equal(JSON.stringify(p),raw);
});

test('未通关列表区分限时关卡、周团战预告与开放中团战，Mega 没有异色首胜',()=>{
  const s=sample([483,484,488,491,380]);
  for(const m of s.mons)s.dex[m.id]={caught:1};
  const list=(opt={})=>raids.remaining(raids.read(s,{now:tuesday,weekBoss:73801,night:true,...opt}));
  const all=list(), week=all.filter(f=>f.mega);
  assert.deepEqual(Array.from(week,x=>x.key.split('/')[1]),['capture','1','2','3','4','5','cx2']);
  assert.equal(week.filter(x=>x.now).length,1);
  assert.equal(week.map(x=>x.mcap).filter(Boolean).length,1);
  assert.equal(week[1].parent,week[0].key);
  assert.equal(all.some(f=>f.id===483&&f.now),false);
  assert.equal(all.some(f=>f.id===484&&f.now),true);
  assert.equal(list({night:false}).some(f=>f.moon&&f.now),false);
  const upcoming=list({now:tuesday-86400000,preview:true,published:{id:73801,upcoming:true}}).filter(f=>f.mega);
  assert.equal(upcoming.length,7);
  assert(upcoming.every(f=>!f.now));
  s.elite={73801:{mc:{caught:1},r:{t:4}}};
  assert.deepEqual(Array.from(list().filter(f=>f.mega),f=>f.key),['zone:73801/5','zone:73801/cx2']);
  s.elite[73801]={mc:{caught:1},r:{t:5},cx:{caught:1}};
  assert(!list().some(f=>f.mega));
});
test('只认巴黎周二的实际首领，手选预演仍检查本体与联盟解锁', () => {
  const s=sample([382,383]);
  const read=options=>raids.read(s,{scope:'mega',now:tuesday,...options});
  assert.equal(read().targets.length,0);
  assert.equal(read().raid.raids.length,8);
  assert.equal(read({weekBoss:73821}).targets[0].live,true);
  assert.equal(read({weekBoss:73821,now:Date.parse('2026-12-14T22:59Z')}).targets.length,0);
  assert.equal(read({weekBoss:73821,now:Date.parse('2026-12-14T23:00Z')}).raid.live,73821);
  assert.equal(read({weekBoss:73821,now:Date.parse('2026-12-15T23:00Z')}).raid.live,0);
  assert.equal(read({raidId:73821,now:tuesday-86400000}).targets[0].live,false);
  s.adv.zone={id:73831};
  assert.equal(read({weekBoss:73821}).targets[0].id,73831);
  assert.equal(read({raidId:73821}).targets[0].live,false);
  assert.equal(read({raidId:71501}).targets.length,0);
  s.pension={mons:[{mon:{id:150}}]};
  assert.equal(read({raidId:71501}).targets.length,1);
  assert.equal(read().mons.length,2);
  s.adv.badges=[modern.open];s.adv.unlocked=0;
  assert.equal(read().targets.length,0);
});

test('八个周首领的普通捕获、五个等阶和异色捕获分别计进度，支持旧捕获记录', () => {
  const s=sample([150,380,381,382,383,384,719]);
  for (const {id} of modern.zones.filter(z=>z.mega)) {
    const read=()=>raids.read(s,{scope:'mega',weekBoss:id,now:tuesday}).targets[0];
    const progress={mc:{tries:8},r:{t:0}};
    s.elite={[id]:progress};
    const first=read();
    assert.equal(first.mcap,true);
    assert.equal(first.attempts,8);
    assert.equal(first.t,1);
    progress.got={1:'capture'};
    assert.equal(read().mcap,false);
    assert.notEqual(read().key,first.key);
    delete progress.got;
    progress.mc.caught=tuesday;
    for(let t=1;t<=5;t++) {
      progress.r.t=t-1;
      const f=read();
      assert.equal(f.t,t);
      assert.equal(f.chroma,0);
      assert.equal(f.attempts,0);
    }
    progress.r.t=5;progress.cx={tries:3};
    assert.equal(read().chroma,2);
    assert.equal(read().attempts,3);
    progress.cx.caught=tuesday;
    assert.equal(read(),undefined);
  }
});

test('代欧奇希斯按周独立记异色，盖诺赛克特的四个卡带形态只开放捕获战',()=>{
  const forms=modern.zones.find(z=>z.id===386).forms;
  const ids=[...forms,649,...modern.drives.map(z=>z.id)];
  const s=sample(ids);
  for(const id of ids)s.dex[id]={caught:1};
  s.elite={386:{r:{t:5}},649:{r:{t:5}}};
  const read=(now=tuesday)=>raids.read(s,{scope:'chroma',now}).targets;
  const game=(now)=>read(now).find(f=>f.id===386);
  assert.equal(game(),undefined);
  s.items.auroraticket=1;
  const foe=game().foe;
  assert.equal(game().chroma,1);
  s.elite[386].cx={won:tuesday,tries:9};
  assert.equal(game().attempts,9);
  s.elite[386].cxf={[foe]:{caught:tuesday}};
  assert.equal(game(),undefined);
  assert.notEqual(game(tuesday+7*86400000).foe,foe);
  assert.equal(game(tuesday+7*86400000).chroma,1);
  assert.equal(read().filter(f=>f.drive).length,0);
  s.elite[649].cx={caught:tuesday};
  assert.equal(read().length,4);
  assert(read().every(f=>f.drive&&f.chroma===2));
  s.elite[read()[0].id]={cx:{caught:tuesday}};
  assert.equal(read().length,3);
});

test('动态培养从存档和剩余对手重算，剔除满练形态，不把同一异色战记两次',async()=>{
  const s=sample([103,464,250,102,3,609,145]);
  Object.assign(s.mons[0],{rank:5,level:100});
  Object.assign(s.mons[2],{shiny:false,rank:3,level:100});
  Object.assign(s.mons[4],{rank:5,level:100});
  for (let i=1;i<=721;i++)s.dex[i]={caught:1,shiny:1};
  const p=raids.read(s,{night:false,now:tuesday}), old=JSON.stringify(p);
  const choices=revised.potential(p);
  assert(!choices.some(c=>c.id===103||c.id===3));
  assert(choices.some(c=>c.id===70031 && c.from===4 && c.need===0 && c.waiting));
  const withStone=revised.potential({...p,wallet:{...p.wallet,'s.venusaurite':1}});
  assert(withStone.some(c=>c.id===70031&&!c.waiting&&c.from===4));
  assert(choices.some(c=>c.id===250 && !c.sh && c.from===2 && c.need===9));
  assert(choices.some(c=>c.id===589 && c.from<0 && c.sh));
  const tasks=raids.remaining(p).filter(f=>f.id===145&&(f.t===1||f.chroma));
  const rows=await raids.scan(p,tasks), updates=[];
  assert.equal(rows[0].before.n,1280);
  assert.equal(rows[1].before.n,640);
  assert.equal(rows[1].before,rows[2].before);
  assert(rows.every(row=>row.before.win>=row.current.win&&raids.valid(row.f,row.before.team)));
  const picks=await raids.prioritize(p,rows,choices,x=>updates.push(x));
  assert.equal(updates.at(-1).n,2);
  assert(picks.length>0);
  for(const pick of picks) {
    assert(pick.gains.length>0);
    assert(pick.gains.filter(g=>g.key.includes('cx')).length<=1);
    for(const g of pick.gains) {
      const row=rows.find(x=>x.f.key===g.key);
      assert(row);
      assert.equal(g.base,row.before.win);
      assert(g.gain>=.06&&g.extra>=.03);
      const recruit={...p.mons[pick.from],id:pick.id,sh:pick.sh,u:pick.from<0?p.mons.length+pick.id:pick.from,
        r:5,lv:100,side:row.f.side};
      const team=g.team.map(u=>u<0?recruit:p.mons[u]);
      assert(raids.valid(row.f,team));
      assert.equal(g.win,raids.sim(p,row.f,team,row.before.n,750000).win);
    }
  }
  assert.equal((await raids.prioritize(p,[],choices)).length,0);
  assert.equal(JSON.stringify(p),old);
});

test('新版全图鉴以 72 项异色挑战计权，周团战分阶换人和卡带复算与参考表一致',()=>{
  assert.equal(revised.list.length,909);
  assert.equal(revised.fights.length,81);
  assert.equal(revised.summary(8).total,74);
  assert.equal(revised.summary(8,true).total,72);
  assert.equal(revised.cxTrials,8949600);
  assert(revised.list.every(x=>Number.isFinite(x.cx)));
  for(const f of revised.fights.filter(f=>f.mega||f.drive)) {
    const stages=f.drive?[f]:[...[1,2,3,4,5].map(t=>({...f,t})),{...f,chroma:2}];
    for(const stage of stages)for(const night of [false,true]){
      const pick=revised.match(stage,8,night);
      assert.equal(pick.team.length,6);
      assert(pick.team.every(id=>revised.book.slice(0,8).includes(id)));
      assert.equal(revised.trySwap(stage,night,8,null,'full',{}).win,pick.win,String(f.id)+' / '+stage.t);
    }
  }
});
