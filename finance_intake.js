(() => {
    'use strict';

    const html = value => String(value ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
    const financial = () => ['Euler', 'Laís'].includes(s.user) && financeAllowed();
    const label = text => html(text || '—');

    async function request(path, options = {}) {
        const response = await fetch(s.server + '/api/finance/' + path, {
            ...options,
            headers: {Authorization: 'Bearer ' + s.token, ...options.headers}
        });
        if (!response.ok) {
            const body = await response.json().catch(() => ({}));
            throw new Error(typeof body.detail === 'string' ? body.detail : 'Confira os campos e tente novamente.');
        }
        return response;
    }

    async function report(button, status, work) {
        button.disabled = true;
        status.textContent = 'Processando…';
        try {
            await work();
        } catch (error) {
            status.textContent = error.message;
        } finally {
            button.disabled = false;
        }
    }

    function sendForm() {
        const box = document.createElement('details');
        box.className = 'box';
        box.innerHTML = `<summary>Enviar documento</summary>
            <form>
                <label>Foto ou PDF <input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png,.webp" required></label>
                <label>Loja, ação ou observação <input name="note" maxlength="300"></label>
                <button type="submit">Enviar para conferência</button>
                <p role="status" aria-live="polite"></p>
            </form>`;
        const form = box.querySelector('form');
        form.onsubmit = event => {
            event.preventDefault();
            report(form.querySelector('button'), form.querySelector('[role=status]'), async () => {
                await request('intake', {method: 'POST', body: new FormData(form)});
                form.reset();
                form.querySelector('[role=status]').textContent = 'Documento enviado ao financeiro.';
            });
        };
        return box;
    }

    function financeOpen() {
        window.financeSection = 'lancamentos';
        window.l2OpenFinanceDocuments = true;
        show('finance');
    }

    function reviewMarkup(doc, queue) {
        const proposal = doc.suggestion || {};
        const options = queue.categories.map(item =>
            `<option ${item === proposal.category ? 'selected' : ''}>${html(item)}</option>`).join('');
        const referenceOptions = (s.settlements || []).filter(row => !Number(row.commissionReceived)).map(row =>
            `<option value="${html(row.id)}">${label(row.brand)} · NF ${label(row.invoiceNumber)} · ${money(row.commissionDue)}</option>`).join('');
        const ledgerOptions = (s.officeFinance || []).map(row =>
            `<option value="${html(row.id)}">${label(row['Descrição'])} · ${label(row.Data)} · ${money(row.Valor)}</option>`).join('');
        return `<form>
            <label>O que fazer<select name="action">
                <option value="expense">Registrar despesa</option><option value="commission">Confirmar comissão</option>
                <option value="attach">Vincular a lançamento existente</option>
                ${queue.canDismiss ? '<option value="dismiss">Arquivar</option>' : ''}
            </select></label>
            <div data-entry>
                <label>Descrição<input name="description" maxlength="240"></label>
                <label>Fornecedor ou indústria<input name="supplier" maxlength="160" value="${html(proposal.supplier)}"></label>
                <div class="row">
                    <label>Valor (R$)<input name="amount" inputmode="decimal" value="${html(proposal.amount?.replace('.', ','))}"></label>
                    <label>Data do documento<input name="issue" type="date"></label>
                    <label>Vencimento<input name="due" type="date" value="${html(proposal.due)}"></label>
                </div>
                <label data-category>Categoria<select name="category"><option value="">Selecione</option>${options}</select></label>
                <label data-reference hidden>Comparar com comissão prevista<select name="settlement_id">
                  <option value="">Selecione a nota, se aplicável</option>${referenceOptions}
                </select></label>
                <label>Centro de custo<input name="center" maxlength="120" value="${html(doc.note?.slice(0, 120))}"></label>
            </div>
            <label data-attach hidden>Lançamento<select name="ledger_id"><option value="">Selecione</option>${ledgerOptions}</select></label>
            <button type="submit">Salvar conferência</button><p role="status"></p>
        </form>`;
    }

    function documentCard(doc, queue, reload) {
        const card = document.createElement('details');
        const state = {pending: 'A conferir', reviewed: 'Conferido', dismissed: 'Arquivado'}[doc.state];
        card.innerHTML = `<summary>${label(doc.filename)} · ${label(state)}</summary>
            <p>${label(doc.sender)} · ${label(new Date(doc.createdAt).toLocaleDateString('pt-BR', {timeZone: 'America/Belem'}))}</p>
            ${doc.note ? '<p>' + html(doc.note) + '</p>' : ''}
            <button type="button" class="secondary" data-download>Baixar original</button>
            <p role="status" data-document-status></p>
            ${doc.ledgerId ? '<button type="button" data-ledger>Abrir lançamento</button>' : ''}
            ${doc.state === 'pending' && !doc.suggestion?.evidenceFound ? '<p>Leitura automática indisponível. Confira o arquivo original.</p>' : ''}
            ${doc.state === 'pending' ? reviewMarkup(doc, queue) : ''}`;
        card.querySelector('[data-download]').onclick = event => report(event.currentTarget,
            card.querySelector('[data-document-status]'), async () => {
                const response = await request('intake/' + encodeURIComponent(doc.id) + '/file');
                const url = URL.createObjectURL(await response.blob());
                const link = document.createElement('a');
                link.href = url;
                link.download = doc.filename;
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                card.querySelector('[data-document-status]').textContent = '';
            });
        const ledgerButton = card.querySelector('[data-ledger]');
        if (ledgerButton) ledgerButton.onclick = async () => {
            if (!(s.officeFinance || []).some(row => row.id === doc.ledgerId)) await sync();
            if ((s.officeFinance || []).some(row => row.id === doc.ledgerId)) editFinanceEntry(doc.ledgerId);
            else card.querySelector('[data-document-status]').textContent = 'Lançamento indisponível. Confira a sincronização.';
        };
        const form = card.querySelector('form');
        if (!form) return card;
        const action = form.elements.action;
        action.onchange = () => {
            const create = ['expense', 'commission'].includes(action.value);
            form.querySelector('[data-entry]').hidden = !create;
            form.querySelector('[data-reference]').hidden = action.value !== 'commission';
            form.querySelector('[data-category]').hidden = action.value !== 'expense';
            form.querySelector('[data-attach]').hidden = action.value !== 'attach';
        };
        form.onsubmit = event => {
            event.preventDefault();
            report(form.querySelector('button'), form.querySelector('[role=status]'), async () => {
                const raw = Object.fromEntries(new FormData(form));
                let data = {action: raw.action};
                if (['expense', 'commission'].includes(raw.action)) {
                    const amount = raw.amount.trim().includes(',') ? raw.amount.trim().replace(/\./g, '').replace(',', '.') : raw.amount.trim();
                    data = {...raw, amount: amount || null, due: raw.due || null, issue: raw.issue || null};
                } else if (raw.action === 'attach') data.ledger_id = raw.ledger_id;
                await request('intake/' + encodeURIComponent(doc.id) + '/review', {
                    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)
                });
                form.querySelector('[role=status]').textContent = 'Conferência salva.';
                if (['expense', 'commission'].includes(raw.action)) await sync();
                if (card.isConnected) await reload(0);
            });
        };
        return card;
    }

    function queuePanel() {
        const box = document.createElement('details');
        box.className = 'box';
        box.open = Boolean(window.l2OpenFinanceDocuments);
        window.l2OpenFinanceDocuments = false;
        box.innerHTML = '<summary>Conferir documentos</summary><p role="status"></p><div></div>';
        const status = box.querySelector('[role=status]');
        const list = box.querySelector('div');
        async function load(offset = 0) {
            status.textContent = 'Consultando documentos…';
            try {
                const data = await (await request('intake?offset=' + offset)).json();
                if (!box.isConnected) return;
                status.textContent = data.pending ? data.pending + ' documento(s) aguardando conferência.' : 'Nenhum documento aguardando conferência.';
                list.replaceChildren(...data.documents.map(doc => documentCard(doc, data, load)));
                if (offset || data.hasMore) {
                    if (offset) list.append(pageButton('Página anterior', Math.max(0, offset - 50)));
                    if (data.hasMore) list.append(pageButton('Próxima página', offset + 50));
                }
            } catch (error) {
                status.textContent = error.message;
            }
        }
        function pageButton(title, offset) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'secondary';
            button.textContent = title;
            button.onclick = () => load(offset);
            return button;
        }
        box.addEventListener('toggle', () => { if (box.open && !status.textContent) load(); });
        return box;
    }

    function bankPanel() {
        const box = document.createElement('details');
        box.className = 'box';
        box.innerHTML = `<summary>Conciliar extrato OFX</summary><form>
            <label>Extrato de uma conta em BRL<input type="file" name="file" accept=".ofx" required></label>
            <button type="submit">Comparar com lançamentos em aberto</button>
            <p role="status"></p></form><div></div>`;
        const form = box.querySelector('form');
        const result = box.querySelector('div');
        form.elements.file.onchange = () => result.replaceChildren();
        form.onsubmit = event => {
            event.preventDefault();
            const file = form.elements.file.files[0];
            const payload = new FormData();
            payload.set('file', file);
            report(form.querySelector('button'), form.querySelector('[role=status]'), async () => {
                const data = await (await request('bank/preview', {method: 'POST', body: payload})).json();
                result.replaceChildren(...data.map(row => bankRow(row, file)));
                form.querySelector('[role=status]').textContent = data.length + ' movimentação(ões) no extrato.';
            });
        };
        return box;
    }

    function bankRow({movement, matched, candidates}, file) {
        const row = document.createElement('div');
        row.className = 'box';
        row.innerHTML = `<p>${label(movement.date)} · ${money(movement.value)} · ${label(movement.memo)}</p><p role="status"></p>`;
        const status = row.querySelector('[role=status]');
        if (matched || !candidates.length) {
            status.textContent = matched ? 'Já conciliada.' : 'Nenhum lançamento em aberto com o mesmo valor.';
            return row;
        }
        const form = document.createElement('form');
        form.innerHTML = `<label>Lançamento<select name="ledger_id" required>
            <option value="">Selecione</option>${candidates.map(item =>
                `<option value="${html(item.id)}">${label(item.description)} · Venc. ${label(item.due)}</option>`).join('')}
            </select></label><button type="submit">Confirmar baixa</button>`;
        row.append(form);
        form.onsubmit = event => {
            event.preventDefault();
            const data = new FormData(form);
            data.set('file', file);
            data.set('movement_id', movement.id);
            report(form.querySelector('button'), status, async () => {
                await request('bank/match', {method: 'POST', body: data});
                form.remove();
                status.textContent = 'Baixa conciliada.';
                const item = (s.officeFinance || []).find(value => value.id === data.get('ledger_id'));
                if (item) Object.assign(item, {'Situação': 'Pago/Recebido', 'Liquidação': movement.date});
            });
        };
        return row;
    }

    function todayTasks() {
        const box = document.createElement('section');
        box.className = 'box';
        if (s.user === 'Marlene') {
            const waiting = (s.fulfillments || []).filter(item => item.owner === s.user &&
                ['Enviado à indústria', 'Confirmado pela indústria'].includes(item.stage));
            if (!waiting.length) return null;
            box.innerHTML = '<h3>Notas a acompanhar</h3>';
            waiting.slice().sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999'))).forEach(item => {
                const order = s.orders.find(row => row.id === item.orderId);
                if (!order || order.status === 'Cancelado') return;
                const button = document.createElement('button');
                button.className = 'secondary';
                button.textContent = 'Pedido ' + (order.orderNumber || '') + ' · ' + client(order.clientId).name +
                    (item.due ? ' · ' + item.due : '');
                button.onclick = () => { show('pedidos'); manageOrderInvoices(order.id); };
                box.append(button);
            });
            return box;
        }
        if (!financial()) return null;
        box.hidden = true;
        request('intake/tasks').then(response => response.json()).then(tasks => {
            const due = (s.officeFinance || []).filter(row => row['Situação'] === 'Previsto' && row.Vencimento && row.Vencimento <= today());
            const labels = [];
            if (tasks.pending) labels.push(tasks.pending + ' documento(s) a conferir');
            if (tasks.divergences) labels.push(tasks.divergences + ' comissão(ões) divergente(s)');
            if (due.length) labels.push(due.length + ' lançamento(s) vencido(s) ou com vencimento hoje');
            if (!labels.length || !box.isConnected) return;
            box.hidden = false;
            box.innerHTML = '<h3>Pendências financeiras</h3><p>' + labels.map(html).join(' · ') + '</p>';
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = 'Abrir financeiro';
            button.onclick = financeOpen;
            box.append(button);
        }).catch(() => {});
        return box;
    }

    function commissionDifferences() {
        const entries = (s.officeFinance || []).filter(row => row['Situação'] === 'Previsto' && Number(row.commissionDifference));
        if (!entries.length) return null;
        const box = document.createElement('section');
        box.className = 'box';
        box.innerHTML = '<h3>Comissões divergentes</h3>';
        entries.forEach(row => {
            const button = document.createElement('button');
            button.className = 'secondary';
            button.textContent = row.Contraparte + ' · Previsto ' + money(row.commissionExpected) +
                ' · Confirmado ' + money(row.Valor) + ' · Diferença ' + money(row.commissionDifference);
            button.onclick = () => editFinanceEntry(row.id);
            box.append(button);
        });
        return box;
    }

    function mount() {
        if (!s.token || !s.server || s.mustChangePassword) return;
        const app = document.getElementById('app');
        if (!app || app.querySelector('[data-finance-intake]')) return;
        const controls = document.createElement('div');
        controls.dataset.financeIntake = '';
        if (tab === 'hoje') {
            const pending = todayTasks();
            if (pending) controls.append(pending);
            if (hasSector('office') || hasSector('finance') || hasSector('commercial') || hasSector('routes') || hasSector('management')) {
                controls.append(sendForm());
            }
        } else if (tab === 'finance' && financial()) {
            controls.append(queuePanel(), sendForm(), bankPanel());
            const differences = commissionDifferences();
            if (differences) controls.append(differences);
        }
        if (controls.childNodes.length) {
            const heading = app.querySelector('.page-heading, .subtabs');
            if (heading && heading.parentNode === app) heading.after(controls);
            else app.prepend(controls);
        }
    }

    const originalRender = render;
    render = function (preview = false) {
        const result = originalRender(preview);
        if (!preview) mount();
        return result;
    };
    mount();
})();
