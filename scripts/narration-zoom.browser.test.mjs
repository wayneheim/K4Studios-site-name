// Uses the existing dev server, real public photographs and narration.
// No show saves, gallery writes, purchases, or publishing occur here.
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {storyData} from '../src/data/Other/Stories/Narrative-Western-Art-V1.mjs';

const origin=process.env.K4_BROWSER_BASE_URL||'http://localhost:8888';

test('commercial narration zooms to 140%, eases to a held stop, resets per image, and respects reduced motion', {timeout:90000}, async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1400,height:1000}});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin+'/Other/Show/Narrative-Western-Art-V1');
    await page.getByRole('button',{name:'Begin Story',exact:true}).click();
    const sample=storyData.find(image=>image.id==='i-NKdPDCg');
    assert.ok(sample);
    await page.getByTitle(sample.title,{exact:true}).click();
    const image=page.locator('[data-narration-zoom="true"]');
    await image.evaluate(node=>node.decode());
    assert.equal(await image.evaluate(node=>node.getAnimations().length),0);
    const frameBefore=await image.evaluate(node=>({width:node.parentElement.offsetWidth,height:node.parentElement.offsetHeight}));
    await page.locator('button[title="Play audio"]').click();
    await page.waitForFunction(()=>document.querySelector('[data-narration-zoom]')?.getAnimations().length===1);
    const peak=await image.evaluate(node=>{
      const animation=node.getAnimations()[0];
      animation.currentTime=8150;
      const scale=new DOMMatrix(getComputedStyle(node).transform).a;
      return {scale,width:node.parentElement.offsetWidth,height:node.parentElement.offsetHeight,overflow:getComputedStyle(node.parentElement).overflow};
    });
    assert.ok(Math.abs(peak.scale-1.4)<0.005);
    assert.equal(peak.width,frameBefore.width);assert.equal(peak.height,frameBefore.height);assert.equal(peak.overflow,'hidden');
    await image.evaluate(node=>{node.getAnimations()[0].currentTime=12000;});
    await page.waitForTimeout(150);
    const returning=await image.evaluate(node=>new DOMMatrix(getComputedStyle(node).transform).a);
    assert.ok(returning<1.4&&returning>1);
    await page.locator('button[title="Stop audio"]').click();
    await page.waitForTimeout(200);
    const braking=await image.evaluate(node=>({rate:node.getAnimations()[0].playbackRate,state:node.getAnimations()[0].playState}));
    assert.ok(braking.rate>0&&braking.rate<1);assert.equal(braking.state,'running');
    await page.waitForTimeout(800);
    const stopped=await image.evaluate(node=>({time:node.getAnimations()[0].currentTime,state:node.getAnimations()[0].playState,scale:new DOMMatrix(getComputedStyle(node).transform).a}));
    assert.equal(stopped.state,'paused');
    await page.waitForTimeout(250);
    assert.equal(await image.evaluate(node=>node.getAnimations()[0].currentTime),stopped.time);
    await page.locator('button[title="Play audio"]').click();
    await page.waitForFunction(()=>document.querySelector('[data-narration-zoom]')?.getAnimations()[0]?.playState==='running');
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForFunction(()=>document.querySelector('[data-narration-zoom]')?.getAnimations().length===0);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.waitForFunction(()=>document.querySelector('[data-narration-zoom]')?.getAnimations().length===1);
    const previous=await image.elementHandle();
    await page.getByTitle(storyData.find(row=>row.id==='i-MTnkbbW').title,{exact:true}).click();
    await page.waitForFunction(node=>!node.isConnected,previous);
    await image.waitFor();
    assert.equal(await previous.evaluate(node=>node.getAnimations().length),0);
    assert.equal(await image.evaluate(node=>node.getAnimations().length),0);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});
