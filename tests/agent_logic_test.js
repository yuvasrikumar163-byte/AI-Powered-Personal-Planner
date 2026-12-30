const assert=require("node:assert/strict");
const {validActions,applyToState,warnings}=require("../public/agent.js");
const refs=new Map([["T1",{id:"a",key:"a|2027-01-04",title:"Job applications",date:"2027-01-04",time:"08:00",duration:120}],
["T2",{id:"b",key:"b|2027-01-04",title:"Research",date:"2027-01-04",time:"13:00",duration:60,fixed:true}]]);
const snap={days:["2027-01-04","2027-01-05","2027-01-06"],refs};
const raw=[{op:"add",title:"Study SQL",date:"2027-01-04",time:"13:30",duration:60,priority:"medium",category:"Learning"},
{op:"move",ref:"T1",date:"2027-01-05",time:"10:00"},{op:"complete",ref:"T2"}];
const actions=validActions(raw,snap);
assert.ok(warnings(actions,refs).some(w=>w.includes("overlaps")));
const state={tasks:[{id:"a"},{id:"b"}],overrides:{}};
applyToState(state,actions,refs,()=>"generated");
assert.equal(state.tasks[2].repeat,"none");
assert.equal(state.tasks[2].reminder,10);
assert.equal(state.overrides["a|2027-01-04"].date,"2027-01-05");
assert.equal(state.overrides["a|2027-01-04"].time,"10:00");
assert.equal(state.overrides["b|2027-01-04"].done,true);
assert.equal(state.tasks[0].id,"a");
assert.throws(()=>validActions([{op:"deleteSeries",ref:"T1"}],snap));
assert.throws(()=>validActions([{op:"move",ref:"T1",date:"2027-01-10",time:"10:00"}],snap));
assert.throws(()=>validActions([{op:"skip",ref:"unknown"}],snap));
assert.throws(()=>validActions([{op:"skip",ref:"T1"},{op:"complete",ref:"T1"}],snap));
assert.ok(warnings([{op:"skip",ref:"T2"}],refs).some(w=>w.includes("Fixed commitment")));
console.log("Passed: proposal validation, overlap/fixed warnings, adding one-time tasks, moving one occurrence and completion.");
