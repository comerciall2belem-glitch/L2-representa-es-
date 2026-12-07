const assert=require('node:assert/strict');
const crm=require('../crm_operations.js');
const state={clients:[{id:'a',name:'A',brands:'BT'},{id:'b',name:'B'}],tasks:[{id:'t',clientId:'a',sourceVisitId:'v',text:'Retorno',date:'2026-10-01',status:'Aberta'}],visits:[{id:'v',clientId:'a',date:'2026-10-02',result:'Contato remoto',next:'Retorno',returnDate:'2026-10-01'}],interactions:[],routes:[],officeActions:[{id:'f','Área':'Financeiro',Status:'Aberta',Prazo:'2026-10-01'},{id:'o','Área':'Comercial',Status:'Aberta',Prazo:'2026-10-03'}],opportunities:[],orders:[{clientId:'a',date:'2026-07-01',status:'Faturado',amount:100},{clientId:'a',date:'2026-08-01',status:'Faturado',amount:200},{clientId:'a',date:'2026-09-01',status:'Faturado',amount:300},{clientId:'a',date:'2026-11-01',status:'Faturado',amount:99999}],goals:[]};
let m=crm.overview(state,'2026-10-06');assert.equal(m.pending.length,2);assert.equal(m.withoutService.length,1);assert.equal(m.reorders.length,0);assert.equal(m.potential,0);assert.equal(m.unknownPotential,2);
state.tasks[0].status='Concluída';assert.equal(crm.overview(state,'2026-10-06').pending.length,1);
state.opportunities.push({id:'op',clientId:'a',stage:'Negociação',amount:900,followUp:'2026-10-07'});assert.equal(crm.overview(state,'2026-10-06').potential,900);
state.goals=[{month:'2026-10',user:'Euler',brand:'BT',amount:2200}];state.routes=[{id:'r',date:'2026-10-06',user:'Euler',clientId:'a'}];state.orders.push({clientId:'a',date:'2026-10-06',user:'Euler',brand:'BT',amount:50,status:'Confirmado'});
let g=crm.targets(state,'2026-10-06','Euler',false,o=>new Map([[o.brand,o.amount*100]]),o=>o.user)[0];assert.equal(g.daily,100);assert.equal(g.weekly,500);assert.equal(g.dailySales,50);assert.equal(g.perAttendance,100);
assert.equal(crm.targets(state,'2026-10-06','Marlene',false,()=>new Map(),o=>o.user).length,0);
assert.equal(crm.targets(state,'2026-10-04','Euler',false,()=>new Map(),o=>o.user)[0].daily,0);
assert.equal(crm.overview({...state,clients:state.clients.filter(c=>c.id==='b')},'2026-10-06').reorders.length,0);
console.log('Pendências, deduplicação, escopo, recompra e metas: OK');

{const state={clients:[{id:'c'}],routes:[{id:'bad',clientId:'c',date:'[object HTMLInputElement]'},{id:'impossible',clientId:'c',date:'2026-02-30'},{id:'valid',clientId:'c',date:'2026-10-05'}]};const result=require('../crm_operations.js').overview(state,'2026-10-06');assert.equal(result.overdue,1);assert.equal(result.pending.find(x=>x.id==='bad').due,'');assert.equal(result.pending.find(x=>x.id==='impossible').due,'');}

{const rows=[{due:'2026-10-05',user:'Euler'},{due:'2026-10-06',owner:'Ana Paula'},{due:'2026-10-07',user:'Marlene'},{due:'',user:'Euler'}];assert.equal(crm.filterPending(rows,'2026-10-06','overdue').length,1);assert.equal(crm.filterPending(rows,'2026-10-06','today').length,1);assert.equal(crm.filterPending(rows,'2026-10-06','future','Marlene').length,1);assert.equal(crm.filterPending(rows,'2026-10-06','undated').length,1);assert.equal(crm.filterPending(rows,'2026-10-06','all','Euler').length,2);}

assert.equal(crm.filterPending([{due:'2026-10-05'},{due:'2026-10-06'},{due:'2026-10-07'},{due:''}],'2026-10-06','action').length,2);

{
 const day='2026-11-28';
 const state={
  clients:[{id:'a'}],
  routes:[
   {id:'overdue',clientId:'a',date:'2026-09-22'},
   {id:'today',clientId:'a',date:day},
   {id:'absent',clientId:'a',date:'2026-09-22',status:'Cliente ausente'},
  ],
  visits:[{routeId:'overdue',clientId:'a',date:day,result:'Não visitado'}],
 };
 let rows=crm.overview(state,day).pending;
 assert.deepEqual(crm.filterPending(rows,day,'action').map(x=>x.id),['today','overdue']);
 state.visits[0].result='Contato remoto';
 rows=crm.overview(state,day).pending;
 assert.deepEqual(rows.map(x=>x.id),['today']);
 delete state.visits[0].routeId;
 assert.deepEqual(crm.overview(state,day).pending.map(x=>x.id),['overdue']);
}

{
 const day='2026-11-28',alice='Ana Paula';
 const rows=[
  {id:'a',clientId:'a',user:alice,due:day,kind:'route'},
  {id:'b',user:alice,due:day,kind:'fulfillment'},
  {id:'other',user:'Euler',due:day,kind:'fulfillment'},
  {id:'future',user:alice,due:'2026-11-29',kind:'opportunity'},
  ...Array.from({length:7},(_,i)=>({id:String(i),user:alice,due:'2026-11-27',kind:'route'})),
 ];
 assert.deepEqual(crm.dailyPriorities(rows,[{id:'a',abc:'A'}],day,alice).map(x=>x.id),['b','a','0','1','2']);
}

