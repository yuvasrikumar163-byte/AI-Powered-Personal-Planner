"use strict";
const $ = s => document.querySelector(s);
const esc = x => String(x ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const uid = () => crypto.randomUUID();
const iso = d => [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
const dateOf = s => new Date(s+"T12:00:00");
const addDays = (s,n) => {const d=dateOf(s); d.setDate(d.getDate()+n);return iso(d)};
const today = () => iso(new Date());
const weekend = s => [0,6].includes(dateOf(s).getDay());
const fmt = (s,opts={month:"short",day:"numeric",year:"numeric"})=>dateOf(s).toLocaleDateString("en-US",opts);
const timeLabel = s=> {const [h,m]=s.split(":").map(Number);return `${h%12||12}:${String(m).padStart(2,"0")} ${h>=12?"PM":"AM"}`};
const minutes = s => {const [h,m]=s.split(":").map(Number);return h*60+m};
const slot = n => String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
const nfmt = n=>Number(n).toLocaleString("en-US");
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
const pct=(a,b)=>b?Math.round(a/b*100):0;
const range=(a,b,max=1000)=>{let r=[];for(let d=a;d<=b&&r.length<max;d=addDays(d,1))r.push(d);return r};
const weekStart=d=>addDays(d,-((dateOf(d).getDay()+6)%7));
const monthStart=d=>d.slice(0,7)+"-01";
const monthMove=(d,n)=>{let x=dateOf(monthStart(d));x.setMonth(x.getMonth()+n);return iso(x)};
const counts=xs=>({total:xs.length,done:xs.filter(x=>x.done).length});
const navs=[["dashboard","⌂","Overview"],["planner","☑","Daily planner"],["calendar","▦","Calendar"],["pending","◷","Pending tasks"],["jobs","▣","Job applications"],["study","▤","Study tracker"],["projects","◇","Projects"],["focus","◉","Focus timer"],["analytics","▥","Progress analytics"],["assistant","✳","Smart assistant"]];
let S,revision,view="dashboard",selected=today(),calMode="month",filter="all",search="",analyticsMode="week",busy=false,modalSave=null,aiResult="",recommendations=[],recommendationNotes=[],assistantDate=today();
let lastReminderDate=today();
let timer={mode:"focus",remaining:1500,end:null,running:false,started:null,planned:25};
try {const t=JSON.parse(localStorage.getItem("mylife-timer"));if(t&&Number.isFinite(t.remaining))timer=t;}catch{}
const notifyStore=()=>{try{return JSON.parse(localStorage.getItem("mylife-reminders")||"{}")}catch{return {}}};
let notified=notifyStore();

function toast(message){
  const d=document.createElement("div");d.className="toast";
  const span=document.createElement("span");span.textContent=message;
  const b=document.createElement("button");b.textContent="×";b.setAttribute("aria-label","Dismiss");b.onclick=()=>d.remove();
  d.append(span,b);$("#toasts").append(d);setTimeout(()=>d.remove(),9000);
}
async function api(path, body){
  const r=await fetch(path,body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const d=await r.json();if(!r.ok)throw Error(d.error||"Request failed");return d;
}
async function mutate(fn, message="Saved"){
  if(busy){toast("Saving… please try again in a moment.");return false}
  busy=true;
  try{
    const next=structuredClone(S);fn(next);
    const out=await api("/api/state",{revision,state:next});
    S=next;revision=out.revision;
    if(message)toast(message);recommendations=[];render();return true;
  }catch(e){toast(e.message);return false}finally{busy=false}
}
function seed(s){
  const start=today();
  // Fictional, editable example routine for first-time users.
  const tpl=[
   ["Job applications","08:30",60,"Career","high","daily",false,false],
   ["Focused work","10:00",90,"Work","high","weekdays",true,false],
   ["Lunch & personal break","12:00",60,"Personal","low","daily",true,false],
   ["Study session","13:30",60,"Academic","high","weekdays",false,true],
   ["Technical learning","15:00",45,"Learning","medium","daily",false,true],
   ["Personal project","16:30",60,"Projects","medium","daily",false,true],
   ["Dinner & personal time","18:00",90,"Personal","low","daily",true,false],
   ["Plan tomorrow","19:45",15,"Personal","medium","daily",false,false],
   ["Weekend reading","11:00",30,"Learning","low","weekends",false,false],
   ["Weekly reflection","15:30",30,"Personal","low","weekly",false,false]
  ];
  s.tasks=tpl.map((a,i)=>({id:uid(),title:a[0],date:i===9?addDays(start,(7-dateOf(start).getDay())%7):start,time:a[1],duration:a[2],category:a[3],priority:a[4],repeat:a[5],fixed:a[6],light:a[7],reminder:10,notes:""}));
  s.settings.seeded=true;
}
function matches(t,d){
  if(d<t.date)return false;
  if(S.settings.weekend&&weekend(d)&&t.light&&t.repeat!=="none")return false;
  if(t.repeat==="daily")return true;
  if(t.repeat==="weekdays")return !weekend(d);
  if(t.repeat==="weekends")return weekend(d);
  if(t.repeat==="weekly")return dateOf(d).getDay()===dateOf(t.date).getDay();
  if(t.repeat==="monthly")return dateOf(d).getDate()===dateOf(t.date).getDate();
  return d===t.date;
}
function occurrence(t,source,display,over={}){
  return {...t,key:t.id+"|"+source,source,date:display,time:over.time||t.time,done:!!over.done};
}
function occurrences(d){
  const out=[];
  for(const t of S.tasks){
    const key=t.id+"|"+d,over=S.overrides[key]||{};
    if((matches(t,d)||over.done)&&!over.skipped&&(!over.date||over.date===d))out.push(occurrence(t,d,d,over));
  }
  for(const [key,over] of Object.entries(S.overrides)){
    const [id,source]=key.split("|");
    if(!over.skipped&&over.date===d&&source!==d){
      const t=S.tasks.find(x=>x.id===id);
      if(t)out.push(occurrence(t,source,d,over));
    }
  }
  return out.sort((a,b)=>a.time.localeCompare(b.time)||a.title.localeCompare(b.title));
}
function getOccurrence(k){const [id,source]=k.split("|");const t=S.tasks.find(x=>x.id===id);if(!t)return null;const o=S.overrides[k]||{};return occurrence(t,source,o.date||source,o)}
function oldPending(){
  const earliest=S.tasks.map(t=>t.date).sort()[0]||today();
  const start=earliest<addDays(today(),-730)?addDays(today(),-730):earliest;
  return range(start,addDays(today(),-1),731).flatMap(occurrences).filter(t=>!t.done);
}
const totalJobs=()=>Number(S.settings.baseline||0)+S.jobs.reduce((a,j)=>a+Number(j.count),0);
const jobRange=(a,b)=>S.jobs.filter(j=>j.date>=a&&j.date<=b).reduce((sum,j)=>sum+Number(j.count),0);
const focusRange=(a,b)=>S.focus.filter(j=>j.date>=a&&j.date<=b).reduce((sum,j)=>sum+Number(j.minutes),0);
const progress=(p)=>`<div class="progress" role="progressbar" aria-valuenow="${clamp(p,0,100)}" aria-valuemin="0" aria-valuemax="100"><div style="width:${clamp(p,0,100)}%"></div></div>`;
const chip=(s,cls="")=>`<span class="chip ${esc(cls)}">${esc(s)}</span>`;
const btn=(label,action,cls="secondary",data="")=>`<button type="button" class="btn ${cls}" data-action="${action}" ${data}>${label}</button>`;
const heading=(title,sub,action="")=>`<div class="heading"><div><h1>${esc(title)}</h1><p>${esc(sub)}</p></div>${action}</div>`;
const empty=msg=>`<div class="empty"><div class="symbol">○</div>${esc(msg)}</div>`;
const section=(title,content,action="")=>`<section class="card"><div class="section-title"><h2>${esc(title)}</h2>${action}</div>${content}</section>`;
const metric=(title,value,sub)=>`<div class="card metric"><div class="metric-label">${esc(title)}</div><div class="value">${esc(value)}</div><div class="sub">${esc(sub)}</div></div>`;
const dateTools=()=>`<div class="toolbar">${btn("‹","prevDay","secondary small")}<input type="date" id="selectedDate" aria-label="Selected date" value="${selected}">${btn("›","nextDay","secondary small")}${btn("Today","today","secondary small")}</div>`;
function taskList(tasks,{date=false,compact=false}={}){
  if(!tasks.length)return empty("No tasks scheduled here.");
  return tasks.map(t=>`<div class="task ${t.done?"done":""}"><input class="checkbox" type="checkbox" data-check="${esc(t.key)}" aria-label="Complete ${esc(t.title)}" ${t.done?"checked":""}><div class="time">${date?fmt(t.date,{month:"short",day:"numeric"})+"<br>":""}${timeLabel(t.time)}</div><div><div class="title">${esc(t.title)}</div><div class="detail">${chip(t.category,t.category.toLowerCase())}${chip(t.priority,t.priority)}${chip(t.duration+" min")}${!compact&&t.repeat!=="none"?chip("↻ "+t.repeat):""}</div>${!compact&&t.notes?`<div class="muted" style="margin-top:5px">${esc(t.notes)}</div>`:""}</div><div class="row task-actions">${btn("Edit","editTask","secondary small",`data-id="${t.id}"`)}${btn("Move","moveTask","secondary small",`data-key="${esc(t.key)}"`)}${!compact?btn("×","skipTask","danger small",`data-key="${esc(t.key)}" title="Remove this occurrence"`):""}</div></div>`).join("");
}
function goalCard(){
  const total=totalJobs(),goal=S.settings.goal;
  const days=Math.max(0,Math.round((dateOf(S.settings.graduation)-dateOf(today()))/86400000)+1);
  const remaining=Math.max(0,goal-total);
  return `<section class="card goal-card"><div class="section-title"><h2>Career goal</h2>${chip(fmt(S.settings.graduation,{month:"short",year:"numeric"}))}</div><div class="big-number">${nfmt(total)} <span>/ ${nfmt(goal)}</span></div><div class="muted">Job applications submitted</div>${progress(pct(total,goal))}<div class="row between muted"><span>${pct(total,goal)}% of goal</span><span>${nfmt(remaining)} remaining</span></div><div style="margin-top:16px" class="muted">${days? nfmt(Math.ceil(remaining/days))+" applications/day to meet your target ("+days+" days remaining).":"Target date reached. Update it in Settings."}</div><div style="margin-top:14px">${btn("+ Log applications","addJob","primary")}</div></section>`;
}
function dashboard(){
  const d=today(),ts=occurrences(d),c=counts(ts),hour=new Date().getHours();
  const todayJobs=jobRange(d,d),pending=oldPending().length,donePct=pct(c.done,c.total);
  return heading((hour<12?"Good morning":hour<18?"Good afternoon":"Good evening")+", "+S.settings.name+"!",fmt(d,{weekday:"long",month:"long",day:"numeric",year:"numeric"}),btn("+ New task","addTask","primary",`data-date="${d}"`))
  +`<section class="card hero"><h2>${donePct===100&&c.total?"You finished today's plan!":"Make today count."}</h2><p>Review your schedule and make time for your priorities.</p>${btn("Plan my day →","goPlanner","")}</section>
  <div class="metrics">${metric("Today's progress",donePct+"%",c.done+" of "+c.total+" tasks completed")}${metric("Applications today",nfmt(todayJobs),"Career tracker")}${metric("Pending tasks",nfmt(pending),"Overdue occurrences")}${metric("Focus time",focusRange(d,d)+" min","Completed focus sessions")}</div>
  <div class="dashboard-grid"><div class="stack">${section("Today's schedule",taskList(ts,{compact:true}),btn("Full planner","goPlanner","secondary small"))}</div><div class="stack">${goalCard()}${section("Quick actions",`<div class="stack">${btn("◉ Start focus session","goFocus","secondary")}${btn("✳ Optimize my schedule","goAssistant","secondary")}${btn("▦ View calendar","goCalendar","secondary")}${btn("◷ Reschedule overdue tasks","goPending","secondary")}</div>`)}${section("Weekend mode",`<label class="row"><input type="checkbox" id="weekendToggle" ${S.settings.weekend?"checked":""}> Lighter Saturday & Sunday</label><p class="muted" style="margin-top:10px">Skips routine tasks marked optional on weekends, while keeping fixed commitments.</p>`)}</div></div>`;
}
function planner(){
  const ts=occurrences(selected),c=counts(ts),q=search.toLowerCase();
  const visible=ts.filter(t=>(filter==="all"||filter==="pending"&&!t.done||filter==="completed"&&t.done||filter===t.priority)&&(!q||t.title.toLowerCase().includes(q)||t.category.toLowerCase().includes(q)));
  return heading("Daily planner",fmt(selected,{weekday:"long",month:"long",day:"numeric",year:"numeric"}),btn("+ New task","addTask","primary",`data-date="${selected}"`))+dateTools()
    +`<div class="card" style="margin-bottom:18px"><div class="row between"><h2>Completion</h2><b>${c.done} / ${c.total}</b></div>${progress(pct(c.done,c.total))}</div>
     <section class="card"><div class="toolbar"><input type="search" id="taskSearch" value="${esc(search)}" placeholder="Search tasks" aria-label="Search"><select id="taskFilter" aria-label="Filter">${["all","pending","completed","high","medium","low"].map(x=>`<option value="${x}" ${x===filter?"selected":""}>${x[0].toUpperCase()+x.slice(1)}</option>`).join("")}</select>${btn("Manage recurring tasks","series","secondary small")}</div>${taskList(visible)}</section>`;
}
function calendar(){
  let from,to,label;
  if(calMode==="day"){from=to=selected;label=fmt(selected,{weekday:"long",month:"long",day:"numeric",year:"numeric"})}
  else if(calMode==="week"){from=weekStart(selected);to=addDays(from,6);label=fmt(from,{month:"short",day:"numeric"})+" – "+fmt(to)}
  else {from=weekStart(monthStart(selected));to=addDays(weekStart(addDays(monthMove(selected,1),-1)),6);label=fmt(selected,{month:"long",year:"numeric"})}
  const days=range(from,to,42);
  const cal=calMode==="day"?taskList(occurrences(selected)):`<div class="calendar">${["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(x=>`<div class="dayname">${x}</div>`).join("")}${days.map(d=>{const ts=occurrences(d);return `<div class="calday ${d===today()?"today":""} ${calMode==="month"&&d.slice(0,7)!==selected.slice(0,7)?"outside":""}"><button class="date-button" data-action="openDate" data-date="${d}" aria-label="Open ${d}">${Number(d.slice(-2))}</button>${ts.slice(0,calMode==="week"?10:3).map(t=>`<button class="cal-event ${t.done?"done":""}" data-action="openDate" data-date="${d}" title="${esc(t.title)}">${t.time} ${esc(t.title)}</button>`).join("")}${ts.length>(calMode==="week"?10:3)?`<div class="cal-more">+${ts.length-(calMode==="week"?10:3)} more</div>`:""}</div>`}).join("")}</div>`;
  return heading("Calendar","See your upcoming tasks and recurring routines.",btn("+ New task","addTask","primary",`data-date="${selected}"`))+`<section class="card"><div class="row between" style="margin-bottom:16px"><div class="row">${btn("‹","calPrev","secondary small")}<h2>${label}</h2>${btn("›","calNext","secondary small")}${btn("Today","today","secondary small")}</div><div class="switch-group">${["day","week","month"].map(m=>`<button data-action="calMode" data-mode="${m}" class="${m===calMode?"active":""}">${m[0].toUpperCase()+m.slice(1)}</button>`).join("")}</div></div>${cal}</section>`;
}
function pending(){
  const ts=oldPending(),byDate=ts.slice().sort((a,b)=>b.date.localeCompare(a.date)||a.time.localeCompare(b.time));
  return heading("Pending tasks",`${ts.length} unfinished occurrences before today (last 730 days).`,btn("Move all to tomorrow","moveAll","primary"))+section("Overdue tasks",taskList(byDate,{date:true}));
}
function jobs(){
  const d=today(),weekly=jobRange(weekStart(d),d),monthly=jobRange(monthStart(d),d);
  return heading("Job applications","Track your applications, companies and outcomes.",btn("+ Log applications","addJob","primary"))+`<div class="metrics">${metric("Total applications",nfmt(totalJobs()),"Includes prior applications")}${metric("Today",nfmt(jobRange(d,d)),"Submitted")}${metric("This week",nfmt(weekly),"Monday to today")}${metric("This month",nfmt(monthly),"Month to date")}</div><div class="dashboard-grid"><div class="card"><div class="section-title"><h2>Application history</h2></div>${S.jobs.length?`<div class="tablewrap"><table><thead><tr><th>Date</th><th>Company / role</th><th>Count</th><th>Status</th><th>Actions</th></tr></thead><tbody>${S.jobs.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(j=>`<tr><td>${fmt(j.date)}</td><td><b>${esc(j.company||"Bulk applications")}</b><div class="muted">${esc(j.role)}</div>${j.link&&/^https?:\/\//i.test(j.link)?`<a href="${esc(j.link)}" target="_blank" rel="noopener noreferrer">Posting</a>`:""}</td><td>${nfmt(j.count)}</td><td>${chip(j.status)}</td><td><div class="row">${btn("Edit","editJob","secondary small",`data-id="${j.id}"`)}${btn("Delete","deleteRecord","danger small",`data-type="jobs" data-id="${j.id}"`)}</div></td></tr>`).join("")}</tbody></table></div>`:empty("No applications logged yet. Add a single application or a daily batch.")}</div>${goalCard()}</div>`;
}
function study(){
  return heading("Study tracker","Manage courses, certifications and learning goals.",btn("+ Add course","addStudy","primary"))+`<div class="record-grid">${S.studies.length?S.studies.map(s=>`<div class="card record-card"><div class="row between"><h2>${esc(s.title)}</h2>${chip(s.type)}</div><div class="summary">${esc(s.provider)} · ${s.deadline?"Target "+fmt(s.deadline):"No target date"}</div>${progress(s.progress)}<div class="row between"><b>${s.progress}% complete</b><span class="muted">${s.hours} hours logged</span></div>${s.notes?`<div class="summary">${esc(s.notes)}</div>`:""}<div class="row">${btn("Edit / update","editStudy","secondary small",`data-id="${s.id}"`)}${btn("Delete","deleteRecord","danger small",`data-type="studies" data-id="${s.id}"`)}</div></div>`).join(""):section("Your learning",empty("Add your first course or certification."))}</div>`;
}
function projects(){
  return heading("Project tracker","Manage projects and milestones toward your portfolio.",btn("+ New project","addProject","primary"))+`<div class="record-grid">${S.projects.length?S.projects.map(p=>{const done=p.milestones.filter(m=>m.done).length;return `<div class="card record-card"><div class="row between"><h2>${esc(p.title)}</h2>${chip(p.status)}</div><div class="summary">${p.deadline?"Due "+fmt(p.deadline):"No deadline"}</div><div class="summary">${esc(p.notes)}</div>${progress(pct(done,p.milestones.length))}<div class="muted">${done} of ${p.milestones.length} milestones completed</div><div class="milestones">${p.milestones.map((m,i)=>`<label class="milestone"><input type="checkbox" class="checkbox" data-milestone="${i}" data-id="${p.id}" ${m.done?"checked":""}><span style="${m.done?"text-decoration:line-through":""}">${esc(m.title)}</span></label>`).join("")||'<div class="muted">No milestones yet</div>'}</div><div class="row">${btn("Edit","editProject","secondary small",`data-id="${p.id}"`)}${btn("Delete","deleteRecord","danger small",`data-type="projects" data-id="${p.id}"`)}</div></div>`}).join(""):section("Your projects",empty("Create a project and list its milestones."))}</div>`;
}
function focus(){
  return heading("Focus timer","Protect uninterrupted study time, then take a break.")+`<div class="focus-layout"><section class="card timer-card"><div class="row" style="justify-content:center"><div class="switch-group">${["focus","break"].map(m=>`<button class="${timer.mode===m?"active":""}" data-action="timerMode" data-mode="${m}">${m==="focus"?"Focus":"Break"}</button>`).join("")}</div></div><div class="clock"><span id="clock">25:00</span><small id="clockMode">${timer.mode==="focus"?"FOCUS TIME":"BREAK TIME"}</small></div><div class="row" style="justify-content:center">${btn(timer.running?"Pause":"Start","timerToggle","primary")}${btn("Reset","timerReset")}</div><p class="muted" style="margin-top:18px">Focus: ${S.settings.focusMinutes} min · Break: ${S.settings.breakMinutes} min. Adjust in Settings.</p></section><div class="stack">${section("Today's focus",`<div class="big-number">${focusRange(today(),today())} <span style="font-size:15px">min</span></div><div class="muted">Completed sessions only</div>`)}${section("Recent sessions",S.focus.length?S.focus.slice().reverse().slice(0,10).map(f=>`<div class="row between" style="padding:9px 0;border-bottom:1px solid var(--line)"><span>${fmt(f.date)}</span><b>${f.minutes} min</b></div>`).join(""):empty("Finish a focus session to see your history."))}</div></div>`;
}
function analytics(){
  const d=selected;
  const from=analyticsMode==="day"?d:analyticsMode==="week"?weekStart(d):monthStart(d);
  const to=analyticsMode==="day"?d:analyticsMode==="week"?addDays(from,6):addDays(monthMove(from,1),-1);
  const days=range(from,to,31);
  const data=days.map(d=>({date:d,...counts(occurrences(d))}));
  const tot=data.reduce((a,x)=>({total:a.total+x.total,done:a.done+x.done}),{total:0,done:0});
  const max=Math.max(1,...data.map(x=>x.total));
  return heading("Progress analytics","Measure consistency across your tasks, career and study time.")+dateTools()+`<div class="toolbar"><div class="switch-group">${["day","week","month"].map(m=>`<button data-action="analyticsMode" data-mode="${m}" class="${m===analyticsMode?"active":""}">${m[0].toUpperCase()+m.slice(1)}</button>`).join("")}</div><span class="muted">${fmt(from)} – ${fmt(to)}</span></div><div class="metrics">${metric("Completion",pct(tot.done,tot.total)+"%",tot.done+" of "+tot.total+" planned")}${metric("Tasks complete",tot.done,"In selected period")}${metric("Applications",nfmt(jobRange(from,to)),"In selected period")}${metric("Focus time",focusRange(from,to)+" min","In selected period")}</div>${section("Task completion by date",`<div class="legend"><span><i style="background:#dce7df"></i>Scheduled</span><span><i style="background:#398365"></i>Complete</span></div><div class="chart">${data.map(x=>`<div class="bar-group" title="${fmt(x.date)}: ${x.done}/${x.total}"><div class="bars"><div class="bar" style="height:${x.total/max*100}%"></div><div class="bar complete" style="height:${x.done/max*100}%"></div></div><div class="bar-label">${Number(x.date.slice(-2))}</div></div>`).join("")}</div><p class="muted" style="margin-top:14px">Bars include scheduled future tasks within the selected period. A moved task counts on its new date.</p>`)}`;
}
function buildRecommendations(d){
  const ts=occurrences(d),fixed=ts.filter(t=>t.fixed||t.done),flex=ts.filter(t=>!t.fixed&&!t.done);
  const spans=[{start:720,end:780},{start:1080,end:1140},...fixed.map(t=>({start:minutes(t.time),end:minutes(t.time)+Number(t.duration)}))];
  if(d===today()){const now=new Date();spans.push({start:0,end:now.getHours()*60+now.getMinutes()})}
  const rank={high:0,medium:1,low:2};
  const sorted=flex.sort((a,b)=>rank[a.priority]-rank[b.priority]||a.time.localeCompare(b.time));
  let notes=[],out=[];
  const earliest=8*60,latest=21*60,workload=ts.reduce((a,t)=>a+Number(t.duration),0);
  if(workload>480)notes.push("More than 8 hours are planned, including personal activities and breaks. Consider reducing or deferring optional work.");
  if(weekend(d)&&S.settings.weekend)notes.push("Weekend mode is active. Keep the lighter routine and avoid adding unnecessary work.");
  for(const t of sorted){
    const duration=Number(t.duration),fits=start=> start>=earliest&&start+duration<=latest&&!spans.some(s=>start<s.end&&start+duration>s.start);
    let start=minutes(t.time);
    if(!fits(start)){start=earliest;while(start+duration<=latest&&!fits(start))start+=15;}
    if(!fits(start)){notes.push("No suitable free slot for “"+t.title+"”. Move it to another day manually.");continue;}
    spans.push({start,end:start+duration+5});
    out.push({key:t.key,title:t.title,old:t.time,time:slot(start),duration});
  }
  for(let i=0;i<fixed.length;i++)for(let j=i+1;j<fixed.length;j++){
    const a=fixed[i],b=fixed[j];if(minutes(a.time)<minutes(b.time)+Number(b.duration)&&minutes(b.time)<minutes(a.time)+Number(a.duration))notes.push("Fixed commitments overlap: “"+a.title+"” and “"+b.title+"”. Resolve manually.");
  }
  if(!notes.length)notes.push("Fixed tasks and completed tasks stay in place; lunch and dinner windows are protected.");
  recommendations=out.sort((a,b)=>a.time.localeCompare(b.time));recommendationNotes=notes;
}
function assistant(){
  const ts=occurrences(assistantDate),pending=ts.filter(t=>!t.done),duration=pending.reduce((a,t)=>a+Number(t.duration),0);
  return heading("Smart scheduling assistant","Build a balanced schedule around priorities, deadlines and fixed commitments.")+`<div class="dashboard-grid"><div class="stack">${section("Workload optimizer",`<div class="field"><label for="assistantDate">Plan date</label><input type="date" id="assistantDate" value="${assistantDate}"></div><div class="notice">${pending.length} unfinished tasks · ${Math.floor(duration/60)}h ${duration%60}m scheduled. Fixed commitments and completed tasks will not move.</div>${btn("Generate schedule","generatePlan","primary")}${recommendations.length||recommendationNotes.length?`<div style="margin-top:18px">${recommendationNotes.map(n=>`<div class="notice">${esc(n)}</div>`).join("")}${recommendations.map((r,i)=>`<div class="recommendation"><span class="num">${i+1}</span><div style="flex:1"><b>${esc(r.title)}</b><div class="muted">${timeLabel(r.old)} → ${timeLabel(r.time)} · ${r.duration} min</div></div>${chip(r.old===r.time?"Keep":"Move",r.old===r.time?"low":"medium")}</div>`).join("")}${recommendations.some(r=>r.old!==r.time)?`<div style="margin-top:15px">${btn("Apply proposed changes","applyPlan","primary")}</div>`:""}</div>`:""}`)}${section("Optional local generative AI",`<p class="muted" style="margin-bottom:12px">Use your locally installed Ollama model for personalized advice. No external API calls are made by this application. Suggestions do not change your data.</p>${btn("Ask local AI","askAI","secondary")}${aiResult?`<div class="assistant-result">${esc(aiResult)}</div>`:""}`)}</div>${section("Tasks to consider",taskList(ts,{compact:true}))}</div>`;
}
const field=(name,label,val,type="text",attrs="",full=false)=>`<div class="field ${full?"full":""}"><label for="f_${name}">${label}</label><input id="f_${name}" name="${name}" type="${type}" value="${esc(val)}" ${attrs}></div>`;
const select=(name,label,val,options)=>`<div class="field"><label for="f_${name}">${label}</label><select id="f_${name}" name="${name}">${options.map(o=>{const a=Array.isArray(o)?o:[o,o];return `<option value="${esc(a[0])}" ${a[0]===val?"selected":""}>${esc(a[1])}</option>`}).join("")}</select></div>`;
const area=(name,label,val)=>`<div class="field full"><label for="f_${name}">${label}</label><textarea id="f_${name}" name="${name}">${esc(val)}</textarea></div>`;
const check=(name,label,val)=>`<label class="field full" style="display:flex;align-items:center;gap:8px"><input type="checkbox" name="${name}" style="width:auto" ${val?"checked":""}> ${label}</label>`;
function openModal(title,body,onSave,saveLabel="Save"){
  $("#modalTitle").textContent=title;$("#modalBody").innerHTML=body;$("#saveModal").textContent=saveLabel;modalSave=onSave;$("#saveModal").hidden=!onSave;$("#cancelModal").textContent=onSave?"Cancel":"Close";$("#modal").showModal();
}
function settings(){
  const x=S.settings;
  return heading("Settings","Personalize your planner and manage local data.")+section("Your preferences",`<form id="settingsForm"><div class="fields">${field("name","Your name",x.name,"text","required maxlength=70")}${field("goal","Application goal",x.goal,"number","required min=1 max=1000000")}${field("baseline","Applications already submitted (before tracking)",x.baseline,"number","required min=0")}${field("graduation","Goal deadline",x.graduation,"date","required")}${field("focusMinutes","Focus length (minutes)",x.focusMinutes,"number","required min=1 max=180")}${field("breakMinutes","Break length (minutes)",x.breakMinutes,"number","required min=1 max=60")}${check("weekend","Enable lighter weekends",x.weekend)}</div><button class="btn primary" type="submit">Save settings</button></form>`)+`<div style="height:16px"></div>`+section("Local database & backups",`<p class="muted" style="margin-bottom:12px">Your data is written to planner.db in the project folder. Export a portable JSON backup at any time.</p><div class="row">${btn("Export backup","exportData","secondary")}${btn("Restore JSON backup","importData","secondary")}</div><input type="file" id="backupInput" accept="application/json,.json" hidden>`)+`<div style="height:16px"></div>`+section("Reminder settings",`<p class="muted" style="margin-bottom:12px">Desktop notifications require browser permission. In-app reminders appear while the page is running. Keep the planner tab and local server open to receive them.</p>${btn("Enable browser notifications","enableNotify","secondary")}`);
}
function taskModal(id,date){
  const old=S.tasks.find(t=>t.id===id);
  const t=old||{title:"",date:date||selected,time:"09:00",duration:60,category:"Personal",priority:"medium",repeat:"none",reminder:10,notes:"",fixed:false,light:false};
  openModal(old?"Edit task series":"New task",`<div class="fields">${field("title","Task name",t.title,"text","required maxlength=120",true)}${field("date","Start date",t.date,"date","required")}${field("time","Start time",t.time,"time","required")}${field("duration","Duration (minutes)",t.duration,"number","required min=5 max=720")}${select("priority","Priority",t.priority,[["high","High"],["medium","Medium"],["low","Low"]])}${select("category","Category",t.category,["Career","Work","Academic","Learning","Projects","Personal","Other"])}${select("repeat","Repeat",t.repeat,[["none","Does not repeat"],["daily","Every day"],["weekdays","Weekdays"],["weekends","Weekends"],["weekly","Weekly"],["monthly","Monthly (same date)"]])}${field("reminder","Remind before (minutes)",t.reminder,"number","required min=0 max=1440")}${check("fixed","Fixed commitment (keep time when optimizing)",t.fixed)}${check("light","Skip recurring occurrences on weekends when weekend mode is on",t.light)}${area("notes","Notes",t.notes)}</div>${old?`<div class="row"><button type="button" class="btn danger small" data-action="deleteSeries" data-id="${old.id}">Delete entire task series</button><span class="muted">Editing changes the template; existing completion/move history is retained.</span></div>`:""}`,
  f=>{const n={...t,id:old?.id||uid(),title:f.get("title").trim(),date:f.get("date"),time:f.get("time"),duration:Number(f.get("duration")),category:f.get("category"),priority:f.get("priority"),repeat:f.get("repeat"),reminder:Number(f.get("reminder")),notes:f.get("notes"),fixed:f.has("fixed"),light:f.has("light")};
    if(!n.title){toast("Enter a task name.");return false}
    if(minutes(n.time)+n.duration>1440){toast("Task must finish before midnight.");return false}
    return mutate(s=>{if(old)s.tasks=s.tasks.map(x=>x.id===id?n:x);else s.tasks.push(n)},old?"Task updated":"Task created")});
}
function moveModal(key){
  const t=getOccurrence(key);if(!t)return;
  openModal("Reschedule occurrence",`<p class="muted" style="margin-bottom:14px">${esc(t.title)} · only this occurrence moves, not the recurring series.</p><div class="fields">${field("date","New date",t.date<today()?today():t.date,"date","required")}${field("time","New time",t.time,"time","required")}</div>`,f=> {
    if(minutes(f.get("time"))+Number(t.duration)>1440){toast("Task must finish before midnight.");return false}
    return mutate(s=>{s.overrides[key]={...s.overrides[key],date:f.get("date"),time:f.get("time")}},"Task rescheduled");
  },"Move");
}
function jobModal(id){
 const j=S.jobs.find(x=>x.id===id)||{date:today(),company:"",role:"",count:1,status:"Applied",link:"",notes:""};
 openModal(id?"Edit application log":"Log applications",`<div class="fields">${field("date","Submission date",j.date,"date","required")}${field("count","Number of applications",j.count,"number","required min=1 max=10000")}${field("company","Company (optional for batch)",j.company)}${field("role","Job title / batch description",j.role)}${select("status","Status",j.status,["Applied","Assessment","Interview","Offer","Rejected","Withdrawn"])}${field("link","Job posting URL",j.link,"url")}${area("notes","Notes",j.notes)}</div>`,f=>mutate(s=>{const n={id:id||uid(),date:f.get("date"),company:f.get("company"),role:f.get("role"),count:Number(f.get("count")),status:f.get("status"),link:f.get("link"),notes:f.get("notes")};if(id)s.jobs=s.jobs.map(x=>x.id===id?n:x);else s.jobs.push(n)},"Application log saved"));
}
function studyModal(id){
 const x=S.studies.find(x=>x.id===id)||{title:"",provider:"",type:"Course",deadline:"",progress:0,hours:0,notes:""};
 openModal(id?"Update course":"Add course",`<div class="fields">${field("title","Course / certification name",x.title,"text","required",true)}${field("provider","Provider",x.provider)}${select("type","Type",x.type,["Course","Certification","University coursework","Self-study"])}${field("deadline","Target date",x.deadline,"date")}${field("progress","Completion (%)",x.progress,"number","required min=0 max=100")}${field("hours","Hours studied",x.hours,"number","required min=0 step=0.25")}${area("notes","Notes",x.notes)}</div>`,f=>mutate(s=>{const n={id:id||uid(),title:f.get("title"),provider:f.get("provider"),type:f.get("type"),deadline:f.get("deadline"),progress:Number(f.get("progress")),hours:Number(f.get("hours")),notes:f.get("notes")};if(id)s.studies=s.studies.map(y=>y.id===id?n:y);else s.studies.push(n)},"Study progress saved"));
}
function projectModal(id){
 const p=S.projects.find(x=>x.id===id)||{title:"",deadline:"",status:"Planning",notes:"",milestones:[]};
 openModal(id?"Edit project":"New project",`<div class="fields">${field("title","Project name",p.title,"text","required",true)}${field("deadline","Deadline",p.deadline,"date")}${select("status","Status",p.status,["Planning","In progress","Completed","Paused"])}${area("notes","Description",p.notes)}${area("milestones","Milestones (one per line)",p.milestones.map(m=>m.title).join("\n"))}</div>`,f=>mutate(s=>{const lines=[...new Set(f.get("milestones").split("\n").map(x=>x.trim()).filter(Boolean))];const n={id:id||uid(),title:f.get("title"),deadline:f.get("deadline"),status:f.get("status"),notes:f.get("notes"),milestones:lines.map(title=>({title,done:p.milestones.some(m=>m.title===title&&m.done)}))};if(id)s.projects=s.projects.map(x=>x.id===id?n:x);else s.projects.push(n)},"Project saved"));
}
function render(){
  const views={dashboard,planner,calendar,pending,jobs,study,projects,focus,analytics,assistant,settings};
  $("#breadcrumb").textContent=navs.find(n=>n[0]===view)?.[2]||"Settings";
  $("#profile").textContent=(S.settings.name||"P")[0].toUpperCase();
  $("#nav").innerHTML=navs.map((n,i)=>(i===0?'<div class="nav-label">Workspace</div>':i===4?'<div class="nav-label">Goals & growth</div>':i===7?'<div class="nav-label">Productivity</div>':"")+`<button class="nav-button ${n[0]===view?"active":""}" data-view="${n[0]}"><span>${n[1]}</span>${n[2]}</button>`).join("");
  document.querySelectorAll("[data-view]").forEach(b=>b.classList.toggle("active",b.dataset.view===view));
  $("#app").innerHTML=views[view]();
  updateTimerDisplay();updateNotifyButton();
}
function goto(v,d){view=v;if(d)selected=d;if(v==="assistant"){assistantDate=d||today();recommendations=[];recommendationNotes=[];aiResult=""}$("#modal").close();$(".sidebar").classList.remove("open");render();window.scrollTo(0,0)}
function timerPersist(){localStorage.setItem("mylife-timer",JSON.stringify(timer))}
function timerReset(mode=timer.mode){
  timer={mode,remaining:60*(mode==="focus"?S.settings.focusMinutes:S.settings.breakMinutes),end:null,running:false,started:null,planned:mode==="focus"?S.settings.focusMinutes:S.settings.breakMinutes};timerPersist();render();
}
function remaining(){return timer.running?Math.max(0,Math.ceil((timer.end-Date.now())/1000)):timer.remaining}
function updateTimerDisplay(){
  const el=$("#clock");if(!el)return;
  const r=remaining();el.textContent=String(Math.floor(r/60)).padStart(2,"0")+":"+String(r%60).padStart(2,"0");
}
async function timerTick(){
 if(!S)return;updateTimerDisplay();
 if(timer.running&&remaining()<=0&&!busy){
    const old={...timer};
    if(old.mode==="focus"){
      const ok=await mutate(s=>{if(!s.focus.some(f=>f.id===old.started))s.focus.push({id:old.started,date:iso(new Date(old.end)),minutes:old.planned})},"Focus session completed!");
      if(!ok)return;
    }
    reminder(old.mode==="focus"?"Focus session complete":"Break complete",old.mode==="focus"?"Take a well-earned break.":"Ready for your next focus session?");
    timerReset(old.mode==="focus"?"break":"focus");
 }
}
function reminder(title,body){
  toast(title+" — "+body);
  if("Notification" in window&&Notification.permission==="granted"){
    try{new Notification(title,{body,tag:title})}catch{}
  }
}
function updateNotifyButton(){
  $("#notifyButton").textContent=("Notification" in window&&Notification.permission==="granted")?"♧ Reminders enabled":"♧ Enable reminders";
}
async function enableNotify(){
  if(!("Notification" in window)){toast("This browser does not support desktop notifications. In-app reminders still work.");return}
  try{const p=await Notification.requestPermission();toast(p==="granted"?"Desktop notifications enabled. Keep this tab open.": "Notifications not allowed. In-app reminders still work.");updateNotifyButton()}catch{toast("Could not request browser notifications.")}
}
function checkReminders(){
  if(!S)return;
  const now=Date.now(),d=today();
  if(d!==lastReminderDate){lastReminderDate=d;render()}
  for(const day of [d,addDays(d,1)]){
    for(const t of occurrences(day)){
      const start=new Date(day+"T"+t.time).getTime(),when=start-t.reminder*60000;
      const tag=t.key+"|"+day+"|"+t.time+"|"+t.reminder;
      if(!t.done&&!notified[tag]&&now>=when&&now<=start+60000){
        notified[tag]=now;reminder(t.title,"Starts "+timeLabel(t.time)+(day!==d?" tomorrow":" today")+".");
      }
    }
  }
  notified=Object.fromEntries(Object.entries(notified).filter(([,v])=>now-v<7*86400000));
  try{localStorage.setItem("mylife-reminders",JSON.stringify(notified))}catch{}
}
document.addEventListener("click",async e=>{
 const b=e.target.closest("button");if(!b||!S)return;
 if(b.dataset.view){goto(b.dataset.view);return}
 if(b.id==="menuButton"){$(".sidebar").classList.toggle("open");return}
 if(b.id==="notifyButton"){enableNotify();return}
 if(b.id==="profile"){goto("settings");return}
 if(["closeModal","cancelModal"].includes(b.id)){$("#modal").close();return}
 const a=b.dataset.action;if(!a)return;
 const {id,key,date,mode,type}=b.dataset;
 const go={goPlanner:"planner",goFocus:"focus",goAssistant:"assistant",goPending:"pending",goCalendar:"calendar"};
 if(go[a]){goto(go[a],today());return}
 if(a==="addTask")taskModal(null,date);
 else if(a==="editTask")taskModal(id);
 else if(a==="moveTask")moveModal(key);
 else if(a==="skipTask"){if(confirm("Remove only this occurrence?"))mutate(s=>{s.overrides[key]={...s.overrides[key],skipped:true}},"Occurrence removed")}
 else if(a==="deleteSeries"){if(confirm("Delete this entire task series and its completion history?")){if(await mutate(s=>{s.tasks=s.tasks.filter(x=>x.id!==id);for(const k of Object.keys(s.overrides))if(k.startsWith(id+"|"))delete s.overrides[k]},"Series deleted"))$("#modal").close()}}
 else if(a==="series"){openModal("Task templates",S.tasks.length?S.tasks.map(t=>`<div class="row between" style="padding:10px 0;border-bottom:1px solid var(--line)"><div><b>${esc(t.title)}</b><div class="muted">${t.repeat} · ${fmt(t.date)}</div></div>${btn("Edit","editSeries","secondary small",`data-id="${t.id}"`)}</div>`).join(""):empty("No task templates"),null)}
 else if(a==="editSeries"){$("#modal").close();taskModal(id)}
 else if(a==="moveAll"){const ts=oldPending();if(ts.length&&confirm("Move "+ts.length+" unfinished occurrences to tomorrow at their existing times? Review overlaps afterward."))mutate(s=>{for(const t of ts)s.overrides[t.key]={...s.overrides[t.key],date:addDays(today(),1),time:t.time}},"Pending tasks moved")}
 else if(a==="prevDay"||a==="nextDay"){selected=addDays(selected,a==="prevDay"?-1:1);render()}
 else if(a==="today"){selected=today();render()}
 else if(a==="calMode"){calMode=mode;render()}
 else if(a==="calPrev"||a==="calNext"){const dir=a==="calPrev"?-1:1;selected=calMode==="month"?monthMove(selected,dir):addDays(selected,dir*(calMode==="week"?7:1));render()}
 else if(a==="openDate")goto("planner",date);
 else if(a==="addJob"||a==="editJob")jobModal(id);
 else if(a==="addStudy"||a==="editStudy")studyModal(id);
 else if(a==="addProject"||a==="editProject")projectModal(id);
 else if(a==="deleteRecord"){if(confirm("Delete this record?"))mutate(s=>{s[type]=s[type].filter(x=>x.id!==id)},"Record deleted")}
 else if(a==="analyticsMode"){analyticsMode=mode;render()}
 else if(a==="timerMode"){if(!timer.running||confirm("Stop the current session?"))timerReset(mode)}
 else if(a==="timerReset"){if(!timer.running||confirm("Reset this timer?"))timerReset()}
 else if(a==="timerToggle"){if(timer.running){timer.remaining=remaining();timer.end=null;timer.running=false}else{timer.started=timer.started||uid();timer.end=Date.now()+timer.remaining*1000;timer.running=true}timerPersist();render()}
 else if(a==="generatePlan"){buildRecommendations(assistantDate);render()}
 else if(a==="applyPlan"){if(confirm("Apply these proposed time changes to this date only?")){const changes=recommendations.filter(r=>r.old!==r.time);if(await mutate(s=>{for(const r of changes)s.overrides[r.key]={...s.overrides[r.key],date:assistantDate,time:r.time}},"Schedule optimized")){recommendationNotes=[];render()}}}
 else if(a==="askAI"){
    aiResult="Waiting for your local model…";render();
    const ts=occurrences(assistantDate).map(({title,time,duration,priority,fixed,done})=>({title,time,duration,priority,fixed,done}));
    try{const r=await api("/api/assistant",{context:JSON.stringify({date:assistantDate,tasks:ts,weekendMode:S.settings.weekend,applicationGoal:S.settings.goal,applications:totalJobs(),projects:S.projects.map(p=>({title:p.title,deadline:p.deadline,status:p.status})),courses:S.studies.map(p=>({title:p.title,deadline:p.deadline,progress:p.progress}))})});aiResult=r.reply||"The model returned no text."}catch(e){aiResult=e.message}
    if(view==="assistant")render();
 }
 else if(a==="enableNotify")enableNotify();
 else if(a==="exportData"){const blob=new Blob([JSON.stringify(S,null,2)],{type:"application/json"});const u=URL.createObjectURL(blob);const a=document.createElement("a");a.href=u;a.download="mylife-backup-"+today()+".json";a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
 else if(a==="importData")$("#backupInput").click();
});
document.addEventListener("change",async e=>{
 if(!S)return;const t=e.target;
 if(t.dataset.check){const key=t.dataset.check;const checked=t.checked;if(!await mutate(s=>{s.overrides[key]={...s.overrides[key],done:checked}},checked?"Task completed":"Task reopened"))t.checked=!checked}
 else if(t.dataset.milestone!==undefined){const {id,milestone}=t.dataset;const checked=t.checked;if(!await mutate(s=>{s.projects.find(p=>p.id===id).milestones[Number(milestone)].done=checked},"Milestone updated"))t.checked=!checked}
 else if(t.id==="weekendToggle")mutate(s=>{s.settings.weekend=t.checked},"Weekend mode updated");
 else if(t.id==="selectedDate"&&t.value){selected=t.value;render()}
 else if(t.id==="assistantDate"&&t.value){assistantDate=t.value;recommendations=[];recommendationNotes=[];aiResult="";render()}
 else if(t.id==="taskFilter"){filter=t.value;render()}
 else if(t.id==="backupInput"&&t.files.length){try{const n=JSON.parse(await t.files[0].text());if(!["tasks","jobs","studies","projects","focus"].every(k=>Array.isArray(n[k]))||!n.settings||!n.overrides)throw Error("Invalid backup format.");if(confirm("Restore this backup? Current data will be replaced. Export a backup first if needed."))await mutate(s=>{Object.keys(s).forEach(k=>delete s[k]);Object.assign(s,n)},"Backup restored")}catch(e){toast(e.message)}}
});
document.addEventListener("input",e=>{if(e.target.id==="taskSearch"){search=e.target.value;const caret=e.target.selectionStart;render();$("#taskSearch").focus();$("#taskSearch").setSelectionRange(caret,caret)}});
$("#modalForm").addEventListener("submit",async e=>{e.preventDefault();if(!modalSave)return;const f=new FormData(e.target);$("#saveModal").disabled=true;try{if(await modalSave(f))$("#modal").close()}finally{$("#saveModal").disabled=false}});
document.addEventListener("submit",async e=>{
 if(e.target.id!=="settingsForm")return;e.preventDefault();const f=new FormData(e.target);
 const ok=await mutate(s=>{s.settings={...s.settings,name:f.get("name").trim()||"Planner User",goal:Number(f.get("goal")),baseline:Number(f.get("baseline")),graduation:f.get("graduation"),focusMinutes:Number(f.get("focusMinutes")),breakMinutes:Number(f.get("breakMinutes")),weekend:f.has("weekend")}},"Preferences saved");
 if(ok&&!timer.running)timerReset();
});
async function init(){
 try{const d=await api("/api/state");S=d.state;revision=d.revision;
 if(!S.settings.seeded){await mutate(seed,"Your starter schedule is ready")}
 if(!timer.started&&!timer.running){timer.remaining=60*(timer.mode==="focus"?S.settings.focusMinutes:S.settings.breakMinutes);timer.planned=timer.remaining/60}
 render();checkReminders();setInterval(checkReminders,15000);setInterval(timerTick,1000);
 }catch(e){$("#app").textContent="Cannot load your local planner: "+e.message}
}
init();
