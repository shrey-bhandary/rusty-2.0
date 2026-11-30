import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch();
try {
 const page=await browser.newPage();
 await page.addInitScript(()=>{
  window.micStarts=[];window.clickActive=false;
  document.addEventListener('click',()=>{window.clickActive=true;setTimeout(()=>window.clickActive=false,0);},true);
  window.SpeechRecognition=class {
   start(){window.micStarts.push(window.clickActive);window.rec=this;this.onstart?.();}
   abort(){this.onend?.();}
  };
  Object.defineProperty(window,'speechSynthesis',{value:{cancel(){},getVoices:()=>[],speak(u){setTimeout(()=>u.onend?.(),20)}}});
  window.SpeechSynthesisUtterance=class{constructor(text){this.text=text}};
 });
 await page.goto(process.env.BASE_URL||'http://127.0.0.1:4178');
 await page.locator('#start').click();
 assert.deepEqual(await page.evaluate(()=>window.micStarts),[true],'Start must request recognition directly in the tap, not after speech/timer');
 console.log('PASS microphone requested directly from Start tap');
 await page.locator('#openSettings').click();
 await page.evaluate(()=>window.rec.onaudiostart?.());
 assert.match(await page.locator('#micEvent').textContent(),/audio/i);
 await page.evaluate(()=>window.rec.onspeechstart?.());
 assert.match(await page.locator('#micEvent').textContent(),/speech/i);
 await page.evaluate(()=>window.rec.onresult({resultIndex:0,results:[Object.assign([{transcript:'hello robot'}],{isFinal:false})]}));
 assert.match(await page.locator('#lastHeard').textContent(),/hello robot/);
 await page.evaluate(()=>window.rec.onerror({error:'network'}));
 assert.match(await page.locator('#micEvent').textContent(),/network/);
 console.log('PASS local audio/speech events, interim transcript and exact error diagnostics');
 await page.locator('#retryMic').click();
 assert.deepEqual(await page.evaluate(()=>window.micStarts),[true,true],'Restart must replace an already-started recognizer directly from the tap');
 console.log('PASS direct microphone restart while previous session is active');
 console.log('These are lifecycle regression checks with a simulated recognizer, not physical microphone verification.');
}finally{await browser.close()}
