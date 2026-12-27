const {chromium}=require('./browser-support.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.PIXELTOWN_BROWSER});
  const checks=[];
  try{
    const page=await browser.newPage({viewport:{width:1280,height:900}}), errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname,'index.html')).href);
    await page.waitForFunction(()=>!!window.pixelTown);
    const seeds=await page.evaluate(()=>{
      const g=window.pixelTown,out=[];g.setSpeed(0);
      for(const seed of [1,2,7,42,123,2026,12345,999999]){
        g.newWorld(seed);
        if(g.buildings.length!==13)throw Error(`seed ${seed}: starter buildings ${g.buildings.length}`);
        const cells=new Set();
        for(const b of g.buildings)for(let dy=0;dy<b.h;dy++)for(let dx=0;dx<b.w;dx++){
          const x=b.x+dx,y=b.y+dy,key=`${x},${y}`;
          if(cells.has(key)||g.road[y][x]||g.bGrid[y][x]!==b.id)throw Error(`seed ${seed}: overlap ${key}`);
          cells.add(key);
        }
        for(let i=0;i<600;i++){
          g.updateCitizens(.05);
          for(const c of g.citizens)if(!g.isWalkable(Math.floor(c.x),Math.floor(c.y)))throw Error(`seed ${seed}: citizen obstacle`);
        }
        const saved=g.serialize();g.applySave(g.prepareSave(saved));
        out.push(seed);
      }
      return out;
    });
    assert.equal(seeds.length,8);checks.push('8 個地圖種子：開局占地一致、30 秒居民避障與原生存檔重載');
    await page.evaluate(()=>{
      const g=window.pixelTown;g.setSpeed(0);g.newWorld(12345);g.setSpeed(0);
      for(const row of g.terrain)row.fill(0);
      for(const row of g.road)row.fill(0);
      for(const row of g.bGrid)row.fill(0);
      g.buildings=[];g.buildingMap.clear();g.citizens=[];g.wildlife=[];g.undoStack=[];
      g.townLv=5;g.res={gold:5000,wood:1000,stone:1000,food:500};
      g.placeBuildingDirect('manor',11,11);g.placeBuildingDirect('cottage',16,11);
      const center=g.isoToWorld(14,13);g.cam.x=center.x;g.cam.y=center.y;g.cam.zoom=1.5;
      g.setMode('build','cottage');g.recomputeTownMetrics();g.refreshHud();g.miniDirty=true;
    });
    async function tileClick(x,y){
      const p=await page.evaluate(([x,y])=>{
        const g=window.pixelTown,r=g.canvas.getBoundingClientRect(),p=g.isoToWorld(x+.5,y+.5);
        // Canvas hit testing offsets y by one half tile (16 world pixels).
        return {x:r.left+r.width/2+(p.x-g.cam.x)*g.cam.zoom,y:r.top+r.height/2+(p.y-16-g.cam.y)*g.cam.zoom};
      },[x,y]);await page.mouse.click(p.x,p.y);
    }
    const initial=await page.evaluate(()=>({count:pixelTown.buildings.length,gold:pixelTown.res.gold}));
    await tileClick(12,12);
    assert.deepEqual(await page.evaluate(()=>({count:pixelTown.buildings.length,gold:pixelTown.res.gold})),initial);
    await tileClick(14,12);
    assert.equal(await page.evaluate(()=>pixelTown.buildings.length),initial.count+1);
    checks.push('Canvas 實際點擊：重疊建造拒絕、不扣款；空地可建');
    await page.evaluate(()=>{const g=window.pixelTown;g.startRelocate(g.buildings[0].id);});
    await tileClick(15,11);
    assert.equal(await page.evaluate(()=>pixelTown.buildings[0].x),11);
    await tileClick(12,11);
    assert.equal(await page.evaluate(()=>pixelTown.buildings[0].x),12);
    await page.click('#tool-undo');
    assert.equal(await page.evaluate(()=>pixelTown.buildings[0].x),11);
    await page.evaluate(()=>pixelTown.setMode('inspect'));
    checks.push('Canvas 實際點擊：搬移碰撞拒絕、自身部分搬移及工具列復原');
    const imports=await page.evaluate(()=>{
      const g=window.pixelTown,base=JSON.parse(g.serialize());
      const fingerprint=()=>JSON.stringify({buildings:g.buildings,res:g.res,road:g.road.map(r=>Array.from(r))});
      const before=fingerprint(),out=[];
      for(const [name,mutate]of [
        ['overlap',d=>{d.buildings[1].x=d.buildings[0].x;d.buildings[1].y=d.buildings[0].y;}],
        ['size',d=>d.buildings[0].w=1],
        ['duplicate-id',d=>d.buildings[1].id=d.buildings[0].id],
        ['overflow-id',d=>d.buildings[0].id=2147483648],
        ['fractional',d=>d.buildings[0].x=11.5],
        ['road',d=>d.road[d.buildings[0].y][d.buildings[0].x]=1],
        ['unknown-overlap',d=>d.buildings.push({...d.buildings[0],id:9999,type:'future_building'})]
      ]){
        const d=structuredClone(base);mutate(d);let rejected=false;
        try{g.applySave(g.prepareSave(JSON.stringify(d)));}catch{rejected=true;}
        out.push({name,rejected,unchanged:fingerprint()===before});
      }
      const valid=structuredClone(base);valid.buildings.push({id:9999,type:'future_building',x:25,y:25,w:2,h:2,custom:'keep'});
      g.applySave(g.prepareSave(JSON.stringify(valid)));
      const reserved=!g.canPlace('cottage',26,26).ok;
      const unknown=JSON.parse(g.serialize()).buildings.find(b=>b.id===9999);
      return {out,reserved,unknownPreserved:unknown?.custom==='keep'};
    });
    for(const r of imports.out){assert.equal(r.rejected,true,r.name);assert.equal(r.unchanged,true,r.name);}
    assert.equal(imports.reserved,true);assert.equal(imports.unknownPreserved,true);
    checks.push('7 種無效匯入拒絕且世界不變；未知建築保留並預留占地');
    await page.evaluate(()=>{
      const g=window.pixelTown;g.citizens=[];g.wildlife=[];
      for(const r of g.bGrid)r.fill(0);g.buildings=[];g.buildingMap.clear();g.unknownBuildings=[];
      for(const r of g.road)r.fill(0);
      g.placeBuildingDirect('shop',10,12);g.placeBuildingDirect('park',12,11);
      for(let x=8;x<20;x++)g.road[13][x]=1;
      g.res={gold:5000,food:500,wood:1000,stone:1000};g.recomputeTownMetrics();g.refreshHud();g.refreshQuests();
      g.saveExt.townLife={};
    });
    await page.click('#btn-townlife');
    assert.equal(await page.locator('#townlife-dialog').isVisible(),true);
    assert.equal(await page.locator('#btn-promotion').isDisabled(),false);
    await page.click('#btn-promotion');
    assert.equal(await page.locator('#btn-promotion').isDisabled(),true);
    assert.match(await page.locator('#townlife-content').textContent(),/宣傳剩 3 次/);
    await page.screenshot({path:path.join(__dirname,'artifacts/townlife-desktop.png')});
    await page.click('#townlife-dialog button[type="submit"]');
    const settlement=await page.evaluate(()=>{
      const g=window.pixelTown;g.totalDays=5;g.dayInSeason=5;
      const expected=g.tourismProfile(),stars=g.townRating().stars,before=g.res.gold;
      g.onNewDay();const m=g.townLifeState();
      g.saveToStorage(true);
      return {day:g.totalDays,lastDay:m.lastDay,stars:m.lastStars,promotionDays:m.promotionDays,
        earned:g.res.gold-before,expected:expected.income+stars*50};
    });
    assert.equal(settlement.day,6);assert.equal(settlement.lastDay,5);assert.equal(settlement.promotionDays,2);
    assert.equal(settlement.earned,settlement.expected);
    await page.reload();await page.waitForFunction(()=>!!window.pixelTown);
    assert.equal(await page.evaluate(()=>{pixelTown.setSpeed(0);return pixelTown.townLifeState().promotionDays;}),2);
    assert.equal(await page.evaluate(()=>pixelTown.townLifeState().lastReviewDay),5);
    checks.push('真實介面宣傳、換日觀光與評鑑給獎、LocalStorage 重載保留');
    await page.setViewportSize({width:390,height:844});await page.click('#btn-townlife');
    assert.ok(await page.locator('#townlife-dialog').evaluate(el=>el.scrollWidth<=el.clientWidth&&el.getBoundingClientRect().width<=innerWidth));
    await page.screenshot({path:path.join(__dirname,'artifacts/townlife-mobile.png')});
    await page.keyboard.press('Escape');assert.equal(await page.locator('#townlife-dialog').isVisible(),false);
    const motion=await page.evaluate(()=>{
      const g=window.pixelTown;g.totalDays=6;g.hour=11;
      for(let i=0;i<12;i++)g.spawnCitizen();
      for(let i=0;i<1200;i++){
        g.updateCitizens(.05);
        for(const c of g.citizens)if(!g.isWalkable(Math.floor(c.x),Math.floor(c.y)))return false;
        for(let a=0;a<g.citizens.length;a++)for(let b=a+1;b<g.citizens.length;b++)if(Math.hypot(g.citizens[a].x-g.citizens[b].x,g.citizens[a].y-g.citizens[b].y)<.349)return false;
      }
      return true;
    });
    assert.equal(motion,true);assert.deepEqual(errors,[]);
    checks.push('390px 介面、Escape 關閉、60 秒居民避障及間距、無頁面例外');
    fs.writeFileSync(path.join(__dirname,'artifacts/round2-verification.json'),JSON.stringify({date:new Date().toISOString(),passed:true,checks,imports,settlement,errors},null,2));
    console.log('PASS',checks.join('；'));
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
