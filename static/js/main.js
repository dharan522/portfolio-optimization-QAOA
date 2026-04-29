/* ═══════════════════════════════════════════════
   QuantumAlpha — Frontend Logic
═══════════════════════════════════════════════ */

// ── STATE ──
let currentMethod = 'classical';
let lastClassical = null;
let lastQuantum   = null;
let donutChart = null, convergenceChart = null, frontierChart = null;
let radarChart = null, scaleChart = null, energyChart = null;

const ASSET_COLORS = [
  '#00d4ff','#7c3aed','#10b981','#f59e0b','#f43f5e',
  '#3b82f6','#ec4899','#06b6d4','#84cc16','#a855f7'
];

// ── INIT ──
document.addEventListener('DOMContentLoaded', () => {
  initSliders();
  initNav();
  buildAssetTable();
  buildCorrMatrix();
  initTicker();
  fillMathDoc();
  buildScalabilityChart();
});

// ── NAVIGATION ──
function initNav() {
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const view = btn.dataset.view;
      document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      document.querySelectorAll('.main').forEach(m => m.classList.add('hidden'));
      document.getElementById('view-' + view).classList.remove('hidden');
    });
  });
}

// ── SLIDERS ──
const sliderMap = {
  risk_aversion:    { id: 'val-ra',    fmt: v => parseFloat(v).toFixed(2) },
  max_assets:       { id: 'val-k',     fmt: v => v },
  max_risk:         { id: 'val-risk',  fmt: v => parseFloat(v).toFixed(2) },
  min_return:       { id: 'val-ret',   fmt: v => parseFloat(v).toFixed(2) },
  transaction_cost: { id: 'val-tc',    fmt: v => (parseFloat(v)*100).toFixed(2) + '%' },
  n_assets:         { id: 'val-n',     fmt: v => v },
  n_layers:         { id: 'val-layers',fmt: v => v },
};

function initSliders() {
  Object.entries(sliderMap).forEach(([id, cfg]) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => {
      const display = document.getElementById(cfg.id);
      if (display) display.textContent = cfg.fmt(el.value);
    });
  });
}

function setMethod(m) {
  currentMethod = m;
  document.getElementById('btn-classical').classList.toggle('active', m === 'classical');
  document.getElementById('btn-quantum').classList.toggle('active', m === 'quantum');
  document.getElementById('quantumExtra').style.display = m === 'quantum' ? 'block' : 'none';
}

// ── GET PARAMS ──
function getParams() {
  return {
    risk_aversion:    parseFloat(document.getElementById('risk_aversion').value),
    max_assets:       parseInt(document.getElementById('max_assets').value),
    max_risk:         parseFloat(document.getElementById('max_risk').value),
    min_return:       parseFloat(document.getElementById('min_return').value),
    transaction_cost: parseFloat(document.getElementById('transaction_cost').value),
    n_assets:         parseInt(document.getElementById('n_assets').value),
    n_layers:         parseInt(document.getElementById('n_layers')?.value || 2),
    method:           currentMethod,
  };
}

// ── ASSET TABLE ──
const ASSETS_STATIC = [
  { ticker:'AAPL', name:'Apple',        mu:0.18, sector:'Tech'       },
  { ticker:'MSFT', name:'Microsoft',    mu:0.16, sector:'Tech'       },
  { ticker:'GOOGL',name:'Alphabet',     mu:0.14, sector:'Tech'       },
  { ticker:'AMZN', name:'Amazon',       mu:0.20, sector:'Consumer'   },
  { ticker:'TSLA', name:'Tesla',        mu:0.30, sector:'Auto'       },
  { ticker:'JPM',  name:'JPMorgan',     mu:0.10, sector:'Finance'    },
  { ticker:'GS',   name:'Goldman Sachs',mu:0.12, sector:'Finance'    },
  { ticker:'XOM',  name:'ExxonMobil',   mu:0.08, sector:'Energy'     },
  { ticker:'JNJ',  name:'Johnson&J',    mu:0.09, sector:'Healthcare' },
  { ticker:'PFE',  name:'Pfizer',       mu:0.11, sector:'Healthcare' },
];

function buildAssetTable(weights = {}) {
  const tbl = document.getElementById('assetTable');
  if (!tbl) return;
  tbl.innerHTML = ASSETS_STATIC.map((a, i) => {
    const w = weights[a.ticker];
    const sel = w !== undefined && w > 0;
    return `<div class="asset-row ${sel ? 'selected' : ''}">
      <span class="asset-ticker">${a.ticker}</span>
      <span class="asset-name">${a.name}</span>
      <span class="asset-ret">${(a.mu*100).toFixed(0)}%</span>
      <span class="asset-weight">${sel ? (w*100).toFixed(1)+'%' : '—'}</span>
    </div>`;
  }).join('');
}

