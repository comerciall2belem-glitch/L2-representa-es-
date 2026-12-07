/* Field workspace: separate presentation, shared records and permissions. */
window.L2Field=(()=>{
 const query=matchMedia('(max-width: 767px), (max-width: 1400px) and (pointer: coarse)');
 const active=()=>query.matches&&!!s.token&&!s.mustChangePassword;
 const home=renderSalesHome,nav=workspaceNav;
 let filter='due';
 function rows(){const scope=salesScope();return [...scope.tasks.filter(t=>!CRMOperations.closed(t.status)&&!CRMOperations.routineReminder(t)&&t.date).map(t=>({clientId:t.clientId,date:t.date,text:t.text||'Retorno',kind:'Atividade',taskId:t.user===s.user&&CRMOperations.attendanceTask(t)?t.id:''})),...scope.opportunities.filter(o=>!['Ganho','Perdido','Pós-venda'].includes(o.stage)&&o.followUp).map(o=>({clientId:o.clientId,date:o.followUp,text:o.stage,kind:'Negociação'}))].sort((a,b)=>a.date.localeCompare(b.date));}
 function action(label,id,fn){return sectionAllowed(id)?`<button type="button" data-field-go="${id}">${label}</button>`:'';}

 function goalModel(month=today().slice(0,7)){
  if(!window.L2Goals)return null;
  const goals=managementAllowed()?s.goals:window.L2Goals.expandGoals(s.goals||[]).filter(g=>g.user===s.user);
  return window.L2Goals.compute({...s,goals,orders:salesScope().orders},month,today(),'registered');
 }
 function goalsPanel(){const m=goalModel(window.fieldGoalMonth||today().slice(0,7));if(!m)return '';const cash=v=>v===null?'Não cadastrada':money(v/100);
  return `<details class="box field-goals"><summary>Metas por indústria · ${esc(m.month)}</summary><label>Mês de referência<input type="month" data-field-month value="${esc(m.month)}"></label><button data-field-goals-pdf>Exportar metas em PDF</button><p>${managementAllowed()?'Metas da equipe':'Suas metas individuais'} · vendas confirmadas, pela data do pedido.</p><div class="field-list">${m.rows.map(r=>`<article class="field-goal"><h4>${esc(industryLabel(r.brand))}</h4><dl><div><dt>Meta mensal</dt><dd>${cash(r.target)}</dd></div><div><dt>Vendas confirmadas</dt><dd>${money(r.month/100)}</dd></div><div><dt>Falta atingir</dt><dd>${cash(r.remaining)}</dd></div><div><dt>Atingimento</dt><dd>${r.pct===null?'Sem percentual':r.pct.toFixed(1).replace('.',',')+'%'}</dd></div></dl>${r.target>0?`<progress max="${r.target}" value="${Math.min(r.month,r.target)}" aria-label="Atingimento de ${esc(industryLabel(r.brand))}"></progress>`:''}</article>`).join('')||'<p>Nenhuma indústria cadastrada.</p>'}</div><p class="muted">Valores ausentes permanecem não cadastrados. Pedidos confirmados não equivalem a notas fiscais.</p></details>`;
 }
 let orderLimit=10;
 function exportGoals(){if(!active())return;const m=goalModel(window.fieldGoalMonth||today().slice(0,7)),PDF=window.jspdf?.jsPDF;if(!m||!PDF)return alert('Atualize o aplicativo para carregar o PDF.');const doc=new PDF(),cash=v=>v===null?'Não cadastrada':money(v/100);let y=20;
  const line=(text,bold=false)=>{doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(bold?12:10);for(const part of doc.splitTextToSize(String(text),175)){if(y>275){doc.addPage();y=20;}doc.text(part,16,y);y+=6;}};
  line('L2 ONE - Metas por indústria',true);line('Mês: '+m.month+' | '+(managementAllowed()?'Equipe':s.user));line('Vendas confirmadas pela data do pedido.');line('Valores ausentes = não cadastrados.');y+=5;
  for(const r of m.rows){line(industryLabel(r.brand),true);line('Meta: '+cash(r.target)+' | Vendas: '+money(r.month/100));line('Falta atingir: '+cash(r.remaining)+' | Atingimento: '+(r.pct===null?'Sem percentual':r.pct.toFixed(1).replace('.',',')+'%'));y+=4;}
  line('Pedido confirmado não equivale a nota fiscal.');downloadBlob(doc.output('blob'),'metas-industrias-'+m.month+'.pdf');
 }
 function orderPanel(){if(!sectionAllowed('pedidos'))return '';const orders=salesScope().orders.slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))),shown=orders.slice(0,orderLimit);
  return `<details class="box field-order-pdfs"><summary>Cópias dos pedidos em PDF · ${orders.length}</summary><div class="field-list">${shown.map(o=>`<article class="field-card"><h4>Pedido ${esc(o.orderNumber?orderLabel(o.orderNumber):'aguardando número')}</h4><p>${esc(client(o.clientId).name||'Cliente não informado')} · ${esc(o.date)} · ${esc(o.status)}</p><p>${money(o.amount)}</p><div class="field-actions"><button data-field-order="${esc(o.id)}" data-mode="download" ${o.orderNumber?'':'disabled'}>Baixar PDF</button><button data-field-order="${esc(o.id)}" data-mode="share" ${o.orderNumber?'':'disabled'}>Enviar cópia PDF</button></div></article>`).join('')||'<p>Nenhum pedido registrado na sua carteira.</p>'}</div>${orders.length>shown.length?'<button data-field-more>Ver mais pedidos</button>':''}<p data-field-pdf-status role="status"></p></details>`;
 }
 function pdfStatus(message){const el=document.querySelector('[data-field-pdf-status]');if(el)el.textContent=message;}
 async function orderPDF(id,mode){if(!active()||!sectionAllowed('pedidos'))return;const o=salesScope().orders.find(o=>o.id===id);if(!o||!o.orderNumber)return pdfStatus('Sincronize o pedido para obter seu número antes de gerar a cópia.');
  try{const blob=orderPDFBlob(o),name=orderFileName(o),file=new File([blob],name,{type:'application/pdf'}),data={title:'Cópia do pedido L2 One',text:orderShareText(o),files:[file]};
   if(mode==='share'&&navigator.share&&navigator.canShare?.({files:[file]})){await navigator.share(data);pdfStatus('Cópia encaminhada à tela de compartilhamento. Confira o destinatário e conclua o envio no aplicativo.');}
   else{downloadBlob(blob,name);pdfStatus(mode==='share'?'PDF baixado. Anexe a cópia na conversa do cliente para concluir o envio.':'Cópia do pedido baixada em PDF.');}
  }catch(e){pdfStatus(e.name==='AbortError'?'Compartilhamento cancelado.':e.message||'Não foi possível gerar o PDF.');}
 }
 async function loadPDFTables(d){
  const select=d.querySelector('#fieldTableChoice'), status=d.querySelector('#fieldTableStatus');
  const uf=d.querySelector('#fieldTableUF').value, token=s.token, request=Symbol();
  d.tableRequest=request;
  const current=()=>d.isConnected&&d.tableRequest===request&&s.token===token;
  select.replaceChildren(new Option(uf?'Carregando indústrias…':'Selecione o estado primeiro',''));
  select.disabled=true;status.textContent='';
  if(!uf)return;
  try{
   if(!token||!navigator.onLine)throw Error('Entre no sistema e conecte-se para consultar as tabelas.');
   const r=await fetch(s.server+'/api/catalog/pdf-tables?uf='+encodeURIComponent(uf),{headers:{Authorization:'Bearer '+token},cache:'no-store'});
   if(!r.ok)throw Error('Não foi possível carregar as indústrias. Toque em Atualizar lista para tentar de novo.');
   const tables=await r.json();
   if(!current())return;
   select.replaceChildren(new Option(tables.length?'Selecione a indústria e a tabela':'Nenhuma tabela ativa para este estado',''));
   for(const t of tables)select.add(new Option([industryLabel(t.brand),t.title,t.state==='ALL'?'PA/AP':t.state].filter(Boolean).join(' · '),t.id));
   select.disabled=!tables.length;
  }catch(e){if(current()){select.replaceChildren(new Option('Lista indisponível',''));status.textContent=e.message;}}
 }
 function openTables(){
  if(!s.token||s.mustChangePassword||!sectionAllowed('marcas'))return;
  document.getElementById('fieldTableDialog')?.remove();
  const d=document.createElement('dialog');
  d.id='fieldTableDialog';
  d.className='field-dialog';
  d.setAttribute('aria-label','Tabela de preços em PDF');
  d.innerHTML=`<h3>Tabela de preços em PDF</h3><label>Estado<select id="fieldTableUF"><option value="">Selecione</option><option value="PA">Pará</option><option value="AP">Amapá</option></select></label><label>Indústria e tabela<select id="fieldTableChoice" disabled><option value="">Selecione o estado primeiro</option></select></label><p id="fieldTableStatus" role="status"></p><div class="field-actions"><button type="button" id="fieldTableShare" hidden>Preparar envio</button><button type="button" id="fieldTableDownload">Baixar PDF</button><button type="button" id="fieldTableReload" class="secondary">Atualizar lista</button><button type="button" id="fieldTableClose" class="secondary">Fechar</button></div>`;
  const share=d.querySelector('#fieldTableShare'), download=d.querySelector('#fieldTableDownload');
  const resetShare=()=>{
   d.preparedTable=null;
   share.textContent='Preparar envio';
   d.querySelector('#fieldTableStatus').textContent='';
  };
  const reload=()=>{resetShare();return loadPDFTables(d);};
  document.body.appendChild(d);
  d.querySelector('#fieldTableUF').onchange=reload;
  d.querySelector('#fieldTableChoice').onchange=resetShare;
  d.querySelector('#fieldTableReload').onclick=reload;
  d.querySelector('#fieldTableClose').onclick=()=>d.close();
  d.addEventListener('close',()=>d.remove(),{once:true});
  download.onclick=()=>downloadTable(d);
  share.hidden=!(navigator.share&&navigator.canShare);
  share.onclick=()=>d.preparedTable?shareTable(d):downloadTable(d,true);
  d.showModal();
 }
 async function downloadTable(d,prepareShare=false){
  const status=d.querySelector('#fieldTableStatus'),download=d.querySelector('#fieldTableDownload'),share=d.querySelector('#fieldTableShare');
  const ufInput=d.querySelector('#fieldTableUF'),tableInput=d.querySelector('#fieldTableChoice');
  const uf=ufInput.value,tableId=tableInput.value,token=s.token,user=s.user,request=d.tableRequest;
  if(!token||!navigator.onLine){status.textContent='Conecte-se para consultar a tabela atualizada.';return;}
  if(!['PA','AP'].includes(uf)||!tableId){status.textContent='Selecione o estado e uma tabela válida.';return;}
  const current=()=>d.open&&d.isConnected&&s.token===token&&s.user===user&&sectionAllowed('marcas')&&d.tableRequest===request&&ufInput.value===uf&&tableInput.value===tableId;
  download.disabled=share.disabled=true;
  status.textContent='Gerando PDF atualizado…';
  try{
   const r=await fetch(s.server+'/api/catalog/table.pdf?uf='+encodeURIComponent(uf)+'&table_id='+encodeURIComponent(tableId),{headers:{Authorization:'Bearer '+token}});
   if(!r.ok)throw Error((await r.json().catch(()=>({}))).detail||'Não foi possível gerar o PDF.');
   const blob=await r.blob();
   if(blob.type!=='application/pdf'||!blob.size)throw Error('O servidor não retornou um PDF válido.');
   if(!current())return;
   const name='tabela-'+tableId.replace(/[^a-zA-Z0-9_-]/g,'-')+'.pdf';
   if(prepareShare){
    const file=new File([blob],name,{type:'application/pdf'});
    if(navigator.canShare({files:[file]})){
     d.preparedTable={file,token,user};
     share.textContent='Compartilhar PDF';
     status.textContent='PDF pronto. Toque em Compartilhar PDF e escolha o WhatsApp.';
     return;
    }
   }
   downloadBlob(blob,name);
   status.textContent=prepareShare?'PDF baixado. Anexe o arquivo na conversa do cliente.':'Tabela atualizada exportada em PDF.';
  }catch(e){
   if(current())status.textContent=e.message;
  }finally{
   download.disabled=share.disabled=false;
  }
 }
 async function shareTable(d){
  const {file,token,user}=d.preparedTable;
  const status=d.querySelector('#fieldTableStatus'),button=d.querySelector('#fieldTableShare');
  if(s.token!==token||s.user!==user||!sectionAllowed('marcas')){
   d.close();
   return;
  }
  button.disabled=true;
  try{
   await navigator.share({files:[file],title:'Tabela de preços L2'});
   status.textContent='Confira o destinatário no aplicativo para concluir o envio.';
  }catch(e){
   status.textContent=e.name==='AbortError'?'Compartilhamento cancelado.':'Use Baixar PDF para anexar a tabela na conversa do cliente.';
  }finally{button.disabled=false;}
 }
 function activityAlert(){let el=document.getElementById('l2FieldActivityAlert');if(!s.token||s.mustChangePassword||!sectionAllowed('marcas'))document.getElementById('fieldTableDialog')?.remove();if(!active()){el?.remove();return;}if(!el){el=document.createElement('div');el.id='l2FieldActivityAlert';el.setAttribute('role','status');el.setAttribute('aria-live','polite');document.getElementById('l2WorkspaceBar')?.after(el);}const due=rows().filter(x=>x.date<=today()),late=due.filter(x=>x.date<today());el.replaceChildren();if(!due.length){el.hidden=true;return;}el.hidden=false;const b=document.createElement('button');b.type='button';b.textContent=`${due.length} atividade(s) para acompanhar · ${late.length} atrasada(s) · Ver alertas`;b.onclick=()=>{filter='due';show('hoje');document.querySelector('.field-counters')?.scrollIntoView({block:'start',behavior:'smooth'});};el.appendChild(b);}

 function card(row){const c=client(row.clientId),phone=String(c.phone||'').replace(/\D/g,''),number=phone.length===10||phone.length===11?'55'+phone:phone;
 return `<article class="field-card"><div class="field-card-heading"><h3>${esc(c.name||'Atividade sem cliente')}</h3><span>${row.date<today()?'Atrasado':row.date===today()?'Hoje':esc(row.date.split('-').reverse().join('/'))}</span></div><p>${esc([c.contact,c.district,c.city].filter(Boolean).join(' · '))}</p><p class="field-note">${esc(row.text)}</p><div class="field-actions">${/^55\d{10,11}$/.test(number)?`<a href="https://wa.me/${number}" target="_blank" rel="noopener noreferrer">WhatsApp</a>`:'<span>Sem WhatsApp válido</span>'}${row.clientId&&sectionAllowed('crm')?`<button type="button" data-field-client="${esc(row.clientId||'')}">Histórico</button>`:''}${row.clientId&&sectionAllowed('registro')?`<button type="button" data-field-visit="${esc(row.clientId)}" data-task="${esc(row.taskId||'')}">Atender</button>`:''}</div></article>`;}
 renderSalesHome=function(){if(!active())return home();const all=rows(),day=today(),late=all.filter(x=>x.date<day),due=all.filter(x=>x.date<=day),upcoming=all.filter(x=>x.date>day),list=filter==='late'?late:filter==='next'?upcoming:due;
 return `<section class="field-home">${home()}<div class="field-welcome"><span>L2 ONE · EM CAMPO</span><h2>Bom trabalho, ${esc(s.user)}!</h2><p>${due.length} retornos pendentes até hoje.</p></div>${typeof lastVisitOrderAction==='function'?lastVisitOrderAction():''}<div class="field-counters"><button data-field-filter="due" aria-pressed="${filter==='due'}"><b>${due.length}</b>Prioridades</button><button data-field-filter="late" aria-pressed="${filter==='late'}"><b>${late.length}</b>Atrasados</button><button data-field-filter="next" aria-pressed="${filter==='next'}"><b>${upcoming.length}</b>Próximos</button></div><div class="field-shortcuts">${action('Marcas e preços','marcas')}${action('Clientes sem comprar','routine')}${sectionAllowed('marcas')?'<button data-field-tables>Exportar tabela PDF</button>':''}</div>${goalsPanel()}${orderPanel()}<h3>Sua fila de atendimentos</h3><div class="field-list">${list.map(card).join('')||'<p class="box">Nenhum retorno registrado neste filtro.</p>'}</div><p class="field-sync" role="status">${navigator.onLine?'Conectado':'Sem conexão'} · ${s.pending.length? s.pending.length+' alterações aguardando sincronização':'Sem alterações locais pendentes'}<br>Última sincronização: ${esc(s.syncAt||'Ainda não registrada')}</p></section>`;
 };
 workspaceNav=function(){nav();document.body.classList.toggle('l2-field',active());if(!active()){activityAlert();return;}const bottom=document.getElementById('l2BottomNav');if(!bottom)return;bottom.replaceChildren();for(const [id,label] of [['hoje','Hoje'],['clientes','Clientes'],['rota','Rota'],['pedidos','Pedidos'],['registro','Atender']]){if(!sectionAllowed(id))continue;const b=document.createElement('button');b.innerHTML=(window.L2Modern?.icon?.(({hoje:'grid',clientes:'users',rota:'pin',pedidos:'bag',registro:'chat'})[id])||'')+'<span>'+label+'</span>';b.dataset.fieldGo=id;b.setAttribute('aria-current',tab===id?'page':'false');bottom.appendChild(b);}activityAlert();};
 document.addEventListener('click',e=>{const b=e.target.closest('[data-field-go],[data-field-client],[data-field-visit],[data-field-filter]');if(!b||!active())return;if(b.dataset.fieldGo){document.body.classList.remove('l2-menu-open');show(b.dataset.fieldGo);}else if(b.hasAttribute('data-field-filter')){filter=b.dataset.fieldFilter;show('hoje');}else if(b.hasAttribute('data-field-client'))openClient360(b.dataset.fieldClient);else if(b.dataset.task)startClientTaskAttendance(b.dataset.task);else prefill(b.dataset.fieldVisit);});
 const resized=()=>{if(!document.querySelector('#app input:focus,#app textarea:focus,#app select:focus'))render();};
 if(query.addEventListener)query.addEventListener('change',resized);else if(query.addListener)query.addListener(resized);
 document.addEventListener('change',e=>{if(e.target.matches('[data-field-month]')&&/^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value)){window.fieldGoalMonth=e.target.value;show('hoje');document.querySelector('.field-goals').open=true;}});
 document.addEventListener('click',e=>{if(!active())return;const b=e.target.closest('[data-field-tables],[data-field-order],[data-field-more],[data-field-goals-pdf]');if(!b)return;if(b.hasAttribute('data-field-goals-pdf'))exportGoals();else if(b.hasAttribute('data-field-tables'))openTables();else if(b.hasAttribute('data-field-more')){orderLimit+=10;show('hoje');document.querySelector('.field-order-pdfs').open=true;}else orderPDF(b.dataset.fieldOrder,b.dataset.mode);});
 const reminders=typeof checkTaskReminders==='function'?checkTaskReminders:null;if(reminders)checkTaskReminders=function(){reminders();activityAlert();};
 document.addEventListener('visibilitychange',activityAlert);
 if(typeof window.setInterval==='function')window.setInterval(()=>{if(active()&&document.visibilityState==='visible')activityAlert();},60000);
 return {active,rows,goalModel,exportGoals,openTables,orderPDF,activityAlert};
})();
if(window.L2Field.active())render();

