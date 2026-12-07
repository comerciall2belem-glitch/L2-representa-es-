const fs=require('fs'),assert=require('assert'),{JSDOM}=require(process.env.L2_JSDOM||'jsdom');
(async()=>{
 const html=fs.readFileSync('index.html','utf8').replace(/<script[\s\S]*?<\/script>/g,'');const dom=new JSDOM(html,{url:'https://l2.test',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window;
 w.structuredClone=structuredClone;w.matchMedia=()=>({matches:false});w.alert=()=>{};w.confirm=()=>true;w.Element.prototype.scrollIntoView=()=>{};w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.localStorage.setItem('l2one_state_v2',JSON.stringify({user:'Ana Paula',role:'Administrativo',server:'https://l2.test',token:'x'.repeat(40),sectors:['commercial','routes','office','management','admin','catalog'],team:['Ana Paula','Euler'],sellers:['Euler'],clients:[{id:'c1',name:'Cliente Teste',owner:'Euler',state:'PA'}],orders:[],goals:[{id:'g1',month:'2026-10',user:'Equipe',amount:1000}],pending:[]}));
 let request;
 w.fetch=async(url,options)=>{if(url.includes('/team-access')&&options?.method==='POST'){request=JSON.parse(options.body);return {ok:true,json:async()=>({user:'Nova Vendedora',temporaryPassword:'only-test-value'})};}if(url.includes('/team-access'))return {ok:true,json:async()=>[{user:'Euler',active:true,role:'Vendedor'},{user:'Nova Vendedora',active:true,role:'Vendedor'}]};if(url.includes('lead-conversion'))return {ok:true,json:async()=>({leads:0,clients:0,buyers:0,conversion:null,undated:0})};return {ok:true,json:async()=>[]};};
 w.eval(['commercial_drafts.js','crm_operations.js','goals_dashboard.js','workspace.js','app.js','live_records.js'].map(p=>fs.readFileSync(p,'utf8')).join('\n')+'\nwindow.testState=s;');
 await w.L2AppReady; // Complete initial cloud sync/navigation before simulating input.

 await new Promise(resolve=>w.setTimeout(resolve,50)); // Let initial async synchronization settle before asserting user navigation.
 w.eval('L2Live.pause();');w.orderSummaryMonth='2026-10';w.show('pedidos');
 w.document.getElementById('orderConfiguration').open=true;
 const form=w.document.getElementById('orderForm'),notes=form.elements.namedItem('notes');notes.value='Texto não salvo';notes.focus();notes.setSelectionRange(3,8);
 w.eval("testState.orders.push({id:'o1',clientId:'c1',brand:'BT',sellerResponsible:'Euler',date:'2026-10-07',status:'Confirmado',amount:250});queue('order',testState.orders[0]);L2Live.refresh();");
 assert.equal(w.document.getElementById('orderForm'),form);assert.equal(notes.value,'Texto não salvo');assert.equal(w.document.activeElement,notes);assert.equal(notes.selectionStart,3);assert(w.document.querySelector('.cards').textContent.includes('250,00'));
 w.show('crm');assert(w.document.getElementById('clientTimeline').textContent.includes('Cliente Teste'));assert(w.document.getElementById('clientTimeline').textContent.includes('250,00'));
 const agenda=w.document.querySelector('[data-live-work="agenda"]');
 w.eval("testState.tasks.push({id:'office-pending',user:'Ana Paula',date:'2026-01-01',status:'Aberta',text:'Conferir atendimento de teste'});L2Live.refresh();");
 assert(agenda.textContent.includes('Conferir atendimento de teste'));
 w.eval("testState.tasks.find(x=>x.id==='office-pending').status='Concluída';L2Live.refresh();");
 assert(!agenda.textContent.includes('Conferir atendimento de teste'));
 const crmForm=w.document.getElementById('crmOpportunityForm');crmForm.elements.namedItem('notes').value='Negociação em edição';
 w.eval("testState.visits.push({id:'v1',clientId:'c1',date:'2026-10-07',result:'Contato remoto',notes:'Atendimento de teste'});testState.orders.push({id:'pending',clientId:'c1',date:'2026-10-07',status:'Pendente',amount:50});L2Live.refresh();");
 assert.equal(w.document.getElementById('crmOpportunityForm'),crmForm);assert.equal(crmForm.elements.namedItem('notes').value,'Negociação em edição');assert(w.document.getElementById('clientTimeline').textContent.includes('Atendimento de teste'));
 let projected=w.crmOperationalRows();assert.equal(projected.find(x=>x.id==='pending').stage,'Pedido pendente');assert.equal(projected.find(x=>x.id==='o1').stage,'Pedido confirmado');
 w.eval("testState.fulfillments.push({id:'delivered',orderId:'o1',clientId:'c1',stage:'Entregue',at:'2026-10-07T12:00:00Z'});L2Live.refresh();");assert.equal(w.crmOperationalRows().find(x=>x.id==='o1').stage,'Entregue');
 w.eval("testState.opportunities.push({id:'linked',orderId:'o1',clientId:'c1',stage:'Entregue',amount:250});");assert.equal(w.crmOperationalRows().filter(x=>x.id==='o1'||x.id==='linked').length,1);
 w.eval("testState.industries=[{id:'BT',name:'BT',active:true}];testState.goals=[{id:'g-bt',month:new Date().toLocaleDateString('sv-SE',{timeZone:'America/Belem'}).slice(0,7),user:'Equipe',brand:'BT',amount:1000}];");
 w.show('gestao');assert(w.document.getElementById('goalsDashboardData').textContent.includes('Equipe comercial · trabalho'));w.eval("window.goalsView='industry';render();");assert(w.document.getElementById('goalsDashboardData').textContent.includes('Indústrias · faturamento individual'));w.eval("window.goalsView='commercial';render();");
 const goalForm=w.document.getElementById('goalForm');goalForm.elements.amount.value='1.234,56';w.eval("testState.goals[0].amount=2000;L2Live.refresh();");assert.equal(w.document.getElementById('goalForm'),goalForm);assert.equal(goalForm.elements.amount.value,'1.234,56');assert(w.document.getElementById('goalsDashboardData').textContent.includes('2.000'));
 w.defineIndustryGoal('BT');assert.equal(w.document.getElementById('goalForm').elements.user.value,'Equipe');assert.equal(w.document.getElementById('goalForm').elements.brand.value,'BT');
 w.show('hoje');assert(w.document.getElementById('commercialActivity').textContent.includes('Pedido atualizado'));assert(w.document.getElementById('commercialActivity').textContent.includes('aguardando nuvem'));
 w.eval("testState.fulfillments.push({id:'f1',orderId:'o1',clientId:'c1',stage:'Em transporte',due:'2026-10-06',owner:'Marlene'});");w.show('office');assert(w.document.getElementById('app').textContent.includes('Pedido · Em transporte'));assert(w.document.getElementById('app').textContent.includes('Processos'));
 w.show('crm');const teamForm=w.document.getElementById('crmOpportunityForm');teamForm.elements.namedItem('notes').value='Manter texto';
 await new Promise(resolve=>setTimeout(resolve,0));const originalFetch=w.fetch;w.fetch=async(url,options)=>url.includes('/commercial/activity')?{ok:true,json:async()=>[{entityId:'remote-v',user:'Erika',kind:'visit',action:'upsert',at:'2026-10-07T20:00:00Z',clientName:'Cliente de Erika'}]}:originalFetch(url,options);
 await w.loadCommercialActivity();assert(w.document.getElementById('commercialActivity').textContent.includes('Cliente de Erika'));assert.equal(w.document.getElementById('crmOpportunityForm'),teamForm);assert.equal(teamForm.elements.namedItem('notes').value,'Manter texto');
 w.fetch=originalFetch;
 w.eval("testState.clients.push({id:'lookup',name:'Empresa Busca Única',tradeName:'Fantasia Única',taxId:'27865757000102',state:'AP',owner:'Euler',taxRegime:'SIMPLES'});");
 w.show('pedidos');assert(!w.document.querySelector('#orderForm select[name="priceTable"]'));assert(!w.document.getElementById('orderForm').textContent.includes('Laís não recebe comissão'));
 w.newOrder();let search=w.document.getElementById('orderClientSearch');search.value='27.865.757/0001-02';w.filterOrderClients(search.value,true);assert.equal(w.document.getElementById('orderForm').elements.clientId.value,'lookup');assert.equal(w.document.getElementById('orderForm').elements.priceTable.value,'AP');assert.equal(w.document.getElementById('orderClientPicker').hidden,true);
 w.newClient();w.document.getElementById('c_taxId').value='27865757000102';const cnpjFetch=w.fetch;let resolveLookup;w.fetch=async(url,options)=>url.includes('/lookup-cnpj')?{ok:true,json:()=>new Promise(resolve=>resolveLookup=resolve)}:cnpjFetch(url,options);
 const lookupPromise=w.lookupClientCNPJ();await new Promise(resolve=>setTimeout(resolve,0));w.document.getElementById('c_name').value='Edição manual preservada';resolveLookup({client:{name:'Nome consultado',city:'Belém',state:'PA',stateRegistration:'151234567',taxRegime:'SIMPLES'},source:'Fonte de teste'});await lookupPromise;assert.equal(w.document.getElementById('c_name').value,'Edição manual preservada');assert.equal(w.document.getElementById('c_city').value,'Belém');assert.equal(w.document.getElementById('c_stateRegistration').value,'151234567');w.fetch=cnpjFetch;
 w.show('admin');const sellerForm=w.document.getElementById('memberCreateForm');const fields={user:'Nova Vendedora',fullName:'Nome de Teste',document:'12345678900',email:'teste@example.com',phone:'91999999999',bank:'Banco Teste',accountType:'Corrente',branch:'0001',accountNumber:'123',pixKey:'teste@example.com',commissionRate:'2,50'};for(const [name,value]of Object.entries(fields))sellerForm.elements.namedItem(name).value=value;
 sellerForm.querySelector('input[name="sectors"][value="finance"]').checked=true;w.toggleSellerFields(sellerForm);assert(sellerForm.querySelector('input[value="finance"]').disabled);assert(!sellerForm.querySelector('input[value="finance"]').checked);
 await w.createMember({preventDefault(){},target:sellerForm});assert.equal(request.profile.commissionRate,'2.50');assert(request.sectors.includes('commercial'));assert(!request.sectors.includes('finance'));assert(w.eval("testState.sellers.includes('Nova Vendedora')"));
 for(const user of ['Marlene','Euler']){
  w.eval("testState.user="+JSON.stringify(user)+";testState.pending=[{changeId:'blocked-order',type:'order',data:{id:'blocked',brand:'BT',priceTable:'AP',items:[{brand:'BT',sku:'missing',tableId:'removed'}]}}];testState.syncFaults={'blocked-order':'Tabela inativa'};");
  w.show('hoje');await w.sync();assert.equal(w.document.querySelector('#tabs button[data-tab="hoje"]').getAttribute('aria-current'),'page');assert(!w.document.getElementById('app').textContent.includes('Configuração e sincronização'));assert.equal(w.eval('testState.pending.length'),1);
  w.show('clientes');assert(w.document.getElementById('clientForm'));w.show('pedidos');assert(w.document.getElementById('orderForm'));w.L2Live.pause();
 }
 dom.window.close();console.log('Atualização de números, preservação do formulário/foco, feed local, entrega no escritório e criação de vendedor: OK');
})().catch(error=>{console.error(error);process.exit(1)});