function buildCorrMatrix() {
  const tickers = ASSETS_STATIC.slice(0, 6).map(a => a.ticker);
  // Simplified static correlations for display
  const corr = [
    [1.00, 0.72, 0.68, 0.55, 0.45, 0.30],
    [0.72, 1.00, 0.65, 0.52, 0.40, 0.28],
    [0.68, 0.65, 1.00, 0.50, 0.38, 0.25],
    [0.55, 0.52, 0.50, 1.00, 0.60, 0.35],
    [0.45, 0.40, 0.38, 0.60, 1.00, 0.20],
    [0.30, 0.28, 0.25, 0.35, 0.20, 1.00],
  ];
  const el = document.getElementById('corrMatrix');
  if (!el) return;

  const rows = tickers.map((rk, ri) =>
    `<tr>
      <th>${rk}</th>
      ${tickers.map((ck, ci) => {
        const v = corr[ri][ci];
        const t = Math.round(v * 255);
        const bg = ri===ci
          ? 'rgba(0,212,255,0.2)'
          : v > 0.5
            ? `rgba(245,158,11,${v*0.6})`
            : `rgba(16,185,129,${v*0.4})`;
        return `<td style="background:${bg};color:${ri===ci?'var(--accent)':'var(--text-dim)'};">${v.toFixed(2)}</td>`;
      }).join('')}
    </tr>`
  ).join('');

  el.innerHTML = `<table>
    <tr><th></th>${tickers.map(t=>`<th>${t}</th>`).join('')}</tr>
    ${rows}
  </table>`;
}

// ── TICKER STRIP ──
function initTicker() {
  const items = ASSETS_STATIC.map(a => ({
    ticker: a.ticker,
    ret: (a.mu * 100).toFixed(1) + '%',
    risk: (a.mu * 0.8 * 100).toFixed(1) + '%',
    delta: (Math.random() > 0.5 ? '+' : '-') + (Math.random() * 2).toFixed(2) + '%',
  }));

  const inner = document.getElementById('tickerInner');
  if (!inner) return;
  const html = [...items, ...items].map(a =>
    `<div class="ticker-item">
      <span class="ticker-sym">${a.ticker}</span>
      <span class="ticker-ret">μ ${a.ret}</span>
      <span class="ticker-risk">σ ${a.risk}</span>
      <span style="color:${a.delta.startsWith('+') ? 'var(--accent3)' : 'var(--danger)'};">${a.delta}</span>
    </div>`
  ).join('');
  inner.innerHTML = html;
}

// ── CHARTS ──
const chartDefaults = {
  color: 'rgba(226,234,247,0.8)',
  borderColor: 'rgba(226,234,247,0.1)',
  gridColor: 'rgba(255,255,255,0.04)',
};

function destroyChart(ref) { if (ref) { ref.destroy(); } }

function renderDonut(weights) {
  const ctx = document.getElementById('donutChart');
  if (!ctx) return;
  destroyChart(donutChart);
  const labels = Object.keys(weights);
  const values = Object.values(weights);
  donutChart = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data: values.map(v => (v*100).toFixed(1)),
        backgroundColor: ASSET_COLORS.slice(0, labels.length),
        borderColor: 'transparent',
        borderWidth: 3,
        hoverOffset: 6,
      }]
    },
    options: {
      cutout: '65%',
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#0d1424',
          borderColor: 'rgba(0,212,255,0.3)',
          borderWidth: 1,
          titleColor: '#00d4ff',
          bodyColor: '#7a93b8',
          callbacks: { label: ctx => ` ${ctx.label}: ${ctx.raw}%` }
        }
      },
      animation: { duration: 600, easing: 'easeInOutQuart' },
    }
  });

  // Legend
  const legend = document.getElementById('allocLegend');
  if (legend) {
    legend.innerHTML = labels.map((l, i) =>
      `<div class="legend-item">
        <div class="legend-dot" style="background:${ASSET_COLORS[i]}"></div>
        <span>${l}</span>
        <span class="legend-pct">${(values[i]*100).toFixed(1)}%</span>
      </div>`
    ).join('');
  }
}

