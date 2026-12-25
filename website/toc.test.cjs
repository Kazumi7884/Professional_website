const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('../.cache/runtime-tests/node_modules/jsdom');
const dom = new JSDOM('<main><aside data-toc></aside><h2 id="one">One</h2><h2 id="two">Two</h2><h3 id="three">Three</h3></main>', {runScripts:'outside-only', url:'https://example.test/'});
const {window} = dom;
try {
  window.matchMedia = () => ({matches:false,addEventListener(){},removeEventListener(){}});
  window.document.querySelector('#two').textContent='<img data-injected="fixture" alt="test">';
  window.document.querySelector('#three').id='third" data-injected="fixture';
  window.eval(fs.readFileSync(require('node:path').join(__dirname, 'public/assets/js/extras.js'), 'utf8'));
  window.KAZ.extras.init();
  const toc=window.document.querySelector('[data-toc]');
  assert.equal(toc.querySelectorAll('[data-injected]').length,0);
  const links=[...toc.querySelectorAll('a')];
  assert.equal(links[1].textContent,'<img data-injected="fixture" alt="test">');
  assert.equal(decodeURIComponent(links[2].getAttribute('href').slice(1)),'third" data-injected="fixture');
  assert.equal(links[0].getAttribute('href'),'#one');
  console.log('PASS: literal heading text and identifier remain inert, normal fragment preserved');
} finally {window.close();}
