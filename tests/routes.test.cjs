// node --test tests/routes.test.cjs
// 使用虚构存档和固定的本地小时，不访问游戏。
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','PokeCatch-Mega.user.js'),'utf8');
const stop=source.lastIndexOf('  try { loadCfg()');
const api=vm.runInNewContext(source.slice(0,stop)+
  'return {buildRows,clientFor,adviseFarm,displayPhase,farmDetails,farmCard,spotReminder,eliteShape,verifyElite,RAID_CORE,WEEKLY_RULES,CHECKSUMS};})();',
  {window:{},document:{getElementById:()=>null}});
const path249='/bundle/app.784c82c0ab.js';
const client=api.clientFor(path249);
function save(){
  return {trainer:{id:'fixture',since:123},team:[],mons:[],mega:{g:{},s:{}},dex:{},
    adv:{unlocked:101,badges:['Maître Kalos'],chapter:37,node:0,nodes:[{name:'Route 118'}]}};
}
function plan(s,hour,scene=null){
  const now=+new Date(2026,11,15,hour);
  const rows=api.buildRows(s,path249);
  api.adviseFarm(rows,s,api.displayPhase(now,scene),now,scene,client);
  return {...rows,tree:rows.wild.find(r=>r.tag==='sceptilite')};
}
test('蜥蜴王白天才有遇敌，两条道路各自带徽章，夜间给出下一次建议',()=>{
  assert(client.elite && client.prediction && client.modern);
  const s=save(),{tree}=plan(s,21);
  assert.match(tree.where,/丰缘 · 原石徽章 · 101号道路/);
  assert.match(tree.where,/丰缘 · 羽毛徽章 · 119号道路/);
  assert.equal(tree.farm.best,undefined);
  assert.match(tree.status,/夜间遇不到目标/);
  assert.equal(new Date(tree.farm.next.at).getHours(),8);
  assert.match(api.farmDetails(tree),/明天/);
  const day=plan(s,32).tree;
  assert(day.farm.best);
  assert.match(day.status,/章节已选对/);
  s.adv.nodes[0].name='Route 119';
  assert.match(plan(s,32).tree.status,/当前路段可计数/);
});
test('相同目标按完整章节的有效战斗密度选择，当前路段的实测雨天能改变排序',()=>{
  const s=save();s.adv.nodes[0].name='Route 119';
  const at=weather=>plan(s,32,{place:'119号道路',phase:'day',weather}).tree.farm.best;
  assert.equal(at('').ch,37);
  assert.equal(at('rain').ch,31);
  s.adv.unlocked=31;
  assert.equal(at('').ch,31);
});
test('单刷比较剩余场数和有效战斗密度，只推荐已解锁且现在能刷的目标',()=>{
  const s=save(),before=JSON.stringify(s);
  const {fastest,wild}=plan(s,21);
  assert(fastest);
  for(const row of wild){
    if(!row.farm?.best)continue;
    const expected=Math.min(row.remN,row.remS)/row.farm.best.score;
    assert(fastest.farm.steps<=expected);
    assert.equal(row.farm.steps,expected);
  }
  assert.equal(JSON.stringify(s),before);
  for(const row of wild)s.mega.g[row.key]=s.mega.s[row.key]=[1,0];
  assert.equal(plan(s,21).fastest,null);
  delete s.mega.g.sceptilite;
  assert.equal(plan(s,21).fastest,null);
  assert.equal(plan(s,32).fastest.tag,'sceptilite');
});

