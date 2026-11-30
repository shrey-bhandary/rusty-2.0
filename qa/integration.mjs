import {chromium,webkit} from 'playwright';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {mkdir} from 'node:fs/promises';
const artifactDir=fileURLToPath(new URL('../artifacts/',import.meta.url));
await mkdir(artifactDir,{recursive:true});
const base=process.env.BASE_URL||'http://127.0.0.1:4178';
for (const [name,engine] of [['chromium',chromium],['webkit',webkit]]){
const browser=await engine.launch();const context=await browser.newContext();
const tablet=await context.newPage();const phone=await context.newPage();
await tablet.setViewportSize({width:1180,height:820});await phone.setViewportSize({width:390,height:844});
await tablet.addInitScript(()=>{
 window.spoken=[];window.recognizers=[];
 Object.defineProperty(window,'speechSynthesis',{value:{getVoices:()=>[],cancel(){},speak(u){window.spoken.push(u.text);setTimeout(()=>u.onend?.(),20)}}});
 window.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
 window.SpeechRecognition=class{constructor(){window.recognizers.push(this)}start(){window.rec=this;setTimeout(()=>this.onstart?.(),1)}abort(){setTimeout(()=>this.onend?.(),1)}};
});
await tablet.goto(base);await tablet.locator('#start').click();await tablet.locator('#openSettings').click();
await tablet.waitForFunction(()=>/^[A-Z2-9]{8}$/.test(document.querySelector('#pairingCode').textContent));
const code=await tablet.locator('#pairingCode').innerText();
await phone.goto(base+'/control');await phone.locator('#pairCode').fill(code);await phone.getByRole('button',{name:'Connect',exact:true}).click();
await phone.waitForFunction(()=>document.querySelector('#connection').textContent==='Paired');
await phone.locator('[data-emotion="angry"]').click();await tablet.waitForFunction(()=>document.querySelector('#face').dataset.emotion==='angry');
await phone.locator('[data-emotion="sad"]').click();await tablet.waitForFunction(()=>document.querySelector('#face').dataset.emotion==='sad');
await phone.locator('[data-phrase="hi"]').click();await tablet.waitForFunction(()=>window.spoken.includes('Hi! How are you?'));
await phone.locator('#remotevolume').fill('0.35');await tablet.waitForFunction(()=>document.querySelector('#localvolume').value==='0.35');
await tablet.locator('#closeSettings').click();await tablet.screenshot({path:`${artifactDir}${name}-face.png`});
await phone.screenshot({path:`${artifactDir}${name}-paired-phone.png`,fullPage:true});
await tablet.waitForFunction(()=>window.rec && document.querySelector('#faceStatus').textContent==='LISTENING');
await tablet.evaluate(()=>{window.rec.onresult({resultIndex:0,results:[Object.assign([{transcript:'I love you'}],{isFinal:true})]});});
await tablet.waitForFunction(()=>window.spoken.some(t=>t.startsWith('I love you too')));
console.log(name,'PASS paired browser emotion, cry expression, phrase, volume, recognized phrase');
// Advancing virtual time verifies the actual app idle scheduler, not a duplicate test implementation.
await tablet.waitForFunction(()=>document.querySelector('#faceStatus').textContent==='LISTENING');
await tablet.clock.install();
// Reset the idle timer under the installed clock via an ordinary face interaction.
await tablet.locator('#face').click();
await tablet.clock.fastForward(301000);
const idle=await tablet.evaluate(()=>window.spoken.at(-1));
console.log(name,'IDLE PHRASE',idle);
assert.match(idle,/I am bored.*entertain me/i,'requested five-minute idle chatter');
// Quiet recognition sessions must not permanently disable the microphone.
for(let i=0;i<7;i++){
 await tablet.evaluate(()=>{window.rec.onerror?.({error:'no-speech'});window.rec.onend?.();});
 await tablet.clock.fastForward(12000);
}
const micText=await tablet.locator('#micStatus').textContent();
assert.doesNotMatch(micText,/paused after repeated empty/,'quiet sessions should keep listening');
console.log(name,'PASS five-minute idle phrase and quiet-session recovery');
await browser.close();
}
