// 单关与全图鉴的 UI 回归测试。模拟用户脚本入口和浏览器不支持 Worker 时的本机计算。
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','PokeCatch-Mega.user.js'),'utf8');
const stop=source.lastIndexOf('  try { loadCfg()');
function open(scope,dayfile,runBoard=false,build='1c6ca6eb54') {
  const mons=[103,589,464,609,64602,72481,144,145].map((id,i)=>({uid:'m'+i,id,level:100,rank:5,reg:'kanto'}));
  const save={trainer:{id:'fixture',since:123},mons,team:mons.slice(0,6).map(m=>m.uid),items:{},
    adv:{unlocked:101,badges:['Forêt','Maître Kalos'],zone:{id:145}},
    dex:{144:{caught:1},145:{caught:1}},elite:{},mega:{g:{},s:{}},under:{gems:{}}};
  const handlers={},writes=[];
  const status={innerHTML:''};
  const root={scrollTop:0,querySelector:s=>runBoard&&s==='[data-board-status]'?status:null,
    addEventListener:(k,v)=>{handlers[k]=v}};
  const context={URL,setTimeout,clearTimeout,performance,root,
    GM_getValue:k=>k==='pcgElitePrefs1'?JSON.stringify({scope,mode:'long',shiny:'prefer'}):'',
    GM_setValue:k=>writes.push(k),
    window:{location:new URL('https://pokecatch-online.app/'),localStorage:{getItem:k=>JSON.stringify(k==='pokecatch.dayfile'?dayfile:save)}},
    document:{getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[{src:dayfile?'/bundle/app.'+build+'.js':'/bundle/app.784c82c0ab.js'}]}};
  if(dayfile)context.Date=class extends Date {static now(){return Date.parse('2026-12-18T04:00:00Z')}};
  const controller=vm.runInNewContext(source.slice(0,stop)+
    "sr={querySelector:()=>root};bodyEl={};VIEW.page='elite';CFG.hud=true;Elite.sync();return Elite;})();",context);
  const click=k=>handlers.click({target:{closest:()=>({dataset:{ep:k}})}});
  const select=value=>handlers.change({target:{hasAttribute:k=>k==='data-opponent',value,dataset:{}}});
  const size=n=>handlers.change({target:{hasAttribute:()=>false,dataset:{road:'count'},value:String(n),
    closest:selector=>selector==='[data-reference]'?{open:true}:null}});
  return {html:()=>root.innerHTML,status,click,select,size,save,writes,refresh:()=>controller.sync(true)};
}
const goals=app=>Array.from(app.html().matchAll(/data-goal="(\d+)"/g),m=>Number(m[1]));
const orders=app=>Array.from(app.html().matchAll(/class="ep-order">(\d+)</g),m=>Number(m[1]));
test('培养顺序只隐藏已练满的异色目标，前身、普通版和未满级的Ⅴ阶仍保留',()=>{
  const app=open('all',{});
  const s=app.save;
  const mon=id=>s.mons.find(m=>m.id===id);
  mon(103).shiny=true;
  Object.assign(mon(72481),{id:248,shiny:true});
  Object.assign(mon(464),{shiny:true,level:99});
  Object.assign(mon(589),{shiny:true,rank:4});
  mon(64602).shiny=true;
  const before=JSON.stringify(s);
  app.click('atlas');
  assert.deepEqual(goals(app),[72481,250,464,589,609,70031]);
  assert.deepEqual(orders(app),[1,2,3,4,5,6]);
  assert.match(app.html(),/aria-label="异色">✦<\/span>Ⅴ阶 99级/);
  assert.match(app.html(),/练满 2 只/);
  assert.match(app.html(),/升满缺 50 颗/);
  assert.match(app.html(),/主力培养顺序.*data-goal="609".*核心替补.*data-goal="70031"/s);
  assert.doesNotMatch(app.html(),/专项替补/);
  assert.equal(JSON.stringify(s),before);
  assert.deepEqual(app.writes,[]);
});
test('整组完成后移除空标题，培养规模和六人参考队仍包含已完成成员',()=>{
  const app=open('all',{});
  app.click('atlas');
  const ids=goals(app);
  assert.equal(ids.length,8);
  app.save.mons=ids.map((id,i)=>({uid:'m'+i,id,shiny:true,level:100,rank:5,reg:'kanto'}));
  app.click('rd-refresh');
  assert.deepEqual(goals(app),[]);
  assert.doesNotMatch(app.html(),/class="rd-heading"/);
  assert.match(app.html(),/本组已练满/);
  assert.match(app.html(),/练满 8 只/);
  app.size(14);
  assert.deepEqual(goals(app),[697,437,445,55501,382,435]);
  assert.deepEqual(orders(app),[1,2,3,4,5,6]);
  assert.doesNotMatch(app.html(),/主力培养顺序|核心替补/);
  assert.match(app.html(),/专项替补/);
  app.size(6);
  assert.match(app.html(),/练满 6 只/);
  app.click('rd-battle');
  assert.equal((app.html().match(/已练满/g)||[]).length,6);
  app.save.mons[0].level=99;
  app.click('rd-path');
  app.click('rd-refresh');
  assert.deepEqual(goals(app),[103]);
  assert.match(app.html(),/主力培养顺序/);
});
test('培养路线打开时跟随存档更新，进度相同但练满的成员变了也能识别',()=>{
  const app=open('all',{});
  const first=app.save.mons.find(m=>m.id===103);
  const next=app.save.mons.find(m=>m.id===464);
  first.shiny=next.shiny=true;
  first.level=next.level=99;
  app.click('atlas');
  assert.equal(goals(app).length,8);
  first.level=100;
  app.refresh();
  assert.deepEqual(goals(app),[72481,250,464,589,609,64602,70031]);
  first.level=99;
  next.level=100;
  app.refresh();
  assert.deepEqual(goals(app),[103,72481,250,589,609,64602,70031]);
  assert.deepEqual(app.writes,[]);
});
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
test('新版同组双首领可切换，单关直接显示对应的投球进度',()=>{
  const app=open('all',{v:1,day:'2026-12-18',megaNext:{week:'2026-12-22',boss:71502}},false,'b24eef4629');
  app.save.mons.push({id:150,uid:'m150',level:100,reg:'kanto'});
  app.save.dex[150]={caught:1};
  app.save.elite[71502]={mc:{caught:1},r:{t:5},cx:{tries:250}};
  app.refresh();
  assert.match(app.html(),/zone:71501\/capture/);
  assert.match(app.html(),/zone:71502\/cx2/);
  app.select('zone:71502/cx2');
  assert.match(app.html(),/已投 250 球 · 下一球捕获率 1\.1%/);
  app.select('zone:71501/capture');
  assert.match(app.html(),/已投 0 球 · 下一球捕获率 1%/);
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
test('未通关按全部对局展开，忽略原资源规划筛选，已过关卡立即消失',()=>{
  const app=open('chroma',{});
  app.save.elite={144:{r:{t:3}},145:{r:{t:5},cx:{caught:123}}};
  app.save.eliteLeague={kanto:{t:5}};
  app.click('mine');
  assert.match(app.html(),/当前 \d+/);
  assert.match(app.html(),/后续 \d+/);
  assert.match(app.html(),/data-queued="zone:144\/4"/);
  assert.doesNotMatch(app.html(),/data-queued="(?:zone:144\/[1235]|zone:145\/|league:kanto\/)/);
  app.save.elite[144].r.t=4;
  app.refresh();
  assert.match(app.html(),/data-queued="zone:144\/5"/);
  assert.doesNotMatch(app.html(),/data-queued="zone:144\/4"/);
  app.click('atlas');
  assert.match(app.html(),/按剩余关卡培养/);
  assert.match(app.html(),/data-reference><summary>原培养路线 · 固定参考/);
  // 展开后立即切换人数，浏览器的 toggle 事件可能还在队列里。
  app.size(14);
  assert.match(app.html(),/data-reference open><summary>原培养路线/);
});
test('无 Worker 也能暂停、继续、显示阵容，通关后不会留下已完成的旧结果',async()=>{
  const app=open('regular',{},true);
  app.save.elite={144:{r:{t:5},cx:{won:1}},145:{r:{t:5},cx:{caught:1}}};
  app.save.eliteLeague=Object.fromEntries(['kanto','johto','hoenn','sinnoh','unova','kalos'].map(k=>[k,{t:5}]));
  const before=JSON.stringify(app.save);
  app.click('mine');
  app.click('board-pause');
  assert.match(app.status.innerHTML,/已暂停/);
  app.click('board-play');
  const start=performance.now();
  while(!app.status.innerHTML.includes('重新试算')&&performance.now()-start<15000)
    await new Promise(done=>setTimeout(done,20));
  assert.match(app.status.innerHTML,/重新试算/);
  app.click('mine');
  assert.match(app.html(),/data-pending="zone:144\/cx2"/);
  assert.match(app.html(),/异色急冻鸟 · 捕获/);
  assert.match(app.html(),/ep-squad/);
  assert.doesNotMatch(app.html(),/data-queued|data-pending="zone:145/);
  assert.equal(JSON.stringify(app.save),before);
  app.save.elite[144].cx.caught=100;
  app.refresh();
  assert.match(app.html(),/没有待打的关卡/);
  assert.doesNotMatch(app.html(),/data-pending|data-queued/);
  assert.deepEqual(app.writes,[]);
});
test('无匹配目标时移除无效按钮，仍可从资源规划回到单关',()=>{
  const app=open('chroma');
  app.click('mine');
  app.click('advanced');
  assert.match(app.html(),/当前没有待挑战的异色首领/);
  assert.doesNotMatch(app.html(),/data-ep="start"/);
  app.click('quick');
  assert.match(app.html(),/data-ep="start"/);
  app.save.adv.badges=[];
  app.refresh();
  assert.match(app.html(),/神奥森林徽章/);
  assert.doesNotMatch(app.html(),/data-ep="start"/);
});