function projected(s,hour,remaining,scene=null){
  const now=+new Date(2026,11,15,hour),rows=api.buildRows(s,path249);
  for(const row of [...rows.wild,...rows.spot]){
    row.remN=remaining[row.key]??Infinity;
    row.remS=Infinity;
  }
  api.adviseFarm(rows,s,api.displayPhase(now,scene),now,scene,client);
  return rows;
}
function bring(s,...ids){
  s.mons=ids.map(id=>({id,uid:'p'+id}));
  s.team=s.mons.map(m=>m.uid);
}
test('两颗石头合计能超过单刷第一名，集齐一颗后重新排序',()=>{
  const s=save();
  const pair=projected(s,21,{mawilite:10,aggronite:15});
  assert.equal(pair.fastest.farm.best.ch,42);
  const [combo,single]=pair.chapters;
  assert.equal(combo.ch,32);
  assert.equal(combo.independent,2);
  assert.equal(single.ch,42);
  assert(combo.items.every(x=>x.gain<single.gain));
  assert(combo.gain>single.gain);
  assert.equal(combo.gain,combo.items.reduce((n,x)=>n+x.rate/x.need,0));
  assert.match(combo.where,/拳头徽章 · 石之洞窟/);
  assert.equal(projected(s,21,{mawilite:10}).chapters[0].ch,42);
  assert.equal(projected(s,21,{mawilite:1,aggronite:150}).chapters[0].ch,42);
  assert.equal(projected(s,21,{}).chapters.length,0);
});
test('喷火龙 X 和 Y 共用进度，不能把同一场战斗算两次',()=>{
  const x=projected(save(),21,{'charizardite-x':10,'charizardite-y':3});
  for(const ch of x.chapters){
    assert.equal(ch.independent,1);
    assert.equal(ch.items.length,2);
    assert.equal(ch.items[0].need,3);
    assert.equal(ch.gain,ch.items[0].rate/3);
  }
  assert(x.chapters.length);
});
test('同章不同路段分别过滤昼夜和天气，锁定章节排除',()=>{
  const s=save(),goals={swampertite:8,blazikenite:4,sceptilite:2};
  Object.assign(s.adv,{chapter:31,nodes:[{name:'Route 104'}],unlocked:31});
  const current=(hour,weather)=>projected(s,hour,goals,{phase:hour===21?'night':'day',weather,place:'104号道路'}).chapters[0];
  const night=current(21,'rain');
  assert.equal(night.ch,31);
  assert.equal(night.independent,2);
  assert(night.items.some(x=>x.key==='blazikenite'));
  assert(!night.items.some(x=>x.key==='sceptilite'));
  assert.equal(current(21,'').independent,1);
  const day=current(10,'rain');
  assert.equal(day.independent,2);
  assert(day.items.some(x=>x.key==='sceptilite'));
  s.adv.unlocked=30;
  assert.equal(current(21,'rain'),undefined);
});
test('隐藏点需要当前队员，已生成或集齐不计分，冷却会降低优先级',()=>{
  const s=save(),goals={pinsirite:8,gengarite:2};
  const pink=()=>projected(s,10,goals).chapters.find(x=>x.ch===4);
  assert.equal(pink().independent,1);
  bring(s,94);
  const ready=pink();
  assert.equal(ready.independent,2);
  assert(ready.items.some(i=>i.kind==='spot'));
  s.stats={battles:101};s.mega.qb={gengarite:100};
  assert(pink().gain<ready.gain);
  s.mega.wait={gengarite:0};
  assert.equal(pink().independent,1);
  delete s.mega.wait;s.mega.g.gengarite=s.mega.s.gengarite=[1,0];
  assert.equal(pink().independent,1);
});
test('送神山夜间有雾也只判一个隐藏点，优先目标冷却时不顺延',()=>{
  const s=save();bring(s,308,354);
  Object.assign(s.adv,{chapter:38,nodes:[{name:'Sommet du Mont Mémoria'}]});
  const pick=weather=>projected(s,21,{medichamite:10,banettite:1},
    {phase:'night',weather,place:'送神山山顶'}).chapters[0];
  s.stats={battles:80};s.mega.qb={medichamite:79};
  assert.equal(pick('fog').items.length,1);
  assert.equal(pick('fog').items[0].key,'medichamite');
  assert.equal(pick('').items[0].key,'banettite');
});
test('徽章图和奖励名称不影响试算，章节数值和伤害变化仍可识别',()=>{
  const story=',BADGE_IMG:{A:1},badgeSheet(t){return t},badgeSrc(t){return t},badgeHtml(t){return t},REGIONS:[],CHAPTERS:[{power:1}]';
  assert.equal(api.eliteShape('world',story),api.eliteShape('world',story.replace('A:1','B:2')));
  assert.notEqual(api.eliteShape('world',story),api.eliteShape('world',story.replace('power:1','power:2')));
  const boss=',ELITE:{OVER:.1,REWARDS:{1:"gem",2:"gem",3:"gem",4:"gem",5:"frame"}}';
  assert.equal(api.eliteShape('boss',boss),api.eliteShape('boss',boss.replace('frame','gem')));
  assert.notEqual(api.eliteShape('boss',boss),api.eliteShape('boss',boss.replace('.1','.2')));
});
test('v0.6.26 到 v0.6.292 的预置条目启用预测和精英，按版本区分异色阶段',()=>{
  const latest='/bundle/app.34dfb8a4eb.js';
  for(const p of ['/bundle/app.c278bcb03f.js','/bundle/app.2c1dc664ea.js','/bundle/app.1c6ca6eb54.js','/bundle/app.89a670ab8f.js','/bundle/app.3e8639af06.js',latest]){
    const c=api.clientFor(p);
    assert.equal(c.mode,'known',p);
    assert.equal(!!c.directChroma,p===latest,p);
    assert.notEqual(c.weekly,false,p);
    assert(c.prediction&&c.pity&&c.geodes&&c.modern&&c.elite&&c.learn252&&c.ch&&c.wild&&c.spot&&c.config.inclusive,p);
    assert.equal(c.config.shinyFrom,10,p);
    assert.deepEqual(Object.values(c.spotConfig),Object.values({rate:.01,gap:15,from:35,step:.005,inclusive:true}),p);
  }
});
test('v0.6.312 章节团战失败推进序号，不增加同色保底，旧版仍按胜场计',()=>{
  const build='/bundle/app.9c5cbb99cb.js', old='/bundle/app.34dfb8a4eb.js';
  const c=api.clientFor(build), s=save(), key='pidgeotite';
  assert(c.ch&&c.geodes&&c.wild&&c.spot&&c.elite&&c.teamRage&&c.directChroma&&c.lossCounts);
  assert(!api.clientFor(old).teamRage&&!api.clientFor(old).lossCounts);
  s.mega.r={[key]:36};
  s.mega.dry={[key]:{n:30,s:2}};
  s.mega.g[key]=[1,0];
  s.adv.zone={mch:key};
  const row=path=>api.buildRows(s,path,null).ch.find(x=>x.key===key);
  assert.match(row(old).status,/获胜才计数/);
  const before=row(build);
  assert.match(before.status,/战败/);
  assert.match(before.s,/全胜/);
  assert.match(before.hint,/同色未掉 2 场/);
  s.mega.r[key]++;
  const after=row(build);
  assert.equal(after.cnt,37);
  assert.match(after.hint,/同色未掉 2 场/);
  assert.notEqual(after.s,before.s);
});
test('周团战独立校验，缺少战斗算法或改动通用属性仍暂停精英',async()=>{
  const base=Object.fromEntries(Object.entries(api.CHECKSUMS).map(([k,v])=>[k,v[0]]));
  async function trial(overrides,version=-1){
    const core=Object.fromEntries(Object.entries(api.RAID_CORE).map(([k,values])=>[k,values.at(version)]));
    const hashes={...base,...core,...api.WEEKLY_RULES.at(version),...overrides};
    const bad=new Set(Object.keys(base).filter(k=>base[k]!==hashes[k]));
    return api.verifyElite({},hashes,bad,null);
  }
  for(const version of [0,-1]){
    const result=await trial({},version);
    assert(result.elite && result.weekly && result.modern);
  }
  const c=await trial({megaRaid:'changed'});
  assert(c.elite&&!c.weekly);
  assert.equal((await trial({zones:'12f2a812717acb900601793d'})).elite,false);
  assert.equal((await trial({adventure:'17d27b0eece9e98caefee88e'})).elite,false);
  for(const k of ['damage','levels','rank','adventure','boss','zones','slots','clock','forms']){
    assert.equal((await trial({[k]:undefined})).elite,false,k);
  }
});