;(()=>{if(typeof document.createElement!=='function'||!document.head?.appendChild)return;const st=document.createElement('style');st.id='l2-field-layout-compact';st.textContent="@media(max-width:760px){body.l2-modern.l2-field header{display:flex!important;flex-direction:row!important;align-items:center!important;justify-content:space-between!important;flex-wrap:nowrap!important;padding:4px 10px!important;gap:6px!important}body.l2-modern.l2-field header .brand-mark{display:flex!important;align-items:center!important;gap:4px!important;flex-shrink:0}body.l2-modern.l2-field header .brand-logo{width:48px!important;height:34px!important}body.l2-modern.l2-field header .brand-app-name{font-size:10px!important}body.l2-modern.l2-field header .header-actions{display:flex!important;flex-wrap:wrap!important;justify-content:flex-end!important;gap:3px!important;min-width:0}body.l2-modern.l2-field header .header-actions button{padding:4px 6px!important;font-size:11px!important;min-height:44px!important}body.l2-modern.l2-field #network{font-size:10px!important;order:3;flex-basis:100%;text-align:right}body.l2-modern.l2-field #l2WorkspaceBar{min-height:44px!important;padding:3px 10px!important;gap:8px!important}body.l2-modern.l2-field #l2UserBadge{width:34px!important;height:34px!important}body.l2-modern.l2-field #app .l2-b2b-reference{padding:12px!important;margin-top:4px!important}body.l2-modern.l2-field #app .l2-b2b-reference h2{font-size:21px!important;margin:6px 0!important}body.l2-modern.l2-field #app .l2-b2b-targets{margin:10px 0 14px!important;gap:8px!important}body.l2-modern.l2-field #app .l2-b2b-targets>div{padding:10px!important;gap:4px!important}body.l2-modern.l2-field #app .l2-b2b-targets strong{font-size:28px!important}body.l2-modern.l2-field #app .l2-b2b-targets small{font-size:13px!important}body.l2-modern.l2-field #app .l2-b2b-reference article button.l2-b2b-row{padding:9px 0!important}body.l2-modern.l2-field #l2BottomNav button{display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;gap:2px!important;min-height:44px!important;padding:3px!important;font-size:10px!important}body.l2-modern.l2-field #l2BottomNav button svg{display:block!important;width:18px!important;height:18px!important}body.l2-modern.l2-field.l2-menu-open #l2BottomNav{visibility:hidden!important}}";document.head.appendChild(st);const b=document.getElementById('l2SearchButton');if(b){b.textContent='Buscar';b.setAttribute('aria-label','Buscar no L2 One');}})();
