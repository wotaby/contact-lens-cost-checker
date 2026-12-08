/* BL-050 contact lens vs ICL/LASIK cost checker. Vanilla JS, no external deps. */
(function (root) {
  'use strict';
  var STORAGE_KEY = 'bl050_contact_lens_v1';
  var DEFAULTS = {
    years: 5, daysPerWeek: 7,
    price1day: 2200, boxes2week: 8, price2week: 2200, care2weekMonthly: 700,
    subPreset: 'mels1day', subMonthly: 6270, subEntry: 3300,
    examPerYear: 2, examFee: 1500,
    surgeryType: 'icl', surgeryPrice: 550000,
    taxableIncomeMan: 0
  };
  var SUB_PRESETS = {
    mels1day: { label: 'メルス 1day', monthly: 6270, entry: 3300 },
    mels2week: { label: 'メルス 2weekケア付', monthly: 3080, entry: 3300 },
    custom: { label: 'カスタム', monthly: null, entry: null }
  };
  var SURGERY_PRESETS = { icl: 550000, lasik: 220000 };

  function num(v, min, max, def) {
    var n = Number(v);
    if (!isFinite(n) || v === '' || v === null || v === undefined) n = def;
    if (n < min) n = min;
    if (n > max) n = max;
    return n;
  }
  function sanitize(inp) {
    var i = inp || {}, d = DEFAULTS;
    return {
      years: Math.round(num(i.years, 1, 10, d.years)),
      daysPerWeek: Math.round(num(i.daysPerWeek, 1, 7, d.daysPerWeek)),
      price1day: num(i.price1day, 0, 1e6, d.price1day),
      boxes2week: Math.round(num(i.boxes2week, 0, 100, d.boxes2week)),
      price2week: num(i.price2week, 0, 1e6, d.price2week),
      care2weekMonthly: num(i.care2weekMonthly, 0, 1e5, d.care2weekMonthly),
      subMonthly: num(i.subMonthly, 0, 1e5, d.subMonthly),
      subEntry: num(i.subEntry, 0, 1e5, d.subEntry),
      examPerYear: Math.round(num(i.examPerYear, 0, 12, d.examPerYear)),
      examFee: num(i.examFee, 0, 1e5, d.examFee),
      surgeryType: i.surgeryType === 'lasik' ? 'lasik' : 'icl',
      surgeryPrice: num(i.surgeryPrice, 0, 1e7, d.surgeryPrice),
      taxableIncomeMan: num(i.taxableIncomeMan, 0, 5000, d.taxableIncomeMan)
    };
  }
  function incomeTaxRate(incomeYen) {
    if (incomeYen <= 0) return 0;
    if (incomeYen < 1950000) return 0.05;
    if (incomeYen < 3300000) return 0.10;
    if (incomeYen < 6950000) return 0.20;
    if (incomeYen < 9000000) return 0.23;
    if (incomeYen < 18000000) return 0.33;
    return 0.40;
  }
  // 医療費控除の概算軽減額（手術のみ対象。コンタクト・通常眼鏡は常に0）
  function medicalDeduction(price, incomeMan) {
    var income = incomeMan * 10000;
    if (income <= 0 || price <= 0) return { deductible: 0, relief: 0, rate: 0 };
    var floor = Math.min(100000, income * 0.05);
    var deductible = Math.max(0, Math.min(price - floor, 2000000));
    var rate = incomeTaxRate(income) + 0.10;
    return { deductible: deductible, relief: Math.round(deductible * rate), rate: rate };
  }
  function calc(raw) {
    var p = sanitize(raw);
    var daysYear = Math.round(p.daysPerWeek * 365 / 7);
    var exam = p.examPerYear * p.examFee;
    var boxes1day = Math.ceil(daysYear * 2 / 30);
    var annual1day = boxes1day * p.price1day + exam;
    var annual2week = p.boxes2week * p.price2week + p.care2weekMonthly * 12 + exam;
    var annualSub = p.subMonthly * 12 + exam;
    var Y = p.years;
    var med = medicalDeduction(p.surgeryPrice, p.taxableIncomeMan);
    var surgeryNet = p.surgeryPrice - med.relief;
    var routes = [
      { id: '1day', name: '1day（購入）', total: annual1day * Y, annual: annual1day },
      { id: '2week', name: '2week＋ケア用品', total: annual2week * Y, annual: annual2week },
      { id: 'sub', name: '定額制コンタクト', total: annualSub * Y + p.subEntry, annual: annualSub + p.subEntry / Y },
      { id: 'surgery', name: p.surgeryType === 'icl' ? 'ICL（実質負担）' : 'レーシック（実質負担）', total: surgeryNet, annual: surgeryNet / Y }
    ];
    routes.forEach(function (r) {
      r.perDay = r.total / (daysYear * Y);
      r.total = Math.round(r.total); r.annual = Math.round(r.annual); r.perDay = Math.round(r.perDay);
    });
    var cheapest = routes.slice().sort(function (a, b) { return a.total - b.total; })[0];
    // 損益分岐年数（現在の1dayペース / 最安コンタクトペース）
    function breakeven(annual) { return annual > 0 ? Math.round(surgeryNet / annual * 10) / 10 : null; }
    var lensAnnuals = [annual1day, annual2week, annualSub];
    var bestLensAnnual = Math.min.apply(null, lensAnnuals);
    var alerts = [];
    var ref1day = 2000;
    if (p.price1day > 3000) {
      var diff = (p.price1day - ref1day) * boxes1day;
      alerts.push({ id: 'T1', level: 'warn', text: '店頭定価買い注意：1箱' + p.price1day + '円は参考目安のネット価格（約2,000円）より高め。年間約' + diff + '円、' + Y + '年で約' + diff * Y + '円の差。定期検査は眼科で受けつつ購入先を見直せます。' });
    }
    if (p.daysPerWeek <= 3 && annual1day < annual2week) {
      alerts.push({ id: 'T2', level: 'warn', text: '週' + p.daysPerWeek + '日装用では「1day＋休日は眼鏡」の方が2week＋ケア用品より安くなる逆転が起きています（年間 1day ' + annual1day + '円 < 2week ' + annual2week + '円）。' });
    }
    alerts.push({ id: 'T3', level: 'info', text: '定額制の注意：入会後1年は原則継続（途中解約は解約金）。退会は毎月20日締め・翌月20日付で、Web不可・加盟施設への来店と署名が必須の場合があります（最大約2ヶ月分余分に課金）。入会金' + p.subEntry + '円は初年度に加算済み。最新条件は公式で必ず確認してください。' });
    if (p.taxableIncomeMan <= 0) {
      alerts.push({ id: 'T4', level: 'warn', text: '課税所得0円（非課税）の場合、手術費用の医療費控除による軽減は0円です。親が費用を負担し生計を一にする場合は親の確定申告での控除、または就職後（所得税・住民税が発生してから）の手術を検討してください。' });
    } else {
      alerts.push({ id: 'T4', level: 'info', text: '医療費控除の概算軽減額：手術費用' + p.surgeryPrice + '円に対し約' + med.relief + '円（所得税＋住民税' + Math.round(med.rate * 100) + '%の簡易試算）。通常のコンタクト・眼鏡の購入費・処方検査料は控除対象外です（レーシック・ICL等の手術は対象）。' });
    }
    alerts.push({ id: 'T5', level: 'info', text: '自己判断のネット通販・定期購入に注意：眼科の定期検査（3〜6ヶ月に1回）を受け、購入前に特商法の最終確認画面で解約締切日・回数縛りを確認しましょう。' });
    return {
      params: p, daysYear: daysYear, boxes1day: boxes1day, routes: routes, cheapest: cheapest,
      breakeven1day: breakeven(annual1day), breakevenBest: breakeven(bestLensAnnual),
      medical: { surgeryRelief: med.relief, contactRelief: 0 }, surgeryNet: Math.round(surgeryNet),
      alerts: alerts
    };
  }
  var CHECKLIST = [
    '眼科で定期検査を受ける（3〜6ヶ月に1回）／処方箋を確認した',
    '購入価格を店頭とネットで比較した（参考目安：1day 1箱約2,000円〜）',
    '週の装用日数に対して1day・2weekどちらが安いか確認した',
    '定額制：1年縛り・解約金・毎月20日締め翌月20日付・来店退会の条件を確認した',
    '定期購入：特商法の最終確認画面で解約締切日・回数縛りを確認した',
    'ICL/レーシック：複数院で総額・保証・適応検査を比較した（高度管理医療機器のため医師と相談）',
    '医療費控除：手術は対象、通常のコンタクト・眼鏡は対象外。課税所得の有無を確認した'
  ];
  var api = { calc: calc, sanitize: sanitize, medicalDeduction: medicalDeduction, DEFAULTS: DEFAULTS, STORAGE_KEY: STORAGE_KEY, CHECKLIST: CHECKLIST, SUB_PRESETS: SUB_PRESETS, SURGERY_PRESETS: SURGERY_PRESETS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;

  // ---------- UI ----------
  var FIELDS = ['years', 'daysPerWeek', 'price1day', 'boxes2week', 'price2week', 'care2weekMonthly', 'subPreset', 'subMonthly', 'subEntry', 'examPerYear', 'examFee', 'surgeryType', 'surgeryPrice', 'taxableIncomeMan'];
  function $(id) { return document.getElementById(id); }
  function yen(n) { return Number(n).toLocaleString('ja-JP') + '円'; }
  function read() {
    var o = {};
    FIELDS.forEach(function (f) { var el = $(f); if (el) o[f] = el.value; });
    return o;
  }
  function write(o) {
    FIELDS.forEach(function (f) { var el = $(f); if (el && o[f] !== undefined) el.value = o[f]; });
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function render() {
    var inp = read();
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(inp)); } catch (e) {}
    var r = calc(inp);
    var html = '';
    r.routes.forEach(function (x) {
      html += '<div class="card' + (x.id === r.cheapest.id ? ' best' : '') + '"><h3>' + esc(x.name) + (x.id === r.cheapest.id ? ' <span class="tag">最安</span>' : '') + '</h3>' +
        '<p class="big">' + yen(x.total) + '</p><p class="sub">' + r.params.years + '年累計 ／ 年平均 ' + yen(x.annual) + ' ／ 1日あたり ' + yen(x.perDay) + '</p></div>';
    });
    $('routes').innerHTML = html;
    $('breakeven').textContent = r.breakeven1day === null ? '現在の1dayコストが0円のため算出できません' :
      '現在の1dayペースなら約' + r.breakeven1day + '年で手術の元が取れる計算（実質負担 ' + yen(r.surgeryNet) + '）。最安コンタクト比では約' + r.breakevenBest + '年。';
    $('medical').textContent = '医療費控除の軽減目安：手術 ' + yen(r.medical.surgeryRelief) + ' ／ コンタクト・通常眼鏡 0円（対象外）';
    $('alerts').innerHTML = r.alerts.map(function (a) { return '<li class="' + a.level + '">' + esc(a.text) + '</li>'; }).join('');
  }
  function onPreset() {
    var v = $('subPreset').value, p = SUB_PRESETS[v];
    if (p && p.monthly !== null) { $('subMonthly').value = p.monthly; $('subEntry').value = p.entry; }
  }
  function onSurgery() { $('surgeryPrice').value = SURGERY_PRESETS[$('surgeryType').value]; }
  document.addEventListener('DOMContentLoaded', function () {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch (e) {}
    write(saved || DEFAULTS);
    FIELDS.forEach(function (f) { $(f).addEventListener('input', render); $(f).addEventListener('change', render); });
    $('subPreset').addEventListener('change', function () { onPreset(); render(); });
    $('surgeryType').addEventListener('change', function () { onSurgery(); render(); });
    $('reset').addEventListener('click', function () { try { localStorage.removeItem(STORAGE_KEY); } catch (e) {} write(DEFAULTS); render(); });
    $('checklist').textContent = CHECKLIST.map(function (c) { return '□ ' + c; }).join('\n');
    $('copy').addEventListener('click', function () {
      var t = $('checklist').textContent;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { $('copy').textContent = 'コピーしました'; });
      else { var s = window.getSelection(), rg = document.createRange(); rg.selectNodeContents($('checklist')); s.removeAllRanges(); s.addRange(rg); document.execCommand('copy'); $('copy').textContent = 'コピーしました'; }
    });
    render();
  });
})(typeof window !== 'undefined' ? window : this);
