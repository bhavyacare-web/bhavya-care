/* Bhavya Diagnostics — isolated WhatsApp inbox, phase 1 */
(() => {
  'use strict';
  const origin = 'https://asia-south1-bhavya-care.cloudfunctions.net/';
  const operator = 'diagnosticsbhavya@gmail.com'; // UI visibility only; API checks UID.
  const auth = firebase.auth();
  const nav = document.querySelector('#adminAppWrapper .nav-right');
  if (!nav || document.getElementById('bh-wa-open')) return;
  const make = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  const button = (text) => { const e = make('button', text); e.type = 'button'; return e; };
  const open = button('WhatsApp Inbox');
  open.id = 'bh-wa-open'; open.className = 'btn-sm'; open.hidden = true;
  open.style.cssText = 'display:none;background:#087c5a;color:white';
  nav.prepend(open);
  const style = make('style', `
    #bh-wa-dialog{box-sizing:border-box;width:min(1080px,96vw);max-height:90vh;padding:18px;border:1px solid #cbd5e1;border-radius:16px;background:#fff;color:#172b35;font:14px system-ui,sans-serif;overflow:auto}
    #bh-wa-dialog::backdrop{background:rgba(15,23,42,.55)}
    #bh-wa-dialog button{cursor:pointer;border:1px solid #cbd5e1;border-radius:8px;padding:9px 12px;background:#fff;color:#172b35;text-align:left;font:inherit}
    #bh-wa-dialog button:disabled{opacity:.55;cursor:not-allowed}
    #bh-wa-dialog .wa-head{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
    #bh-wa-dialog .wa-head h2{margin:0 auto 0 0;font-size:20px}
    #bh-wa-dialog .wa-grid{display:grid;grid-template-columns:minmax(180px,1fr) minmax(0,2fr);gap:12px}
    #bh-wa-dialog .wa-list,#bh-wa-dialog .wa-chat{border:1px solid #e2e8f0;border-radius:10px;padding:10px;min-width:0}
    #bh-wa-dialog .wa-list{max-height:55vh;overflow:auto}
    #bh-wa-dialog .wa-list button{display:block;width:100%;margin-bottom:6px;overflow-wrap:anywhere}
    #bh-wa-dialog .wa-list button[aria-pressed=true]{border-color:#087c5a;background:#e7f5ef}
    #bh-wa-dialog .wa-history{min-height:120px;max-height:38vh;overflow:auto;background:#f4f7f6;padding:10px;border-radius:8px}
    #bh-wa-dialog .wa-message{width:fit-content;max-width:88%;padding:9px 12px;margin:6px 0;background:white;border-radius:10px;white-space:pre-wrap;overflow-wrap:anywhere}
    #bh-wa-dialog .wa-out{margin-left:auto;background:#dff4e8}
    #bh-wa-dialog .wa-meta{font-size:11px;color:#52616c;margin-top:6px}
    #bh-wa-dialog textarea{box-sizing:border-box;width:100%;min-height:75px;resize:vertical;border:1px solid #cbd5e1;border-radius:8px;padding:10px;font:inherit;margin-top:10px}
    #bh-wa-dialog .wa-status{min-height:22px;overflow-wrap:anywhere}
    #bh-wa-dialog .wa-send{background:#087c5a;color:white}
    @media(max-width:650px){#bh-wa-dialog .wa-grid{grid-template-columns:1fr}#bh-wa-dialog .wa-list{max-height:22vh}}
  `);
  document.head.append(style);
  const dialog = make('dialog'); dialog.id = 'bh-wa-dialog';
  dialog.setAttribute('aria-labelledby','bh-wa-title');
  const head = make('div',undefined,'wa-head');
  const heading = make('h2','WhatsApp Inbox'); heading.id='bh-wa-title';
  const refresh = button('Refresh'); const close = button('Close');
  head.append(heading,refresh,close);
  const notice=make('p','Text replies only • Last 50 conversations • Last 100 messages.');
  const status=make('p','','wa-status'); status.setAttribute('role','status');
  const grid=make('div',undefined,'wa-grid');
  const list=make('div',undefined,'wa-list'); list.setAttribute('aria-label','Conversations');
  const chat=make('div',undefined,'wa-chat');
  const person=make('h3','Select a conversation');
  const history=make('div',undefined,'wa-history');
  const rule=make('p','');
  const draft=make('textarea'); draft.maxLength=4096; draft.placeholder='Type a text reply'; draft.setAttribute('aria-label','Reply');
  const send=button('Send reply'); send.className='wa-send';
  chat.append(person,history,rule,draft,send); grid.append(list,chat);
  dialog.append(head,notice,status,grid); document.body.append(dialog);
  let items=[], selected=null, busy=false, sending=false, epoch=0, chatEpoch=0;
  let uncertain=new Map(); // In-memory only; never automatically resend an uncertain message.
  const canOpen = () => auth.currentUser?.email?.trim().toLowerCase() === operator;
  const current = () => items.find(x=>x.phone===selected);
  const eligible = c => !!c && !c.optedOut && Number.isFinite(c.lastIncomingAt) && Date.now()<c.lastIncomingAt+86400000;
  const date = n => Number.isFinite(n) ? new Date(n).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}) : '';
  const errors = {AUTH_REQUIRED:'Please sign in again.',INVALID_TOKEN:'Session expired. Sign in again.',ADMIN_REQUIRED:'This account is not authorized for WhatsApp.',INBOX_UNAVAILABLE:'Inbox unavailable. Check backend logs.',WINDOW_CLOSED:'24-hour reply window closed.',NOT_CONTACTABLE:'This contact cannot be messaged.',META_REJECTED:'Meta rejected the message. Check configuration before trying again.',SEND_OUTCOME_UNKNOWN:'Delivery outcome unknown. Verify before sending again.',REPLY_UNAVAILABLE:'Reply outcome could not be verified.'};
  function update(){
    const c=current(), blocked=uncertain.has(selected);
    draft.disabled=busy||sending||blocked||!eligible(c);
    send.disabled=draft.disabled||!draft.value.trim();
    refresh.disabled=busy||sending;
    rule.textContent=blocked?'Previous send outcome needs verification. Do not resend blindly.':!c?'':c.optedOut?'Contact opted out.':eligible(c)?'24-hour reply window open.':'24-hour reply window closed. Templates are not supported in this version.';
  }
  async function api(path, options={}, uid=auth.currentUser?.uid){
    const user=auth.currentUser;
    if(!user||user.uid!==uid||!canOpen()) throw new Error('AUTH_REQUIRED');
    const token=await user.getIdToken();
    if(auth.currentUser?.uid!==uid) throw new Error('AUTH_REQUIRED');
    const response=await fetch(origin+path,{...options,cache:'no-store',credentials:'omit',headers:{...options.headers,Authorization:'Bearer '+token}});
    let data; try{data=await response.json();}catch{throw new Error('UNEXPECTED_RESPONSE');}
    if(!response.ok) throw new Error(data?.error||('HTTP_'+response.status));
    return data;
  }
  function renderList(){
    list.replaceChildren();
    if(!items.length) list.append(make('p','No conversations yet.'));
    for(const c of items){
      const b=button((c.name||'WhatsApp contact')+' · +'+c.phone+(c.optedOut?' · Opted out':''));
      b.disabled=sending||busy; b.setAttribute('aria-pressed',String(c.phone===selected));
      b.addEventListener('click',()=>select(c.phone)); list.append(b);
    }
  }
  function renderMessages(messages){
    history.replaceChildren();
    if(!messages.length) history.append(make('p','No messages yet.'));
    for(const m of messages){
      const b=make('div',m.type==='text'?(m.text||''):'['+(m.type||'unknown')+' — preview not supported]','wa-message'+(m.direction==='outgoing'?' wa-out':''));
      b.append(make('div',(m.direction==='outgoing'?'Outgoing':'Incoming')+' · '+date(m.at)+(m.status?' · '+m.status:''),'wa-meta')); history.append(b);
    }
    history.scrollTop=history.scrollHeight;
  }
  async function loadMessages(phone){
    const stamp=epoch, req=++chatEpoch, uid=auth.currentUser?.uid;
    history.replaceChildren(make('p','Loading messages…'));
    try{const data=await api('whatsappInbox?phone='+encodeURIComponent(phone),{},uid);
      if(stamp===epoch&&req===chatEpoch&&selected===phone&&dialog.open) renderMessages(Array.isArray(data.messages)?data.messages:[]);
    }catch(e){if(stamp===epoch&&req===chatEpoch&&dialog.open) history.replaceChildren(make('p',errors[e.message]||'Unable to load messages.'));}
  }
  function select(phone){if(sending||busy)return; selected=phone; draft.value=''; const c=current(); person.textContent=(c?.name||'WhatsApp contact')+' · +'+phone; renderList();update();loadMessages(phone);}
  async function load(){
    if(busy||sending||!dialog.open)return;
    const stamp=epoch, uid=auth.currentUser?.uid; busy=true; status.textContent='Loading conversations…'; update();renderList();
    try{
      const data=await api('whatsappInbox',{},uid);
      if(stamp!==epoch||!dialog.open)return;
      items=Array.isArray(data.conversations)?data.conversations:[];
      if(!current()){selected=null;draft.value='';person.textContent='Select a conversation';history.replaceChildren();}
      status.textContent=items.length?'Inbox refreshed.':'No conversations yet. Webhook storage has not been verified.';
      if(selected)await loadMessages(selected);
    }catch(e){if(stamp===epoch&&dialog.open){items=[];selected=null;draft.value='';person.textContent='Select a conversation';history.replaceChildren();status.textContent=errors[e.message]||'Unable to load inbox.';}}
    finally{if(stamp===epoch){busy=false;renderList();update();}}
  }
  function reset(){epoch++;chatEpoch++;items=[];selected=null;busy=false;sending=false;draft.value='';history.replaceChildren();list.replaceChildren();person.textContent='Select a conversation';status.textContent='';update();}
  open.addEventListener('click',()=>{if(!canOpen()||dialog.open)return;reset();dialog.showModal();load();});
  close.addEventListener('click',()=>{if(!sending){reset();dialog.close();}});
  dialog.addEventListener('cancel',e=>{if(sending)e.preventDefault();else reset();});
  refresh.addEventListener('click',load);draft.addEventListener('input',update);
  send.addEventListener('click',async()=>{
    const c=current(), text=draft.value.trim(), uid=auth.currentUser?.uid;
    if(sending||busy||!eligible(c)||!text||uncertain.has(selected)||!canOpen())return;
    if(!window.confirm('Send this WhatsApp reply to +'+c.phone+'?'))return;
    const stamp=epoch, phone=c.phone, requestId=crypto.randomUUID();
    sending=true;close.disabled=true;status.textContent='Sending…';update();renderList();
    try{const data=await api('whatsappReply',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone,text,requestId})},uid);
      if(stamp!==epoch||!dialog.open)return;
      if(data.status!=='accepted')throw new Error('SEND_OUTCOME_UNKNOWN');
      draft.value='';status.textContent='Accepted by Meta. Delivery is not yet confirmed.';await loadMessages(phone);
    }catch(e){
      if(!['AUTH_REQUIRED','INVALID_TOKEN','ADMIN_REQUIRED','WINDOW_CLOSED','NOT_CONTACTABLE','META_REJECTED'].includes(e.message))uncertain.set(phone,requestId);
      if(stamp===epoch&&dialog.open)status.textContent=errors[e.message]||'Send outcome unknown. Do not resend without verification.';
    }finally{if(stamp===epoch){sending=false;close.disabled=false;renderList();update();}}
  });
  auth.onAuthStateChanged(user=>{
    const allowed=user?.email?.trim().toLowerCase()===operator;
    open.hidden=!allowed;open.style.display=allowed?'':'none';
    if(!allowed){if(dialog.open)dialog.close();reset();close.disabled=false;}
  });
  update();
})();