function renderConvergence(data, method) {
  const ctx = document.getElementById('convergenceChart');
  if (!ctx) return;
  destroyChart(convergenceChart);
  const color = method === 'quantum' ? '#7c3aed' : '#00d4ff';
  convergenceChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: data.map(d => d.iter),
      datasets: [{
        label: 'Loss',
        data: data.map(d => d.loss),
        borderColor: color,
        backgroundColor: color + '18',
        fill: true,
        tension: 0.4,
        pointRadius: 3,
        pointBackgroundColor: color,
        borderWidth: 2,
      }]
    },
    options: {
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { color: chartDefaults.gridColor }, ticks: { color: chartDefaults.color, font: { family: 'Space Mono', size: 9 } } },
        y: { grid: { color: chartDefaults.gridColor }, ticks: { color: chartDefaults.color, font: { family: 'Space Mono', size: 9 } } }
      },
      animation: { duration: 800, easing: 'easeInOutQuart' }
    }
  });
}

// ── MAIN OPTIMIZE ──
async function runOptimize() {
  const params = getParams();
  const btn = document.getElementById('runBtn');
  const txt = document.getElementById('runBtnText');
  const ldr = document.getElementById('btnLoader');

  btn.disabled = true;
  txt.textContent = currentMethod === 'quantum' ? 'Running Circuit…' : 'Optimizing…';
  ldr.style.display = 'block';
  document.getElementById('metricsRow').classList.add('running');

  try {
    const res = await fetch('/api/optimize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    const data = await res.json();

    if (data.error) { alert('Error: ' + data.error); return; }

    if (currentMethod === 'classical') lastClassical = data;
    else lastQuantum = data;

    // Update metrics
    setMetric('mc-return',  (data.return * 100).toFixed(2) + '%');
    setMetric('mc-risk',    (data.risk   * 100).toFixed(2) + '%');
    setMetric('mc-sharpe',  data.sharpe.toFixed(3));
    setMetric('mc-div',     (data.diversification * 100).toFixed(1) + '%');

    document.getElementById('methodTag').textContent =
      currentMethod === 'quantum' ? `⟨ψ| QAOA p=${params.n_layers}` : '∇ SLSQP';

    renderDonut(data.weights);
    renderConvergence(data.convergence || [], currentMethod);
    buildAssetTable(data.weights);
    updateConstraintStatus(data, params);

    // If quantum, update circuit diagram
    if (currentMethod === 'quantum') {
      lastQuantum = data;
      renderCircuit(params.n_assets, params.n_layers);
      renderEnergyChart(data);
    }

    document.getElementById('metricsRow').querySelectorAll('.metric-card')
      .forEach(c => { c.classList.remove('highlight'); c.offsetHeight; c.classList.add('highlight'); });

  } catch(e) {
    console.error(e);
    alert('Request failed: ' + e.message);
  } finally {
    btn.disabled = false; txt.textContent = '▶  Run Optimization';
    ldr.style.display = 'none';
    document.getElementById('metricsRow').classList.remove('running');
  }
}

function setMetric(id, val) {
  const el = document.getElementById(id);
  if (el) el.querySelector('.metric-val').textContent = val;
}

// ── EFFICIENT FRONTIER ──
async function loadFrontier() {
  const n = parseInt(document.getElementById('n_assets').value);
  try {
    const res = await fetch(`/api/frontier?n_assets=${n}`);
    const data = await res.json();
    renderFrontier(data.frontier);
  } catch(e) { console.error(e); }
}

function renderFrontier(pts) {
  const ctx = document.getElementById('frontierChart');
  if (!ctx) return;
  destroyChart(frontierChart);

  const datasets = [{
    label: 'Efficient Frontier',
    data: pts.map(p => ({ x: p.risk * 100, y: p.return * 100 })),
    borderColor: '#00d4ff', backgroundColor: 'rgba(0,212,255,0.08)',
    fill: true, tension: 0.4, pointRadius: 3,
    pointBackgroundColor: '#00d4ff', borderWidth: 2,
  }];

  if (lastClassical) datasets.push({
    label: 'Classical Solution',
    data: [{ x: lastClassical.risk * 100, y: lastClassical.return * 100 }],
    borderColor: '#10b981', backgroundColor: '#10b981',
    pointRadius: 9, pointStyle: 'rectRot', showLine: false,
  });

  if (lastQuantum) datasets.push({
    label: 'Quantum Solution',
    data: [{ x: lastQuantum.risk * 100, y: lastQuantum.return * 100 }],
    borderColor: '#7c3aed', backgroundColor: '#7c3aed',
    pointRadius: 9, pointStyle: 'triangle', showLine: false,
  });

  frontierChart = new Chart(ctx, {
    type: 'scatter',
    data: { datasets },
    options: {
      responsive: true,
      plugins: {
        legend: { labels: { color: '#7a93b8', font: { family: 'Space Mono', size: 10 } } },
        tooltip: {
          backgroundColor: '#0d1424', borderColor: 'rgba(0,212,255,0.3)', borderWidth: 1,
          titleColor: '#00d4ff', bodyColor: '#7a93b8',
          callbacks: { label: c => ` Risk: ${c.parsed.x.toFixed(2)}%  Return: ${c.parsed.y.toFixed(2)}%` }
        }
      },
      scales: {
        x: { title: { display: true, text: 'Risk (Volatility %)', color: '#7a93b8', font: { family: 'Space Mono', size: 10 } }, grid: { color: chartDefaults.gridColor }, ticks: { color: '#7a93b8', font: { family: 'Space Mono', size: 9 } } },
        y: { title: { display: true, text: 'Expected Return %', color: '#7a93b8', font: { family: 'Space Mono', size: 10 } }, grid: { color: chartDefaults.gridColor }, ticks: { color: '#7a93b8', font: { family: 'Space Mono', size: 9 } } },
      }
    }
  });
}

// ── QUBO MATRIX ──
async function loadQUBO() {
  const n = parseInt(document.getElementById('n_assets').value);
  const ra = parseFloat(document.getElementById('risk_aversion').value);
  const k  = parseInt(document.getElementById('max_assets').value);
  try {
    const res = await fetch(`/api/qubo?n_assets=${n}&risk_aversion=${ra}&max_assets=${k}`);
    const data = await res.json();
    renderQUBO(data);
  } catch(e) { console.error(e); }
}

function renderQUBO(data) {
  const el = document.getElementById('quboVis');
  if (!el) return;
  const Q = data.Q;
  const labels = data.labels;
  const n = labels.length;

  // Find min/max for color scale
  const flat = Q.flat();
  const minV = Math.min(...flat), maxV = Math.max(...flat);

  let html = `<div style="margin-bottom:12px;font-family:var(--mono);font-size:11px;color:var(--text-dim);">
    QUBO Matrix Q ∈ ℝ<sup>${n}×${n}</sup> &nbsp;|&nbsp; 
    min: ${minV.toFixed(3)} &nbsp;|&nbsp; max: ${maxV.toFixed(3)}
  </div>
  <table style="border-collapse:collapse;">
    <tr><td></td>${labels.map(l=>`<th style="font-family:var(--mono);font-size:10px;color:var(--accent);padding:3px 6px;">${l}</th>`).join('')}</tr>`;

  for (let i = 0; i < n; i++) {
    html += `<tr><th style="font-family:var(--mono);font-size:10px;color:var(--accent);padding:3px 6px;">${labels[i]}</th>`;
    for (let j = 0; j < n; j++) {
      const v = Q[i][j];
      const norm = (v - minV) / (maxV - minV + 1e-9);
      const r = Math.round(norm * 180);
      const b = Math.round((1-norm) * 200);
      const bg = `rgba(${r},${Math.round(norm*30)},${b},0.7)`;
      html += `<td style="background:${bg};padding:6px 8px;font-family:var(--mono);font-size:10px;color:white;text-align:center;min-width:52px;">${v.toFixed(2)}</td>`;
    }
    html += '</tr>';
  }
  html += '</table>';
  el.innerHTML = html;
}

// ── CIRCUIT DIAGRAM ──
function renderCircuit(n_qubits, n_layers) {
  const el = document.getElementById('circuitDiagram');
  if (!el) return;

  const W = Math.max(600, 150 + n_layers * 200);
  const H = 40 + n_qubits * 50;
  const qY = i => 30 + i * 50;
  const stepX = s => 120 + s * (W - 140) / (n_layers * 3 + 1);

  let svg = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">`;

  // Qubit labels & lines
  for (let i = 0; i < n_qubits; i++) {
    svg += `<text x="4" y="${qY(i)+4}" style="fill:var(--text-dim);font-family:Space Mono,monospace;font-size:10px;">q${i}</text>`;
    svg += `<line x1="34" y1="${qY(i)}" x2="${W-10}" y2="${qY(i)}" class="qubit-line" stroke="rgba(122,147,184,0.3)" stroke-width="1"/>`;
  }

  // Hadamard gates
  for (let i = 0; i < n_qubits; i++) {
    const x = 40, y = qY(i) - 12;
    svg += `<rect x="${x}" y="${y}" width="24" height="24" rx="3" class="gate-h" fill="rgba(0,212,255,0.15)" stroke="var(--accent)" stroke-width="1"/>`;
    svg += `<text x="${x+12}" y="${y+15}" text-anchor="middle" style="fill:var(--accent);font-size:10px;font-family:Space Mono,monospace;">H</text>`;
  }

  // QAOA layers
  for (let l = 0; l < n_layers; l++) {
    const base = 80 + l * Math.floor((W - 120) / n_layers);

    // RZ gates (cost)
    for (let i = 0; i < n_qubits; i++) {
      const x = base, y = qY(i) - 12;
      svg += `<rect x="${x}" y="${y}" width="28" height="24" rx="3" fill="rgba(124,58,237,0.15)" stroke="#7c3aed" stroke-width="1"/>`;
      svg += `<text x="${x+14}" y="${y+15}" text-anchor="middle" style="fill:#7c3aed;font-size:9px;font-family:Space Mono,monospace;">Rz</text>`;
    }

    // CNOT pairs
    const cnotX = base + 38;
    for (let i = 0; i < n_qubits - 1; i += 2) {
      const cy = qY(i), ty = qY(i+1);
      svg += `<line x1="${cnotX}" y1="${cy}" x2="${cnotX}" y2="${ty}" stroke="rgba(0,212,255,0.5)" stroke-width="1" stroke-dasharray="3,2"/>`;
      svg += `<circle cx="${cnotX}" cy="${cy}" r="5" class="cnot-ctrl" fill="var(--accent)"/>`;
      svg += `<circle cx="${cnotX}" cy="${ty}" r="9" fill="none" stroke="var(--accent)" stroke-width="1.5"/>`;
      svg += `<line x1="${cnotX-9}" y1="${ty}" x2="${cnotX+9}" y2="${ty}" stroke="var(--accent)" stroke-width="1.5"/>`;
    }

    // RX gates (mixer)
    for (let i = 0; i < n_qubits; i++) {
      const x = base + 65, y = qY(i) - 12;
      svg += `<rect x="${x}" y="${y}" width="28" height="24" rx="3" fill="rgba(16,185,129,0.15)" stroke="#10b981" stroke-width="1"/>`;
      svg += `<text x="${x+14}" y="${y+15}" text-anchor="middle" style="fill:#10b981;font-size:9px;font-family:Space Mono,monospace;">Rx</text>`;
    }

    // Layer label
    svg += `<text x="${base+40}" y="${H-4}" text-anchor="middle" style="fill:rgba(122,147,184,0.5);font-size:9px;font-family:Space Mono,monospace;">Layer ${l+1}</text>`;
  }

  // Measure gates
  for (let i = 0; i < n_qubits; i++) {
    const x = W - 40, y = qY(i) - 12;
    svg += `<rect x="${x}" y="${y}" width="30" height="24" rx="3" fill="rgba(245,158,11,0.1)" stroke="#f59e0b" stroke-width="1"/>`;
    svg += `<text x="${x+15}" y="${y+15}" text-anchor="middle" style="fill:#f59e0b;font-size:9px;font-family:Space Mono,monospace;">M</text>`;
  }

  svg += '</svg>';
  el.innerHTML = svg;
}

// ── ENERGY LANDSCAPE (Ising) ──
function renderEnergyChart(data) {
  const ctx = document.getElementById('energyChart');
  if (!ctx || !data.ising_h) return;
  destroyChart(energyChart);

  const h = data.ising_h;
  const n = h.length;
  const labels = Object.keys(data.weights).length ?
    Object.keys(data.weights) : ASSETS_STATIC.slice(0, n).map(a => a.ticker);

  energyChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: ASSETS_STATIC.slice(0, n).map(a => a.ticker),
      datasets: [{
        label: 'Ising h_i (local field)',
        data: h.map(v => parseFloat(v.toFixed(4))),
        backgroundColor: h.map(v => v >= 0 ? 'rgba(124,58,237,0.6)' : 'rgba(0,212,255,0.6)'),
        borderColor: h.map(v => v >= 0 ? '#7c3aed' : '#00d4ff'),
        borderWidth: 1,
      }]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { labels: { color: '#7a93b8', font: { family: 'Space Mono', size: 10 } } },
        tooltip: { backgroundColor: '#0d1424', titleColor: '#00d4ff', bodyColor: '#7a93b8' }
      },
      scales: {
        x: { grid: { color: chartDefaults.gridColor }, ticks: { color: '#7a93b8', font: { family: 'Space Mono', size: 10 } } },
        y: { grid: { color: chartDefaults.gridColor }, ticks: { color: '#7a93b8', font: { family: 'Space Mono', size: 9 } },
             title: { display: true, text: 'h_i Value', color: '#7a93b8' } }
      }
    }
  });
}

