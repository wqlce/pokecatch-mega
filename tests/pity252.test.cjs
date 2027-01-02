// node --test tests/pity252.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'..','PokeCatch-Mega.user.js'),'utf8');
const stop=src.lastIndexOf('  try { loadCfg()');
assert(stop>0);
const {scanWild,buildRows,clientFor,scanChapter,scanSpot,geodeConfig,wildPityConfig,eliteRules,raidOpen,raidWindow,poolChance,buffAt}=
  vm.runInNewContext(src.slice(0,stop)+'return {scanWild,buildRows,clientFor,scanChapter,scanSpot,geodeConfig,wildPityConfig,eliteRules,raidOpen,raidWindow,poolChance,buffAt};})();',
    {window:{},document:{getElementById(){}}},{timeout:4000});
const current='/bundle/app.4fd8e4e847.js',prev='/bundle/app.c76e4027d8.js';
const save=()=>({trainer:{id:'unit',since:123},adv:{unlocked:101,badges:['Maître Kalos']},
  mons:[],team:[],mega:{g:{},s:{},n:{},q:{},r:{}},under:{opened:[0,0,0,0,9]}});

test('v0.6.32 预置构建保留各来源保底、精英与团战战败计数',()=>{
  const c=clientFor('/bundle/app.84d26a2ecc.js');
  assert.equal(c.mode,'known');
  assert(c.prediction&&c.ch&&c.wild&&c.spot&&c.geodes&&c.pity&&c.config.inclusive);
  assert(c.modern&&c.elite&&c.teamRage&&c.directChroma&&c.lossCounts&&c.learn252);
  assert.notEqual(c.weekly,false);
  assert.equal(c.spotConfig.from,35);
});

test('喷火龙 X/Y 按未集齐的石头分摊掉率，集齐一颗后另一颗独享',()=>{
  const s=save();
  s.mega.nd={charizardite:99};
  const row=k=>buildRows(s,current).wild.find(r=>r.key==='charizardite-'+k);
  for(const k of ['x','y'])assert.match(row(k).hint,/本石 0\.75%/);
  s.mega.g['charizardite-x']=[1,0];
  assert.match(row('y').hint,/本石 0\.75%/);
  s.mega.s['charizardite-x']=[0,1];
  assert.equal(row('x').hint,'');
  assert.match(row('y').hint,/本石 1\.5%/);
  s.mega.g['charizardite-y']=[1,0];
  s.mega.s['charizardite-y']=[1,0];
  assert.equal(row('y').hint,'');
});

test('至尊晶洞的单颗概率按剩余三颗、两颗、一颗变化',()=>{
  const s=save();
  s.under.stoneDry=9;
  const row=k=>buildRows(s,current).other.find(r=>r.key===k);
  assert.match(row('sablenite').hint,/本石 4\.1667%/);
  s.mega.g.steelixite=s.mega.s.steelixite=[1,0];
  assert.match(row('sablenite').hint,/本石 6\.25%/);
  assert.doesNotMatch(row('steelixite').hint,/本石/);
  s.mega.g.aerodactylite=s.mega.s.aerodactylite=[1,0];
  assert.match(row('sablenite').hint,/本石 12\.5%/);
});

test('野外三档门槛、旧档迁移和 X/Y 共用计数',()=>{
  const s=save();
  s.mega.n={charizardite:99,venusaurite:98,houndoominite:74,tyranitarite:49};
  const row=k=>buildRows(s,current).wild.find(r=>r.key===k);
  for(const [key,chance] of Object.entries({'charizardite-x':1.5,'charizardite-y':1.5,venusaurite:1,houndoominite:2,tyranitarite:3.5}))
    assert.ok(row(key).hint.includes('下次判定 '+chance+'%'),key);
  s.mega.g['charizardite-x']=[0,1];
  assert.match(row('charizardite-y').hint,/下次判定 1%/);
  s.mega.nd={charizardite:99};
  assert.match(row('charizardite-y').hint,/下次判定 1\.5%/);
  s.mega.nd.charizardite=-1;
  assert.equal(row('charizardite-y').remN,Infinity);
  assert.ok(Number.isFinite(row('venusaurite').remN));
});

