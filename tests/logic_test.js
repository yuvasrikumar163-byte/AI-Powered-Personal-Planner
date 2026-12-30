// Run with Node.js (optional, not required by the planner itself).
const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname,"../public/app.js"),"utf8").replace(/\ninit\(\);\s*$/,"\n");
const stubs = {console,Date,Math,structuredClone,crypto:require("node:crypto").webcrypto,
  document:{querySelector:()=>({addEventListener(){}}),addEventListener(){}},
  localStorage:{getItem(){return null},setItem(){}},setTimeout,clearTimeout};
const context=vm.createContext(stubs);
vm.runInContext(source,context);
const run=code=>vm.runInContext(code,context);
run(`S={tasks:[],overrides:{},jobs:[],studies:[],projects:[],focus:[],
settings:{name:"Planner User",goal:100,baseline:10,graduation:"2030-06-01",weekend:true,seeded:false,focusMinutes:25,breakMinutes:5}};seed(S)`);
assert.equal(run("S.tasks.length"),10);
run(`S.tasks=[{id:"test",title:"<Test>",date:"2026-12-28",time:"09:00",duration:60,category:"Career",priority:"high",repeat:"daily",fixed:false,light:true,reminder:10,notes:""}];S.overrides={}`);
assert.equal(run('occurrences("2026-12-29").length'),1);
assert.equal(run('occurrences("2027-01-02").length'),0);
run('S.settings.weekend=false');
assert.equal(run('occurrences("2027-01-02").length'),1);
run('S.overrides["test|2026-12-29"]={done:true}');
assert.equal(run('occurrences("2026-12-29")[0].done'),true);
assert.equal(run('occurrences("2026-12-30")[0].done'),false);
run('S.overrides["test|2026-12-30"]={date:"2026-12-31",time:"12:00"}');
assert.equal(run('occurrences("2026-12-30").length'),0);
assert.equal(run('occurrences("2026-12-31").length'),2);
assert.equal(run('occurrences("2026-12-31")[1].time'),"12:00");
run('S.overrides["test|2027-01-01"]={skipped:true}');
assert.equal(run('occurrences("2027-01-01").length'),0);
assert.ok(run('taskList(occurrences("2026-12-31"))').includes("&lt;Test&gt;"));
run('S.jobs=[{id:"j",date:"2026-12-31",count:3,company:"Example",role:"Role",status:"Applied"}]');
assert.equal(run("totalJobs()"),13);
assert.equal(run('jobRange("2026-12-25","2026-12-31")'),3);
run('S.tasks[0].date="2027-01-04"; S.tasks[0].time="12:00"; S.overrides={};buildRecommendations("2027-01-04")');
assert.equal(run('recommendations.length'),1);
assert.notEqual(run('recommendations[0].time'),"12:00");
assert.ok(run('minutes(recommendations[0].time)+60<=720 || minutes(recommendations[0].time)>=780'));
run('selected="2027-01-04";assistantDate=selected');
for(const view of ["dashboard","planner","calendar","pending","jobs","study","projects","focus","analytics","assistant","settings"]) {
  assert.ok(run(view+"()").includes("<h1>"),view);
}
console.log("Passed: recurrence, weekend mode, per-occurrence completion, moved/skipped tasks, escaping, job totals, optimizer and all 11 page render functions.");
