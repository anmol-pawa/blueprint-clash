(globalThis.TURBOPACK||(globalThis.TURBOPACK=[])).push(["object"==typeof document?document.currentScript:void 0,(()=>{"use strict";return[53668,a=>{var b=a.i(43476),c=a.i(47465),d=a.i(811);let e=`#pragma once
class Counter {
 public:
  virtual ~Counter() = default;
  virtual int next() = 0;
};
Counter* make_counter();
`,f=`#include "api.h"

// Implement Counter and make_counter() here. Add more files with the + button.
Counter* make_counter() { return nullptr; }
`,g=`#define BP_TEST_MAIN
#include "bp_test.h"
#include "api.h"
#include <memory>
TEST(Counter, counts) {
  std::unique_ptr<Counter> c(make_counter());
  ASSERT_TRUE(c != nullptr);
  EXPECT_EQ(c->next(), 1);
  EXPECT_EQ(c->next(), 2);
}
TEST(Counter, independent) {
  std::unique_ptr<Counter> a(make_counter()), b(make_counter());
  ASSERT_TRUE(a != nullptr && b != nullptr);
  a->next();
  EXPECT_EQ(b->next(), 1);
}
`;a.s(["default",0,function(){return(0,b.jsxs)("main",{className:"mx-auto w-full min-w-0 max-w-5xl space-y-3 p-4",children:[(0,b.jsx)("h1",{className:"text-xl font-bold",children:"/dev/editor"}),(0,b.jsx)(c.f,{id:"dev-editor-counter",provided:[{path:"api.h",content:e,readOnly:!0}],starter:[{path:"impl.cpp",content:f}],runExtras:[{path:"tests.cpp",content:g,readOnly:!0}],submitExtras:[{path:"tests.cpp",content:g,readOnly:!0}],judge:a=>(0,d.f)(a,3e3)})]})}])},811,a=>{function b(a){let b,c=[],d=null;for(let b of a.split(/\r?\n/)){let a;if(b.startsWith('{"t":"')){try{a=JSON.parse(b)}catch{continue}"begin"===a.t?d=a:"result"===a.t&&(c.push({suite:a.suite,name:a.name,status:a.status,ms:a.ms,failures:a.failures}),d=null)}}d&&(b=`${d.suite}.${d.name}`,c.push({suite:d.suite,name:d.name,status:"crash",ms:0,failures:[]}));let e=c.filter(a=>"pass"===a.status).length;return{tests:c,passed:e,failed:c.length-e,crashed:b}}let c="/blueprint-clash",d=null,e=null;a.s(["f",0,async function(f,g=1e4){var h,i,j;let k,l,m=await (h=await (e??=fetch(`${c}/clang/bp_test.h`).then(a=>{if(!a.ok)throw Error(`bp_test.h: HTTP ${a.status}`);return a.text()})),k=d??=a.r(29071)(Worker),new Promise((a,b)=>{k.onmessage=b=>a(b.data),k.onerror=a=>{d=null,b(Error(a.message||"compiler worker crashed"))},k.postMessage({base:location.origin+c,req:{files:f,header:h}})})),n=b("");if(!m.ok){if("fatal"in m)throw Error(`Toolchain failure: ${m.fatal}`);return{verdict:"compile_error",diagnostics:m.diagnostics,summary:n,stdout:"",timings:{compileMs:m.compileMs,runMs:0}}}let o=await (i=m.wasm,l=a.r(91026)(Worker),new Promise(a=>{let b=setTimeout(()=>(l.terminate(),a("timeout")),g);l.onmessage=c=>(clearTimeout(b),l.terminate(),a(c.data)),l.onerror=()=>(clearTimeout(b),l.terminate(),a({exitCode:null,stdout:"",stderr:"",runMs:0,trap:"worker error"})),l.postMessage(i,[i.buffer])})),p="timeout"===o,q=p?"":o.stdout,r=b(q),s=p?null:o.exitCode;return{verdict:(j={compileOk:!0,timedOut:p,exitCode:s,summary:r}).compileOk?j.timedOut?"time_limit":j.summary.crashed||0===j.summary.tests.length&&0!==j.exitCode?"runtime_error":0===j.summary.failed&&j.summary.tests.length>0?"accepted":"wrong_behaviour":"compile_error",diagnostics:m.diagnostics,summary:r,stdout:q,timings:{compileMs:m.compileMs,runMs:p?g:o.runMs}}}],811)},55954,a=>{let b=/^(?:[A-Za-z0-9_-]+\/)?[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_]+)?$/,c=/\.(cpp|cc|cxx)$/,d=/\.(h|hpp|hh)$/;a.s(["H",0,function(a){return a.filter(a=>{var b;return b=a.path,c.test(b)}).map(a=>a.path).sort()},"e",0,function(a){return a.includes("..")||a.startsWith("/")?"Paths cannot escape the project.":b.test(a)?c.test(a)||d.test(a)?null:"Only .h, .hpp, .cpp and .cc files are allowed.":"Use letters, digits, _ and - (one folder deep at most)."}])},41630,a=>{let b={totalMinutes:90,budgets:{clarify:5,design:10,code:45,storm1:10,storm2:10,review:10},storms:2,questions:5,maxProbes:2,hints:!1},c=Object.keys(b.budgets);a.s(["Q",0,function(){let a=0,d={};for(let e of c)a+=b.budgets[e],d[e]=a;return d},"Y",0,b,"g",0,function(a){return 0===a.total?"No hidden tests ran (does it compile?)":a.passed===a.total?`All ${a.total} hidden tests pass`:`${a.passed} of ${a.total} hidden tests pass`},"q",0,c])},10914,a=>{a.s(["f",0,function(b,c){return(d,e)=>(function(b,c,d,e){let f="SharedWorker"===b.name,g=a.b,h=[d.map(b=>a.h("string"==typeof b?b:b.path,g)).reverse(),a.X,g],i=["NEXT_DEPLOYMENT_ID","NEXT_CLIENT_ASSET_SUFFIX"];for(let a=0;a<i.length;a++)h.push(globalThis[i[a]]);let j=new URL(a.h(c,g),location.origin),k=JSON.stringify(h);return f?j.searchParams.set("params",k):j.hash="#params="+encodeURIComponent(k),new b(j,e?{...e,type:void 0}:void 0)})(d,b,c,e)}])}]})(),29071,a=>{a.v(a.r(10914).f("static/chunks/turbopack-worker-1hrsqshz0gfey.js",["static/chunks/11fodkj7yk4ja.js","static/chunks/turbopack-1l1yzwduh12ib.js","static/chunks/turbopack-0oh5c9eajleyz.js"]))},91026,a=>{a.v(a.r(10914).f("static/chunks/turbopack-worker-1hrsqshz0gfey.js",["static/chunks/0oi1h45wpqqda.js","static/chunks/turbopack-3qs7qulyqzwys.js","static/chunks/turbopack-0oh5c9eajleyz.js"]))}]);