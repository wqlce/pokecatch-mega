// 单关模式的 UI 回归测试。模拟用户脚本入口和浏览器不支持 Worker 时的本机计算。
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','PokeCatch-Mega.user.js'),'utf8');
const stop=source.lastIndexOf('  try { loadCfg()');
function open(scope) {
  const mons=[103,589,464,609,64602,72481,144,145].map((id,i)=>({uid:'m'+i,id,level:100,rank:5,reg:'kanto'}));
  const save={trainer:{id:'fixture',since:123},mons,team:mons.slice(0,6).map(m=>m.uid),items:{},
    adv:{unlocked:101,badges:['Forêt','Maître Kalos'],zone:{id:145}},
    dex:{144:{caught:1},145:{caught:1}},elite:{},mega:{g:{},s:{}},under:{gems:{}}};
  const handlers={},writes=[];
  const root={scrollTop:0,querySelector:()=>null,addEventListener:(k,v)=>{handlers[k]=v}};
  const context={URL,setTimeout,clearTimeout,performance,root,
    GM_getValue:k=>k==='pcgElitePrefs1'?JSON.stringify({scope,mode:'long',shiny:'prefer'}):'',
    GM_setValue:k=>writes.push(k),
    window:{location:new URL('https://pokecatch-online.app/'),localStorage:{getItem:()=>JSON.stringify(save)}},
    document:{getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[{src:'/bundle/app.784c82c0ab.js'}]}};
  const controller=vm.runInNewContext(source.slice(0,stop)+
    "sr={querySelector:()=>root};bodyEl={};VIEW.page='elite';CFG.hud=true;Elite.sync();return Elite;})();",context);
  const click=k=>handlers.click({target:{closest:()=>({dataset:{ep:k}})}});
  const select=value=>handlers.change({target:{hasAttribute:k=>k==='data-opponent',value,dataset:{}}});
  return {html:()=>root.innerHTML,click,select,save,writes,refresh:()=>controller.sync(true)};
}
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
