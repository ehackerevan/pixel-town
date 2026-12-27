const {chromium}=require('./browser-support.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.PIXELTOWN_BROWSER});
 const checks=[],errors=[];
 try{
  const page=await browser.newPage({viewport:{width:1280,height:900}});page.on('pageerror',e=>errors.push(e.message));
  const response=await page.goto(process.env.PIXELTOWN_TEST_URL||pathToFileURL(path.resolve(__dirname,'index.html')).href);
  if(process.env.PIXELTOWN_TEST_URL){
   assert.equal(response.status(),200);
   const actual=crypto.createHash('sha256').update(await response.body()).digest('hex');
   const expected=crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'index.html')).toString().replace(/\r\n/g,'\n')).digest('hex');
   assert.equal(actual,expected,'deployed source hash');
  }
  await page.waitForFunction(()=>!!window.pixelTown);
  assert.equal(await page.locator('meta[name="pixeltown-version"]').getAttribute('content'),'0.3.1');
  const base=await page.evaluate(()=>{
   const g=pixelTown;g.setSpeed(0);g.newWorld(42);g.townLv=5;g.completedQuests=['q_farm','q_road','q_lv2','q_tavern','q_bell'];
   g.res={gold:100,wood:100,stone:100,food:1000};g.tradesCompleted=2;g.discoveredDistricts=['a','b','c'];
   const add=(type)=>{for(let y=2;y<27;y++)for(let x=2;x<27;x++)if(g.canPlace(type,x,y).ok)return g.placeBuildingDirect(type,x,y);throw Error('no build space');};
   for(let i=0;i<4;i++)add('deco_flowers');
   g.buildings.filter(b=>b.type==='cottage').slice(0,2).forEach(b=>b.level=3);add('wonder').level=2;
   g.recomputeTownMetrics();g.refreshHud();g.refreshQuests();return {...g.res};
  });
  const oldButton=await page.locator('#btn-claim-comm').elementHandle();
  await page.click('#btn-claim-comm');
  assert.equal(await page.evaluate(()=>pixelTown.res.gold),base.gold+130);
  await oldButton.evaluate(el=>{el.click();el.click();});
  assert.equal(await page.evaluate(()=>pixelTown.res.gold),base.gold+130);
  assert.equal(await page.evaluate(()=>pixelTown.getActiveCommission().id),'c_food');
  checks.push('真實領獎按鈕及已移除按鈕連點只發第一項一次');
  await page.reload();await page.waitForFunction(()=>!!window.pixelTown);await page.click('#spd-0');
  assert.equal(await page.evaluate(()=>pixelTown.res.gold),base.gold+130);
  assert.equal(await page.evaluate(()=>pixelTown.getActiveCommission().id),'c_food');
  assert.equal(await page.evaluate(()=>pixelTown.claimCommission('c_decor')),false);
  checks.push('不另按儲存即重載，獎勵與領取紀錄均保存');
  const partial=await page.evaluate(()=>pixelTown.serialize());
  async function importSave(text){await page.click('#btn-save');await page.fill('#save-json-box',text);await page.click('#act-import-json');assert.equal(await page.locator('#save-dialog').isVisible(),false);}
  await importSave(partial);
  assert.equal(await page.evaluate(()=>pixelTown.getActiveCommission().id),'c_food');
  for(const id of ['c_food','c_lv3','c_dist','c_trade','c_wonder']){
   assert.equal(await page.evaluate(()=>pixelTown.getActiveCommission().id),id);await page.click('#btn-claim-comm');
  }
  const after=await page.evaluate(()=>({...pixelTown.res}));
  assert.deepEqual(after,{gold:base.gold+1240,wood:base.wood+70,stone:base.stone+92,food:base.food+30});
  assert.equal(await page.locator('#btn-claim-comm').count(),0);assert.match(await page.locator('#quest-list').innerText(),/發展任務全部完成/);
  assert.equal(await page.evaluate(()=>pixelTown.getActiveCommission()),null);
  await page.reload();await page.waitForFunction(()=>!!window.pixelTown);await page.click('#spd-0');
  assert.deepEqual(await page.evaluate(()=>({...pixelTown.res})),after);assert.equal(await page.locator('#btn-claim-comm').count(),0);
  checks.push('六項獎勵總額正確、全部完成無按鈕、重新整理不重開循環');
  const legacy=JSON.parse(partial);delete legacy.ext.commissionRewards;legacy.commissionsDone=9;legacy.activeCommissionIdx=3;
  await importSave(JSON.stringify(legacy));
  assert.equal(await page.evaluate(()=>pixelTown.commissionsDone),6);assert.equal(await page.locator('#btn-claim-comm').count(),0);
  assert.equal(await page.evaluate(()=>pixelTown.res.gold),legacy.res.gold);
  checks.push('真實匯入舊版循環存檔安全遷移為已領六項，不補發或回收資源');
  await page.setViewportSize({width:390,height:844});
  assert.match(await page.locator('#quest-list').innerText(),/發展任務全部完成/);
  const name=process.env.PIXELTOWN_TEST_URL?'rewards-online':'rewards-local';
  await page.screenshot({path:path.join(__dirname,`artifacts/${name}-mobile.png`)});
  await page.click('#btn-save');await page.click('#act-new-map');
  assert.equal(await page.evaluate(()=>pixelTown.commissionsDone),0);
  assert.equal(await page.evaluate(()=>pixelTown.commissionState().claimed.length),0);
  assert.deepEqual(errors,[]);checks.push('390px 完成提示、新小鎮重置、無頁面例外');
  fs.writeFileSync(path.join(__dirname,`artifacts/${name}.json`),JSON.stringify({date:new Date().toISOString(),passed:true,checks,errors},null,2));
  console.log('PASS',checks.join('；'));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
