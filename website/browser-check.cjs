const { chromium } = require('../.cache/website-browser/node_modules/playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const candidate = path.join(root, 'public-build');
const source = process.env.KAZ_REFERENCE_ROOT || candidate;
const origin = 'https://kazumi7884.co.uk';
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp', '.ico':'image/x-icon', '.xml':'application/xml', '.txt':'text/plain' };
const sha = x => crypto.createHash('sha256').update(x).digest('hex');
const cases = ['index.html','learning/index.html','learning/c-sharp/posts/c-sharp-lesson-1.html','projects/index.html','about.html','search.html','personal/anime-dashboard.html','personal/game-visualisations.html','phasmophobia/ghosts.html'];
async function contextFor(browser, directory, viewport) {
  const ctx = await browser.newContext({ viewport, reducedMotion:'reduce', deviceScaleFactor: 1 });
  await ctx.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || url.pathname.startsWith('/assets/audio/')) return route.abort();
    if (url.pathname.startsWith('/api/visitors')) return route.fulfill({json:{count:42,updatedAt:'2026-12-24T00:00:00Z'}});
    let name = decodeURIComponent(url.pathname).replace(/^\//,'');
    if (!name || name.endsWith('/')) name += 'index.html';
    const file = path.resolve(directory,name);
    if (!file.startsWith(directory+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({status:404,body:'Not found'});
    await route.fulfill({body:fs.readFileSync(file),contentType:mime[path.extname(file)] || 'application/octet-stream'});
  });
  return ctx;
}
async function capture(ctx, route, screenshot) {
  const page = await ctx.newPage();
  const errors=[]; page.on('pageerror',error=>errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-12-24T00:00:00Z'));
  const response=await page.goto(origin+'/'+route,{waitUntil:'networkidle'}); assert.equal(response.status(),200);
  await page.locator('main').waitFor();
  await page.waitForTimeout(150);
  const state=await page.evaluate(()=>({title:document.title, text:document.querySelector('main').innerText, links:[...document.querySelectorAll('a[href]')].map(a=>[a.getAttribute('href'),a.innerText]), width:document.documentElement.scrollWidth, height:document.documentElement.scrollHeight, nav:!!document.querySelector('[data-navbar]')}));
  const digest=screenshot ? sha(await page.screenshot({animations:'disabled',fullPage:false})) : null;
  await page.close(); return {state, errors, digest};
}
(async()=>{
  const browser=await chromium.launch({headless:true, executablePath:process.env.KAZ_CHROMIUM, args:['--mute-audio','--disable-gpu']});
  let checked=0, pixels=0; const differences=[];
  try {
    for (const width of [390,1440,2560,5120]) {
      const viewport={width,height:width===390?844:900};
      const a=await contextFor(browser,source,viewport), b=await contextFor(browser,candidate,viewport);
      for(const route of width<=1440?cases:['index.html','learning/index.html']){
        const x=await capture(a,route,true), y=await capture(b,route,true);
        assert.deepEqual(y.state,x.state,`${route} ${width} state`); assert.deepEqual(y.errors,x.errors,`${route} ${width} errors`);
        checked++; if(x.digest===y.digest)pixels++;else differences.push({route,width});
      }
      await a.close(); await b.close();
    }
    const ctx=await contextFor(browser,candidate,{width:1440,height:900});
    const page=await ctx.newPage(); await page.goto(origin+'/search.html',{waitUntil:'networkidle'});
    const input=page.locator('#searchInput'); if(await input.count()===0) throw new Error('Search input missing');
    await input.fill('Steam'); await page.waitForTimeout(500); assert.match(await page.locator('#searchResults').innerText(),/Steam/i);
    await page.goto(origin+'/index.html',{waitUntil:'networkidle'}); assert(await page.locator('[data-navbar]').count());
    const nav=page.locator('[data-nav-button]').first(); await nav.click(); assert.equal(await nav.getAttribute('aria-expanded'),'true');
    await page.keyboard.press('Escape'); assert.equal(await nav.getAttribute('aria-expanded'),'false');
    await ctx.close();
    console.log(JSON.stringify({checked,pixelIdentical:pixels,pixelDifferences:differences,search:'pass',nav:'pass'},null,2));
    if(differences.length) process.exitCode=1;
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
