// node --test tests/routes.test.cjs
// 使用虚构存档和固定的本地小时，不访问游戏。
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','PokeCatch-Mega.user.js'),'utf8');
const stop=source.lastIndexOf('  try { loadCfg()');
const api=vm.runInNewContext(source.slice(0,stop)+
  'return {buildRows,clientFor,adviseFarm,displayPhase,farmDetails,eliteShape,verifyElite,RAID_CORE,WEEKLY_RULES,CHECKSUMS};})();',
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
test('野外最快卡比较剩余场数和有效战斗密度，只推荐已解锁且现在能刷的目标',()=>{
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
test('徽章图和奖励名称不影响试算，章节数值和伤害变化仍可识别',()=>{
  const story=',BADGE_IMG:{A:1},badgeSheet(t){return t},badgeSrc(t){return t},badgeHtml(t){return t},REGIONS:[],CHAPTERS:[{power:1}]';
  assert.equal(api.eliteShape('world',story),api.eliteShape('world',story.replace('A:1','B:2')));
  assert.notEqual(api.eliteShape('world',story),api.eliteShape('world',story.replace('power:1','power:2')));
  const boss=',ELITE:{OVER:.1,REWARDS:{1:"gem",2:"gem",3:"gem",4:"gem",5:"frame"}}';
  assert.equal(api.eliteShape('boss',boss),api.eliteShape('boss',boss.replace('frame','gem')));
  assert.notEqual(api.eliteShape('boss',boss),api.eliteShape('boss',boss.replace('.1','.2')));
});
test('周团战独立校验，缺少战斗算法或改动通用属性仍暂停精英',async()=>{
  const base=Object.fromEntries(Object.entries(api.CHECKSUMS).map(([k,v])=>[k,v[0]]));
  async function trial(overrides){
    const hashes={...base,...api.RAID_CORE,...api.WEEKLY_RULES.at(-1),...overrides};
    const bad=new Set(Object.keys(base).filter(k=>base[k]!==hashes[k]));
    return api.verifyElite({},hashes,bad,null);
  }
  assert.equal((await trial({})).weekly,true);
  const c=await trial({megaRaid:'changed'});
  assert(c.elite&&!c.weekly);
  for(const k of ['damage','levels','rank','adventure','boss','zones','slots']){
    assert.equal((await trial({[k]:undefined})).elite,false,k);
  }
});
