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
