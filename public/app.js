const files = { lancamentos: '', depara: '' };
const names = { lancamentos: document.querySelector('#lancamentos-name'), depara: document.querySelector('#depara-name') };
const status = document.querySelector('#selection-status');
const runButton = document.querySelector('#run-button');
const result = document.querySelector('#result');

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function updateSelection() {
  const ready = Boolean(files.lancamentos && files.depara);
  runButton.disabled = !ready;
  status.textContent = ready ? 'Dois arquivos carregados. Pronto para conferir.' : 'Selecione os dois arquivos ou carregue um exemplo.';
  result.hidden = true;
}

async function loadExample(kind) {
  try {
    status.textContent = 'Carregando arquivos fictícios...';
    const response = await fetch(`/api/examples/${kind}`);
    if (!response.ok) throw new Error('Não foi possível carregar o exemplo.');
    const data = await response.json();
    files.lancamentos = data.lancamentos;
    files.depara = data.depara;
    names.lancamentos.textContent = kind === 'valid' ? 'lancamentos_corrigido.csv · exemplo' : 'lancamentos.csv · exemplo';
    names.depara.textContent = kind === 'valid' ? 'de_para_completo.csv · exemplo' : 'de_para.csv · exemplo';
    updateSelection();
  } catch (error) {
    status.textContent = error.message;
  }
}

function showError(errors, competence, total) {
  result.hidden = false;
  result.className = 'result bad';
  result.replaceChildren();
  result.append(node('span', 'result-badge', 'Validação interrompida'));
  result.append(node('h3', '', `${errors.length} ${errors.length === 1 ? 'problema encontrado' : 'problemas encontrados'}`));
  result.append(node('p', '', competence ? `${total} lançamentos analisados · competência ${competence}. Nenhum CSV foi gerado.` : 'Confira os arquivos enviados. Nenhum CSV foi gerado.'));
  const list = node('ul');
  for (const error of errors) list.append(node('li', '', error));
  result.append(list);
}

function downloadCsv(filename, content) {
  const blob = new Blob(['\ufeff', content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function showSuccess(data) {
  result.hidden = false;
  result.className = 'result good';
  result.replaceChildren();
  result.append(node('span', 'result-badge', 'Validação aprovada'));
  result.append(node('h3', '', 'Arquivo pronto para importação'));
  result.append(node('p', '', `${data.total} lançamentos analisados · competência ${data.competencia}. Partida dobrada conferida e contas encontradas no de-para.`));
  const button = node('button', 'download', `Baixar ${data.filename}`);
  button.type = 'button';
  button.addEventListener('click', () => downloadCsv(data.filename, data.csv));
  result.append(button);

  const preview = node('div', 'preview');
  const table = node('table');
  const lines = data.csv.trim().split(/\r?\n/).slice(0, 6);
  for (const [index, line] of lines.entries()) {
    const row = node('tr');
    for (const cell of line.split(';')) row.append(node(index ? 'td' : 'th', '', cell));
    table.append(row);
  }
  preview.append(table);
  result.append(preview);
}

for (const kind of ['lancamentos', 'depara']) {
  document.querySelector(`#${kind}-file`).addEventListener('change', async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    if (file.size > 1_000_000) { status.textContent = 'Use arquivos de até 1 MB nesta demonstração.'; return; }
    files[kind] = await file.text();
    names[kind].textContent = file.name;
    updateSelection();
  });
}

document.querySelector('#example-valid').addEventListener('click', () => loadExample('valid'));
document.querySelector('#example-invalid').addEventListener('click', () => loadExample('invalid'));
runButton.addEventListener('click', async () => {
  runButton.disabled = true;
  status.textContent = 'Conferindo lançamentos e regras...';
  try {
    const response = await fetch('/api/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(files),
    });
    if (!response.ok) throw new Error('Não foi possível processar os arquivos.');
    const data = await response.json();
    if (data.valid) showSuccess(data);
    else showError(data.errors, data.competencia, data.total);
    status.textContent = 'Análise concluída.';
  } catch (error) {
    showError([error.message || 'Erro inesperado.'], null, 0);
    status.textContent = 'Falha na análise.';
  } finally {
    runButton.disabled = false;
  }
});

const guidedButton = document.querySelector('#run-demo');
const guidedCases = document.querySelector('#demo-cases');
const guidedSteps = [...document.querySelectorAll('#demo-progress li')];
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function progress(step) {
  guidedSteps.forEach((item, index) => {
    item.classList.toggle('active', index === step);
    item.classList.toggle('done', index < step);
  });
}

async function processExample(kind) {
  const exampleResponse = await fetch(`/api/examples/${kind}`);
  if (!exampleResponse.ok) throw new Error('Não foi possível carregar o lote de teste.');
  const example = await exampleResponse.json();
  const response = await fetch('/api/process', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(example),
  });
  if (!response.ok) throw new Error('A validação do lote falhou.');
  return { inputs: example, result: await response.json() };
}

function firstCsvRow(text) {
  const [header, row] = text.trim().replace(/^\ufeff/, '').split(/\r?\n/);
  const names = header.split(';');
  const values = row.split(';');
  return Object.fromEntries(names.map((name, index) => [name, values[index]]));
}