test('盒中有成员也可建议换队同刷，实际出战优先，切换后刷新提示',()=>{
  const s=save(),goals={pinsirite:8,gengarite:2};
  bring(s,94,323);
  s.team=['p323'];
  const plan=()=>projected(s,10,goals);
  const best=plan().chapters.find(x=>x.ch===4);
  assert.equal(best.independent,2);
  const spot=best.items.find(i=>i.key==='gengarite');
  assert.equal(spot.crew,'需带 耿鬼');
  assert(spot.needsTeam);
  assert.match(api.farmCard([best]),/需带 耿鬼/);
  s.road=s.team;
  s.team=['p94'];
  assert.match(plan().spot.find(r=>r.key==='gengarite').crew,/等换队生效/);
  s.road=s.team;
  assert.equal(plan().spot.find(r=>r.key==='gengarite').crew,'已带 耿鬼');
  s.mega.wait={gengarite:0};
  assert(!plan().chapters.some(x=>x.items.some(t=>t.key==='gengarite')));
});

test('艾路雷朵需要两名成员，缺一只或只能双 Mega 时不虚报收益',()=>{
  const s=save(),plan=()=>projected(s,10,{galladite:5});
  bring(s,475);
  assert.equal(plan().chapters.length,0);
  assert.match(plan().spot.find(r=>r.key==='galladite').crew,/盒中缺 沙奈朵/);
  bring(s,74751,72821);s.team=[];
  assert.equal(plan().chapters.length,0);
  bring(s,74751,282);s.team=['p74751'];
  assert.equal(plan().chapters[0].items[0].crew,'需带 沙奈朵');
  s.team=[];
  assert.equal(plan().chapters[0].items[0].crew,'需带 艾路雷朵 + 沙奈朵');
});

