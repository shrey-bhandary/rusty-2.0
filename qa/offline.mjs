import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const base=process.env.BASE_URL||'http://127.0.0.1:4178';
const browser=await chromium.launch();
const context=await browser.newContext();const page=await context.newPage();
await page.goto(base);await page.evaluate(()=>navigator.serviceWorker.ready);await page.reload();
await page.waitForFunction(()=>navigator.serviceWorker.controller);
const manifest=await page.evaluate(async()=>await (await fetch('/manifest.webmanifest')).json());
assert.equal(manifest.display,'standalone');
assert.equal(manifest.orientation,'landscape');
for(const icon of manifest.icons){const r=await page.request.get(base+icon.src);assert.equal(r.status(),200);}
await context.setOffline(true);await page.reload();await page.locator('#start').waitFor();
assert.match(await page.title(),/Miso/);
console.log('PASS manifest, all install icons, service worker controlled reload and offline shell');
await browser.close();
