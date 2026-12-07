import assert from 'node:assert/strict';
import { mkdtemp, writeFile, utimes, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createFileTimestampReader } from './sitemap-file-timestamps.mjs';

test('clean files use commit time; dirty, staged and new files use their own mtime', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'k4-lastmod-time-'));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith('k4-lastmod-time-'));
    return rm(root, { recursive: true, force: true });
  });
  const git = args => execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: {
    ...process.env, GIT_AUTHOR_DATE: '2021-01-02T12:00:00Z', GIT_COMMITTER_DATE: '2021-01-02T12:00:00Z',
  } });
  git(['init', '--quiet']);
  const file = path.join(root, 'article.ts');
  await writeFile(file, 'original');
  git(['add', 'article.ts']);
  git(['-c', 'user.name=Lastmod Test', '-c', 'user.email=lastmod@example.invalid', 'commit', '--quiet', '--no-gpg-sign', '-m', 'content']);
  await utimes(file, new Date('2027-01-01'), new Date('2027-01-01'));
  const clean = await createFileTimestampReader(root)(file);
  assert.equal(Date.parse(clean.timestamp), Date.parse('2021-01-02T12:00:00Z'));
  assert.equal(clean.timestampMethod, 'git-committer');
  await writeFile(file, 'changed');
  await utimes(file, new Date('2022-02-02'), new Date('2022-02-02'));
  assert.deepEqual(await createFileTimestampReader(root)(file), { timestamp: '2022-02-02T00:00:00.000Z', timestampMethod: 'mtime-uncommitted' });
  git(['add', 'article.ts']);
  assert.equal((await createFileTimestampReader(root)(file)).timestamp, '2022-02-02T00:00:00.000Z');
  const fresh = path.join(root, 'new.ts');
  await writeFile(fresh, 'new');
  await utimes(fresh, new Date('2023-03-03'), new Date('2023-03-03'));
  assert.deepEqual(await createFileTimestampReader(root)(fresh), { timestamp: '2023-03-03T00:00:00.000Z', timestampMethod: 'mtime-uncommitted' });
});

test('batched history matches per-path Git across renames, merge simplification and unusual filenames', async t => {
  const root=await mkdtemp(path.join(os.tmpdir(),'k4-lastmod-history-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  let revision=0;
  const git=(args,date=new Date(Date.UTC(2021,0,++revision,12)).toISOString())=>execFileSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true,env:{...process.env,
    GIT_AUTHOR_DATE:date,GIT_COMMITTER_DATE:date},stdio:['ignore','pipe','pipe']}).trim();
  git(['init','--quiet','--initial-branch=main']);
  git(['config','user.name','Timestamp fixture']);git(['config','user.email','timestamp@example.invalid']);
  const write=(file,value)=>writeFile(path.join(root,file),value);
  const commit=message=>{git(['add','.']);git(['commit','--quiet','--no-gpg-sign','-m',message]);};
  await write('ordinary.ts','initial');await write('rename me.ts','renamed');await write(' merged ü.ts','initial');
  await write('glob[1].ts','literal');await write('reverted.ts','stable');await write('.gitignore','ignored.ts\n');commit('initial');
  git(['branch','side']);await write('ordinary.ts','main update');commit('main update');
  git(['switch','--quiet','side']);await write(' merged ü.ts','side update');commit('side update');
  git(['switch','--quiet','main']);git(['merge','--quiet','--no-ff','--no-edit','side']);
  git(['mv','rename me.ts','renamed.ts']);commit('rename');
  git(['switch','--quiet','-c','reverted-side']);await write('reverted.ts','temporary');commit('temporary side change');
  await write('reverted.ts','stable');commit('revert side change');git(['switch','--quiet','main']);
  await write('main-only.ts','independent');commit('independent main change');git(['merge','--quiet','--no-ff','--no-edit','reverted-side']);
  // Conflict resolution is a change relative to both parents.
  git(['branch','conflict']);await write(' merged ü.ts','main conflict');commit('main conflict');
  git(['switch','--quiet','conflict']);await write(' merged ü.ts','side conflict');commit('side conflict');
  git(['switch','--quiet','main']);
  assert.throws(()=>git(['merge','--no-ff','--no-edit','conflict']));
  await write(' merged ü.ts','resolution');commit('resolve conflict');
  await write('dirty.ts','new');await write('ordinary.ts','unstaged');
  await write('staged.ts','new staged');git(['add','staged.ts']);
  await write('ignored.ts','ignored');
  const reader=createFileTimestampReader(root);
  for(const name of ['ordinary.ts','renamed.ts',' merged ü.ts','glob[1].ts','reverted.ts','dirty.ts','staged.ts','ignored.ts']) {
    const file=path.join(root,name),dirty=Boolean(git(['status','--porcelain','--untracked-files=all','--',name]));
    const date=dirty?'':git(['log','-1','--format=%cI','--',name]);
    const {stat}=await import('node:fs/promises'),mtime=(await stat(file)).mtime.toISOString();
    assert.deepEqual(await reader(file),{timestamp:dirty||!date?mtime:date,timestampMethod:dirty?'mtime-uncommitted':date?'git-committer':'mtime-no-git-history'},name);
  }
  assert.ok(reader.metrics.historyFallbacks>0,'Merge paths retain exact per-path semantics');
  git(['mv','renamed.ts','pending rename.ts']);
  assert.equal((await createFileTimestampReader(root)(path.join(root,'pending rename.ts'))).timestampMethod,'mtime-uncommitted');
  await assert.rejects(reader(path.join(root,'..','outside.ts')),/outside/);
});