test('共享池任一颜色掉落后重置，集齐移出',()=>{
  const roll=(_,k,i,col)=>[.012,0,.9][col];
  const v=scanWild({tag:'xy',rate:.01,gems:[['x'],['y']]},0,roll,{},{},99,{from:100,step:.005,inclusive:true});
  assert.deepEqual([v.x.n,v.x.s,v.y.n,v.y.s],[1,101,201,301]);
});

test('至尊晶洞第十次起加成，三颗石头共用同一个未出计数',()=>{
  const s=save();
  const rows=()=>buildRows(s,current).other.filter(r=>r.geode);
  assert.equal(rows().length,3);
  for(const r of rows())assert.match(r.hint,/下次判定 12\.5%/);
  s.mega.s.steelixite=[0,1];
  for(const r of rows())assert.match(r.hint,/下次判定 10%/);
  s.under.stoneDry=10;
  for(const r of rows())assert.match(r.hint,/下次判定 15%/);
});

test('团战普通和闪光分开加成，隐藏点按第 35 次有效判定计算',()=>{
  const c=clientFor(current),old=clientFor(prev);
  assert(c.prediction&&c.elite&&c.learn252);
  assert(!old.learn252&&!old.wildConfig&&!old.geodeConfig);
  const scan=(v,owned,misses,p)=>scanChapter({key:'t'},0,(_,k,i,col)=>col===0?.88:p,owned,false,misses,v.config);
  assert.equal(scan(c,false,[29,0],.034).n,1);
  assert.equal(scan(old,false,[29,0],.034).n,2);
  assert.equal(scan(c,true,[0,9],.039).s,1);
  assert.equal(scan(c,true,[0,8],.039).s,2);
  const spot=n=>scanSpot({key:'t'},0,(_,k,i,col)=>col===0?.012:.9,false,false,n,c.spotConfig).n;
  assert.equal(spot(33),2);
  assert.equal(spot(34),1);
});

test('只提取唯一且完整的数值配置，拒绝表达式、重复和错序',()=>{
  const wild='{STEP:.006,FROM:{.01:95,.015:72,.03:49}}';
  assert.equal(wildPityConfig(wild).values.from[.015],72);
  assert.equal(wildPityConfig(wild+wild),null);
  assert.equal(wildPityConfig(wild.replace('.006','.006*2')),null);
  const geo=',MEGA_STONES:{KEYS:["aerodactylite","steelixite","sablenite"],RATE:.15,PITY:{FROM:7,STEP:.035}}';
  assert.equal(geodeConfig(geo).values.from,7);
  assert.equal(geodeConfig(geo.replace('.035','-.035')),null);
  assert.equal(geodeConfig(geo.replace('steelixite','sablenite')),null);
});

test('切换新旧战斗版本时招式表相互独立',()=>{
  const before=eliteRules(true,false),after=eliteRules(true,true);
  const changed=Object.keys(after.mons).filter(k=>JSON.stringify(before.mons[k].moves)!==JSON.stringify(after.mons[k].moves));
  assert.equal(changed.length,34);
  assert.ok(changed.includes('66601'));
});

const game332='/bundle/app.c66a5bfb29.js';
const game342='/bundle/app.9cd34683c1.js';
const game354='/bundle/app.a1d85fb417.js';

