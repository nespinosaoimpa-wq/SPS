// node tests/mobile-gps.cjs con Playwright, Chromium y TypeScript. Sin red ni base real.
const {chromium,devices}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const code=name=>ts.transpileModule(fs.readFileSync('src/lib/'+name+'.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true});
 try{
 const context=await browser.newContext({...devices['Pixel 7'],geolocation:{latitude:-31,longitude:-60,accuracy:7},permissions:['geolocation']});
 const page=await context.newPage();
 const requests=[];
 await page.route('**/*',route=>{
   if(route.request().url()==='https://gps.invalid/')return route.fulfill({contentType:'text/html',body:'<title>GPS local</title>'});
   requests.push(route.request().url());return route.abort();
 });
 await page.goto('https://gps.invalid/');
 page.setDefaultTimeout(6000);
 await page.evaluate(async ([geo,tracker])=>{
   const deps={'./geofence-center':{},'./db':{}},out={};
   new Function('exports',geo)(deps['./geofence-center']);
   new Function('exports','require',tracker)(out,k=>deps[k]);
   window.samples=[]; window.errors=[];
   window.events=[];for(const kind of ["freeze","resume","visibilitychange"])document.addEventListener(kind,()=>events.push(kind));
   window.t=new out.GPSTracker('turno-test','operador-test',()=>{},e=>errors.push(e.code));
   t.handleLocationUpdate=p=>samples.push(p);
   await t.start();
 },[code('geofence-center'),code('gps-tracker')]);
 await context.setGeolocation({latitude:-31.001,longitude:-60,accuracy:7});
 await page.waitForFunction(()=>samples.length===1);
 await page.evaluate(()=>document.dispatchEvent(new Event("freeze")));
 assert.equal(await page.evaluate(()=>t.watchId),null);
 await context.setGeolocation({latitude:-31.01,longitude:-60,accuracy:8});
 await page.evaluate(()=>document.dispatchEvent(new Event("resume")));
 await page.waitForFunction(()=>t.watchId!==null && t.resumed);
 const result=await page.evaluate(()=>({n:samples.length,hidden:document.hidden,watch:t.watchId}));
 console.log('Tras reanudar',result);
 assert.equal(result.n,1);
 await page.waitForTimeout(11000);
 await context.setGeolocation({latitude:-31.02,longitude:-60,accuracy:8});
 await page.waitForFunction(()=>samples.length===2);
 assert.equal(await page.evaluate(()=>samples[1].latitude),-31.02);
 await page.evaluate(()=>t.stop());
 await context.setGeolocation({latitude:-31.03,longitude:-60,accuracy:8});
 assert.deepEqual(await page.evaluate(()=>[samples.length,t.watchId,t.isRunning]),[2,null,false]);
 assert.deepEqual(requests,[]);
 console.log('OK ubicación, suspensión, reanudación, sin ráfaga, fin. Cero solicitudes externas.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