test('喷火驼大晴天才计入当前收益，天气未到显示下一次，当小时按实况覆盖',()=>{
  const s=save(),path='/bundle/app.c66a5bfb29.js',client=api.clientFor(path);
  bring(s,323);s.team=[];
  Object.assign(s.adv,{chapter:34,nodes:[{name:'Route 112'}]});
  function check(hour,scene=null){
    const now=+new Date(2026,11,26,hour,15),rows=api.buildRows(s,path);
    for(const r of [...rows.wild,...rows.spot])if(r.key!=='cameruptite')r.remN=r.remS=Infinity;
    api.adviseFarm(rows,s,api.displayPhase(now,scene),now,scene,client);
    return rows;
  }
  const sky=weather=>({place:'112号道路',phase:'day',weather});
  const gray=check(10,sky(''));
  assert.equal(gray.chapters.length,0);
  assert.match(api.spotReminder(gray),/大晴天/);
  if(new Date(2026,11,26).getTimezoneOffset()===-480){
    assert.match(api.spotReminder(gray),/15:00/);
    assert.equal(check(15).chapters[0].ch,34);
    assert.match(api.farmCard(check(15).chapters),/大晴天至 16:00/);
  }
  const open=check(10,sky('sun'));
  assert.equal(open.chapters[0].ch,34);
  assert.match(api.farmCard(open.chapters),/需带 喷火驼/);
  assert.equal(check(10,sky('rain')).chapters.length,0);
  s.team=['p323'];
  assert.match(api.farmCard(check(10,sky('sun')).chapters),/已带 喷火驼/);
});

test('同一山顶恰雷姆在盒中时，不挤掉已上队的诅咒娃娃',()=>{
  const s=save();bring(s,308,354);s.team=['p354'];
  Object.assign(s.adv,{chapter:38,nodes:[{name:'Sommet du Mont Mémoria'}]});
  const pick=()=>projected(s,21,{medichamite:1,banettite:5},
    {phase:'night',weather:'fog',place:'送神山山顶'}).chapters[0];
  assert.equal(pick().items.length,1);
  assert.equal(pick().items[0].key,'banettite');
  s.team=['p354','p308'];
  assert.equal(pick().items[0].key,'medichamite');
});