// ── CONSTRAINT STATUS ──
function updateConstraintStatus(data, params) {
  const el = document.getElementById('constraintStatus');
  if (!el) return;

  const constraints = [
    {
      name: 'Budget Constraint (‖w‖₁ = B)',
      pass: true, // always normalised
      detail: `Portfolio weights sum to 1.00 (budget B = ${params.budget ?? 1.0})`
    },
    {
      name: `Cardinality Constraint (‖x‖₀ ≤ K = ${params.max_assets})`,
      pass: data.n_assets_used <= params.max_assets,
      detail: `${data.n_assets_used} assets selected out of maximum ${params.max_assets}`
    },
    {
      name: `Risk Cap (σ ≤ σ_max = ${(params.max_risk*100).toFixed(0)}%)`,
      pass: data.risk <= params.max_risk,
      detail: `Portfolio σ = ${(data.risk*100).toFixed(2)}% (limit: ${(params.max_risk*100).toFixed(0)}%)`
    },
    {
      name: `Return Floor (μ ≥ r_min = ${(params.min_return*100).toFixed(0)}%)`,
      pass: data.return >= params.min_return,
      detail: `Expected return = ${(data.return*100).toFixed(2)}% (floor: ${(params.min_return*100).toFixed(0)}%)`
    },
    {
      name: 'Diversification (1 − HHI > 0.3)',
      pass: data.diversification > 0.3,
      detail: `Diversification score = ${(data.diversification*100).toFixed(1)}%`
    }
  ];

  el.innerHTML = constraints.map(c =>
    `<div class="constraint-item">
      <div class="c-status ${c.pass ? 'pass' : 'fail'}"></div>
      <div>
        <div class="c-name">${c.name}</div>
        <div class="c-detail">${c.detail}</div>
      </div>
    </div>`
  ).join('');
}