{
 const day='2026-11-28',o={id:'o1',clientId:'a',owner:'Erika',stage:'Negociação',amount:'100.10',followUp:'2026-11-27',next:'Retorno'};
 const state={clients:[{id:'a'},{id:'b'}],opportunities:[o],tasks:[],visits:[{clientId:'a',date:'2026-11-28',result:'Não visitado'},{clientId:'a',date:'2026-11-24',result:'Contato remoto'}],interactions:[{clientId:'a',at:'2026-11-29',type:'Ligação',text:'Futuro'}]};
 let f=crm.b2bFacts(state,[o,o,{...o,id:'outside',clientId:'c'}],day);
 assert.equal(f.length,1);assert.equal(f[0].age,4);assert.equal(f[0].alert,true);
 state.tasks=[{id:'t',sourceOpportunityId:'o1',clientId:'a',user:'Erika',date:'2026-11-30',text:'Reunião',status:'Aberta'}];
 f=crm.b2bFacts(state,[o],day);assert.equal(f[0].action.date,'2026-11-30');assert.equal(f[0].alert,false);
 assert.equal(crm.overview(state,day).pending.length,1);assert.equal(crm.overview(state,day).pending[0].due,'2026-11-30');
 state.tasks[0].status='Concluída';
 f=crm.b2bFacts(state,[o],day);assert.equal(f[0].action.date,'');assert.equal(f[0].alert,true);assert.equal(crm.overview(state,day).pending.length,0);
 state.interactions.push({clientId:'a',at:'2026-11-21',type:'Ligação',text:'Contato'});state.visits=[];
 assert.equal(crm.b2bFacts(state,[o],day)[0].age,7);
 assert.equal(crm.b2bFacts(state,[{...o,stage:'Pedido confirmado'}],day)[0].active,false);
 assert.equal(crm.b2bFacts(state,[{...o,stage:'Ganho'}],day)[0].stage,'Negociação');
}
console.log('Funil B2B: contatos reais, escopo, deduplicação, reagendamento e conclusão: OK');

{
 const day='2026-12-07';
 const state={
  team:['Marlene','Laís'],
  clients:[{id:'a'}],
  orders:[
   {id:'new',clientId:'a',status:'Confirmado',date:'2026-11-20',stageHistory:[{stage:'Confirmado',at:'2026-12-07T10:00:00-03:00'}]},
   {id:'billed',clientId:'a',status:'Faturado'},
   {id:'delivered',clientId:'a',status:'Entregue'},
   {id:'cancelled',clientId:'a',status:'Cancelado'},
   {id:'draft',clientId:'a',status:'Pendente'},
  ],
  fulfillments:[
   {id:'old',orderId:'billed',clientId:'a',stage:'Conferência',due:day,owner:'Laís'},
   {id:'post',orderId:'delivered',clientId:'a',stage:'Em transporte',postSaleDate:'2026-12-10'},
   {id:'stale',orderId:'cancelled',clientId:'a',stage:'Conferência'},
  ],
  opportunities:[{id:'lost',clientId:'a',stage:'Perdido'}],
  tasks:[{id:'lost-action',clientId:'a',sourceOpportunityId:'lost',status:'Aberta'}],
 };
 const items=crm.overview(state,day).pending;
 assert.equal(items.length,3);
 assert.equal(items.find(x=>x.orderId==='new').due,'2026-12-09');
 assert.equal(items.find(x=>x.orderId==='new').owner,'Marlene');
 assert.equal(items.find(x=>x.orderId==='billed').stage,'Faturado');
 assert.equal(items.find(x=>x.orderId==='billed').due,'');
 assert.equal(items.find(x=>x.orderId==='delivered').title,'Pedido · Realizar pós-venda');
 assert.equal(items.find(x=>x.orderId==='delivered').due,'2026-12-10');
 state.fulfillments[1].stage='Pós-venda concluído';
 assert.equal(crm.overview(state,day).pending.length,2);
}

{
 const day='2026-12-07', state={
  clients:[{id:'attended'},{id:'confirmed'},{id:'open'},{id:'attempt'}],
  visits:[{clientId:'attended',date:'2026-12-02',result:'Visitado - sem pedido'},
          {clientId:'attempt',date:'2026-12-02',result:'Reagendado'}],
  orders:[{id:'old-order',clientId:'confirmed',date:'2026-11-18',status:'Confirmado',
           stageHistory:[{stage:'Confirmado',at:'2026-12-03T18:23:00Z'}]},
          {id:'draft',clientId:'open',date:day,status:'Orçamento'}],
  tasks:[
   ...['attended','confirmed','open','attempt'].map(id=>({id:'mcr-'+id,clientId:id,source:'MCR',
    status:'Aberta',text:'Prioridade: recompra ultrapassou 120% do ciclo',date:day})),
   {id:'return',clientId:'attended',status:'Aberta',text:'Retorno combinado',date:day},
  ],
 };
 const result=crm.overview(state,day);
 const activity=new Map(result.clients.map(row=>[row.client.id,row]));
 assert.equal(activity.get('attended').attended,true);
 assert.equal(activity.get('confirmed').attended,false);
 assert.equal(activity.get('confirmed').lastOrderConfirmation,'2026-12-03');
 assert.equal(activity.get('attempt').covered,false);
 assert.deepEqual(result.pending.filter(x=>x.kind==='task').map(x=>x.id),['return']);
 assert.deepEqual(result.routineReminders.map(x=>x.clientId),['open','attempt']);
}
