const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const {test} = require('node:test');
const fs = require('node:fs');
const workflow = process.env.WORKFLOW_FILE || path.resolve(__dirname, '../.github/workflows/portfolio-snapshot.yml');
const source = fs.readFileSync(workflow, 'utf8').replace(/\r\n/g, '\n');
const publish = source.split(/^  publish:\s*$/m)[1] || '';
const marker = publish.indexOf('          script: |\n');
const scriptSource = marker < 0 ? '' : publish.slice(marker + '          script: |\n'.length)
  .split('\n').map(line => line.slice(12)).join('\n');
const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
const file = 'successor/repositories.json';
const ref = 'heads/automation/repository-snapshot';
const sha = 'a'.repeat(40), previous = 'b'.repeat(40), next = 'c'.repeat(40);
const bytes = Buffer.from(JSON.stringify({status:'verified',repositories:[]}));
const base64 = bytes.toString('base64');
const digest = crypto.createHash('sha256').update(bytes).digest('hex');

test('validation has read-only token; write job never checks out or executes reviewed branch', () => {
  assert.match(source, /^permissions: \{\}$/m);
  assert.match(source, /^  validate:\n    if: github.ref == 'refs\/heads\/main'\n    permissions:\n      contents: read$/m);
  assert.match(source, /^          persist-credentials: false$/m);
  assert.match(publish, /^    needs: validate$/m);
  assert.match(publish, /^    if: github.ref == 'refs\/heads\/main' && needs.validate.outputs.changed == 'true'$/m);
  assert.match(publish, /^    permissions:\n      contents: write\n      pull-requests: write$/m);
  assert.match(publish, /^        uses: actions\/github-script@[a-f0-9]{40}/m);
  assert.doesNotMatch(publish, /actions\/checkout|^        run:/m);
  assert.ok(scriptSource);
});

async function run(opts = {}) {
  const calls = [];
  const context = {repo:{owner:'fixture',repo:'fixture'},sha,ref:'refs/heads/main'};
  const wrap = (name, fn) => async (args) => {
    calls.push([name,args]); return {data:fn(args)};
  };
  const api = {rest:{
    git:{
      getRef:wrap('getRef', ({ref: requested}) => {
        if (requested === 'heads/main') return {object:{sha:opts.main || sha}};
        assert.equal(requested,ref);
        if (opts.error) throw Object.assign(new Error('fixture error'),{status:opts.error});
        if (!opts.previous) throw Object.assign(new Error('not found'),{status:404});
        const count = calls.filter(([name,args])=> name==='getRef' && args.ref===ref).length;
        return {object:{sha:count>1 && opts.race ? next : previous}};
      }),
      createBlob:wrap('createBlob', ({content,encoding}) => {
        assert.equal(encoding,'base64'); assert.equal(content,base64); return {sha:'d'.repeat(40)};
      }),
      getCommit:wrap('getCommit',()=>({tree:{sha:'e'.repeat(40)}})),
      createTree:wrap('createTree', ({tree}) => {
        assert.deepEqual(tree,[{path:file,mode:'100644',type:'blob',sha:'d'.repeat(40)}]);
        return {sha:'f'.repeat(40)};
      }),
      createCommit:wrap('createCommit',()=>({sha:next})),
      createRef:wrap('createRef',()=>({})),
      updateRef:wrap('updateRef',({force})=>{assert.equal(force,false);return {};})
    },
    repos:{
      compareCommitsWithBasehead:wrap('compare',()=>({
        status:opts.status || 'ahead', files:opts.files || [{filename:file,status:'modified'}]
      })),
      getContent:wrap('getContent',()=>({type:'file',sha:opts.same ? 'd'.repeat(40) : '0'.repeat(40)}))
    },
    pulls:{
      list:wrap('list',()=>opts.open ? [{}] : []),
      create:wrap('createPR',()=>({}))
    }
  }};
  assert.ok(scriptSource, 'missing isolated publisher');
  const invoke = new AsyncFunction('github','context','require','core','process',scriptSource);
  try {
    await invoke(api,context,require,{info(){}},{env:{SNAPSHOT_DATA:opts.data || base64,SNAPSHOT_SHA256:opts.digest || digest}});
  } catch(e) {
    if (!opts.reject) throw e;
    assert.match(e.message,opts.reject);
    assert.equal(calls.some(([n])=>['createRef','updateRef','createPR'].includes(n)), false);
    return calls;
  }
  assert.equal(opts.reject,undefined);
  return calls;
}

test('new branch commit changes only the validated JSON',async()=>{
  const calls=await run();
  assert.deepEqual(calls.find(([n])=>n==='createCommit')[1].parents,[sha]);
  assert.deepEqual(calls.find(([n])=>n==='createRef')[1].ref,'refs/heads/automation/repository-snapshot');
  assert.ok(calls.some(([n])=>n==='createPR'));
});
test('review branch containing only updated snapshot is advanced without force',async()=>{
  const calls=await run({previous:true,open:true});
  assert.deepEqual(calls.find(([n])=>n==='createCommit')[1].parents,[previous]);
  assert.ok(calls.some(([n])=>n==='updateRef'));
  assert.ok(!calls.some(([n])=>n==='createPR'));
});
test('unrelated review changes are rejected',async()=>{
  await run({previous:true,files:[{filename:'README.md',status:'modified'}],reject:/unrelated changes/});
});
test('divergent review branch is held',async()=>{
  await run({previous:true,status:'diverged',reject:/diverged/});
});
test('main revision changes block stale publish',async()=>{
  await run({main:previous,reject:/Main changed/});
});
test('branch race never publishes',async()=>{
  await run({previous:true,race:true,reject:/changed during publication/});
});
test('non-404 lookup failure is not treated as absent',async()=>{
  await run({error:403,reject:/fixture error/});
});
test('snapshot digest mismatch blocks even repository lookup',async()=>{
  const calls=await run({digest:'0'.repeat(64),reject:/digest mismatch/});
  assert.deepEqual(calls,[]);
});
test('same candidate does not create another commit',async()=>{
  const calls=await run({previous:true,same:true,open:true});
  assert.ok(!calls.some(([n])=>n==='createCommit'));
});