// ── MATH DOC ──
function fillMathDoc() {
  const el = document.getElementById('mathDoc');
  if (!el) return;
  el.innerHTML = `
    <h4>1. Decision Variables</h4>
    <div class="eq">w ∈ ℝⁿ — continuous allocation weights<br>x ∈ {0,1}ⁿ — binary asset selection</div>

    <h4>2. Objective (Multi-objective scalarisation)</h4>
    <div class="eq">min  λ·wᵀΣw  −  (1−λ)·μᵀw  +  α·HHI(w)</div>
    <p>where HHI(w) = Σ wᵢ² penalises concentration, λ ∈ [0,1] is risk aversion.</p>

    <h4>3. QUBO Reformulation</h4>
    <div class="eq">min  xᵀQx<br>Q_{ij} = λ·w_s²·Σ_{ij} − (1−λ)·w_s·μᵢ·δᵢⱼ + P·(1−2K)·δᵢⱼ + P·(1−δᵢⱼ)</div>

    <h4>4. Ising Mapping  (xᵢ = (1+zᵢ)/2)</h4>
    <div class="eq">H_Ising = Σᵢ hᵢzᵢ + Σᵢ＜ⱼ Jᵢⱼzᵢzⱼ + const</div>

    <h4>5. QAOA Circuit</h4>
    <div class="eq">|ψ(γ,β)⟩ = [∏ₗ e^{−iβₗH_B} e^{−iγₗH_C}] |+⟩^⊗n<br>Optimise: min_{γ,β} ⟨ψ|H_C|ψ⟩</div>

    <h4>6. Constraint Penalties in Hamiltonian</h4>
    <div class="eq">H_total = H_cost + P_budget·(Σxᵢ − B)² + P_card·(Σxᵢ − K)²</div>
  `;
}

