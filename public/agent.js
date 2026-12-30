/* MyLife Planner chat add-on. Load AFTER app.js. No changes to the original app.js. */
(() => {
  "use strict";
  const ALLOWED_OPS = ["add","move","complete","reopen","skip"];
  const CATEGORIES = ["Career","Work","Academic","Learning","Projects","Personal","Other"];
  const toMins = t => Number(t.slice(0,2))*60+Number(t.slice(3,5));
  function validActions(actions, snapshot) {
    if (!Array.isArray(actions) || actions.length > 20) throw Error("Invalid proposal.");
    const seen = new Set();
    return actions.map(a => {
      if (!a || !ALLOWED_OPS.includes(a.op)) throw Error("Unknown action.");
      const n={op:a.op};
      let duration;
      if(a.op==="add"){
        if(typeof a.title!=="string"||!a.title.trim()||a.title.length>120)throw Error("Invalid task title.");
        if(!Number.isInteger(a.duration)||a.duration<5||a.duration>720)throw Error("Invalid duration.");
        if(!["high","medium","low"].includes(a.priority)||!CATEGORIES.includes(a.category))throw Error("Invalid task priority/category.");
        duration=a.duration;
        Object.assign(n,{title:a.title.trim(),duration,priority:a.priority,category:a.category});
      } else {
        if(!snapshot.refs.has(a.ref)||seen.has(a.ref))throw Error("A task no longer exists or is proposed twice.");
        seen.add(a.ref);n.ref=a.ref;
        duration=snapshot.refs.get(a.ref).duration;
      }
      if(a.op==="add"||a.op==="move"){
        if(!snapshot.days.includes(a.date)||typeof a.time!=="string"||!/^([01]\d|2[0-3]):[0-5]\d$/.test(a.time)||toMins(a.time)+duration>1440)throw Error("Invalid date or time.");
        Object.assign(n,{date:a.date,time:a.time});
      }
      return n;
    });
  }
  function applyToState(state, actions, refs, makeId){
    for(const a of actions){
      if(a.op==="add"){
        state.tasks.push({id:makeId(),title:a.title,date:a.date,time:a.time,duration:a.duration,
          priority:a.priority,category:a.category,repeat:"none",fixed:false,light:false,reminder:10,notes:"Created through Planner Agent"});
      } else {
        const t=refs.get(a.ref);
        if(!t||!state.tasks.some(x=>x.id===t.id))throw Error("Task disappeared. Please regenerate your plan.");
        const old=state.overrides[t.key]||{};
        if(a.op==="move")state.overrides[t.key]={...old,date:a.date,time:a.time};
        else if(a.op==="complete"||a.op==="reopen")state.overrides[t.key]={...old,done:a.op==="complete"};
        else if(a.op==="skip")state.overrides[t.key]={...old,skipped:true};
      }
    }
  }
  function warnings(actions, refs) {
    // Inspect the final proposed schedule; flag new overlaps, not old ones.
    const rows=[...refs].map(([ref,t])=>({...t,ref,changed:false}));
    const alerts=[];
    for(const a of actions){
      if(a.op==="add"){rows.push({...a,ref:"new-"+rows.length,changed:true});continue;}
      const row=rows.find(x=>x.ref===a.ref);
      if(!row)continue;
      if(row.fixed&&["move","skip"].includes(a.op))alerts.push("Fixed commitment: "+row.title);
      if(row.done&&["move","skip"].includes(a.op))alerts.push("Already completed: "+row.title);
      if(a.op==="skip")row.removed=true;
      if(a.op==="move"){row.date=a.date;row.time=a.time;row.changed=true;}
    }
    for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
      const a=rows[i],b=rows[j];
      if(a.removed||b.removed||(!a.changed&&!b.changed)||a.date!==b.date)continue;
      if(toMins(a.time)<toMins(b.time)+b.duration&&toMins(b.time)<toMins(a.time)+a.duration)
        alerts.push(a.date+": "+a.title+" overlaps "+b.title);
    }
    return [...new Set(alerts)];
  }
  // Expose only pure functions to the optional Node.js test; not in the browser.
  if(typeof module!=="undefined"&&module.exports){module.exports={validActions,applyToState,warnings};return;}

  // Floating chat lives outside #app, so re-rendering the planner preserves chat.
  const node=document.createElement("div");node.id="planner-agent";
  node.innerHTML=`
    <button id="pa-toggle" type="button" aria-expanded="false" aria-controls="pa-panel"><span>✳</span> Planner Agent</button>
    <section id="pa-panel" role="region" aria-label="Planner Agent" hidden>
      <header class="pa-header"><div><strong>Planner Agent</strong><small id="pa-status">Schedule chat</small></div><button id="pa-close" type="button" aria-label="Close chat">×</button></header>
      <div class="pa-date"><label for="pa-date">Planning date</label><input id="pa-date" type="date"></div>
      <div id="pa-messages" aria-live="polite" aria-label="Conversation"></div>
      <div id="pa-proposal" hidden></div>
      <form id="pa-form"><label for="pa-input" class="pa-sr">Your message</label><textarea id="pa-input" rows="3" maxlength="3000" placeholder="Add Study SQL at 4 pm for 60 minutes..." required></textarea><button id="pa-send" type="submit">Send ↗</button></form>
      <div class="pa-foot">Changes require your approval. Use Enter to send, Shift+Enter for a new line.</div>
    </section>`;
  document.body.appendChild(node);
  const q=s=>node.querySelector(s);
  const panel=q("#pa-panel"),toggle=q("#pa-toggle"),chat=q("#pa-messages"),proposal=q("#pa-proposal"),
        dateInput=q("#pa-date"),input=q("#pa-input"),send=q("#pa-send");
  let pending=null,requesting=false,applying=false,history=[];
  dateInput.value=today();

  function message(role,text,remember=true){
    const wrap=document.createElement("div");wrap.className="pa-message "+(role==="user"?"pa-user":"pa-bot");
    const caption=document.createElement("span");caption.className="pa-speaker";caption.textContent=role==="user"?"You":"Planner Agent";
    const content=document.createElement("div");content.textContent=text;
    wrap.append(caption,content);chat.append(wrap);chat.scrollTop=chat.scrollHeight;
    if(remember){history.push({role,content:text});history=history.slice(-6);}
  }
  function open(){
    panel.hidden=false;toggle.hidden=true;toggle.setAttribute("aria-expanded","true");
    if(!chat.children.length){
      message("assistant","Hi! Tell me what you need to do. I can add tasks, move today's commitments, mark them completed, or suggest a new schedule. I'll ask before saving changes.\n\nTry: Add Study SQL at 4 pm for 60 minutes",false);
      fetch("/api/health").then(r=>r.json()).then(d=>{q("#pa-status").textContent=d.localAI?"Local AI configured · on demand":"Quick commands · local";}).catch(()=>{});
    }
    input.focus();
  }
  function close(){panel.hidden=true;toggle.hidden=false;toggle.setAttribute("aria-expanded","false");toggle.focus();}
  toggle.addEventListener("click",open);
  q("#pa-close").addEventListener("click",close);
  panel.addEventListener("keydown",e=>{if(e.key==="Escape")close();});
  function clearProposal(){pending=null;proposal.hidden=true;proposal.replaceChildren();}
  dateInput.addEventListener("change",()=>{if(pending){clearProposal();message("assistant","Planning date changed. Send a request for the new date.",false);}});

  function snapshot(){
    if(!S||!S.settings||!S.settings.seeded)throw Error("The planner is still loading. Try again in a moment.");
    if(!/^\d{4}-\d{2}-\d{2}$/.test(dateInput.value))throw Error("Choose a planning date.");
    const days=[dateInput.value,addDays(dateInput.value,1),addDays(dateInput.value,2)],refs=new Map();
    let i=1;
    for(const day of days)for(const t of occurrences(day))refs.set("T"+i++,t);
    if(refs.size>150)throw Error("Too many tasks in this date range. Use the daily planner manually.");
    return {days,refs,revision};
  }
  function describe(a,refs){
    if(a.op==="add")return "ADD · "+a.title+" · "+a.date+" at "+timeLabel(a.time)+" · "+a.duration+" min · "+a.priority+" · "+a.category;
    const t=refs.get(a.ref);
    const old=t.title+" · "+t.date+" at "+timeLabel(t.time);
    if(a.op==="move")return "MOVE · "+old+" → "+a.date+" at "+timeLabel(a.time)+" ("+t.duration+" min)";
    return ({complete:"COMPLETE",reopen:"REOPEN",skip:"CANCEL OCCURRENCE"}[a.op])+" · "+old;
  }
  function displayProposal(actions,snap){
    pending={actions,snap};
    proposal.hidden=false;proposal.replaceChildren();
    const title=document.createElement("strong");title.textContent="Review "+actions.length+" proposed change"+(actions.length===1?"":"s");proposal.append(title);
    const list=document.createElement("ul");
    for(const a of actions){const li=document.createElement("li");li.textContent=describe(a,snap.refs);list.append(li);}
    proposal.append(list);
    const alerts=warnings(actions,snap.refs);
    if(alerts.length){
      const warn=document.createElement("div");warn.className="pa-warning";warn.textContent="Review before applying:\n"+alerts.slice(0,8).join("\n")+(alerts.length>8?"\nMore overlaps exist.":"");proposal.append(warn);
    }
    const buttons=document.createElement("div");buttons.className="pa-buttons";
    const reject=document.createElement("button");reject.type="button";reject.textContent="Discard";
    const apply=document.createElement("button");apply.type="button";apply.textContent="Apply changes";apply.className="pa-apply";
    buttons.append(reject,apply);proposal.append(buttons);
    reject.addEventListener("click",()=>{clearProposal();message("assistant","Discarded. No schedule changes were saved.");});
    apply.addEventListener("click",async()=>{
      if(!pending||applying)return;
      const p=pending;
      if(revision!==p.snap.revision){clearProposal();message("assistant","Your planner changed since I generated this proposal. Ask again so I can use the latest schedule.");return;}
      applying=true;apply.disabled=true;reject.disabled=true;send.disabled=true;dateInput.disabled=true;
      try{
        const actions=validActions(p.actions,p.snap);
        const ok=await mutate(s=>applyToState(s,actions,p.snap.refs,uid),"Agent schedule changes saved");
        if(ok){clearProposal();message("assistant","Saved "+actions.length+" change"+(actions.length===1?"":"s")+". Your Daily planner and Calendar now reflect the updated schedule.")}
        else{message("assistant","Unable to save. Review the planner's message; reload if another tab changed your data.");}
      }catch(e){message("assistant",e.message);}
      finally{applying=false;apply.disabled=false;reject.disabled=false;send.disabled=false;dateInput.disabled=false;}
    });
    proposal.scrollIntoView({block:"nearest",behavior:"smooth"});
  }

  async function ask(){
    const text=input.value.trim();if(!text||requesting||applying)return;
    if(pending){clearProposal();message("assistant","Previous proposal discarded because you sent a new request. No changes were saved.",false);}
    let snap;
    try{snap=snapshot();}catch(e){message("assistant",e.message,false);return;}
    const previous=history.slice();
    message("user",text);
    input.value="";requesting=true;send.disabled=true;dateInput.disabled=true;send.textContent="Thinking…";
    try{
      const tasks=[...snap.refs].map(([ref,t])=>({ref,title:t.title,date:t.date,time:t.time,duration:t.duration,
        priority:t.priority,category:t.category,fixed:!!t.fixed,done:!!t.done}));
      const response=await api("/api/planner-agent",{message:text,date:snap.days[0],today:today(),tasks,history:previous});
      q("#pa-status").textContent=response.mode==="local AI"?"Local AI · on demand":"Quick commands · local";
      message("assistant",response.reply||"Review the proposal.");
      if(response.actions?.length){
        if(revision!==snap.revision){message("assistant","The schedule changed while I was preparing this. Send your request again.",false);return;}
        const changes=validActions(response.actions,snap);
        displayProposal(changes,snap);
      }
    }catch(e){message("assistant","Could not complete this request: "+e.message+". Nothing was saved.");}
    finally{requesting=false;send.disabled=false;dateInput.disabled=false;send.textContent="Send ↗";input.focus();}
  }
  q("#pa-form").addEventListener("submit",e=>{e.preventDefault();ask();});
  input.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();ask();}});
})();
