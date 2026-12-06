import {reachMonth} from './finance.mjs';

const HOLDING_DEFAULTS = new Set(['restricted', 'targetCash', 'targetBond']);

export function createWealthUI(root, saveSettings) {
  let snapshot;
  const fields = [...root.querySelectorAll('input[type=number]')];
  const chart = root.querySelector('[data-chart]');
  const canvas = chart.querySelector('canvas');
  const colorProbe = document.createElement('span');
  colorProbe.hidden = true;
  chart.append(colorProbe);
  const slider = chart.querySelector('input');
  const modes = [...chart.querySelectorAll('[data-mode]')];
  let mode = 'spending';
  let scenario = 'saved';
  const scenarios = [...root.querySelectorAll('[data-scenario]')];
  const cap = root.querySelector('[data-cap]');
  const table = root.querySelector('[data-milestones]');
  const saveButton = root.querySelector('[data-save-wealth]');
  const saveStatus = root.querySelector('[data-wealth-save-status]');
  const horizonLabel = root.querySelector('[data-wealth-horizon]');
  let settingsKey;
  let revision = 0;
  let savedRevision = 0;
  let savingSettings = false;
  const dateAt = month => {
    const date = new Date(snapshot.date + 'T00:00:00Z');
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + month);
    return date.toISOString().slice(0, 7);
  };
  const targetLabel = value => value >= 1e8 ? (value / 1e8) + ' 亿' : (value / 1e4) + ' 万';
  const monthDifference = (month, baseline) => {
    if (month < 0 || baseline < 0) return '期内无法比较';
    const difference = month - baseline;
    if (difference === 0) return '同月';
    return (difference > 0 ? '晚 ' : '早 ') + duration(Math.abs(difference));
  };
  let chartScale;
  const error = root.querySelector('[role=alert]');
  const results = Object.fromEntries([...root.querySelectorAll('[data-result]')].map(node => [node.dataset.result, node]));
  const yuan = value => '¥' + Math.round(value).toLocaleString('zh-CN');
  const percent = value => (value * 100).toFixed(2) + '%';
  const duration = month => month === 0 ? '配置起点' : [Math.floor(month / 12) && Math.floor(month / 12) + ' 年', month % 12 && month % 12 + ' 个月'].filter(Boolean).join(' ');
  const monthly = (annual, inflation) => Math.expm1((Math.log1p(annual / 100) - Math.log1p(inflation / 100)) / 12);
  const portfolioOutput = (holdings, rates) => holdings.reduce((sum, amount, index) => sum + amount * rates[index], 0);
  const threshold = (spending, rate) => spending <= 0 ? 0 : rate > 0 ? spending / rate : Infinity;
  function forecast(assets, spending, saving, realRate, nominalRate, growth, stopGrowth, months) {
    const points = [];
    let crossing = -1;
    for (let month = 0; month <= months; month++) {
      const output = assets * realRate;
      const monthlySaving = saving * Math.pow(1 + growth / 100, (stopGrowth ? Math.min(month, 60) : month) / 12);
      points.push({assets, output, nominal: assets * nominalRate, saving: monthlySaving});
      if (crossing < 0 && spending > 0 && output >= spending - 1e-8) crossing = month;
      const next = assets + output + monthlySaving;
      if (next < 0) break;
      assets = next;
    }
    return {points, crossing};
  }
  const sliderSpecs = {
    restricted: [0, 1000000, 500], salary: [0, 80000, 100],
    provident: [0, 20000, 100], bonus: [0, 300000, 1000], routine: [0, 30000, 100],
    annualBig: [0, 200000, 500], growth: [-10, 15, 0.1], flatRate: [-5, 20, 0.1],
    cash: [-5, 15, 0.1], bond: [-5, 15, 0.1], targetCash: [0, 100, 0.1], targetBond: [0, 100, 0.1],
    investment: [-5, 20, 0.1], inflation: [-5, 15, 0.1], years: [1, 100, 1]
  };
  const parameterSliders = fields.map(field => {
    const range = document.createElement('input');
    range.type = 'range';
    range.className = 'form-range';
    const [min, max, step] = sliderSpecs[field.name];
    range.min = min;
    range.max = max;
    range.step = step;
    range.value = field.value;
    range.setAttribute('aria-label', field.parentElement.firstChild.textContent + '滑杆');
    range.setAttribute('aria-describedby', field.getAttribute('aria-describedby'));
    const wrapper = document.createElement('div');
    field.parentElement.after(wrapper);
    wrapper.append(field.parentElement, range);
    range.addEventListener('input', () => { field.value = range.value; update(); });
    return range;
  });
  let view;
  const readValues = () => Object.fromEntries(fields.map(field => [field.name, field.valueAsNumber]));
  function parameterError(values) {
    const invalidField = fields.find(field => !field.validity.valid);
    if (invalidField) return '请检查「' + invalidField.parentElement.firstChild.textContent + '」的输入范围。';
    if (values.targetCash + values.targetBond > 100 + 1e-9) return '目标现金和国债占比之和不能超过 100%。';
    return '';
  }
  function update() {
    const values = readValues();
    const available = snapshot && !snapshot.unavailable;
    const problem = parameterError(values) || (available &&
      (values.restricted > Math.max(0, snapshot.allocation[0].amount) || values.restricted > snapshot.total)
      ? '暂不可用本金超过当前可用现金或总余额，调整后可继续测算。' : '');
    saveButton.disabled = savingSettings;
    table.hidden = !available || Boolean(problem);
    error.textContent = problem;
    error.hidden = !problem;
    chart.hidden = !available || Boolean(problem);
    fields.forEach((field, index) => {
      if (field.validity.valid) parameterSliders[index].value = field.value;
    });
    if (!available || problem) {
      view = undefined;
      Object.values(results).forEach(node => { node.textContent = '—'; });
      return;
    }
    const {restricted, salary, provident, bonus, routine, annualBig, growth, flatRate, cash, bond, investment, inflation, targetCash, targetBond, years} = values;
    const months = years * 12;
    const notReached = years + ' 年内未达到';
    const period = month => month < 0 ? notReached : month === 0 ? '当前已达到' : duration(month) + ' · ' + dateAt(month);
    const totalAssets = snapshot.total;
    const assets = totalAssets - restricted;
    const spending = routine + annualBig / 12;
    const saving = salary + provident + bonus / 12 - spending;
    const nominalRates = [cash, bond, investment].map(rate => monthly(rate, 0));
    const realRates = [cash, bond, investment].map(rate => monthly(rate, inflation));
    const actualHoldings = snapshot.allocation.map(item => item.amount);
    actualHoldings[0] -= restricted;
    const targetWeights = [targetCash / 100, targetBond / 100, Math.max(0, 1 - (targetCash + targetBond) / 100)];
    const realRate = portfolioOutput(targetWeights, realRates);
    const nominalRate = portfolioOutput(targetWeights, nominalRates);
    const currentOutput = portfolioOutput(actualHoldings, realRates);
    results.holdingsOutput.textContent = '当前持仓实际月产出 · ' + snapshot.allocation.map((item, index) =>
      item.name + ' ' + yuan(actualHoldings[index] * realRates[index])).join(' · ');
    const actual = forecast(assets, spending, saving, realRate, nominalRate, growth, cap.checked, months);
    const target = threshold(spending, realRate);
    const nominalTarget = threshold(spending, nominalRate);
    results.targetMix.textContent = '目标现金 ' + percent(targetWeights[0]) + ' · 国债 ' + percent(targetWeights[1]) + ' · 投资 ' + percent(targetWeights[2]) +
      ' · 组合实际年回报 ' + percent(Math.expm1(12 * Math.log1p(realRate)));
    const nominalCrossing = actual.points.findIndex(point => spending > 0 && point.nominal >= spending - 1e-8);
    const compound = actual.points.findIndex(point => point.saving > 0 && point.output >= point.saving);
    results.compound.textContent = compound < 0 ? notReached : dateAt(compound);
    results.compoundAssets.textContent = compound < 0 ? '' : '当月本金 ' + yuan(actual.points[compound].assets);
    results.comparison.textContent = '名义打平 ' + period(nominalCrossing) + ' · 实际打平 ' + period(actual.crossing) + '  ·  月支出少 ¥1,000，所需本金减少 ' +
      (spending > 1000 && Number.isFinite(target) ? yuan(target - threshold(spending - 1000, realRate)) : '—');
    const output = currentOutput;
    results.coverage.textContent = spending ? percent(output / spending) : '—';
    results.output.textContent = '当前实际月产出 ' + yuan(output);
    results.target.textContent = Number.isFinite(target) ? yuan(target) : '无打平本金';
    results.nominal.textContent = '名义打平本金 ' + (Number.isFinite(nominalTarget) ? yuan(nominalTarget) : '无解');
    results.time.textContent = !spending ? '无需覆盖支出' : actual.crossing < 0 ? years + ' 年内未打平' : dateAt(actual.crossing);
    results.cashflow.textContent = '月生活预算 ' + yuan(spending) + ' · 首月新增储蓄 ' + yuan(saving) + '（含月公积金和年终奖折月）';
    const priceIndex = month => Math.pow(1 + inflation / 100, month / 12);
    const nominalBalances = points => points.map((point, month) => point.assets * priceIndex(month) + restricted);
    const configuredNominalBalances = nominalBalances(actual.points);
    const flatRealRate = monthly(flatRate, inflation);
    const reference = forecast(assets, spending, saving, flatRealRate, monthly(flatRate, 0), growth, cap.checked, months);
    const referenceNominalBalances = nominalBalances(reference.points);
    const realBalances = actual.points.map((point, month) => point.assets + restricted / priceIndex(month));
    const milestoneDate = month => month < 0 ? notReached : month === 0 ? '当前已达到' : dateAt(month);
    table.replaceChildren(...snapshot.targets.map((target, index) => {
      const originalMonth = reachMonth(totalAssets, saving, flatRate / 100, target);
      const historicalDate = snapshot.realized[index];
      const nominalMonth = configuredNominalBalances.findIndex(balance => balance >= target);
      const referenceMonth = referenceNominalBalances.findIndex(balance => balance >= target);
      const realMonth = realBalances.findIndex(balance => balance >= target);
      const originalDate = historicalDate ? '最早记录 ' + historicalDate
        : originalMonth === null ? '100 年内未达到' : milestoneDate(originalMonth);
      const row = document.createElement('tr');
      const columns = [
        [targetLabel(target), []],
        [originalDate, []],
        [milestoneDate(nominalMonth), [
          '配置：' + monthDifference(nominalMonth, referenceMonth),
          '通胀：' + monthDifference(realMonth, nominalMonth)
        ]],
        [milestoneDate(realMonth), []]
      ];
      for (const [value, notes] of columns) {
        const cell = row.insertCell();
        cell.textContent = value;
        for (const difference of notes) {
          const note = document.createElement('small');
          note.className = 'muted wealth-milestone-delta';
          note.textContent = difference;
          cell.append(note);
        }
      }
      return row;
    }));
    results.efficiency.textContent = '当前综合实际年回报 ' + (assets ? percent(Math.expm1(12 * Math.log1p(output / assets))) : '—');
    const horizon = actual.points.length - 1;
    horizonLabel.textContent = '测算上限 ' + years + ' 年 · 图表显示至 ' + dateAt(horizon) +
      (horizon < months ? ' · 本金不足，推演提前停止' : '');
    slider.max = horizon;
    view = {points: actual.points, spending, saving, crossing: actual.crossing, nominalCrossing, compound};
    draw();
  }
  function draw() {
    if (!view || !canvas.clientWidth) return;
    const {points, spending, saving, crossing, nominalCrossing, compound} = view;
    const compareSaving = mode === 'saving';
    const baseline = compareSaving ? saving : spending;
    const marker = compareSaving ? compound : crossing;
    const baselineLabel = compareSaving ? '新增储蓄' : '月支出';
    chart.querySelector('[data-nominal-legend]').hidden = compareSaving;
    chart.querySelector('[data-baseline]').textContent = compareSaving
      ? '┄ 新增储蓄 · 每月存下的钱'
      : '┄ 月支出 ' + yuan(baseline) + ' · 日常开销＋大项月均';
    const month = Math.min(Number(slider.value), points.length - 1);
    const selected = points[month];
    const efficiency = selected.assets ? percent(Math.expm1(12 * Math.log1p(selected.output / selected.assets))) : '—';
    const detail = duration(month) + ' · 本金 ' + yuan(selected.assets) + ' · ' + (compareSaving
      ? '实际月产出 ' + yuan(selected.output) + ' · 新增储蓄 ' + yuan(selected.saving) + ' · 综合实际年回报 ' + efficiency
      : '名义 ' + yuan(selected.nominal) + ' · 实际 ' + yuan(selected.output) + ' · 覆盖 ' + (spending ? percent(selected.output / spending) : '—'));
    chart.querySelector('[data-slice]').textContent = detail;
    slider.setAttribute('aria-valuetext', detail);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    const theme = getComputedStyle(root);
    const color = (token, fallback) => {
      colorProbe.style.color = 'var(' + token + ', ' + fallback + ')';
      return getComputedStyle(colorProbe).color;
    };
    const values = compareSaving ? points.flatMap(point => [point.output, point.saving]) : points.flatMap(point => [point.output, point.nominal]);
    const high = Math.max(1, baseline, ...values) * 1.1;
    const low = Math.min(0, ...values);
    const tick = value => Math.abs(value) >= 10000 ? (value / 10000).toFixed(1) + '万' : String(Math.round(value));
    const end = points.length - 1;
    ctx.font = theme.fontSize + ' ' + theme.fontFamily;
    const left = Math.max(...[low, high, (low + high) / 2].map(value => ctx.measureText(tick(value)).width)) + 12;
    const x = index => left + (width - left - 24) * index / Math.max(1, end);
    chartScale = {left, plotWidth: width - left - 24, end};
    const y = amount => height - 26 - (height - 44) * (amount - low) / (high - low);
    function line(coordinates, stroke, dash = [], weight = 1) {
      ctx.beginPath();
      ctx.setLineDash(dash);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = weight;
      coordinates.forEach(([px, py], index) => index ? ctx.lineTo(px, py) : ctx.moveTo(px, py));
      ctx.stroke();
    }
    const ink = color('--muted', theme.color);
    ctx.fillStyle = ink;
    ctx.textAlign = 'right';
    for (const value of [low, (high + low) / 2, high]) {
      line([[x(0), y(value)], [x(end), y(value)]], color('--line', ink));
      ctx.fillText(tick(value), left - 8, y(value) + 4);
    }
    ctx.textAlign = 'center';
    const ticks = end >= 24 ? [0, Math.round(end / 24) * 12, end] : end ? [0, end] : [0];
    [...new Set(ticks)].forEach(index => {
      ctx.textAlign = index === end && end > 0 ? 'right' : 'center';
      ctx.fillText(index ? dateAt(index) : '账本起点', x(index), height - 6);
    });
    const baselinePoints = compareSaving ? points.map((point, index) => [x(index), y(point.saving)]) : [[x(0), y(baseline)], [x(end), y(baseline)]];
    line(baselinePoints, ink, [5, 4]);
    const series = color('--wealth-actual', theme.color);
    line(points.map((point, index) => [x(index), y(point.output)]), series, [], 2.5);
    const nominalColor = color('--wealth-nominal', ink);
    if (!compareSaving) line(points.map((point, index) => [x(index), y(point.nominal)]), nominalColor, [6, 4], 2);
    if (!compareSaving && nominalCrossing >= 0 && nominalCrossing <= end) {
      ctx.fillStyle = nominalColor;
      ctx.fillRect(x(nominalCrossing) - 3, y(points[nominalCrossing].nominal) - 3, 6, 6);
    }
    if (marker >= 0 && marker <= end) {
      ctx.fillStyle = series;
      ctx.beginPath();
      ctx.arc(x(marker), y(points[marker].output), 4, 0, 2 * Math.PI);
      ctx.fill();
    }
    line([[x(month), y(low)], [x(month), y(selected.output)]], ink, [2, 3]);
  }
  fields.forEach(field => field.addEventListener('input', update));
  slider.addEventListener('input', draw);
  canvas.addEventListener('click', event => {
    if (!chartScale) return;
    const {left, plotWidth, end} = chartScale;
    slider.value = Math.round((event.clientX - canvas.getBoundingClientRect().left - left) / plotWidth * end);
    draw();
  });
  modes.forEach(button => button.addEventListener('click', () => {
    mode = button.dataset.mode;
    modes.forEach(option => option.setAttribute('aria-pressed', String(option === button)));
    update();
  }));
  new ResizeObserver(draw).observe(canvas);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);
  const edited = new Set();
  function markUnsaved() {
    revision++;
    saveStatus.textContent = '参数有未保存的修改。';
  }
  function showScenario() {
    scenarios.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.scenario === scenario)));
  }
  function applyScenario(key) {
    scenario = key;
    for (const key of ['salary', 'routine', 'annualBig', 'provident', 'bonus', 'flatRate']) edited.delete(key);
    applyDefaults();
    showScenario();
    markUnsaved();
    slider.value = 0;
    update();
  }
  function applyDefaults() {
    if (!snapshot) return;
    const key = scenario;
    const historical = key === 'history';
    const {saved, history} = snapshot;
    const inputs = {
      salary: historical ? history.salary : saved.salary,
      routine: historical ? history.routine : saved.expense,
      annualBig: historical ? history.annualBig : saved.big,
      provident: saved.provident ?? 0,
      bonus: saved.bonus ?? 0,
      flatRate: saved.rate
    };
    if (!snapshot.unavailable) {
      inputs.restricted = snapshot.provident;
      [inputs.targetCash, inputs.targetBond] = snapshot.targetWeights;
    }
    fields.forEach(field => {
      if (field.name in inputs && !edited.has(field.name)) field.value = inputs[field.name];
    });
  }
  fields.forEach((field, index) => {
    const change = () => { edited.add(field.name); markUnsaved(); };
    field.addEventListener('input', change);
    parameterSliders[index].addEventListener('input', change);
  });
  scenarios.forEach(button => button.addEventListener('click', () => applyScenario(button.dataset.scenario)));
  cap.addEventListener('change', () => { markUnsaved(); update(); });
  saveButton.addEventListener('click', async () => {
    const values = readValues();
    const problem = parameterError(values);
    if (problem) {
      saveStatus.textContent = '未保存。' + problem;
      return;
    }
    if (!snapshot || snapshot.unavailable) {
      for (const key of HOLDING_DEFAULTS) {
        if (!edited.has(key)) delete values[key];
      }
    }
    const savingRevision = revision;
    const settings = {
      values,
      scenario,
      stopGrowth: cap.checked
    };
    savingSettings = true;
    saveButton.disabled = true;
    try {
      await saveSettings(settings);
      settingsKey = JSON.stringify(settings);
      savedRevision = savingRevision;
      if (revision === savedRevision) saveStatus.textContent = '已保存到本机。其他设备会在账本同步后收到；也可手动点「同步账本」。';
    } catch (error) {
      saveStatus.textContent = '保存失败。' + (error.message || '请重试。');
    } finally {
      savingSettings = false;
      update();
    }
  });
  root.querySelector('[data-reset]').addEventListener('click', () => {
    fields.forEach(field => { field.value = field.defaultValue; });
    cap.checked = true;
    edited.clear();
    applyScenario('saved');
  });
  return {
    render(next) {
      snapshot = next;
      const nextSettingsKey = JSON.stringify(next.settings);
      if (next.settings && nextSettingsKey !== settingsKey && revision === savedRevision && !savingSettings) {
        settingsKey = nextSettingsKey;
        scenario = next.settings.scenario === 'history' ? 'history' : 'saved';
        cap.checked = next.settings.stopGrowth !== false;
        edited.clear();
        fields.forEach(field => {
          const value = next.settings.values?.[field.name];
          if (!Number.isFinite(value)) return;
          field.value = value;
          edited.add(field.name);
        });
        showScenario();
        saveStatus.textContent = '已载入保存的测算参数。';
      }
      const unavailable = root.querySelector('[data-wealth-unavailable]');
      unavailable.hidden = !next.unavailable;
      unavailable.textContent = next.unavailable || '';
      root.querySelector('[data-wealth-source]').textContent = next.unavailable ? '' :
        '账本流水截至 ' + next.date + ' · ' + next.allocation.map(item => item.name + ' ' + yuan(item.amount)).join(' · ');
      applyDefaults();
      update();
    }
  };
}
