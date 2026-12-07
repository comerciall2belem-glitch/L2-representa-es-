const assert=require('assert'),vm=require('vm'),fs=require('fs');
const clients=[{id:'c1',name:'Cliente Belém',city:'Belém',state:'PA',last_purchase:'2026-10-01'},{id:'c2',name:'Cliente inativo',city:'Macapá',state:'AP',last_purchase:'2026-01-01'},{id:'c3',name:'Sem histórico'}];
const state={clients,orders:[{id:'o1',clientId:'c1',orderNumber:1,date:'2026-11-05',status:'Faturado',amount:100,sellerResponsible:'Ana Paula',proposalSentAt:'2026-11-01',items:[{brand:'RK',sku:'SKU1',quantity:2,unitPrice:50,subtotal:100}]},{id:'cancel',clientId:'c2',date:'2026-11-02',status:'Cancelado',amount:900},{id:'future',clientId:'c1',date:'2026-11-30',status:'Faturado',amount:10000},{id:'old',clientId:'c2',date:'2026-10-01',status:'Faturado',amount:500}],opportunities:[{id:'op1',closeDate:'2026-11-08',stage:'Perdido',lossReason:'Preço',amount:100}],interactions:[{clientId:'c1',at:'2026-11-09T10:00:00Z',owner:'Ana Paula',text:'Ligação'}],visits:[{clientId:'c1',date:'2026-11-05',user:'Ana Paula',result:'Realizado'}],goals:[{month:'2026-11',user:'Equipe',amount:200}],tasks:Array.from({length:12},(_,i)=>({id:String(i),date:'2026-11-01',text:'Atividade '+i,status:'Aberta'}))};
let finance=true;
const box={innerHTML:''};const c={window:{reportMonth:'2026-11'},s:state,today:()=> '2026-11-09',client:id=>clients.find(c=>c.id===id)||{},financeAllowed:()=>finance,CRM_STAGES:['Prospectado','Proposta enviada','Negociação','Pedido confirmado','Pós-venda','Perdido'],L2Goals:{expandGoals:g=>g},orderSeller:o=>o.sellerResponsible||'',sellerOrderRate:()=>5,orderLabel:v=>String(v).padStart(3,'0'),orderBrandTotals:o=>new Map([['RK',o.amount*100]]),daysSince:v=>v?Math.floor((Date.parse('2026-11-09')-Date.parse(v))/864e5):null,esc:v=>String(v??'').replace(/</g,'&lt;'),$:()=>box,show:()=>{}};
vm.createContext(c);vm.runInContext(fs.readFileSync(require.resolve('../sales_reports.js'),'utf8'),c);
const reports=c.L2SalesReports=c.window.L2SalesReports,payloads=[];
const formats={
 xlsx:{label:'Excel',mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'},
 pdf:{label:'PDF',mime:'application/pdf'},
};
function downloadButton(ext){
 const handler=`L2SalesReports.download('${ext}')`;
 return [...box.innerHTML.matchAll(/<button\b([^>]*)>([^<]+)<\/button>/g)]
  .find(([,attrs])=>attrs.includes(`onclick="${handler}"`));
}
for(const kind of ['orders','revenue','commissions','history','abc','pipeline','conversion','loss','activity','clients','goals']){
 reports.select(kind);const r=reports.report();payloads.push(JSON.parse(JSON.stringify(r)));assert(r.rows.every(x=>x.length===r.headers.length),kind);for(const [ext,{label}] of Object.entries(formats)){
  const button=downloadButton(ext);
  assert(button,`${kind}: botão de download ${ext}`);
  assert(button[2].includes(label));
  assert(!/\bdisabled\b/.test(button[1]),`${kind}: download ${ext} indisponível`);
 }
 if(kind==='revenue')assert.equal(r.rows[0][3],100);
 if(kind==='conversion')assert.equal(r.rows[0][2],100);
 if(kind==='activity')assert.equal(r.rows.length,2);
 if(kind==='loss')assert.equal(r.rows[0][0],'Preço');
 if(kind==='goals')assert.equal(r.rows[0][4],50);
 if(kind==='abc')assert.equal(r.rows[0][4],'A');
 if(kind==='clients'){assert.equal(r.rows.find(x=>x[0]==='Sem histórico')[2],'Sem histórico');assert.equal(r.rows[0][2],'Positivado');}
}
reports.select('commissions');finance=false;reports.render();assert(!box.innerHTML.includes('value="commissions"'));assert.equal(reports.report().title,'Faturamento por cliente e região');
assert.equal((reports.tasks().match(/>Editar<\/button>/g)||[]).length,5);assert.equal(state.tasks.length,12);
reports.select('revenue');state.orders=Array.from({length:21},(_,i)=>({clientId:'client'+i,date:'2026-11-01',status:'Faturado',amount:1}));reports.move(2);state.orders=[];reports.render();assert(box.innerHTML.includes('página 1'));
for(const ext of Object.keys(formats))assert(/\bdisabled\b/.test(downloadButton(ext)[1]));
async function checkDownloads(){
 const status={textContent:''},requests=[],files=[],revoked=[];
 const blob={};
 c.$=id=>id==='reportExportStatus'?status:box;
 Object.assign(state,{orders:[{clientId:'c1',date:'2026-11-05',status:'Faturado',amount:100}],server:'https://l2.test',token:'test-token'});
 c.fetch=async (url,options)=>{
  requests.push({url,options});
  return {ok:true,status:200,headers:{get:()=>formats[url.split('/').at(-1)].mime},blob:async()=>blob};
 };
 c.URL={createObjectURL(value){assert.equal(value,blob);return 'blob:generated-report';},revokeObjectURL:value=>revoked.push(value)};
 c.document={
  body:{append(){}},
  createElement(tag){assert.equal(tag,'a');return {click(){files.push({href:this.href,name:this.download});},remove(){}};}
 };
 c.setTimeout=callback=>callback();
 for(const ext of Object.keys(formats)){
  reports.select('revenue');
  await vm.runInContext(downloadButton(ext)[1].match(/onclick="([^"]+)"/)[1],c);
  const {url,options}=requests.at(-1);
  assert.equal(url,`https://l2.test/api/sales-reports/export/${ext}`);
  assert.equal(options.method,'POST');
  assert.equal(options.headers.Authorization,'Bearer test-token');
  assert.deepEqual(JSON.parse(options.body),payloads.find(x=>x.title===reports.report().title));
  assert.deepEqual(files.at(-1),{href:'blob:generated-report',name:`L2_revenue_2026-11.${ext}`});
  assert.equal(status.textContent,'Arquivo gerado com 1 registros.');
 }
 assert.equal(revoked.length,2);
}
checkDownloads().then(()=>{
 if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(payloads));
 console.log('11 relatórios: cálculos, permissões, paginação e downloads de PDF e Excel aprovados.');
}).catch(error=>{console.error(error);process.exitCode=1;});
