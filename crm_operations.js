/* Derived commercial indicators. No commission, cash or cost data. */
(function(root){
 const closed=x=>['Concluída','Concluído','Concluido','Concluida','Cancelado','Cancelada','Resolvido','Resolvida','Ganho','Perdido','Pós-venda','Entregue','Faturado','Pedido confirmado'].includes(x);
 const attendanceTask=t=>Boolean(t.clientId&&(t.source==='MCR'||t.sourceVisitId||t.sourceInteractionId||['Visita','Ligação','Reunião','WhatsApp','Retorno'].includes(t.type)));
 const attendedVisit=v=>['Visitado - pedido','Visitado - sem pedido','Contato remoto'].includes(v.result);
 const date=x=>{if(typeof x!=='string')return '';const d=x.trim().slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(d))return '';const parsed=new Date(d+'T12:00:00Z');return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===d?d:'';};
 const dayNumber=x=>Date.parse(date(x)+'T12:00:00Z')/86400000;
 const businessDays=month=>{const result=[];const [y,m]=month.split('-').map(Number);for(let d=1;d<=31;d++){const x=new Date(Date.UTC(y,m-1,d,12));if(x.getUTCMonth()!==m-1)break;if(x.getUTCDay()>0&&x.getUTCDay()<6)result.push(x.toISOString().slice(0,10));}return result;};
 const routineReminder=x=>x.source==='MCR'&&!x.sourceVisitId&&!x.sourceOpportunityId&&!x.sourceInteractionId;
 const attendedInteraction=i=>['Conversa','Ligação','WhatsApp','E-mail','Reunião','Pós-venda'].includes(i.type)&&
  String(i.text||'').trim()&&i.source!=='MCR'&&!i.tableId;
 const localCalendar=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Belem'});
 function activityDate(raw){
  if(typeof raw==='string'&&/T.*(?:Z|[+-][0-9]{2}:[0-9]{2})$/i.test(raw)){
   const instant=new Date(raw);
   if(Number.isFinite(instant.getTime()))return localCalendar.format(instant);
  }
  return date(raw);
 }
 function clientActivity(state,day){
  const facts=new Map((state.clients||[]).map(c=>[c.id,{}]));
  function record(id,field,value){
   const row=facts.get(id),d=activityDate(value);
   if(row&&d&&d<=day&&d>(row[field]||''))row[field]=d;
  }
  for(const c of state.clients||[]){
   record(c.id,'lastAttendance',c.mcr?.lastAttendance);
   record(c.id,'lastOrderConfirmation',c.mcr?.lastOrderConfirmation);
  }
  for(const v of state.visits||[])if(attendedVisit(v))record(v.clientId,'lastAttendance',v.at||v.date||v.checkOut);
  for(const i of state.interactions||[])if(attendedInteraction(i))record(i.clientId,'lastAttendance',i.at||i.date);
  for(const o of state.orders||[]){
   if(!['Confirmado','Faturado','Entregue'].includes(o.status)||!date(o.date)||date(o.date)>day)continue;
   record(o.clientId,'lastOrderConfirmation',o.date);
   for(const h of o.stageHistory||[])if(h.stage==='Confirmado')record(o.clientId,'lastOrderConfirmation',h.at);
  }
  for(const row of facts.values()){
   row.attended=Boolean(row.lastAttendance?.startsWith(day.slice(0,7)));
   row.orderConfirmed=Boolean(row.lastOrderConfirmation?.startsWith(day.slice(0,7)));
   row.covered=row.attended||row.orderConfirmed;
  }
  return facts;
 }
 function opportunityAction(o,tasks){
  const linked=(tasks||[]).filter(t=>t.sourceOpportunityId===o.id&&t.clientId===o.clientId&&(t.user||t.owner)===o.owner);
  const ranked=xs=>xs.slice().sort((a,b)=>String(b.updatedAt||b.date||'').localeCompare(String(a.updatedAt||a.date||''))||String(b.id||'').localeCompare(String(a.id||'')));
  const open=ranked(linked.filter(t=>!closed(t.status)))[0];
  if(open)return {date:date(open.date),text:open.text||'',taskId:open.id};
  if(linked.length)return {date:'',text:'',taskId:null};
  return {date:date(o.followUp),text:o.next||'',taskId:null};
 }
 function b2bFacts(state,rows,day){
  const clients=new Set((state.clients||[]).map(c=>c.id)),seen=new Set();
  const canonical=x=>({Qualificado:'Prospectado','Visita agendada':'Prospectado',Ganho:'Negociação',Faturado:'Pós-venda',Entregue:'Pós-venda'})[x]||x;
  const last=new Map();
  const add=(id,raw)=>{let d=date(raw);if(d&&d<=day&&(!last.has(id)||last.get(id)<d))last.set(id,d)};
  for(const v of state.visits||[])if(attendedVisit(v))add(v.clientId,v.date||v.checkOut);
  for(const i of state.interactions||[])if(attendedInteraction(i))add(i.clientId,activityDate(i.at||i.date));
  return rows.filter(o=>o.id&&clients.has(o.clientId)&&!seen.has(o.id)&&seen.add(o.id)).map(o=>{
   const stage=canonical(o.stage),active=!closed(stage),age=last.has(o.clientId)?dayNumber(day)-dayNumber(last.get(o.clientId)):null,action=opportunityAction(o,state.tasks);
   return {...o,stage,active,age,action,alert:active&&(age===null||age>=7||!action.date||!action.text||action.date<day)};
  });
 }
 function orderWork(state){
  const orders=new Map((state.orders||[]).filter(o=>o.id).map(o=>[o.id,o])), work=new Map();
  for(const item of state.fulfillments||[]){
   const order=orders.get(item.orderId);
   if(!order||order.status==='Cancelado')continue;
   let stage=item.stage;
   if(order.status==='Entregue'&&stage!=='Ocorrência'&&stage!=='Pós-venda concluído')stage='Entregue';
   if(order.status==='Faturado'&&['Conferência','Enviado à indústria','Confirmado pela indústria'].includes(stage))stage='Faturado';
   work.set(order.id,{...item,stage,due:stage===item.stage?item.due:''});
  }
  const owner=(state.team||[]).includes('Marlene')?'Marlene':(state.team||[]).includes('Laís')?'Laís':'';
  for(const order of orders.values()){
   if(work.has(order.id)||!['Confirmado','Faturado'].includes(order.status))continue;
   const confirmed=date((order.stageHistory||[]).find(x=>x.stage==='Confirmado')?.at||order.date);
   const due=order.status==='Confirmado'&&confirmed?new Date((dayNumber(confirmed)+2)*864e5).toISOString().slice(0,10):'';
   work.set(order.id,{orderId:order.id,clientId:order.clientId,stage:order.status==='Faturado'?'Faturado':'Conferência',owner,due});
  }
  return [...work.values()];
 }
 function overview(state,day){
  const activity=clientActivity(state,day),ids=new Set(activity.keys()),pending=new Map();
  const add=(key,x)=>{if(!pending.has(key))pending.set(key,x)};
  const routineReminders=(state.tasks||[]).filter(x=>!closed(x.status)&&routineReminder(x)&&ids.has(x.clientId)&&!activity.get(x.clientId).covered);
  const inactiveOpportunities=new Set((state.opportunities||[]).filter(o=>closed(o.stage)).map(o=>o.id));
  for(const x of state.tasks||[])if(!inactiveOpportunities.has(x.sourceOpportunityId)&&!routineReminder(x)&&!closed(x.status)&&(!x.clientId||ids.has(x.clientId)))add(x.sourceVisitId?'visit:'+x.sourceVisitId:x.sourceOpportunityId?'opportunity:'+x.sourceOpportunityId:'task:'+x.id,{...x,kind:'task',due:date(x.date),title:x.text});
  for(const x of state.visits||[])if(!(state.tasks||[]).some(t=>t.sourceVisitId===x.id&&closed(t.status))&&ids.has(x.clientId)&&x.next&&x.returnDate&&!closed(x.nextStatus))add('visit:'+x.id,{...x,kind:'visit',due:date(x.returnDate),title:x.next});
  for(const x of state.opportunities||[])if(ids.has(x.clientId)&&!closed(x.stage)){const a=opportunityAction(x,state.tasks);if(a.date||a.text)add('opportunity:'+x.id,{...x,kind:'opportunity',due:a.date,title:a.text||'Retornar negociação '+x.brand});}
  const attendedVisits=(state.visits||[]).filter(attendedVisit);
  // An overdue generic visit is superseded by a later real attendance by the same seller; retain the route record for audit.
  const supersededRoute=x=>date(x.date)&&date(x.date)<day&&!String(x.objective||'').trim()&&!x.brand&&Boolean(x.user)&&attendedVisits.some(v=>v.clientId===x.clientId&&v.user===x.user&&date(v.date)>=date(x.date)&&date(v.date)<=day);
  for(const x of state.routes||[])if(ids.has(x.clientId)&&!closed(x.status)&&x.status!=='Cliente ausente'&&!supersededRoute(x)&&!attendedVisits.some(v=>
   v.clientId===x.clientId&&(v.routeId?v.routeId===x.id:v.date===x.date&&(!v.user||!x.user||v.user===x.user))
  ))add('route:'+x.id,{...x,kind:'route',due:date(x.date),title:x.objective||'Atendimento agendado'});
  for(const collection of ['officeActions','officeCommercial','officeAdministrative'])for(const x of state[collection]||[])if(!closed(x.Status)&&!(/financeiro/i.test(x['Área']||'')))add(collection+':'+x.id,{...x,kind:'office',collection,due:date(x.Prazo||x['Data retorno']),title:x['Demanda ou problema']||x['Próxima ação']||x.Demanda||x.Atividade||'Pendência do escritório',user:x.Responsável});
  for(const x of orderWork(state)){
   if(x.clientId&&!ids.has(x.clientId)||x.stage==='Pós-venda concluído'||x.stage==='Entregue'&&!date(x.postSaleDate))continue;
   const postSale=x.stage==='Entregue';
   add('fulfillment:'+x.orderId,{...x,kind:'fulfillment',due:date(postSale?x.postSaleDate:x.due),title:postSale?'Pedido · Realizar pós-venda':'Pedido · '+(x.stage||'Conferência'),user:x.owner});
  }
  const rows=[...pending.values()].sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999'));
  const clients=state.clients.map(c=>{
   const orders=(state.orders||[]).filter(o=>o.clientId===c.id&&['Confirmado','Faturado','Entregue'].includes(o.status)&&o.date<=day).sort((a,b)=>a.date.localeCompare(b.date));
   const dates=[...new Set(orders.map(o=>o.date))],gaps=dates.slice(1).map((d,i)=>dayNumber(d)-dayNumber(dates[i])).filter(n=>n>0).sort((a,b)=>a-b);
   const cadence=gaps.length>=2?gaps.length%2?gaps[Math.floor(gaps.length/2)]:(gaps[gaps.length/2-1]+gaps[gaps.length/2])/2:null;
   const last=dates.at(-1),reorderDate=cadence!==null?new Date((dayNumber(last)+Math.round(cadence))*86400000).toISOString().slice(0,10):null;
   const facts=activity.get(c.id),reorderSuggested=!facts.covered&&reorderDate&&reorderDate<=day;
   const ticket=orders.length?orders.reduce((n,o)=>n+Number(o.amount||0),0)/orders.length:null;
   const open=(state.opportunities||[]).filter(o=>o.clientId===c.id&&!closed(o.stage)),amount=open.reduce((n,o)=>n+Number(o.amount||0),0);
   return {client:c,...facts,cadence,reorderDate,ticket,potential:open.length?amount:reorderSuggested?ticket:null,basis:open.length?'Oportunidades abertas':reorderSuggested?'Ticket histórico · recompra prevista':facts.covered?'Movimentação no mês':'Sem base suficiente'};
  });
  return {routineReminders,pending:rows,overdue:rows.filter(x=>x.due&&x.due<day).length,withoutService:clients.filter(x=>!x.attended),reorders:clients.filter(x=>!x.covered&&x.reorderDate&&x.reorderDate<=day),clients,potential:clients.reduce((n,x)=>n+(x.potential||0),0),unknownPotential:clients.filter(x=>x.potential===null).length};
 }
 function targets(state,day,user,all,brandTotals,seller){
  const month=day.slice(0,7),days=businessDays(month),weekday=new Date(day+'T12:00:00Z').getUTCDay(),monday=dayNumber(day)-(weekday===0?6:weekday-1),week=days.filter(d=>dayNumber(d)>=monday&&dayNumber(d)<monday+7);
  return (root.L2Goals?root.L2Goals.expandGoals(state.goals||[]):(state.goals||[])).filter(g=>g.month===month&&(all||g.user===user||g.user==='Equipe')).map(g=>{
   const orders=(state.orders||[]).filter(o=>['Confirmado','Faturado','Entregue'].includes(o.status)&&o.date<=day&&(g.user==='Equipe'||seller(o)===g.user));
   const sum=dates=>orders.filter(o=>dates.includes(o.date)).reduce((n,o)=>n+(g.brand?(brandTotals(o).get(g.brand)||0)/100:Number(o.amount||0)),0);
   const planned=(state.routes||[]).filter(r=>r.date===day&&(g.user==='Equipe'||r.user===g.user)&&(!g.brand||r.brand===g.brand||String(state.clients.find(c=>c.id===r.clientId)?.brands||'').split(/[,;|]/).map(b=>b.trim()).includes(g.brand))).length;
   const period=g.workDates&&root.L2Goals?root.L2Goals.periodGoal(g,day,new Date(monday*864e5).toISOString().slice(0,10),new Date((monday+6)*864e5).toISOString().slice(0,10)):null;
   const daily=period?period.daily/100:days.includes(day)?Number(g.amount||0)/days.length:0;
   return {...g,daily,weekly:period?period.weekly/100:Number(g.amount||0)*week.length/days.length,dailySales:sum([day]),weeklySales:sum(week),planned,perAttendance:planned?daily/planned:null};
  });
 }
 function filterPending(rows,day,filter='all',owner=''){const visible=rows.filter(x=>(!owner||(x.owner||x.user||'Não definido')===owner)&&(filter==='all'||filter==='action'&&x.due&&x.due<=day||filter==='overdue'&&x.due&&x.due<day||filter==='today'&&x.due===day||filter==='future'&&x.due>day||filter==='undated'&&!x.due));return filter==='action'?visible.sort((a,b)=>b.due.localeCompare(a.due)):visible;}
 function dailyPriorities(rows,clients,day,owner){
  const byId=new Map(clients.map(c=>[c.id,c]));
  const score=row=>(row.due===day?4:0)+(row.kind==='fulfillment'||row.kind==='opportunity'?2:0)+(String(byId.get(row.clientId)?.classification||byId.get(row.clientId)?.abc||'').trim().toUpperCase()==='A'?1:0);
  return filterPending(rows,day,'action',owner)
   .sort((a,b)=>score(b)-score(a)||b.due.localeCompare(a.due))
   .slice(0,5);
 }
 function historicalForecast(opportunities,orders,day,minimum=5){
  const byId=new Map(orders.map(o=>[o.id,o])),rates={},closedRows=opportunities.filter(o=>o.stage==='Perdido'||byId.has(o.orderId)&&['Confirmado','Faturado','Entregue'].includes(byId.get(o.orderId).status)&&date(byId.get(o.orderId).date)&&date(byId.get(o.orderId).date)<=day);
  for(const stage of ['Prospectado','Qualificado','Visita agendada','Proposta enviada','Negociação','Ganho']){
   const seenOrders=new Set(),cohort=closedRows.filter(o=>{
    const linked=byId.get(o.orderId),end=o.stage==='Perdido'?(o.stageHistory||[]).filter(h=>h.stage==='Perdido'&&date(h.at)&&date(h.at)<=day).at(-1)?.at:linked?.date;
    if(!end||!(o.stageHistory||[]).some(h=>h.stage===stage&&date(h.at)&&date(h.at)<=date(end)))return false;
    if(o.stage!=='Perdido'){if(linked.clientId!==o.clientId||seenOrders.has(o.orderId))return false;seenOrders.add(o.orderId)}return true;
   });
   const wins=cohort.filter(o=>o.stage!=='Perdido').length;rates[stage]={sample:cohort.length,wins,rate:cohort.length>=minimum?wins/cohort.length:null};
  }
  const open=opportunities.filter(o=>!o.orderId&&rates[o.stage]),eligible=open.filter(o=>rates[o.stage].rate!==null);
  return {rates,open,eligible,unknown:open.length-eligible.length,expected:eligible.reduce((n,o)=>n+Math.round(Number(o.amount||0)*100*rates[o.stage].rate),0)/100};
 }
 function sellerDay(state,day,user,seller){
  const own=x=>(x.owner||x.user)===user, valid=o=>['Confirmado','Faturado','Entregue'].includes(o.status), visits=(state.visits||[]).filter(v=>v.user===user&&attendedVisit(v)), interactions=(state.interactions||[]).filter(own), contacts=d=>new Set([...visits.filter(v=>date(v.date)===d),...interactions.filter(v=>date(v.date||v.at)===d)].map(v=>v.clientId).filter(Boolean)), routes=(state.routes||[]).filter(v=>v.user===user&&!closed(v.status)&&v.status!=='Cliente ausente'), orders=(state.orders||[]).filter(o=>seller(o)===user&&valid(o)), clients=(state.clients||[]).filter(own), tasks=(state.tasks||[]).filter(own), opportunities=(state.opportunities||[]).filter(own);
  const ids=new Set(clients.map(c=>c.id));const scoped={...state,clients,tasks,opportunities,visits,interactions,routes,orders,officeActions:[],officeCommercial:[],officeAdministrative:[],fulfillments:(state.fulfillments||[]).filter(own)};
  const pending=overview(scoped,day).pending.filter(x=>x.kind!=='fulfillment'&&x.due&&x.due<=day), todayContacts=contacts(day), prospects=new Set((state.leads||[]).filter(x=>own(x)&&date(x.createdAt)===day).map(x=>x.taxId||x.id).filter(Boolean));
  const weekday=new Date(day+'T12:00:00Z').getUTCDay(), monday=dayNumber(day)-(weekday===0?6:weekday-1);
  const week=Array.from({length:6},(_,i)=>{const d=new Date((monday+i)*86400000).toISOString().slice(0,10),planned=routes.filter(v=>date(v.date)===d),actual=contacts(d);return {date:d,planned:new Set(planned.map(v=>v.clientId).filter(Boolean)).size,attended:actual.size,sales:orders.filter(o=>date(o.date)===d).reduce((n,o)=>n+Number(o.amount||0),0)}});
  return {planned:week.find(x=>x.date===day)?.planned||0,attended:todayContacts.size,prospects:prospects.size,pending:pending.length,priorities:dailyPriorities(pending,clients,day,user),orders:orders.filter(o=>date(o.date)===day).length,sales:orders.filter(o=>date(o.date)===day).reduce((n,o)=>n+Number(o.amount||0),0),week};
 }
 root.CRMOperations={b2bFacts,opportunityAction,sellerDay,routineReminder,historicalForecast,attendedVisit,attendedInteraction,activityDate,clientActivity,attendanceTask,orderWork,overview,targets,businessDays,closed,filterPending,dailyPriorities};
 if(typeof module!=='undefined')module.exports=root.CRMOperations;
})(typeof window==='undefined'?globalThis:window);
