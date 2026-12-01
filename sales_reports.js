/* Reports use the account's already authorized, synchronized collections. */
window.L2SalesReports=(()=>{
let kind='revenue',reportMonth='',preview=false,page=0,taskPage=0,taskStatus='Aberta';
const titles={orders:'Pedidos confirmados',revenue:'Faturamento por cliente e região',commissions:'Comissões a receber',history:'Histórico de compras',abc:'Produtos — Curva ABC',pipeline:'Funil de vendas',conversion:'Taxa de conversão',loss:'Motivos de perda',activity:'Agenda e produtividade',clients:'Positivados e inativos',goals:'Desempenho de metas'};
function selectedMonth(){return reportMonth||window.reportMonth||today().slice(0,7);}
function report(){
 const month=selectedMonth(),inPeriod=x=>String(x||'').startsWith(month),orders=s.orders.filter(o=>inPeriod(o.date)&&o.date<=today()),sold=orders.filter(o=>['Faturado','Entregue'].includes(o.status)),opps=s.opportunities.filter(o=>inPeriod(o.closeDate)),name=id=>client(id).name||id||'Sem cliente',num=v=>Number(v)||0;
 let headers=[],rows=[],note='Base sincronizada da conta. Período: '+month+'. Faturamento considera Faturado e Entregue.';
 const group=(list,key,value)=>{let m=new Map();list.forEach(x=>{let k=key(x);m.set(k,(m.get(k)||0)+value(x))});return [...m].sort((a,b)=>b[1]-a[1])};
 if(kind==='orders'){
  headers=['Pedido','Data','Cliente','Vendedor','Situação','Valor (R$)'];
  rows=orders.filter(o=>['Confirmado','Faturado','Entregue'].includes(o.status)).map(o=>[orderLabel(o.orderNumber),o.date,name(o.clientId),orderSeller(o)||'—',o.status,num(o.amount)]);
  note='Base sincronizada da conta. Período: '+month+'. Pedidos confirmados, faturados ou entregues, pela data do pedido.';
 }
 if(kind==='revenue'){headers=['Cliente','Cidade','UF','Faturamento (R$)'];rows=group(sold,o=>o.clientId,o=>num(o.amount)).map(([id,v])=>[name(id),client(id).city||'—',client(id).state||'—',v]);}
 if(kind==='history'){headers=['Data','Cliente','Produto','Quantidade','Valor (R$)'];rows=sold.flatMap(o=>(o.items?.length?o.items:[{description:'Pedido sem itens detalhados',subtotal:o.amount}]).map(i=>[o.date,name(o.clientId),i.description||i.name||i.sku||'—',num(i.quantity),num(i.subtotal??num(i.unitPrice)*num(i.quantity))]));}
 if(kind==='abc'){headers=['SKU / produto','Quantidade','Receita (R$)','Participação %','Curva'];let m=new Map();sold.forEach(o=>(o.items||[]).forEach(i=>{let k=[i.brand,i.sku||i.code||i.description||i.name].join(' · '),v=m.get(k)||[0,0];v[0]+=num(i.quantity);v[1]+=num(i.subtotal??num(i.unitPrice)*num(i.quantity));m.set(k,v)}));let data=[...m].sort((a,b)=>b[1][1]-a[1][1]),total=data.reduce((n,x)=>n+x[1][1],0),acc=0;rows=data.map(([k,[q,v]])=>{let before=acc;acc+=v;return[k,q,v,total?100*v/total:0,total?(before/total<.8?'A':before/total<.95?'B':'C'):'—']});note+=' ABC por receita acumulada (80% / 95%). Rentabilidade indisponível sem custo histórico.';}
 if(kind==='pipeline'){headers=['Etapa','Negociações','Valor previsto (R$)'];rows=CRM_STAGES.map(stage=>{let a=opps.filter(o=>o.stage===stage);return[stage,a.length,a.reduce((n,o)=>n+num(o.amount),0)]});note+=' Negociações pelo mês alvo de fechamento.';}
 if(kind==='conversion'){headers=['Propostas enviadas','Convertidas','Conversão %'];let proposals=orders.filter(o=>o.proposalSentAt),won=proposals.filter(o=>['Confirmado','Faturado','Entregue'].includes(o.status));rows=[[proposals.length,won.length,proposals.length?100*won.length/proposals.length:0]];note+=' Coorte de pedidos do período com envio de proposta registrado; sem propostas CPQ não vinculadas.';}
 if(kind==='loss'){headers=['Motivo','Negociações perdidas'];rows=group(opps.filter(o=>o.stage==='Perdido'),o=>o.lossReason||'Não informado',()=>1);note+=' Mês alvo de fechamento.';}
 if(kind==='activity'){headers=['Data','Responsável','Cliente','Tipo','Registro'];rows=[...s.visits.filter(v=>inPeriod(v.date)).map(v=>[v.date,v.user||'—',name(v.clientId),'Visita',v.result||v.notes||'—']),...s.interactions.filter(v=>inPeriod(v.at||v.date)).map(v=>[String(v.at||v.date).slice(0,10),v.user||v.owner||'—',name(v.clientId),v.type||v.channel||'Contato',v.notes||v.text||'—'])].sort((a,b)=>a[0].localeCompare(b[0]));}
 if(kind==='clients'){headers=['Cliente','Cidade','Situação','Última compra','Dias sem compra'];rows=s.clients.map(c=>{let dates=s.orders.filter(o=>o.clientId===c.id&&['Faturado','Entregue'].includes(o.status)&&o.date<=today()).map(o=>o.date).concat(c.last_purchase?[c.last_purchase]:[]).sort(),last=dates.at(-1),days=daysSince(last);return[c.name,c.city||'—',sold.some(o=>o.clientId===c.id)?'Positivado':days===null?'Sem histórico':days>=60?'Inativo':'Sem compra no período',last||'—',days??'—']});note+=' Inativos: 60 dias ou mais sem compra; ausência de histórico é identificada separadamente.';}
 if(kind==='goals'){headers=['Responsável','Indústria','Meta (R$)','Realizado (R$)','Atingimento %','Falta (R$)'];rows=L2Goals.expandGoals(s.goals).filter(g=>g.month===month).map(g=>{let actual=sold.filter(o=>g.user==='Equipe'||orderSeller(o)===g.user).reduce((n,o)=>n+(g.brand?(orderBrandTotals(o).get(g.brand)||0)/100:num(o.amount)),0);return[g.user,g.brand||'Todas',num(g.amount),actual,num(g.amount)?100*actual/num(g.amount):0,Math.max(0,num(g.amount)-actual)]});}
 if(kind==='commissions'){if(!financeAllowed())throw Error('Acesso financeiro restrito');headers=['Pedido','Vendedor','Situação','Base (R$)','Percentual','Comissão prevista (R$)','Liberação'];rows=orders.filter(o=>orderSeller(o)&&o.status!=='Cancelado').map(o=>{let rate=sellerOrderRate(o);return[orderLabel(o.orderNumber),orderSeller(o),o.status,num(o.amount),rate??'Não cadastrado',rate===null?'Não apurada':o.sellerCommissionAmount??num(o.amount)*rate/100,'Não informada']});note+=' Comissão do vendedor. Liberação exige registro financeiro explícito; faturamento não comprova liberação.';}
 return{title:titles[kind],period:note,headers,rows};
}
function panel(){
 if(kind==='commissions'&&!financeAllowed())kind='revenue';
 const r=report();
 page=Math.min(page,Math.max(0,Math.ceil(r.rows.length/10)-1));
 return `<h3>Relatórios</h3>
 <div class="row">
 <label>Tipo de relatório<select onchange="L2SalesReports.select(this.value)">${Object.entries(titles).filter(([k])=>k!=='commissions'||financeAllowed()).map(([k,v])=>`<option value="${k}" ${k===kind?'selected':''}>${esc(v)}</option>`).join('')}</select></label>
 <label>Mês do relatório<input type="month" value="${esc(selectedMonth())}" max="${today().slice(0,7)}" onchange="L2SalesReports.setMonth(this.value)"></label>
 </div>
 <p class="muted">${r.rows.length?r.rows.length+' registros':'Sem registros no período'}</p>
 <button type="button" onclick="L2SalesReports.download('xlsx')" ${r.rows.length?'':'disabled'}>Baixar Excel</button>
 <button type="button" class="secondary" onclick="L2SalesReports.download('pdf')" ${r.rows.length?'':'disabled'}>Baixar PDF</button>
 <p id="reportExportStatus" role="status"></p>
 <details ${preview?'open':''} ontoggle="L2SalesReports.setPreview(this.open)"><summary>Prévia do relatório</summary>
 <p class="muted">${esc(r.period)}</p><div class="scroll"><table><thead><tr>${r.headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${r.rows.slice(page*10,page*10+10).map(row=>`<tr>${row.map(v=>`<td>${esc(typeof v==='number'&&!Number.isInteger(v)?v.toLocaleString('pt-BR',{maximumFractionDigits:2}):v)}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${r.headers.length}">Sem registros no período.</td></tr>`}</tbody></table></div><p>${r.rows.length} registros · página ${page+1} <button onclick="L2SalesReports.move(-1)" ${page===0?'disabled':''}>Anterior</button> <button onclick="L2SalesReports.move(1)" ${(page+1)*10>=r.rows.length?'disabled':''}>Próxima</button></p></details>`;
}
function render(){const box=$('salesReports');if(box)box.innerHTML=panel()}
function tasks(){let a=s.tasks.filter(t=>!taskStatus||t.status===taskStatus).sort((a,b)=>String(a.date).localeCompare(String(b.date)));taskPage=Math.min(taskPage,Math.max(0,Math.ceil(a.length/5)-1));return `<details><summary>Pendências cadastradas · ${s.tasks.filter(t=>t.status==='Aberta').length} abertas</summary><label>Status<select onchange="L2SalesReports.taskFilter(this.value)">${['Aberta','Concluída',''].map(v=>`<option value="${v}" ${taskStatus===v?'selected':''}>${v||'Todas'}</option>`).join('')}</select></label><div class="scroll"><table><tr><th>Data</th><th>Atividade</th><th>Status</th><th>Ações</th></tr>${a.slice(taskPage*5,taskPage*5+5).map(t=>`<tr><td>${esc(t.date)}</td><td>${esc(t.text)}</td><td>${esc(t.status)}</td><td><button onclick="editTask('${esc(t.id)}')">Editar</button> <button class="secondary" onclick="deleteEntity('task','${esc(t.id)}')">Excluir</button></td></tr>`).join('')||'<tr><td colspan="4">Nenhuma pendência.</td></tr>'}</table></div><button onclick="L2SalesReports.taskMove(-1)" ${taskPage===0?'disabled':''}>Anterior</button> ${taskPage+1} <button onclick="L2SalesReports.taskMove(1)" ${(taskPage+1)*5>=a.length?'disabled':''}>Próxima</button></details>`}
async function download(ext){
 const status=$('reportExportStatus');
 if(!status||!['pdf','xlsx'].includes(ext))return;
 try{
  if(!s.token)throw Error('Entre no L2 One para baixar o relatório.');
  const data=report();
  if(!data.rows.length)throw Error('Sem registros para exportar neste período.');
  const filename='L2_'+kind+'_'+selectedMonth()+'.'+ext;
  status.textContent='Gerando relatório…';
  const response=await fetch(s.server+'/api/sales-reports/export/'+ext,{
   method:'POST',
   headers:{Authorization:'Bearer '+s.token,'Content-Type':'application/json'},
   body:JSON.stringify(data)
  });
  if(response.status===401||response.status===403)throw Error('Sessão ou acesso indisponível. Entre novamente e confira suas permissões.');
  if(response.status===422||response.status===400)throw Error('O servidor recusou os dados do relatório. Tente outro período.');
  const mime=ext==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if(!response.ok||!response.headers.get('content-type')?.startsWith(mime))throw Error('A exportação está indisponível no servidor.');
  const url=URL.createObjectURL(await response.blob());
  const link=document.createElement('a');
  link.href=url;
  link.download=filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
  status.textContent='Arquivo gerado com '+data.rows.length+' registros.';
 }catch(error){
  status.textContent=error instanceof TypeError?'Confira sua conexão e tente novamente.':error.message;
 }
}
return {
 tasks,render,panel,report,download,
 select(v){if(!Object.hasOwn(titles,v))return;kind=v;page=0;render()},
 setMonth(v){reportMonth=/^\d{4}-(0[1-9]|1[0-2])$/.test(v)&&v<=today().slice(0,7)?v:'';page=0;render()},
 setPreview(open){preview=open},
 move(n){page=Math.max(0,page+n);render()},
 taskFilter(v){taskStatus=v;taskPage=0;show('gestao')},
 taskMove(n){taskPage=Math.max(0,taskPage+n);show('gestao')}
};
})();