test('v0.6.354 异色与普通分开计算，盖诺赛克特四种卡带形态也同步',()=>{
  const c=clientFor(game354);
  const db=eliteRules(c.modern,c.learn252,c.directChroma,c.teamRage,c.rev332,c.megaChroma,c.rev354);
  const old=eliteRules(true,true,true,true,true,true);
  assert.equal(db.chroma.boost,.15);
  assert.equal(old.chroma.boost,.1);
  const values=id=>db.zones.find(z=>z.id===id).knobs[id];
  assert.equal(values(73831)[4][1],.526);
  assert.equal(db.chroma.knobs[73831][1],.526*.848);
  assert.equal(db.chroma.knobs[73831][0],2.88);
  assert.equal(old.chroma.knobs[73831][1],.528);
  assert.equal(values(377)[0][1],.984);
  assert.equal(values(377)[4][1],1.097);
  assert.equal(db.chroma.knobs[38601][1],1.974*1.018);
  for(const drive of db.drives)assert.equal(db.chroma.knobs[drive.id][1],2.004*.895);
});

test('v0.6.354 章节战败、天气、晶洞和每周团战仍可用',()=>{
  const c=clientFor(game354);
  assert.equal(c.mode,'known');
  assert(c.rev354&&c.rev332&&c.megaChroma&&c.elite&&c.weekly!==false);
  assert(c.ch&&c.lossCounts&&c.config.weatherRaids&&c.geodes&&c.wild&&c.spot);
  assert.equal(buildRows(save(),game354).other.filter(r=>r.geode).length,3);
  assert(!clientFor(game342).rev354);
});

test('v0.6.342 地下纪录重置后沿用开洞数和保底，精英与周团战仍可用',()=>{
  const c=clientFor(game342), s=save();
  assert.equal(c.mode,'known');
  assert(c.elite&&c.modern&&c.megaChroma&&c.weekly!==false&&c.geodes&&c.ch&&c.wild&&c.spot&&c.hordes);
  s.under.best=340;
  s.under.stoneDry=9;
  const forecasts=path=>buildRows(s,path).other.filter(r=>r.geode).map(r=>[r.key,r.cnt,r.line,r.hint]);
  const prior=forecasts(game332);
  assert.equal(prior.length,3);
  Object.assign(s.under,{rec:1,top:340,best:0});
  assert.deepEqual(forecasts(game342),prior);
});

test('v0.6.332 野外判定与室内夜间路段独立于旧版',()=>{
  const c=clientFor(game332), s=save();
  assert(c.rev332&&c.hordes&&c.ch&&c.wild&&c.spot&&c.geodes&&c.elite&&c.teamRage);
  const row=path=>buildRows(s,path).wild.find(r=>r.key==='houndoominite');
  assert.match(row(game332).n,/次有效判定/);
  assert.match(row(game332).where,/广播塔/);
  assert.doesNotMatch(row('/bundle/app.84d26a2ecc.js').where,/广播塔/);
  const pool=[228,1,229,1];
  assert.equal(poolChance(pool,[228,229],'johto',{},'',false,.1),1.05);
});

test('v0.6.342 仅八只超级团战的异色倍率变化，普通各阶和旧版保留',()=>{
  const rules=path=>{
    const c=clientFor(path);
    return eliteRules(c.modern,c.learn252,c.directChroma,c.teamRage,c.rev332,c.megaChroma);
  };
  const old=rules(game332), latest=rules(game342);
  const expected={71501:[2.4,.892625],71502:[2.88,.8439],73801:[3.12,.8633],73811:[3.36,.8575],
    73821:[3.12,.6144],73831:[2.88,.528],73841:[2.88,.5904],77191:[3.6,1.176]};
  assert.deepEqual(latest.zones,old.zones);
  for(const [id,pair] of Object.entries(expected)){
    pair.forEach((n,i)=>assert(Math.abs(latest.chroma.knobs[id][i]-n)<1e-12,id+' #'+i));
    assert.deepEqual(old.chroma.knobs[id],old.zones.find(z=>z.id===+id).knobs[id][4]);
  }
  for(const [id,pair] of Object.entries(old.chroma.knobs)){
    if(!expected[id])assert.deepEqual(latest.chroma.knobs[id],pair);
  }
});

