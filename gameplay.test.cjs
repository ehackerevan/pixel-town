const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const classList={add(){},remove(){},toggle(){}};
const context = {window:{},console,document:{getElementById:()=>({classList})},setTimeout:()=>0};
vm.runInNewContext(script.replace('window.pixelTown = new PixelTownStorybook();',
  'window.testing = {PixelTownStorybook, BUILDINGS, TERRAIN, ROAD, MAP_SIZE, findPath};'),context);
const {PixelTownStorybook,BUILDINGS,TERRAIN,ROAD,MAP_SIZE,findPath}=context.window.testing;
function world() {
  const g=Object.create(PixelTownStorybook.prototype);
  for (const key of ['terrain','road','bGrid']) g[key]=Array.from({length:MAP_SIZE},()=>new Int32Array(MAP_SIZE).fill(key==='terrain'?TERRAIN.GRASS:0));
  for(const key of ['resAmt','resStage','resTimer'])g[key]=new Float32Array(MAP_SIZE*MAP_SIZE);
  Object.assign(g,{buildings:[],buildingMap:new Map(),nextId:1,res:{gold:10000,wood:1000,stone:1000,food:100},townLv:5,
    citizens:[],wildlife:[],undoStack:[],saveExt:{},totalDays:1,happiness:90,activeDistricts:[],completedQuests:[],
    sfx:new Proxy({}, {get:()=>()=>{}}),cam:{x:0,y:0},canvas:{classList}});
  for(const method of ['showToast','refreshHud','refreshBuildDock','refreshInspector','refreshUndoButton','drawMinimap','recomputeTownMetrics','checkQuests','spawnBurst','addFloater','refreshManagement','refreshTownLife'])g[method]=()=>{};
  return g;
}
test('底層建造拒絕占地重疊且不修改索引',()=>{
  const g=world(),b=g.placeBuildingDirect('manor',4,4),id=g.nextId;
  assert.equal(g.placeBuildingDirect('cottage',5,5),null);
  assert.equal(g.buildings.length,1);assert.equal(g.bGrid[5][5],b.id);assert.equal(g.nextId,id);
});
test('非整數與非有限位置拒絕，不丟出例外',()=>{
  const g=world();
  for(const [x,y]of [[NaN,1],[1,NaN],[1.5,2],[2,Infinity],[-1,0],[30,1]])assert.equal(g.canPlace('cottage',x,y).ok,false);
});
test('多格、道路、橋梁、邊界及自身部分搬移',()=>{
  const g=world(),b=g.placeBuildingDirect('manor',4,4);
  assert.equal(g.canPlace('cottage',5,5).ok,false);
  assert.equal(g.canPlace('dirt_road',5,5).ok,false);
  assert.equal(g.canPlace('manor',5,4,b.id).ok,true);
  assert.equal(g.canPlace('manor',28,28).ok,true);
  assert.equal(g.canPlace('manor',29,28).ok,false);
  g.road[10][10]=ROAD.DIRT;
  assert.equal(g.canPlace('manor',9,9).ok,false);
  g.terrain[12][12]=TERRAIN.WATER;
  assert.equal(g.canPlace('bridge',12,12).ok,true);
  g.road[12][12]=ROAD.BRIDGE;
  assert.equal(g.canPlace('bridge',12,12).ok,false);
  assert.equal(g.canPlace('cottage',12,12).ok,false);
});
test('搬移碰撞不扣款不改占地，合法移動與復原保持索引一致',()=>{
  const g=world(),a=g.placeBuildingDirect('manor',4,4),b=g.placeBuildingDirect('cottage',7,4);
  g.startRelocate(a.id);const before=JSON.stringify(g.res);
  assert.equal(g.tryPlaceAt(6,4),false);assert.equal(a.x,4);assert.equal(g.bGrid[4][4],a.id);assert.equal(JSON.stringify(g.res),before);
  assert.equal(g.tryPlaceAt(5,4),true);assert.equal(g.bGrid[4][4],0);assert.equal(g.bGrid[4][6],a.id);assert.equal(g.bGrid[4][7],b.id);
  assert.equal(g.undoLastAction(),true);assert.equal(a.x,4);assert.equal(g.bGrid[4][6],0);assert.equal(JSON.stringify(g.res),before);
});
test('復原道路不會覆蓋現有建築，失敗保留操作',()=>{
  const g=world();g.placeBuildingDirect('cottage',5,5);
  g.undoStack.push({kind:'demolish_road',gx:5,gy:5,prevRoad:ROAD.DIRT});
  assert.equal(g.undoLastAction(),false);assert.equal(g.road[5][5],0);assert.equal(g.undoStack.length,1);
});
test('尋路避開建築、岩石、樹木及無橋水域',()=>{
  const g=world();g.placeBuildingDirect('manor',5,5);
  g.terrain[5][7]=TERRAIN.ROCK;g.terrain[5][8]=TERRAIN.FOREST;g.terrain[5][9]=TERRAIN.WATER;
  const p=findPath(g,4,5,10,5);assert.ok(p?.length);
  for(const q of p){assert.equal(g.bGrid[q.y][q.x],0);assert.equal(g.terrain[q.y][q.x],TERRAIN.GRASS);}
  assert.equal(findPath(g,4,5,5,5),null);
});
test('施工拒絕占用中的居民／動物，舊路徑清除且不穿入新增建築',()=>{
  const g=world();
  const c={id:1,x:4.5,y:5.5,path:[{x:5,y:5}],stateTimer:100,walkPhase:0};g.citizens=[c];
  assert.equal(g.canPlace('cottage',4,5).ok,false);
  g.wildlife=[{x:6.5,y:5.5}];assert.equal(g.canPlace('cottage',6,5).ok,false);g.wildlife=[];
  assert.ok(g.placeBuildingDirect('cottage',5,5));assert.equal(c.path.length,0);
  c.path=[{x:5,y:5}];g.updateCitizens(0.1);assert.equal(c.x,4.5);assert.equal(c.path.length,0);
});
test('橋上有人時不能拆除，移開後可拆且清除舊路徑',()=>{
  const g=world();g.terrain[5][5]=TERRAIN.WATER;g.road[5][5]=ROAD.BRIDGE;
  const c={x:5.5,y:5.5,path:[]};g.citizens=[c];
  assert.equal(g.tryDemolishAt(5,5),false);assert.equal(g.road[5][5],ROAD.BRIDGE);
  c.x=4.5;c.path=[{x:5,y:5}];assert.equal(g.tryDemolishAt(5,5),true);assert.equal(c.path.length,0);
});
test('加速移動不能穿過居民或動物，檢查整段路徑而非只有落點',()=>{
  const g=world(),c={x:4.5,y:5.5};g.citizens=[c,{x:5,y:5.5}];
  assert.equal(g.agentSpaceFree(5.5,5.5,c),true);
  assert.equal(g.agentMotionFree(4.5,5.5,5.5,5.5,c),false);
  g.citizens=[c];g.wildlife=[{x:5,y:5.5}];
  assert.equal(g.agentMotionFree(4.5,5.5,5.5,5.5,c),false);
  assert.equal(g.agentMotionFree(4.5,5.5,4.5,6.5,c),true);
});
test('出生位置不進入建築、不與既有居民共用座標',()=>{
  const g=world();g.placeBuildingDirect('cottage',4,4);g.placeBuildingDirect('cottage',4,5);g.nextCitizenId=1;
  for(let i=0;i<12;i++)assert.ok(g.spawnCitizen());
  const occupied=new Set();
  for(const c of g.citizens){assert.equal(g.isWalkable(Math.floor(c.x),Math.floor(c.y)),true);const k=`${c.x},${c.y}`;assert.equal(occupied.has(k),false);occupied.add(k);}
});
function touristTown() {
  const g=world();g.placeBuildingDirect('shop',4,9);g.placeBuildingDirect('park',6,8);g.placeBuildingDirect('cottage',10,9);
  for(let x=2;x<=15;x++)g.road[10][x]=ROAD.DIRT;
  g.citizens=Array.from({length:10},(_,i)=>({x:20.5+i%5,y:20.5+Math.floor(i/5),path:[]}));return g;
}
test('觀光需商業及景點同接主路網，斷路減少接待且不消耗口糧',()=>{
  const g=touristTown();const p=g.tourismProfile();assert.equal(p.capacity,5);assert.equal(p.visitors,4);
  g.res.food=p.reserve+2;assert.equal(g.tourismProfile().visitors,2);
  g.res.food=p.reserve;assert.equal(g.tourismProfile().visitors,0);
  for(let x=6;x<=7;x++)g.road[10][x]=0;
  assert.equal(g.tourismProfile().capacity,0);
});
test('三日宣傳實際扣款、防疊加、結算三次到期；每日不重複發錢',()=>{
  const g=touristTown(),gold=g.res.gold,food=g.res.food;
  assert.equal(g.startPromotion(),true);assert.equal(g.res.gold,gold-60);assert.equal(g.res.food,food-10);
  assert.equal(g.townLifeState().promotionDays,3);assert.equal(g.startPromotion(),false);
  for(let day=1;day<=3;day++){
    g.totalDays=day;const preview=g.tourismProfile(),before=g.res.gold;
    assert.equal(g.settleTownLife(),true);assert.equal(g.res.gold,before+preview.income);
    const after=g.res.gold;assert.equal(g.settleTownLife(),false);assert.equal(g.res.gold,after);
    assert.equal(g.townLifeState().promotionDays,3-day);
  }
});
test('五日評鑑依分數給星等、金幣與研究點，防重領並保留最高聲望',()=>{
  const g=touristTown();g.totalDays=5;const r=g.townRating(),guests=g.tourismProfile(),gold=g.res.gold;
  assert.equal(g.settleTownLife(),true);assert.equal(g.res.gold,gold+guests.income+r.stars*50);
  assert.equal(g.managementState().points,r.stars);assert.equal(g.townLifeState().bestStars,r.stars);
  assert.equal(g.townLifeState().lastReviewDay,5);assert.equal(g.settleTownLife(),false);
  g.totalDays=10;g.happiness=15;g.citizens=[];g.res.food=0;
  const lower=g.townRating().stars;assert.equal(g.settleTownLife(),true);assert.equal(g.townLifeState().lastStars,lower);
  assert.equal(g.townLifeState().bestStars,r.stars);
});
test('無設施或資源不足不能宣傳，研究與觀光擴充互不覆蓋',()=>{
  const g=world();assert.equal(g.startPromotion(),false);
  const t=touristTown();t.res.gold=59;assert.equal(t.startPromotion(),false);
  t.res.gold=100;t.res.food=9;assert.equal(t.startPromotion(),false);
  t.saveExt.management={policy:'harvest',points:8,farming:2,trading:1};
  t.saveExt.townLife={bestStars:3,promotionDays:2};
  assert.equal(t.managementState().farming,2);assert.equal(t.townLifeState().bestStars,3);
  assert.equal(t.saveExt.management.policy,'harvest');
});
test('每日生產結算與遊戲時間相同：150 秒只累積一日產出',()=>{
  const g=world(),fractions=[];
  context.document.querySelector=()=>null;
  Object.assign(g,{speed:1,hour:0,weatherTimer:Infinity,prodAcc:0,wishCooldown:Infinity,boat:null,
    boatCooldown:Infinity,eventCooldown:Infinity,festivalActiveTimer:0,dayInSeason:1,year:1,seasonIdx:0,autoSaveAcc:0});
  for(const k of ['updateCitizens','updateResources','saveToStorage','refreshClock','refreshEcoAlerts'])g[k]=()=>{};
  g.onNewDay=()=>g.totalDays++;
  g.tickProductionSlice=f=>fractions.push(f);
  for(let i=0;i<150;i++)g.stepSimulation(1);
  assert.equal(g.totalDays,2);assert.equal(fractions.length,10);
  assert.ok(Math.abs(fractions.reduce((a,b)=>a+b,0)-1)<1e-9);
});
test('額滿或宣傳費會吃掉可用口糧時不白花宣傳費',()=>{
  const g=touristTown();g.saveExt.townLife={bestStars:5};const before=JSON.stringify(g.res);
  assert.equal(g.tourismProfile().visitors,g.tourismProfile().capacity);
  assert.equal(g.startPromotion(),false);assert.equal(JSON.stringify(g.res),before);
  g.saveExt.townLife={};g.res.food=g.tourismProfile().reserve+10;
  assert.equal(g.startPromotion(),false);
});
test('低產出及低消耗保留小數，十次結算守恆並跨存檔延續',()=>{
  const g=world();g.dailyDelta={gold:9,wood:1,stone:3,food:-3};g.res={gold:100,wood:100,stone:100,food:100};
  for(let i=0;i<5;i++)g.tickProductionSlice(.1);
  const loaded=world();loaded.dailyDelta={...g.dailyDelta};loaded.res={...g.res};loaded.saveExt=JSON.parse(JSON.stringify(g.saveExt));
  for(let i=0;i<5;i++)loaded.tickProductionSlice(.1);
  assert.deepEqual(loaded.res,{gold:109,wood:101,stone:103,food:97});
});
