import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import { answerPlugins } from "../apps/web/lib/assistant-markdown.ts";
import { chatFailureMessage, defaultAIConfig, reusableDeepSeekConfigs, safeAssistantLink, webConfigLabel } from '../apps/web/lib/assistant.ts';
import { assistantHeaders, budgetLabel, canUseMCP, mcpAuthorizationURL, mcpDraft, mcpOAuthState, teamBudget } from '../apps/web/lib/assistant-access.ts';
import { cliAIPreview, cliReceipt, cliReviewJSON } from '../apps/web/lib/cli-ai-review.ts';
import { reasonLabel, runDiagnostics } from '../apps/web/lib/assistant-diagnostics.ts';
import { translate } from '../apps/web/lib/i18n/core.ts';
import { publicDemoRequest } from '../apps/web/lib/public-demo.ts';
const config=(id,scope,is_default,verified_at='2026-11-06')=>({id,scope,is_default,verified_at});
test('assistant configuration preference never chooses an unverified key',()=>{
 assert.equal(defaultAIConfig([config('personal','personal',true),config('shared','team',true)]).id,'shared');
 assert.equal(defaultAIConfig([config('shared','team',true,null),config('personal','personal',true)]).id,'personal');
 assert.equal(defaultAIConfig([config('shared','team',true,null)]),undefined);
});
test('web setup offers only editable official DeepSeek keys in the selected scope',()=>{
 const source={...config('a','team',false),provider:'deepseek',editable:true,base_url:'https://api.deepseek.com'};
 const models=[source,{...source,id:'b',is_default:true,base_url:'https://api.deepseek.com/v1/'},
  {...source,id:'p',scope:'personal'},{...source,id:'c',editable:false},{...source,id:'d',verified_at:null},
  {...source,id:'e',provider:'compatible'},{...source,id:'f',base_url:'https://api.deepseek.com.example.test'}];
 assert.deepEqual(reusableDeepSeekConfigs(models,'team').map(c=>c.id),['b','a']);
 assert.deepEqual(reusableDeepSeekConfigs(models,'personal').map(c=>c.id),['p']);
 assert.equal(webConfigLabel({provider:'deepseek',name:'DeepSeek'}),'DeepSeek');
 assert.equal(webConfigLabel({provider:'deepseek',name:'Research'}),'Research · DeepSeek');
});
test('assistant only navigates generated object links',()=>{
 for(const url of ['/?report=abc','/todo?todo=abc','/milestone?filters=1&id=abc','/calendar?event=synthetic-event','/calendar?mode=schedule&date=2026-11-06'])assert.equal(safeAssistantLink(url),true);
 for(const url of ['https://external.example/','//external.example','javascript:alert(1)','/settings','/todo?todo=x&token=secret','/milestone?filters=1&id=x&new=campaign','/milestone?filters=1&id=x#bad','/?report=<script>','/calendar?event=x&token=secret'])assert.equal(safeAssistantLink(url),false);
});
test('offline assistant prepares, edits and confirms synthetic work without calling providers',async()=>{
 const configs=await publicDemoRequest('/assistant/configs');assert.equal(configs.items[0].model,'Synthetic');
 const before=(await publicDemoRequest('/todos')).items.length;
 const send=message=>publicDemoRequest('/assistant/chat',{method:'POST',body:JSON.stringify({message,config_id:'demo-ai',request_id:crypto.randomUUID(),locale:'en',context:{project:'demo-launch'}})});
 const r=await send('Create task: Synthetic assistant acceptance');const action=r.turn.actions[0];assert.equal(action.state,'pending');assert.equal((await publicDemoRequest('/todos')).items.length,before);
 const init={method:'POST',body:JSON.stringify({decision:'confirm'})};const done=await publicDemoRequest('/assistant/actions/'+action.id,init);assert.equal(done.state,'done');const again=await publicDemoRequest('/assistant/actions/'+action.id,init);assert.equal(again.result.id,done.result.id);assert.equal((await publicDemoRequest('/todos')).items.length,before+1);
 const brief=await send('Draft a delivery summary');const card=brief.turn.actions[0];await publicDemoRequest('/assistant/actions/'+card.id,{method:'PATCH',body:JSON.stringify({title:'Reviewed demo brief',body:'Reviewed synthetic evidence.'})});const report=await publicDemoRequest('/assistant/actions/'+card.id,init);assert.equal(report.state,'done');assert.equal(report.result.title,'Reviewed demo brief');
 const scheduled=await send('Schedule tasks 2026-11-09 to 2026-11-13');assert.ok(scheduled.turn.actions.length>0);const cancellation=await publicDemoRequest('/assistant/actions/'+scheduled.turn.actions[0].id,{method:'POST',body:JSON.stringify({decision:'cancel'})});assert.equal(cancellation.state,'cancelled');
 const history=await publicDemoRequest('/assistant/conversations/'+r.conversation_id);assert.equal(history.turns[0].actions[0].state,'done');
 await assert.rejects(()=>publicDemoRequest('/assistant/configs',{method:'POST',body:JSON.stringify({api_key:'synthetic-do-not-store'})}));
});
test('offline history supports search, revision checks, archive and trash recovery',async()=>{
 const r=await publicDemoRequest('/assistant/chat',{method:'POST',body:JSON.stringify({message:'Unique history acceptance',config_id:'demo-ai',request_id:crypto.randomUUID(),locale:'en'})});
 const get=()=>publicDemoRequest('/assistant/conversations/'+r.conversation_id);
 const patch=(action,expected_revision)=>publicDemoRequest('/assistant/conversations/'+r.conversation_id,{method:'PATCH',body:JSON.stringify({action,expected_revision})});
 let c=await get();await patch('archive',c.revision);
 const active=await publicDemoRequest('/assistant/conversations?q=Unique&state=active');assert.equal(active.items.length,0);
 const archived=await publicDemoRequest('/assistant/conversations?q=Unique&state=archived');assert.equal(archived.items.length,1);
 await assert.rejects(()=>patch('delete',c.revision));c=await get();await patch('delete',c.revision);
 const trash=await publicDemoRequest('/assistant/conversations?state=deleted');assert.ok(trash.items.some(c=>c.id===r.conversation_id));await patch('restore',trash.items.find(c=>c.id===r.conversation_id).revision);
});
test('offline template updates preserve version semantics and never accept MCP credentials',async()=>{
 const t=await publicDemoRequest('/assistant/templates',{method:'POST',body:JSON.stringify({scope:'personal',title:'Synthetic review',instructions:'Read {{project}}',parameters:[],tools:['find_todos']})});assert.equal(t.version,1);
 const second=await publicDemoRequest('/assistant/templates',{method:'POST',body:JSON.stringify({...t,instructions:'Second review'})});assert.equal(second.version,2);
 await assert.rejects(()=>publicDemoRequest('/assistant/mcp',{method:'POST',body:JSON.stringify({token:'synthetic-not-to-store'})}));
});
test('assistant stream handles UTF-8 byte boundaries, errors and interrupted completion',async()=>{
 const {consumeAssistantStream}=await import('../apps/web/lib/assistant-stream.ts');
 const bytes=new TextEncoder().encode('event: delta\r\ndata: {"text":"进度"}\r\n\r\nevent: done\r\ndata: {"conversation_id":"synthetic","turn":{}}\r\n\r\n');let shown='';const stream=new ReadableStream({start(c){for(const byte of bytes)c.enqueue(Uint8Array.of(byte));c.close()}});const v=await consumeAssistantStream(stream,s=>shown+=s);assert.equal(shown,'进度');assert.equal(v.conversation_id,'synthetic');
 for(const raw of ['event: error\ndata: {"error":"synthetic failure"}\n\n','event: delta\ndata: {"text":"partial"}\n\n'])await assert.rejects(()=>consumeAssistantStream(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(raw));c.close()}}),()=>{}));
});
test('offline task progress waits for confirmation and preserves concurrent human edits',async()=>{
 const send=message=>publicDemoRequest('/assistant/chat',{method:'POST',body:JSON.stringify({message,config_id:'demo-ai',request_id:crypto.randomUUID(),locale:'en'})});
 const init={method:'POST',body:JSON.stringify({decision:'confirm'})};
 const created=await send('Create task: Synthetic progress closure');const task=await publicDemoRequest('/assistant/actions/'+created.turn.actions[0].id,init);
 const id=task.result.id;
 const proposed=await send('complete task '+id);const card=proposed.turn.actions[0];assert.equal(card.kind,'propose_task_change');
 assert.equal((await publicDemoRequest('/todos/'+id)).completed_at,null);
 const applied=await publicDemoRequest('/assistant/actions/'+card.id,init);assert.equal(applied.state,'done');
 const again=await publicDemoRequest('/assistant/actions/'+card.id,init);assert.equal(again.result.id,id);
 const taskAfter=await publicDemoRequest('/todos/'+id);assert.ok(taskAfter.completed_at);
 const reopen=await send('reopen task '+id);const stale=reopen.turn.actions[0];
 await publicDemoRequest('/todos/'+id,{method:'PATCH',body:JSON.stringify({action:'edit',title:'Human change',expected_revision:taskAfter.revision,operation_id:crypto.randomUUID()})});
 const failed=await publicDemoRequest('/assistant/actions/'+stale.id,init);assert.equal(failed.state,'failed');assert.ok((await publicDemoRequest('/todos/'+id)).completed_at);
});

