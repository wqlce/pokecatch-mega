// node --test tests/pity252.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'..','PokeCatch-Mega.user.js'),'utf8');
const stop=src.lastIndexOf('  try { loadCfg()');
assert(stop>0);
const {scanWild,buildRows,clientFor,scanChapter,scanSpot,geodeConfig,wildPityConfig,eliteRules}=
  vm.runInNewContext(src.slice(0,stop)+'return {scanWild,buildRows,clientFor,scanChapter,scanSpot,geodeConfig,wildPityConfig,eliteRules};})();',
    {window:{},document:{getElementById(){}}},{timeout:4000});
const current='/bundle/app.4fd8e4e847.js',prev='/bundle/app.c76e4027d8.js';
const save=()=>({trainer:{id:'unit',since:123},adv:{unlocked:101,badges:['Maître Kalos']},
  mons:[],team:[],mega:{g:{},s:{},n:{},q:{},r:{}},under:{opened:[0,0,0,0,9]}});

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
