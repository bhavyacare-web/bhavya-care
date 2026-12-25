/* Bhavya Diagnostics — isolated WhatsApp inbox, phase 6B.
 * Persistent shared conversation unread state comes only from authorized APIs.
 * Opening a visible conversation acknowledges its server-provided readThrough.
 */
(() => {
  'use strict';
// V6B approved English (en) Utility templates, static login CTA.
// Keep the server and local preview catalogue in sync with approved Meta settings.
const TEMPLATE_URL = 'https://bhavyadiagnostics.com/patient_dashboard/patient_dashboard.html';
const TEMPLATE_LANGUAGE = 'en';
const TEMPLATES = Object.freeze({
  booking_confirmed: {title:'Booking Confirmed',button:'View Booking',fields:['name','booking','date','collection'],body:'Dear {{1}},\n\nYour booking with Bhavya Diagnostics has been successfully confirmed.\n\nBooking ID: {{2}}\nBooking Date: {{3}}\nSample Collection Date And Time : {{4}}\n\nYou can view your booking details by logging in to your patient account.\n\nFor any assistance regarding your booking, please reply to this message.\n\nThank you for choosing Bhavya Diagnostics.'},
  payment_confirmed: {title:'Payment Received',button:'View Booking',fields:['name','booking','amount','paymentAt','mode'],body:'Dear {{1}},\n\nWe have successfully received your payment for your booking with Bhavya Diagnostics.\n\nBooking ID: {{2}}\nAmount Paid: Rs. {{3}}\nPayment Date & Time: {{4}}\nPayment Mode: {{5}}\nPayment Status: Successful\n\nYou can view your booking and payment details by logging in to your patient account.\n\nFor any assistance regarding your payment, please reply to this message.\n\nThank you for choosing Bhavya Diagnostics.'},
  sample_collected: {title:'Sample Collection Confirmed',button:'Track Booking',fields:['name','booking','collection'],body:'Dear {{1}},\n\nYour sample has been successfully collected by Bhavya Diagnostics.\n\nBooking ID: {{2}}\nSample Collection Date & Time: {{3}}\n\nWe will notify you once your report is ready.\n\nYou can check your booking status by logging in to your patient account.\n\nFor any assistance, please reply to this message.\n\nThank you for choosing Bhavya Diagnostics.'},
  report_ready: {title:'Your Report Is Ready',button:'View Report',fields:['name','booking'],body:'Dear {{1}},\n\nYour report from Bhavya Diagnostics is now available.\n\nBooking ID: {{2}}\n\nYou can securely view and download your report by logging in to your patient account.\n\nPlease click the button below to access your report.\n\nFor any assistance regarding your report, please reply to this message.\n\nThank you for choosing Bhavya Diagnostics.'},
  appointment_reminder: {title:'Appointment Reminder',button:'View Appointment',fields:['name','booking','appointment','collectionType'],body:'Dear {{1}},\n\nThis is a friendly reminder about your upcoming appointment with Bhavya Diagnostics.\n\nBooking ID: {{2}}\nAppointment Date & Time: {{3}}\nCollection Type: {{4}}\n\nPlease be available at your scheduled appointment time.\n\nYou can view your appointment details by logging in to your patient account.\n\nIf you need any assistance or wish to reschedule your appointment, please reply to this message.\n\nThank you for choosing Bhavya Diagnostics.'}
});
const TEMPLATE_FIELDS = Object.freeze({
  name:{label:'Patient name',type:'text',max:100},booking:{label:'Booking ID',type:'text',max:40},
  date:{label:'Booking date (IST)',type:'date'},
  collection:{label:'Sample collection date and time (IST)',type:'datetime-local'},
  amount:{label:'Amount paid (INR)',type:'text',max:12},
  paymentAt:{label:'Payment date and time (IST)',type:'datetime-local'},
  mode:{label:'Payment mode',options:['UPI','Cash','Card','Bank Transfer','Wallet','Other']},
  appointment:{label:'Appointment date and time (IST)',type:'datetime-local'},
  collectionType:{label:'Collection type',options:['Home Collection','Centre Visit']}
});
function templateDate(value,withTime){
  const m=(withTime?/^(20\d\d)-(\d\d)-(\d\d)T(\d\d):(\d\d)$/:/^(20\d\d)-(\d\d)-(\d\d)$/).exec(value);
  if(!m)return null;
  const [,y,mo,d,h='00',min='00']=m;
  const year=Number(y),month=Number(mo),day=Number(d),hour=Number(h);
  const dt=new Date(Date.UTC(year,month-1,day,hour,Number(min)));
  if(dt.getUTCFullYear()!==year||dt.getUTCMonth()!==month-1||dt.getUTCDate()!==day||hour>23||Number(min)>59)return null;
  const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
  return day+' '+months[month-1]+' '+year+(withTime?', '+(hour%12||12)+':'+min+' '+(hour<12?'AM':'PM'):'');
}
function templateParams(name,values){
  if(typeof name!=='string'||!Object.hasOwn(TEMPLATES,name)||!Array.isArray(values))return null;
  const spec=TEMPLATES[name];if(values.length!==spec.fields.length)return null;
  const result=[];
  for(let i=0;i<values.length;i++){
    if(typeof values[i]!=='string'||values[i].length>120)return null;
    const v=values[i].trim(),field=spec.fields[i],def=TEMPLATE_FIELDS[field];
    let formatted=null;
    if(field==='name'&&v.length<=100&&/^[\p{L}\p{M}][\p{L}\p{M} .’'-]*$/u.test(v))formatted=v.replace(/ +/g,' ');
    if(field==='booking'&&/^ORD-[A-Za-z0-9-]{1,35}$/i.test(v))formatted=v.toUpperCase();
    if(field==='amount'&&/^\d{1,8}(?:\.\d{1,2})?$/.test(v)&&Number(v)>0)formatted=String(Number(v));
    if(def.type==='date'||def.type==='datetime-local')formatted=templateDate(v,def.type==='datetime-local');
    if(def.options?.includes(v))formatted=v;
    if(formatted===null)return null;
    result.push(formatted);
  }
  return result;
}
function templatePreview(name,params){
  const spec=TEMPLATES[name];
  return spec.title+'\n\n'+spec.body.replace(/\{\{(\d+)\}\}/g,(_,i)=>params[Number(i)-1])+'\n\nBhavya Diagnostics | Bahadurgarh\n['+spec.button+']';
}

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
  const fab = make('button');
  fab.id = 'bhvWaMobileFab';
  fab.type = 'button';
  fab.innerHTML = '<i class="fab fa-whatsapp" style="font-size:18px;"></i><span>WhatsApp Desk</span><span class="fab-badge">0</span>';
  fab.addEventListener('click', () => { window.location.href = 'wa_desk.html'; });
  /* Bottom floating WhatsApp Desk removed; top header #bh-wa-open remains active */
  const syncWaFab = () => {
    const visible = !open.hidden && open.style.display !== 'none';
    fab.classList.toggle('show-fab', visible);
    const fb = fab.querySelector('.fab-badge');
    if (fb) {
      const n = Number(badge.textContent || 0);
      fb.textContent = String(n);
      fb.style.display = n > 0 ? 'inline-block' : 'none';
    }
  };
  new MutationObserver(syncWaFab).observe(open, { attributes: true, subtree: true, characterData: true, childList: true });
  open.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopImmediatePropagation();
    window.location.href = 'wa_desk.html';
  }, true);

  const style = make('style', `
    #bhvWaMobileFab{display:none!important}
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
    #bh-wa-dialog .wa-list button[data-unread=true]{border-left:4px solid #087c5a;background:#f0faf5}
    #bh-wa-dialog .wa-template-fields{display:grid;gap:8px}
    #bh-wa-dialog .wa-template-fields label{display:grid;gap:4px}
    #bh-wa-dialog .wa-template-fields input,#bh-wa-dialog .wa-template-fields select{box-sizing:border-box;width:100%;padding:8px;border:1px solid #cbd5e1;border-radius:6px;background:white;color:#172b35;font:inherit}
    #bh-wa-dialog .wa-template-preview{white-space:pre-wrap;overflow-wrap:anywhere;background:white;border:1px solid #d3e6db;border-radius:8px;padding:10px}
    #bh-wa-dialog .wa-template-preview:empty{display:none}
    #bh-wa-dialog .wa-quick{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px}
    #bh-wa-dialog .wa-quick select{flex:1;min-width:140px;max-width:100%}
    #bh-wa-dialog .wa-new{display:block;color:#087c5a;font-weight:700;font-size:12px;margin-top:4px}
    #bh-wa-dialog .wa-history{min-height:120px;max-height:38vh;overflow:auto;background:#f4f7f6;padding:10px;border-radius:8px}
    #bh-wa-dialog .wa-message{width:fit-content;max-width:88%;padding:9px 12px;margin:6px 0;background:white;border-radius:10px;white-space:pre-wrap;overflow-wrap:anywhere}
    #bh-wa-dialog .wa-out{margin-left:auto;background:#dff4e8}
    #bh-wa-dialog .wa-meta{font-size:11px;color:#52616c;margin-top:6px}
    #bh-wa-dialog textarea{box-sizing:border-box;width:100%;min-height:75px;resize:vertical;border:1px solid #cbd5e1;border-radius:8px;padding:10px;font:inherit;margin-top:10px}
    #bh-wa-dialog .wa-status{min-height:22px;overflow-wrap:anywhere}
    #bh-wa-dialog .wa-send{background:#087c5a;color:white}
    #bh-wa-dialog .wa-media{border:1px solid #cbd5e1;background:#f0f9f5;padding:10px;margin-top:8px;border-radius:8px;overflow-wrap:anywhere}
    #bh-wa-dialog .wa-media[hidden]{display:none}
    #bh-wa-dialog .wa-media video{display:block;width:100%;max-height:300px;margin:8px 0;background:#101820;border-radius:6px}
    #bh-wa-dialog .wa-media audio{display:block;width:100%;margin:8px 0}
    #bh-wa-dialog .wa-compose-file{border:1px solid #d3e6db;background:#f7faf8;padding:10px;margin-top:9px;border-radius:8px;display:grid;gap:8px}
    #bh-wa-dialog .wa-compose-file input{max-width:100%;min-width:0;font:inherit}
    #bh-wa-dialog .wa-compose-file input[type=text]{padding:8px;border:1px solid #cbd5e1;border-radius:6px}
    #bh-wa-dialog .wa-media img{display:block;max-width:100%;max-height:300px;object-fit:contain;margin:8px auto;border-radius:6px}
    #bh-wa-dialog .wa-media a{display:inline-block;padding:9px 12px;margin:5px 8px 5px 0;border:1px solid #087c5a;border-radius:8px;color:#087c5a;font-weight:600;text-decoration:none;background:white}
    #bh-wa-dialog .wa-message .wa-file{display:block;margin-top:6px;color:#087c5a;font-size:12px;font-weight:600}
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
  const notice = make('p','Text, image/PDF and approved template replies • View audio, MP4 video, images and PDFs • Up to 50 chats and latest 100 messages. Opening a chat marks it read (shared inbox).');
  const tools = make('div',undefined,'wa-tools');
  const search = make('input',undefined,'wa-search'); search.type='search'; search.placeholder='Search name or phone'; search.setAttribute('aria-label','Search conversations');
  const auto = make('input'); auto.type='checkbox'; auto.checked=true;
  const autoLabel=make('label'); autoLabel.append(auto,document.createTextNode(' Auto refresh chats (15s)'));
  const count=make('span','','wa-count');
  const filter=make('select',undefined,'wa-filter');filter.setAttribute('aria-label','Conversation filter');
  const all=make('option','All chats');all.value='all';
  const unread=make('option','Unread chats');unread.value='unread';filter.append(all,unread);
  const sound=button('Sound OFF');sound.setAttribute('aria-pressed','false');
  sound.title='Enable notification sound for this open admin tab';
  const soundStatus=make('small','Sound is off.');soundStatus.setAttribute('role','status');
  tools.append(search,filter,autoLabel,count,sound,soundStatus);
  const alert=make('p','','wa-alert'); alert.setAttribute('role','status');
  const status=make('p','','wa-status'); status.setAttribute('role','status');
  const grid=make('div',undefined,'wa-grid');
  const list=make('div',undefined,'wa-list'); list.setAttribute('aria-label','Conversations');
  const chat=make('div',undefined,'wa-chat');
  const person=make('h3','Select a conversation');
  const history=make('div',undefined,'wa-history'); history.setAttribute('aria-label','Message history');
  const rule=make('p','');
  const draft=make('textarea'); draft.maxLength=4096; draft.placeholder='Type a text reply'; draft.setAttribute('aria-label','Reply');
  const quickReplies=[
    ['Greeting','Hello! Thank you for contacting Bhavya Diagnostics. How may we help you?'],
    ['Please share details','Please share your booking ID or let us know which service you are looking for.'],
    ['Collection preference','Would you prefer home sample collection or a visit to our centre?'],
    ['Checking request','Thank you. We are checking your request and will respond shortly.'],
    ['Patient account','You can sign in to your patient account to check your booking and report status.'],
    ['Thank you','Thank you for choosing Bhavya Diagnostics. Please let us know if you need any further assistance.']
  ];
  const quick=make('div',undefined,'wa-quick');
  const quickSelect=make('select',undefined,'wa-filter');quickSelect.setAttribute('aria-label','Quick reply');
  const placeholder=make('option','Choose quick reply');placeholder.value='';quickSelect.append(placeholder);
  for(const [i,[label]] of quickReplies.entries()){const option=make('option',label);option.value=String(i);quickSelect.append(option);}
  const quickInsert=button('Insert reply');quick.append(quickSelect,quickInsert);
  const resetQuick=()=>{quickSelect.value='';};
  const send=button('Send reply'); send.className='wa-send';
  const mediaBox=make('div',undefined,'wa-media');mediaBox.hidden=true;mediaBox.setAttribute('aria-label','Secure attachment');
  const attachBox=make('div',undefined,'wa-compose-file');
  const attachTitle=make('strong','Send image or PDF');
  const file=make('input');file.type='file';file.accept='image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf';
  file.setAttribute('aria-label','Choose image or PDF to send');
  const caption=make('input');caption.type='text';caption.maxLength=1024;caption.placeholder='Optional attachment caption';caption.setAttribute('aria-label','Attachment caption');
  const attachStatus=make('small','Images up to 5 MB • PDFs up to 10 MB');attachStatus.setAttribute('role','status');
  const sendFile=button('Send attachment');sendFile.className='wa-send';
  attachBox.append(attachTitle,file,caption,attachStatus,sendFile);
  const templateBox=make('div',undefined,'wa-compose-file');
  const templateTitle=make('strong','Send approved WhatsApp template');
  const templateSelect=make('select',undefined,'wa-filter');templateSelect.setAttribute('aria-label','Approved template');
  const noTemplate=make('option','Choose approved template');noTemplate.value='';templateSelect.append(noTemplate);
  for(const [key,spec] of Object.entries(TEMPLATES)){const opt=make('option',spec.title);opt.value=key;templateSelect.append(opt);}
  const templateFields=make('div',undefined,'wa-template-fields');
  const templateView=make('div','','wa-template-preview');
  const templateInfo=make('small','Select a template and enter verified booking details. Dates/times are IST.');
  const consent=make('input');consent.type='checkbox';consent.setAttribute('aria-label','Confirm patient consent and details');
  const consentLabel=make('label');consentLabel.append(consent,document.createTextNode(' I confirm this patient has agreed to receive WhatsApp updates, the recipient and booking details are correct, and this event is accurate.'));
  const sendTemplate=button('Send template');sendTemplate.className='wa-send';
  templateBox.append(templateTitle,templateSelect,templateFields,templateView,templateInfo,consentLabel,sendTemplate);
  let templateInputs=[];
  function resetTemplate(){templateSelect.value='';templateInputs=[];templateFields.replaceChildren();templateView.textContent='';consent.checked=false;}
  function chosenParams(){return templateParams(templateSelect.value,templateInputs.map(i=>i.value));}
  function drawTemplateFields(){
    templateInputs=[];templateFields.replaceChildren();consent.checked=false;
    if(!Object.hasOwn(TEMPLATES,templateSelect.value)){update();return;}
    for(const key of TEMPLATES[templateSelect.value].fields){
      const def=TEMPLATE_FIELDS[key],label=make('label',def.label);
      const input=make(def.options?'select':'input');input.setAttribute('aria-label',def.label);
      if(def.options){const opt=make('option','Choose…');opt.value='';input.append(opt);for(const value of def.options){const option=make('option',value);option.value=value;input.append(option);}}
      else{input.type=def.type;if(def.max)input.maxLength=def.max;}
      input.addEventListener('input',()=>{consent.checked=false;update();});
      input.addEventListener('change',()=>{consent.checked=false;update();});
      templateInputs.push(input);label.append(input);templateFields.append(label);
    }
    update();
  }
  templateSelect.addEventListener('change',drawTemplateFields);
  consent.addEventListener('change',update);
  chat.append(person,history,mediaBox,rule,quick,draft,send,attachBox,templateBox); grid.append(list,chat);
  dialog.append(head,notice,tools,alert,status,grid); document.body.append(dialog);
  let items=[], selected=null, busy=false, sending=false, epoch=0, chatEpoch=0;
  let timer=null, sessionUid=null, fresh=false, historyReady=false, messageKey='';
  let badgeTimer=null,badgeTicket=0,badgeBusy=false,globalUnread=null,mode='all',selectedRecord=null;
  let lastAck=null;
  let incomingTotal=null,signalAvailable=false,soundEnabled=false,audioContext=null,soundTicket=0;
  function paintSound(){
    sound.textContent=soundEnabled?'Sound ON':'Sound OFF';
    sound.setAttribute('aria-pressed',String(soundEnabled));
    soundStatus.textContent=soundEnabled?(signalAvailable?'Sound enabled in this tab.':'Waiting for notification signal…'):'Sound is off.';
  }
  function stopSound(){
    soundTicket++;soundEnabled=false;
    const context=audioContext;audioContext=null;
    if(context)try{context.close().catch(()=>{});}catch{}
    paintSound();
  }
  function beep(){
    const context=audioContext;
    if(!soundEnabled||!context||context.state!=='running'||document.hidden)return;
    try{
      const now=context.currentTime;
      for(const [offset,hz] of [[0,660],[0.15,880]]){
        const tone=context.createOscillator(),gain=context.createGain(),at=now+offset;
        tone.type='sine';tone.frequency.value=hz;
        gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(0.12,at+0.025);
        gain.gain.exponentialRampToValueAtTime(0.001,at+0.12);
        tone.connect(gain);gain.connect(context.destination);tone.start(at);tone.stop(at+0.13);
      }
    }catch{}
  }
  sound.addEventListener('click',async()=>{
    if(!canOpen())return;
    if(soundEnabled||audioContext){stopSound();return;}
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio){soundStatus.textContent='Sound not supported by this browser.';return;}
    const ticket=++soundTicket;
    try{
      audioContext=new Audio();await audioContext.resume();
      if(ticket!==soundTicket||!canOpen())return;
      if(audioContext.state!=='running')throw Error('AUDIO_BLOCKED');
      soundEnabled=true;paintSound();beep();
    }catch{if(ticket===soundTicket){stopSound();soundStatus.textContent='Could not enable sound. Click again to retry.';}}
  });
  let mediaTicket=0,mediaController=null,mediaUrl=null;
  const mediaTypes={'image/jpeg':'jpg','image/png':'png','application/pdf':'pdf','audio/ogg':'ogg','audio/mpeg':'mp3','audio/mp4':'m4a','audio/aac':'aac','video/mp4':'mp4'};
  const sendTypes=new Set(['image/jpeg','image/png','application/pdf']);
  const mediaLimit=mime=>mime.startsWith('image/')?5*1024*1024:10*1024*1024;
  const pickedFile=()=>file.files?.[0]||null;
  const fileAllowed=f=>!!f&&sendTypes.has(f.type)&&f.size>0&&f.size<=mediaLimit(f.type);
  function clearFile(){file.value='';caption.value='';attachStatus.textContent='Images up to 5 MB • PDFs up to 10 MB';}
  const hasDraft=()=>!!(draft.value.trim()||pickedFile()||caption.value.trim()||templateSelect.value);
  const mediaErrors={
    MEDIA_NOT_FOUND:'Attachment not available. Old messages may not contain a media reference.',
    MEDIA_EXPIRED_OR_UNAVAILABLE:'Media is no longer available from WhatsApp. Ask the sender to resend it if needed.',
    MEDIA_TOO_LARGE:'File exceeds the current limit (images 5 MB; PDFs, audio and video 10 MB).',
    MEDIA_INTEGRITY_FAILED:'Attachment verification failed. File was not opened.',
    MEDIA_TYPE_MISMATCH:'Unsupported or mismatched file type.',
    MEDIA_METADATA_MISMATCH:'Attachment metadata could not be verified.',
    MEDIA_AUTH_UNAVAILABLE:'Media authorization unavailable. Ask the administrator to verify runtime permissions.',
    MEDIA_UNAVAILABLE:'Unable to load attachment. Retry using View / Download.'
  };
  function supportedMedia(m){
    return ['incoming','outgoing'].includes(m?.direction)&&['image','document','audio','video'].includes(m.type)&&
      /^[a-f0-9]{64}$/.test(m.id||'')&&Object.hasOwn(mediaTypes,m.media?.mime);
  }
  function clearMedia(){
    mediaTicket++;
    if(mediaController){mediaController.abort();mediaController=null;}
    for(const player of mediaBox.querySelectorAll?.('audio,video')||[]){try{player.pause();player.removeAttribute('src');player.load();}catch{}}
    if(mediaUrl){URL.revokeObjectURL(mediaUrl);mediaUrl=null;}
    mediaBox.replaceChildren();mediaBox.hidden=true;
  }
  function safeFileName(value,mime){
    const ext=mediaTypes[mime];
    const stem=typeof value==='string'?value.replace(/[^a-zA-Z0-9 ._-]/g,'_').replace(/\.[^.]*$/,'').replace(/^[ .]+|[ .]+$/g,'').slice(0,100):'';
    return (stem||'whatsapp-attachment')+'.'+ext;
  }
  async function viewMedia(m,phone){
    if(!supportedMedia(m)||!canOpen()||!dialog.open||selected!==phone||document.hidden)return;
    clearMedia();
    const stamp=epoch,uid=auth.currentUser?.uid,ticket=mediaTicket;
    const controller=new AbortController();mediaController=controller;
    const timeout=setTimeout(()=>controller.abort(),50000);
    const stillValid=()=>valid(stamp,uid)&&selected===phone&&mediaTicket===ticket&&!document.hidden;
    const dismiss=button('Close attachment');dismiss.addEventListener('click',clearMedia);
    const title=make('strong',safeFileName(m.media.filename,m.media.mime));
    const feedback=make('p','Loading securely…');feedback.setAttribute('role','status');
    mediaBox.hidden=false;mediaBox.append(title,dismiss,feedback);
    try{
      const user=auth.currentUser;
      const token=await user.getIdToken();
      if(!stillValid())return;
      const response=await fetch(origin+'whatsappMedia?phone='+encodeURIComponent(phone)+'&message='+encodeURIComponent(m.id),
        {cache:'no-store',credentials:'omit',headers:{Authorization:'Bearer '+token},signal:controller.signal});
      if(!stillValid())return;
      if(!response.ok){
        let data;try{data=await response.json();}catch{}
        throw new Error(data?.error||('HTTP_'+response.status));
      }
      if(response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!==m.media.mime)throw new Error('MEDIA_TYPE_MISMATCH');
      const blob=await response.blob();
      if(!stillValid())return;
      const limit=mediaLimit(m.media.mime);
      if(blob.size<=0||blob.size>limit)throw new Error('MEDIA_TOO_LARGE');
      if(blob.type!==m.media.mime)throw new Error('MEDIA_TYPE_MISMATCH');
      mediaUrl=URL.createObjectURL(blob);
      feedback.textContent='Attachment loaded. Close when no longer needed.';
      if(m.media.mime.startsWith('image/')){
        const img=make('img');img.alt='WhatsApp attachment';img.src=mediaUrl;mediaBox.append(img);
        img.addEventListener('error',()=>{if(stillValid())feedback.textContent='Image could not be decoded. Download only if you trust the sender.';});
      }else if(m.media.mime.startsWith('audio/')||m.media.mime.startsWith('video/')){
        const player=make(m.media.mime.startsWith('audio/')?'audio':'video');
        player.controls=true;player.preload='metadata';player.playsInline=true;player.src=mediaUrl;
        player.addEventListener('error',()=>{if(stillValid())feedback.textContent='Browser could not play this codec. You can download the file.';});
        mediaBox.append(player);
      }else{
        const preview=make('a','Open PDF in new tab');preview.href=mediaUrl;preview.target='_blank';preview.rel='noopener noreferrer';mediaBox.append(preview);
      }
      const download=make('a','Download');download.href=mediaUrl;download.download=safeFileName(m.media.filename,m.media.mime);mediaBox.append(download);
    }catch(e){
      if(!stillValid())return;
      if(authErrors.includes(e.message)){deny(e.message);return;}
      feedback.textContent=mediaErrors[e.message]||'Attachment could not be loaded. Retry.';
    }finally{
      clearTimeout(timeout);
      if(mediaTicket===ticket)mediaController=null;
    }
  }
  const uncertain=new Map();
  const isCount=n=>Number.isSafeInteger(n)&&n>=0;
  let staffWaAllowed=false;
  const canOpen=()=>{const u=auth.currentUser;if(!u||!u.email)return false;const em=u.email.trim().toLowerCase();return em===operator||((staffWaAllowed||window.__bhvWaManageAllowed===true)&&window.__bhvWaManageUid===u.uid);};
  const current=()=>items.find(x=>x.phone===selected)||selectedRecord;
  const eligible=c=>!!c&&!c.optedOut&&Number.isFinite(c.lastIncomingAt)&&Date.now()<c.lastIncomingAt+86400000;
  const date=n=>Number.isFinite(n)?new Date(n).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'';
  const errors={AUTH_REQUIRED:'Please sign in again.',INVALID_TOKEN:'Session expired. Sign in again.',ADMIN_REQUIRED:'This account is not authorized for WhatsApp.',INBOX_UNAVAILABLE:'Inbox unavailable. Check backend logs.',UNREAD_UNAVAILABLE:'Unread status unavailable. Please refresh.',INVALID_READ_THROUGH:'Unread state changed. Refresh the conversation.',WINDOW_CLOSED:'24-hour reply window closed.',NOT_CONTACTABLE:'This contact cannot be messaged.',META_REJECTED:'Meta rejected the message. Check configuration before trying again.',SEND_OUTCOME_UNKNOWN:'Delivery outcome unknown. Verify before sending again.',REPLY_UNAVAILABLE:'Reply outcome could not be verified.'};
  const authErrors=['AUTH_REQUIRED','INVALID_TOKEN','ADMIN_REQUIRED','HTTP_401','HTTP_403'];
  function update(){
    const c=current(), blocked=uncertain.has(selected);
    draft.disabled=sending||blocked||!fresh||!historyReady||!eligible(c);
    send.disabled=draft.disabled||busy||!draft.value.trim();
    file.disabled=caption.disabled=draft.disabled||busy;
    sendFile.disabled=file.disabled||!fileAllowed(pickedFile());

    quickSelect.disabled=draft.disabled||busy;
    quickInsert.disabled=quickSelect.disabled||quickSelect.value===''||!Object.hasOwn(quickReplies,quickSelect.value);
    const templateDisabled=sending||busy||blocked||!fresh||!historyReady||!c||c.optedOut||!canOpen();
    templateSelect.disabled=templateDisabled;
    for(const input of templateInputs)input.disabled=templateDisabled;
    const params=chosenParams();
    templateView.textContent=params?templatePreview(templateSelect.value,params)+'\n'+TEMPLATE_URL:'';
    consent.disabled=templateDisabled||!params;
    sendTemplate.disabled=templateDisabled||!params||!consent.checked;
    refresh.disabled=busy||sending;filter.disabled=busy||sending;
    close.disabled=sending;
    rule.textContent=blocked?'Previous send outcome needs verification. Do not resend blindly.':!c?'':!fresh||!historyReady?'Refresh and load messages before replying.':c.optedOut?'Contact opted out.':eligible(c)?'24-hour reply window open.':'24-hour reply window closed. Use an approved template if the patient has consented.';
  }
  async function api(path, options={}, uid=auth.currentUser?.uid){
    const user=auth.currentUser;
    if(!user||user.uid!==uid||!canOpen())throw new Error('AUTH_REQUIRED');
    const token=await user.getIdToken();
    if(auth.currentUser?.uid!==uid||!canOpen())throw new Error('AUTH_REQUIRED');
    const response=await fetch(origin+path,{...options,cache:'no-store',credentials:'omit',headers:{...options.headers,Authorization:'Bearer '+token},signal:AbortSignal.timeout(path==='whatsappSendMedia'?55000:options.method==='POST'?45000:20000)});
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
      const data=await api('whatsappUnread?signal=1',{},uid);
      if(ticket!==badgeTicket||auth.currentUser?.uid!==uid||!canOpen())return;
      if(!isCount(data.unreadConversations))throw new Error('UNEXPECTED_RESPONSE');
      globalUnread=data.unreadConversations;paintBadge();
      signalAvailable=isCount(data.incomingTotal);
      if(signalAvailable){
        const previous=incomingTotal;incomingTotal=data.incomingTotal;
        if(previous!==null&&incomingTotal>previous)beep();
      }
      paintSound();
    }catch(e){
      if(ticket!==badgeTicket||auth.currentUser?.uid!==uid)return;
      globalUnread=null;signalAvailable=false;paintBadge();paintSound();
      if(authErrors.includes(e.message)){
        stopSound();incomingTotal=null;signalAvailable=false;stopBadge(true);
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
      const tierLbl=c.patientTier==='vip'?' [VIP]':c.patientTier==='pending'?' [VIP Pending]':c.patientTier==='expired'?' [VIP Expired]':c.patientTier==='basic'?' [Basic]':c.patientTier==='new'?' [New]':'';
      const ordLbl=c.patientKind==='old'&&c.totalOrders>0?' ['+c.totalOrders+' Orders]':'';
      const staffLbl=(c.needsStaff||c.tag==='needs_staff')?' [NEEDS STAFF]':'';
      const b=button((c.name||'WhatsApp contact')+' · +'+c.phone+tierLbl+ordLbl+staffLbl+(c.optedOut?' · Opted out':''));
      b.dataset.unread=String(c.unreadCount>0);
      if(c.unreadCount>0)b.append(make('span',c.unreadCount+' unread message'+(c.unreadCount===1?'':'s'),'wa-new'));
      else if(mode==='unread'&&c.phone===selected)b.append(make('span','Open chat · read','wa-new'));
      b.disabled=sending||busy;b.setAttribute('aria-pressed',String(c.phone===selected));
      b.addEventListener('click',()=>select(c.phone));list.append(b);
    }
    list.scrollTop=scroll;
    paintBadge();
  }
  function renderMessages(messages,forceBottom){
    const key=JSON.stringify(messages.map(m=>[m.id,m.direction,m.type,m.text,m.at,m.status,m.media]));
    if(key===messageKey&&!forceBottom)return;
    const nearBottom=history.scrollHeight-history.scrollTop-history.clientHeight<70;
    const oldTop=history.scrollTop;
    history.replaceChildren();
    if(!messages.length)history.append(make('p','No messages yet.'));
    for(const m of messages){
      const available=supportedMedia(m);
      const label=available?(m.media.mime==='application/pdf'?'PDF document':m.media.mime.startsWith('audio/')?(m.media.voice?'Voice note':'Audio'):m.media.mime.startsWith('video/')?'Video':'Image')+' · '+safeFileName(m.media.filename,m.media.mime):
        ['text','template'].includes(m.type)?(m.text||''):'['+(m.type||'unknown')+' — attachment not available or unsupported]';
      const b=make('div',label,'wa-message'+(m.direction==='outgoing'?' wa-out':''));
      if(available){
        if(m.media.caption)b.append(make('div',m.media.caption,'wa-meta'));
        const action=button('View / Download');action.className='wa-file';
        const phone=selected;action.addEventListener('click',()=>viewMedia(m,phone));b.append(action);
      }
      b.append(make('div',(m.direction==='outgoing'?'Outgoing':'Incoming')+' · '+date(m.at)+(m.status?' · '+m.status:''),'wa-meta'));history.append(b);
    }
    messageKey=key;history.scrollTop=forceBottom||nearBottom?history.scrollHeight:oldTop;
  }
  function valid(stamp,uid){return stamp===epoch&&dialog.open&&canOpen()&&auth.currentUser?.uid===uid;}
  function clearChat(){clearMedia();clearFile();resetQuick();resetTemplate();selected=null;selectedRecord=null;lastAck=null;historyReady=false;messageKey='';draft.value='';person.textContent='Select a conversation';history.replaceChildren();chatEpoch++;}
  function deny(error){
    stopSound();incomingTotal=null;signalAvailable=false;stopBadge(true);reset();if(dialog.open)dialog.close();window.alert(errors[error]||'WhatsApp session is not authorized.');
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
    if(selected!==phone&&hasDraft()&&!window.confirm('Discard the unsent draft/attachment and switch conversation?'))return;
    const stamp=epoch,uid=auth.currentUser?.uid;
    if(selected!==phone){clearMedia();clearFile();resetQuick();resetTemplate();draft.value='';messageKey='';}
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
  function shut(){if(sending)return;if(hasDraft()&&!window.confirm('Close inbox and discard unsent draft/attachment?'))return;reset();if(dialog.open)dialog.close();}
  open.addEventListener('click',()=>{if(!canOpen()||dialog.open)return;reset();dialog.showModal();startBadge();start();load();});
  close.addEventListener('click',shut);
  dialog.addEventListener('cancel',e=>{e.preventDefault();shut();});
  dialog.addEventListener('close',()=>{if(!dialog.open)reset();});
  refresh.addEventListener('click',()=>{refreshBadge(true);load();});search.addEventListener('input',renderList);draft.addEventListener('input',update);
  quickSelect.addEventListener('change',update);
  quickInsert.addEventListener('click',()=>{
    if(!canOpen()||quickInsert.disabled||!Object.hasOwn(quickReplies,quickSelect.value))return;
    const text=quickReplies[Number(quickSelect.value)][1];
    const next=draft.value?draft.value+'\n'+text:text;
    if(next.length>draft.maxLength){status.textContent='Quick reply would exceed the text limit. Edit the draft first.';return;}
    draft.value=next;resetQuick();update();
  });
  filter.addEventListener('change',()=>{
    const next=filter.value;
    if(busy||sending){filter.value=mode;return;}
    if(hasDraft()&&!window.confirm('Discard the unsent draft/attachment and change chat filter?')){filter.value=mode;return;}
    clearChat();items=[];fresh=false;mode=next==='unread'?'unread':'all';alert.textContent='';load();
  });
  auto.addEventListener('change',()=>{start();if(auto.checked)load(true);});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){stop();stopBadge();if(mediaController)clearMedia();}
    else {startBadge();if(dialog.open){start();if(auto.checked)load(true);update();}}
  });
  window.addEventListener('pagehide',()=>{stopSound();incomingTotal=null;signalAvailable=false;stopBadge(true);reset();if(dialog.open)dialog.close();});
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
  file.addEventListener('change',()=>{
    const f=pickedFile();
    if(f&&!fileAllowed(f)){clearFile();attachStatus.textContent='Choose JPEG/PNG up to 5 MB or PDF up to 10 MB.';}
    else attachStatus.textContent=f?safeFileName(f.name,f.type)+' · '+Math.ceil(f.size/1024)+' KB':'Images up to 5 MB • PDFs up to 10 MB';
    update();
  });
  caption.addEventListener('input',update);
  async function encodeFile(f){
    const bytes=new Uint8Array(await f.arrayBuffer());
    if(bytes.length!==f.size||bytes.length>mediaLimit(f.type))throw Error('INVALID_MEDIA_DATA');
    const chunks=[];
    for(let i=0;i<bytes.length;i+=32768)chunks.push(String.fromCharCode(...bytes.subarray(i,i+32768)));
    return btoa(chunks.join(''));
  }
  sendFile.addEventListener('click',async()=>{
    const c=current(),f=pickedFile(),uid=auth.currentUser?.uid;
    if(sending||busy||!fresh||!historyReady||!eligible(c)||!fileAllowed(f)||uncertain.has(selected)||!canOpen()||caption.value.length>1024)return;
    const name=safeFileName(f.name,f.type),text=caption.value.trim();
    if(!window.confirm('Send '+name+' to +'+c.phone+'? Confirm the recipient is authorized to receive this file.'))return;
    const stamp=epoch,phone=c.phone,requestId=crypto.randomUUID();
    let submitted=false;
    sending=true;status.textContent='Preparing attachment…';update();renderList();
    try{
      const base64=await encodeFile(f);
      if(!valid(stamp,uid)||selected!==phone)return;
      status.textContent='Sending attachment…';submitted=true;
      const data=await api('whatsappSendMedia',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({phone,requestId,mime:f.type,filename:name,caption:text,base64})},uid);
      if(!valid(stamp,uid)||selected!==phone)return;
      if(data.status!=='accepted')throw new Error('SEND_OUTCOME_UNKNOWN');
      clearFile();status.textContent='Attachment accepted by Meta. Delivery is not yet confirmed.';await loadMessages(phone,true);
    }catch(e){
      const safeFailure=['AUTH_REQUIRED','INVALID_TOKEN','ADMIN_REQUIRED','MEDIA_AUTH_UNAVAILABLE','WINDOW_CLOSED','NOT_CONTACTABLE','META_REJECTED','MEDIA_UPLOAD_FAILED','INVALID_MEDIA_DATA','MEDIA_TYPE_MISMATCH','MEDIA_TOO_LARGE','INVALID_REQUEST','CONFIG_REQUIRED'];
      if(submitted&&!safeFailure.includes(e.message))uncertain.set(phone,requestId);
      if(!valid(stamp,uid))return;
      if(authErrors.includes(e.message)){deny(e.message);return;}
      status.textContent=errors[e.message]||mediaErrors[e.message]||(e.message==='MEDIA_UPLOAD_FAILED'?'Upload failed; no message was sent. Try again.':
        !submitted?'Unable to read selected file. Choose it again.':'Send outcome unknown or unavailable. Verify before sending again.');
      if(['WINDOW_CLOSED','NOT_CONTACTABLE'].includes(e.message))fresh=false;
    }finally{if(valid(stamp,uid)){sending=false;renderList();update();}}
  });
  sendTemplate.addEventListener('click',async()=>{
    const c=current(),name=templateSelect.value,params=chosenParams(),uid=auth.currentUser?.uid;
    if(sendTemplate.disabled||sending||busy||!fresh||!historyReady||!c||c.optedOut||!params||!consent.checked||!canOpen()||uncertain.has(selected))return;
    const values=templateInputs.map(i=>i.value),phone=c.phone,stamp=epoch;
    if(!window.confirm('Send '+TEMPLATES[name].title+' to +'+phone+'? Verify the patient consent, booking and event. Meta template charges may apply.'))return;
    sending=true;status.textContent='Sending approved template…';update();renderList();
    try{
      const data=await api('whatsappSendTemplate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone,template:name,values,consentConfirmed:true})},uid);
      if(!valid(stamp,uid)||selected!==phone)return;
      if(data.status!=='accepted')throw Error('SEND_OUTCOME_UNKNOWN');
      resetTemplate();status.textContent=data.duplicate?'This exact template was already accepted. No new message sent.':'Template accepted by Meta. Delivery is not yet confirmed.';
      await loadMessages(phone,true);
    }catch(e){
      const safe=['AUTH_REQUIRED','INVALID_TOKEN','ADMIN_REQUIRED','MEDIA_AUTH_UNAVAILABLE','NOT_CONTACTABLE','INVALID_TEMPLATE','CONSENT_REQUIRED','META_REJECTED','CONFIG_REQUIRED','TEMPLATE_UNAVAILABLE'];
      if(!safe.includes(e.message))uncertain.set(phone,'template');
      if(!valid(stamp,uid))return;
      if(authErrors.includes(e.message)){deny(e.message);return;}
      consent.checked=false;
      status.textContent=errors[e.message]||mediaErrors[e.message]||({INVALID_TEMPLATE:'Check all template fields.',CONSENT_REQUIRED:'Confirm the patient consent.',TEMPLATE_UNAVAILABLE:'Template service unavailable. Check configuration.',TEMPLATE_OUTCOME_UNKNOWN:'An identical send is pending or uncertain. Verify delivery; do not resend.'}[e.message])||'Template send outcome unknown. Verify before trying again.';
      if(e.message==='NOT_CONTACTABLE')fresh=false;
    }finally{if(valid(stamp,uid)){sending=false;renderList();update();}}
  });
  auth.onAuthStateChanged(user=>{
    const allowed=user?.email?.trim().toLowerCase()===operator;
    if(!allowed||sessionUid!==user?.uid){stopSound();incomingTotal=null;signalAvailable=false;stopBadge(true);reset();if(dialog.open)dialog.close();}
    sessionUid=allowed?user.uid:null;
    open.hidden=!allowed;open.style.display=allowed?'':'none';
    if(allowed)startBadge();
  });
  window.bhvSyncWhatsappInboxAccess=function(uid,allowed){
    const cur=auth.currentUser;
    const isMainOp=!!(cur&&cur.email&&cur.email.trim().toLowerCase()===operator);
    staffWaAllowed=!!(allowed&&cur&&uid&&cur.uid===uid);
    const ok=isMainOp||staffWaAllowed;
    sessionUid=ok&&cur?cur.uid:null;
    open.hidden=!ok;open.style.display=ok?'':'none';
    if(ok){
      startBadge();update();
    }else{
      stopSound();incomingTotal=null;signalAvailable=false;stopBadge(true);reset();
      if(dialog.open)dialog.close();
      update();
    }
  };
  if(auth.currentUser&&window.__bhvWaManageUid===auth.currentUser.uid&&window.__bhvWaManageAllowed===true){
    window.bhvSyncWhatsappInboxAccess(auth.currentUser.uid,true);
  }
  paintBadge();update();
})();
