import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import { answerPlugins } from "../apps/web/lib/assistant-markdown.ts";
import { defaultAIConfig, reusableDeepSeekConfigs, safeAssistantLink, webConfigLabel } from '../apps/web/lib/assistant.ts';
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