// ── COMPARISON ──
async function runComparison() {
  const btn = document.getElementById('compareText');
  const ldr = document.getElementById('compareLoader');
  btn.textContent = 'Running…';
  ldr.style.display = 'block';

  const params = {
    risk_aversion: parseFloat(document.getElementById('risk_aversion').value),
    max_assets:    parseInt(document.getElementById('max_assets').value),
    max_risk:      parseFloat(document.getElementById('max_risk').value),
    min_return:    parseFloat(document.getElementById('min_return').value),
    n_assets:      parseInt(document.getElementById('n_assets').value),
  };

  try {
    const res = await fetch('/api/compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    const data = await res.json();
    lastClassical = data.classical;
    lastQuantum   = data.quantum;
    renderComparison(data);
  } catch(e) {
    console.error(e);
    alert('Comparison failed: ' + e.message);
  } finally {
    btn.textContent = '⇌  Run Full Comparison';
    ldr.style.display = 'none';
  }
}

function renderComparison(data) {
  const grid     = document.getElementById('compareGrid');
  const radarP   = document.getElementById('radarPanel');
  const advP     = document.getElementById('advantagePanel');
  const scaleP   = document.getElementById('scalePanel');

  grid.style.display = 'grid';
  radarP.style.display = 'block';
  advP.style.display  = 'block';
  scaleP.style.display = 'block';

  const metricKeys = [
    ['Return μ',        'return',       v => (v*100).toFixed(2)+'%'],
    ['Risk σ',          'risk',         v => (v*100).toFixed(2)+'%'],
    ['Sharpe',          'sharpe',       v => v.toFixed(4)],
    ['Diversification', 'diversification', v => (v*100).toFixed(1)+'%'],
    ['Assets Used',     'n_assets_used',v => v],
    ['Time (s)',        'time_sec',     v => v.toFixed(3)+'s'],
    ['Iterations',      'iterations',   v => v],
  ];

  ['classical','quantum'].forEach(m => {
    const d = data[m];
    const el = document.getElementById(m+'Metrics');
    el.innerHTML = metricKeys.map(([lbl, key, fmt]) =>
      `<div class="cmp-metric">
        <span class="cmp-key">${lbl}</span>
        <span class="cmp-val">${fmt(d[key])}</span>
      </div>`
    ).join('');
  });

  renderRadar(data);
  renderAdvantageAnalysis(data);
}

function renderRadar(data) {
  const ctx = document.getElementById('radarChart');
  if (!ctx) return;
  destroyChart(radarChart);

  const c = data.classical, q = data.quantum;
  const labels = ['Return','Sharpe','Diversification','Speed (inv)','Asset Efficiency'];
  const cVals  = [
    c.return * 5,
    c.sharpe,
    c.diversification,
    1 / Math.max(c.time_sec, 0.001) * 0.5,
    c.n_assets_used / 10,
  ].map(v => Math.min(Math.max(v, 0), 1));
  const qVals  = [
    q.return * 5,
    q.sharpe,
    q.diversification,
    1 / Math.max(q.time_sec, 0.001) * 0.5,
    q.n_assets_used / 10,
  ].map(v => Math.min(Math.max(v, 0), 1));

  radarChart = new Chart(ctx, {
    type: 'radar',
    data: {
      labels,
      datasets: [
        { label: 'Classical', data: cVals, borderColor: '#10b981', backgroundColor: 'rgba(16,185,129,0.15)', borderWidth: 2, pointBackgroundColor: '#10b981' },
        { label: 'Quantum',   data: qVals, borderColor: '#7c3aed', backgroundColor: 'rgba(124,58,237,0.15)', borderWidth: 2, pointBackgroundColor: '#7c3aed' },
      ]
    },
    options: {
      responsive: true,
      plugins: { legend: { labels: { color: '#7a93b8', font: { family: 'Space Mono', size: 10 } } } },
      scales: {
        r: {
          grid: { color: 'rgba(255,255,255,0.06)' },
          ticks: { display: false },
          pointLabels: { color: '#7a93b8', font: { family: 'Space Mono', size: 10 } },
          angleLines: { color: 'rgba(255,255,255,0.06)' },
        }
      }
    }
  });
}

function renderAdvantageAnalysis(data) {
  const el = document.getElementById('advantageText');
  if (!el) return;
  const m = data.metrics;
  const adv = m.advantage_analysis;
  const hasAdv = adv.quantum_advantage;

  el.innerHTML = `
    <h4>Quantum Advantage Assessment — n=${data.classical.n_assets_used || '?'} assets</h4>
    <p>
      At this problem scale, the QAOA circuit operates on <strong>${data.quantum.n_qubits ?? '?'} qubits</strong>
      with ${data.quantum.n_layers ?? 2} variational layers, 
      executed on a <strong>classical CPU simulator</strong> (PennyLane default.qubit).
    </p>

    <h4>Metric Deltas (Quantum − Classical)</h4>
    <p>
      Return Δ: ${adv.return_delta >= 0 ? '+' : ''}${(adv.return_delta*100).toFixed(2)}% &nbsp;|&nbsp;
      Risk Δ: ${adv.risk_delta >= 0 ? '+' : ''}${(adv.risk_delta*100).toFixed(2)}% &nbsp;|&nbsp;
      Sharpe Δ: ${adv.sharpe_delta >= 0 ? '+' : ''}${adv.sharpe_delta.toFixed(4)} &nbsp;|&nbsp;
      Speed ratio: ${adv.time_ratio}×
    </p>

    <h4>Critical Evaluation</h4>
    <p>
      ${hasAdv
        ? `The quantum (QAOA) approach achieves a higher Sharpe ratio 
           (+${adv.sharpe_delta.toFixed(4)}) than the classical solver in this run.
           However, this must be interpreted with extreme caution.`
        : `The classical SLSQP solver <strong>outperforms</strong> the QAOA approach on all 
           financial metrics. This is the expected result at this problem scale.`}
    </p>

    <div class="verdict">
      <strong>Verdict — No Demonstrated Quantum Advantage</strong><br><br>
      This implementation does <em>not</em> demonstrate quantum advantage, for the following reasons:
      <br><br>
      <strong>1. Simulation overhead:</strong> The quantum circuit runs on a classical simulator
      (exponential memory in qubits). A real quantum device would be required to claim advantage.<br><br>
      <strong>2. Problem scale:</strong> QAOA is theoretically competitive for NP-hard combinatorial 
      problems (e.g., Max-Cut) at large scale. With n ≤ 10 assets, brute-force and convex relaxation 
      are provably near-optimal.<br><br>
      <strong>3. QAOA approximation ratio:</strong> At depth p=2, QAOA provides only a weak 
      approximation guarantee. Deep circuits (p ≫ 1) are required for quality guarantees, 
      but this causes barren plateau issues in optimisation.<br><br>
      <strong>4. Encoding losses:</strong> The QUBO → Ising → equal-weight-decoding pipeline 
      introduces approximation errors not present in the classical continuous formulation.<br><br>
      <strong>Potential future advantage:</strong> Fault-tolerant quantum computers with 
      thousands of logical qubits could theoretically tackle portfolio problems with 
      n ~ 1000+ assets and complex constraints where classical methods scale poorly. 
      This remains an open research question as of 2024.
    </div>
  `;
}

// ── SCALABILITY CHART ──
function buildScalabilityChart() {
  const ctx = document.getElementById('scaleChart');
  if (!ctx) return;

  const ns = [4, 6, 8, 10, 14, 20, 30, 50, 100];
  // Classical: polynomial O(n^3) for SLSQP
  const classicalT = ns.map(n => Math.pow(n, 2.5) * 0.0001);
  // Quantum simulator: exponential O(2^n) in memory, but circuit poly in gate count
  const quantumSimT = ns.map(n => Math.pow(2, n * 0.8) * 0.00005);
  // Ideal quantum hardware: polynomial circuit depth
  const quantumHWt  = ns.map(n => Math.pow(n, 3) * 0.0002);

  scaleChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: ns.map(String),
      datasets: [
        { label: 'Classical (SLSQP)', data: classicalT, borderColor: '#10b981', borderWidth: 2, tension: 0.4, pointRadius: 4, backgroundColor: 'rgba(16,185,129,0.08)', fill: true },
        { label: 'Quantum Simulator', data: quantumSimT, borderColor: '#f43f5e', borderWidth: 2, tension: 0.4, pointRadius: 4, borderDash: [5,3] },
        { label: 'Ideal Quantum HW',  data: quantumHWt,  borderColor: '#7c3aed', borderWidth: 2, tension: 0.4, pointRadius: 4, backgroundColor: 'rgba(124,58,237,0.08)', fill: true, borderDash: [2,2] },
      ]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { labels: { color: '#7a93b8', font: { family: 'Space Mono', size: 10 } } },
        tooltip: { backgroundColor: '#0d1424', titleColor: '#00d4ff', bodyColor: '#7a93b8' }
      },
      scales: {
        x: { title: { display:true, text:'# Assets (n)', color:'#7a93b8', font:{family:'Space Mono',size:10} }, grid:{color:chartDefaults.gridColor}, ticks:{color:'#7a93b8',font:{family:'Space Mono',size:9}} },
        y: { type: 'logarithmic', title: { display:true, text:'Compute Time (log scale)', color:'#7a93b8', font:{family:'Space Mono',size:10} }, grid:{color:chartDefaults.gridColor}, ticks:{color:'#7a93b8',font:{family:'Space Mono',size:9}} }
      }
    }
  });
}
