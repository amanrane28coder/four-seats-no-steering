'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const dataDir = process.env.DATA_DIR || '/data';
const dataFile = path.join(dataDir, 'state.json');
const empty = () => ({format:'exposure-stage-1',teams:[],deployments:[],tokens:{feed:null,scanner:null,ops:null,team:{}},heldTokens:[],releases:[],advisories:[],scans:{},changes:{},plans:[],exposures:[],highestDay:0,idempotency:{}});
let state;
try { state = JSON.parse(fs.readFileSync(dataFile,'utf8')); } catch { state = empty(); }
function persist(s=state) {
  fs.mkdirSync(dataDir,{recursive:true});
  const tmp=dataFile+'.tmp'; fs.writeFileSync(tmp,JSON.stringify(s)); const fd=fs.openSync(tmp,'r');fs.fsyncSync(fd);fs.closeSync(fd);fs.renameSync(tmp,dataFile);const dir=fs.openSync(dataDir,'r');fs.fsyncSync(dir);fs.closeSync(dir);
}
const fail=(status,code,message)=>({status,body:{error:{code,message}}});
const ok=(status,body)=>({status,body});
const ID=/^[A-Za-z0-9_.:-]{1,64}$/; const PKG=/^[a-z0-9][a-z0-9-]{0,63}$/;
const has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
function obj(v){return !!v&&typeof v==='object'&&!Array.isArray(v)}
function exact(o,keys){return obj(o)&&Object.keys(o).every(k=>keys.includes(k))&&keys.every(k=>has(o,k))}
function integer(x,min,max){return Number.isSafeInteger(x)&&x>=min&&x<=max}
function version(v){if(typeof v!=='string'||! /^(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$/.test(v))return null;return v.split('.').map(Number)}
function cmp(a,b){for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]-b[i];return 0}
function pkgName(s){return typeof s==='string'&&PKG.test(s)} function id(s){return typeof s==='string'&&ID.test(s)}
function val(msg='Invalid request body'){return fail(422,'validation_failed',msg)}
function findDep(id){return state.deployments.find(x=>x.deployment_id===id)}
function findAdv(id){return state.advisories.find(x=>x.advisory_id===id)}
function released(pkg,v){return state.releases.some(x=>x.package===pkg&&x.version===v)}
function inRange(v,r){const x=version(v);return (!r.introduced||cmp(x,version(r.introduced))>=0)&&(!r.fixed||cmp(x,version(r.fixed))<0)}
function isExposed(pkg,v,a){return pkg===a.package&&a.ranges.some(r=>inRange(v,r))}
function severityDays(n){return n>=90?7:n>=70?30:n>=40?90:180}
function currentCriticality(d,day){let c=d.criticality; for(const x of state.changes[d.deployment_id]||[])if(x.day<=day&&has(x,'criticality'))c=x.criticality;return c}
function currentWindows(d,day){let w=d.windows; for(const x of state.changes[d.deployment_id]||[])if(x.day<=day&&has(x,'windows'))w=x.windows;return w}
function openExposure(deployment,advisory,versionNow,day){
  const old=state.exposures.find(e=>e.deployment_id===deployment.deployment_id&&e.advisory_id===advisory.advisory_id&&e.closed_day===null);
  if(old&&isExposed(advisory.package,versionNow,advisory)) { old.version=versionNow; return; }
  if(old)old.closed_day=day;
  if(versionNow&&isExposed(advisory.package,versionNow,advisory)) state.exposures.push({deployment_id:deployment.deployment_id,advisory_id:advisory.advisory_id,package:advisory.package,version:versionNow,opened_day:day,fix_by:day+severityDays(advisory.severity),closed_day:null});
}
function updateExposures(dep,day){
  const scan=state.scans[dep.deployment_id]; const packages=scan?scan.packages:[];
  for(const a of state.advisories){const p=packages.find(x=>x.package===a.package);openExposure(dep,a,p?.version,day);}
}
function packagesAt(dep,day=Number.MAX_SAFE_INTEGER){let scan=state.scans[dep.deployment_id];if(!scan)return [];let items=scan.packages; for(const c of state.changes[dep.deployment_id]||[])if(c.day<=day&&c.packages)items=c.packages;return items}
function depOut(d){const changes=state.changes[d.deployment_id]||[];let crit=d.criticality,wins=d.windows;for(const c of changes){if(has(c,'criticality'))crit=c.criticality;if(has(c,'windows'))wins=c.windows;}const scan=state.scans[d.deployment_id];return {deployment_id:d.deployment_id,team_id:d.team_id,criticality:crit,windows:wins,packages:packagesAt(d).slice().sort((a,b)=>a.package<b.package?-1:a.package>b.package?1:0),last_scan_day:scan?.day??null}}
function advOut(a){return {advisory_id:a.advisory_id,package:a.package,ranges:a.ranges,severity:a.severity,likelihood:a.likelihood,published_day:a.published_day,exploited_day:a.exploited_day}}
function expOut(e){const a=findAdv(e.advisory_id);return {deployment_id:e.deployment_id,advisory_id:e.advisory_id,package:e.package,version:e.version,opened_day:e.opened_day,fix_by:e.fix_by,exploited:a.exploited_day!==null,overdue:state.highestDay>e.fix_by}}
function tokenCaller(req){const h=req.headers.authorization;if(typeof h!=='string'||!h.startsWith('Bearer '))return null;const t=h.slice(7);if(state.tokens.feed===t)return {role:'feed',key:'feed'};if(state.tokens.scanner===t)return {role:'scanner',key:'scanner'};if(state.tokens.ops===t)return {role:'ops',key:'ops'};for(const [team_id,token] of Object.entries(state.tokens.team))if(token===t)return {role:'team',team_id,key:'team:'+team_id};return null}
function stale(day){return day<state.highestDay?fail(409,'stale_time','Request day is earlier than the highest accepted day'):null}
function dayOk(b){return integer(b.day,0,Number.MAX_SAFE_INTEGER)}
function bodySchema(req,bytes){return new Promise(resolve=>{let data='';req.on('data',d=>{data+=d;if(data.length>2e6){resolve({error:val('Body too large')});req.destroy();}});req.on('end',()=>{if(!data){resolve({value:{}});return}try{const x=JSON.parse(data);resolve(obj(x)?{value:x}:{error:val()})}catch{resolve({error:val()})}});});}
function responseJson(res,r){res.statusCode=r.status;if(r.status!==204){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(r.body));}else res.end();}
function pathError(){return fail(404,'not_found','Not found')}
function validateRanges(rs){return Array.isArray(rs)&&rs.length>=1&&rs.length<=10&&rs.every(r=>exact(r,['introduced','fixed'])&&(r.introduced===null||version(r.introduced))&&(r.fixed===null||version(r.fixed))&&(!r.introduced||!r.fixed||cmp(version(r.introduced),version(r.fixed))<0))}
function windows(w){return Array.isArray(w)&&w.length>=1&&w.every((n,i)=>integer(n,0,6)&&w.indexOf(n)===i)}
function getToken(req){return tokenCaller(req)}
function reset(b){
 if(!exact(b,['teams','deployments','feed_token','scanner_token','ops_token'])||!Array.isArray(b.teams)||!Array.isArray(b.deployments)||![b.feed_token,b.scanner_token,b.ops_token].every(x=>typeof x==='string'&&x.length>0))return val();
 const teams=[];const allTokens=[b.feed_token,b.scanner_token,b.ops_token];if(new Set(allTokens).size!==3)return val();
 for(const t of b.teams){if(!exact(t,['team_id','token'])||!id(t.team_id)||typeof t.token!=='string'||!t.token||teams.some(x=>x.team_id===t.team_id)||allTokens.includes(t.token)||teams.some(x=>x.token===t.token))return val();teams.push({...t});allTokens.push(t.token)}
 const deps=[];for(const d of b.deployments){if(!exact(d,['deployment_id','team_id','criticality','windows'])||!id(d.deployment_id)||!teams.some(t=>t.team_id===d.team_id)||!integer(d.criticality,1,5)||!windows(d.windows)||deps.some(x=>x.deployment_id===d.deployment_id))return val();deps.push({...d,windows:[...d.windows]})}
 state={...empty(),teams,deployments:deps,tokens:{feed:b.feed_token,scanner:b.scanner_token,ops:b.ops_token,team:Object.fromEntries(teams.map(t=>[t.team_id,t.token]))},heldTokens:allTokens};persist();return ok(204,null);
}
function authz(req,caller,needed){if(!caller)return fail(401,'unauthenticated','A valid bearer token is required');if(!needed.includes(caller.role))return fail(403,'forbidden','Caller is not allowed to perform this operation');return null}
function owned(dep,caller){return caller.role==='ops'||(caller.role==='team'&&caller.team_id===dep.team_id)}
function authorizeRoute(method,p,caller){const route=p.split('?')[0];let needs=[];if(route==='/tokens'||route==='/summary'||route==='/plans'&&method==='POST'||route.startsWith('/advisories/')&&method==='GET')needs=['ops'];else if(route==='/releases'||route==='/advisories'||route.endsWith('/exploited'))needs=['feed'];else if(route.endsWith('/scans'))needs=['scanner'];else if(route.endsWith('/changes'))needs=['ops'];else if(route==='/exposures')needs=['ops','team'];else if(/^\/deployments\/[^/]+$/.test(route))needs=['ops','team'];else return null;return authz(null,caller,needs)}
function preflight(method,url,req){const p=new URL(url,'http://local').pathname;if(p==='/health'||p.startsWith('/_test/'))return null;const caller=getToken(req);if(!caller)return fail(401,'unauthenticated','A valid bearer token is required');const denied=authorizeRoute(method,p,caller);if(denied)return denied;let m;if((m=p.match(/^\/advisories\/([^/]+)\/(?:exploited)$/))){if(!id(m[1])||!findAdv(m[1]))return pathError()}else if((m=p.match(/^\/advisories\/([^/]+)$/))&&method==='GET'){if(!id(m[1])||!findAdv(m[1]))return pathError()}else if((m=p.match(/^\/deployments\/([^/]+)(?:\/(?:scans|changes))?$/))){const d=id(m[1])&&findDep(m[1]);if(!d||p.endsWith('/changes')&&caller.role!=='ops'||p==='/deployments/'+m[1]&&!owned(d,caller))return pathError()}return null}
function idempotent(req,caller,route,b,perform){const key=req.headers['idempotency-key'];if(typeof key!=='string'||key.length<1||key.length>200)return val('Idempotency-Key is required and must be 1 to 200 characters');const k=caller.key+'|'+key, body=JSON.stringify(b), old=state.idempotency[k];if(old){if(old.path!==route||old.body!==body)return fail(409,'idempotency_key_reuse','Idempotency key was used for a different request');return old.response;}const r=perform();state.idempotency[k]={path:route,body,response:r};persist();return r}
function acceptDay(d){state.highestDay=Math.max(state.highestDay,d)}
function validateRequestBody(method,p,b){
 if(method!=='POST')return null;
 if(p==='/tokens')return obj(b)&&Object.keys(b).every(k=>['role','feed','scanner','team_id','token','day'].includes(k))&&has(b,'day')&&dayOk(b)&&typeof b.token==='string'&&!!b.token&&[typeof b.role==='string'&&b.role.length>0,b.feed===true,b.scanner===true,typeof b.team_id==='string'].filter(Boolean).length===1&&(!has(b,'feed')||b.feed===true)&&(!has(b,'scanner')||b.scanner===true)&&(!has(b,'role')||['feed','scanner'].includes(b.role))?null:val();
 if(p==='/releases')return exact(b,['package','version','day'])&&pkgName(b.package)&&version(b.version)&&dayOk(b)?null:val();
 if(p==='/advisories')return exact(b,['advisory_id','package','ranges','severity','likelihood','day'])&&id(b.advisory_id)&&pkgName(b.package)&&validateRanges(b.ranges)&&integer(b.severity,0,100)&&integer(b.likelihood,0,1000)&&dayOk(b)?null:val();
 let m=p.match(/^\/advisories\/([^/]+)\/exploited$/);if(m)return exact(b,['day'])&&dayOk(b)?null:val();
 m=p.match(/^\/deployments\/[^/]+\/scans$/);if(m)return exact(b,['day','packages'])&&dayOk(b)&&Array.isArray(b.packages)&&b.packages.every(x=>exact(x,['package','version'])&&pkgName(x.package)&&version(x.version))&&new Set(b.packages.map(x=>x.package)).size===b.packages.length?null:val();
 m=p.match(/^\/deployments\/[^/]+\/changes$/);if(m)return obj(b)&&dayOk(b)&&Object.keys(b).every(k=>['day','criticality','windows'].includes(k))&&(has(b,'criticality')||has(b,'windows'))&&(!has(b,'criticality')||integer(b.criticality,1,5))&&(!has(b,'windows')||windows(b.windows))?null:val();
 if(p==='/plans')return exact(b,['day','slots'])&&dayOk(b)&&integer(b.slots,0,1000)?null:val();
 return null;
}
function validExport(s){
 if(!exact(s,['format','teams','deployments','tokens','heldTokens','releases','advisories','scans','changes','plans','exposures','highestDay','idempotency'])||s.format!=='exposure-stage-1'||!Array.isArray(s.teams)||!Array.isArray(s.deployments)||!obj(s.tokens)||!Array.isArray(s.heldTokens)||!Array.isArray(s.releases)||!Array.isArray(s.advisories)||!obj(s.scans)||!obj(s.changes)||!Array.isArray(s.plans)||!Array.isArray(s.exposures)||!integer(s.highestDay,0,Number.MAX_SAFE_INTEGER)||!obj(s.idempotency))return false;
 if(!exact(s.tokens,['feed','scanner','ops','team'])||!obj(s.tokens.team)||![s.tokens.feed,s.tokens.scanner,s.tokens.ops].every(x=>typeof x==='string'&&x.length>0)||!s.teams.every(t=>exact(t,['team_id','token'])&&id(t.team_id)&&typeof t.token==='string'&&t.token.length>0)||!s.deployments.every(d=>exact(d,['deployment_id','team_id','criticality','windows'])&&id(d.deployment_id)&&s.teams.some(t=>t.team_id===d.team_id)&&integer(d.criticality,1,5)&&windows(d.windows)))return false;
 if(!s.releases.every(r=>exact(r,['package','version','day'])&&pkgName(r.package)&&version(r.version)&&integer(r.day,0,Number.MAX_SAFE_INTEGER))||!s.advisories.every(a=>exact(a,['advisory_id','package','ranges','severity','likelihood','published_day','exploited_day'])&&id(a.advisory_id)&&pkgName(a.package)&&validateRanges(a.ranges)&&integer(a.severity,0,100)&&integer(a.likelihood,0,1000)&&integer(a.published_day,0,Number.MAX_SAFE_INTEGER)&&(a.exploited_day===null||integer(a.exploited_day,0,Number.MAX_SAFE_INTEGER))))return false;
 return true;
}
function processRequest(method,url,req,b){const u=new URL(url,'http://local');const p=u.pathname;
 if(method==='GET'&&p==='/health')return ok(200,{status:'ok'});
 if(p==='/_test/reset'&&method==='POST')return reset(b);
 if(p==='/_test/export'&&method==='GET')return ok(200,{state});
 if(p==='/_test/import'&&method==='POST'){
  if(!exact(b,['state'])||!validExport(b.state))return val('Invalid export document');
  const candidate=b.state,backup=state;try{state=candidate;persist();return ok(204,null)}catch{state=backup;return val('Invalid export document')}
 }
 const caller=getToken(req);if(!caller)return fail(401,'unauthenticated','A valid bearer token is required');
 let needed=authorizeRoute(method,p,caller);if(needed)return needed;
 const invalid=validateRequestBody(method,p,b);if(invalid)return invalid;
 if(method==='POST'&&p==='/tokens')return idempotent(req,caller,p,b,()=>{
  if(!obj(b)||Object.keys(b).some(k=>!['role','feed','scanner','team_id','token','day'].includes(k))||!has(b,'day')||!dayOk(b)||typeof b.token!=='string'||!b.token)return val();
  const targets=[typeof b.role==='string'&&b.role.length>0, b.feed===true, b.scanner===true, typeof b.team_id==='string'].filter(Boolean).length;
  const role=b.team_id?'team':b.feed?'feed':b.scanner?'scanner':b.role;const st=stale(b.day);if(st)return st;if(b.team_id!==undefined&&!state.teams.some(t=>t.team_id===b.team_id))return pathError();if(state.heldTokens.includes(b.token))return fail(409,'token_taken','Token has already been held');
  if(role==='team')state.tokens.team[b.team_id]=b.token;else state.tokens[role]=b.token;state.heldTokens.push(b.token);acceptDay(b.day);return ok(200,{token:{...(role==='team'?{team_id:b.team_id}:{role}),day:b.day}})
 });
 if(method==='POST'&&p==='/releases')return idempotent(req,caller,p,b,()=>{
  if(!exact(b,['package','version','day'])||!pkgName(b.package)||!version(b.version)||!dayOk(b))return val();const st=stale(b.day);if(st)return st;if(released(b.package,b.version))return fail(409,'already_released','Release already exists');state.releases.push({package:b.package,version:b.version,day:b.day});acceptDay(b.day);return ok(201,{release:{package:b.package,version:b.version,day:b.day}})
 });
 if(method==='POST'&&p==='/advisories')return idempotent(req,caller,p,b,()=>{
  if(!exact(b,['advisory_id','package','ranges','severity','likelihood','day'])||!id(b.advisory_id)||!pkgName(b.package)||!validateRanges(b.ranges)||!integer(b.severity,0,100)||!integer(b.likelihood,0,1000)||!dayOk(b))return val();const st=stale(b.day);if(st)return st;if(findAdv(b.advisory_id))return fail(409,'already_exists','Advisory already exists');const a={advisory_id:b.advisory_id,package:b.package,ranges:b.ranges,severity:b.severity,likelihood:b.likelihood,published_day:b.day,exploited_day:null};state.advisories.push(a);for(const d of state.deployments)updateExposures(d,b.day);acceptDay(b.day);return ok(201,{advisory:advOut(a)})
 });
 let m=p.match(/^\/advisories\/([^/]+)\/exploited$/);if(method==='POST'&&m)return idempotent(req,caller,p,b,()=>{
  if(!id(b.day===undefined?'':m[1])||!exact(b,['day'])||!dayOk(b))return val();const a=findAdv(m[1]);if(!a)return pathError();const st=stale(b.day);if(st)return st;if(a.exploited_day!==null)return fail(409,'already_exploited','Advisory is already exploited');a.exploited_day=b.day;acceptDay(b.day);return ok(200,{advisory:advOut(a)})
 });
 m=p.match(/^\/advisories\/([^/]+)$/);if(method==='GET'&&m){if(!id(m[1]))return pathError();const a=findAdv(m[1]);return a?ok(200,{advisory:advOut(a)}):pathError()}
 m=p.match(/^\/deployments\/([^/]+)\/scans$/);if(method==='POST'&&m)return idempotent(req,caller,p,b,()=>{
  const d=findDep(m[1]);if(!d)return pathError();if(!exact(b,['day','packages'])||!dayOk(b)||!Array.isArray(b.packages)||b.packages.some(x=>!exact(x,['package','version'])||!pkgName(x.package)||!version(x.version))||new Set(b.packages.map(x=>x.package)).size!==b.packages.length)return val();const st=stale(b.day);if(st)return st;if(b.packages.some(x=>!released(x.package,x.version)))return fail(409,'unknown_release','Package version has not been released');state.scans[d.deployment_id]={day:b.day,packages:b.packages};updateExposures(d,b.day);acceptDay(b.day);return ok(200,{deployment:depOut(d)})
 });
 m=p.match(/^\/deployments\/([^/]+)\/changes$/);if(method==='POST'&&m)return idempotent(req,caller,p,b,()=>{
  const d=findDep(m[1]);if(!d)return pathError();if(!obj(b)||!dayOk(b)||Object.keys(b).some(k=>!['day','criticality','windows'].includes(k))||(!has(b,'criticality')&&!has(b,'windows'))||(has(b,'criticality')&&!integer(b.criticality,1,5))||(has(b,'windows')&&!windows(b.windows)))return val();const st=stale(b.day);if(st)return st;(state.changes[d.deployment_id]||=[]).push({...b});acceptDay(b.day);return ok(200,{deployment:depOut(d)})
 });
 m=p.match(/^\/deployments\/([^/]+)$/);if(method==='GET'&&m){const d=findDep(m[1]);if(!d||!owned(d,caller))return pathError();return ok(200,{deployment:depOut(d)})}
 if(method==='GET'&&p==='/exposures'){
  let depId=u.searchParams.get('deployment_id'),limitS=u.searchParams.get('limit')||'100',after=u.searchParams.get('after');const limit=Number(limitS);if(!integer(limit,1,500)||after!==null&&!new RegExp('^'+ID.source.slice(1,-1)+'/'+ID.source.slice(1,-1)+'$').test(after))return val('Invalid pagination parameters');if(depId){const d=findDep(depId);if(!d||!owned(d,caller))return pathError()}
  const cmpText=(a,b)=>a<b?-1:a>b?1:0;let es=state.exposures.filter(e=>e.closed_day===null&&(!depId||e.deployment_id===depId)&&(caller.role==='ops'||findDep(e.deployment_id)?.team_id===caller.team_id)).sort((a,b)=>cmpText(a.deployment_id,b.deployment_id)||cmpText(a.advisory_id,b.advisory_id));if(after){const [d,a]=after.split('/');es=es.filter(e=>cmpText(e.deployment_id,d)>0||e.deployment_id===d&&cmpText(e.advisory_id,a)>0)}const page=es.slice(0,limit);return ok(200,{exposures:page.map(expOut),has_more:es.length>limit})
 }
 if(method==='POST'&&p==='/plans')return idempotent(req,caller,p,b,()=>{
  if(!exact(b,['day','slots'])||!dayOk(b)||!integer(b.slots,0,1000))return val();const st=stale(b.day);if(st)return st;if(state.plans.some(x=>x.day===b.day))return fail(409,'already_planned','A plan already exists for this day');
  const candidates=[];for(const e of state.exposures.filter(x=>x.closed_day===null)){const d=findDep(e.deployment_id),a=findAdv(e.advisory_id);if(!d||!a||!currentWindows(d,b.day).includes(b.day%7))continue;const run=packagesAt(d).find(x=>x.package===e.package);if(!run)continue;const fixes=state.releases.filter(r=>r.package===e.package&&cmp(version(r.version),version(run.version))>0&&!isExposed(e.package,r.version,a)).sort((x,y)=>cmp(version(x.version),version(y.version)));if(fixes.length){const weight=currentCriticality(d,b.day)*a.severity*(a.exploited_day!==null&&a.exploited_day<=b.day?10:1)*(b.day>e.fix_by?5:1);candidates.push({e,d,a,fix:fixes[0],weight})}}
  candidates.sort((x,y)=>y.weight-x.weight||(x.e.deployment_id<y.e.deployment_id?-1:x.e.deployment_id>y.e.deployment_id?1:0)||(x.e.advisory_id<y.e.advisory_id?-1:x.e.advisory_id>y.e.advisory_id?1:0));const upgrades=[],selected=new Set();if(b.slots>0)for(const c of candidates){const k=c.e.deployment_id+'|'+c.e.package;if(selected.has(k))continue;upgrades.push({deployment_id:c.e.deployment_id,package:c.e.package,version:c.fix.version});selected.add(k);if(upgrades.length>=b.slots)break}const plan={day:b.day,slots:b.slots,upgrades};state.plans.push(plan);acceptDay(b.day);return ok(201,{plan})
 });
 if(method==='GET'&&p==='/summary'&&caller.role==='ops'){const es=state.exposures.filter(e=>e.closed_day===null),day=state.highestDay;let risk=0;for(const e of es){const a=findAdv(e.advisory_id),d=findDep(e.deployment_id);risk+=currentCriticality(d,day)*a.severity*(a.exploited_day!==null&&a.exploited_day<=day?10:1)*(day>e.fix_by?5:1)}return ok(200,{day,open_exposures:es.length,overdue:es.filter(e=>day>e.fix_by).length,exploited_open:es.filter(e=>findAdv(e.advisory_id).exploited_day!==null).length,risk})}
 return pathError();
}
const server=http.createServer(async(req,res)=>{try{const before=preflight(req.method,req.url,req);if(before){responseJson(res,before);return}const b=await bodySchema(req);if(b.error){responseJson(res,b.error);return}const r=processRequest(req.method,req.url,req,b.value);if(r.status===200||r.status===201)persist();responseJson(res,r)}catch(e){responseJson(res,fail(500,'internal_error','Internal server error'))}});
server.listen(Number(process.env.PORT||3000),'0.0.0.0');
