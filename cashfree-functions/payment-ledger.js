'use strict';
// Private Gen2 function. Deploy with IAM required and the dedicated ledger identity.
// Only the fixed synthetic sandbox order is eligible. Never process patient data.
const {Firestore,FieldValue}=require('@google-cloud/firestore');
const {GoogleAuth}=require('google-auth-library');
const endpoint='https://asia-south1-bhavya-care.cloudfunctions.net/cashfreeSandbox';
const order='BHV8B_TEST001';
const project='bhavya-care', database='payments';
const account='bhavya-payment-ledger@bhavya-care.iam.gserviceaccount.com';
let client,db;
async function verify(){
  const auth=new GoogleAuth();
  if((await auth.getCredentials()).client_email!==account)throw Error('identity');
  client ||= await auth.getIdTokenClient(endpoint);
  const headers=await client.getRequestHeaders();
  const bearer=headers.get?.('authorization')||headers.Authorization||headers.authorization;
  if(!bearer?.startsWith('Bearer '))throw Error('auth');
  const r=await fetch(endpoint+'/status',{method:'POST',redirect:'error',
    headers:{Authorization:bearer,'Content-Type':'application/json'},
    body:JSON.stringify({order_id:order}),signal:AbortSignal.timeout(22000)});
  if(!r.ok) throw Error('status');
  return r.json();
}
function handler(databaseProvider,readStatus){
  return async(req,res)=>{
    res.set('Cache-Control','no-store');
    const fail=(n,error)=>res.status(n).json({error});
    if(req.path!=='/record')return fail(404,'UNKNOWN_PATH');
    if(req.method!=='POST')return fail(405,'POST_ONLY');
    if(!req.is('application/json')||!Buffer.isBuffer(req.rawBody)||req.rawBody.length>256)
      return fail(400,'INVALID_BODY');
    let body;
    try{body=JSON.parse(req.rawBody.toString('utf8'))}catch{return fail(400,'INVALID_JSON')}
    if(body?.order_id!==order||Object.keys(body).length!==1)return fail(400,'TEST_ORDER_ONLY');
    let v;
    try{v=await readStatus()}catch{return fail(503,'STATUS_UNAVAILABLE')}
    if(v?.sandbox!==true||v.order_id!==order||v.verified!==true||v.status!=='PAID'||
       v.amount!==10||typeof v.cf_payment_id!=='string'||!/^[1-9][0-9]{0,39}$/.test(v.cf_payment_id))
      return fail(409,'NOT_VERIFIED');
    const pid=v.cf_payment_id;
    try{
      const store=databaseProvider();
      const fields={sandbox:true,orderId:order,paymentId:pid,paise:1000,currency:'INR',status:'PAID'};
      const refs=[store.doc('sandbox_v8e_orders/'+order),store.doc('sandbox_v8e_payments/'+pid)];
      const result=await store.runTransaction(async tx=>{
        const docs=await tx.getAll(...refs);
        if(docs.some(x=>x.exists)){
          if(!docs.every(d=>d.exists && Object.entries(fields).every(([k,v])=>d.get(k)===v)))
            return 'CONFLICT';
          return 'ALREADY_RECORDED';
        }
        for(const ref of refs)tx.create(ref,{...fields,recordedAt:FieldValue.serverTimestamp()});
        return 'RECORDED';
      });
      if(result==='CONFLICT')return fail(409,'LEDGER_CONFLICT');
      return res.status(200).json({sandbox:true,order_id:order,result});
    }catch{return fail(503,'LEDGER_UNAVAILABLE')}
  };
}
exports.paymentLedgerSandbox=handler(()=>{
  if(process.env.FIRESTORE_EMULATOR_HOST || process.env.GOOGLE_APPLICATION_CREDENTIALS)
    throw Error('environment');
  return db ||= new Firestore({projectId:project,databaseId:database});
},verify);
if(process.env.NODE_ENV==='test'&&process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8787'){
  exports.local=(store,readStatus)=>{
    if(store.projectId!=='demo-bhavya-v8e'||store.databaseId!=='payments')throw Error('wrong emulator');
    return handler(()=>store,readStatus);
  };
}
