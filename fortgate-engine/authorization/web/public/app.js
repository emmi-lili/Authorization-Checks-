// Fortgate ID — demo KYC front-end logic.
// Drives the step-by-step animation by calling the engine endpoints in sequence.

const $ = (sel) => document.querySelector(sel);
const fields = ['fullName', 'idNumber', 'nationality', 'birthDate', 'userId'];

// Small delay so each step is visible during the demo.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STEP_DELAY = 850;

let presets = [];

async function api(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Error de red');
  return data;
}

function getUser() {
  return {
    fullName: $('#fullName').value.trim(),
    idNumber: $('#idNumber').value.trim(),
    nationality: $('#nationality').value.trim().toUpperCase(),
    birthDate: $('#birthDate').value.trim(),
    userId: $('#userId').value.trim(),
  };
}

function fillForm(user) {
  for (const f of fields) $('#' + f).value = user[f] ?? '';
}

// ---- Step UI helpers ----
function stepEl(name) {
  return document.querySelector(`.step[data-step="${name}"]`);
}

function startStep(name) {
  const el = stepEl(name);
  el.classList.add('active');
  el.classList.remove('done', 'pass', 'fail', 'review');
  el.querySelector('[data-chip]').textContent = 'analizando…';
}

function finishStep(name, outcome, chipText, detail) {
  const el = stepEl(name);
  el.classList.remove('active');
  el.classList.add('done', outcome);
  const mark = el.querySelector('.mark');
  mark.textContent = outcome === 'pass' ? '✓' : outcome === 'fail' ? '✕' : '!';
  const chip = el.querySelector('[data-chip]');
  chip.textContent = chipText;
  chip.className = 'chip ' + outcome;
  if (detail) {
    const d = el.querySelector('[data-detail]');
    d.textContent = detail;
    d.classList.add('show');
  }
}

function setProgress(pct) {
  $('#progressFill').style.width = pct + '%';
}

function resetSteps() {
  document.querySelectorAll('.step').forEach((el) => {
    el.classList.remove('active', 'done', 'pass', 'fail', 'review');
    el.querySelector('[data-chip]').textContent = '—';
    el.querySelector('[data-chip]').className = 'chip';
    const d = el.querySelector('[data-detail]');
    d.textContent = '';
    d.classList.remove('show');
  });
  setProgress(0);
  $('#verdict').hidden = true;
  $('#resetBtn').hidden = true;
}

// ---- Outcome mapping ----
const statusOutcome = (s) => (s === 'PASS' ? 'pass' : s === 'FAIL' ? 'fail' : 'review');

async function run() {
  const user = getUser();
  $('#runBtn').disabled = true;
  $('#formPanel').querySelectorAll('input, .preset').forEach((e) => (e.disabled = true));
  $('#pipelinePanel').hidden = false;
  resetSteps();
  $('#pipelinePanel').scrollIntoView({ behavior: 'smooth', block: 'start' });

  try {
    // 1. OFAC
    startStep('ofac');
    await sleep(STEP_DELAY);
    const ofac = await api('/api/ofac', user);
    finishStep(
      'ofac',
      statusOutcome(ofac.status),
      ofac.status,
      ofac.matchedEntry
        ? `Coincidencia: ${ofac.matchedEntry} · score ${ofac.matchScore}/100`
        : `Sin coincidencias · score ${ofac.matchScore}/100`,
    );
    setProgress(25);

    // 2. Black / gray list
    startStep('list');
    await sleep(STEP_DELAY);
    const listCheck = await api('/api/list', user);
    const listOutcome = listCheck.blacklisted
      ? 'fail'
      : listCheck.graylisted
        ? 'review'
        : 'pass';
    const listChip = listCheck.blacklisted
      ? 'LISTA NEGRA'
      : listCheck.graylisted
        ? 'LISTA GRIS'
        : 'LIMPIO';
    finishStep(
      'list',
      listOutcome,
      listChip,
      listCheck.matchedEntry ? `Coincidencia: ${listCheck.matchedEntry}` : 'Sin coincidencias',
    );
    setProgress(50);

    // 3. PEP
    startStep('pep');
    await sleep(STEP_DELAY);
    const pep = await api('/api/pep', user);
    finishStep(
      'pep',
      pep.isPEP ? 'review' : 'pass',
      pep.isPEP ? 'ES PEP' : 'NO PEP',
      pep.isPEP ? `${pep.matchedEntry} · riesgo ${pep.riskLevel}` : 'No es persona expuesta',
    );
    setProgress(75);

    // 4. ZK anchor on Midnight
    startStep('anchor');
    await sleep(STEP_DELAY);
    const result = await api('/api/anchor', { user, ofac, listCheck, pep });
    finishStep(
      'anchor',
      'pass',
      'ANCLADO',
      `commitment: ${result.proofCommitment}\ntx: ${result.midnightTxHash}`,
    );
    setProgress(100);

    await sleep(400);
    showVerdict(result.overallStatus);
  } catch (err) {
    alert('Error: ' + err.message);
  } finally {
    $('#resetBtn').hidden = false;
  }
}

function showVerdict(status) {
  const v = $('#verdict');
  const outcome = statusOutcome(status);
  v.className = 'verdict ' + outcome;
  const map = {
    pass: { icon: '✓', title: 'APROBADO', sub: 'El cliente pasó todos los controles. Acceso concedido.' },
    fail: { icon: '✕', title: 'RECHAZADO', sub: 'Coincidencia en sanciones o lista negra. Acceso denegado.' },
    review: {
      icon: '!',
      title: 'REVISIÓN MANUAL',
      sub: 'Señales de riesgo detectadas. Requiere revisión de un analista.',
    },
  };
  $('#verdictBadge').textContent = map[outcome].icon;
  $('#verdictTitle').textContent = map[outcome].title;
  $('#verdictSub').textContent = map[outcome].sub;
  v.hidden = false;
  v.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function reset() {
  $('#pipelinePanel').hidden = true;
  $('#runBtn').disabled = false;
  $('#formPanel').querySelectorAll('input, .preset').forEach((e) => (e.disabled = false));
  $('#formPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---- Init ----
async function init() {
  // Mode pill
  try {
    const mode = await (await fetch('/api/mode')).json();
    $('#modeText').textContent = mode.simulate ? 'Anclaje simulado' : 'Midnight (real)';
    if (!mode.simulate) $('#modePill').classList.add('real');
  } catch {
    $('#modeText').textContent = 'desconocido';
  }

  // Presets
  presets = await (await fetch('/api/presets')).json();
  const wrap = $('#presets');
  presets.forEach((p, i) => {
    const btn = document.createElement('button');
    btn.className = 'preset' + (i === 0 ? ' active' : '');
    btn.textContent = p.label;
    btn.onclick = () => {
      document.querySelectorAll('.preset').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      fillForm(p.user);
    };
    wrap.appendChild(btn);
  });
  if (presets[0]) fillForm(presets[0].user);

  $('#runBtn').onclick = run;
  $('#resetBtn').onclick = reset;
}

init();