test('自然降雨开放团战，游走增益按上一时段实际重叠延长，不连锁',()=>{
  const t=499513,h=3600000,k='lucarionite';
  assert(!raidOpen('slowbronite',t));
  assert(raidWindow('slowbronite',t,.075,{}).open);
  const s={buffs:{roam:{at:t*h,until:(t+1)*h}}};
  assert.equal(raidWindow(k,t,.075,s).end,(t+2)*h);
  assert(!raidWindow(k,t+2,.075,s).open);
  s.buffs.roam.at=(t-1)*h;
  s.buffs.roam.until=t*h;
  assert(!raidWindow(k,t+1,.075,s).open);
  s.buffs.roam.was=[t*h,t*h+1];
  assert(raidWindow(k,t+1,.075,s).open);
  s.buffs.roam.side='from';
  s.link={side:'to'};
  assert(!raidWindow(k,t+1,.075,s).open);
});

test('0.6.41 游走增益延长后跳过相邻时段，旧版仍连续开放',()=>{
  const t=499504,h=3600000,k='slowbronite';
  const s={buffs:{roam:{at:(t-5)*h,until:(t+2)*h}}};
  const c=clientFor('/bundle/app.b24eef4629.js');
  assert(c.config.raidBreak);
  assert(raidWindow(k,t,.075,s).open);
  assert(raidWindow(k,t-1,.075,s,true).open);
  assert.equal(raidWindow(k,t-1,.075,s,true).end,t*h);
  assert(!raidWindow(k,t,.075,s,true).open);
});

test('0.6.421 章节、晶洞及双首领沿用 0.6.41 已核对的参数',()=>{
  const path='/bundle/app.f69a4c4cb9.js', c=clientFor(path);
  assert.equal(c.label,'v0.6.421');
  assert(c.elite&&c.rev41&&c.weekly!==false&&c.lossCounts);
  assert(c.wild&&c.spot&&c.ch&&c.geodes&&c.config.raidBreak);
  assert.equal(buildRows(save(),path).other.filter(r=>r.geode).length,3);
  assert.equal(c.geodeConfig.rate,.1);
});

test('分区后的增益只取当前地区，尚未迁移的存档仍按旧 side 过滤',()=>{
  const t=499513,h=3600000,k='lucarionite', until=(t+1)*h;
  const buffs={roam:{side:'from',at:t*h,until},horde:{side:'from',key:'pomeg-berry',until}};
  const s={link:{side:'to',stash:{}},buffs};
  assert.equal(buffAt(s,'horde',t*h),'');
  assert(!raidWindow(k,t+1,.075,s,true).open);
  s.link.stash.buffs={};
  assert.equal(buffAt(s,'horde',t*h),'pomeg-berry');
  assert.equal(buffAt(s,'horde',until),'');
  assert(raidWindow(k,t+1,.075,s,true).open);
  s.link.stash.buffs=buffs;
  s.buffs={};
  assert.equal(buffAt(s,'horde',t*h),'');
  assert(!raidWindow(k,t+1,.075,s,true).open);
});

test('新版专属招式、精英阶级与独立天气倍率不影响旧构建',()=>{
  const db=eliteRules(true,true,true,true,true),old=eliteRules(true,true,true,true);
  const z=id=>db.zones.find(x=>x.id===id);
  assert.equal(z(73801).weatherDamage.bug,.75);
  assert.equal(z(71501).knobs[71501][0][1],.96);
  assert.equal(db.chroma.knobs[71501][1],.925);
  assert.equal(db.mons[73031].stats[1],147);
  assert.equal(db.mons[73081].stats[1],140);
  assert.equal(db.moves[db.moveIndex['oblivion-wing']].p,150);
  assert.equal(old.moves[old.moveIndex['oblivion-wing']].p,80);
  assert(db.mons[491].moves.some(([lv,i])=>lv===28&&i===db.moveIndex['dark-void']));
  assert(db.mons[72001].moves.some(([lv,i])=>lv===65&&i===db.moveIndex['hyperspace-fury']));
});
