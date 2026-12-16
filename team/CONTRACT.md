## Shared interface v1

POST /api/runs with application/json and the raw invoice object. Return 202 JSON {id:string}. For malformed files return 400 {error:'FORMAT',pointer:string}. Only accept local same-origin requests. GET /api/runs/:id returns the snapshot below. Poll every 750 ms until terminal. Use two separate POSTs for the judge cases. All monetary fields use integer INR. No desk write or approval endpoint. Use the actual TrueForge session link.

```ts
type Projection = {stop:string} | {
 rows:Record<string,[string,number,number,number]>,
 gross:number,earned:number,net_bill:number,due:number,
 dispute:number,action:'REVIEW'|'HOLD'|'NO_PAY'
}
type Fact = {pointer:string,value:string|number|boolean|null}
type Explanation = {
 bankGap:number|null,
 items:Array<{ref:string|null,label:string,formula:string,facts:Fact[]}>,
 nextStep:string,
 draft:Array<{ref:string,questioned:number,reason:string}>
}
type Snapshot = {
 id:string, invoice:string, mode:'live'|'fixture',
 state:'RUNNING'|'PENDING'|'DENIED'|'SUBMITTED'|'HOLD'|'NO_PAY'|'STOP'|'INCOMPLETE'|'STALE',
 sessionUrl:string|null, projection:Projection|null,
 credited:number|null,paid:number|null,ceiling:number|null,
 evidence:Explanation|null, tools:Array<{tool:string,refs:string[]}>,
 receipt:{id:string,amount:number,destination:string}|null,error:string|null,
 // added after v1, present only when a fee is due (src/tax.ts):
 tax?:{fee:number,tds_rate:number,tds:number,tds_below_threshold:boolean,
       gst_rate:number,gst:number,to_agency:number,total_cost:number},
 // added after v1, present only once a run has ended and TrueForge reported usage (desk/meter.js):
 metered?:{costUsd:number|null,inputTokens:number,outputTokens:number,modelCalls:number,activeMs:number}
}
type RunEvent = {kind:'session',url:string} |
 {kind:'pending',callId:string} |
 {kind:'decision',choice:'allow'|'deny'} |
 {kind:'terminal',status:string}
```

The runtime owner adds onEvent?:(event:RunEvent)=>void as argument 6 to run(). Preserve all current arguments and SDK return values. The server owner maps SDK events to snapshot states. Use a.last only after observed compilation. Receipt wins over a success message. No receipt after an uncertain write means INCOMPLETE. Ceiling is null while unknown, verified due during a permitted pending review and zero after a terminal decision. A pending link opens the actual session. Never treat fixture as live.

The evidence owner exports explain(x:Invoice,projection:Projection):Explanation from src/evidence.ts. The server filters explanations against observed evidence before serving. The panel owner exports renderPanel(root,snapshot,ref) from desk/panel.js, where ref is a string or null for totals. The desk owner loads panel.css and owns app state. Examples in team/samples/ are design fixtures only, including partial source arrays. Do not import them into production. npm test includes tests/*.test.ts. For other paths run their specific commands.
