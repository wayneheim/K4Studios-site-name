import { chromium } from 'playwright';
import fs from 'node:fs';
const browser = await chromium.launch({ headless: true });
try {
 const page = await browser.newPage({viewport:{width:1440,height:1000}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,350))});
 const response=await page.goto('https://www.k4studios.com/Galleries/Painterly-Fine-Art-Photography/Facing-History/Western-Cowboy-Portraits/Color/i-ncFcHDM',{waitUntil:'domcontentloaded',timeout:60000});
 await page.waitForTimeout(5000);
 console.log(JSON.stringify({status:response.status(),url:page.url(),title:await page.title(),islands:await page.locator('astro-island').evaluateAll(els=>els.map(e=>({component:e.getAttribute('component-url'),ssr:e.hasAttribute('ssr'),client:e.getAttribute('client')}))),orderButtons:await page.getByRole('button',{name:'Order',exact:true}).evaluateAll(els=>els.map(e=>e.outerHTML.slice(0,900))),errors},null,2));
 await page.getByRole('button',{name:'Order',exact:true}).first().click();
 await page.waitForTimeout(3500);
 fs.writeFileSync('tmp-live-cart-debug.html',await page.content());
 await page.screenshot({path:'tmp-live-cart-debug.png',fullPage:true});
 console.log(JSON.stringify({dialogs:await page.locator('[role="dialog"]').allTextContents(),nativeModals:await page.locator('[data-k4-native-collection-cart]').count(),errors,bodyTail:(await page.locator('body').innerText()).slice(-6500)},null,2));
} finally {await browser.close()}