function showTransformation(inputs, outputCsv) {
  const input = firstCsvRow(inputs.lancamentos);
  const output = firstCsvRow(outputCsv);
  const mapping = inputs.depara.trim().split(/\r?\n/).slice(1).map((line) => line.split(';'))
    .find(([history, type]) => history === input.historico && type === input.tipo);
  if (!mapping || mapping[2] !== output.conta) throw new Error('A comparação entre entrada e saída não confere.');
  const panel = node('section', 'transform-panel');
  panel.append(node('span', 'case-label', 'UMA LINHA, ANTES E DEPOIS'));
  panel.append(node('h4', '', 'O que foi transformado?'));
  panel.append(node('p', '', 'O valor e o sentido do lançamento permanecem; o arquivo contábil recebe conta, chave e formatação próprias.'));
  const flow = node('div', 'transform-flow');
  const source = node('div', 'transform-step');
  source.append(node('span', '', 'ENTRADA ERP'));
  source.append(node('strong', '', `${input.documento} · ${input.tipo} · ${input.valor}`));
  source.append(node('small', '', `Data ${input.data} · histórico: ${input.historico}`));
  const rule = node('div', 'transform-step');
  rule.append(node('span', '', 'REGRA DE-PARA'));
  rule.append(node('strong', '', `${input.tipo} + histórico → ${mapping[2]}`));
  rule.append(node('small', '', `Vigência desde ${mapping[3]}`));
  const target = node('div', 'transform-step');
  target.append(node('span', '', 'SAÍDA CONTÁBIL'));
  target.append(node('strong', '', `${output.conta} · ${output.tipo} · ${output.valor}`));
  target.append(node('small', '', `Data ${output.data} · chave ${output.chave} · CC ${output.cc}`));
  flow.append(source, rule, target);
  panel.append(flow);
  guidedCases.append(panel);
}

function demoCard(label, title, description, kind) {
  const card = node('article', `demo-case ${kind}`);
  card.append(node('span', 'case-label', label));
  card.append(node('h4', '', title));
  card.append(node('p', '', description));
  guidedCases.append(card);
  return card;
}

guidedButton.addEventListener('click', async () => {
  guidedButton.disabled = true;
  guidedButton.textContent = 'Conferindo lotes...';
  guidedCases.hidden = false;
  guidedCases.replaceChildren();
  progress(0);
  try {
    await pause(350);
    progress(1);
    const { inputs: validInputs, result: valid } = await processExample('valid_sep');
    if (!valid.valid || !valid.csv) throw new Error('O lote correto não produziu o arquivo esperado.');
    const approved = demoCard('CASO 1 · APROVADO', `${valid.total} lançamentos conferidos`, `Competência ${valid.competencia}. Regras encontradas, débitos e créditos equilibrados. O CSV contábil está pronto.`, 'success');
    const inputDownload = node('button', 'download secondary', 'Baixar entrada ERP');
    inputDownload.type = 'button';
    inputDownload.addEventListener('click', () => downloadCsv('entrada_erp_202609.csv', validInputs.lancamentos));
    approved.append(inputDownload);
    const download = node('button', 'download', `Baixar ${valid.filename}`);
    download.type = 'button';
    download.addEventListener('click', () => downloadCsv(valid.filename, valid.csv));
    approved.append(download);
    await pause(550);

    progress(2);
    const { result: invalid } = await processExample('invalid');
    if (invalid.valid || !invalid.errors.length || invalid.csv) throw new Error('O lote com erros não foi bloqueado como esperado.');
    const blocked = demoCard('CASO 2 · BLOQUEIO ESPERADO', `${invalid.errors.length} problemas encontrados`, 'Nenhum arquivo foi gerado. O lote de teste contém, de propósito, estas inconsistências:', 'error');
    const list = node('ul');
    invalid.errors.forEach((message) => list.append(node('li', '', message)));
    blocked.append(list);

    await pause(550);
    const { result: corrected } = await processExample('valid');
    if (!corrected.valid || corrected.errors.length || !corrected.csv) throw new Error('O lote corrigido não passou na revalidação.');
    const repaired = demoCard('CASO 2 · CORRIGIDO E REVALIDADO', 'Exportação liberada após as correções', 'Nesta simulação, os arquivos de teste foram corrigidos antes da nova validação:', 'repaired');
    const fixes = node('ul', 'fixes');
    fixes.append(node('li', '', 'Crédito do documento PG-4472 ajustado de R$ 4.900,00 para R$ 5.000,00.'));
    fixes.append(node('li', '', 'Duas regras de de-para adicionadas para o adiantamento AD-9001 (débito e crédito).'));
    repaired.append(fixes);
    repaired.append(node('p', 'recheck', `Reprocessamento pela API: ${corrected.total} lançamentos, zero erros, competência ${corrected.competencia}.`));
    const correctedDownload = node('button', 'download', `Baixar ${corrected.filename}`);
    correctedDownload.type = 'button';
    correctedDownload.addEventListener('click', () => downloadCsv(corrected.filename, corrected.csv));
    repaired.append(correctedDownload);
    showTransformation(validInputs, valid.csv);
    guidedSteps.forEach((item) => { item.classList.remove('active'); item.classList.add('done'); });
    guidedButton.textContent = '↻ Rodar novamente';
  } catch (error) {
    demoCard('ERRO NA DEMONSTRAÇÃO', 'Não foi possível concluir a validação', error.message, 'error');
    guidedButton.textContent = '↻ Tentar novamente';
  } finally {
    guidedButton.disabled = false;
  }
});
