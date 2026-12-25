import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
const baseURL=process.env.RELEASE_URL;
if (!baseURL?.startsWith("https://")) throw Error("Provide the authorised release URL.");
const browser=await chromium.launch();
const folder="test-results/release-proof";
await mkdir(folder,{recursive:true});
try {
  for (const [width,height] of [[1920,1080],[1440,900],[1280,800],[768,1024],[390,844],[360,800]]) {
    const page=await browser.newPage({baseURL,viewport:{width,height}});
    const errors=[];
    page.on("pageerror",err=>errors.push(err.name));
    page.on("response",r=>{if(r.status()>=400)errors.push(r.status())});
    await page.addInitScript(()=>{
      window.perf={lcp:0,cls:0};
      new PerformanceObserver(list=>{
        for(const e of list.getEntries()) window.perf.lcp=e.startTime;
      }).observe({type:"largest-contentful-paint",buffered:true});
      new PerformanceObserver(list=>{
        for(const e of list.getEntries())if(!e.hadRecentInput)window.perf.cls+=e.value;
      }).observe({type:"layout-shift",buffered:true});
    });
    await page.goto("/",{timeout:100000});
    const demo=page.getByRole("button",{name:/Try Instant Demo/});
    await demo.waitFor();
    await page.waitForLoadState("networkidle");
    const initial=await page.evaluate(()=>({...window.perf,ttfb:performance.getEntriesByType("navigation")[0].responseStart}));
    await page.screenshot({path:folder+"/welcome-"+width+".jpg"});
    const start=performance.now();
    await demo.click();
    await page.getByRole("button",{name:"Add",exact:true}).first().waitFor();
    const picks=Math.round(performance.now()-start);
    await page.waitForLoadState("networkidle");
    await page.evaluate(async () => {
      await Promise.all([...document.images].map(img=>img.decode()));
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    });
    const ui=await page.evaluate(()=>({
      overflow:document.documentElement.scrollWidth-innerWidth,
      broken:[...document.images].filter(i=>i.complete && !i.naturalWidth).length,
      voice:!!(window.SpeechRecognition||window.webkitSpeechRecognition),
      voices:window.speechSynthesis?.getVoices().length
    }));
    console.log(JSON.stringify({width,height,...initial,picks,...ui,errors}));
    await page.screenshot({path:folder+"/demo-"+width+".jpg"});
    assert.equal(ui.broken,0);
    assert.equal(ui.overflow,0);
    await page.close();
  }
  if(process.env.VISUAL_ONLY) {await browser.close();process.exit(0);}
  const page=await browser.newPage({baseURL,viewport:{width:1440,height:900}});
  await page.goto("/");
  const btn=name=>page.getByRole("button",{name,exact:typeof name==="string"}).first();
  await btn(/Try Instant Demo/).click();
  const composer=page.getByPlaceholder("Ask Genie in English or Hinglish...");
  const ask=async message=>{
    await composer.fill(message);
    const response=page.waitForResponse(r=>r.url().endsWith("/api/chat/stream"));
    await btn("Send message").click();
    const data=await (await response).text();
    const result=JSON.parse(data.split("event: result\n")[1].split("\n")[0].slice(6));
    console.log(result.mode,result.nextState,result.traces.map(t=>t.toolName).join(","));
    return result;
  };
  const first=await ask("Bhai kuch spicy veg 900 ke andar");
  assert(first.recommendedDishes.length);
  await ask("add the first one");
  const changed=await ask("Isko do kar do");
  assert.equal(changed.nextState,"EDITING_CART");
  const preview=await ask("preview order");
  assert.equal(preview.preview.total_inr,first.recommendedDishes[0].price*2);
  const placed=await ask("Haan order kar do");
  assert(placed.placedOrder);
  await page.reload();
  await btn("Orders").click();
  await btn("Track Live").click();
  const dialog=page.getByRole("dialog");
  for(const status of ["PLACED","ACCEPTED","PREPARING","OUT FOR DELIVERY","DELIVERED"]){
    await dialog.getByText(status,{exact:true}).first().waitFor({timeout:30000});
    console.log("SSE",status);
  }
  await page.reload();
  await btn("View Receipt").waitFor();
  console.log("Reloaded delivered receipt");
} finally {await browser.close()}
