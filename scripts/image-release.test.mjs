import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateTag, validateBuildPaths, resolveRelease, requireReleaseSource, requireSuccessfulCI } from './prepare-image-release.mjs';
const sha='a'.repeat(40);
const git=args=>{
 if(args[0]==='rev-parse')return sha+'\n';
 if(args[0]==='merge-base')return '';
 if(args[0]==='diff-tree')return 'VERSION\0';
 if(args[0]==='show')return '0.1.4\n';
 if(args[0]==='ls-tree')return 'VERSION\0apps/web/Dockerfile\0.env.example\0';
 throw new Error('unexpected Git operation');
};
test('verification CI cannot qualify a tag for CLI or image builds',()=>{
 assert.throws(()=>resolveRelease('v0.1.4','Vic020/CoFlow','123','1',args=>
   args[0]==='diff-tree' ? 'docs/VERIFICATION.md\0' : git(args)),/Verification-only/);
});
test('a shallow verification commit cannot masquerade as a root release', t => {
  const root = mkdtempSync(join(tmpdir(), 'coflow-source-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { HOME: root, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file' };
  const local = cwd => args => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' }).trim();
  const src = join(root, 'source'), clone = join(root, 'shallow');
  local(root)(['init', '-qb', 'main', src]);
  const repo = local(src);
  const commit = () => {
    repo(['add', '.']);
    repo(['-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-qm', 'Fixture']);
    return repo(['rev-parse', 'HEAD']);
  };
  mkdirSync(join(src, 'docs'));
  const doc = join(src, 'docs/VERIFICATION.md');
  writeFileSync(doc, '# Verification\n');
  writeFileSync(join(src, 'VERSION'), '0.1.4\n');
  const initial = commit();
  assert.doesNotThrow(() => requireReleaseSource(initial, repo));
  writeFileSync(doc, '# Verified\n');
  const docs = commit();
  local(root)(['clone', '-q', '--depth=1', pathToFileURL(src).href, clone]);
  const shallow = local(clone);
  assert.throws(() => requireReleaseSource(docs, shallow), /parent history/);
  shallow(['fetch', '-q', '--deepen=1', 'origin']);
  assert.throws(() => requireReleaseSource(docs, shallow), /Verification-only/);
  writeFileSync(join(src, 'VERSION'), '0.1.5\n');
  const release = commit();
  shallow(['fetch', '-q', '--depth=2', 'origin']);
  assert.doesNotThrow(() => requireReleaseSource(release, shallow));
});
test('only stable version tags accepted, before Git is invoked',()=>{
 for(const value of ['main','v1.2','v01.2.3','v1.2.3-beta','v1.2.3\nmain','v1.2.3; echo bad','--all']) {
  assert.throws(()=>resolveRelease(value,'Vic020/CoFlow','123','1',()=>{throw new Error('Git must not be called');}),/stable tag/);
 }
 assert.equal(validateTag('v0.1.4'),'0.1.4');
});
test('private paths rejected, reviewed templates and previews allowed',()=>{
 validateBuildPaths(['.env.example','deploy/production.env.example','docs/design/public-preview.png','docs/design/todo-preview.png','docs/design/calendar-preview.png','docs/design/assistant-preview.png','apps/api/internal/identity/service.go']);
 for(const value of ['.env.production','apps/web/.env.local','deploy/config.env','deploy/config.env.production','.local/qa.json','backup.dump','agent.token','private.key','docs/design/unreviewed.png','apps/api/.data/demo.json'])assert.throws(()=>validateBuildPaths([value]),/private\/local/);
});
test('tag must match VERSION and belong to main',()=>{
 assert.throws(()=>resolveRelease('v0.1.5','Vic020/CoFlow','123','1',git),/VERSION/);
 assert.throws(()=>resolveRelease('v0.1.4','Vic020/CoFlow','123','1',args=>{if(args[0]==='merge-base')throw new Error('not on main');return git(args);}),/not on main/);
 const a=resolveRelease('v0.1.4','Vic020/CoFlow','123','1',git);
 const b=resolveRelease('v0.1.4','Vic020/CoFlow','123','2',git);
 assert.equal(a.registry,'ghcr.io/vic020/coflow');assert.equal(a.sha,sha);assert.notEqual(a.image_tag,b.image_tag);
});
test('CI approval must match exact main push commit and conclusion',()=>{
 const valid={head_sha:sha,head_branch:'main',event:'push',status:'completed',conclusion:'success'};
 requireSuccessfulCI([valid],sha);
 for(const change of [{head_sha:'b'.repeat(40)},{head_branch:'feature'},{event:'pull_request'},{status:'in_progress'},{conclusion:'failure'}]) assert.throws(()=>requireSuccessfulCI([{...valid,...change}],sha),/successful main-branch/);
 assert.throws(()=>requireSuccessfulCI([],sha));
});
