const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','PokeCatch-Mega.user.js'),'utf8');
const {clientFor,eliteRulesFor,createPlanner}=vm.runInNewContext(source.slice(0,source.lastIndexOf('  try { loadCfg()'))+
  'return {clientFor,eliteRulesFor,createPlanner};})();',{window:{},document:{getElementById(){}}});
const client=clientFor('/bundle/app.b24eef4629.js'),db=eliteRulesFor(client),e=createPlanner(db);
const old=eliteRulesFor(clientFor('/bundle/app.a1d85fb417.js'));
test('0.6.422 普通和异色阿尔宙斯各自只计不同的Ⅴ阶形态，试升阶也计入',()=>{
  const status=clientFor('/bundle/app.6dc1e3bcd9.js'),now=createPlanner(eliteRulesFor(status));
  assert(status.elite&&status.geodes&&status.ch&&status.rev41&&status.splitGod);
  const save={adv:{unlocked:101},mons:[
    {uid:'a',id:493,rank:5,level:100},{uid:'b',id:49301,rank:5,level:100},
    {uid:'c',id:49307,rank:4,level:100,shiny:true}],
    pension:{mons:[{mon:{id:493,rank:5}}]},under:{slots:[{mons:[{id:49302,rank:5,shiny:true}]}]}};
  const hp=(engine,p,m)=>engine.stats(p,m,{t:5,tag:'zone'}).values[0];
  const p=now.read(save),prev=e.read(save);
  assert.equal(hp(now,p,p.mons[0]),Math.floor(350*1.02*1.15**5));
  assert.equal(hp(now,p,p.mons[2]),Math.floor(350*1.01*1.15**4));
  assert.equal(hp(now,p,{...p.mons[2],r:5}),Math.floor(350*1.02*1.15**5));
  assert.equal(hp(e,prev,prev.mons[0]),Math.floor(350*1.03*1.15**5));
  const all={...save,mons:[493,...Array.from({length:17},(_,i)=>49301+i)]
    .map(id=>({uid:String(id),id,rank:5,level:100,shiny:true}))};
  const full=now.read(all);
  assert.equal(hp(now,full,full.mons[0]),Math.floor(350*1.2*1.15**5));
});
function sample(boss,live=false){
  const mons=[150,382,383,384,719,435].map(id=>({id,uid:'m'+id,level:100,rank:5}));
  return e.read({trainer:{id:'fixture'},adv:{badges:['Forêt','Maître Kalos'],unlocked:101},
    mons,team:['m435'],dex:Object.fromEntries(mons.map(m=>[m.id,{caught:1}])),
    elite:{71502:{mc:{caught:1,tries:12},r:{t:5},cx:{tries:250}},71501:{mc:{tries:249}}}},
    {now:Date.parse(live?'2027-01-05T14:00Z':'2027-01-01T14:00Z'),published:{id:boss,week:'2027-01-05',upcoming:!live},preview:true});
}
test('0.6.41 各类掉落可用，Ⅴ阶和异色独立调整',()=>{
  assert(client.rev41&&client.spot&&client.ch&&client.geodes&&client.wild&&client.elite);
  const y=db.zones.find(z=>z.id===71502);
  assert.equal(y.knobs[71502][4][0],2.7*1.235);
  assert.equal(db.chroma.knobs[71502][1],.859*.858);
  assert.equal(db.chroma.knobs[71502][0],2.7*1.235*.782);
  assert.equal(old.mons[184].stats[1],50);
  assert.equal(db.mons[184].stats[1],90);
  assert.equal(db.moves[db.moveIndex.geomancy].p,130);
  assert.equal(db.zones.find(z=>z.id===716).burst,db.moveIndex.geomancy);
  assert(db.mons[73831].moves.some(([lv,i])=>lv===66&&i===db.moveIndex['heat-crash']));
  assert.equal(db.drives[0].bonus[0],5.928786900000001);
});
test('周二并列首领与预告共享分组，普通与异色各读自己的进度',()=>{
  const p=sample(71502),foes=p.targets.filter(f=>f.upcoming);
  assert.equal(foes.length,2);
  assert(foes.some(f=>f.id===71502&&f.chroma===2&&f.attempts===250));
  assert(foes.some(f=>f.id===71501&&f.mcap&&f.attempts===249));
  assert.equal(sample(73821,true).targets.filter(f=>f.live).length,3);
  assert.equal(sample(77191,true).targets.filter(f=>f.live).length,1);
});
test('周团战累计失败250球后递增，100场概率只在获胜后推进',()=>{
  const f={mega:true,attempts:250};
  assert.equal(e.ballOdds(f,249),.01);
  assert.equal(e.ballOdds(f),.011);
  assert.equal(e.ballOdds(f,1239),1);
  assert.equal(e.ballOdds({attempts:400}),.01);
  assert.equal(createPlanner(old).ballOdds(f),.01);
  assert(Math.abs(e.catchWithin(f,1,2)-(1-.989*.988))<1e-12);
  assert(Math.abs(e.catchWithin(f,.5,2)-(1-(.25+.5*.989+.25*.989*.988)))<1e-12);
  assert.equal(e.catchWithin(f,0,100),0);
});
test('血量和异常状态的威力边界',()=>{
  const unit=(h,s=0)=>({h,s,b:{hp:100}});
  const power=(key,a,d)=>e.movePower(db.moves[db.moveIndex[key]],a,d);
  assert.equal(power('eruption',unit(50),unit(100)),75);
  assert.equal(power('crush-grip',unit(50),unit(10)),12);
  assert.equal(power('flail',unit(4),unit(100)),200);
  assert.equal(power('reversal',unit(100),unit(100)),20);
  assert.equal(power('facade',unit(90,1),unit(100))*.75,140);
  assert.equal(power('hex',unit(100),unit(40,5)),130);
  assert.equal(power('brine',unit(70),unit(50)),130);
  assert.equal(power('brine',unit(70),unit(51)),65);
  assert.equal(power('wake-up-slap',unit(100),unit(40,3)),140);
});