test('independent web configuration defaults and safe external source links', async()=>{
 const {defaultWebConfig,webProviders,safeWebSourceLink}=await import('../apps/web/lib/assistant.ts');
 assert.deepEqual(webProviders.map(p=>p.id),['tavily','deepseek','exa','firecrawl']);
 const personal={id:'private-web',scope:'personal',is_default:true,verified_at:'2026-11-07'};
 const team={...personal,id:'team-web',scope:'team'};
 assert.equal(defaultWebConfig([personal,team]).id,'team-web');
 assert.equal(defaultWebConfig([personal,{...team,verified_at:null}]).id,'private-web');
 assert.equal(defaultWebConfig([{...team,verified_at:null}]),undefined);
 assert.equal(safeWebSourceLink('https://api-docs.deepseek.com/zh-cn/guides/search/'),true);
 for(const url of ['javascript:alert(1)','http://example.com','https://user:pass@example.com','https://localhost./','https://127.1/','https://10.0.0.1/','https://site.example/?token=private'])assert.equal(safeWebSourceLink(url),false);
 await assert.rejects(publicDemoRequest('/assistant/chat',{method:'POST',body:JSON.stringify({web_enabled:true,message:'Search public docs'})}),/演示不连接/);
});

function renderAnswer(source) {
  return renderToStaticMarkup(
    createElement(ReactMarkdown, { remarkPlugins: answerPlugins }, source),
  );
}

