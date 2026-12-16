/* Bhavya Diagnostics — isolated WhatsApp inbox, phase 3.
 * Persistent shared conversation unread state comes only from authorized APIs.
 * Opening a visible conversation acknowledges its server-provided readThrough.
 */
(() => {
  'use strict';
  const origin = 'https://asia-south1-bhavya-care.cloudfunctions.net/';
  const operator = 'diagnosticsbhavya@gmail.com'; // UI visibility only; server checks UID.
  const auth = firebase.auth();
  const nav = document.querySelector('#adminAppWrapper .nav-right');
  if (!nav || document.getElementById('bh-wa-open')) return;
  const make = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  const button = text => { const e = make('button', text); e.type = 'button'; return e; };
  const open = button('WhatsApp Inbox');
  open.id = 'bh-wa-open'; open.className = 'btn-sm'; open.hidden = true;
  open.style.cssText = 'display:none;background:#087c5a;color:white';
  const badge=make('span','…','bh-wa-badge');
  badge.setAttribute('aria-hidden','true');open.append(badge);
  open.setAttribute('aria-label','WhatsApp Inbox — unread count loading');
  nav.prepend(open);
  const style = make('style', `
    #bh-wa-open .bh-wa-badge{display:inline-block;margin-left:7px;padding:2px 7px;border-radius:999px;background:#fff;color:#087c5a;font-size:12px;font-weight:800;min-width:18px;text-align:center}
    #bh-wa-open .bh-wa-badge[data-active=true]{background:#b91c1c;color:#fff}
    #bh-wa-dialog .wa-filter{border:1px solid #cbd5e1;border-radius:8px;padding:9px;font:inherit;background:white;color:#172b35}
    #bh-wa-dialog{box-sizing:border-box;width:min(1080px,96vw);max-height:90vh;max-height:90dvh;padding:18px;border:1px solid #cbd5e1;border-radius:16px;background:#fff;color:#172b35;font:14px system-ui,sans-serif;overflow:auto}
    #bh-wa-dialog::backdrop{background:rgba(15,23,42,.55)}
    #bh-wa-dialog button{cursor:pointer;border:1px solid #cbd5e1;border-radius:8px;padding:9px 12px;background:#fff;color:#172b35;text-align:left;font:inherit}
    #bh-wa-dialog button:disabled{opacity:.55;cursor:not-allowed}
    #bh-wa-dialog .wa-head{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
    #bh-wa-dialog .wa-head h2{margin:0 auto 0 0;font-size:20px}
    #bh-wa-dialog .wa-tools{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:12px 0}
    #bh-wa-dialog .wa-search{box-sizing:border-box;flex:1;min-width:140px;border:1px solid #cbd5e1;border-radius:8px;padding:9px;font:inherit}
    #bh-wa-dialog .wa-count{font-weight:600;color:#087c5a}
    #bh-wa-dialog .wa-grid{display:grid;grid-template-columns:minmax(180px,1fr) minmax(0,2fr);gap:12px}
    #bh-wa-dialog .wa-list,#bh-wa-dialog .wa-chat{border:1px solid #e2e8f0;border-radius:10px;padding:10px;min-width:0}
    #bh-wa-dialog .wa-list{max-height:55vh;overflow:auto}
    #bh-wa-dialog .wa-list button{display:block;width:100%;margin-bottom:6px;overflow-wrap:anywhere}
    #bh-wa-dialog .wa-list button[aria-pressed=true]{border-color:#087c5a;background:#e7f5ef}
    #bh-wa-dialog .wa-new{display:block;color:#087c5a;font-weight:700;font-size:12px;margin-top:4px}
    #bh-wa-dialog .wa-history{min-height:120px;max-height:38vh;overflow:auto;background:#f4f7f6;padding:10px;border-radius:8px}
    #bh-wa-dialog .wa-message{width:fit-content;max-width:88%;padding:9px 12px;margin:6px 0;background:white;border-radius:10px;white-space:pre-wrap;overflow-wrap:anywhere}
    #bh-wa-dialog .wa-out{margin-left:auto;background:#dff4e8}
    #bh-wa-dialog .wa-meta{font-size:11px;color:#52616c;margin-top:6px}
    #bh-wa-dialog textarea{box-sizing:border-box;width:100%;min-height:75px;resize:vertical;border:1px solid #cbd5e1;border-radius:8px;padding:10px;font:inherit;margin-top:10px}
    #bh-wa-dialog .wa-status{min-height:22px;overflow-wrap:anywhere}
    #bh-wa-dialog .wa-send{background:#087c5a;color:white}
    #bh-wa-dialog .wa-alert{color:#087c5a;font-weight:600;min-height:18px}
    @media(max-width:650px){#bh-wa-dialog{padding:12px}#bh-wa-dialog .wa-grid{grid-template-columns:1fr}#bh-wa-dialog .wa-list{max-height:22vh}#bh-wa-dialog .wa-history{max-height:35vh}#bh-wa-dialog button{min-height:40px}}
  `);
  document.head.append(style);
  const dialog = make('dialog'); dialog.id = 'bh-wa-dialog';
  dialog.setAttribute('aria-labelledby','bh-wa-title');
  const head = make('div',undefined,'wa-head');
  const heading = make('h2','WhatsApp Inbox'); heading.id='bh-wa-title';
  const refresh = button('Refresh'); const close = button('Close');
  head.append(heading,refresh,close);
  const notice = make('p','Text replies only • Up to 50 conversations per view • Latest 100 messages. Opening a chat marks the conversation read (shared inbox).');
  const tools = make('div',undefined,'wa-tools');
  const search = make('input',undefined,'wa-search'); search.type='search'; search.placeholder='Search name or phone'; search.setAttribute('aria-label','Search conversations');
  const auto = make('input'); auto.type='checkbox'; auto.checked=true;
  const autoLabel=make('label'); autoLabel.append(auto,document.createTextNode(' Auto refresh chats (15s)'));
  const count=make('span','','wa-count');
  const filter=make('select',undefined,'wa-filter');filter.setAttribute('aria-label','Conversation filter');
  const all=make('option','All chats');all.value='all';
  const unread=make('option','Unread chats');unread.value='unread';filter.append(all,unread);
  tools.append(search,filter,autoLabel,count);
  const alert=make('p','','wa-alert'); alert.setAttribute('role','status');
  const status=make('p','','wa-status'); status.setAttribute('role','status');
  const grid=make('div',undefined,'wa-grid');
  const list=make('div',undefined,'wa-list'); list.setAttribute('aria-label','Conversations');
  const chat=make('div',undefined,'wa-chat');
  const person=make('h3','Select a conversation');
  const history=make('div',undefined,'wa-history'); history.setAttribute('aria-label','Message history');
  const rule=make('p','');
  const draft=make('textarea'); draft.maxLength=4096; draft.placeholder='Type a text reply'; draft.setAttribute('aria-label','Reply');
  const send=button('Send reply'); send.className='wa-send';
  chat.append(person,history,rule,draft,send); grid.append(list,chat);
  dialog.append(head,notice,tools,alert,status,grid); document.body.append(dialog);
  let items=[], selected=null, busy=false, sending=false, epoch=0, chatEpoch=0;
  let timer=null, sessionUid=null, fresh=false, historyReady=false, messageKey='';
  let badgeTimer=null,badgeTicket=0,badgeBusy=false,globalUnread=null,mode='all',selectedRecord=null;
  let lastAck=null;
  const uncertain=new Map();
  const isCount=n=>Number.isSafeInteger(n)&&n>=0;
  const canOpen=()=>auth.currentUser?.email?.trim().toLowerCase()===operator;
  const current=()=>items.find(x=>x.phone===selected)||selectedRecord;
  const eligible=c=>!!c&&!c.optedOut&&Number.isFinite(c.lastIncomingAt)&&Date.now()<c.lastIncomingAt+86400000;
  const date=n=>Number.isFinite(n)?new Date(n).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'';
  const errors={AUTH_REQUIRED:'Please sign in again.',INVALID_TOKEN:'Session expired. Sign in again.',ADMIN_REQUIRED:'This account is not authorized for WhatsApp.',INBOX_UNAVAILABLE:'Inbox unavailable. Check backend logs.',UNREAD_UNAVAILABLE:'Unread status unavailable. Please refresh.',INVALID_READ_THROUGH:'Unread state changed. Refresh the conversation.',WINDOW_CLOSED:'24-hour reply window closed.',NOT_CONTACTABLE:'This contact cannot be messaged.',META_REJECTED:'Meta rejected the message. Check configuration before trying again.',SEND_OUTCOME_UNKNOWN:'Delivery outcome unknown. Verify before sending again.',REPLY_UNAVAILABLE:'Reply outcome could not be verified.'};
  const authErrors=['AUTH_REQUIRED','INVALID_TOKEN','ADMIN_REQUIRED','HTTP_401','HTTP_403'];
  function update(){
    const c=current(), blocked=uncertain.has(selected);
    draft.disabled=sending||blocked||!fresh||!historyReady||!eligible(c);
    send.disabled=draft.disabled||busy||!draft.value.trim();
    refresh.disabled=busy||sending;filter.disabled=busy||sending;
    close.disabled=sending;
    rule.textContent=blocked?'Previous send outcome needs verification. Do not resend blindly.':!c?'':!fresh||!historyReady?'Refresh and load messages before replying.':c.optedOut?'Contact opted out.':eligible(c)?'24-hour reply window open.':'24-hour reply window closed. Templates are not supported in this version.';
  }
  async function api(path, options={}, uid=auth.currentUser?.uid){
    const user=auth.currentUser;
    if(!user||user.uid!==uid||!canOpen())throw new Error('AUTH_REQUIRED');
    const token=await user.getIdToken();
    if(auth.currentUser?.uid!==uid||!canOpen())throw new Error('AUTH_REQUIRED');
    const response=await fetch(origin+path,{...options,cache:'no-store',credentials:'omit',headers:{...options.headers,Authorization:'Bearer '+token},signal:AbortSignal.timeout(options.method==='POST'?45000:20000)});
    let data;try{data=await response.json();}catch{throw new Error('HTTP_'+response.status);}
    if(!response.ok)throw new Error(data?.error||('HTTP_'+response.status));
    if(auth.currentUser?.uid!==uid||!canOpen())throw new Error('AUTH_REQUIRED');
    return data;
  }
  function paintBadge(){
    badge.textContent=globalUnread===null?'?':String(globalUnread);
    badge.dataset.active=String(globalUnread!==null&&globalUnread>0);
    const label=globalUnread===null?'Unread count unavailable':globalUnread+' unread chats';
    open.setAttribute('aria-label','WhatsApp Inbox — '+label);
    open.title=label;
    count.textContent=label+' (all conversations)';
  }
  function stopBadge(clear=false){
    if(badgeTimer!==null){clearInterval(badgeTimer);badgeTimer=null;}
    badgeTicket++;badgeBusy=false;
    if(clear){globalUnread=null;paintBadge();}
  }
  async function refreshBadge(force=false){
    if(!canOpen()||document.hidden||(!force&&badgeBusy))return;
    const uid=auth.currentUser?.uid,ticket=++badgeTicket;
    badgeBusy=true;
    try{
      const data=await api('whatsappUnread',{},uid);
      if(ticket!==badgeTicket||auth.currentUser?.uid!==uid||!canOpen())return;
      if(!isCount(data.unreadConversations))throw new Error('UNEXPECTED_RESPONSE');
      globalUnread=data.unreadConversations;paintBadge();
    }catch(e){
      if(ticket!==badgeTicket||auth.currentUser?.uid!==uid)return;
      globalUnread=null;paintBadge();
      if(authErrors.includes(e.message)){
        stopBadge(true);
        if(dialog.open)deny(e.message);
        else open.title=errors[e.message]||'WhatsApp access denied';
      }
    }finally{if(ticket===badgeTicket)badgeBusy=false;}
  }
  function startBadge(){
    if(badgeTimer!==null||document.hidden||!canOpen())return;
    refreshBadge();
    badgeTimer=setInterval(()=>refreshBadge(),15000);
  }
  function renderList(){
    const q=search.value.trim().toLowerCase(), digits=q.replace(/[^0-9]/g,'');
    // Keep the currently opened chat visible even if acknowledgement removes it
    // from the unread query or it falls outside the paged list.
    const candidates=selectedRecord&&!items.some(x=>x.phone===selected)
      ? [selectedRecord,...items]:items;
    const shown=candidates.filter(c=>(mode!=='unread'||c.unreadCount>0||c.phone===selected)).filter(c=>!q||String(c.name||'').toLowerCase().includes(q)||(digits&&/^[+\d\s()-]+$/.test(q)&&String(c.phone).includes(digits)));
    const scroll=list.scrollTop;
    list.replaceChildren();
    if(!shown.length)list.append(make('p',items.length?'No matching conversations.':'No conversations yet.'));
    for(const c of shown){
      const b=button((c.name||'WhatsApp contact')+' · +'+c.phone+(c.optedOut?' · Opted out':''));
      if(c.unreadCount>0)b.append(make('span',c.unreadCount+' unread message'+(c.unreadCount===1?'':'s'),'wa-new'));
      else if(mode==='unread'&&c.phone===selected)b.append(make('span','Open chat · read','wa-new'));
      b.disabled=sending||busy;b.setAttribute('aria-pressed',String(c.phone===selected));
      b.addEventListener('click',()=>select(c.phone));list.append(b);
    }
    list.scrollTop=scroll;
    paintBadge();
  }
  function renderMessages(messages,forceBottom){
    const key=JSON.stringify(messages.map(m=>[m.id,m.direction,m.type,m.text,m.at,m.status]));
    if(key===messageKey&&!forceBottom)return;
    const nearBottom=history.scrollHeight-history.scrollTop-history.clientHeight<70;
    const oldTop=history.scrollTop;
    history.replaceChildren();
    if(!messages.length)history.append(make('p','No messages yet.'));
    for(const m of messages){
      const b=make('div',m.type==='text'?(m.text||''):'['+(m.type||'unknown')+' — preview not supported]','wa-message'+(m.direction==='outgoing'?' wa-out':''));
      b.append(make('div',(m.direction==='outgoing'?'Outgoing':'Incoming')+' · '+date(m.at)+(m.status?' · '+m.status:''),'wa-meta'));history.append(b);
    }
    messageKey=key;history.scrollTop=forceBottom||nearBottom?history.scrollHeight:oldTop;
  }
  function valid(stamp,uid){return stamp===epoch&&dialog.open&&canOpen()&&auth.currentUser?.uid===uid;}
  function clearChat(){selected=null;selectedRecord=null;lastAck=null;historyReady=false;messageKey='';draft.value='';person.textContent='Select a conversation';history.replaceChildren();chatEpoch++;}
  function deny(error){
    stopBadge(true);reset();if(dialog.open)dialog.close();window.alert(errors[error]||'WhatsApp session is not authorized.');
  }
  async function loadMessages(phone,forceBottom=false){
    const stamp=epoch,req=++chatEpoch,uid=auth.currentUser?.uid;
    if(forceBottom){historyReady=false;history.replaceChildren(make('p','Loading messages…'));}
    try{
      const data=await api('whatsappInbox?phone='+encodeURIComponent(phone),{},uid);
      if(!valid(stamp,uid)||req!==chatEpoch||selected!==phone)return;
      if(!Array.isArray(data.messages))throw new Error('UNEXPECTED_RESPONSE');
      if(!isCount(data.readThrough))throw new Error('UNEXPECTED_RESPONSE');
      renderMessages(data.messages,forceBottom);historyReady=true;
      if(!document.hidden&&(!lastAck||lastAck.phone!==phone||lastAck.through<data.readThrough||current()?.unreadCount>0)){
        try{
          const receipt=await api('whatsappUnread',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone,readThrough:data.readThrough})},uid);
          if(!valid(stamp,uid)||req!==chatEpoch||selected!==phone)return;
          if(!isCount(receipt.unreadCount)||!isCount(receipt.readThrough))throw new Error('UNEXPECTED_RESPONSE');
          lastAck={phone,through:receipt.readThrough};
          if(selectedRecord)selectedRecord={...selectedRecord,unreadCount:receipt.unreadCount};
          items=items.map(c=>c.phone===phone?{...c,unreadCount:receipt.unreadCount}:c);
          alert.textContent='';
          // Refresh global count from server; never subtract locally.
          refreshBadge(true);
        }catch(e){
          if(!valid(stamp,uid)||req!==chatEpoch)return;
          if(authErrors.includes(e.message)){deny(e.message);return;}
          alert.textContent='Unread status not saved. Refresh to retry.';
        }
      }
    }catch(e){
      if(!valid(stamp,uid)||req!==chatEpoch)return;
      if(authErrors.includes(e.message)){deny(e.message);return;}
      historyReady=false;messageKey='';history.replaceChildren(make('p',errors[e.message]||'Unable to load messages. Refresh to try again.'));
    }finally{if(valid(stamp,uid)&&req===chatEpoch){renderList();update();}}
  }
  async function select(phone){
    if(sending||busy||!fresh||selected===phone&&historyReady)return;
    if(selected!==phone&&draft.value.trim()&&!window.confirm('Discard the unsent draft and switch conversation?'))return;
    const stamp=epoch,uid=auth.currentUser?.uid;
    if(selected!==phone){draft.value='';messageKey='';}
    selectedRecord=items.find(c=>c.phone===phone)||selectedRecord;
    selected=phone;lastAck=null;historyReady=false;busy=true;
    person.textContent=(current()?.name||'WhatsApp contact')+' · +'+phone;
    renderList();update();
    try{await loadMessages(phone,true);}finally{if(valid(stamp,uid)){busy=false;renderList();update();}}
  }
  async function load(background=false){
    if(busy||sending||!dialog.open||!canOpen()||(background&&document.hidden))return;
    const stamp=epoch,uid=auth.currentUser?.uid;busy=true;
    if(!background)status.textContent='Loading conversations…';
    update();renderList();
    try{
      const data=await api(mode==='unread'?'whatsappInbox?unread=1':'whatsappInbox',{},uid);
      if(!valid(stamp,uid))return;
      if(!Array.isArray(data.conversations)||!data.conversations.every(c=>isCount(c.unreadCount)))throw new Error('UNEXPECTED_RESPONSE');
      items=data.conversations;fresh=true;
      const latest=items.find(c=>c.phone===selected);
      if(latest)selectedRecord=latest;
      if(selected&&!latest&&mode==='unread'){
        // Read chats may disappear from the unread result. Refresh contact
        // metadata from the regular list if it is still among recent chats.
        const allData=await api('whatsappInbox',{},uid);
        if(!valid(stamp,uid))return;
        const match=Array.isArray(allData.conversations)&&allData.conversations.find(c=>c.phone===selected);
        if(match&&isCount(match.unreadCount))selectedRecord=match;
      }
      if(!current())clearChat();
      else person.textContent=(current().name||'WhatsApp contact')+' · +'+selected;
      status.textContent=items.length?'Updated '+date(Date.now()):mode==='unread'?'No unread conversations.':'No conversations yet.';
      refreshBadge();
      if(selected)await loadMessages(selected);
    }catch(e){
      if(!valid(stamp,uid))return;
      if(authErrors.includes(e.message)){deny(e.message);return;}
      fresh=false;historyReady=false;status.textContent=errors[e.message]||'Unable to refresh inbox. Retry with Refresh.';
    }finally{if(valid(stamp,uid)){busy=false;renderList();update();}}
  }
  function stop(){if(timer!==null){clearInterval(timer);timer=null;}}
  function start(){stop();if(dialog.open&&auto.checked&&!document.hidden&&canOpen())timer=setInterval(()=>load(true),15000);}
  function reset(){
    stop();epoch++;chatEpoch++;items=[];busy=false;sending=false;fresh=false;clearChat();
    mode='all';filter.value='all';search.value='';list.replaceChildren();status.textContent='';alert.textContent='';paintBadge();update();
  }
  function shut(){if(sending)return;if(draft.value.trim()&&!window.confirm('Close inbox and discard unsent draft?'))return;reset();if(dialog.open)dialog.close();}
  open.addEventListener('click',()=>{if(!canOpen()||dialog.open)return;reset();dialog.showModal();startBadge();start();load();});
  close.addEventListener('click',shut);
  dialog.addEventListener('cancel',e=>{e.preventDefault();shut();});
  dialog.addEventListener('close',()=>{if(!dialog.open)reset();});
  refresh.addEventListener('click',()=>{refreshBadge(true);load();});search.addEventListener('input',renderList);draft.addEventListener('input',update);
  filter.addEventListener('change',()=>{
    const next=filter.value;
    if(busy||sending){filter.value=mode;return;}
    if(draft.value.trim()&&!window.confirm('Discard the unsent draft and change chat filter?')){filter.value=mode;return;}
    clearChat();items=[];fresh=false;mode=next==='unread'?'unread':'all';alert.textContent='';load();
  });
  auto.addEventListener('change',()=>{start();if(auto.checked)load(true);});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){stop();stopBadge();}
    else {startBadge();if(dialog.open){start();if(auto.checked)load(true);update();}}
  });
  window.addEventListener('pagehide',()=>{stopBadge(true);reset();if(dialog.open)dialog.close();});
  window.addEventListener('pageshow',()=>{startBadge();});
  send.addEventListener('click',async()=>{
    const c=current(),text=draft.value.trim(),uid=auth.currentUser?.uid;
    if(sending||busy||!fresh||!historyReady||!eligible(c)||!text||text.length>4096||uncertain.has(selected)||!canOpen())return;
    if(!window.confirm('Send this WhatsApp reply to +'+c.phone+'?'))return;
    const stamp=epoch,phone=c.phone,requestId=crypto.randomUUID();
    sending=true;status.textContent='Sending…';update();renderList();
    try{
      const data=await api('whatsappReply',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone,text,requestId})},uid);
      if(!valid(stamp,uid))return;
      if(data.status!=='accepted')throw new Error('SEND_OUTCOME_UNKNOWN');
      draft.value='';status.textContent='Accepted by Meta. Delivery is not yet confirmed.';await loadMessages(phone,true);
    }catch(e){
      if(!['AUTH_REQUIRED','INVALID_TOKEN','ADMIN_REQUIRED','WINDOW_CLOSED','NOT_CONTACTABLE','META_REJECTED'].includes(e.message))uncertain.set(phone,requestId);
      if(!valid(stamp,uid))return;
      if(authErrors.includes(e.message)){deny(e.message);return;}
      status.textContent=errors[e.message]||'Send outcome unknown. Do not resend without verification.';
      if(['WINDOW_CLOSED','NOT_CONTACTABLE'].includes(e.message))fresh=false;
    }finally{if(valid(stamp,uid)){sending=false;renderList();update();}}
  });
  auth.onAuthStateChanged(user=>{
    const allowed=user?.email?.trim().toLowerCase()===operator;
    if(!allowed||sessionUid!==user?.uid){stopBadge(true);reset();if(dialog.open)dialog.close();}
    sessionUid=allowed?user.uid:null;
    open.hidden=!allowed;open.style.display=allowed?'':'none';
    if(allowed)startBadge();
  });
  paintBadge();update();
})();
