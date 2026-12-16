/* Bhavya Diagnostics V6C — patient-only browser handoff.
 * Never attempts a background app launch or copies credentials.
 * PWA link capture stays controlled by Android; no manifest/WhatsApp changes.
 */
(() => {
  'use strict';
  const DASH_PATH='/patient_dashboard/patient_dashboard.html';
  const DASH_URL='https://bhavyadiagnostics.com'+DASH_PATH;
  const current=new URL(location.href);
  const isDashboard=current.pathname===DASH_PATH;
  const isLogin=(current.pathname==='/'||current.pathname==='/index.html')&&current.searchParams.get('from')==='patient-dashboard';
  if(!isDashboard&&!isLogin)return;
  if(!['https://bhavyadiagnostics.com','https://www.bhavyadiagnostics.com'].includes(current.origin))return;
  const ua=navigator.userAgent||'';
  const android=/Android/i.test(ua);
  const ios=/iPhone|iPad|iPod/i.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const standalone=()=>navigator.standalone===true||['standalone','fullscreen','minimal-ui'].some(mode=>window.matchMedia('(display-mode: '+mode+')').matches);
  const chromeRequested=current.searchParams.get('browser')==='chrome';
  // This marker describes a user-requested handoff, not proof of browser identity.
  const canOfferBrowser=(android||ios)&&!standalone()&&!chromeRequested;
  if(!isLogin&&!canOfferBrowser)return;
  const mount=()=>{
    if(document.getElementById('bhavya-browser-help'))return;
    // Recheck display mode at mount; installed app needs no browser prompt.
    if(!isLogin&&standalone())return;
    const el=(tag,text,cls)=>{
      const node=document.createElement(tag);
      if(text!==undefined)node.textContent=text;
      if(cls)node.className=cls;
      return node;
    };
    const styles=el('style',`
      #bhavya-browser-help{position:fixed;z-index:10020;left:12px;right:12px;bottom:calc(82px + env(safe-area-inset-bottom,0px));max-width:390px;margin-left:auto;box-sizing:border-box;padding:14px;background:#fff;border:1px solid #c7d8ed;border-radius:15px;box-shadow:0 8px 30px #091e4233;color:#172b4d;font:14px/1.45 system-ui,sans-serif}
      #bhavya-browser-help *{box-sizing:border-box}
      #bhavya-browser-help .bhc-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
      #bhavya-browser-help h2{font-size:16px;margin:0}
      #bhavya-browser-help p{margin:8px 0}
      #bhavya-browser-help button,#bhavya-browser-help a{font:inherit;border:1px solid #c7d8ed;background:#fff;color:#0056b3;border-radius:8px;padding:9px 11px;text-decoration:none;cursor:pointer;min-height:40px}
      #bhavya-browser-help .bhc-primary{background:#0056b3;color:white;border-color:#0056b3;font-weight:700}
      #bhavya-browser-help .bhc-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
      #bhavya-browser-help input{width:100%;font:12px system-ui,sans-serif;padding:8px;margin-top:8px;border:1px solid #c7d8ed;border-radius:6px;color:#172b4d}
      #bhavya-browser-help [hidden]{display:none!important}
      #bhavya-browser-help .bhc-feedback{font-size:12px;color:#526079}
    `);
    document.head.append(styles);
    const panel=el('aside');panel.id='bhavya-browser-help';panel.setAttribute('aria-label','Patient dashboard access');
    const head=el('div',undefined,'bhc-head');
    const title=el('h2',isLogin?'Patient Dashboard Login':'Open Patient Dashboard');
    const close=el('button','Close');close.type='button';close.setAttribute('aria-label','Close browser help');
    close.addEventListener('click',()=>{panel.remove();styles.remove();});
    head.append(title,close);panel.append(head);
    panel.append(el('p',isLogin?'Sign in with your registered mobile number and OTP to access bookings and reports.':'If you opened this link inside WhatsApp, use your browser for the best login experience.'));
    const actions=el('div',undefined,'bhc-actions');
    if(canOfferBrowser){
      if(android){
        const chrome=el('a','Open in Chrome','bhc-primary');
        // Explicit user click only. If the app cannot be opened, keep the
        // public HTTPS URL as fallback; the original approved CTA never changes.
        const intentTarget='bhavyadiagnostics.com'+DASH_PATH+'?browser=chrome';
        chrome.href='intent://'+intentTarget+'#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url='+encodeURIComponent(DASH_URL)+';end';
        actions.append(chrome);
      }else{
        panel.append(el('p','On iPhone, use the browser menu or copy the link into Chrome if it is installed.'));
      }
    }
    if(isLogin){
      const login=el('button','Login / Sign Up','bhc-primary');login.type='button';
      login.addEventListener('click',()=>{
        if(typeof window.openPatientLogin==='function'){
          try{window.openPatientLogin();panel.remove();styles.remove();}catch{feedback.textContent='Use the Login / Sign Up button on the homepage.';}
        }else feedback.textContent='Use the Login / Sign Up button on the homepage.';
      });
      actions.append(login);
    }
    const copy=el('button','Copy Dashboard Link');copy.type='button';actions.append(copy);
    const field=el('input');field.type='text';field.readOnly=true;field.value=DASH_URL;field.hidden=true;field.setAttribute('aria-label','Patient Dashboard public link');
    const feedback=el('p','','bhc-feedback');feedback.setAttribute('role','status');
    copy.addEventListener('click',async()=>{
      try{
        if(!navigator.clipboard?.writeText)throw Error('clipboard unavailable');
        await navigator.clipboard.writeText(DASH_URL);
        feedback.textContent='Link copied. Paste it into Chrome if the browser did not open.';
      }catch{
        field.hidden=false;field.focus();field.select();
        feedback.textContent='Select and copy this link, then paste it into Chrome.';
      }
    });
    if(canOfferBrowser)feedback.textContent='If Chrome does not open, use Copy Dashboard Link. Login is still required.';
    panel.append(actions,field,feedback);
    document.body.append(panel);
  };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();
