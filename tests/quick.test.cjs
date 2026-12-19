// 单关模式的 UI 回归测试。模拟用户脚本入口和浏览器不支持 Worker 时的本机计算。
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','PokeCatch-Mega.user.js'),'utf8');
const stop=source.lastIndexOf('  try { loadCfg()');
function open(scope,dayfile) {
  const mons=[103,589,464,609,64602,72481,144,145].map((id,i)=>({uid:'m'+i,id,level:100,rank:5,reg:'kanto'}));
  const save={trainer:{id:'fixture',since:123},mons,team:mons.slice(0,6).map(m=>m.uid),items:{},
    adv:{unlocked:101,badges:['Forêt','Maître Kalos'],zone:{id:145}},
    dex:{144:{caught:1},145:{caught:1}},elite:{},mega:{g:{},s:{}},under:{gems:{}}};
  const handlers={},writes=[];
  const root={scrollTop:0,querySelector:()=>null,addEventListener:(k,v)=>{handlers[k]=v}};
  const context={URL,setTimeout,clearTimeout,performance,root,
    GM_getValue:k=>k==='pcgElitePrefs1'?JSON.stringify({scope,mode:'long',shiny:'prefer'}):'',
    GM_setValue:k=>writes.push(k),
    window:{location:new URL('https://pokecatch-online.app/'),localStorage:{getItem:k=>JSON.stringify(k==='pokecatch.dayfile'?dayfile:save)}},
    document:{getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[{src:dayfile?'/bundle/app.1c6ca6eb54.js':'/bundle/app.784c82c0ab.js'}]}};
  if(dayfile)context.Date=class extends Date {static now(){return Date.parse('2026-12-18T04:00:00Z')}};
  const controller=vm.runInNewContext(source.slice(0,stop)+
    "sr={querySelector:()=>root};bodyEl={};VIEW.page='elite';CFG.hud=true;Elite.sync();return Elite;})();",context);
  const click=k=>handlers.click({target:{closest:()=>({dataset:{ep:k}})}});
  const select=value=>handlers.change({target:{hasAttribute:k=>k==='data-opponent',value,dataset:{}}});
  return {html:()=>root.innerHTML,click,select,save,writes,refresh:()=>controller.sync(true)};
}
test('正式预告单独显示，持有本体才能试算。周次失效时不沿用上周首领',()=>{
  const file={v:1,day:'2026-12-18',mega:{week:'2026-12-15',boss:73821},megaNext:{week:'2026-12-22',boss:73801}};
  const app=open('all',file);
  assert.match(app.html(),/12-22 预告 · 超级拉帝亚斯 · 需持有拉帝亚斯/);
  assert.doesNotMatch(app.html(),/zone:73801|zone:73821/);
  app.save.mons.push({id:380,uid:'latias',level:100,reg:'hoenn'});
  app.save.dex[380]={caught:1};
  app.refresh();
  assert.match(app.html(),/zone:73801/);
  assert.match(app.html(),/下周预告/);
  assert.doesNotMatch(app.html(),/本周团战/);
  file.megaNext.week='2026-12-29';
  app.refresh();
  assert.doesNotMatch(app.html(),/下周预告|zone:73801|zone:73821/);
  assert.deepEqual(app.writes,[]);
});
test('日程按巴黎时间切换，周二只使用当日团战，忽略过期和异常数据',()=>{
  const parse=vm.runInNewContext(source.slice(0,stop)+'return publishedRaid;})();',
    {window:{},document:{getElementById:()=>null}});
  const before=Date.parse('2026-12-21T22:59:59Z'),after=before+1000;
  const file={v:1,day:'2026-12-21',megaNext:{week:'2026-12-22',boss:73801}};
  assert.equal(parse(file,before).upcoming,true);
  assert.equal(parse(file,after),null);
  file.day='2026-12-22';
  assert.equal(parse(file,after),null);
  file.mega={week:file.day,boss:73811};
  assert.equal(parse(file,after).id,73811);
  assert.equal(parse(file,after).upcoming,false);
  file.mega.boss=null;
  assert.equal(parse(file,after),null);
  assert.equal(parse(null,after),null);
  assert.equal(parse({v:1,day:'2027-03-28',megaNext:{week:'2027-03-30',boss:73801}},Date.parse('2027-03-28T21:59:59Z')).id,73801);
});
test('旧版团战筛选不影响默认精英入口，支持单关试算和切换对手',async()=>{
  const app=open('mega');
  const before=JSON.stringify(app.save);
  assert.match(app.html(),/value="zone:145\/1" selected/);
  assert.doesNotMatch(app.html(),/data-key="mode"/);
  app.select('zone:144/1');
  app.click('start');
  assert.match(app.html(),/data-stage/);
  for(let i=0;i<100 && app.html().includes('data-stage');i++)await new Promise(r=>setTimeout(r,20));
  assert.match(app.html(),/原队胜率/);
  assert.match(app.html(),/推荐胜率/);
  assert.match(app.html(),/data-size-compare/);
  assert.match(app.html(),/次行动 \/ 场/);
  assert.match(app.html(),/data-fight="zone:144\/1"/);
  assert.equal((app.html().match(/data-fight=/g)||[]).length,1);
  assert.deepEqual(app.writes,[]);
  assert.equal(JSON.stringify(app.save),before);
  app.select('zone:145/1');
  assert.doesNotMatch(app.html(),/data-fight=/);
  app.click('start');app.click('cancel');
  assert.match(app.html(),/开始试算/);
  assert.doesNotMatch(app.html(),/data-stage/);
});
test('无匹配目标时移除无效按钮，仍可从培养规划回到单关',()=>{
  const app=open('chroma');
  app.click('mine');
  assert.match(app.html(),/当前没有待挑战的异色首领/);
  assert.doesNotMatch(app.html(),/data-ep="start"/);
  app.click('quick');
  assert.match(app.html(),/data-ep="start"/);
  app.save.adv.badges=[];
  app.refresh();
  assert.match(app.html(),/神奥森林徽章/);
  assert.doesNotMatch(app.html(),/data-ep="start"/);
});
