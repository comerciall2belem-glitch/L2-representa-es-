/* Quotes and approvals use server calculations; no financial permissions are granted here. */
window.L2CPQ=(()=>{
 let quotes=[],loading=false;
 const status=text=>{const el=document.getElementById('cpqStatus');if(el)el.textContent=text};
 async function request(path,method='GET',body){if(!s.token)throw Error('Entre no sistema.');if(s.pending.length)throw Error('Sincronize os registros pendentes antes de operar o CPQ.');const response=await fetch(s.server+'/api/cpq'+path,{method,headers:{Authorization:'Bearer '+s.token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});if(!response.ok){const data=await response.json();throw Error(typeof data.detail==='string'?data.detail:'Revise os campos da proposta.')}return response;}
 function panel(){return `<section class="box" id="cpqWorkspace"><h3>CPQ · Propostas e alçadas</h3><p>Preços, frete e pedido mínimo conferidos na nuvem. Até 5%: automático; acima de 5% até 10%: gestor; acima de 10%: diretoria. A aprovação exige outro usuário solicitante.</p>${tab==='pedidos'?`<div class="row"><label>Canal B2B<select id="cpqChannel"><option>B2B</option><option>VAREJO</option><option>REVENDA</option><option>ATACADO</option></select></label><label>Desconto (%)<input id="cpqDiscount" type="number" min="0" max="100" step="0.01" value="0"></label><label>Oportunidade vinculada<select id="cpqOpportunity"><option value="">Sem oportunidade</option>${salesScope().opportunities.filter(o=>o.stage!=='Perdido').map(o=>`<option value="${esc(o.id)}">${esc(client(o.clientId).name)} · ${esc(o.brand)}</option>`).join('')}</select></label></div><button type="button" onclick="L2CPQ.create()">Gerar proposta CPQ do carrinho</button> <button type="button" class="secondary" onclick="L2CPQ.loadMix()">Sugerir ampliação de mix</button><div id="cpqMix"></div>`:''}<button type="button" class="secondary" onclick="L2CPQ.load()">Atualizar propostas e aprovações</button><p id="cpqStatus" role="status"></p><div id="cpqQuotes"></div><div id="cpqForecast"></div></section>`;}
 function fillSelector(){const form=document.getElementById('crmOpportunityForm'),select=form?.elements.cpqQuoteId;if(!select)return;const old=select.value;select.replaceChildren(new Option('Selecione a proposta CPQ',''));for(const q of quotes.filter(x=>x.clientId===form.elements.clientId.value&&x.sellerResponsible===form.elements.owner.value))select.add(new Option(q.id.slice(0,8)+' · '+money(q.amount)+' · '+q.approvalStatus,q.id));if(old&&![...select.options].some(x=>x.value===old))select.add(new Option(old,old));select.value=old;}
 function renderQuotes(){fillSelector();const el=document.getElementById('cpqQuotes');if(!el)return;el.innerHTML=quotes.map(q=>`<details class="box"><summary>${esc(client(q.clientId).name||q.clientId)} · ${money(q.amount)} · ${esc(q.approvalStatus)} · ${esc(q.requiredApproval)}</summary><p>${esc(q.id)} · ${esc(q.sellerResponsible)} · desconto ${esc(q.discountPercent)}% · válida até ${esc(q.validUntil)}</p><p>${Object.entries(q.policies).map(([brand,p])=>`${esc(brand)}: frete ${esc(p.freight)}, mínimo ${money(p.minimum)}${p.paymentMethod?' · '+esc(p.paymentMethod):''}`).join(' · ')}</p>${q.approvalStatus==='Pendente'&&['Ana Paula','Euler'].includes(s.user)&&q.createdBy!==s.user?`<label>Justificativa da decisão<input id="cpqReason-${esc(q.id)}" maxlength="1000"></label><button type="button" onclick="L2CPQ.decide('${esc(q.id)}',true)">Aprovar alçada</button> <button type="button" class="secondary" onclick="L2CPQ.decide('${esc(q.id)}',false)">Recusar</button>`:''}${q.approvalStatus==='Aprovada'?`<button type="button" onclick="L2CPQ.pdf('${esc(q.id)}')">Emitir PDF</button><label>Canal de envio<select id="cpqSend-${esc(q.id)}"><option>WhatsApp</option><option>E-mail</option><option>Link</option></select></label><label>Comprovação do envio / aceite<input id="cpqEvidence-${esc(q.id)}" maxlength="1000" placeholder="Registre destinatário, data e retorno do cliente"></label><button type="button" class="secondary" onclick="L2CPQ.action('${esc(q.id)}','dispatch')">Registrar envio realizado</button> <button type="button" class="secondary" onclick="L2CPQ.action('${esc(q.id)}','accept')">Registrar aceite</button> <button type="button" ${q.convertedOrderId?'disabled':''} onclick="L2CPQ.action('${esc(q.id)}','convert')">${q.convertedOrderId?'Pedido já gerado':'Converter em pedido'}</button>`:''}<p>${q.documentIssuedAt?'PDF emitido · ':''}${q.sentAt?'Envio registrado · ':''}${q.acceptedAt?'Aceite registrado · ':''}${q.convertedOrderId?'Pedido '+esc(q.convertedOrderId):''}</p></details>`).join('')||'<p>Nenhuma proposta CPQ registrada.</p>';}
 async function load(){if(loading)return;loading=true;status('Consultando propostas…');try{quotes=await (await request('/quotes')).json();renderQuotes();status('Propostas atualizadas.')}catch(e){status(e.message)}finally{loading=false}}
 async function create(){try{status('Calculando preços e regras…');const draft=orderDraft(),form=document.getElementById('orderForm'),items=pricesForTable(draft.priceTable).map(p=>({brand:p.brand,sku:p.sku,tableId:catalogTableId(p),quantity:Number(draft.quantities[p.brand+'|'+p.sku]||0)})).filter(i=>i.quantity>0);const data={clientId:draft.clientId,sellerResponsible:administrativeOrderEntry()?form.elements.sellerResponsible.value:s.user,priceTable:draft.priceTable,channel:document.getElementById('cpqChannel').value,paymentTerms:form.elements.paymentTerms.value.replace(/\s/g,''),discountPercent:document.getElementById('cpqDiscount').value,opportunityId:document.getElementById('cpqOpportunity').value,items};await request('/quotes','POST',data);await load();status('Proposta registrada. Confira a alçada antes de emitir o PDF.')}catch(e){status(e.message)}}
 async function decide(id,approve){try{const reason=document.getElementById('cpqReason-'+id).value;await request('/quotes/'+encodeURIComponent(id)+'/decision','POST',{approve,reason});await load()}catch(e){status(e.message)}}
 async function pdf(id){try{const response=await request('/quotes/'+encodeURIComponent(id)+'/pdf');downloadBlob(await response.blob(),'L2_Proposta_'+id+'.pdf');await load();status('PDF emitido. O envio ao cliente precisa ser realizado e registrado.')}catch(e){status(e.message)}}
 async function action(id,kind){try{const evidence=document.getElementById('cpqEvidence-'+id)?.value||'',data=kind==='convert'?null:kind==='dispatch'?{evidence,channel:document.getElementById('cpqSend-'+id).value}:{evidence};await request('/quotes/'+encodeURIComponent(id)+'/'+kind,'POST',data);if(kind==='convert')await sync();await load();status(kind==='convert'?'Pedido gerado e integrado.':'Registro salvo.')}catch(e){status(e.message)}}
 async function loadMix(){try{const id=orderDraft().clientId;if(!id)throw Error('Selecione um cliente no carrinho.');const out=await (await request('/mix/'+encodeURIComponent(id))).json(),el=document.getElementById('cpqMix');el.innerHTML=`<p>${esc(out.reason)}</p><ul>${out.products.map(x=>`<li>${esc(x.brand)} · ${esc(x.sku)} · ${esc(x.description)} — ${x.quantitySold} unidades faturadas no segmento</li>`).join('')}</ul>`}catch(e){status(e.message)}}
 async function loadForecast(){try{const out=await (await request('/forecast')).json(),el=document.getElementById('cpqForecast');if(!el)return;el.innerHTML='<h4>Forecast · carteira e média global</h4><p>'+esc(out.basis)+'</p><ul>'+Object.entries(out.rates).map(([stage,r])=>`<li>${esc(stage)}: ${r.rate===null?'Sem base suficiente':(100*r.rate).toFixed(1)+'%'} · ${r.sample} resultados · ${esc(r.message)}</li>`).join('')+'</ul>'}catch(e){status(e.message)}}
 function bind(){window.L2SmartPedido?.bind();if(!['crm','pedidos'].includes(tab)||!s.token)return;const app=document.getElementById('app');if(!app||document.getElementById('cpqWorkspace'))return;app.insertAdjacentHTML('beforeend',panel());const form=document.getElementById('crmOpportunityForm');if(form){form.elements.clientId.addEventListener('change',fillSelector);form.elements.owner.addEventListener('change',fillSelector);}load();if(tab==='crm')loadForecast();}
 return {bind,panel,load,create,decide,pdf,action,loadMix,loadForecast};
})();

window.L2SmartPedido = (() => {
    async function request(path, data) {
        const upload = data instanceof FormData;
        const response = await fetch(s.server + '/api/smart-pedido/' + path, {
            method: data ? 'POST' : 'GET',
            headers: {
                Authorization: 'Bearer ' + s.token,
                ...(data && !upload ? {'Content-Type': 'application/json'} : {})
            },
            body: data ? (upload ? data : JSON.stringify(data)) : undefined
        });
        const body = await response.json();
        if (!response.ok) throw Error(typeof body.detail === 'string' ? body.detail : 'Confira os dados do pedido.');
        return body;
    }

    async function bind() {
        const form = document.getElementById('orderForm');
        if (tab !== 'pedidos' || !s.token || !form) return;
        const token = s.token;
        const {active, official} = await request('status').catch(() => ({active: false}));
        if (!active || s.token !== token || !form.isConnected || document.getElementById('smartPedidoButton')) return;
        const button = document.createElement('button');
        button.id = 'smartPedidoButton';
        button.type = 'button';
        button.textContent = 'Smart Pedido';
        button.addEventListener('click', () => open(official));
        form.before(button);
    }

    function open(official) {
        const dialog = document.createElement('dialog');
        dialog.className = 'l2-dialog';
        dialog.setAttribute('aria-labelledby', 'smartPedidoTitle');
        dialog.innerHTML = `
            <h3 id="smartPedidoTitle">Smart Pedido</h3>
            ${official ? '' : '<p>Modo de revisão. A gravação oficial está desativada.</p>'}
            <label>Cliente<select name="customer"></select></label>
            <div class="row">
                <label>Tabela<select name="table"></select></label>
                <label>Canal<select name="channel">
                    <option>B2B</option><option>VAREJO</option><option>REVENDA</option><option>ATACADO</option>
                </select></label>
                <label>Prazo em dias<input name="terms" placeholder="Ex. 30/60"></label>
            </div>
            <label>Referência ou produto<input name="query" type="search"></label>
            <button type="button" data-action="voice">Ditar produto</button>
            <label>Foto do catálogo<input name="photo" type="file" accept="image/jpeg,image/png,image/webp"></label>
            <div data-results></div>
            <div data-cart></div>
            <div data-review></div>
            <p role="status"></p>
            <button type="button" data-action="review">Revisar pedido</button>
            <button type="button" data-action="close" class="secondary">Fechar</button>`;
        const field = name => dialog.querySelector('[name="' + name + '"]');
        const action = name => dialog.querySelector('[data-action="' + name + '"]');
        const review = dialog.querySelector('[data-review]');
        const results = dialog.querySelector('[data-results]');
        const cart = dialog.querySelector('[data-cart]');
        const status = dialog.querySelector('[role="status"]');
        const rows = new Map();
        let catalog = [];
        let generation = 0;
        const requestId = crypto.randomUUID();
        let draftRevision = 0;
        let busy = false;
        const customers = field('customer');
        customers.add(new Option('Selecione o cliente', ''));
        for (const customer of s.clients) customers.add(new Option(customer.name, customer.id));
        customers.value = orderDraft().clientId || '';
        const normal = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

        function invalidate() {
            draftRevision++;
            review.replaceChildren();
        }

        function showResults(products) {
            results.replaceChildren();
            for (const p of products.slice(0, 12)) {
                const key = JSON.stringify([p.tableId, p.brand, p.sku]);
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'secondary';
                button.textContent = [p.brand, p.sku, p.description, money(p.price)].join(' · ');
                button.onclick = () => {
                    if (rows.has(key)) return rows.get(key).quantity.focus();
                    const line = document.createElement('fieldset');
                    const unit = p.saleUnit || s.industries.find(i => (i.id || i.name) === p.brand)?.saleUnit;
                    const pack = p.packSize || s.industries.find(i => (i.id || i.name) === p.brand)?.packSize;
                    line.innerHTML = `<legend>${esc(p.brand)} · ${esc(p.sku)}</legend>
                        <label>Quantidade em unidades<input type="number" min="1" max="100000" step="1" value="${Number(pack) || 1}"></label>
                        <label><input type="checkbox" ${unit ? '' : 'disabled'}> ${unit ? 'Confirmo a unidade de venda ' + esc(unit) + (pack ? ' · embalagem com ' + esc(pack) : '') : 'Unidade de venda pendente no catálogo'}</label>
                        <button type="button" class="secondary">Remover</button>`;
                    const [quantity, confirmUnit] = line.querySelectorAll('input');
                    line.querySelector('button').onclick = () => {
                        rows.delete(key);
                        line.remove();
                        invalidate();
                    };
                    rows.set(key, {p, quantity, confirmUnit, unit});
                    cart.append(line);
                    invalidate();
                    quantity.focus();
                };
                results.append(button);
            }
        }

        function search() {
            const query = normal(field('query').value).trim();
            showResults(query ? catalog.filter(p => normal([p.sku, p.description, p.brand].join(' ')).includes(query)) : []);
        }

        async function loadCatalog() {
            const revision = ++generation;
            const id = customers.value;
            const table = field('table').value;
            rows.clear();
            cart.replaceChildren();
            results.replaceChildren();
            catalog = [];
            invalidate();
            if (!id) return;
            const response = await fetch(s.server + '/api/prices/' + encodeURIComponent(id) + '?price_table=' + encodeURIComponent(table), {
                headers: {Authorization: 'Bearer ' + s.token}
            });
            if (revision !== generation) return;
            if (!response.ok) throw Error('Não foi possível carregar a tabela oficial do cliente.');
            const data = await response.json();
            if (revision !== generation) return;
            catalog = data.prices.filter(p => p.active !== false).map(p => ({...p, tableId: catalogTableId(p)}));
            search();
        }

        function selectCustomer() {
            const uf = String(client(customers.value).state || '').toUpperCase();
            const ap = ['AP', 'AMAPA', 'AMAPÁ'].includes(uf);
            const table = field('table');
            table.replaceChildren(...(ap ? ['AP', 'PA'] : ['PA']).map(value => new Option(value, value)));
            loadCatalog().catch(error => {status.textContent = error.message;});
        }

        customers.addEventListener('change', selectCustomer);
        field('table').addEventListener('change', () => loadCatalog().catch(error => {status.textContent = error.message;}));
        field('query').addEventListener('input', search);
        field('photo').addEventListener('change', async () => {
            const photo = field('photo').files[0];
            if (!photo || !customers.value) {
                status.textContent = 'Selecione o cliente e uma foto do catálogo.';
                return;
            }
            const data = new FormData();
            data.append('photo', photo);
            data.append('clientId', customers.value);
            const revision = generation;
            status.textContent = 'Lendo referências na foto…';
            try {
                const {lines} = await request('foto', data);
                if (revision !== generation) return;
                const tokens = new Set(lines.flatMap(line => normal(line).split(/[^a-z0-9._/-]+/)));
                const found = catalog.filter(p => tokens.has(normal(p.sku)) || lines.some(line => normal(line) === normal(p.description)));
                showResults(found);
                status.textContent = found.length ? 'Selecione os itens que correspondem à foto.' : 'Nenhuma referência encontrada. Tente buscar pelo texto.';
            } catch (error) {
                status.textContent = error.message;
            }
        });
        action('voice').onclick = () => {
            const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
            if (!Recognition) {
                status.textContent = 'Ditado indisponível neste navegador. Use o microfone do teclado no campo de busca.';
                field('query').focus();
                return;
            }
            const voice = new Recognition();
            voice.lang = 'pt-BR';
            voice.onresult = event => {
                field('query').value = event.results[0][0].transcript;
                search();
            };
            voice.onerror = () => {status.textContent = 'O microfone não retornou texto. Digite a referência.';};
            voice.start();
        };
        field('terms').addEventListener('input', invalidate);
        field('channel').addEventListener('change', invalidate);
        cart.addEventListener('input', invalidate);
        action('review').onclick = async () => {
            if (busy) return;
            invalidate();
            try {
                const items = Array.from(rows.values(), ({p, quantity, confirmUnit, unit}) => {
                    if (!confirmUnit.checked || !quantity.reportValidity()) throw Error('Confira quantidade e unidade de venda de cada item.');
                    return {sku: p.sku, brand: p.brand, tableId: p.tableId, quantity: Number(quantity.value), saleUnit: unit};
                });
                if (!customers.value || !items.length || !field('terms').value.trim()) throw Error('Selecione o cliente, inclua itens e informe o prazo.');
                const draft = {clientId: customers.value, priceTable: field('table').value, channel: field('channel').value,
                    paymentTerms: field('terms').value.replace(/\s/g, ''), items};
                busy = true;
                const revision = draftRevision;
                status.textContent = 'Conferindo condições oficiais…';
                const {order, review: signature} = await request('revisar', draft);
                if (revision !== draftRevision || !dialog.open) return;
                review.innerHTML = `<h4>Confira antes de confirmar</h4><ul>
                    ${order.items.map(i => `<li>${esc(i.brand)} · ${esc(i.sku)} · ${i.quantity} · ${money(i.unitPrice)} por unidade · ${money(i.subtotal)}</li>`).join('')}
                    </ul><p>${Object.entries(order.policies).map(([brand, p]) => esc(brand + ' · ' + p.freight + ' · ' + p.paymentTerms + ' dias')).join('<br>')}</p>
                    <p>Total <strong>${money(order.amount)}</strong></p>
                    ${signature ? '<button type="button">Confirmar pedido oficial</button>' : ''}`;
                status.textContent = '';
                if (!signature) return;
                const button = review.querySelector('button');
                button.onclick = async () => {
                    const controls = Array.from(dialog.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled)'));
                    for (const control of controls) control.disabled = true;
                    const preventClose = event => event.preventDefault();
                    dialog.addEventListener('cancel', preventClose);
                    try {
                        const {orderId} = await request('confirmar', {draft, review: signature, requestId});
                        status.textContent = 'Pedido gravado. Atualizando o histórico…';
                        await sync();
                        if (!s.orders.some(o => o.id === orderId)) throw Error('Pedido gravado. Tente novamente para atualizar o histórico.');
                        status.textContent = 'Pedido confirmado e gravado no histórico.';
                        action('close').disabled = false;
                        review.replaceChildren();
                        for (const [label, handler] of [['Baixar espelho PDF', downloadOrderPDF], ['Compartilhar pelo WhatsApp', shareOrderPDF]]) {
                            const next = document.createElement('button');
                            next.type = 'button';
                            next.textContent = label;
                            next.onclick = () => handler(orderId);
                            review.append(next);
                        }
                    } catch (error) {
                        status.textContent = error.message;
                        for (const control of controls) control.disabled = false;
                    } finally {
                        dialog.removeEventListener('cancel', preventClose);
                    }
                };
                status.textContent = '';
            } catch (error) {
                status.textContent = error.message;
            } finally {
                busy = false;
            }
        };
        action('close').onclick = () => dialog.close();
        dialog.addEventListener('close', () => dialog.remove(), {once: true});
        document.body.append(dialog);
        dialog.showModal();
        selectCustomer();
    }
    return {bind};
})();
