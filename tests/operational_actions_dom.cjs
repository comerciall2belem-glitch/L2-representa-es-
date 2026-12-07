const fs=require('node:fs');
const assert=require('node:assert/strict');
const {JSDOM,VirtualConsole}=require(process.env.L2_JSDOM||'jsdom');

(async()=>{
 const index=fs.readFileSync('index.html','utf8');
 const errors=[],alerts=[],requests=[];
 const consoleCapture=new VirtualConsole();
 consoleCapture.on('jsdomError',error=>errors.push(error));
 const dom=new JSDOM(index.replace(/<script[\s\S]*?<\/script>/g,''),{
  url:'https://l2.test',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:consoleCapture,
 });
 const w=dom.window,doc=w.document;
 w.structuredClone=structuredClone;
 w.matchMedia=()=>({matches:false});
 w.Element.prototype.scrollIntoView=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 w.alert=message=>alerts.push(message);
 w.confirm=()=>true;
 const day=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Belem'});
 const id="cliente'da-carteira";
 w.localStorage.setItem('l2one_state_v2',JSON.stringify({
  user:'Ana Paula',role:'Administrativo',token:'x'.repeat(40),server:'https://l2.test',
  team:['Ana Paula','Erika','Marlene'],sellers:['Erika'],clients:[{id,name:'Cliente de teste',owner:'Erika',state:'PA'}],
  tasks:[
   {id:'call',clientId:id,user:'Ana Paula',date:day,status:'Aberta',type:'Ligação',text:'Retornar ligação'},
   {id:'manual',clientId:id,user:'Erika',date:day,status:'Aberta',text:'Revisar recompras'},
   {id:'mcr-'+id,clientId:id,user:'Erika',date:day,status:'Aberta',source:'MCR',text:'Alerta automático de recompra'},
  ],
  orders:[{id:'order',clientId:id,date:day,status:'Confirmado',orderNumber:91,amount:120,brand:'BT',items:[{brand:'BT',sku:'BT1',quantity:1,unitPrice:120}]}],
  routes:[{id:'route',clientId:id,user:'Erika',date:day,status:'Planejado',objective:'Visita agendada'}],
  officeActions:[{id:'office-action',Status:'Aberta',Responsável:'Marlene',Prazo:day,'Demanda ou problema':'Conferir material'}],
  pending:[],
 }));
 w.fetch=async url=>{
  requests.push(url);
  return {ok:true,json:async()=>url.endsWith('/api/sync')?{}:url.includes('lead-conversion')?{leads:0,clients:0,buyers:0}:[]};
 };
 const scripts=[...index.matchAll(/<script src="([^"?]+)[^"]*"><\/script>/g)].map(m=>m[1]);
 w.jspdf=require('../jspdf.umd.min.js');
 w.eval(scripts.filter(f=>f!=='jspdf.umd.min.js').map(f=>fs.readFileSync(f,'utf8')).join('\n')+'\nwindow.opState=s;');
 await new Promise(resolve=>setTimeout(resolve,50));
 w.L2Live.pause();
 const byText=(root,selector,pattern)=>{
  const el=[...root.querySelectorAll(selector)].find(e=>pattern.test(e.textContent));
  assert(el,`Controle ausente: ${pattern}`);
  return el;
 };
 const row=label=>byText(doc,'[data-live-work="agenda"] > ul > li',label);
 const press=(root,label)=>byText(root,'button',label).click();
 const pointer=(target,type)=>{
  const event=new w.Event(type,{bubbles:true});
  Object.defineProperty(event,'pointerId',{value:1});
  target.dispatchEvent(event);
 };

 w.show('hoje');
 press(doc,/Ver pendências/);
 press(doc,/Vencem hoje/);
 assert.equal(byText(doc,'button',/Vencem hoje/).getAttribute('aria-pressed'),'true');
 const more=byText(row(/Revisar recompras/),'summary',/Mais opções/);
 more.click();
 assert(more.parentElement.open);
 const view=byText(more.parentElement,'button',/Ver cliente/);
 pointer(view,'pointerdown');
 w.opState.tasks.push({id:'new',clientId:id,user:'Erika',date:day,status:'Aberta',text:'Sincronização durante clique'});
 w.L2Live.refresh();
 assert(view.isConnected);
 pointer(view,'pointerup');
 view.click();
 const drawer=doc.getElementById('clientWorkspaceDrawer');
 assert(drawer.open);
 assert.match(drawer.querySelector('#clientServiceHistory').textContent,/Pedido confirmado no mês/);
 assert(!drawer.querySelector('[data-live-work=agenda]').textContent.includes('Alerta automático de recompra'));
 assert(drawer.querySelector('#clientAttachmentsIndex'));
 assert.equal(doc.activeElement.id,'clientServiceHistory');
 press(drawer,/Consultar arquivos/);
 await new Promise(resolve=>setTimeout(resolve,0));
 assert(requests.some(url=>url.includes('/attachments-index')));
 press(drawer,/Fechar/);
 assert(!doc.getElementById('clientWorkspaceDrawer'));

 const taskRow=row(/Revisar recompras/);
 byText(taskRow,'summary',/Mais opções/).click();
 w.opState.tasks.push({id:'later',clientId:id,user:'Erika',date:day,status:'Aberta',text:'Nova pendência da nuvem'});
 w.L2Live.refresh();
 assert(row(/Revisar recompras/).querySelector('details').open);
 assert(row(/Nova pendência da nuvem/));
 press(row(/Revisar recompras/),/Concluir tarefa/);
 assert.equal(w.opState.tasks.find(t=>t.id==='manual').status,'Concluída');
 assert(w.opState.pending.some(change=>change.type==='task'&&change.data.id==='manual'));
 assert(!doc.querySelector('[data-live-work="agenda"]').textContent.includes('Revisar recompras'));

 press(row(/Retornar ligação/),/Registrar atendimento/);
 const visit=doc.getElementById('visitForm');
 assert.equal(visit.elements.clientId.value,id);
 assert.equal(visit.elements.sourceTaskId.value,'call');
 w.show('hoje');
 const route=row(/Visita agendada/);
 byText(route,'summary',/Mais opções/).click();
 w.prompt=()=>new Date(Date.parse(day+'T12:00:00Z')+86400000).toISOString().slice(0,10);
 press(route,/Reagendar/);
 assert.notEqual(w.opState.routes[0].date,day);
 press(doc,/Próximas/);
 const nextRoute=row(/Visita agendada/);
 byText(nextRoute,'summary',/Mais opções/).click();
 press(nextRoute,/Cancelar visita/);
 assert.equal(w.opState.routes[0].status,'Cancelada');

 w.show('hoje');
 press(doc,/Vencem hoje/);
 press(row(/Conferir material/),/Abrir atividade/);
 assert.equal(doc.getElementById('recordForm').elements.namedItem('Demanda ou problema').value,'Conferir material');
 w.show('hoje');
 press(doc,/Próximas/);
 assert(!doc.querySelector('[data-live-work=agenda]').textContent.includes('Pedido · Conferência'));
 press(doc.querySelector('[data-live-work=agenda]'),/Acompanhar pedidos em Operações/);
 press(doc.getElementById('app'),/^Iniciar$/);
 assert.equal(doc.getElementById('fulfillmentForm').elements.orderId.value,'order');
 press(doc,/Confrontar NF-e/);
 await new Promise(resolve=>setTimeout(resolve,0));
 assert.match(doc.getElementById('orderInvoices').textContent,/Confronto do pedido/);
 assert(requests.some(url=>url.endsWith('/api/orders/order/invoices')));
 w.show('clientes');
 press(doc.querySelector('.client-row'),/Cliente de teste/);
 assert(doc.getElementById('clientWorkspaceDrawer').open);
 press(doc.getElementById('clientWorkspaceDrawer'),/Fechar/);
 assert(doc.querySelector('.client-row'));

 assert.deepEqual(alerts,[]);
 assert.deepEqual(errors.map(error=>error.message),[]);
 dom.window.close();
 console.log('Cliques validados: filtros, opções após sincronização, carteira, histórico, arquivos, tarefas, rota, escritório, pedidos e NF-e.');
})().catch(error=>{console.error(error);process.exit(1);});