test("assistant prose keeps CJK emphasis, labels, line breaks and nested lists", () => {
  const html = renderAnswer([
    "本周**「演示」**已完成。",
    "**待确认：**小屏阅读",
    "",
    "**下一步**",
    "- 检查**表格（窄屏）**宽度",
    "  - 复核列对齐",
    "- [x] 完成预览",
    "",
    "1. 首项",
    "2. 次项",
  ].join("\r\n"));
  assert.match(html, /<strong>「演示」<\/strong>/);
  assert.match(html, /<br\/>\s*<strong>待确认：<\/strong>小屏阅读/);
  assert.match(html, /class="ai-answer-label"><strong>下一步<\/strong>/);
  assert.match(html, /<strong>表格（窄屏）<\/strong>/);
  assert.equal((html.match(/<ul\b/g) || []).length, 2);
  assert.match(html, /type="checkbox" disabled="" checked=""/);
  assert.match(html, /<ol>\s*<li>首项<\/li>/);
});

test("assistant tables handle explicit cell breaks and escaped pipes", () => {
  const html = renderAnswer([
    "### Overview",
    "",
    "| Item | Value |",
    "| --- | ---: |",
    "| A\\|B | ~~old~~<br />new |",
    "",
    "> Review  ",
    "> tomorrow",
  ].join("\n"));
  assert.match(html, /<h3>Overview<\/h3>/);
  assert.match(html, /<td>A\|B<\/td>/);
  assert.match(html, /text-align:right"><del>old<\/del><br\/>\s*new/);
  assert.match(html, /<blockquote>\s*<p>Review<br\/>\s*tomorrow<\/p>/);
});

test("assistant formatting preserves literal code, including an open streaming fence", () => {
  const source = "`**inline**`\n\n```txt\n  **literal**\n<br>\n";
  for (const text of [source, source + "```"]) {
    const html = renderAnswer(text);
    assert.match(html, /<code>\*\*inline\*\*<\/code>/);
    assert.match(html, /<pre><code class="language-txt">  \*\*literal\*\*\n&lt;br&gt;\n<\/code><\/pre>/);
    assert.doesNotMatch(html, /<strong>|<br\/>/);
  }
  assert.doesNotMatch(renderAnswer("<script>alert(1)</script>"), /<script>/);
});

test('MCP drafts keep auth methods separate and never replay tool grants', () => {
  const base = { id: 'test', name: 'Docs', scope: 'team', url: 'https://docs.example/mcp', revision: 7 };
  const auth = { oauth_client_id: 'public-app', oauth_issuer: 'https://auth.example', oauth_scope: 'docs offline_access' };
  const draft = { ...base, ...auth, token: 'synthetic', editable: true, approved_tools: [{ name: 'search' }], oauth_status: 'connected' };
  assert.deepEqual(mcpDraft({ ...draft, auth_type: 'oauth' }), { ...base, ...auth, auth_type: 'oauth' });
  assert.deepEqual(mcpDraft(draft), { ...base, token: 'synthetic', auth_type: 'bearer' });
  assert.deepEqual(assistantHeaders({ user: { id: 'alice' }, current_team: 'design' }), {
    'X-CoFlow-CLI-User': 'alice', 'X-CoFlow-CLI-Team': 'design',
  });
  assert.equal(assistantHeaders(null), undefined);
});

test('MCP needs approved read-only tools plus a live or renewable OAuth grant', () => {
  const now = Date.parse('2026-11-01T00:00:00Z');
  const approved = { verified_at: '2026-10-31', approved_tools: [{ name: 'search' }] };
  const oauth = { ...approved, auth_type: 'oauth', oauth_status: 'connected', oauth_expires_at: new Date(now).toISOString() };
  assert.equal(canUseMCP(approved, now), true);
  assert.equal(canUseMCP(oauth, now - 1), true);
  assert.equal(mcpOAuthState(oauth, now), 'expired');
  assert.equal(canUseMCP(oauth, now), false);
  assert.equal(canUseMCP({ ...oauth, oauth_refreshable: true }, now), true);
  assert.equal(canUseMCP({ ...oauth, approved_tools: [] }, now - 1), false);
  assert.equal(canUseMCP({ ...oauth, verified_at: null }, now - 1), false);
  for (const oauth_status of ['revoked', 'disconnected', undefined]) {
    assert.equal(canUseMCP({ ...oauth, oauth_status, oauth_refreshable: true }, now - 1), false);
  }
});

test('MCP browser authorization only navigates to HTTPS without credentials or fragments', () => {
  const target = 'https://auth.example/authorize?state=synthetic';
  assert.equal(mcpAuthorizationURL(target), target);
  for (const location of ['http://auth.example', '/authorize', 'javascript:void(0)', 'https://a@auth.example', target + '#fragment']) {
    assert.throws(() => mcpAuthorizationURL(location), /OAuth/);
  }
});

test('tool envelope failures and Context draft checks retain localized, safe reasons', () => {
  for (const [failure, label] of [
    ['tool_call_id_invalid', '模型工具调用 ID 无效'],
    ['tool_arguments_too_large', '模型工具参数过长'],
  ]) {
    assert.equal(chatFailureMessage(failure), label);
    assert.equal(reasonLabel(failure), label);
    const retry = { phase: 'retry', count: 1, reason: failure };
    assert.equal(runDiagnostics({ number: 1, events: [retry] }).steps[0].reason, failure);
    assert.notEqual(translate('en', label), label);
    assert.equal(runDiagnostics({ number: 1, failure }).failure, failure);
  }
  const codes = ['context_kind_invalid', 'context_visibility_invalid', 'context_body_too_large'];
  const events = codes.map(reason => ({ phase: 'tool', count: 1, state: 'failed', tool: 'propose_context', reason }));
  assert.deepEqual(runDiagnostics({ number: 1, events }).steps.map(s => s.reason), codes);
  for (const code of codes) {
    assert.notEqual(reasonLabel(code), reasonLabel('unknown'));
    assert.notEqual(translate('en', reasonLabel(code)), reasonLabel(code));
  }
});

test('team budgets have localized limits and failure receipts, isolated from personal settings', () => {
  const budget = { used: 1500, limit: 2000, exhausted: false };
  const team = { scope: 'team', budget };
  const personal = { ...team, scope: 'personal' };
  const t = (key, fields) => translate('en', key, fields);
  assert.equal(teamBudget(personal), undefined);
  assert.equal(budgetLabel(personal, t), undefined);
  assert.equal(budgetLabel(team, t), '1,500 / 2,000 requests this month');
  assert.match(budgetLabel({ ...team, budget: { ...budget, limit: 0 } }, t), /Unlimited/);
  assert.match(budgetLabel({ ...team, budget: { ...budget, exhausted: true } }, t), /limit reached/);
  assert.match(t(chatFailureMessage('team_budget')), /team AI configuration/);
  assert.equal(runDiagnostics({ number: 1, failure: 'team_budget' }).failure, 'team_budget');
});

test('offline demo refuses OAuth and budget changes without disclosing or storing credentials', async () => {
  assert.deepEqual(await publicDemoRequest('/assistant/mcp'), { items: [] });
  for (const action of ['start', 'refresh', 'disconnect', 'revoke']) {
    await assert.rejects(publicDemoRequest('/assistant/mcp/test/oauth/' + action, { method: 'POST' }), /MCP/);
  }
  await assert.rejects(publicDemoRequest('/assistant/configs/demo-ai/budget', { method: 'PUT' }), /演示/);
  assert.equal((await publicDemoRequest('/assistant/configs')).items[0].budget, undefined);
});

test('CLI authorization requires a separate provider click and only exposes the host', () => {
  const target = 'https://login.example.com/authorize?state=synthetic&code_challenge=fake';
  const navigation = [];
  const go = url => navigation.push(url);
  const preview = cliAIPreview('ai mcp-oauth-start', { expected_revision: 7 });
  assert.match(translate('en', preview.hint), /provider domain/);
  const result = cliReceipt('ai mcp-oauth-start', { authorization_url: target }, go);
  assert.equal(result.authorization.host, 'login.example.com');
  assert.equal(navigation.length, 0);
  assert.match(translate('en', result.message), /Awaiting provider approval/);
  assert.doesNotMatch(JSON.stringify(result), /authorization_url|synthetic|code_challenge|https:/);
  result.authorization.open();
  assert.deepEqual(navigation, [target]);
  for (const value of [null, [], 'javascript:void(0)', 'http://login.example.com', 'https://a@b.example']) {
    assert.throws(() => cliReceipt('ai mcp-oauth-start', { authorization_url: value }, go), /OAuth/);
  }
  assert.deepEqual(navigation, [target]);
});

test('CLI OAuth receipts distinguish local and remote revocation and exclude sensitive fields', () => {
  const go = () => assert.fail('only a confirmed start may redirect');
  const connection = { id: 'am_synthetic', revision: 7 };
  const reply = { ...connection, auth_type: 'oauth', authorization_url: 'private-url', refresh_token: 'private-token' };
  const draft = { name: 'Docs', scope: 'team', url: 'https://docs.example/mcp', auth_type: 'oauth', oauth_client_id: 'public-app' };
  assert.ok(cliAIPreview('ai mcp-create', draft));
  assert.throws(() => cliAIPreview('ai mcp-create', { ...draft, client_secret: 'private-key' }));
  assert.throws(() => cliAIPreview('ai mcp-create', { ...draft, oauth_issuer: 'https://provider.example?token=private' }));
  assert.equal(cliAIPreview('ai mcp-create', { auth_type: 'bearer' }), null);
  assert.match(cliReceipt('ai mcp-create', reply, go).message, /尚未授权/);
  assert.match(cliReceipt('ai mcp-oauth-refresh', reply, go).message, /已续期/);
  assert.match(cliReceipt('ai mcp-oauth-disconnect', reply, go).message, /未向服务商请求撤销/);
  for (const confirmed of [true, false, undefined]) {
    const result = cliReceipt('ai mcp-oauth-revoke', { ...reply, revocation_confirmed: confirmed }, go);
    assert.deepEqual(result.connection, connection);
    assert.match(translate('en', result.message), confirmed ? /acknowledged/ : /Confirm revocation/);
    assert.doesNotMatch(JSON.stringify(result), /private-/);
  }
  assert.doesNotMatch(cliReviewJSON({ payload: reply, api_key: 'private-key' }), /private-/);
  assert.doesNotMatch(cliReceipt('ai mcp-list', { items: [reply] }, go).json, /private-/);
  assert.equal(cliReceipt('report edit', { id: 'result' }, go).json, JSON.stringify({ id: 'result' }, null, 2));
});

test('CLI shared model budget previews distinguish unlimited, reject malformed drafts, and return UTC usage', () => {
  const body = { expected_revision: 3, limit: 0 };
  const unlimited = cliAIPreview('ai budget-set', body);
  assert.equal(unlimited.limit, 0);
  assert.match(translate('en', unlimited.hint), /UTC/);
  assert.equal(cliAIPreview('ai budget-set', { ...body, limit: 1_000_000_000 }).limit, 1_000_000_000);
  for (const limit of ['0', 1.5, -1, 1_000_000_001, null, undefined]) {
    assert.throws(() => cliAIPreview('ai budget-set', { ...body, limit }));
  }
  assert.throws(() => cliAIPreview('ai budget-show', body));
  assert.throws(() => cliAIPreview('ai mcp-oauth-start', { expected_revision: 0 }));
  assert.throws(() => cliAIPreview('ai mcp-oauth-start', { expected_revision: 1, authorization_url: 'https://unexpected.example' }));
  const budget = { revision: 4, limit: 0, used: 12, tokens: 4200, unreported: 1, exhausted: false, resets_at: '2027-01-01T00:00:00Z' };
  for (const command of ['ai budget-show', 'ai budget-set']) {
    const result = cliReceipt(command, { ...budget, api_key: 'private-key' }, assert.fail);
    assert.deepEqual(result.budget, budget);
    assert.throws(() => cliReceipt(command, { ...budget, resets_at: 'invalid' }, assert.fail));
  }
});
