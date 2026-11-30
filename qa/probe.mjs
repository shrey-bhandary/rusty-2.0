import { chromium, webkit } from 'playwright';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const artifactDir=fileURLToPath(new URL('../artifacts/',import.meta.url));
const base=process.env.BASE_URL||'http://127.0.0.1:3000';
await fs.mkdir(artifactDir,{recursive:true});
for (const [name,engine] of [['chromium',chromium],['webkit',webkit]]) {
 const browser=await engine.launch();
 for(const [view,path,size] of [['tablet','/',{width:1180,height:820}],['phone','/control',{width:390,height:844}]]) {
  const page=await browser.newPage({viewport:size});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.goto(base+path);await page.waitForTimeout(1200);
  console.log(JSON.stringify({engine:name,view,title:await page.title(),text:await page.locator('body').innerText(),errors,overflow:await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)}));
  await page.screenshot({path:`${artifactDir}${name}-${view}.png`,fullPage:true});
  await page.close();
 }
 await browser.close();
}
