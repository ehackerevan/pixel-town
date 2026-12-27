const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const context={window:{},console};
const source=fs.readFileSync(path.join(__dirname,'index.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
vm.runInNewContext(source.replace('window.pixelTown = new PixelTownStorybook();','window.testing = {PixelTownStorybook,BUILDINGS,QUESTS,COMMISSION_POOL};'),context);
const {PixelTownStorybook,BUILDINGS,QUESTS,COMMISSION_POOL}=context.window.testing;
function town(startersDone=true){
 const g=Object.create(PixelTownStorybook.prototype),decor=Object.values(BUILDINGS).find(b=>b.cat==='decor').id;
 Object.assign(g,{res:{gold:100,wood:100,stone:100,food:1000},townLv:2,totalDays:1,saveExt:{},
  buildings:[...Array.from({length:4},(_,i)=>({id:i+1,type:decor,level:3})),{id:5,type:'wonder',level:2}],
  discoveredDistricts:['a','b','c'],tradesCompleted:2,commissionsDone:0,activeCommissionIdx:0,
  completedQuests:startersDone?QUESTS.map(q=>q.id):[],cam:{x:0,y:0},sfx:{playCoin(){},playLevelUp(){}},writes:[]});
 for(const name of ['showToast','spawnBurst','refreshHud','refreshBuildDock','refreshQuests'])g[name]=()=>{};
 g.saveToStorage=()=>{g.writes.push(JSON.stringify({res:g.res,saveExt:g.saveExt,completedQuests:g.completedQuests,commissionsDone:g.commissionsDone,activeCommissionIdx:g.activeCommissionIdx}));return true;};
 g.countRoads=()=>0;
 return g;
}
test('商會六項各領一次後結束，不會回到第一項發錢',()=>{
 const g=town(),before={...g.res},expected={...before};
 for(const cm of COMMISSION_POOL){assert.equal(g.getActiveCommission().id,cm.id);assert.equal(g.claimCommission(cm.id),true);for(const [k,v]of Object.entries(cm.reward))expected[k]+=v;}
 assert.equal(g.getActiveCommission(),null);
 for(const cm of COMMISSION_POOL)assert.equal(g.claimCommission(cm.id),false);
 assert.deepEqual(g.res,expected);assert.equal(g.commissionsDone,6);
});
test('同一按鈕連點及舊處理器不能改領下一項',()=>{
 const g=town(),id=g.getActiveCommission().id;
 assert.equal(g.claimCommission(id),true);const after={...g.res};
 assert.equal(g.claimCommission(id),false);assert.deepEqual(g.res,after);
 assert.equal(g.getActiveCommission().id,'c_food');
 assert.equal(g.claimCommission(),false);assert.equal(g.claimCommission('unknown'),false);
});
test('新手發展任務未完成不能領商會獎勵',()=>{
 const g=town(false),before={...g.res};assert.equal(g.claimCommission('c_decor'),false);assert.deepEqual(g.res,before);
});
test('領取立即保存，JSON 重載後舊委託不可重領',()=>{
 const g=town();assert.equal(g.claimCommission('c_decor'),true);assert.equal(g.writes.length,1);
 const loaded=town();Object.assign(loaded,JSON.parse(g.writes[0]));const before={...loaded.res};
 assert.equal(loaded.getActiveCommission().id,'c_food');assert.equal(loaded.claimCommission('c_decor'),false);assert.deepEqual(loaded.res,before);
});
test('舊版領取次數遷移：部分保留，已循環一輪以上不再發獎',()=>{
 for(const done of [0,1,5,6,7,30]){
  const g=town();g.commissionsDone=done;g.activeCommissionIdx=done%6;
  assert.equal(g.getActiveCommission()?.id??null,done<6?COMMISSION_POOL[done].id:null,`legacy ${done}`);
  assert.equal(g.commissionsDone,Math.min(done,6));
 }
});
test('儲存失敗時同一工作階段仍不會重複發錢',()=>{
 const g=town();g.saveToStorage=()=>false;assert.equal(g.claimCommission('c_decor'),true);const after={...g.res};
 assert.equal(g.claimCommission('c_decor'),false);assert.deepEqual(g.res,after);
});
test('新手任務重複檢查及 JSON 重載不重複領取',()=>{
 const g=town(false);g.buildings=[];const before=g.res.gold;g.checkQuests();
 assert.equal(g.res.gold,before+180);assert.equal(g.completedQuests.filter(id=>id==='q_lv2').length,1);
 g.checkQuests();assert.equal(g.res.gold,before+180);
 const loaded=town(false);loaded.buildings=[];loaded.res={...g.res};loaded.completedQuests=JSON.parse(JSON.stringify(g.completedQuests));
 loaded.checkQuests();assert.deepEqual(loaded.res,g.res);
});
