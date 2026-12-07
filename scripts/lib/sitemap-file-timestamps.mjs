import { stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

// Each run reads current Git/worktree state; generated-output dates are never inputs.
export function createFileTimestampReader(repoRoot) {
  const cache = new Map();
  let snapshot;
  const metrics = { gitProcesses: 0, historyFallbacks: 0 };
  const git = args => execFileSync('git', args, {
    cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    maxBuffer: 128 * 1024 * 1024,
  }).trim();
  const rawGit = args => {
    metrics.gitProcesses++;
    return execFileSync('git',args,{cwd:repoRoot,encoding:'utf8',windowsHide:true,
      stdio:['ignore','pipe','pipe'],maxBuffer:128*1024*1024});
  };
  function readSnapshot() {
    const dirty=new Set(),status=rawGit(['status','--porcelain=v1','-z','--untracked-files=all']).split('\0');
    for(let index=0;index<status.length;index++) {
      if(!status[index])continue;
      dirty.add(status[index].slice(3));
      if(/[RC]/.test(status[index].slice(0,2)))dirty.add(status[++index]);
    }
    const timestamps=new Map(),mergeIds=[];
    const fields=rawGit(['log','--format=%x00K4TIMESTAMP%x00%cI%x00%H%x00%P%x00','--name-only','-z','--no-renames']).split('\0');
    let timestamp;
    for(let index=0;index<fields.length;index++) {
      if(fields[index]==='K4TIMESTAMP') {
        timestamp=fields[++index];const id=fields[++index],parents=fields[++index];
        if(parents.split(' ').length>1)mergeIds.push({id,parents:parents.split(' ')});
        continue;
      }
      // Git inserts one record separator newline before the first pathname.
      const file=fields[index].replace(/^\n/,'');
      if(file&&timestamp&&!timestamps.has(file))timestamps.set(file,timestamp);
    }
    // A path-limited log has special merge-history simplification. Preserve it
    // exactly for every path differing from ANY parent of a merge. Ordinary
    // files need no per-file Git processes; uncommon merge paths use the old log.
    const mergePaths=new Set();
    for(const {id,parents} of mergeIds) {
      for(const file of rawGit(['diff-tree','-m','--no-commit-id','--name-only','-r','-z','--no-renames',id]).split('\0'))if(file)mergePaths.add(file);
      // A side branch can change and then revert a file: both merge parents
      // have the same final tree, yet a global log sees commits that the
      // path-limited simplified history omits. Include those branch histories.
      for(const field of rawGit(['log','--format=','--name-only','-z','--no-renames',...parents.slice(1),'--not',parents[0]]).split('\0')) {
        const file=field.replace(/^\n+/,'');if(file)mergePaths.add(file);
      }
    }
    return {dirty,timestamps,mergePaths};
  }
  const timestampForFile = async function(file) {
    if (!cache.has(file)) cache.set(file, (async () => {
      const relative = path.relative(repoRoot, file).replaceAll('\\', '/');
      if (relative.startsWith('../') || path.isAbsolute(relative)) throw new Error('Lastmod source is outside the repository');
      const fileStat = await stat(file);
      snapshot ||= readSnapshot();
      // Preserve existing Git pathspec semantics for unusual literal names.
      const unusual=/[\r\n*?\[\]:]/.test(relative);
      const dirty = unusual ? Boolean(git(['status', '--porcelain', '--untracked-files=all', '--', relative])) : snapshot.dirty.has(relative);
      let committerTime='';
      if(!dirty) {
        if(unusual||snapshot.mergePaths.has(relative)) {
          metrics.historyFallbacks++;metrics.gitProcesses++;
          committerTime=git(['log','-1','--format=%cI','--',relative]);
        } else committerTime=snapshot.timestamps.get(relative)||'';
      }
      return {
        timestamp: dirty || !committerTime ? fileStat.mtime.toISOString() : committerTime,
        timestampMethod: dirty ? 'mtime-uncommitted' : committerTime ? 'git-committer' : 'mtime-no-git-history',
      };
    })());
    return cache.get(file);
  };
  timestampForFile.metrics=metrics;
  return timestampForFile;
}
