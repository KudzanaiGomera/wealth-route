const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const acorn = require('acorn');
const { createHash, webcrypto } = require('node:crypto');

const root = path.resolve(__dirname, '..');
if (process.argv.includes('--prepare')) {
  fs.mkdirSync(path.join(root, 'vendor'), { recursive: true });
  fs.copyFileSync(require.resolve('dompurify/dist/purify.min.js'), path.join(root, 'vendor/purify.min.js'));
  fs.copyFileSync(require.resolve('papaparse/papaparse.min.js'), path.join(root, 'vendor/papaparse.min.js'));
}

const htmlPath = path.join(root, 'index.html');
let html = fs.readFileSync(htmlPath, 'utf8');
const functions = new Map();
let themeModule;
function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (typeof node.type === 'string') visit(node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(child => walk(child, visit));
    else if (value && typeof value === 'object') walk(value, visit);
  }
}

for (const match of [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].reverse()) {
  const source = match[1];
  if (!source.trim()) continue;
  const tree = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'script' });
  let setter;
  walk(tree, node => {
    if (node.type === 'FunctionExpression' && node.body.body.some(statement => statement.type === 'FunctionDeclaration' && statement.id.name === 'followSystemTheme')) {
      themeModule = source.slice(node.start, node.end);
    }
    if (node.type === 'FunctionDeclaration') {
      if (node.id.name === 'setHTML') setter = node;
      if (!functions.has(node.id.name)) functions.set(node.id.name, source.slice(node.start, node.end));
    }
  });
  const replacements = [];
  walk(tree, node => {
    if (node.type !== 'AssignmentExpression' || node.operator !== '=' || node.left.type !== 'MemberExpression' || node.left.property.name !== 'innerHTML') return;
    if (setter && node.start >= setter.start && node.end <= setter.end) return;
    if (!process.argv.includes('--migrate-html')) throw new Error('Unsafe innerHTML assignment outside setHTML');
    replacements.push({ start: node.start, end: node.end, text: `WR.ui.setHTML(${source.slice(node.left.object.start, node.left.object.end)}, ${source.slice(node.right.start, node.right.end)})` });
  });
  if (process.argv.includes('--escape-values')) {
    walk(tree, node => {
      if (node.type !== 'TemplateLiteral') return;
      node.expressions.forEach((expression, index) => {
        if (expression.type === 'CallExpression' && /esc|escape/i.test(source.slice(expression.callee.start, expression.callee.end))) return;
        const attribute = /(?:value|data-id|title)="$/.test(node.quasis[index].value.raw);
        const text = expression.type === 'MemberExpression' && ['name', 'description', 'note', 'displayName', 'country', 'borrower', 'category', 'label', 'title'].includes(expression.property.name);
        if (attribute || text) replacements.push({ start: expression.start, end: expression.end, text: `WR.ui.escapeText(${source.slice(expression.start, expression.end)})` });
      });
    });
  }
  if (replacements.length) {
    let updated = source;
    const outermost = replacements.sort((left, right) => left.start - right.start || right.end - left.end).filter((replacement, index, list) => !list.slice(0, index).some(previous => previous.start <= replacement.start && previous.end >= replacement.end));
    for (const replacement of outermost.sort((left, right) => right.start - left.start)) {
      updated = updated.slice(0, replacement.start) + replacement.text + updated.slice(replacement.end);
    }
    const offset = match.index + match[0].indexOf('>') + 1;
    html = html.slice(0, offset) + updated + html.slice(offset + source.length);
  }
}
if (process.argv.includes('--migrate-html') || process.argv.includes('--escape-values')) fs.writeFileSync(htmlPath, html);
const usernameContext = {};
vm.runInNewContext(functions.get('normalizeUsername'), usernameContext);
const normalizedUsername = usernameContext.normalizeUsername('  Alex Smith-É.1  ');
assert.equal(normalizedUsername.display, 'Alex Smith-É.1');
assert.equal(normalizedUsername.lower, 'alex smith-é.1');
assert.equal(usernameContext.normalizeUsername('ALEX SMITH-É.1').lower, normalizedUsername.lower);
assert.equal(usernameContext.normalizeUsername('😀 User').lower, '😀 user');
assert.equal(
  usernameContext.normalizeUsername('Cafe\u0301 User').lower,
  usernameContext.normalizeUsername('Café User').lower,
  'Canonically equivalent Unicode usernames must share a claim key'
);
assert.throws(() => usernameContext.normalizeUsername('ab'), /Username must be 3-30 characters/);
assert.throws(() => usernameContext.normalizeUsername('name/with slash'), /Username must be 3-30 characters/);
assert.throws(() => usernameContext.normalizeUsername('name\nwith newline'), /Username must be 3-30 characters/);
assert.throws(() => usernameContext.normalizeUsername('a'.repeat(31)), /Username must be 3-30 characters/);

const serviceWorkerSource = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
assert.match(serviceWorkerSource, /wealthroute-shell-v218/);
assert.doesNotMatch(html, /href="#\//, 'App navigation links must use clean paths.');
assert.match(html, /\.position-card::before\s*\{[\s\S]*?repeating-radial-gradient/);
assert.match(html, /\.position-card\s*\{[\s\S]*?color-mix\(in srgb, var\(--accent\)/);
assert.match(serviceWorkerSource, /notificationclick/);
assert.match(serviceWorkerSource, /addEventListener\('push'/);
assert.match(html, /id="notification-shortcut"[^>]+href="\/notifications"/);
assert.match(html, /id="ask-ai-shortcut"[^>]+href="\/assistant"/);
assert.match(html, /id="settings-shortcut"[^>]+href="\/settings"/);
assert.match(html, /const MONEY_NAV_ITEMS = \[/);
assert.match(html, /const PLANNING_NAV_ITEMS = \[/);
assert.match(html, /const INSIGHT_NAV_ITEMS = \[/);
assert.match(html, /const NAV_ITEMS = \[\.\.\.MONEY_NAV_ITEMS, \.\.\.PLANNING_NAV_ITEMS, \.\.\.INSIGHT_NAV_ITEMS, NOTIFICATIONS_NAV_ITEM, SETTINGS_NAV_ITEM\]/);
assert.match(html, /const HORIZONTAL_NAV_PATHS = \['\/dashboard', '\/transactions', '\/debts', '\/savings', '\/wealth'\]/);
assert.match(html, /navSection\('Money', MONEY_NAV_ITEMS\)[\s\S]*navSection\('Planning', PLANNING_NAV_ITEMS\)[\s\S]*navSection\('Insights', INSIGHT_NAV_ITEMS\)[\s\S]*nav-divider/);
assert.ok(!functions.get('renderShell').includes('${navLink(NOTIFICATIONS_NAV_ITEM)}'));
assert.ok(!functions.get('renderShell').includes('${navLink(SETTINGS_NAV_ITEM)}'));
assert.match(html, /@media \(min-width: 901px\) \{[\s\S]*#nav \.nav-section-title,[\s\S]*#nav \.nav-divider \{ display: none; \}/);
assert.ok(!functions.get('renderShell').includes('nav-wide-actions'));
assert.match(functions.get('renderShell'), /id="nav-install"[\s\S]*id="nav-logout"/);
assert.ok(!functions.get('renderShell').includes('nav-logout-wide'));
assert.match(functions.get('renderNavAccount'), /nav-action-item nav-action-danger nav-logout-btn/);
assert.match(functions.get('renderNavAccount'), /await WR\.account\.signOut\(\)/);
assert.ok(functions.get('renderShell').includes('class="nav-support-link"'));
assert.ok(functions.get('renderShell').includes('<div id="nav-install"></div>'));
assert.ok(html.includes('id="account-logout-btn"'));
assert.match(html, /\.topbar #ask-ai-shortcut \{ order: 2;[\s\S]*\.topbar #notification-shortcut \{ order: 3;/);
assert.match(html, /\.money-owed-paid-list \{[\s\S]*repeat\(auto-fit, minmax\(min\(100%, 280px\), 1fr\)\)/);
assert.ok(!html.includes('money-owed-paid-table'));
assert.match(html, /@media \(max-width: 760px\) \{[\s\S]*\.money-owed-paid-list \{ grid-template-columns: minmax\(0, 1fr\); \}/);
assert.match(html, /@media \(max-width: 520px\) \{[\s\S]*\.money-owed-paid-meta \{ grid-template-columns: minmax\(0, 1fr\);[\s\S]*\.money-owed-paid-actions \.link-btn \{ width: 100%; \}/);
assert.match(html, /\.topbar #ask-ai-shortcut \{ order: 4;[\s\S]*\.topbar #notification-shortcut \{ order: 5;[\s\S]*\.topbar #settings-shortcut \{ order: 6;[\s\S]*\.topbar \.nav-controls \{ order: 7;/);
assert.match(html, /<summary>Use email and password<\/summary>/);
const setupContext = {};
setupContext.escapeText = value => String(value);
vm.runInNewContext(functions.get('getDashboardSetupSteps'), setupContext);
vm.runInNewContext(functions.get('renderDashboardSetupChecklist'), setupContext);
const emptySetup = setupContext.getDashboardSetupSteps({ cashflow: {}, budgetLines: [] });
assert.equal(emptySetup.length, 3);
assert.equal(emptySetup.map(step => step.complete).join(','), 'false,false,false');
assert.equal(emptySetup[0].href, '/income');
assert.equal(emptySetup[1].href, '/transactions');
assert.equal(emptySetup[2].href, '/variable-expenses');
const checklistMarkup = setupContext.renderDashboardSetupChecklist(emptySetup);
assert.match(checklistMarkup, /role="progressbar" aria-label="Getting started progress"/);
assert.match(checklistMarkup, /class="quick-setup-steps" aria-label="Getting started checklist"/);
assert.match(checklistMarkup, /href="\/income">Next: Add income/);
const partialSetup = setupContext.getDashboardSetupSteps({
  cashflow: { income: 2500, totalExpenses: 0 },
  budgetLines: [{ type: 'income', budgetAmount: 2500 }, { type: 'variable', budgetAmount: 0 }],
});
assert.equal(partialSetup.map(step => step.complete).join(','), 'true,false,false');
const completedSetup = setupContext.getDashboardSetupSteps({
  cashflow: { income: 2500, totalExpenses: 800 },
  budgetLines: [{ type: 'income', budgetAmount: 2500 }, { type: 'variable', budgetAmount: 1000 }],
});
assert.equal(completedSetup.every(step => step.complete), true);
assert.equal(setupContext.renderDashboardSetupChecklist(completedSetup), '');
const dashboardSource = functions.get('renderDashboard');
assert.match(dashboardSource, /Monthly report navigation is available on the Reports page/);
assert.doesNotMatch(dashboardSource, /dashboard-month-controls|dashboard-month-picker|data-dashboard-month-step|data-dashboard-current-month/);
assert.match(dashboardSource, /buildSnapshot\(activeMonth, \{ \.\.\.options, readOnly: !!options\.readOnly \}\)/);
assert.match(dashboardSource, /await ensureMonthlyNetWorthSnapshot\(s\)/);
assert.match(functions.get('renderNotifications'), /notifications-mark-all/);
assert.match(functions.get('renderNotifications'), /notifications-clear-read/);
assert.doesNotMatch(functions.get('renderNotifications'), /notifications-system-toggle|notifications-push-toggle|notification-quiet-start|notification-bills/);
assert.match(functions.get('renderNotificationSettings'), /notifications-system-toggle/);
assert.match(functions.get('renderNotificationSettings'), /notifications-push-toggle/);
assert.match(functions.get('renderNotificationSettings'), /notification-quiet-start/);
assert.match(functions.get('renderNotificationSettings'), /notification-bills/);
assert.match(functions.get('renderNotificationSettings'), /Settings saved on this device, but background delivery could not be updated/);
assert.match(functions.get('syncBillReminders'), /daysAway >= -7/);
const amountContext = {};
vm.runInNewContext(functions.get('parseEnteredAmount'), amountContext);
assert.equal(amountContext.parseEnteredAmount('1234,56'), 1234.56);
assert.equal(amountContext.parseEnteredAmount('1,234'), 1234);
assert.equal(amountContext.parseEnteredAmount('1,234,567'), 1234567);
assert.equal(amountContext.parseEnteredAmount('1.234,56'), 1234.56);
assert.equal(amountContext.parseEnteredAmount('1,234.56'), 1234.56);
assert.ok(Number.isNaN(amountContext.parseEnteredAmount('1,2,3')));
assert.match(functions.get('renderDayToDay'), /name="amount" type="text" inputmode="text"/);
assert.match(functions.get('bindSpendingFunds'), /name="amount" type="text" inputmode="text"/);
assert.match(functions.get('renderDashboard'), /Estimated left to spend/);
assert.match(functions.get('renderDashboard'), /Estimated over budget by/);
assert.match(functions.get('renderSpendingFunds'), /Estimated left to spend/);
assert.match(functions.get('renderSpendingFunds'), /Estimated over budget by/);
assert.match(functions.get('renderSpendingFunds'), /<dt>Spent<\/dt>/);
const notificationContext = { Date, setTimeout, clearTimeout, WR: { account: { getCurrentUser: () => ({ uid: 'test-user' }) } }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
const storedPreferences = new Map();
notificationContext.STORAGE_PREFIX = 'wr_notification_preferences_';
notificationContext.localStorage = {
  getItem: key => storedPreferences.get(key) ?? null,
  setItem: (key, value) => storedPreferences.set(key, value),
  removeItem: key => storedPreferences.delete(key),
};
notificationContext.scheduleDeferredAlerts = () => {};
vm.runInNewContext([
  functions.get('defaultPreferences'),
  functions.get('getPreferences'),
  functions.get('savePreferences'),
  functions.get('updatePreferences'),
  functions.get('alertTypeEnabled'),
  functions.get('quietHoursDelay'),
].join('\n'), notificationContext);
assert.equal(notificationContext.getPreferences().quietHours, false);
notificationContext.updatePreferences({ quietHours: true, quietStart: '21:30', quietEnd: '06:45', bills: false });
assert.deepEqual(
  JSON.parse(storedPreferences.get('wr_notification_preferences_test-user')),
  { enabled: false, bills: false, debtPayments: true, quietHours: true, quietStart: '21:30', quietEnd: '06:45' }
);
assert.throws(() => notificationContext.updatePreferences({ quietStart: '25:00' }), /valid quiet-hours/);
assert.equal(notificationContext.alertTypeEnabled({ type: 'bill' }, { bills: true, debtPayments: false }), true);
assert.equal(notificationContext.alertTypeEnabled({ type: 'debt-payment' }, { bills: true, debtPayments: false }), false);
assert.equal(notificationContext.alertTypeEnabled({ type: 'unknown' }, { bills: true, debtPayments: true }), false);
const quietHours = { quietHours: true, quietStart: '22:00', quietEnd: '07:00' };
const night = new Date(2026, 10, 18, 23, 0, 0);
const afternoon = new Date(2026, 10, 18, 12, 0, 0);
assert.equal(notificationContext.quietHoursDelay(quietHours, night), 8 * 60 * 60 * 1000);
assert.equal(notificationContext.quietHoursDelay(quietHours, afternoon), 0);
assert.equal(notificationContext.quietHoursDelay({ ...quietHours, quietStart: '07:00', quietEnd: '22:00' }, afternoon), 10 * 60 * 60 * 1000);
assert.equal(notificationContext.quietHoursDelay({ ...quietHours, quietStart: '22:00', quietEnd: '22:00' }, afternoon), 24 * 60 * 60 * 1000);
console.log('Notification categories, overnight/daytime quiet hours, full-day quiet hours, and preference controls passed.');
const allocationContext = {};
allocationContext.Date = class extends Date { constructor(...args) { super(...(args.length ? args : ['2026-11-02T12:00:00'])); } };
allocationContext.WR = { financial: { convertCurrency: (value, from, to) => ({ converted: from === to, value }), monthlyMinPayment: debt => Number(debt.minPayment) || 0 } };
vm.runInNewContext(functions.get('monthlyMinPayment'), allocationContext);
allocationContext.WR.financial.monthlyMinPayment = allocationContext.monthlyMinPayment;
vm.runInNewContext(functions.get('calculate503020'), allocationContext);
const allocationFixture = { month: '2026-11', cashflow: { income: 10000, fixedExpenses: 4000, debtPayments: 1000, variableExpenses: 1500, savings: 2000 }, payCycleBudget: { spent: 99999 }, dayToDayTransactions: [{ id: 'daily', date: '2026-11-02', kind: 'spend', amount: 500 }, { date: '2026-10-31', kind: 'spend', amount: 700 }, { date: '2026-12-01', kind: 'spend', amount: 900 }, { date: '2025-11-02', kind: 'spend', amount: 800 }, { date: '2026-11-01', kind: 'add', amount: 1000 }] };
allocationFixture.profile = { baseCurrency: 'ZAR' };
allocationFixture.payCycleBudget = { start: '2026-10-25', endExclusive: '2026-11-25' };
allocationFixture.expenseCategories = [{ id: 'food', name: 'Groceries', essential: true }, { id: 'fun', name: 'Eating out', essential: false }];
allocationFixture.dayToDayTransactions = [{ id: 'daily', date: '2026-11-01', kind: 'spend', category: 'Groceries', amount: 500 }, { date: '2026-10-24', kind: 'spend', amount: 9000 }, { date: '2026-11-01', kind: 'add', amount: 10000 }, { date: '2026-11-01', kind: 'spend', category: 'Eating out', amount: 200 }, { date: '2026-11-01', kind: 'spend', amount: 100 }];
const allocation = allocationContext.calculate503020(allocationFixture);
assert.equal(JSON.stringify(allocation.groups.map(group => group.value)), JSON.stringify([500, 200, 0]));
assert.equal(allocation.unclassified, 100);
assert.equal(allocation.activitySpent, 800);
assert.equal(allocation.unallocated, 9200);
const actualFixture = { ...allocationFixture, fixedExpenses: [{ id: 'rent', name: 'Rent', amount: 4000, allocationType: 'needs', billStatuses: { '2026-11': 'paid' } }], debts: [{ id: 'debt', minPayment: 1000 }], debtPayments: [{ debtId: 'debt', month: '2026-11', amount: 1500 }], payCycles: [{ confirmed: true, payDate: '2026-10-25', allocations: [{ amount: 2000 }] }], emergencyFundContributions: [{ date: '2026-11-01', amount: 300 }, { date: '2026-11-01', amount: 9999, transferId: 'transfer' }, { date: '2026-11-01', amount: 9999, balanceAdjustment: true }] };
assert.equal(JSON.stringify(allocationContext.calculate503020(actualFixture).groups.map(group => group.value)), JSON.stringify([5500, 200, 2800]));
assert.equal(allocationContext.calculate503020({ ...actualFixture, dayToDayTransactions: [...actualFixture.dayToDayTransactions, { date: '2026-11-01', fixedExpenseId: 'rent', amount: 4000 }, { date: '2026-11-01', debtId: 'debt', amount: 1500 }] }).allocated, allocationContext.calculate503020(actualFixture).allocated);
assert.equal(allocationContext.calculate503020({ ...allocationFixture, dayToDayTransactions: [...allocationFixture.dayToDayTransactions, { date: '2026-11-24', amount: 9000 }, { date: '2026-11-01', amount: 9000, allocationType: 'tracked' }] }).allocated, allocation.allocated);
assert.equal(allocationContext.calculate503020({ ...allocationFixture, dayToDayTransactions: [{ date: '2026-10-25', amount: 200, allocationType: 'savings' }, { date: '2026-11-25', amount: 9000, allocationType: 'needs' }] }).groups[2].value, 200);
assert.equal(allocationContext.calculate503020({ ...allocationFixture, allBudgetLines: [{ month: '2026-11', type: 'savings', budgetAmount: 9999, actualAmount: 300 }, { month: '2026-10', type: 'savings', actualAmount: 9999 }] }).groups[2].value, 300);
const missingAllocationRate = allocationContext.calculate503020({ ...allocationFixture, allBudgetLines: [{ month: '2026-11', type: 'savings', actualAmount: 300, currency: 'USD' }] });
assert.equal(missingAllocationRate.groups[2].value, 0);
assert.equal(missingAllocationRate.incomplete, true);
const weeklyAllocation = allocationContext.calculate503020({ ...allocationFixture, dayToDayTransactions: [], debts: [{ id: 'weekly', minPayment: 120, paymentFrequency: 'weekly' }], debtPayments: [{ debtId: 'weekly', month: '2026-11', amount: 600 }] });
assert.equal(weeklyAllocation.groups[0].value, 520);
assert.equal(weeklyAllocation.groups[2].value, 80);
const allocationBefore = JSON.stringify(actualFixture);
allocationContext.calculate503020(actualFixture);
assert.equal(JSON.stringify(actualFixture), allocationBefore);
assert.equal(allocationContext.calculate503020({ ...allocationFixture, dayToDayTransactions: allocationFixture.dayToDayTransactions.map(transaction => transaction.id === 'daily' ? { ...transaction, amount: 750 } : transaction) }).activitySpent, 1050);
assert.equal(allocationContext.calculate503020({ ...allocationFixture, dayToDayTransactions: allocationFixture.dayToDayTransactions.filter(transaction => transaction.id !== 'daily') }).activitySpent, 300);
assert.equal(allocationContext.calculate503020({ ...allocationFixture, dayToDayTransactions: allocationFixture.dayToDayTransactions.map(transaction => transaction.id === 'daily' ? { ...transaction, date: '2026-10-24' } : transaction) }).activitySpent, 300);
assert.equal(allocationContext.calculate503020({ ...allocationFixture, cashflow: { ...allocationFixture.cashflow, savings: 2500, variableExpenses: 99999 } }).groups[2].value, 0);
assert.equal(allocationContext.calculate503020({ ...allocationFixture, cashflow: { ...allocationFixture.cashflow, income: 0 } }).groups[0].percentage, null);
assert.equal(allocationContext.calculate503020({ cashflow: {}, payCycleBudget: {} }).allocated, 0);
assert.equal(allocationFixture.cashflow.debtPayments, 1000);
allocationContext.WR.ui = { calculate503020: allocationContext.calculate503020, isActiveForMonth: () => true };
vm.runInNewContext(functions.get('allocationGuidance'), allocationContext);
vm.runInNewContext(functions.get('render503020'), Object.assign(allocationContext, { escapeText: value => String(value), fmt: value => Number(value).toFixed(2) }));
const allocationMarkup = allocationContext.render503020({ ...allocationFixture, currencyWarnings: [], monthLabel: 'November 2026' }, 'ZAR', '25 Oct - 24 Nov');
assert.match(allocationMarkup, /data-private-detail/);
assert.match(allocationMarkup, /--needs: 5%; --wants: 7%; --savings: 7%; --classified: 8%/);
assert.match(allocationMarkup, /ZAR 9200.00 unallocated/);
assert.equal((functions.get('renderDashboard').match(/render503020\(s, currency, budgetPeriod\)/g) || []).length, 1);
assert.ok(functions.get('renderDashboard').indexOf('render503020(s, currency, budgetPeriod)') < functions.get('renderDashboard').indexOf('<section class="dashboard-insights-grid">'));
assert.match(allocationMarkup, /25 Oct - 24 Nov \| Actuals against income targets/);
assert.match(allocationMarkup, /Activity recorded this period: ZAR 800.00/);
assert.match(allocationMarkup, /Unclassified: ZAR 100.00/);
assert.equal((allocationMarkup.match(/class="allocation-meter"/g) || []).length, 3);
assert.match(allocationMarkup, /--actual: 5%; --target: 50%/);
assert.match(allocationMarkup, /Needs: 5.0% of income; 50% target/);
assert.match(allocationMarkup, /class="allocation-summary"/);
const allocationOverMarkup = allocationContext.render503020({ ...allocationFixture, dayToDayTransactions: [{ date: '2026-11-01', amount: 15000, allocationType: 'needs' }], currencyWarnings: [] }, 'ZAR', '25 Oct - 24 Nov');
assert.match(allocationOverMarkup, /--actual: 100%; --target: 50%/);
assert.match(allocationOverMarkup, /150.0% of income; 50% target/);
const allocationEmptyMarkup = allocationContext.render503020({ ...allocationFixture, cashflow: { income: 0 }, dayToDayTransactions: [], currencyWarnings: [] }, 'ZAR', '25 Oct - 24 Nov');
assert.match(allocationEmptyMarkup, /--actual: 0%; --target: 50%/);
assert.match(allocationEmptyMarkup, /income not recorded; 50% target/);
assert.doesNotMatch(allocationEmptyMarkup, /NaN|Infinity/);
assert.match(allocationMarkup, /Savings target remaining: ZAR 2000.00/);
assert.match(allocationOverMarkup, /Needs above target by ZAR 10000.00/);
assert.doesNotMatch(allocationEmptyMarkup, /class="allocation-guidance"/);
assert.match(allocationMarkup, /Targets are a guide, not a financial score/);
assert.match(html, /grid-template-areas: "position" "actions" "insights" "allocation" "annual"/);
assert.match(html, /\.allocation-legend li \{ grid-template-columns: minmax\(0, 1fr\);/);
assert.match(allocationContext.render503020({ ...allocationFixture, dayToDayTransactions: [{ date: '2026-11-01', kind: 'spend', amount: 11000 }], currencyWarnings: [], monthLabel: 'November 2026' }, 'ZAR', '25 Oct - 24 Nov'), /ZAR 1000.00 above income/);
if (process.argv.includes('--allocation-only')) { console.log('Payday actual allocation, categories, unknown spending, paid bills, linked deduplication, savings and extra debt passed.'); process.exit(0); }
assert.match(html, /grid-template-areas: "budget" "position" "reserves" "borrowing"/);
assert.match(functions.get('renderDashboard'), /s\.reserveBorrowing\.total > 0 \? `<article class="dashboard-card reserve-card borrowing-card"/);
assert.match(functions.get('renderDashboard'), /<details class="borrowing-empty"><summary>Borrowed from reserves<\/summary>/);
assert.match(html, /\.borrowing-empty summary[^\n]*min-height: 44px/);
const tutorialContext = {};
vm.runInNewContext(`${functions.get('shouldShowTutorial')}\n${functions.get('tutorialSteps')}`, tutorialContext);
assert.equal(tutorialContext.shouldShowTutorial({}), true, 'First-time accounts receive welcome messages');
assert.equal(tutorialContext.shouldShowTutorial({ tutorialCompletedAt: '2026-11-01T10:00:00Z' }), false, 'Completed or skipped tutorials stay dismissed');
assert.equal(tutorialContext.shouldShowTutorial({ tutorialCompletedAt: '2026-11-01T10:00:00Z' }, true), true, 'Tutorial can be replayed');
assert.equal(tutorialContext.tutorialSteps().length, 6);
for (const step of tutorialContext.tutorialSteps()) {
  assert.ok(html.includes(`'${step.route}':`), `Tutorial destination ${step.route} must be a registered route`);
}
if (!process.argv.includes('--tutorial-only')) {
  vm.runInNewContext(functions.get('isPasswordValid'), tutorialContext);
  for (const password of ['abc123', 'abcdefgh', '12345678', 'ABCD1234', '', null]) assert.equal(tutorialContext.isPasswordValid(password), false);
  for (const password of ['abcd1234', 'Secure12!', 'a1234567']) assert.equal(tutorialContext.isPasswordValid(password), true);
  assert.match(functions.get('signUp'), /await authApi\.validatePassword\(auth, password\)/);
  assert.match(html, /#auth-password-input::-ms-reveal/);
  assert.match(html, /\.ai-consent input\[type="checkbox"\] \{ position: static; opacity: 1;/);
  assert.match(functions.get('renderAssistant'), /checked = currentConsent/);
  vm.runInNewContext(functions.get('validateImportSuggestions'), tutorialContext);
  const importRows = [{ index: 0, category: '' }, { index: 1, category: 'Existing' }];
  const importSuggestions = tutorialContext.validateImportSuggestions(importRows, [
    { index: 0, category: 'Food', confidence: 'high', amount: 999 },
    { index: 0, category: 'Food', confidence: 'low' },
    { index: 1, category: 'Food', confidence: 'high' },
    { index: 2, category: 'Invented', confidence: 'high' },
  ], ['Food']);
  assert.equal(JSON.stringify(importSuggestions), JSON.stringify([{ index: 0, category: 'Food', confidence: 'high' }]));
  assert.equal(importRows[1].category, 'Existing', 'AI must not overwrite existing categories');
  vm.runInNewContext(functions.get('hasEnoughFinancialData'), tutorialContext);
  assert.equal(tutorialContext.hasEnoughFinancialData({ income: 0, cashflow: { totalExpenses: 0 } }), false);
  assert.equal(tutorialContext.hasEnoughFinancialData({ income: 1000, cashflow: { totalExpenses: 0 } }), false);
  assert.equal(tutorialContext.hasEnoughFinancialData({ income: 1000, cashflow: { totalExpenses: 200 } }), true);
  assert.equal(tutorialContext.hasEnoughFinancialData({ income: 1000, totalDebt: 500 }), true);
  assert.equal(tutorialContext.hasEnoughFinancialData({ income: 1000, totalDebt: 500, currencyWarnings: ['USD'] }), false);
  const summaryContext = { WR: { ui: { hasEnoughFinancialData: tutorialContext.hasEnoughFinancialData } } };
  vm.runInNewContext(functions.get('snapshotForPrompt'), summaryContext);
  const aiSummary = summaryContext.snapshotForPrompt({ month: '2026-11', profile: { baseCurrency: 'ZAR' }, income: 1000, cashflow: { totalExpenses: 200 }, availableSurplus: 800, payCycleBudget: { available: 900, spent: 250, remaining: 650 }, netWorth: { netWorth: 10, totalAssets: 10, totalLiabilities: 0 }, healthScore: { score: 40 }, emergencyFundMonths: Infinity, highestInterestDebt: { name: 'Private name' } });
  assert.equal(aiSummary.baseSpendingBudget, 800);
  assert.equal(aiSummary.leftToSpend, 650);
  assert.equal(aiSummary.emergencyFundMonths, null);
  assert.equal(aiSummary.financialHealthScore, 400);
  assert.equal(aiSummary.financialHealthScoreScale, 1000);
  const coverageContext = { WR: { financial: {} } };
  vm.runInNewContext(['convertCurrency', 'calculateLiquidAssets', 'calculateEmergencyReadyBalance', 'calculateEmergencyFundMonths'].map(name => functions.get(name)).join('\n'), coverageContext);
  coverageContext.WR.financial.convertCurrency = coverageContext.convertCurrency;
  assert.equal(coverageContext.calculateEmergencyReadyBalance([], 6000, [], 'ZAR'), 6000);
  assert.equal(coverageContext.calculateEmergencyFundMonths(6000, 2000), 3);
  assert.equal(coverageContext.calculateEmergencyReadyBalance([{ currentValue: 6000, liquidity: 'high', wealthSource: 'emergency' }, { currentValue: 1000, liquidity: 'high', wealthSource: 'savings' }, { currentValue: 500, liquidity: 'high' }], 6000, [], 'ZAR'), 6500);
  assert.equal(coverageContext.calculateEmergencyReadyBalance([], -100, [], 'ZAR'), 0);
  assert.equal(coverageContext.calculateEmergencyReadyBalance([{ currentValue: 100, currency: 'USD', liquidity: 'high' }], 6000, [{ fromCurrency: 'USD', toCurrency: 'ZAR', rate: 20 }], 'ZAR'), 8000);
  const realFigureSummary = summaryContext.snapshotForPrompt({ month: '2026-11', profile: { baseCurrency: 'ZAR' }, income: 21571.17, cashflow: { totalExpenses: 15243.95, fixedExpenses: 15000, variableExpenses: 243.95, debtPayments: 1390.25 }, availableSurplus: 4936.97, payCycleBudget: { available: 5736.97, spent: 7887.90, remaining: -2150.93 }, paydayFunding: { buffer: 800, shortfall: 0 }, netWorth: { netWorth: -1, totalAssets: 6858.12, totalLiabilities: 6859.12 }, healthScore: { score: 39 } });
  assert.equal(realFigureSummary.reservedDebtPayments, 1390.25);
  assert.equal(realFigureSummary.reservedSavings, 0);
  assert.equal(realFigureSummary.financialHealthScore, 390);
  vm.runInNewContext([functions.get('escapeText'), functions.get('renderAssistantFigures')].join('\n'), summaryContext);
  summaryContext.WR.ui.escapeText = summaryContext.escapeText;
  summaryContext.WR.ui.fmt = value => Number(value).toFixed(2);
  const verifiedFigures = summaryContext.renderAssistantFigures(realFigureSummary);
  assert.ok(verifiedFigures.includes('Debt payments reserved'));
  assert.ok(verifiedFigures.includes('Estimated left to spend'));
  assert.ok(verifiedFigures.includes('1390.25'));
  assert.ok(verifiedFigures.includes('390 / 1000'));
  assert.equal(summaryContext.renderAssistantFigures(null), '', 'Older chats remain readable without a stored summary');
  assert.equal(Math.round((realFigureSummary.fundedIncome - realFigureSummary.reservedFixedExpenses - realFigureSummary.reservedVariableExpenses - realFigureSummary.reservedDebtPayments) * 100), Math.round(realFigureSummary.baseSpendingBudget * 100));
  assert.ok(!JSON.stringify(aiSummary).includes('Private name'));
  assert.match(functions.get('buildSnapshot'), /options\.readOnly \? null : await ensurePaydayRollover/);
  assert.match(functions.get('getOrCreateProfile'), /if \(!options\.readOnly\) await WR\.repos\.userProfile\.add/);
  assert.match(functions.get('renderAssistant'), /buildSnapshot\(WR\.ui\.currentBudgetMonth\(\), \{ readOnly: true \}\)/);
  const workerSource = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
  assert.match(workerSource, /WEB_PUSH_VAPID_KEYS secret to the production Worker/);
  assert.match(workerSource, /const GEMINI_MODEL = 'gemini-3\.5-flash-lite'/);
  assert.match(fs.readFileSync(path.join(root, 'wrangler.toml'), 'utf8'), /GEMINI_MODEL = "gemini-3\.5-flash-lite"/);
  const workerTree = acorn.parse(workerSource, { ecmaVersion: 'latest', sourceType: 'module' });
  const workerFunctions = new Map();
  walk(workerTree, node => { if (node.type === 'FunctionDeclaration') workerFunctions.set(node.id.name, workerSource.slice(node.start, node.end)); });
  for (const name of ['isAllowedPushEndpoint', 'validatePushPreferences', 'handlePushRequest', 'isInQuietHours', 'deliverDuePushNotifications']) {
    assert.ok(workerTree.body.some(node => node.type === 'FunctionDeclaration' && node.id.name === name), `${name} must be a top-level Worker function`);
  }
  assert.match(workerSource, /async scheduled\(controller, env, ctx\)/);
  assert.match(workerSource, /\/notifications\/subscriptions/);
  assert.match(workerSource, /\/notifications\/reminders/);
  assert.match(workerSource, /PUSH_ENDPOINT_HOSTS/);
  const pushContext = {
    URL, Intl, Date, crypto: webcrypto, TextEncoder,
    btoa: value => Buffer.from(value, 'binary').toString('base64'),
    PUSH_ENDPOINT_HOSTS: ['fcm.googleapis.com', 'push.services.mozilla.com', 'updates.push.services.mozilla.com', 'web.push.apple.com', 'notify.windows.com'],
    passkeyError: (message, status = 400) => Object.assign(new Error(message), { status }),
  };
  vm.runInNewContext([
    workerFunctions.get('encodeBase64Url'),
    workerFunctions.get('hashPushEndpoint'),
    workerFunctions.get('isAllowedPushEndpoint'),
    workerFunctions.get('validatePushPreferences'),
    workerFunctions.get('isInQuietHours'),
  ].join('\n'), pushContext);
  assert.equal(pushContext.isAllowedPushEndpoint('https://fcm.googleapis.com/fcm/send/test'), true);
  assert.equal(pushContext.isAllowedPushEndpoint('http://fcm.googleapis.com/test'), false);
  assert.equal(pushContext.isAllowedPushEndpoint('https://127.0.0.1/admin'), false);
  assert.throws(() => pushContext.validatePushPreferences({ timeZone: '../UTC' }), /time zone/);
  const overnightPushPrefs = pushContext.validatePushPreferences({ quietHours: true, quietStart: '22:00', quietEnd: '07:00', timeZone: 'Africa/Johannesburg' });
  assert.equal(pushContext.isInQuietHours(overnightPushPrefs, new Date('2026-11-18T22:30:00+02:00')), true);
  assert.equal(pushContext.isInQuietHours(overnightPushPrefs, new Date('2026-11-18T12:30:00+02:00')), false);
  async function checkPushRequestValidation() {
  const hashedEndpoint = 'https://fcm.googleapis.com/fcm/send/test';
  const expectedEndpointHash = createHash('sha256').update(hashedEndpoint).digest('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  assert.equal(await pushContext.hashPushEndpoint(hashedEndpoint), expectedEndpointHash);
  let pushWrites = 0;
  const pushRequestContext = {
    URL, Response, Date,
    PUSH_ENDPOINT_HOSTS: pushContext.PUSH_ENDPOINT_HOSTS,
    getSignedInUser: async () => ({ uid: 'fixture-user' }),
    json: (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
    PASSKEY_DB: null,
  };
  vm.createContext(pushRequestContext);
  vm.runInContext([
    workerFunctions.get('passkeyError'),
    workerFunctions.get('readJson'),
    workerFunctions.get('isAllowedPushEndpoint'),
    workerFunctions.get('validatePushPreferences'),
    workerFunctions.get('handlePushRequest'),
  ].join('\n'), pushRequestContext);
  const pushDatabase = {
    prepare: () => ({ bind: () => ({}) }),
    batch: async statements => { pushWrites += statements.length; },
  };
  const sendPushReminders = body => pushRequestContext.handlePushRequest(
    new Request('https://worker.example/notifications/reminders', { method: 'POST', body: JSON.stringify(body) }),
    { PASSKEY_DB: pushDatabase },
    new URL('https://worker.example/notifications/reminders'),
    'https://app.example',
  );
  const reminder = { id: 'bill-fixture-2026-11', type: 'bill', dueAt: Math.floor(Date.now() / 1000) + 120, expiresAt: Math.floor(Date.now() / 1000) + 3600 };
  assert.equal((await sendPushReminders({ reminders: [reminder], cancelIds: ['invalid id'] })).status, 400);
  assert.equal(pushWrites, 0, 'Invalid cancellation IDs must be rejected before scheduled reminders are written');
  assert.equal((await sendPushReminders({ reminders: [reminder, { ...reminder, id: 'bad/id' }] })).status, 400);
  assert.equal(pushWrites, 0, 'All reminders must be validated before any scheduled reminder is written');
  assert.equal((await sendPushReminders({ reminders: [reminder], cancelIds: [] })).status, 200);
  assert.equal(pushWrites, 1);
  }
  const pushMigration = fs.readFileSync(path.join(root, 'migrations/0003_notifications.sql'), 'utf8');
  assert.match(pushMigration, /notification_push_subscriptions/);
  assert.match(pushMigration, /PRIMARY KEY \(uid, reminder_id\)/);
  assert.match(pushMigration, /notification_push_deliveries/);
  console.log('Background push endpoint validation, quiet hours, scheduled delivery and D1 schema checks passed.');
  async function checkAssistantProtection() {
    const releaseDocuments = new Map();
    const releaseWrites = [];
    const releaseApi = {
      doc: (_db, ...parts) => parts.join('/'),
      runTransaction: async (_db, operation) => operation({
        get: async ref => ({ exists: () => releaseDocuments.has(ref) }),
        set: (ref, data) => { releaseWrites.push(ref); releaseDocuments.set(ref, data); },
      }),
    };
    const releaseContext = {
      APP_RELEASE: { version: 'test', title: 'Release test', summary: 'Test release' },
      WR: { account: {
        getCurrentUser: () => ({ uid: 'test-user' }),
        getFirestoreApi: () => releaseApi,
        getDb: () => ({}),
      } },
    };
    vm.runInNewContext(functions.get('ensureReleaseNotification'), releaseContext);
    await releaseContext.ensureReleaseNotification();
    const releaseId = 'users/test-user/notifications/release-test';
    assert.equal(releaseWrites.length, 1);
    assert.equal(releaseDocuments.get(releaseId).readAt, null);
    const releaseReadAt = new Date().toISOString();
    releaseDocuments.set(releaseId, { ...releaseDocuments.get(releaseId), readAt: releaseReadAt });
    await releaseContext.ensureReleaseNotification();
    assert.equal(releaseWrites.length, 1, 'Existing release notifications must not be rewritten on login');
    assert.equal(releaseDocuments.get(releaseId).readAt, releaseReadAt, 'A read release notification must stay read');
    const dueNotificationId = 'users/test-user/notifications/bill-fixedExpenses-rent-2026-11';
    const dueReadAt = new Date().toISOString();
    const dueDocuments = new Map([[dueNotificationId, { readAt: dueReadAt }]]);
    const dueContext = {
      userId: 'test-user',
      WR: { account: {
        getCurrentUser: () => ({ uid: 'test-user' }),
        getFirestoreApi: () => ({
          doc: (_db, ...parts) => parts.join('/'),
          getDoc: async ref => ({ exists: () => dueDocuments.has(ref) }),
        }),
        getDb: () => ({}),
      } },
      queuePushReminders: async () => {},
    };
    vm.runInNewContext(functions.get('syncBillReminders'), dueContext);
    await dueContext.syncBillReminders([{
      repo: 'fixedExpenses', id: 'rent', monthKey: '2026-11', paid: false, daysAway: 0,
    }]);
    assert.equal(dueDocuments.get(dueNotificationId).readAt, dueReadAt, 'Read due notifications must not be recreated or reset');
    await checkPushRequestValidation();
    let calls = 0;
    const usage = new Map();
    let providerText = 'Your budget explanation.';
    const workerContext = {
      URL, Response, AbortSignal, Date, Set, GEMINI_MODEL: 'fixture-model', firebaseJwks: {},
      CORS_HEADERS: {},
      jwtVerify: async (token, keys, options) => {
        assert.equal(options.audience, 'fixture-project');
        assert.equal(options.issuer, 'https://securetoken.google.com/fixture-project');
        if (token !== 'valid-token') throw new Error('Invalid signature');
        return { payload: { sub: 'fixture-user' } };
      },
      fetch: async (url, options) => {
        calls++;
        assert.ok(!url.includes('key='), 'Provider key must not be sent in the URL');
        const input = JSON.parse(options.body);
        assert.ok(input.systemInstruction.parts[0].text);
        assert.ok(!JSON.parse(input.contents[0].parts[0].text).snapshot?.privateName);
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: providerText }] } }] }));
      },
    };
    vm.createContext(workerContext);
    vm.runInContext(['json', 'passkeyError', 'readJson', 'getSignedInUser', 'validateAssistantPayload', 'reserveAssistantUsage', 'assistantProviderError', 'handleAssistantRequest'].map(name => workerFunctions.get(name)).join('\n'), workerContext);
    const legacyScore = workerContext.validateAssistantPayload({ consent: true, question: 'Explain', snapshot: { month: '2026-11', baseCurrency: 'ZAR', financialHealthScore: 39 } });
    assert.equal(legacyScore.snapshot.financialHealthScore, 390);
    const scaledScore = workerContext.validateAssistantPayload({ consent: true, question: 'Explain', snapshot: { month: '2026-11', baseCurrency: 'ZAR', financialHealthScore: 390, financialHealthScoreScale: 1000 } });
    assert.equal(scaledScore.snapshot.financialHealthScore, 390);
    assert.equal(workerContext.assistantProviderError(429, {}).status, 429);
    assert.match(workerContext.assistantProviderError(429, {}).message, /separate from WealthRoute/);
    assert.match(workerContext.assistantProviderError(400, { error: { details: [{ reason: 'API_KEY_INVALID' }] } }).message, /rejected the AI key/);
    assert.match(workerContext.assistantProviderError(403, {}).message, /blocked access/);
    assert.match(workerContext.assistantProviderError(404, {}).message, /model is not available/);
    assert.match(workerContext.assistantProviderError(400, {}).message, /request configuration/);
    assert.ok(!workerContext.assistantProviderError(500, { error: { message: 'private-provider-payload' } }).message.includes('private-provider-payload'));
    const env = {
      FIREBASE_PROJECT_ID: 'fixture-project', GEMINI_API_KEY: 'fixture-secret',
      PASSKEY_DB: { prepare: sql => ({ bind: (uid, day) => ({ first: async () => {
        assert.match(sql, /ON CONFLICT\(uid, day\).*WHERE request_count < 20 RETURNING request_count/);
        const key = `${uid}:${day}`;
        const count = usage.get(key) || 0;
        if (count >= 20) return null;
        usage.set(key, count + 1);
        return { request_count: count + 1 };
      } }) }) },
    };
    const payload = { consent: true, question: 'Explain my budget', snapshot: { month: '2026-11', baseCurrency: 'ZAR', monthlyIncome: 1000, leftToSpend: -50, privateName: 'Never send this' } };
    const send = (body = payload, token = 'valid-token', config = env) => workerContext.handleAssistantRequest(new Request('https://worker.example/assistant', { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) }), config, 'https://app.example');
    assert.equal((await send(payload, '')).status, 401);
    assert.equal((await send(payload, 'invalid-token')).status, 401);
    assert.equal((await send({ ...payload, consent: false })).status, 400);
    assert.equal((await send({ ...payload, snapshot: { ...payload.snapshot, monthlyIncome: '1000' } })).status, 400);
    assert.equal((await send(payload, 'valid-token', { ...env, PASSKEY_DB: null })).status, 503);
    assert.equal(calls, 0, 'Rejected requests must not reach the paid provider');
    assert.equal((await send()).status, 200);
    providerText = JSON.stringify({ suggestions: [
      { index: 3, category: 'Food', confidence: 'high' }, { index: 3, category: 'Food', confidence: 'low' },
      { index: 4, category: 'Invented', confidence: 'high' }, { index: 99, category: 'Food', confidence: 'high' },
    ] });
    const suggestions = await send({ consent: true, task: 'categorise', transactions: [{ index: 3, description: 'Shop' }, { index: 4, description: 'Other shop' }], categories: ['Food'] });
    assert.deepEqual((await suggestions.json()).suggestions, [{ index: 3, category: 'Food', confidence: 'high' }]);
    assert.equal((await send({ consent: true, task: 'categorise', transactions: [], categories: ['Food'] })).status, 400);
    providerText = 'A review using supplied figures.';
    assert.equal((await send({ ...payload, task: 'review', previousSnapshot: { ...payload.snapshot, month: '2026-10' } })).status, 200);
    for (let request = 3; request < 20; request++) assert.equal((await send()).status, 200);
    assert.equal((await send()).status, 429);
    assert.equal(calls, 20);
    await workerContext.reserveAssistantUsage(env, 'different-user');
    assert.ok([...usage.keys()].some(key => key.startsWith('different-user:')));
    assert.match(fs.readFileSync(path.join(root, 'migrations/0002_assistant_usage.sql'), 'utf8'), /PRIMARY KEY \(uid, day\)/);
    console.log('Production parsing, onboarding, passwords and AI authentication, consent, quotas and suggestion validation passed.');
  }
  checkAssistantProtection().then(() => {
    if (process.argv.includes('--improvements-only')) process.exit(0);
  }).catch(error => { console.error(error); process.exitCode = 1; });
}
if (!process.argv.includes('--improvements-only')) runAppChecks();
function runAppChecks() {
if (process.argv.includes('--tutorial-only')) {
  console.log('Production script parsing and first-use, dismissal, replay and tutorial route checks passed.');
  process.exit(0);
}
acorn.parse(serviceWorkerSource, { ecmaVersion: 'latest' });
const passkeyWorkerSource = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
acorn.parse(passkeyWorkerSource, { ecmaVersion: 'latest', sourceType: 'module' });
const passkeyMigration = fs.readFileSync(path.join(root, 'migrations/0001_passkeys.sql'), 'utf8');
assert.match(passkeyWorkerSource, /securetoken\.google\.com\/\$\{env\.FIREBASE_PROJECT_ID\}/);
assert.match(passkeyWorkerSource, /DELETE FROM passkey_challenges WHERE challenge_id = \? AND purpose = \? AND expires_at > \? RETURNING/);
assert.match(passkeyWorkerSource, /requireUserVerification: true/);
assert.match(passkeyWorkerSource, /\/passkeys\/register\/options/);
assert.match(passkeyWorkerSource, /\/passkeys\/auth\/verify/);
assert.match(passkeyWorkerSource, /private_key_id/);
assert.match(passkeyMigration, /CREATE TABLE passkeys/);
assert.match(passkeyMigration, /CREATE TABLE passkey_challenges/);
assert.match(html, /PASSKEY_WORKER_URL/);
assert.match(html, /wr_passkey_lock_pending/);
assert.match(html, /auth-passkey-btn/);
assert.match(functions.get('ensureInit'), /setPersistence\(auth, authModule\.browserLocalPersistence\)/);
assert.match(functions.get('signOutUser'), /await authApi\.signOut\(auth\)/);
async function checkLogoutIsolation() {
  const events = [];
  const logoutContext = {
    ensureInit: async () => {}, auth: {}, db: {},
    WR: { notifications: { removePushOnSignOut: async () => { events.push('remove-push'); } } },
    authApi: { signOut: async () => { events.push('sign-out'); } },
    firestoreApi: {
      terminate: async () => { events.push('terminate'); },
      clearIndexedDbPersistence: async () => { events.push('clear-cache'); },
    },
    window: { location: { reload: () => { events.push('reload'); } } },
    console: { warn: () => {} },
  };
  const logout = vm.runInNewContext(`(${functions.get('signOutUser')})`, logoutContext);
  await logout();
  assert.deepEqual(events, ['remove-push', 'sign-out', 'terminate', 'clear-cache', 'reload']);
  events.length = 0;
  logoutContext.authApi.signOut = async () => { throw new Error('Sign-out failed'); };
  await assert.rejects(logout, /Sign-out failed/);
  assert.deepEqual(events, ['remove-push'], 'Failed sign-out must not falsely reload or clear the active session');
  console.log('Persistent login and explicit logout/cache-isolation regressions passed.');
}
checkLogoutIsolation().catch(error => { console.error(error); process.exitCode = 1; });
assert.ok(html.indexOf('id="auth-passkey-btn"') < html.indexOf('id="auth-google-btn"'), 'Passkey sign-in must appear before Apple, Google, and email/password recovery.');
assert.match(html, /id="auth-apple-btn"[^>]*>[\s\S]*?Continue with Apple/, 'Login must offer Apple sign-in.');
assert.match(html, /WR\.account\.appleSignInAvailable\(\)\s*\?/, 'Apple sign-in must stay hidden until configured.');
assert.match(html, /async function signInWithApple\(\)[\s\S]*?new authApi\.OAuthProvider\('apple\.com'\)/, 'Apple sign-in must use Firebase OAuthProvider.');
assert.match(functions.get('deleteAccount'), /providers\.includes\('apple\.com'\)[\s\S]*?reauthenticateWithPopup/, 'Apple accounts must reauthenticate before deletion.');
async function checkAppleSignIn() {
  const events = [];
  const user = { uid: 'apple-user' };
  const appleContext = {
    APPLE_SIGN_IN_ENABLED: false,
    auth: {},
    authApi: {
      OAuthProvider: class {
        constructor(providerId) { this.providerId = providerId; }
        addScope(scope) { events.push(['scope', scope]); }
      },
      signInWithPopup: async (_auth, provider) => {
        events.push(['popup', provider.providerId]);
        return { user };
      },
    },
    ensureInit: async () => {},
    clearPasskeyLockPending: () => events.push(['clear-lock']),
    loadProfile: async () => events.push(['load-profile']),
    cachedUsername: 'apple-member',
    WR: { ui: { notify: message => events.push(['notify', message]) } },
  };
  vm.createContext(appleContext);
  vm.runInContext(functions.get('appleSignInAvailable'), appleContext);
  assert.equal(appleContext.appleSignInAvailable(), false);
  vm.runInContext(functions.get('signInWithApple'), appleContext);
  await assert.rejects(() => appleContext.signInWithApple(), /not configured/);
  appleContext.APPLE_SIGN_IN_ENABLED = true;
  assert.equal(appleContext.appleSignInAvailable(), true);
  assert.equal(await appleContext.signInWithApple(), user);
  assert.deepEqual(events, [['scope', 'email'], ['scope', 'name'], ['popup', 'apple.com'], ['clear-lock'], ['load-profile']]);
  console.log('Apple sign-in requests email and name and completes Firebase profile initialization.');
}
checkAppleSignIn().catch(error => { console.error(error); process.exitCode = 1; });
assert.match(html, /id="auth-form"/);
assert.doesNotMatch(html, /id="auth-username-input"/, 'Signup must not require a username.');
const emailInputMarkup = html.match(/<input\b[^>]*id="auth-email-input"[^>]*>/)?.[0];
assert.ok(emailInputMarkup, 'Signup must include an email input.');
assert.doesNotMatch(emailInputMarkup, /\btype="email"/, 'Email validation must use custom checks instead of native email validation.');
const authFormMarkup = html.match(/<form id="auth-form"[\s\S]*?<\/form>/)?.[0];
assert.ok(authFormMarkup, 'Auth form markup must be present.');
assert.doesNotMatch(authFormMarkup, /reportValidity\(\)/, 'Auth form validation must use custom messages instead of native reportValidity prompts.');
assert.doesNotMatch(authFormMarkup, /pattern="\(\?=\.\*\[a-z\]\)\(\?=\.\*\[0-9\]\)\.\{8,\}"/, 'Password guidance must not rely on native HTML pattern validation.');
assert.match(functions.get('signUp'), /async function signUp\(email, password\)/, 'Signup must accept just an email and password.');
assert.match(functions.get('signUp'), /defaultUsernameFor\(createdUser\.uid\)/, 'Signup must assign an automatic username.');
assert.match(functions.get('renderSettings'), /id="username-form"/, 'Settings must let users change their username.');
assert.doesNotMatch(functions.get('renderSettings'), /id="display-name-form"/, 'Settings must not show a second name field.');
assert.match(functions.get('renderSettings'), /WR\.account\.updateUsername\(form\.elements\.username\.value\)/);
const defaultUsernameContext = {};
vm.runInNewContext(functions.get('defaultUsernameFor'), defaultUsernameContext);
assert.match(defaultUsernameContext.defaultUsernameFor('AbCdEfGhIjKlMnOpQrStUvWxYz12345'), /^member[a-z0-9]{10}$/);
assert.ok(defaultUsernameContext.defaultUsernameFor('AbCdEfGhIjKlMnOpQrStUvWxYz12345').length <= 20);
assert.throws(() => defaultUsernameContext.defaultUsernameFor('ab'), /valid account ID/);
async function checkEmailPasswordSignupDefaultsUsername() {
  const claims = [];
  const user = { uid: 'AbCdEfGhIjKlMnOpQrStUvWxYz12345', email: 'new-user@example.test' };
  const signupContext = {
    auth: {},
    authApi: {
      validatePassword: async () => ({ isValid: true }),
      createUserWithEmailAndPassword: async (_auth, email, password) => {
        assert.equal(email, user.email);
        assert.equal(password, 'abc12345');
        return { user };
      },
    },
    ensureInit: async () => {},
    claimUsername: async (...args) => { claims.push(args); },
    clearPasskeyLockPending() {},
    onChangeCallback: null,
    currentUser: null,
    cachedUsername: null,
    cachedEmail: null,
    preserveSignupScreen: false,
    signupInProgress: false,
  };
  vm.createContext(signupContext);
  vm.runInContext([
    functions.get('isPasswordValid'),
    functions.get('defaultUsernameFor'),
    functions.get('signUp'),
  ].join('\n'), signupContext);
  await signupContext.signUp(user.email, 'abc12345');
  assert.deepEqual(claims, [[user.uid, defaultUsernameContext.defaultUsernameFor(user.uid), user.email]]);
  assert.equal(signupContext.currentUser, user);
  assert.equal(signupContext.cachedUsername, claims[0][1]);
  assert.equal(signupContext.cachedEmail, user.email);
  console.log('Email/password signup assigns a unique default username without requiring username entry.');
}
checkEmailPasswordSignupDefaultsUsername().catch(error => { console.error(error); process.exitCode = 1; });
assert.doesNotMatch(functions.get('renderShell'), /nav-refresh-app|Refresh app &amp; clear cache/, 'Users must not see a manual cache-clear action in navigation.');
assert.match(functions.get('showUpdateBanner'), /WR\.ui\.refreshAppAndClearCache\(\)/, 'The update banner must use the cache-clearing refresh action.');
assert.match(functions.get('showUpdateBanner'), /class="update-banner-icon"/);
assert.match(functions.get('showUpdateBanner'), /class="update-banner-actions"/);
assert.match(functions.get('showUpdateBanner'), /aria-label="Dismiss update notice"/);
async function checkAppRefreshCacheScope() {
  const deleted = [];
  let reloadedUrl;
  const refreshContext = {
    URL,
    Date,
    window: {
      caches: {
        keys: async () => ['wealthroute-shell-v200', 'wealthroute-shell-v201', 'unrelated-app-cache'],
        delete: async (name) => { deleted.push(name); return true; },
      },
      location: {
        href: 'https://wealth-route.pages.dev/?month=2026-11#/dashboard',
        replace: (url) => { reloadedUrl = url; },
      },
    },
  };
  await vm.runInNewContext(`(${functions.get('clearAppShellCacheAndReload')})`, refreshContext)();
  assert.deepEqual(deleted, ['wealthroute-shell-v200', 'wealthroute-shell-v201'], 'Refresh must only remove WealthRoute app-shell caches.');
  const refreshUrl = new URL(reloadedUrl);
  assert.equal(refreshUrl.searchParams.get('month'), '2026-11', 'Refresh must preserve existing query parameters.');
  assert.ok(refreshUrl.searchParams.has('wr-refresh'), 'Refresh must bypass stale document caches.');
  assert.equal(refreshUrl.pathname, '/dashboard', 'Refresh must preserve the current clean route.');
  assert.equal(refreshUrl.hash, '', 'Refresh must remove legacy hash routes.');
  console.log('App refresh clears only WealthRoute caches and reloads the current route without stale document caching.');
}
checkAppRefreshCacheScope().catch(error => { console.error(error); process.exitCode = 1; });
async function checkServiceWorkerFallbacks() {
  const handlers = {};
  const cachedResponses = new Map();
  const cacheNames = ['wealthroute-shell-v200', 'unrelated-app-cache', 'wealthroute-shell-v201'];
  const deletedCaches = [];
  const origin = 'https://example.com';
  const workerContext = {
    URL, Response,
    self: {
      location: { origin },
      clients: { claim: async () => {} },
      addEventListener: (type, handler) => { handlers[type] = handler; },
    },
    caches: {
      match: async request => cachedResponses.get(typeof request === 'string' ? request : request.url),
      keys: async () => cacheNames,
      delete: async (name) => { deletedCaches.push(name); return true; },
    },
    fetch: async () => { throw new Error('Network unavailable'); },
  };
  vm.runInNewContext(serviceWorkerSource, workerContext);
  let activation;
  handlers.activate({ waitUntil: promise => { activation = promise; } });
  await activation;
  assert.deepEqual(deletedCaches, ['wealthroute-shell-v200', 'wealthroute-shell-v201'], 'Activation must remove old WealthRoute caches and preserve caches belonging to other apps on the same origin.');
  const shell = new Response('<html>App shell</html>', { headers: { 'Content-Type': 'text/html' } });
  cachedResponses.set('./index.html', shell);
  function dispatch(url, mode, destination) {
    let response;
    handlers.fetch({ request: { url, method: 'GET', mode, destination }, respondWith: value => { response = value; } });
    return response;
  }
  assert.equal(dispatch('https://www.gstatic.com/firebasejs/13.0.0/firebase-app.js', 'cors', 'script'), undefined, 'External modules must bypass the app-shell worker');
  assert.equal((await dispatch(`${origin}/vendor/missing.js`, 'cors', 'script')).type, 'error', 'Failed scripts must never receive HTML');
  assert.equal(await dispatch(`${origin}/wealth-route/`, 'navigate', 'document'), shell, 'Offline navigations should still receive the app shell');
  cachedResponses.delete('./index.html');
  cachedResponses.set('./', shell);
  assert.equal(await dispatch(`${origin}/wealth-route/`, 'navigate', 'document'), shell, 'Navigation fallback must await the index lookup before trying the root');
  const script = new Response('window.cached = true;', { headers: { 'Content-Type': 'text/javascript' } });
  cachedResponses.set(`${origin}/vendor/cached.js`, script);
  assert.equal(await dispatch(`${origin}/vendor/cached.js`, 'cors', 'script'), script, 'Cached local scripts must remain available offline');
  cachedResponses.clear();
  assert.equal((await dispatch(`${origin}/wealth-route/`, 'navigate', 'document')).type, 'error');
  console.log('Service-worker script MIME safety and offline navigation checks passed.');
}
checkServiceWorkerFallbacks().catch(error => { console.error(error); process.exitCode = 1; });
assert.ok(!/<(?:input|select|textarea)\b[^>]*\bname="(?:name|target)"/i.test(html), 'Form field names must survive DOM-clobbering sanitization');
for (const match of fs.readFileSync(path.join(root, 'tests.html'), 'utf8').matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
  acorn.parse(match[1], { ecmaVersion: 'latest' });
}

const names = ['visibilityIcon', 'bindPasswordVisibility', 'bindFinancialVisibility', 'escapeText', 'assertActiveView', 'authErrorMessage', 'monthlyMinPayment', 'debtValueInCurrency', 'calculateTotalDebt', 'calculateTotalMinPayments', 'calculateMonthDebtPayments', 'calculateDebtToIncomeRatio', 'calculateWeightedAverageInterestRate', 'calculateLiquidAssets', 'convertCurrency', 'calculateWealth', 'calculateNetWorth', 'calculateTotalInvestments', 'sumInBaseCurrency', 'sumActualByType', 'calculateCashFlowSummary', 'calculateMoneyOwed', 'trackedPaymentForMonth', 'updateDebtPaidOffDate', 'setDebtPaymentStatus', 'parseAmount', 'normalizeTransactionImportDate', 'transactionImportDuplicateKey', 'prepareTransactionImportRows', 'findRecurringSpendPatterns', 'summarizeTransactionPeriod'];
const context = { WR: { financial: {} } };
vm.createContext(context);
vm.runInContext(functions.get('calculateEmergencyBorrowing'), context);
context.WR.financial.calculateEmergencyBorrowing = context.calculateEmergencyBorrowing;
vm.runInContext(functions.get('calculateEmergencyAccountSummary'), context);
context.WR.financial.calculateEmergencyAccountSummary = context.calculateEmergencyAccountSummary;
vm.runInContext(names.filter(name => functions.has(name)).map(name => functions.get(name)).join('\n'), context);
context.WR.financial.convertCurrency = context.convertCurrency;
function checkDebtTracker() {
  const trackerContext = {
    WR: { ui: { escapeText: context.escapeText, fmt: amount => Number(amount).toFixed(2), yearsAroundCurrent: () => [2025, 2026, 2027] } },
    MONTH_ABBR: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    trackedPaymentForMonth: () => 100,
  };
  const render = vm.runInNewContext(`(${functions.get('computeDebtCalendarHtml')})`, trackerContext);
  const profile = { baseCurrency: 'ZAR' };
  const active = { id: 'active', name: 'Outstanding loan', currentBalance: 500 };
  const settled = [
    { id: 'settled', name: 'Settled loan', currentBalance: 0, paidOffDate: '2026-10-01' },
    { id: 'threshold', name: 'Settled rounding remainder', currentBalance: 0.01 },
    { id: 'credit', name: 'Overpaid loan', currentBalance: -10 },
  ];
  const payments = [{ debtId: 'active', month: '2026-01', amount: 100 }, ...settled.map(debt => ({ debtId: debt.id, month: '2026-10', amount: 100 }))];
  for (const year of [2025, 2026, 2027]) {
    const markup = render([active, ...settled], payments, profile, year);
    assert.ok(markup.includes('Outstanding loan'));
    settled.forEach(debt => assert.ok(!markup.includes(debt.name), 'Paid-off debts must stay hidden even with payment history'));
    assert.equal((markup.match(/class="debt-calendar-card"/g) || []).length, 1);
    assert.equal(render(settled, payments, profile, year), '');
  }
  assert.ok(render([active], payments, profile, 2026).includes('month-btn paid'));
  assert.ok(render([{ ...settled[0], currentBalance: 0.02 }], payments, profile, 2026).includes('Settled loan'));
  assert.equal(payments.length, 4);
  assert.equal(settled[0].paidOffDate, '2026-10-01');
  console.log('Monthly tracker excludes paid-off debts despite payment history, keeps active debts and retains all records.');
}
checkDebtTracker();
vm.runInContext([functions.get('isPasskeyPromptCancellation'), functions.get('passkeyErrorMessage')].join('\n'), context);
assert.equal(context.isPasskeyPromptCancellation({ name: 'NotAllowedError' }), true);
assert.equal(context.isPasskeyPromptCancellation({ name: 'AbortError' }), true);
assert.equal(context.isPasskeyPromptCancellation({ message: 'The operation either timed out or was not allowed.' }), true);
assert.equal(context.isPasskeyPromptCancellation({ message: 'The request is not allowed by the user agent or the platform in the current context, possibly because the user denied permission.' }), true);
assert.equal(context.isPasskeyPromptCancellation({ name: 'NetworkError', message: 'Worker unavailable' }), false);
assert.equal(context.passkeyErrorMessage({ name: 'NotAllowedError' }), 'Passkey sign-in was canceled. Try again or choose another sign-in method.');
assert.equal(context.passkeyErrorMessage({ name: 'AbortError' }, 'registration'), 'No problem. No passkey was added; you can try again.');
assert.equal(context.passkeyErrorMessage({ message: 'Worker unavailable' }), 'Worker unavailable');
assert.match(context.passkeyErrorMessage({ name: 'TypeError', message: 'Type error' }, 'registration'), /screen lock and a passkey provider/);
assert.match(context.passkeyErrorMessage({ name: 'NotSupportedError' }), /Apple, Google, or email/);
assert.match(context.passkeyErrorMessage({ name: 'InvalidStateError' }, 'registration'), /existing passkey/);
assert.match(context.passkeyErrorMessage({ name: 'SecurityError' }), /secure WealthRoute/);
const passkeyDeviceContext = { window: { isSecureContext: true, PublicKeyCredential: function () {} }, navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X)', credentials: { create() {}, get() {} } }, getPasskeyWorkerUrl: () => 'https://passkeys.example.com' };
vm.createContext(passkeyDeviceContext);
vm.runInContext(['passkeyDeviceMessage', 'passkeysAvailable'].map(name => functions.get(name)).join('\n'), passkeyDeviceContext);
assert.equal(passkeyDeviceContext.passkeysAvailable(), false);
assert.match(passkeyDeviceContext.passkeyDeviceMessage(), /iOS 16/);
passkeyDeviceContext.navigator.userAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
assert.equal(passkeyDeviceContext.passkeysAvailable(), true);
passkeyDeviceContext.navigator.userAgent = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36';
assert.equal(passkeyDeviceContext.passkeysAvailable(), true);
passkeyDeviceContext.window.isSecureContext = false;
assert.equal(passkeyDeviceContext.passkeysAvailable(), false);
assert.match(passkeyDeviceContext.passkeyDeviceMessage(), /HTTPS/);
passkeyDeviceContext.window.isSecureContext = true;
passkeyDeviceContext.navigator.credentials.create = undefined;
assert.equal(passkeyDeviceContext.passkeysAvailable(), false);
async function checkPasskeyDeviceCompatibility() {
  const calls = [];
  let autoLock = false;
  const bytes = Uint8Array.from([1, 2, 3]).buffer;
  const client = {
    window: { isSecureContext: true, PublicKeyCredential: function () {} },
    navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X)', credentials: { create: async () => { throw new Error('Old iPhone must not reach the credential prompt'); }, get() {} } },
    getPasskeyWorkerUrl: () => 'https://passkeys.example.com',
    currentUser: { uid: 'same-account', getIdToken: async () => 'fixture-id-token' },
    setPasskeyLockEnabled: value => { autoLock = value; },
    localStorage: { getItem: () => '1' },
    atob: value => Buffer.from(value, 'base64').toString('binary'),
    btoa: value => Buffer.from(value, 'binary').toString('base64'),
    passkeyApi: async (path, request) => {
      calls.push({ path, request });
      if (path.endsWith('/register/options')) return { challengeId: 'registration-fixture', options: { challenge: 'AQID', user: { id: 'AQID', name: 'same-account' }, authenticatorSelection: { residentKey: 'required', userVerification: 'required' }, excludeCredentials: [{ type: 'public-key', id: 'AQID', transports: ['internal', 'hybrid'] }] } };
      if (path.endsWith('/auth/options')) return { challengeId: 'authentication-fixture', options: { challenge: 'AQID', userVerification: 'required' } };
      if (path.endsWith('/auth/verify')) return { customToken: 'fixture-custom-token' };
      return { passkeys: [{ credential_id: 'other-phone-passkey' }] };
    },
    ensureInit: async () => {}, auth: {},
    authApi: { signInWithCustomToken: async (_auth, token) => { assert.equal(token, 'fixture-custom-token'); return { user: { uid: 'same-account', email: 'fixture@example.test', getIdToken: async () => 'fixture-id-token' } }; } },
    clearPasskeyLockPending() {}, loadProfile: async () => {},
  };
  vm.createContext(client);
  vm.runInContext(['passkeyDeviceMessage', 'passkeysAvailable', 'passkeyManagementAvailable', 'passkeyLockEnabled', 'decodeBase64Url', 'encodeBase64Url', 'creationOptions', 'requestOptions', 'serializeCredential', 'registerPasskey', 'signInWithPasskey', 'listPasskeys', 'removePasskey'].map(name => functions.get(name)).join('\n'), client);
  await assert.rejects(() => client.registerPasskey(), /iOS 16/);
  await assert.rejects(() => client.signInWithPasskey(), /iOS 16/);
  assert.equal(calls.length, 0);
  assert.equal(client.passkeyLockEnabled('same-account'), false);
  assert.equal((await client.listPasskeys())[0].credential_id, 'other-phone-passkey');
  await client.removePasskey('other-phone-passkey');
  assert.equal(calls.at(-1).request.method, 'DELETE');
  client.navigator.userAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Version/15.6 Mobile/15E148 Safari/604.1';
  client.navigator.maxTouchPoints = 5;
  assert.equal(client.passkeysAvailable(), false);
  client.navigator.userAgent = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/130.0.0.0 Mobile Safari/537.36';
  client.navigator.credentials.create = async ({ publicKey }) => {
    assert.deepEqual([...publicKey.challenge], [1, 2, 3]);
    assert.deepEqual([...publicKey.user.id], [1, 2, 3]);
    assert.equal(publicKey.authenticatorSelection.residentKey, 'required');
    assert.equal(publicKey.authenticatorSelection.userVerification, 'required');
    assert.equal(publicKey.authenticatorSelection.authenticatorAttachment, undefined);
    assert.deepEqual([...publicKey.excludeCredentials[0].id], [1, 2, 3]);
    return { id: 'new-phone-passkey', rawId: bytes, type: 'public-key', authenticatorAttachment: 'platform', getClientExtensionResults: () => ({}), response: { clientDataJSON: bytes, attestationObject: bytes, getTransports: () => ['internal', 'hybrid'] } };
  };
  await client.registerPasskey();
  assert.equal(autoLock, true);
  assert.equal(calls.at(-1).request.body.credential.response.attestationObject, 'AQID');
  assert.deepEqual(calls.at(-1).request.body.credential.response.transports, ['internal', 'hybrid']);
  client.navigator.credentials.get = async ({ publicKey }) => {
    assert.deepEqual([...publicKey.challenge], [1, 2, 3]);
    assert.equal(publicKey.userVerification, 'required');
    return { id: 'new-phone-passkey', rawId: bytes, type: 'public-key', getClientExtensionResults: () => ({}), response: { clientDataJSON: bytes, authenticatorData: bytes, signature: bytes, userHandle: bytes } };
  };
  assert.equal((await client.signInWithPasskey()).uid, 'same-account');
  assert.equal(calls.at(-1).request.body.credential.response.signature, 'AQID');
  client.navigator.userAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
  await client.registerPasskey();
  assert.equal(client.passkeysAvailable(), true);
  const requestCount = calls.length;
  autoLock = false;
  client.navigator.credentials.create = async () => { const error = new Error('Type error'); error.name = 'TypeError'; throw error; };
  await assert.rejects(() => client.registerPasskey(), /Type error/);
  assert.equal(calls.length, requestCount + 1);
  assert.equal(autoLock, false);
  const network = { getPasskeyWorkerUrl: client.getPasskeyWorkerUrl, fetch: async () => { throw new TypeError('Type error'); } };
  vm.createContext(network);
  vm.runInContext(functions.get('passkeyApi'), network);
  await assert.rejects(() => network.passkeyApi('/passkeys'), /Cannot reach the passkey service/);
  console.log('iOS 15 fallback, account-wide passkey management, modern iPhone/Android credential flows and network errors passed.');
}
checkPasskeyDeviceCompatibility().catch(error => { console.error(error); process.exitCode = 1; });
const importContext = { WR: { excel: { parseAmount: context.parseAmount } } };
vm.createContext(importContext);
vm.runInContext(['normalizeTransactionImportDate', 'transactionImportDuplicateKey', 'prepareTransactionImportRows', 'findRecurringSpendPatterns'].map(name => functions.get(name)).join('\n'), importContext);
assert.equal(importContext.normalizeTransactionImportDate('31/01/2026', 'dmy'), '2026-01-31');
assert.equal(importContext.normalizeTransactionImportDate('04/05/2026', 'dmy'), '2026-05-04');
assert.equal(importContext.normalizeTransactionImportDate('04/05/2026', 'mdy'), '2026-04-05');
assert.equal(importContext.normalizeTransactionImportDate('31/02/2026', 'dmy'), '');
const importRows = importContext.prepareTransactionImportRows([
  { Date: '2026-01-02', Description: 'Coffee Shop', Amount: '(18.50)', Category: 'Food', Type: 'Card purchase' },
  { Date: '2026-01-03', Description: 'Transfer to savings', Amount: '(200)', Category: '', Type: 'Transfer' },
  { Date: '2026-01-04', Description: 'Coffee Shop', Amount: '(12)', Category: 'Food', Type: 'Card purchase' },
  { Date: '2026-01-05', Description: 'Salary deposit', Amount: '1500', Category: 'Income', Type: 'Deposit' },
], { date: 'Date', description: 'Description', amount: 'Amount', category: 'Category', type: 'Type' }, { dateFormat: 'dmy', spendSign: 'negative' }, [
  { date: '2026-01-02', description: 'coffee shop', amount: 18.5 },
]);
assert.equal(importRows[0].duplicate, true);
assert.equal(importRows[0].include, false);
assert.equal(importRows[1].possibleTransfer, true);
assert.equal(importRows[1].include, false);
assert.equal(importRows[2].amount, 12);
assert.equal(importRows[2].include, true);
assert.equal(importRows[3].notSpend, true);
assert.equal(importRows[3].problems.length, 0);
assert.equal(importRows[3].include, false);
const recurringTransactions = [
  { date: '2026-03-05', description: 'Music Plan', category: 'Subscriptions', amount: 99, kind: 'spend' },
  { date: '2026-04-05', description: 'Music Plan', category: 'Subscriptions', amount: 101, kind: 'spend' },
  { date: '2026-05-05', description: 'Music Plan', category: 'Subscriptions', amount: 100, kind: 'spend' },
  { date: '2026-06-05', description: 'Music Plan', category: 'Subscriptions', amount: 100, kind: 'spend' },
  { date: '2026-06-10', description: 'One-off', category: 'Food', amount: 500, kind: 'spend' },
  { date: '2026-06-12', description: 'Transfer', category: 'Transfer', amount: 100, kind: 'add' },
];
const recurringPatterns = importContext.findRecurringSpendPatterns(recurringTransactions, '2026-06');
assert.equal(recurringPatterns.length, 1);
assert.equal(recurringPatterns[0].description, 'Music Plan');
assert.equal(recurringPatterns[0].occurrences, 4);
assert.equal(recurringPatterns[0].averageAmount, 100);
const periodSummary = context.summarizeTransactionPeriod([
  { date: '2026-06-01', kind: 'spend', amount: 25, category: 'Food' },
  { date: '2026-06-02', kind: 'spend', amount: 50, category: '' },
  { date: '2026-05-31', kind: 'spend', amount: 999, category: 'Food' },
  { date: '2026-06-03', kind: 'add', amount: 500, category: 'Income' },
], '2026-06-01', '2026-07-01');
assert.equal(periodSummary.count, 2);
assert.equal(periodSummary.spent, 75);
assert.equal(periodSummary.topCategory.name, 'Uncategorised');
assert.equal(periodSummary.topCategory.amount, 50);
assert.equal(context.escapeText('<img onerror="test">'), '&lt;img onerror=&quot;test&quot;&gt;');
assert.match(context.authErrorMessage({ code: 'auth/unauthorized-domain' }, true), /authorized/i);
assert.match(context.authErrorMessage({ code: 'auth/new-code' }, true), /auth\/new-code/);
assert.throws(() => context.assertActiveView({ closest: () => ({ isConnected: false }) }), { name: 'AbortError' });
assert.doesNotThrow(() => context.assertActiveView({ closest: () => ({ isConnected: true }) }));
assert.equal(context.calculateMoneyOwed({ amount: 1000, interestRatePct: 10, repayments: [{ amount: 250 }] }).remaining, 850);
assert.equal(context.calculateMoneyOwed({ amount: 0.3, repayments: [{ amount: 0.1 }, { amount: 0.2 }] }).remaining, 0);
const cashflow = context.calculateCashFlowSummary([{ type: 'income', actualAmount: 10000 }, { type: 'fixed', actualAmount: 3000 }, { type: 'variable', actualAmount: 1500 }], 500);
assert.equal(cashflow.income - cashflow.totalExpenses, 5500);
assert.equal(cashflow.availableSurplus, 5000);
assert.equal(cashflow.monthlySurplus, 5500);
vm.runInContext(functions.get('calculateBudgetSpending'), context);
assert.equal(context.calculateBudgetSpending(1000, 1250).percentage, 125);
assert.equal(context.calculateBudgetSpending(1000, 1250).barPercentage, 100);
assert.equal(context.calculateBudgetSpending(1000, 1250).overBudget, 250);
assert.equal(context.calculateBudgetSpending(1000, 500).percentage, 50);
assert.equal(context.calculateBudgetSpending(0, 250).percentage, null);
assert.equal(context.calculateBudgetSpending(0, 250).overBudget, 250);
assert.equal(context.calculateBudgetSpending(1000, -100).percentage, 0);
assert.equal(context.calculateBudgetSpending(-500, 100).overBudget, 600);
assert.equal(context.calculateBudgetSpending(-500, 0).overBudget, 500);
assert.equal(context.calculateBudgetSpending(-500, 0).barPercentage, 100);
const rates = [{ fromCurrency: 'USD', toCurrency: 'ZAR', rate: 20, date: '2026-10-06' }];
const debts = [{ currency: 'USD', currentBalance: 2000, minPayment: 100 }, { currency: 'ZAR', currentBalance: 0, minPayment: 500 }];
assert.equal(context.calculateTotalMinPayments(debts, rates, 'ZAR'), 2000);
assert.equal(context.calculateTotalDebt(debts, rates, 'ZAR'), 40000);
assert.equal(context.calculateDebtToIncomeRatio(debts, 30000, rates, 'ZAR'), 2000 / 30000);
assert.equal(context.calculateTotalMinPayments(debts, [], 'ZAR'), 0);
// Regression: marking the final payment paid zeroes the balance. That month's
// budget must keep reserving the payment instead of jumping back up.
const clearedDebt = { id: 'd1', currency: 'ZAR', currentBalance: 0, minPayment: 500, paymentFrequency: 'monthly' };
const openDebt = { id: 'd2', currency: 'ZAR', currentBalance: 900, minPayment: 300, paymentFrequency: 'monthly' };
const ledger = [{ debtId: 'd1', month: '2026-10', amount: 500 }];
assert.equal(context.calculateMonthDebtPayments([clearedDebt, openDebt], ledger, '2026-10', [], 'ZAR'), 800, 'cleared debt still counts in the month it was paid');
assert.equal(context.calculateMonthDebtPayments([clearedDebt, openDebt], ledger, '2026-11', [], 'ZAR'), 300, 'cleared debt stops counting after the month it was paid');
assert.equal(context.calculateMonthDebtPayments([clearedDebt, openDebt], [], '2026-10', [], 'ZAR'), 300, 'cleared debt with no payment that month does not count');
assert.equal(context.calculateMonthDebtPayments([openDebt], ledger, '2026-10', [], 'ZAR'), 300, 'open debt is unaffected by other debts payments');
assert.equal(context.calculateMonthDebtPayments([clearedDebt], undefined, '2026-10', [], 'ZAR'), 0, 'missing ledger is tolerated');
const investments = [{ name: 'Local', currentValue: 500, currency: 'ZAR' }, { name: 'Foreign', currentValue: 100, currency: 'USD' }];
assert.equal(context.calculateTotalInvestments(investments, rates, 'ZAR'), 2500);
assert.equal(context.calculateTotalInvestments([], rates, 'ZAR'), 0);
assert.equal(context.calculateTotalInvestments(investments, [], 'ZAR'), 500);
assert.ok(functions.get('buildSnapshot').includes('annualSummary.totalInvested = F.calculateTotalInvestments(investments, exchangeRates, profile.baseCurrency)'));
const wealthItems = [{ name: 'Home', currentValue: 10000, currency: 'ZAR' }, ...investments];
assert.equal(context.sumInBaseCurrency(wealthItems, 'currentValue', rates, 'ZAR').total, 12500);
assert.equal(context.sumInBaseCurrency([], 'currentValue', rates, 'ZAR').total, 0);
assert.equal(context.sumInBaseCurrency(wealthItems, 'currentValue', [], 'ZAR').total, 10500);
assert.equal(context.convertCurrency(100, 'EUR', 'ZAR', []).value, 0);
assert.equal(context.convertCurrency(100, 'EUR', 'ZAR', []).converted, false);
assert.equal(context.convertCurrency('100', ' zar ', 'ZAR', []).value, 100);
assert.equal(context.convertCurrency(100, 'USD', 'ZAR', [{ fromCurrency: 'ZAR', toCurrency: 'USD', rate: 0.05 }]).value, 2000);
for (const rate of [0, -2, Infinity, NaN]) {
  assert.equal(context.convertCurrency(100, 'USD', 'ZAR', [{ fromCurrency: 'USD', toCurrency: 'ZAR', rate }]).converted, false);
}
assert.equal(context.convertCurrency(1e308, 'USD', 'ZAR', rates).converted, false);
assert.equal(context.calculateNetWorth(wealthItems, [], [{ currency: 'EUR', currentBalance: 500 }], [], 'ZAR').netWorth, 10500);
const savingsBalances = [{ currentAmount: 179.23 }, { currentAmount: 999, archived: true }];
const emergencyBalances = [{ amount: 300 }, { amount: -58.47 }, { amount: -80, returned: true }];
const completeWorth = context.calculateNetWorth([{ currentValue: 144.97, currency: 'ZAR' }], [], [{ currentBalance: 7041 }], [], 'ZAR', savingsBalances, emergencyBalances);
assert.ok(Math.abs(completeWorth.totalAssets - 565.73) < 0.000001);
assert.ok(Math.abs(completeWorth.netWorth - (-6475.27)) < 0.000001);
assert.equal(completeWorth.wealth.savingsTotal, 179.23);
assert.equal(completeWorth.wealth.emergencyFundTotal, 241.53);
assert.equal(context.calculateWealth([{ currentValue: 179.23, wealthSource: 'savings' }, { currentValue: 241.53, wealthSource: 'emergency' }], [], savingsBalances, emergencyBalances, [], 'ZAR').assetsTotal, 0);
assert.equal(context.calculateWealth([], [], [{ currentAmount: 10, currency: 'USD' }], [{ amount: 5, currency: 'USD' }], rates, 'ZAR').totalWealth, 300);
assert.equal(context.calculateWealth([], [], [{ currentAmount: 10, currency: 'EUR' }], [], [], 'ZAR').unconvertedItems.length, 1);
assert.equal(context.calculateWealth([], [], [{ currentAmount: -10 }], [{ amount: -5 }], [], 'ZAR').totalWealth, -15);
assert.equal(context.calculateWealth([], [], [], [], [], 'ZAR').totalWealth, 0);
vm.runInContext(functions.get('calculateReserveBorrowing'), context);
const reserveLoans = [
  { borrowings: [{ amount: 200.3, repayments: [{ amount: 50.1 }] }, { amount: 100, repayments: [{ amount: 100 }] }] },
  { archived: true, borrowings: [{ amount: 10, repayments: [] }] },
];
const reserveEmergency = [{ amount: 1000 }, { amount: -50.25 }, { amount: -80, returned: true }, { amount: -100, transferId: 'transfer' }];
const reserveBorrowing = context.calculateReserveBorrowing(reserveLoans, reserveEmergency, [], 'ZAR');
assert.equal(reserveBorrowing.savings, 160.2);
assert.equal(reserveBorrowing.emergency, 50.25);
assert.equal(reserveBorrowing.total, 210.45);
assert.equal(context.calculateReserveBorrowing([], [], [], 'ZAR').total, 0);
const partialEmergency = { amount: -200.3, repayments: [{ amount: 50.1, date: '2026-10-10' }] };
const accountEntries = [
  { account: 'fnb', amount: 551 }, { account: 'fnb', amount: -100 }, { account: 'moneyclub', amount: -140.53 },
];
const fnbSummary = context.calculateEmergencyAccountSummary(accountEntries, 'fnb', 'moneyclub');
assert.equal(fnbSummary.total, 451);
assert.equal(fnbSummary.outstanding, 100);
const correctedAccountEntries = [...accountEntries,
  { account: 'fnb', amount: -450, balanceAdjustment: true },
  { account: 'moneyclub', amount: 140.53, balanceAdjustment: true },
];
assert.equal(context.calculateEmergencyAccountSummary(correctedAccountEntries, 'fnb', 'moneyclub').total, 1);
assert.equal(context.calculateEmergencyAccountSummary(correctedAccountEntries, 'moneyclub', 'moneyclub').total, 0);
assert.equal(context.calculateEmergencyBorrowing(correctedAccountEntries[3]).remaining, 0);
assert.equal(context.calculateReserveBorrowing([], correctedAccountEntries, [], 'ZAR').emergency, 240.53);
assert.equal(Math.round(context.calculateWealth([], [], [], correctedAccountEntries, [], 'ZAR').emergencyFundTotal * 100), 100);
assert.equal(context.calculateEmergencyAccountSummary(accountEntries, 'moneyclub', 'moneyclub').total, -140.53);
assert.equal(context.calculateEmergencyAccountSummary([{ account: 'fnb', ...partialEmergency }, { account: 'fnb', amount: 500 }], 'fnb', 'moneyclub').total, 349.8);
assert.equal(context.calculateEmergencyAccountSummary([{ account: 'fnb', amount: -100, returned: true }], 'fnb', 'moneyclub').total, 0);
assert.equal(context.calculateEmergencyAccountSummary([{ account: 'fnb', amount: -100, transferId: 'move' }], 'fnb', 'moneyclub').outstanding, 0);
assert.equal(context.calculateEmergencyBorrowing(partialEmergency).remaining, 150.2);
assert.equal(context.calculateReserveBorrowing([], [partialEmergency], [], 'ZAR').emergency, 150.2);
assert.equal(Math.round(context.calculateWealth([], [], [], [{ amount: 500 }, partialEmergency], [], 'ZAR').emergencyFundTotal * 100), 34980);
assert.equal(context.calculateEmergencyBorrowing({ ...partialEmergency, returned: true }).remaining, 0);
assert.equal(context.calculateEmergencyBorrowing({ amount: -0.3, repayments: [{ amount: 0.1 }, { amount: 0.2 }] }).remaining, 0);
assert.equal(context.calculateEmergencyBorrowing({ ...partialEmergency, transferId: 'transfer' }).repaid, 0);
assert.equal(context.calculateReserveBorrowing([{ currency: 'USD', borrowings: [{ amount: 10 }] }], [{ currency: 'USD', amount: -5 }], rates, 'ZAR').total, 300);
assert.equal(context.calculateReserveBorrowing([{ borrowings: [{ amount: 0.3, repayments: [{ amount: 0.1 }, { amount: 0.2 }] }] }], [], [], 'ZAR').total, 0);
assert.ok(functions.get('buildSnapshot').includes('reserveBorrowing: calculateReserveBorrowing('));
assert.ok(functions.get('renderDashboard').includes('Borrowed from Reserves'));
assert.ok(functions.get('renderDashboard').includes('fmt(s.reserveBorrowing.total)'));
assert.ok(!functions.get('renderTransactions').includes('data-field="categoryId"'));
assert.ok(!functions.get('renderTransactions').includes('name="categoryId"'));
assert.ok(!functions.get('renderTransactions').includes('form.categoryId'));
assert.ok(!functions.get('renderEmergencyFund').includes('createBudgetLine'));
assert.ok(functions.get('renderAssets').includes('wealthSource: form.elements.wealthSource.value'));
assert.ok(functions.get('renderAssets').includes('data-field="wealthSource"'));
assert.ok(functions.get('ensureMonthlyNetWorthSnapshot').includes('s.activePotBalance || s.emergencyFundBalance'));
assert.ok(functions.get('buildSnapshot').includes('WR.queries.getNetWorthHistory({ fresh: !!options.freshNetWorthHistory })'));
assert.ok(functions.get('renderDashboard').includes('await renderDashboard(container, { freshNetWorthHistory: true })'));
assert.match(html, /async getNetWorthHistory\(\{ fresh = false \} = \{\}\)[\s\S]*getDocsFromServer\(ref\)/);
assert.ok(html.includes('id="ask-ai-shortcut"'));
assert.ok(html.includes('<h1>Ask AI</h1>'));
assert.ok(!html.includes('id="theme-toggle-btn"'));
assert.ok(!html.includes('Wealth Assistant'));
assert.match(html, /#nav a, #nav \.nav-action-item \{[^}]*border: 0;[^}]*\}/);
assert.doesNotMatch(html, /#nav a, #nav \.nav-action-item \{[^}]*border-bottom: 1px solid var\(--border\)/);
assert.equal(context.calculateLiquidAssets([{ currency: 'USD', currentValue: 100, liquidity: 'high' }, { currency: 'ZAR', currentValue: 500, liquidity: 'high' }], rates, 'ZAR'), 2500);
assert.equal(context.calculateLiquidAssets([{ currency: 'USD', currentValue: 100, liquidity: 'high' }], [], 'ZAR'), 0);
assert.ok(Math.abs(context.calculateWeightedAverageInterestRate([{ currency: 'USD', currentBalance: 100, interestRate: 0.1 }, { currency: 'ZAR', currentBalance: 1000, interestRate: 0.2 }], rates, 'ZAR') - 0.13333333333333333) < 1e-10);
assert.ok(functions.get('buildSnapshot').includes('annualSummary.totalWealth = netWorth.totalAssets'));
assert.ok(functions.get('buildSnapshot').includes('F.calculateNetWorth(assets, investments, debts, exchangeRates, profile.baseCurrency, savingsPots, emergencyFundContributions)'));
assert.ok(functions.get('refreshWealthSummary').includes('WR.financial.calculateWealth(assets, investments, savingsPots, emergencyFundContributions, exchangeRates, profile.baseCurrency)'));
assert.ok(!functions.get('renderDashboard').includes('${fmt(s.annualSummary.totalWealth)}</span>'));
assert.ok(!functions.get('renderDashboard').includes('${fmt(s.annualSummary.totalSavedAndInvested)}</span>'));
assert.ok(functions.get('renderDashboard').includes('>Estimated Net Worth</span>'));
assert.ok(functions.get('renderDashboard').includes('>Estimated total wealth</span>'));
assert.ok(functions.get('refreshWealthSummary').includes('>Estimated total wealth</span>'));
assert.ok(functions.get('renderDashboard').includes('aria-label="Year-to-date totals"'));
assert.ok(functions.get('renderDashboard').includes('aria-label="Year-to-date overview"'));
assert.ok(functions.get('renderDashboard').includes('class="annual-heading"'));
assert.ok(functions.get('renderDashboard').includes('class="stat annual-income"'));
assert.ok(functions.get('renderDashboard').includes('class="stat annual-debt"'));
assert.ok(!functions.get('renderDashboard').includes('aria-label="Current balances"'));
assert.ok(functions.get('renderDashboard').indexOf('class="dashboard-actions"') < functions.get('renderDashboard').indexOf('class="dashboard-card annual-card"'));
assert.ok(functions.get('renderDashboard').indexOf('class="dashboard-card bills-card"') < functions.get('renderDashboard').indexOf('class="dashboard-card annual-card"'));
assert.ok(!functions.get('renderDashboard').includes('>Total Investments</span>'));
for (const viewName of ['renderAssets', 'renderInvestments']) {
  assert.ok(functions.get(viewName).includes('WR.ui.sortRecords'), `${viewName} must use the shared table sort helper`);
  assert.ok(functions.get(viewName).includes('WR.ui.recordSortHeader'), `${viewName} must use the shared table header helper`);
  assert.ok(functions.get(viewName).includes('WR.ui.bindRecordTableControls'), `${viewName} must use the shared table controls`);
}
console.log('Production scripts, safe HTML boundaries, escaping, lending balances, and surplus checks passed.');

function checkThemePreferences() {
  function start({ dark = false, saved = null, blocked = false, legacy = false, mediaAvailable = true } = {}) {
    const attributes = {};
    const button = { setAttribute: (name, value) => { attributes[name] = value; } };
    let stored = saved;
    let onChange;
    const media = { matches: dark };
    media[legacy ? 'addListener' : 'addEventListener'] = (...args) => { onChange = args[args.length - 1]; };
    const themeContext = {
      WR: { ui: { setHTML() {} } },
      window: { matchMedia: mediaAvailable ? () => media : undefined },
      document: {
        documentElement: { setAttribute: (name, value) => { attributes[name] = value; }, getAttribute: name => attributes[name] },
        getElementById: () => button,
      },
      localStorage: {
        getItem() { if (blocked) throw Error('Unavailable'); return stored; },
        setItem(_key, value) { if (blocked) throw Error('Unavailable'); stored = value; },
        removeItem() { if (blocked) throw Error('Unavailable'); stored = null; },
      },
    };
    vm.createContext(themeContext);
    vm.runInContext(`(${themeModule})();`, themeContext);
    return {
      theme: () => attributes['data-theme'], label: () => attributes['aria-label'],
      stored: () => stored, toggle: () => themeContext.WR.ui.toggleTheme(),
      preference: value => themeContext.WR.ui.setThemePreference(value),
      change(value) { media.matches = value; onChange(); },
    };
  }
  const automatic = start();
  assert.equal(automatic.theme(), 'light');
  automatic.change(true);
  assert.equal(automatic.theme(), 'dark');
  assert.equal(automatic.label(), 'Switch to light mode');
  automatic.change(false);
  assert.equal(automatic.theme(), 'light');
  assert.equal(automatic.stored(), null);
  const dark = start({ dark: true });
  assert.equal(dark.theme(), 'dark');
  dark.toggle();
  assert.equal(dark.theme(), 'light');
  assert.equal(dark.stored(), 'light');
  dark.change(false);
  dark.change(true);
  assert.equal(dark.theme(), 'light');
  dark.toggle();
  assert.equal(dark.theme(), 'dark');
  assert.equal(dark.stored(), 'dark');
  dark.preference('system');
  assert.equal(dark.stored(), null);
  dark.change(false);
  assert.equal(dark.theme(), 'light');
  dark.change(true);
  assert.equal(dark.theme(), 'dark');
  for (const saved of ['light', 'dark']) {
    const manual = start({ dark: saved === 'light', saved });
    assert.equal(manual.theme(), saved);
    manual.change(saved !== 'dark');
    assert.equal(manual.theme(), saved);
  }
  const invalid = start({ saved: 'invalid', dark: true, legacy: true });
  invalid.change(false);
  assert.equal(invalid.theme(), 'light');
  const restricted = start({ blocked: true, dark: true });
  restricted.change(false);
  assert.equal(restricted.theme(), 'light');
  assert.doesNotThrow(() => restricted.toggle());
  restricted.change(false);
  assert.equal(restricted.theme(), 'dark');
  assert.equal(start({ mediaAvailable: false }).theme(), 'light');
  console.log('Device theme defaults, live changes, manual overrides, legacy listeners, and unavailable storage checks passed.');
}
checkThemePreferences();

async function checkDeleteUndo() {
  const records = new Map([['entry-1', { id: 'entry-1', amount: 75 }]]);
  let undoAction;
  let refreshed = 0;
  const context = {
    WR: { ui: {} },
    notifyUndo(_message, action) { undoAction = action; },
  };
  vm.createContext(context);
  vm.runInContext(functions.get('removeWithUndo'), context);
  await context.removeWithUndo({
    repo: {
      async getById(id) { return records.get(id); },
      async remove(id) { records.delete(id); },
      async add(item) { records.set(item.id, item); },
    },
    id: 'entry-1',
    entityLabel: 'Test entry',
    afterChange: async () => { refreshed += 1; },
  });
  assert.equal(records.has('entry-1'), false);
  assert.equal(refreshed, 1);
  assert.equal(typeof undoAction, 'function');
  await undoAction();
  assert.deepEqual(records.get('entry-1'), { id: 'entry-1', amount: 75 });
  assert.equal(refreshed, 2);
  console.log('Record deletion and Undo restore the original entry and refresh the view.');
}
checkDeleteUndo().catch(error => { console.error(error); process.exitCode = 1; });

async function checkSaveFeedback() {
  const status = { dataset: {}, textContent: '' };
  const feedback = { dataset: {}, textContent: '' };
  const controls = [{ value: 'Unsaved entry', disabled: false }, { disabled: true }];
  const form = {
    dataset: {}, attributes: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    querySelectorAll: () => controls, querySelector: () => feedback,
  };
  const listeners = new Map();
  const state = { pending: 0, failed: false, saved: false };
  let expireSaved;
  const saveContext = {
    state, navigator: { onLine: true },
    setTimeout(callback, delay) { assert.equal(delay, 2500); expireSaved = callback; return 1; },
    clearTimeout() { expireSaved = null; },
    document: { getElementById: () => status },
    window: { addEventListener: (name, listener) => listeners.set(name, listener), removeEventListener: name => listeners.delete(name) },
    WR: { saves: { state }, ui: { notify() {} } },
  };
  vm.createContext(saveContext);
  vm.runInContext('let savedTimer = null;\n' + ['trackSave', 'renderSaveStatus', 'submitWithFeedback'].map(name => functions.get(name)).join('\n'), saveContext);
  saveContext.WR.ui.renderSaveStatus = saveContext.renderSaveStatus;
  saveContext.renderSaveStatus();
  assert.equal(status.textContent, '');
  assert.equal(status.hidden, true);
  let acknowledge;
  let writes = 0;
  const operation = () => saveContext.trackSave(() => { writes += 1; return new Promise(resolve => { acknowledge = resolve; }); });
  const pending = saveContext.submitWithFeedback(form, operation);
  assert.equal(status.textContent, 'Saving...');
  assert.equal(status.hidden, false);
  assert.equal(form.attributes['aria-busy'], 'true');
  assert.ok(controls.every(control => control.disabled));
  assert.equal(await saveContext.submitWithFeedback(form, operation), false);
  assert.equal(writes, 1);
  saveContext.navigator.onLine = false;
  saveContext.renderSaveStatus();
  listeners.get('offline')();
  assert.equal(status.textContent, 'Offline - waiting to sync');
  assert.equal(feedback.textContent, 'Offline - waiting to sync');
  assert.equal(state.saved, false);
  saveContext.navigator.onLine = true;
  acknowledge();
  assert.equal(await pending, true);
  assert.equal(status.textContent, 'Saved');
  assert.equal(controls[0].disabled, false);
  assert.equal(controls[1].disabled, true);
  assert.equal(listeners.size, 0);
  expireSaved();
  assert.equal(state.saved, false);
  assert.equal(status.hidden, true);
  assert.equal(status.textContent, '');
  const failed = await saveContext.submitWithFeedback(form, () => saveContext.trackSave(() => Promise.reject(Error('Denied'))));
  assert.equal(failed, false);
  assert.equal(controls[0].value, 'Unsaved entry');
  assert.equal(feedback.dataset.state, 'error');
  assert.equal(status.dataset.state, 'error');
  assert.equal(state.pending, 0);
  assert.equal(form.attributes['aria-busy'], 'false');
  assert.equal(await saveContext.submitWithFeedback(form, () => saveContext.trackSave(() => Promise.resolve())), true);
  assert.equal(status.textContent, 'Saved');
  expireSaved();
  assert.equal(status.hidden, true);
  console.log('Pending/offline acknowledgement, duplicate-submit guards, failure/retry, preserved entries, and control restoration checks passed.');
}
checkSaveFeedback().catch(error => { console.error(error); process.exitCode = 1; });

async function checkReliableDrafts() {
  let uid = 'first';
  const draftContext = {
    WR: { account: { getCurrentUser: () => ({ uid }) }, ui: { notify() {} } },
    window: { location: { hash: '#/settings' }, addEventListener() {}, removeEventListener() {} },
    navigator: { onLine: true },
  };
  vm.createContext(draftContext);
  vm.runInContext('const formDrafts = new Map(); const pendingForms = new Set();\n' + ['formDraftKey', 'draftFields', 'captureFormDraft', 'captureFormDrafts', 'clearFormDraft', 'clearFormDrafts', 'submitWithFeedback', 'bindReliableForm'].map(name => functions.get(name)).join('\n'), draftContext);
  function form() {
    const fields = [{ name: 'name', type: 'text', value: '', disabled: false }, { name: 'amount', type: 'number', value: '', disabled: false }, { name: 'password', type: 'password', value: '', disabled: false }];
    const feedback = { dataset: {}, textContent: '' };
    return {
      id: 'test-form', dataset: {}, fields, feedback, events: {}, isConnected: true,
      querySelectorAll: () => fields, querySelector: () => feedback,
      closest: () => ({ open: false }), setAttribute() {},
      addEventListener(event, listener) { this.events[event] = listener; },
    };
  }
  let saved = false;
  const original = form();
  draftContext.bindReliableForm(original, async () => { throw Error('Denied'); });
  original.fields[0].value = 'Unsaved name';
  original.fields[1].value = '120';
  original.fields[2].value = 'do-not-retain';
  original.events.input();
  await original.events.submit({ preventDefault() {} });
  assert.equal(original.feedback.dataset.state, 'error');
  const restored = form();
  draftContext.bindReliableForm(restored, async () => {}, () => { saved = true; });
  assert.equal(restored.fields[0].value, 'Unsaved name');
  assert.equal(restored.fields[1].value, '120');
  assert.equal(restored.fields[2].value, '');
  uid = 'second';
  const isolated = form();
  draftContext.bindReliableForm(isolated, async () => {});
  assert.equal(isolated.fields[0].value, '');
  uid = 'first';
  await restored.events.submit({ preventDefault() {} });
  assert.equal(saved, true);
  const clean = form();
  draftContext.bindReliableForm(clean, async () => {});
  assert.equal(clean.fields[0].value, '');
  original.events.input();
  draftContext.clearFormDrafts();
  const signedOut = form();
  draftContext.bindReliableForm(signedOut, async () => {});
  assert.equal(signedOut.fields[0].value, '');
  const october = form();
  october.dataset.draftScope = '2026-10';
  draftContext.bindReliableForm(october, async () => {});
  october.fields[1].value = '350';
  october.events.input();
  const november = form();
  november.dataset.draftScope = '2026-11';
  draftContext.bindReliableForm(november, async () => {});
  assert.equal(november.fields[1].value, '');
  const octoberAgain = form();
  octoberAgain.dataset.draftScope = '2026-10';
  draftContext.bindReliableForm(octoberAgain, async () => {});
  assert.equal(octoberAgain.fields[1].value, '350');
  console.log('Session draft restoration, save failure/retry, password exclusion, account isolation, and sign-out clearing checks passed.');
}
checkReliableDrafts().catch(error => { console.error(error); process.exitCode = 1; });

async function checkEmergencyAtomicWrites() {
  const records = new Map();
  let rejectCommit = false;
  const api = {
    doc: (_db, ...parts) => parts.join('/'),
    async runTransaction(_db, operation) {
      const writes = [];
      await operation({ set: (key, value) => writes.push(() => records.set(key, value)) });
      if (rejectCommit) throw Error('Rejected commit');
      writes.forEach(write => write());
    },
  };
  const emergencyContext = { WR: { account: { getCurrentUser: () => ({ uid: 'test' }), getFirestoreApi: () => api, getDb: () => ({}) } } };
  vm.createContext(emergencyContext);
  vm.runInContext(functions.get('saveEmergencyFundEntries'), emergencyContext);
  const entries = [{ id: 'out', amount: -100, note: undefined }, { id: 'in', amount: 100 }];
  rejectCommit = true;
  await assert.rejects(emergencyContext.saveEmergencyFundEntries(entries));
  assert.equal(records.size, 0);
  rejectCommit = false;
  await emergencyContext.saveEmergencyFundEntries(entries);
  assert.equal(records.size, 2);
  assert.equal(records.get('users/test/emergencyFundContributions/out').amount, -100);
  assert.ok(!Object.hasOwn(records.get('users/test/emergencyFundContributions/out'), 'note'));
  records.clear();
  await emergencyContext.saveEmergencyFundEntries([entries[0]]);
  assert.equal(records.size, 1);
  assert.equal(records.get('users/test/emergencyFundContributions/out').amount, -100);
  assert.ok([...records.keys()].every(key => key.includes('/emergencyFundContributions/')));
  console.log('Emergency transfers remain atomic; borrowing records only fund activity, with no variable expense.');
}
checkEmergencyAtomicWrites().catch(error => { console.error(error); process.exitCode = 1; });

async function checkAccountReconciliation() {
  const records = new Map([
    ['users/test/savingsPots/holiday', { id: 'holiday', currentAmount: 500, currency: 'ZAR', borrowings: [{ id: 'loan', amount: 20 }] }],
    ['users/test/emergencyFundContributions/deposit', { id: 'deposit', account: 'main', amount: 700 }],
    ['users/test/emergencyFundContributions/loan', { id: 'loan', account: 'main', amount: -200, repayments: [{ amount: 50 }] }],
  ]);
  let rejectCommit = false;
  let uid = 'test';
  const copy = value => JSON.parse(JSON.stringify(value));
  const api = {
    doc: (_db, ...parts) => parts.join('/'),
    async runTransaction(_db, operation) {
      const writes = [];
      await operation({
        get: async ref => ({ exists: () => records.has(ref), data: () => copy(records.get(ref)) }),
        update: (ref, fields) => writes.push(() => records.set(ref, { ...records.get(ref), ...copy(fields) })),
        set: (ref, value) => writes.push(() => records.set(ref, copy(value))),
      });
      if (rejectCommit) throw Error('Rejected commit');
      writes.forEach(write => write());
    },
  };
  const reconciliationContext = { WR: {
    account: { getCurrentUser: () => ({ uid }), getFirestoreApi: () => api, getDb: () => ({}) },
    repos: { emergencyFundContributions: { getAll: async () => [...records.entries()].filter(([key]) => key.includes('/emergencyFundContributions/')).map(([, value]) => copy(value)) } },
    ui: { currentMonthKey: date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`, getOrCreateProfile: async () => ({ baseCurrency: 'ZAR' }), getEmergencyFundAccounts: () => [{ id: 'main' }] },
    financial: { calculateEmergencyBorrowing: entry => ({ repaid: (entry.repayments || []).reduce((total, payment) => total + payment.amount, 0) }) },
  } };
  vm.createContext(reconciliationContext);
  vm.runInContext(functions.get('saveAccountReconciliation'), reconciliationContext);
  const potReview = { owner: 'test', kind: 'pot', id: 'holiday', entryId: 'correction1', expected: 500, actual: 480.25, currency: 'ZAR', note: 'Statement check', date: '2026-11-02' };
  rejectCommit = true;
  await assert.rejects(reconciliationContext.saveAccountReconciliation(potReview), /Rejected/);
  assert.equal(records.get('users/test/savingsPots/holiday').currentAmount, 500);
  rejectCommit = false;
  await reconciliationContext.saveAccountReconciliation(potReview);
  await reconciliationContext.saveAccountReconciliation(potReview);
  const pot = records.get('users/test/savingsPots/holiday');
  assert.equal(pot.currentAmount, 480.25);
  assert.equal(pot.reconciliations.length, 1);
  assert.equal(pot.reconciliations[0].amount, -19.75);
  assert.equal(pot.borrowings[0].amount, 20);
  await assert.rejects(reconciliationContext.saveAccountReconciliation({ ...potReview, entryId: 'stale' }), /changed/);
  await assert.rejects(reconciliationContext.saveAccountReconciliation({ ...potReview, actual: -1 }), /valid balance/);
  for (const date of ['2026-02-30', 'not-a-date', '2999-01-01']) await assert.rejects(reconciliationContext.saveAccountReconciliation({ ...potReview, date }), /valid reconciliation date/);
  const emergencyReview = { ...potReview, kind: 'emergency', id: 'main', entryId: 'correction2', expected: 550, actual: 600 };
  await reconciliationContext.saveAccountReconciliation(emergencyReview);
  await reconciliationContext.saveAccountReconciliation(emergencyReview);
  assert.equal(records.get('users/test/emergencyFundContributions/correction2').amount, 50);
  assert.equal(records.get('users/test/emergencyFundContributions/correction2').balanceAdjustment, true);
  assert.equal(records.get('users/test/emergencyFundContributions/deposit').amount, 700);
  await assert.rejects(reconciliationContext.saveAccountReconciliation({ ...emergencyReview, entryId: 'stale' }), /changed/);
  uid = 'other';
  await assert.rejects(reconciliationContext.saveAccountReconciliation(potReview), /account changed/);
  assert.ok([...records.keys()].every(key => key.includes('/savingsPots/') || key.includes('/emergencyFundContributions/')));
  console.log('Reconciliation preserves ledger history and borrowing, records cent-accurate corrections once, rejects stale/account-changed reviews and failed commits.');
}
checkAccountReconciliation().catch(error => { console.error(error); process.exitCode = 1; });

async function checkQuickExpenseRetry() {
  const listeners = {};
  const input = value => ({ value, required: false });
  const form = { date: input('2026-11-02'), amount: input('125.50'), description: input(''), category: input('Groceries'), elements: { allocationType: input('needs'), allocationLink: input('') }, isConnected: true, addEventListener: (name, listener) => { listeners[name] = listener; } };
  let success = false;
  let idCount = 0;
  let refreshed = 0;
  const writes = [];
  const quickContext = { localStorage: { setItem() {} }, WR: {
    account: { getCurrentUser: () => ({ uid: 'test' }) },
    models: { newId: () => `expense-${++idCount}`, createDayToDayTransaction: fields => fields },
    repos: { dayToDayTransactions: { add: async transaction => { writes.push(transaction); } } },
    ui: { notify() {}, submitWithFeedback: async (_form, operation) => { await operation(); return success; } },
  } };
  vm.createContext(quickContext);
  vm.runInContext(`${functions.get('parseEnteredAmount')}\n${functions.get('bindSpendingEntry')}`, quickContext);
  quickContext.bindSpendingEntry({ querySelector: () => null }, 'last-category-test', async () => {});
  quickContext.bindSpendingEntry({ isConnected: true, querySelector: () => form }, 'last-category-test', async () => { refreshed += 1; });
  const event = { preventDefault() {}, target: form, currentTarget: form };
  listeners.input(event);
  await listeners.submit(event);
  assert.equal(quickContext.WR.ui._dayDraft.amount, '125.50');
  listeners.input(event);
  success = true;
  await listeners.submit(event);
  assert.equal(writes.length, 2);
  assert.equal(writes[0].id, writes[1].id);
  assert.equal(writes[1].description, 'Groceries');
  assert.equal(writes[1].allocationType, 'needs');
  assert.equal(writes[1].amount, 125.5);
  assert.equal(refreshed, 1);
  assert.equal(quickContext.WR.ui._dayDraft, null);
  assert.equal(quickContext.WR.ui._dayLastCategory, 'Groceries');
  console.log('Quick expense retains failed drafts, remembers categories and retries the same transaction ID without duplicate writes.');
}
checkQuickExpenseRetry().catch(error => { console.error(error); process.exitCode = 1; });

async function checkSavingsBorrowing() {
  let pot = { id: 'holiday', currentAmount: 500, archived: false };
  let rejectCommit = false;
  const copy = value => JSON.parse(JSON.stringify(value));
  const api = {
    doc: (_db, ...parts) => parts.join('/'),
    async runTransaction(_db, operation) {
      let pending;
      await operation({
        get: async ref => {
          assert.equal(ref, 'users/test/savingsPots/holiday');
          return { exists: () => Boolean(pot), data: () => copy(pot) };
        },
        update: (_ref, fields) => { pending = copy(fields); },
      });
      if (rejectCommit) throw new Error('Rejected commit');
      if (pending) pot = { ...pot, ...pending };
    },
  };
  const savingsContext = { WR: { account: { getCurrentUser: () => ({ uid: 'test' }), getFirestoreApi: () => api, getDb: () => ({}) } } };
  vm.createContext(savingsContext);
  vm.runInContext(['calculateSavingsLoan', 'saveSavingsBorrowing'].map(name => functions.get(name)).join('\n'), savingsContext);
  const save = (entry, loanId) => savingsContext.saveSavingsBorrowing('holiday', entry, loanId);
  const borrow = { id: 'loan', amount: 200.3, date: '2026-01-01', note: 'Car repair' };
  rejectCommit = true;
  await assert.rejects(save(borrow), /Rejected commit/);
  assert.equal(pot.currentAmount, 500);
  assert.equal(pot.borrowings, undefined);
  rejectCommit = false;
  await save(borrow);
  assert.equal(pot.currentAmount, 299.7);
  assert.equal(pot.borrowings[0].note, 'Car repair');
  await save(borrow);
  assert.equal(pot.currentAmount, 299.7);
  assert.equal(pot.borrowings.length, 1);
  const unchanged = JSON.stringify(pot);
  await assert.rejects(save({ ...borrow, id: 'too-large', amount: 300 }), /Insufficient/);
  for (const invalid of [0, -1, NaN, Infinity, 0.001]) await assert.rejects(save({ ...borrow, amount: invalid }));
  for (const date of ['2026-02-30', 'bad-date', '2999-01-01']) await assert.rejects(save({ ...borrow, date }));
  await assert.rejects(save({ id: 'payment', amount: 10, date: '2025-12-31' }, 'loan'), /before/);
  await assert.rejects(save({ id: 'payment', amount: 201, date: '2026-01-02' }, 'loan'), /outstanding/);
  await assert.rejects(save({ id: 'payment', amount: 10, date: '2026-01-02' }, 'missing'), /no longer exists/);
  assert.equal(JSON.stringify(pot), unchanged);
  const payment = { id: 'payment', amount: 50.1, date: '2026-01-02' };
  rejectCommit = true;
  await assert.rejects(save(payment, 'loan'));
  assert.equal(JSON.stringify(pot), unchanged);
  rejectCommit = false;
  await save(payment, 'loan');
  assert.equal(pot.currentAmount, 349.8);
  assert.equal(savingsContext.calculateSavingsLoan(pot.borrowings[0]).remaining, 150.2);
  await save(payment, 'loan');
  assert.equal(pot.currentAmount, 349.8);
  assert.equal(pot.borrowings[0].repayments.length, 1);
  pot.archived = true;
  await assert.rejects(save({ ...borrow, id: 'archived' }), /active/);
  await save({ id: 'final', amount: 150.2, date: '2026-01-03' }, 'loan');
  assert.equal(pot.currentAmount, 500);
  assert.equal(savingsContext.calculateSavingsLoan(pot.borrowings[0]).remaining, 0);
  assert.deepEqual(pot.borrowings[0].repayments.map(item => item.date), ['2026-01-02', '2026-01-03']);
  await assert.rejects(save({ id: 'extra', amount: 0.01, date: '2026-01-04' }, 'loan'), /outstanding/);
  pot = null;
  await assert.rejects(save(borrow), /no longer exists/);
  console.log('Savings borrowing, partial/full repayment history, cent precision, duplicate guards, archived repayment, and atomic failure checks passed.');
}
checkSavingsBorrowing().catch(error => { console.error(error); process.exitCode = 1; });

async function checkEmergencyRepayments() {
  let loan = { id: 'loan', amount: -200.3, account: 'main', date: '2026-01-01', returned: false };
  let rejectCommit = false;
  const copy = value => JSON.parse(JSON.stringify(value));
  const api = {
    doc: (_db, ...parts) => parts.join('/'),
    async runTransaction(_db, operation) {
      let pending;
      await operation({
        get: async ref => {
          assert.equal(ref, 'users/test/emergencyFundContributions/loan');
          return { exists: () => Boolean(loan), data: () => copy(loan) };
        },
        update: (_ref, fields) => { pending = copy(fields); },
      });
      if (rejectCommit) throw Error('Rejected commit');
      if (pending) loan = { ...loan, ...pending };
    },
  };
  const emergencyContext = { WR: { financial: { calculateEmergencyBorrowing: context.calculateEmergencyBorrowing }, account: { getCurrentUser: () => ({ uid: 'test' }), getFirestoreApi: () => api, getDb: () => ({}) } } };
  vm.createContext(emergencyContext);
  vm.runInContext(functions.get('saveEmergencyRepayment'), emergencyContext);
  const save = payment => emergencyContext.saveEmergencyRepayment('loan', payment);
  const payment = { id: 'partial', amount: 50.1, date: '2026-01-02' };
  const original = JSON.stringify(loan);
  rejectCommit = true;
  await assert.rejects(save(payment), /Rejected commit/);
  assert.equal(JSON.stringify(loan), original);
  rejectCommit = false;
  for (const amount of [0, -1, NaN, Infinity, 0.001, 201]) await assert.rejects(save({ ...payment, amount }));
  for (const date of ['2025-12-31', '2026-02-30', 'bad-date', '2999-01-01']) await assert.rejects(save({ ...payment, date }));
  assert.equal(JSON.stringify(loan), original);
  await save(payment);
  assert.equal(loan.returned, false);
  assert.equal(loan.amount, -200.3);
  assert.equal(context.calculateEmergencyBorrowing(loan).remaining, 150.2);
  await save(payment);
  assert.equal(loan.repayments.length, 1);
  await save({ id: 'final', amount: 150.2, date: '2026-02-01' });
  assert.equal(loan.returned, true);
  assert.equal(context.calculateEmergencyBorrowing(loan).remaining, 0);
  assert.deepEqual(loan.repayments.map(entry => entry.date), ['2026-01-02', '2026-02-01']);
  assert.equal(Math.round(context.calculateWealth([], [], [], [{ amount: 500 }, loan], [], 'ZAR').emergencyFundTotal * 100), 50000);
  assert.equal(context.calculateReserveBorrowing([], [loan], [], 'ZAR').total, 0);
  await assert.rejects(save({ id: 'extra', amount: 0.01, date: '2026-02-02' }), /outstanding/);
  loan = { id: 'loan', amount: -100, returned: true, date: '2026-01-01' };
  await assert.rejects(save(payment), /outstanding/);
  loan = { id: 'loan', amount: -100, transferId: 'transfer', date: '2026-01-01' };
  await assert.rejects(save(payment), /borrowing record/);
  loan = { id: 'loan', amount: 100, date: '2026-01-01' };
  await assert.rejects(save(payment), /borrowing record/);
  loan = null;
  await assert.rejects(save(payment), /no longer exists/);
  console.log('Emergency partial/full repayments, dated history, duplicate guards, rejected commits, legacy returns, balance restoration and dashboard totals passed.');
}
checkEmergencyRepayments().catch(error => { console.error(error); process.exitCode = 1; });

async function checkRouteRaces() {
  let current;
  let headingFocused = false;
  let retry;
  function view() {
    return {
      dataset: {}, isConnected: true, children: [], classList: { toggle() {} }, markup: '',
      querySelectorAll() { return []; }, contains() { return false; },
      closest() { return this; }, cloneNode() { return view(); },
      replaceWith(next) { this.isConnected = false; current = next; },
      setAttribute() {},
      querySelector(selector) { return selector === 'h1' ? { focus() { headingFocused = true; } } : { addEventListener(_event, listener) { retry = listener; } }; },
    };
  }
  current = view();
  let finishFirst;
  let renders = 0;
  const routeContext = {
    lastRoutedPath: '', navigationId: 0, SKELETON_HTML: 'Loading',
    ROUTES: { '/income': 'renderIncome', '/settings': 'renderSettings' },
    window: { location: { pathname: '/income', search: '', hash: '' }, scrollY: 0, scrollTo(_horizontal, vertical) { this.scrollY = vertical; } },
    document: { getElementById: () => current }, console: { error() {} },
    WR: { account: { isConfigured: () => false }, saves: { state: { pending: 0 } }, ui: {
      setActiveNav() {}, captureFormDrafts() {}, escapeText: context.escapeText,
      setHTML(element, markup) { context.assertActiveView(element); element.markup = markup; },
      async renderIncome(element) { const render = ++renders; if (render === 1) await new Promise(resolve => { finishFirst = resolve; }); routeContext.WR.ui.setHTML(element, render === 1 ? 'old' : 'new'); },
      async renderSettings(element) { routeContext.WR.ui.setHTML(element, 'settings'); },
    } },
  };
  vm.createContext(routeContext);
  vm.runInContext(functions.get('handleRoute'), routeContext);
  const first = routeContext.handleRoute();
  await routeContext.handleRoute();
  finishFirst();
  await first;
  assert.equal(current.markup, 'new');
  assert.equal(current.inert, false);
  routeContext.window.scrollY = 420;
  routeContext.window.location.pathname = '/settings';
  await routeContext.handleRoute();
  assert.equal(current.markup, 'settings');
  assert.equal(headingFocused, true);
  assert.equal(routeContext.window.scrollY, 0);
  routeContext.window.location.pathname = '/income';
  await routeContext.handleRoute();
  assert.equal(routeContext.window.scrollY, 420);
  routeContext.window.location.pathname = '/settings';
  routeContext.WR.ui.renderSettings = async () => { throw Error('<img src=x onerror=alert(1)>'); };
  await routeContext.handleRoute();
  assert.ok(current.markup.includes('&lt;img'));
  assert.ok(current.markup.includes('route-retry-btn'));
  routeContext.WR.ui.renderSettings = async element => routeContext.WR.ui.setHTML(element, 'retried');
  await retry();
  assert.equal(current.markup, 'retried');
  console.log('Same-route race isolation, per-tab scroll restoration, active-view focus, escaped load errors, and page retry checks passed.');
}
checkRouteRaces().catch(error => { console.error(error); process.exitCode = 1; });

function checkVisibility() {
  const stored = new Map();
  let uid = 'privacy-test';
  context.WR.account = { getCurrentUser: () => ({ uid }) };
  context.localStorage = { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value) };
  context.document = { createTextNode: textContent => ({ textContent }) };
  context.setHTML = (element, markup) => { element.markup = markup; };
  function control(detail = false) {
    return {
      childNodes: [{ textContent: 'ZAR 12,345.67' }],
      attributes: {}, events: {}, type: 'password', value: 'test-only-value',
      parentElement: { closest: () => null }, classList: { toggle() {} },
      hasAttribute: name => detail && name === 'data-private-detail',
      setAttribute(name, value) { this.attributes[name] = value; },
      addEventListener(name, listener) { this.events[name] = listener; },
      replaceChildren(...children) { this.childNodes = children; },
    };
  }
  const input = control();
  const passwordButton = control();
  context.bindPasswordVisibility(input, passwordButton);
  assert.equal(input.type, 'password');
  assert.equal(passwordButton.attributes['aria-label'], 'Show password');
  assert.equal(passwordButton.title, undefined, 'Password visibility must not show a moving native title tooltip');
  assert.doesNotMatch(html, /id="auth-password-toggle"[^>]*title=/);
  assert.match(html, /\.password-field \{ position: relative; width: 100%; min-width: 0; height: 3rem; box-sizing: border-box; overflow: hidden; border: 1px solid var\(--border\); border-radius: var\(--radius-control\); background: var\(--panel\); \}/);
  assert.match(html, /\.auth-form \.password-field input \{ width: 100%; min-width: 0; padding-right: 3\.6rem; \}/);
  assert.match(html, /\.auth-input-shell \{[\s\S]*overflow: hidden;[\s\S]*border-radius: var\(--radius-control\);[\s\S]*background: var\(--panel\);/);
  assert.match(html, /#auth-email-input:autofill,[\s\S]*#auth-password-input:-webkit-autofill:focus \{[\s\S]*-webkit-box-shadow: 0 0 0 1000px var\(--panel\) inset;/);
  assert.match(html, /\.password-field \.visibility-toggle \{ position: absolute; right: 3px; top: 50%; width: 44px; height: 44px; min-height: 44px; margin: 0; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var\(--text\); transform: translateY\(-50%\); \}/);
  passwordButton.events.click();
  assert.equal(input.type, 'text');
  assert.equal(passwordButton.attributes['aria-pressed'], 'true');
  assert.equal(passwordButton.title, undefined);
  passwordButton.events.click();
  assert.equal(input.type, 'password');
  assert.equal(input.value, 'test-only-value');

  function dashboard() {
    const button = control();
    const amount = control();
    const detail = control(true);
    const originalAmount = amount.childNodes[0];
    const root = { querySelector: () => button, querySelectorAll: () => [amount, detail] };
    context.bindFinancialVisibility(root);
    return { button, amount, detail, originalAmount };
  }
  const first = dashboard();
  first.button.events.click();
  assert.equal(first.amount.childNodes[0].textContent, '****');
  assert.equal(first.detail.childNodes[0].textContent, 'Hidden for privacy');
  assert.equal(first.button.attributes['aria-label'], 'Show dashboard balances');
  assert.equal(dashboard().amount.childNodes[0].textContent, '****');
  first.button.events.click();
  assert.equal(first.amount.childNodes[0], first.originalAmount);
  first.button.events.click();
  uid = 'other-account';
  assert.equal(dashboard().amount.childNodes[0].textContent, 'ZAR 12,345.67');
  context.localStorage = { getItem() { throw new Error('Unavailable'); }, setItem() { throw new Error('Unavailable'); } };
  const restricted = dashboard();
  assert.doesNotThrow(() => restricted.button.events.click());
  assert.equal(restricted.amount.childNodes[0].textContent, '****');
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'package.json'))).version, '3.4.1');
  assert.ok(html.includes("const APP_VERSION = '3.4.1'"));
  console.log('Balance masking/restoration, per-account preferences, unavailable storage, password visibility, and version checks passed.');
}
checkVisibility();

async function checkTransactionLayout() {
  const transactions = [
    { id: 'first', date: '2026-10-07', kind: 'spend', amount: 84.23, category: 'Bank charges', description: '<unsafe>' },
    { id: 'second', date: '2026-10-07', kind: 'spend', amount: 13.77, category: 'Bank charges' },
    { id: 'third', date: '2026-10-06', kind: 'add', amount: 800 },
  ];
  let markup = '';
  const selectors = [];
  let container;
  const inertControl = { addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } };
  const repo = records => ({ getAll: async () => records });
  const layoutContext = {
    WR: {
      repos: {
        dayToDayAccounts: repo([]), dayToDayTransactions: repo(transactions),
        expenseCategories: repo([]), emergencyFundContributions: repo([]), payCycles: repo([]), payAdvances: repo([]),
      },
      ui: {
        _dayMonth: '2026-10', getOrCreateProfile: async () => ({ baseCurrency: 'ZAR' }),
        previousMonthKey: () => '2026-09', escapeText: context.escapeText,
        syncBudgetMonth() {},
        payCycleDates: () => ({ start: '2026-09-25', endExclusive: '2026-10-25' }),
        calculatePayCycleBudget: () => ({ carryOver: 9999, funding: 4321, available: 5121, added: 800, spent: 98, remaining: 5023 }),
        calculateBudgetRemainingPercentage: () => 0,
        buildSnapshot: async () => ({ month: '2026-10', profile: { baseCurrency: 'ZAR' }, payCycles: [], paydayFunding: { budget: 4321, baseBudget: 4321 } }),
        bindSpendingFunds() {}, bindReliableForm() {},
        fmt: amount => Number(amount).toFixed(2),
        calculateDayToDayMonthBalance: () => ({ balanceBeforeMonth: 0, currentBalance: 702 }),
        setHTML: (target, value) => { if (target === container) markup = value; else target.markup = value; },
      },
    },
    document: { getElementById: () => ({ addEventListener() {} }) },
  };
  vm.createContext(layoutContext);
  vm.runInContext(`${functions.get('parseEnteredAmount')}\n${functions.get('renderSpendingFunds')}\n${functions.get('findRecurringSpendPatterns')}\n${functions.get('bindSpendingEntry')}\n${functions.get('renderDayToDay')}`, layoutContext);
  layoutContext.WR.ui.renderSpendingFunds = layoutContext.renderSpendingFunds;
  const nextDate = { hidden: false, classList: { contains: () => true } };
  const secondRow = { hidden: false, classList: { contains: () => false }, nextElementSibling: nextDate };
  const firstRow = { hidden: false, classList: { contains: () => false }, nextElementSibling: secondRow };
  const dateToggle = {
    dataset: { date: '2026-10-07' }, attributes: {},
    closest: () => ({ nextElementSibling: firstRow }),
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(_name, listener) { this.click = listener; },
  };
  container = {
    querySelector: () => inertControl,
    querySelectorAll: selector => { selectors.push(selector); return selector === '.day-date-toggle' ? [dateToggle] : []; },
  };
  await layoutContext.renderDayToDay(container);
  assert.ok(markup.indexOf('id="day-activity-title"') < markup.indexOf('Where your money is going'));
  assert.ok(markup.includes('id="day-today"'));
  assert.ok(markup.includes('id="day-collapse-all"'));
  assert.ok(markup.includes('id="day-expand-all"'));
  assert.ok(markup.includes('<details id="day-import" class="day-disclosure" hidden>'));
  assert.ok(markup.includes('data-field="allocationType" aria-label="Allocation for'));
  assert.ok(markup.includes('id="day-allocation-categories-form"'));
  assert.ok(markup.includes('<details class="day-disclosure">'));
  dateToggle.click();
  assert.equal(firstRow.hidden, true);
  assert.equal(secondRow.hidden, true);
  assert.equal(nextDate.hidden, false);
  assert.equal(dateToggle.attributes['aria-expanded'], 'false');
  await layoutContext.renderDayToDay(container);
  assert.ok(markup.includes('<tr data-id="first" hidden>'));
  assert.ok(markup.includes('<tr data-id="second" hidden>'));
  dateToggle.click();
  assert.equal(firstRow.hidden, false);
  assert.equal(secondRow.hidden, false);
  assert.equal(dateToggle.attributes['aria-expanded'], 'true');
  await layoutContext.renderDayToDay(container);
  assert.ok(!markup.includes('<tr data-id="first" hidden>'));
  assert.equal((markup.match(/class="day-date-group"/g) || []).length, 1);
  assert.equal((markup.match(/<tr data-id=/g) || []).length, 2);
  assert.ok(markup.includes('2 transactions'));
  assert.ok(!markup.includes('data-field="kind"'));
  assert.ok(!markup.includes('name="kind"'));
  assert.ok(!markup.includes('<tr data-id="third"'));
  assert.ok(functions.get('renderDayToDay').includes("kind: 'spend'"));
  assert.ok(markup.includes('data-label="Amount (ZAR)"'));
  assert.ok(!markup.includes("of this month's day-to-day spending"));
  assert.ok(selectors.includes('.day-ledger tbody tr[data-id]'));
  assert.ok(markup.includes('<dt>Total budget</dt><dd>ZAR 5121.00'));
  assert.ok(markup.indexOf('id="spending-funds-toggle"') < markup.indexOf('id="day-import"'));
  assert.equal((markup.match(/class="spending-budget-summary"/g) || []).length, 1);
  assert.ok(!markup.includes('coveredByBudget'));
  assert.ok(!markup.includes('Reserved expense'));
  assert.ok(!markup.includes('day-balance-form'));
  assert.ok(markup.includes('<dt>Estimated left to spend</dt><dd>ZAR 5023.00'));
  assert.equal((markup.match(/class="day-category-row/g) || []).length, 1);
  assert.ok(markup.includes('class="day-category-list" role="list"'));
  assert.ok(markup.includes('aria-label="Filter activity by date"'));
  assert.ok(markup.includes('id="day-date-from" type="date"'));
  assert.ok(markup.includes('id="day-date-to" type="date"'));
  assert.ok(!markup.includes('day-category-card'));
  assert.ok(!markup.includes('class="stat-grid day-summary-grid"'));
  assert.ok(!markup.includes('Money added to buffer'));
  assert.equal((markup.match(/class="day-row-toggle"/g) || []).length, 2);
  assert.equal((markup.match(/class="day-mobile-value day-mobile-description"/g) || []).length, 2);
  assert.ok(markup.includes('class="day-mobile-value day-mobile-amount"'));
  assert.ok(markup.includes('aria-expanded="false"'));
  assert.ok(!markup.includes('<th>Note</th>'));
  assert.ok(!markup.includes('data-field="note"'));
  assert.ok(!markup.includes('name="note"'));
  assert.ok(!functions.get('renderDayToDay').includes('form.note'));
  assert.ok(markup.includes('colspan="5" scope="rowgroup"'));
  layoutContext.WR.ui._dayEditingId = 'first';
  await layoutContext.renderDayToDay(container);
  assert.ok(markup.includes('<tr data-id="first" class="is-editing">'));
  assert.ok(markup.includes('aria-expanded="true"'));
  transactions.length = 0;
  await layoutContext.renderDayToDay(container);
  assert.ok(markup.includes('No day-to-day transactions yet.'));
  assert.equal((markup.match(/class="day-date-group"/g) || []).length, 0);
  transactions.push(
    { id: 'first', date: '2026-10-07', kind: 'spend', amount: 84.23, category: 'Bank charges', description: 'Charge' },
    { id: 'second', date: '2026-10-07', kind: 'spend', amount: 13.77, category: 'Bank charges' },
    { id: 'third', date: '2026-10-06', kind: 'add', amount: 800 },
  );
  layoutContext.WR.ui._dayDateFrom = '2026-10-07';
  await layoutContext.renderDayToDay(container);
  assert.equal((markup.match(/<tr data-id=/g) || []).length, 2);
  assert.ok(markup.includes('Showing 2 of 2'));
  assert.ok(markup.includes('2026') && !markup.includes('>2026-10-07<span>'));
  assert.ok(markup.includes('Clear dates'));
  console.log('Transaction date grouping, counts, mobile labels, escaping, edit binding, and empty-state checks passed.');
}
checkTransactionLayout().catch(error => { console.error(error); process.exitCode = 1; });

async function checkFixedExpenseExpiry() {
  let month = '2026-10';
  let markup = '';
  const controls = {};
  const expenses = [
    { id: 'ended', name: 'Ended expense', amount: 100, startMonth: '2026-01', endMonth: '2026-09' },
    { id: 'ending', name: 'Last month expense', amount: 200, startMonth: '2026-01', endMonth: '2026-10' },
    { id: 'future', name: 'Future expense', amount: 300, startMonth: '2026-11' },
    { id: 'ongoing', name: 'Ongoing expense', amount: 400, startMonth: '2025-01' },
    { id: 'old-year', name: 'Previous year expense', amount: 50, startMonth: '2025-01', endMonth: '2025-12' },
  ];
  const fixedContext = {
    WR: {
      repos: { fixedExpenses: { getAll: async () => expenses }, expenseCategories: { getAll: async () => [] } },
      ui: {
        syncBudgetMonth() {}, currentBudgetMonth: () => month, currentMonthKey: () => '2026-10',
        getOrCreateProfile: async () => ({ baseCurrency: 'ZAR' }),
        escapeText: context.escapeText, fmt: amount => Number(amount).toFixed(2), monthName: number => String(number),
        setHTML: (_container, value) => { markup = value; }, enhanceResponsiveContent() {},
      },
    },
    RECURRING_FREQUENCIES: ['monthly'],
    document: { getElementById: () => ({ addEventListener() {} }) },
  };
  vm.createContext(fixedContext);
  vm.runInContext(['isActiveForMonth', 'monthlyAmountFromFrequency', 'recurringFrequencyOptions', 'categoryOptions', 'renderFixedExpenses'].map(name => functions.get(name)).join('\n'), fixedContext);
  Object.assign(fixedContext.WR.ui, { isActiveForMonth: fixedContext.isActiveForMonth, monthlyAmountFromFrequency: fixedContext.monthlyAmountFromFrequency });
  const container = { querySelector: selector => ({ addEventListener: (_event, listener) => { controls[selector] = listener; } }), querySelectorAll: () => [] };
  assert.equal(fixedContext.isActiveForMonth(expenses[1], '2026-10'), true);
  assert.equal(fixedContext.isActiveForMonth(expenses[1], '2026-11'), false);
  assert.equal(fixedContext.isActiveForMonth(expenses[4], '2025-12'), true);
  assert.equal(fixedContext.isActiveForMonth(expenses[4], '2026-01'), false);
  assert.equal(fixedContext.isActiveForMonth(expenses[3], '2027-01'), true);
  await fixedContext.renderFixedExpenses(container);
  assert.ok(markup.includes('ZAR 600.00'));
  assert.ok(!markup.includes('categoryId') && !markup.includes('<th>Category</th>'), 'Fixed expenses must not show a category column');
  assert.ok(!markup.includes('data-id="ended"') && !markup.includes('data-id="old-year"'));
  assert.ok(markup.includes('data-id="ending"') && markup.includes('data-id="future"'));
  await controls['#fixed-show-ended']({ target: { checked: true } });
  assert.ok(markup.includes('data-id="ended"') && markup.includes('data-id="old-year"'));
  assert.ok(markup.includes('ZAR 600.00'), 'Showing history must not add ended expenses to the total');
  await controls['#fixed-show-ended']({ target: { checked: false } });
  month = '2026-11';
  await fixedContext.renderFixedExpenses(container);
  assert.ok(!markup.includes('data-id="ending"'));
  assert.ok(markup.includes('ZAR 700.00'));
  assert.ok(markup.includes('name="startMonth" type="month" value="2026-11"'));
  assert.equal(expenses.length, 5, 'Expiry must preserve historical records');
  expenses.splice(0, expenses.length, { id: 'ended-only', name: 'Ended', amount: 100, endMonth: '2026-10' });
  await fixedContext.renderFixedExpenses(container);
  assert.ok(markup.includes('No current or upcoming fixed expenses.'));
  assert.ok(markup.includes('ZAR 0.00'));
  console.log('Fixed-expense inclusive end months, automatic hiding, payday month totals, year boundaries and retained history passed.');
}
checkFixedExpenseExpiry().catch(error => { console.error(error); process.exitCode = 1; });

async function checkSavingsActivity() {
  const savingsContext = {
    escapeEf: context.escapeText,
    getEmergencyFundAccounts: profile => profile.emergencyFundAccounts,
    WR: {
      financial: { calculateEmergencyBorrowing: context.calculateEmergencyBorrowing, calculateEmergencyAccountSummary: context.calculateEmergencyAccountSummary },
      ui: {
        getOrCreateProfile: async () => ({ baseCurrency: 'ZAR', emergencyFundAccounts: [{ id: 'main', label: 'Emergency savings' }] }),
        currentMonthKey: () => '2026-10', escapeText: context.escapeText,
        fmt: number => Number(number).toFixed(2),
        bindReliableForm() {},
        buildSnapshot: async () => ({ essentialVsDiscretionary: { essential: 1000 }, cashflow: { fixedExpenses: 1000 }, emergencyFundTargetMonths: 3 }),
        setHTML: (container, markup) => { container.markup = markup; },
      },
      repos: { emergencyFundContributions: { getAll: async () => [
        { id: 'contribution', date: '2026-10-07', account: 'main', amount: 100 },
        { id: 'borrowed', date: '2026-10-08', account: 'main', amount: -9.47, note: 'Borrowed: repair' },
        { id: 'repaid', date: '2026-10-09', account: 'main', amount: -20, returned: true },
        { id: 'older-borrowing', date: '2026-09-09', account: 'main', amount: -5, returned: true },
        { id: 'older-contribution', date: '2026-09-01', account: 'main', amount: 0 },
      ] } },
    },
  };
  vm.createContext(savingsContext);
  vm.runInContext(functions.get('renderEmergencyFund'), savingsContext);
  const host = id => ({ id, querySelectorAll: () => [], querySelector: () => ({ addEventListener() {} }) });
  const savings = host('emergency-savings');
  await savingsContext.renderEmergencyFund(savings);
  assert.ok(savings.markup.includes('ef-activity-card'));
  assert.ok(savings.markup.includes('id="emergency-fund-month"'));
  assert.ok(savings.markup.includes('Account activity'));
  assert.ok(!savings.markup.includes('Borrowed: repair'));
  assert.ok(!savings.markup.includes('class="emergency-repayment card-edit-form"'));
  assert.ok(!savings.markup.includes('emergency-borrow-form'));
  assert.ok(!functions.get('renderSavingsPots').includes('borrow-savings'));
  assert.ok(!savings.markup.includes('toggle-emergency-return'));
  assert.ok(!savings.markup.includes('data-id="older-borrowing"'));
  assert.ok(savings.markup.includes('ZAR 90.53'));
  assert.ok(savings.markup.includes('Available balance'));
  assert.ok(!savings.markup.includes('ef-account-breakdown'));
  assert.ok(!savings.markup.includes('Owed back to this account'));
  assert.ok(savings.markup.includes('id="emergency-add-form"'));
  const standalone = host('content');
  await savingsContext.renderEmergencyFund(standalone);
  assert.ok(standalone.markup.includes('ef-activity-card'));
  assert.ok(standalone.markup.includes('id="emergency-fund-month"'));
  savingsContext.WR.ui._emergencyFundMonth = '2026-09';
  await savingsContext.renderEmergencyFund(savings);
  assert.ok(savings.markup.includes('data-id="older-contribution"'));
  assert.ok(!savings.markup.includes('data-id="borrowed"'));
  console.log('Emergency ledger keeps contributions/transfers and month filtering without duplicating combined borrowing controls or changing balances.');
}
checkSavingsActivity().catch(error => { console.error(error); process.exitCode = 1; });

function checkCombinedBorrowingSources() {
  assert.ok(functions.get('renderReserveBorrowing').includes('<details class="borrowing-row">'));
  assert.ok(!functions.get('renderReserveBorrowing').includes('class="goal-card pot-card"'));
  assert.ok(functions.get('renderReserveBorrowing').includes('class="reserve-repayment card-edit-form"'));
  assert.ok(functions.get('renderReserveBorrowing').includes('class="reserve-borrowing-edit card-edit-form"'));
  assert.ok(functions.get('renderReserveBorrowing').includes('Confirm delete'));
  const combinedContext = { WR: { financial: { calculateEmergencyBorrowing: context.calculateEmergencyBorrowing } } };
  vm.createContext(combinedContext);
  vm.runInContext(['calculateSavingsLoan', 'collectReserveBorrowings', 'filterReserveBorrowings'].map(name => functions.get(name)).join('\n'), combinedContext);
  const accounts = [{ id: 'shared', label: 'Emergency account' }];
  const loans = combinedContext.collectReserveBorrowings([
    { id: 'shared', name: 'Savings pot', archived: true, borrowings: [{ id: 'same-id', amount: 100, date: '2026-10-01', repayments: [{ amount: 20 }] }] },
  ], [
    { id: 'same-id', amount: -50, date: '2026-10-02', repayments: [{ amount: 10 }] },
    { id: 'legacy', amount: -25, date: '2026-09-01', returned: true },
    { id: 'transfer', amount: -500, date: '2026-10-03', transferId: 'move' },
    { id: 'deposit', amount: 1000, date: '2026-10-03' },
    { id: 'correction', amount: -450, date: '2026-10-04', balanceAdjustment: true },
  ], accounts, 'ZAR');
  assert.equal(loans.length, 3);
  assert.equal(loans[0].sourceKey, 'emergency:shared');
  assert.equal(loans[0].remaining, 40);
  assert.equal(loans[1].sourceKey, 'savings:shared');
  assert.equal(loans[1].remaining, 80);
  assert.equal(loans[2].remaining, 0);
  assert.equal(loans[2].legacyReturned, true);
  assert.equal(loans[0].sourceName, 'Emergency account');
  assert.equal(loans[1].sourceName, 'Savings pot');
  assert.equal(combinedContext.filterReserveBorrowings(loans, '2026-10').length, 2);
  assert.equal(combinedContext.filterReserveBorrowings(loans, '2026-09')[0].id, 'legacy');
  assert.equal(combinedContext.filterReserveBorrowings(loans, '2025-10').length, 0);
  assert.equal(combinedContext.filterReserveBorrowings(loans, '2026-12').length, 0);
  assert.equal(combinedContext.filterReserveBorrowings(loans, 'all').length, 3);
  assert.equal(combinedContext.filterReserveBorrowings(loans, '2026-10')[0].sourceKey, 'emergency:shared');
  assert.ok(functions.get('renderReserveBorrowing').includes('id="borrowing-history-month"'));
  assert.ok(functions.get('renderReserveBorrowing').includes('WR.ui._borrowingHistoryMonth || today.slice(0, 7)'));
  assert.equal(combinedContext.collectReserveBorrowings([], [], accounts, 'ZAR').length, 0);
  console.log('Combined borrowing preserves source identity, partial balances, archived loans and legacy returns without including transfers.');
}
checkCombinedBorrowingSources();

async function checkUnifiedEmergencyBorrowing() {
  const entries = [
    { id: 'main-deposit', account: 'main', amount: 500 },
    { id: 'other-deposit', account: 'other', amount: 100 },
    { id: 'old-loan', account: 'other', amount: -50, repayments: [{ amount: 20 }] },
  ];
  const unifiedContext = {
    getEmergencyFundAccounts: profile => profile.emergencyFundAccounts,
    saveEmergencyFundEntries: async rows => { entries.push(...rows); },
    WR: {
      ui: { getOrCreateProfile: async () => ({ emergencyFundAccounts: [{ id: 'main' }, { id: 'other' }] }) },
      financial: { calculateEmergencyBorrowing: context.calculateEmergencyBorrowing },
      repos: { emergencyFundContributions: { getAll: async () => entries } },
    },
  };
  vm.createContext(unifiedContext);
  vm.runInContext(functions.get('saveEmergencyBorrowing'), unifiedContext);
  const entry = { id: 'new-loan', amount: 70, date: '2026-01-01', note: 'Repair' };
  await assert.rejects(unifiedContext.saveEmergencyBorrowing('other', { ...entry, amount: 70.01 }), /Insufficient/);
  await assert.rejects(unifiedContext.saveEmergencyBorrowing('missing', entry), /Choose/);
  for (const amount of [0, -1, NaN, Infinity]) await assert.rejects(unifiedContext.saveEmergencyBorrowing('other', { ...entry, amount }));
  for (const date of ['2026-02-30', 'bad-date', '2999-01-01']) await assert.rejects(unifiedContext.saveEmergencyBorrowing('other', { ...entry, date }));
  assert.equal(entries.length, 3);
  await unifiedContext.saveEmergencyBorrowing('other', entry);
  assert.equal(entries.length, 4);
  assert.equal(entries[3].account, 'other');
  assert.equal(entries[3].amount, -70);
  assert.equal(entries[3].note, 'Repair');
  await unifiedContext.saveEmergencyBorrowing('other', entry);
  assert.equal(entries.length, 4);
  console.log('Unified emergency borrowing validates the selected account and dates, includes repayments in availability, and avoids duplicate records.');
}
checkUnifiedEmergencyBorrowing().catch(error => { console.error(error); process.exitCode = 1; });

async function checkBorrowingCorrections() {
  const records = new Map();
  const potKey = 'users/test/savingsPots/pot';
  const emergencyKey = 'users/test/emergencyFundContributions/loan';
  const depositKey = 'users/test/emergencyFundContributions/deposit';
  const copy = value => JSON.parse(JSON.stringify(value));
  let rejectCommit = false;
  const api = {
    doc: (_db, ...parts) => parts.join('/'),
    async runTransaction(_db, operation) {
      const writes = [];
      await operation({
        get: async key => ({ exists: () => records.has(key), data: () => copy(records.get(key)) }),
        update: (key, fields) => writes.push(() => records.set(key, { ...records.get(key), ...copy(fields) })),
        delete: key => writes.push(() => records.delete(key)),
      });
      if (rejectCommit) throw Error('Rejected commit');
      writes.forEach(write => write());
    },
  };
  const correctionContext = { WR: {
    account: { getCurrentUser: () => ({ uid: 'test' }), getFirestoreApi: () => api, getDb: () => ({}) },
    ui: { getOrCreateProfile: async () => ({}), getEmergencyFundAccounts: () => [{ id: 'main' }] },
    financial: { calculateEmergencyAccountSummary: context.calculateEmergencyAccountSummary },
    repos: { emergencyFundContributions: { getAll: async () => [...records.entries()].filter(([key]) => key.includes('/emergencyFundContributions/')).map(([, value]) => copy(value)) } },
  } };
  vm.createContext(correctionContext);
  vm.runInContext(functions.get('updateReserveBorrowing'), correctionContext);
  const fields = { amount: 120, date: '2026-01-01', note: 'Corrected' };
  records.set(potKey, { id: 'pot', currentAmount: 850, borrowings: [{ id: 'loan', amount: 200, date: '2026-01-01', repayments: [{ amount: 50, date: '2026-01-02' }] }] });
  const changePot = (next, remove) => correctionContext.updateReserveBorrowing('savings', 'pot', 'loan', next, remove);
  rejectCommit = true;
  await assert.rejects(changePot(fields), /Rejected/);
  assert.equal(records.get(potKey).currentAmount, 850);
  rejectCommit = false;
  await assert.rejects(changePot({ ...fields, amount: 49 }), /repayments/);
  await assert.rejects(changePot({ ...fields, date: '2026-01-03' }), /after/);
  await assert.rejects(changePot({ ...fields, amount: 2000 }), /Insufficient/);
  await changePot(fields);
  assert.equal(records.get(potKey).currentAmount, 930);
  assert.equal(records.get(potKey).borrowings[0].repayments.length, 1);
  await changePot({}, true);
  assert.equal(records.get(potKey).currentAmount, 1000);
  assert.equal(records.get(potKey).borrowings.length, 0);
  records.set(depositKey, { id: 'deposit', account: 'main', amount: 500 });
  records.set(emergencyKey, { id: 'loan', account: 'main', amount: -200, date: '2026-01-01', repayments: [{ amount: 50, date: '2026-01-02' }] });
  const changeEmergency = (next, remove) => correctionContext.updateReserveBorrowing('emergency', 'main', 'loan', next, remove);
  await assert.rejects(changeEmergency({ ...fields, amount: 600 }), /Insufficient/);
  await changeEmergency(fields);
  assert.equal(records.get(emergencyKey).amount, -120);
  assert.equal(records.get(emergencyKey).repayments.length, 1);
  await changeEmergency({ ...fields, amount: 50 });
  assert.equal(records.get(emergencyKey).returned, true);
  await changeEmergency({}, true);
  assert.equal(records.has(emergencyKey), false);
  assert.equal(records.get(depositKey).amount, 500);
  records.set(emergencyKey, { id: 'loan', account: 'main', amount: -100, date: '2026-01-01', returned: true });
  await assert.rejects(changeEmergency(fields), /previously returned/);
  await changeEmergency({ ...fields, amount: 100 });
  assert.equal(records.get(emergencyKey).returned, true);
  await changeEmergency({}, true);
  assert.equal(records.has(emergencyKey), false);
  console.log('Borrowing edits/deletes preserve repayments, reverse only outstanding savings, reject invalid corrections and commit atomically.');
}
checkBorrowingCorrections().catch(error => { console.error(error); process.exitCode = 1; });

function checkNavigationLayout() {
  assert.doesNotMatch(html, /\.topbar #notification-shortcut \+ #settings-shortcut\s*\{\s*margin-left:\s*-/);
  assert.match(html, /\.topbar #ask-ai-shortcut \{ order: 4; margin-left: auto; \}/);
  assert.match(html, /\.topbar #notification-shortcut \{ order: 5; margin-left: 0; \}/);
  assert.match(html, /\.topbar #settings-shortcut \{ order: 6; margin-left: 0; \}/);
  assert.match(html, /\.topbar \.nav-controls \{ order: 7; margin-left: 0; \}/);
  assert.match(html, /\.topbar #ask-ai-shortcut \{ order: 2; margin-left: auto; width: 44px; height: 44px; \}/);
  assert.match(html, /\.topbar #notification-shortcut \{ order: 3; margin-left: 0; width: 44px; height: 44px; \}/);
  assert.match(html, /\.topbar #settings-shortcut \{ order: 4; margin-left: 0; width: 44px; height: 44px; \}/);
  const classes = new Set(['nav-expanded', 'nav-measuring']);
  const topbar = {
    isConnected: true,
    classList: { remove: (...values) => values.forEach(value => classes.delete(value)) },
  };
  const navContext = {};
  vm.createContext(navContext);
  vm.runInContext(functions.get('updateNavigationLayout'), navContext);
  navContext.updateNavigationLayout(topbar);
  assert.equal(classes.has('nav-expanded'), false);
  assert.equal(classes.has('nav-measuring'), false);
  console.log('Desktop routes stay horizontal while support and install remain in the hamburger menu.');
}
checkNavigationLayout();

function checkMobileNavigation() {
  assert.match(html, /\.mobile-nav \{[^}]*position: fixed; bottom: 0;/);
  assert.match(html, /#nav \.nav-section-title \{ display: none; \}/);
  assert.match(html, /@media \(max-width: 900px\) \{\s*\.topbar \{\s*-webkit-backdrop-filter: none;\s*backdrop-filter: none;\s*\}\s*\}/);
  const makeElement = () => {
    const classes = new Set();
    const attributes = new Map();
    return {
      style: { top: '' }, classes, attributes,
      classList: { add: value => classes.add(value), remove: value => classes.delete(value), contains: value => classes.has(value), toggle: (value, enabled) => enabled ? classes.add(value) : classes.delete(value) },
      setAttribute: (name, value) => attributes.set(name, value),
      removeAttribute: name => attributes.delete(name),
      toggleAttribute: (name, enabled) => enabled ? attributes.set(name, '') : attributes.delete(name),
      getClientRects: () => [1], focus() { this.focused = true; },
    };
  };
  const body = makeElement();
  const topbar = makeElement();
  const content = makeElement();
  const more = makeElement();
  const link = makeElement();
  const nav = makeElement();
  nav.querySelectorAll = () => [link];
  let mobile = true;
  const ui = {};
  const browser = { scrollY: 240, matchMedia: () => ({ matches: mobile }), scrollTo: (_horizontal, vertical) => { browser.scrollY = vertical; } };
  const navContext = {
    WR: { ui }, window: browser,
    document: { body, querySelector: () => topbar, querySelectorAll: () => [more], getElementById: id => ({ nav, content, 'mobile-more-btn': more, 'nav-toggle-btn': more })[id] },
  };
  vm.createContext(navContext);
  vm.runInContext(functions.get('setNavigationOpen'), navContext);
  navContext.setNavigationOpen(true);
  assert.equal(body.classes.has('nav-scroll-locked'), true);
  assert.equal(body.style.top, '-240px');
  assert.equal(content.attributes.has('inert'), true);
  assert.equal(nav.attributes.get('aria-hidden'), 'false');
  assert.equal(more.attributes.get('aria-expanded'), 'true');
  browser.scrollY = 0;
  navContext.setNavigationOpen(true);
  assert.equal(ui._navScrollLock.scrollY, 240);
  navContext.setNavigationOpen(false, true);
  assert.equal(body.classes.has('nav-scroll-locked'), false);
  assert.equal(body.style.top, '');
  assert.equal(browser.scrollY, 240);
  assert.equal(content.attributes.has('inert'), false);
  assert.equal(nav.attributes.get('aria-hidden'), 'true');
  assert.equal(link.attributes.get('tabindex'), '-1');
  assert.equal(more.focused, true);
  navContext.setNavigationOpen(true);
  mobile = false;
  navContext.setNavigationOpen(false);
  assert.equal(body.classes.has('nav-scroll-locked'), false);
  navContext.setNavigationOpen(true);
  assert.equal(body.classes.has('nav-scroll-locked'), false);
  assert.ok(functions.get('renderShell').includes("event.target.closest('a')"));
  assert.ok(html.includes('body, .app-splash, .auth-screen { background: var(--bg); }'));
  console.log('Mobile menu locks and restores page scrolling, hides closed links, and leaves desktop scrolling unlocked.');
}
checkMobileNavigation();

function checkNavigationOutsideClick() {
  let open = true;
  const closed = [];
  const navContext = {
    document: { querySelector: () => ({ classList: { contains: () => open } }) },
    setNavigationOpen: value => { closed.push(value); open = value; },
  };
  vm.createContext(navContext);
  vm.runInContext(functions.get('closeNavigationOnOutsideClick'), navContext);
  navContext.closeNavigationOnOutsideClick({ target: { closest: () => null } });
  assert.deepEqual(closed, [false], 'A click outside the open menu should close it');
  open = true;
  navContext.closeNavigationOnOutsideClick({ target: { closest: selector => selector.includes('#nav') ? {} : null } });
  assert.deepEqual(closed, [false], 'A click inside the menu should not be treated as an outside click');
  open = false;
  navContext.closeNavigationOnOutsideClick({ target: { closest: () => null } });
  assert.deepEqual(closed, [false], 'Clicks while the menu is closed should not change its state');
  console.log('Navigation closes on outside clicks without dismissing clicks inside the menu.');
}
checkNavigationOutsideClick();

async function checkPullRefresh() {
  let user = { uid: 'refresh-user' };
  let reads = 0;
  let renders = 0;
  let duringRead = () => {};
  const refreshContext = {
    navigator: { onLine: true }, window: { location: { pathname: '/dashboard', search: '' } },
    WR: {
      account: { getCurrentUser: () => user },
      saves: { state: { pending: 0 } },
      repos: { sample: { getAll: async options => { assert.equal(options.fresh, true); reads++; duringRead(); return []; } } },
      ui: { reRenderCurrentRoute: async () => { renders++; } },
    },
  };
  vm.createContext(refreshContext);
  vm.runInContext(functions.get('refreshCurrentPage'), refreshContext);
  await refreshContext.refreshCurrentPage();
  assert.equal(reads, 1);
  assert.equal(renders, 1);
  refreshContext.WR.saves.state.pending = 1;
  await refreshContext.refreshCurrentPage();
  assert.equal(reads, 1);
  refreshContext.WR.saves.state.pending = 0;
  user = null;
  await refreshContext.refreshCurrentPage();
  assert.equal(reads, 1);
  user = { uid: 'refresh-user' };
  refreshContext.navigator.onLine = false;
  await assert.rejects(refreshContext.refreshCurrentPage(), /offline/);
  assert.equal(reads, 1);
  refreshContext.navigator.onLine = true;
  duringRead = () => { refreshContext.window.location.pathname = '/settings'; };
  await refreshContext.refreshCurrentPage();
  assert.equal(renders, 1);
  duringRead = () => { user = { uid: 'different-user' }; };
  await refreshContext.refreshCurrentPage();
  assert.equal(renders, 1);
  duringRead = () => { throw new Error('Refresh failed'); };
  await assert.rejects(refreshContext.refreshCurrentPage(), /Refresh failed/);
  assert.equal(renders, 1);
  console.log('Pull refresh requests fresh data, skips pending saves, and handles offline errors and account/route changes.');
}
checkPullRefresh().catch(error => { console.error(error); process.exitCode = 1; });

async function checkPaydayBudget() {
  const documents = new Map();
  const copy = value => JSON.parse(JSON.stringify(value));
  const api = {
    doc: (_database, ...parts) => parts.join('/'),
    runTransaction: async (_database, operation) => {
      const writes = [];
      const result = await operation({
        get: async key => ({ exists: () => documents.has(key), data: () => copy(documents.get(key)) }),
        set: (key, value) => writes.push(() => documents.set(key, copy(value))),
        update: (key, value) => writes.push(() => documents.set(key, { ...documents.get(key), ...copy(value) })),
        delete: key => writes.push(() => documents.delete(key)),
      });
      writes.forEach(write => write());
      return result;
    },
  };
  const paydayContext = { WR: { ui: {}, account: { getCurrentUser: () => ({ uid: 'payday-test' }), getFirestoreApi: () => api, getDb: () => ({}) } } };
  vm.createContext(paydayContext);
  vm.runInContext([functions.get('parseEnteredAmount'), ...['currentMonthKey', 'previousMonthKey', 'nextMonthKey', 'payCycleDates', 'currentBudgetMonth', 'syncBudgetMonth', 'calculatePayCycleFunding', 'calculateBudgetRemainingPercentage', 'calculatePayCycleBudget', 'ensurePaydayRollover', 'confirmPayday', 'savePayCycle', 'savePayAdvance', 'saveSpendingFunds', 'renderSpendingFunds'].map(name => functions.get(name))].join('\n'), paydayContext);
  Object.assign(paydayContext.WR.ui, { payCycleDates: paydayContext.payCycleDates, currentBudgetMonth: paydayContext.currentBudgetMonth, previousMonthKey: paydayContext.previousMonthKey, syncBudgetMonth: paydayContext.syncBudgetMonth, calculatePayCycleFunding: paydayContext.calculatePayCycleFunding, calculatePayCycleBudget: paydayContext.calculatePayCycleBudget });
  const funding = { expectedIncome: 10000, advanceAmount: 2000, fixedAmount: 1500, variableAmount: 500, debtAmount: 1000, allocations: [{ potId: 'holiday', amount: 1000 }] };
  assert.equal(paydayContext.calculatePayCycleFunding(funding).budget, 4000);
  assert.equal(paydayContext.calculatePayCycleFunding(funding).salary, 8000);
  assert.equal(paydayContext.calculatePayCycleFunding({ ...funding, shortfallAmount: 500 }).budget, 3500);
  assert.equal(paydayContext.nextMonthKey('2026-12'), '2027-01');
  assert.equal(paydayContext.previousMonthKey('2027-01'), '2026-12');
  assert.deepEqual(copy(paydayContext.payCycleDates('2027-01')), { start: '2026-12-25', endExclusive: '2027-01-25' });
  assert.equal(paydayContext.payCycleDates('2026-03', 31).start, '2026-02-28');
  assert.equal(paydayContext.payCycleDates('2028-03', { paydayDay: 'last' }).start, '2028-02-29');
  assert.equal(paydayContext.payCycleDates('2026-11', { paydayDay: 25, paydayPreviousFriday: true }).start, '2026-10-23');
  assert.equal(paydayContext.currentBudgetMonth(new Date(2026, 9, 23), { paydayDay: 25 }, [{ month: '2026-11', payDate: '2026-10-23' }]), '2026-11');
  assert.equal(paydayContext.payCycleDates('2026-10', 25, [{ month: '2026-11', payDate: '2026-10-23' }]).endExclusive, '2026-10-23');
  assert.equal(paydayContext.currentBudgetMonth(new Date(2026, 1, 27), { paydayDay: 1, paydayPreviousFriday: true }), '2026-04');
  assert.equal(paydayContext.currentBudgetMonth(new Date(2026, 1, 26), { paydayDay: 1, paydayPreviousFriday: true }), '2026-03');
  vm.runInContext(functions.get('paydayReceiptState'), paydayContext);
  paydayContext.WR.ui.currentMonthKey = paydayContext.currentMonthKey;
  const visibilitySnapshot = { profile: { paydayDay: 25, baseCurrency: 'ZAR' }, payCycles: [], incomeSources: [] };
  const visibility = (date, snapshot = visibilitySnapshot) => paydayContext.paydayReceiptState(snapshot, new Date(`${date}T12:00:00`));
  assert.equal(visibility('2026-10-17').showOnDashboard, false);
  assert.equal(visibility('2026-10-18').showOnDashboard, true);
  assert.equal(visibility('2026-10-24').showOnDashboard, true);
  assert.equal(visibility('2026-10-25').showOnDashboard, true);
  assert.equal(visibility('2026-10-26').showOnDashboard, false);
  assert.equal(visibility('2026-10-18').month, '2026-11');
  const paidEarly = { ...visibilitySnapshot, payCycles: [{ month: '2026-11', payDate: '2026-10-23', receivedDate: '2026-10-23', scheduledPayDate: '2026-10-25' }] };
  assert.equal(visibility('2026-10-23', paidEarly).showOnDashboard, false);
  assert.equal(visibility('2026-10-25', paidEarly).showOnDashboard, false);
  const weekendPay = { ...visibilitySnapshot, profile: { paydayDay: 25, paydayPreviousFriday: true } };
  assert.equal(visibility('2026-10-15', weekendPay).showOnDashboard, false);
  assert.equal(visibility('2026-10-16', weekendPay).showOnDashboard, true);
  assert.equal(visibility('2026-10-23', weekendPay).showOnDashboard, true);
  assert.equal(visibility('2026-10-24', weekendPay).showOnDashboard, false);
  assert.equal(visibility('2028-02-22', { ...visibilitySnapshot, profile: { paydayDay: 'last' } }).showOnDashboard, true);
  assert.equal(visibility('2028-02-21', { ...visibilitySnapshot, profile: { paydayDay: 'last' } }).showOnDashboard, false);
  assert.equal(visibility('2026-10-08', { ...visibilitySnapshot, profile: { paydayDay: 15 } }).showOnDashboard, true);
  const markupContext = { WR: paydayContext.WR, escapeText: context.escapeText, Date: class extends Date { constructor(...args) { super(...(args.length ? args : ['2026-10-10T12:00:00'])); } } };
  vm.createContext(markupContext);
  vm.runInContext(['paydayReceiptState', 'expectedPaydayReceipt', 'renderPaydayReceipt', 'bindPaydayReceipt'].map(name => functions.get(name)).join('\n'), markupContext);
  assert.equal(markupContext.renderPaydayReceipt(visibilitySnapshot, true), '');
  assert.ok(markupContext.renderPaydayReceipt(visibilitySnapshot).includes('id="payday-receipt-form"'));
  assert.doesNotThrow(() => markupContext.bindPaydayReceipt({ querySelector: () => null }, visibilitySnapshot));
  assert.ok(functions.get('renderDashboard').includes('renderPaydayReceipt(s, true)'));
  assert.ok(functions.get('renderIncome').includes('WR.ui.renderPaydayReceipt(snapshot)'));
  const cycles = [{ ...funding, month: '2026-10', payDate: '2026-09-25', confirmed: true }];
  const transactions = [{ date: '2026-09-26', kind: 'spend', amount: 1000 }, { date: '2026-09-27', kind: 'spend', amount: 1500, coveredByBudget: true }];
  const advances = [{ receivedDate: '2026-09-20', amount: 2000 }];
  const accounts = [{ year: 2026, startingBalance: 500 }];
  const budget = paydayContext.calculatePayCycleBudget(accounts, transactions, cycles, advances, '2026-10', 25, '2026-10-24');
  assert.equal(budget.carryOver, 2500);
  assert.equal(budget.remaining, 1500);
  assert.equal(budget.spent, 2500);
  assert.equal(paydayContext.calculateBudgetRemainingPercentage(10000, 7000), 70);
  assert.equal(paydayContext.calculateBudgetRemainingPercentage(0, 7000), 0);
  assert.equal(paydayContext.calculateBudgetRemainingPercentage(10000, -500), 0);
  assert.equal(paydayContext.calculateBudgetRemainingPercentage(10000, 12000), 100);
  const percentageBudget = paydayContext.calculatePayCycleBudget([], [{ date: '2026-09-26', kind: 'spend', amount: 1500 }, { date: '2026-09-27', kind: 'add', amount: 500 }], cycles, [], '2026-10', 25, '2026-10-24');
  assert.equal(percentageBudget.remaining, 3000);
  assert.equal(percentageBudget.available, 4500);
  assert.equal(percentageBudget.remainingPct, 3000 / 4500 * 100);
  assert.equal(percentageBudget.available - percentageBudget.remaining, percentageBudget.spent);
  const withBuffer = paydayContext.calculatePayCycleBudget(accounts, transactions, [{ ...cycles[0], bufferAmount: 2000 }], advances, '2026-10', 25, '2026-10-24');
  assert.equal(withBuffer.remaining, budget.remaining + 2000);
  assert.equal(withBuffer.funding, 6000);
  assert.equal(withBuffer.available, budget.available + 2000);
  assert.equal(paydayContext.calculatePayCycleFunding({ ...funding, bufferAmount: 2000 }).totalIncome, 8000);
  const linked = paydayContext.calculatePayCycleBudget(accounts, [...transactions, { id: 'receipt', date: '2026-09-20', kind: 'add', amount: 2000 }], cycles, [{ ...advances[0], transactionId: 'receipt' }], '2026-10', 25, '2026-10-24');
  assert.equal(linked.remaining, budget.remaining);
  const next = paydayContext.calculatePayCycleBudget(accounts, [...transactions, { date: '2026-10-25', kind: 'spend', amount: 500 }], [...cycles, { ...funding, expectedIncome: 8000, month: '2026-11', payDate: '2026-10-25', confirmed: true }], advances, '2026-11', 25, '2026-11-01');
  assert.equal(next.carryOver, 4000);
  assert.equal(next.remaining, 1500);
  const onlyBudget = paydayContext.calculatePayCycleBudget(accounts, transactions, [], [], '2026-10', 25, '2026-10-24', 4000);
  assert.equal(onlyBudget.remaining, 1500);
  assert.equal(onlyBudget.available, 4000);
  const lockedCycle = { ...cycles[0], rolloverApplied: true, rolloverAvailable: 1500, bufferAmount: 1000 };
  const locked = paydayContext.calculatePayCycleBudget([{ year: 2026, startingBalance: 99999 }], transactions, [lockedCycle], [], '2026-10', 25, '2026-10-24');
  assert.equal(locked.carryOver, 1500);
  assert.equal(locked.funding, 5000);
  assert.equal(locked.remaining, 2500);
  const following = paydayContext.calculatePayCycleBudget([], transactions, [lockedCycle], [], '2026-11', 25, '2026-11-01');
  assert.equal(following.carryOver, 3000);
  const deficitCycle = { ...cycles[0], rolloverApplied: true, rolloverAvailable: -500, shortfallAmount: 500 };
  const deficitNext = paydayContext.calculatePayCycleBudget([], [], [deficitCycle], [], '2026-11', 25, '2026-11-01');
  assert.equal(deficitNext.carryOver, 3500);
  assert.equal(paydayContext.syncBudgetMonth(new Date(2026, 11, 24, 23, 59)), false);
  paydayContext.WR.ui._dayMonth = '2026-12';
  paydayContext.WR.ui._paydayMonth = '2026-11';
  paydayContext.WR.ui._transactionsMonth = '2026-12';
  assert.equal(paydayContext.syncBudgetMonth(new Date(2026, 11, 25)), true);
  assert.equal(paydayContext.WR.ui._dayMonth, '2027-01');
  assert.equal(paydayContext.WR.ui._paydayMonth, '2026-11');
  assert.equal(paydayContext.WR.ui._transactionsMonth, '2027-01');
  assert.equal(paydayContext.syncBudgetMonth(new Date(2026, 11, 25)), false);
  assert.equal(paydayContext.calculatePayCycleBudget([], [{ date: '2026-09-26', kind: 'spend', amount: 6000 }], cycles, [], '2026-10', 25, '2026-10-24').remaining, -2000);
  assert.equal(paydayContext.calculatePayCycleBudget([], [{ date: '2026-10-25', kind: 'spend', amount: 100 }], cycles, [], '2026-10', 25, '2026-10-24').remaining, 4000);
  assert.equal(paydayContext.calculatePayCycleBudget([], [], [{ ...cycles[0], confirmed: false }], [], '2026-10', 25, '2026-10-24').funding, 0);

  const base = 'users/payday-test/';
  for (const boundary of [
    { instant: '2026-10-19T22:30:00Z', offset: 120, today: '2026-10-20', tomorrow: '2026-10-21' },
    { instant: '2026-10-20T03:30:00Z', offset: -420, today: '2026-10-19', tomorrow: '2026-10-20' },
    { instant: '2026-12-31T22:30:00Z', offset: 120, today: '2027-01-01', tomorrow: '2027-01-02' },
    { instant: '2027-01-01T03:30:00Z', offset: -420, today: '2026-12-31', tomorrow: '2027-01-01' },
  ]) {
    class BoundaryDate extends Date {
      constructor(...args) { super(...(args.length ? args : [boundary.instant])); }
      getFullYear() { return new Date(this.getTime() + boundary.offset * 60000).getUTCFullYear(); }
      getMonth() { return new Date(this.getTime() + boundary.offset * 60000).getUTCMonth(); }
      getDate() { return new Date(this.getTime() + boundary.offset * 60000).getUTCDate(); }
    }
    const boundaryMonth = boundary.today.slice(0, 7);
    const boundaryPath = `users/timezone-test/payCycles/${boundaryMonth}`;
    const boundaryContext = {
      Date: BoundaryDate,
      WR: {
        account: { ...paydayContext.WR.account, getCurrentUser: () => ({ uid: 'timezone-test' }) },
        ui: { ...paydayContext.WR.ui, currentBudgetMonth: () => boundaryMonth },
      },
    };
    vm.createContext(boundaryContext);
    vm.runInContext(functions.get('savePayCycle'), boundaryContext);
    const boundaryFields = { expectedIncome: 1000, fixedAmount: 0, variableAmount: 0, debtAmount: 0, confirmed: true };
    documents.set(boundaryPath, { payDate: boundary.today, receivedDate: boundary.today, receivedAmount: 1000, allocations: [], confirmed: true, rolloverApplied: true, rolloverAvailable: 500 });
    await boundaryContext.savePayCycle(boundaryMonth, boundaryFields);
    assert.equal(documents.get(boundaryPath).payDate, boundary.today);
    assert.equal(documents.get(boundaryPath).receivedDate, boundary.today);
    const boundaryIncome = { sources: [], profileId: 'timezone-profile', availableBuffer: 500 };
    await boundaryContext.savePayCycle(boundaryMonth, { ...boundaryFields, incomeTable: { ...boundaryIncome, openingBuffer: 500 } });
    assert.equal(documents.get(boundaryPath).confirmed, true);
    await boundaryContext.savePayCycle(boundaryMonth, { ...boundaryFields, incomeTable: { ...boundaryIncome, addFunds: { id: 'midnight-deposit', amount: 10 } } });
    assert.equal(documents.get(boundaryPath).bufferDeposits['midnight-deposit'].date, boundary.today);
    assert.equal(documents.get(boundaryPath).confirmed, true);
    documents.set(boundaryPath, { payDate: boundary.tomorrow, allocations: [] });
    await assert.rejects(() => boundaryContext.savePayCycle(boundaryMonth, boundaryFields), /future payday/);
    await assert.rejects(() => boundaryContext.savePayCycle(boundaryMonth, { ...boundaryFields, confirmed: false, incomeTable: { ...boundaryIncome, openingBuffer: 0 } }), /after this pay cycle starts/);
    await boundaryContext.savePayCycle(boundaryMonth, { ...boundaryFields, confirmed: false });
    assert.equal(documents.get(boundaryPath).confirmed, false);
    documents.delete(boundaryPath);
  }
  console.log('Pay-cycle local midnight/year boundaries accept today, date buffer deposits locally and reject genuine future confirmations.');
  const fundsPath = base + 'dayToDayTransactions/funds-example';
  const fundsEntry = { date: '2026-09-27', description: 'Cash already held', amount: 300 };
  await paydayContext.saveSpendingFunds('2026-10', 'funds-example', fundsEntry);
  await paydayContext.saveSpendingFunds('2026-10', 'funds-example', fundsEntry);
  assert.equal([...documents.keys()].filter(key => key === fundsPath).length, 1);
  assert.equal(documents.get(fundsPath).kind, 'add');
  const exampleCycle = { month: '2026-10', expectedIncome: 2000, bufferAmount: 500, payDate: '2026-09-25', confirmed: true, rolloverApplied: true, rolloverAvailable: 1000 };
  const exampleSpending = { date: '2026-09-28', kind: 'spend', amount: 2400 };
  const exampleBudget = () => paydayContext.calculatePayCycleBudget([], [documents.get(fundsPath), exampleSpending], [exampleCycle], [], '2026-10', 25, '2026-10-24');
  assert.equal(exampleBudget().available, 2800);
  assert.equal(exampleBudget().remaining, 400);
  assert.equal(exampleBudget().spent, 2400);
  assert.equal(paydayContext.calculatePayCycleFunding(exampleCycle).totalIncome, 2000);
  assert.equal(paydayContext.calculatePayCycleFunding({ ...exampleCycle, bufferAmount: 900, shortfallAmount: 100, savingsAmount: 200 }).totalIncome, 2000);
  assert.equal(paydayContext.calculatePayCycleBudget([], [documents.get(fundsPath), exampleSpending], [exampleCycle], [], '2026-11', 25, '2026-11-01').carryOver, 900);
  await paydayContext.saveSpendingFunds('2026-10', 'funds-example', { ...fundsEntry, amount: 350 }, 'edit');
  assert.equal(exampleBudget().remaining, 450);
  await assert.rejects(() => paydayContext.saveSpendingFunds('2026-10', 'funds-example', fundsEntry), /already exists/);
  await assert.rejects(() => paydayContext.saveSpendingFunds('2026-10', 'funds-invalid', { ...fundsEntry, date: '2026-09-24' }), /valid date/);
  await assert.rejects(() => paydayContext.saveSpendingFunds('2026-10', 'funds-invalid', { ...fundsEntry, date: '2026-09-31' }), /valid date/);
  await assert.rejects(() => paydayContext.saveSpendingFunds('2026-10', 'funds-invalid', { ...fundsEntry, date: '2099-01-01' }), /valid date/);
  await assert.rejects(() => paydayContext.saveSpendingFunds('2026-10', 'funds-invalid', { ...fundsEntry, amount: 0.001 }), /greater than zero/);
  await assert.rejects(() => paydayContext.saveSpendingFunds('2026-10', 'funds-invalid', { ...fundsEntry, amount: -1 }), /greater than zero/);
  await assert.rejects(() => paydayContext.saveSpendingFunds('2026-10', 'funds-invalid', { ...fundsEntry, description: ' ' }), /source/);
  await assert.rejects(() => paydayContext.saveSpendingFunds('2026-11', 'funds-example', {}, 'delete'), /different budget period/);
  documents.set(fundsPath, { ...documents.get(fundsPath), paydayAdvanceId: 'linked-advance' });
  await assert.rejects(() => paydayContext.saveSpendingFunds('2026-10', 'funds-example', fundsEntry, 'edit'), /managed on Income/);
  await assert.rejects(() => paydayContext.saveSpendingFunds('2026-10', 'funds-example', {}, 'delete'), /managed on Income/);
  const inPeriodAdvance = { receivedDate: '2026-09-27', amount: 300, transactionId: 'funds-example' };
  assert.equal(paydayContext.calculatePayCycleBudget([], [documents.get(fundsPath), exampleSpending], [exampleCycle], [inPeriodAdvance], '2026-10', 25, '2026-10-24').added, 350);
  assert.equal(paydayContext.calculatePayCycleBudget([], [exampleSpending], [exampleCycle], [{ ...inPeriodAdvance, transactionId: '' }], '2026-10', 25, '2026-10-24').added, 300);
  documents.set(fundsPath, { ...documents.get(fundsPath), paydayAdvanceId: '' });
  const runTransaction = api.runTransaction;
  api.runTransaction = async () => { throw new Error('Commit rejected'); };
  await assert.rejects(() => paydayContext.saveSpendingFunds('2026-10', 'funds-example', { ...fundsEntry, amount: 999 }, 'edit'), /Commit rejected/);
  assert.equal(documents.get(fundsPath).amount, 350);
  api.runTransaction = runTransaction;
  await paydayContext.saveSpendingFunds('2026-10', 'funds-example', {}, 'delete');
  await paydayContext.saveSpendingFunds('2026-10', 'funds-example', {}, 'delete');
  assert.equal(documents.has(fundsPath), false);
  await assert.rejects(() => paydayContext.saveSpendingFunds('2026-10', 'funds-example', fundsEntry, 'edit'), /no longer exists/);
  const today = new Date();
  const payDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-25`;
  const past = new Date(today.getFullYear(), today.getMonth() - 2, 25);
  const month = paydayContext.currentBudgetMonth(past);
  const earlierDate = new Date(past.getFullYear(), past.getMonth(), 20);
  const receivedDate = `${earlierDate.getFullYear()}-${String(earlierDate.getMonth() + 1).padStart(2, '0')}-20`;
  const earlierPayday = paydayContext.payCycleDates(month).start;
  documents.set(base + 'savingsPots/holiday', { currentAmount: 500, archived: false });
  documents.set(base + 'savingsPots/buffer', { currentAmount: 100, archived: false });
  await paydayContext.savePayAdvance('advance', { amount: 2000, receivedDate, payDate: earlierPayday });
  await paydayContext.savePayAdvance('advance', { amount: 2000, receivedDate, payDate: earlierPayday });
  assert.equal(documents.get(base + 'payCycles/' + month).advanceAmount, 2000);
  await paydayContext.savePayCycle(month, { ...funding, confirmed: false });
  assert.equal(documents.get(base + 'savingsPots/holiday').currentAmount, 500);
  await paydayContext.savePayCycle(month, { ...funding, confirmed: true });
  await paydayContext.savePayCycle(month, { ...funding, confirmed: true });
  assert.equal(documents.get(base + 'savingsPots/holiday').currentAmount, 1500);
  await assert.rejects(() => paydayContext.savePayAdvance('advance', {}, true), /Unconfirm/);
  await paydayContext.savePayCycle(month, { ...funding, allocations: [{ potId: 'buffer', amount: 700 }], confirmed: true });
  assert.equal(documents.get(base + 'savingsPots/holiday').currentAmount, 500);
  assert.equal(documents.get(base + 'savingsPots/buffer').currentAmount, 800);
  documents.set(base + 'savingsPots/buffer', { currentAmount: 0, archived: false });
  await assert.rejects(() => paydayContext.savePayCycle(month, { ...funding, allocations: [], confirmed: false }), /Cannot reverse/);
  assert.equal(documents.get(base + 'payCycles/' + month).confirmed, true);
  documents.set(base + 'savingsPots/buffer', { currentAmount: 800, archived: false });
  await paydayContext.savePayCycle(month, { ...funding, allocations: [], confirmed: false });
  assert.equal(documents.get(base + 'savingsPots/buffer').currentAmount, 100);
  await paydayContext.savePayAdvance('advance', {}, true);
  assert.equal(documents.get(base + 'payCycles/' + month).advanceAmount, 0);
  paydayContext.WR.ui._paydayProfile = 25;
  const advanceReceivedDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const futurePayday = new Date(today.getFullYear(), today.getMonth(), 25);
  if (futurePayday <= today) futurePayday.setMonth(futurePayday.getMonth() + 1);
  const futurePayDate = `${futurePayday.getFullYear()}-${String(futurePayday.getMonth() + 1).padStart(2, '0')}-${String(futurePayday.getDate()).padStart(2, '0')}`;
  const futureBudgetMonth = paydayContext.currentMonthKey(new Date(futurePayday.getFullYear(), futurePayday.getMonth() + 1, 1));
  const activeBudgetMonth = paydayContext.previousMonthKey(futureBudgetMonth);
  await paydayContext.savePayAdvance('future-cycle-advance', { amount: 1200, receivedDate: advanceReceivedDate, payDate: futurePayDate });
  const futureAdvanceCycle = documents.get(base + 'payCycles/' + futureBudgetMonth);
  assert.equal(futureAdvanceCycle.advanceAmount, 1200);
  assert.equal(futureAdvanceCycle.confirmed, false);
  const activeCycle = { month: activeBudgetMonth, payDate: paydayContext.payCycleDates(activeBudgetMonth, 25, []).start, confirmed: true, receivedDate: advanceReceivedDate };
  const mappedCycles = [activeCycle, futureAdvanceCycle];
  const futureAdvance = documents.get(base + 'payAdvances/future-cycle-advance');
  assert.equal(paydayContext.currentBudgetMonth(today, 25, mappedCycles), activeBudgetMonth);
  const activeBudget = paydayContext.calculatePayCycleBudget([], [], mappedCycles, [futureAdvance], activeBudgetMonth, 25, advanceReceivedDate, 10000);
  assert.equal(activeBudget.funding, 10000);
  assert.equal(activeBudget.added, 1200);
  assert.equal(paydayContext.calculatePayCycleBudget([], [], mappedCycles, [futureAdvance], futureBudgetMonth, 25, advanceReceivedDate, 10000).funding, 0);
  const noAdvanceFunding = paydayContext.calculatePayCycleFunding({ expectedIncome: 10000, advanceAmount: 0, savingsAmount: 1000, fixedAmount: 1500, variableAmount: 500, debtAmount: 700 });
  const advanceFunding = paydayContext.calculatePayCycleFunding({ expectedIncome: 10000, advanceAmount: 1200, savingsAmount: 1000, fixedAmount: 1500, variableAmount: 500, debtAmount: 700 });
  assert.equal(noAdvanceFunding.salary, 10000);
  assert.equal(noAdvanceFunding.budget, 6300);
  assert.equal(advanceFunding.salary, 8800);
  assert.equal(advanceFunding.budget, 5100);
  await paydayContext.savePayAdvance('future-cycle-advance', {}, true);
  await assert.rejects(() => paydayContext.savePayCycle(month, { ...funding, allocations: [{ potId: 'missing', amount: 100 }], confirmed: true }), /no longer exists/);
  const futureMonth = paydayContext.currentBudgetMonth(new Date(today.getFullYear() + 1, today.getMonth(), 25));
  await assert.rejects(() => paydayContext.savePayCycle(futureMonth, { ...funding, confirmed: true }), /future payday/);
  documents.set(base + 'dayToDayTransactions/receipt', { date: receivedDate, kind: 'add', amount: 100 });
  await paydayContext.savePayAdvance('linked', { amount: 100, receivedDate, payDate: earlierPayday, transactionId: 'receipt' });
  assert.equal(documents.get(base + 'dayToDayTransactions/receipt').paydayAdvanceId, 'linked');
  await assert.rejects(() => paydayContext.savePayAdvance('duplicate-link', { amount: 100, receivedDate, payDate: earlierPayday, transactionId: 'receipt' }), /already be linked/);
  await paydayContext.savePayAdvance('linked', {}, true);
  assert.equal(documents.get(base + 'dayToDayTransactions/receipt').amount, 100);
  assert.equal(documents.get(base + 'dayToDayTransactions/receipt').paydayAdvanceId, '');
  await assert.rejects(() => paydayContext.savePayAdvance('invalid', { amount: 100, receivedDate: '2026-02-30', payDate }), /positive advance/);
  Object.assign(paydayContext.WR.ui, { isActiveForMonth: () => true, monthlyAmountFromFrequency: amount => Number(amount) });
  documents.set(base + 'incomeSources/salary', { id: 'salary', year: Number(month.slice(0, 4)), name: 'Salary', amount: 10000, frequency: 'monthly' });
  documents.set(base + 'incomeSources/claim', { id: 'claim', year: Number(month.slice(0, 4)), name: 'Claim', amount: 500, frequency: 'monthly' });
  const tableFields = { fixedAmount: 1500, variableAmount: 500, debtAmount: 700, incomeTable: { sources: [{ id: 'salary' }, { id: 'claim' }], sourceId: 'salary', availableBuffer: 2000, bufferAmount: 1000, adjustment: { advanceAmount: 2000, savingsAmount: 1000 } } };
  await paydayContext.savePayCycle(month, tableFields);
  await paydayContext.savePayCycle(month, tableFields);
  assert.equal(documents.get(base + 'savingsPots/holiday').currentAmount, 500);
  const tableCycle = documents.get(base + 'payCycles/' + month);
  assert.equal(tableCycle.mode, 'income-table');
  assert.equal(tableCycle.expectedIncome, 10500);
  assert.equal(paydayContext.calculatePayCycleFunding(tableCycle).totalIncome, 8500);
  assert.equal(paydayContext.calculatePayCycleFunding(tableCycle).budget, 5800);
  await paydayContext.savePayCycle(month, { fixedAmount: 1500, variableAmount: 500, debtAmount: 700, incomeTable: { sources: [{ id: 'salary' }, { id: 'claim' }], sourceId: 'claim', availableBuffer: 2000, adjustment: { advanceAmount: 100, allocations: [] } } });
  assert.equal(documents.get(base + 'payCycles/' + month).advanceAmount, 2100);
  assert.equal(documents.get(base + 'payCycles/' + month).sourceAdjustments.salary.savingsAmount, 1000);
  await assert.rejects(() => paydayContext.savePayCycle(month, { fixedAmount: 1500, variableAmount: 500, debtAmount: 700, incomeTable: { sources: [{ id: 'salary' }, { id: 'claim' }], sourceId: 'salary', sourceFields: { amount: 100 }, availableBuffer: 2000 } }), /Advances exceed/);
  assert.equal(documents.get(base + 'incomeSources/salary').amount, 10000);
  await assert.rejects(() => paydayContext.savePayCycle(month, { fixedAmount: 1500, variableAmount: 500, debtAmount: 700, incomeTable: { sources: [{ id: 'salary' }, { id: 'claim' }], availableBuffer: 2000, bufferAmount: 2001 } }), /Buffer exceeds/);
  await paydayContext.savePayCycle(month, { fixedAmount: 1500, variableAmount: 500, debtAmount: 700, incomeTable: { sources: [{ id: 'salary' }, { id: 'claim' }], sourceId: 'salary', adjustment: { savingsAmount: 0 }, availableBuffer: 2000 } });
  assert.equal(documents.get(base + 'savingsPots/holiday').currentAmount, 500);
  assert.equal(documents.get(base + 'payCycles/' + month).savingsAmount, 0);
  documents.set(base + 'payCycles/' + month, { ...tableCycle, savingsAmount: undefined, allocations: [{ potId: 'holiday', amount: 1000 }], sourceAdjustments: { salary: { advanceAmount: 2000, allocations: [{ potId: 'holiday', amount: 1000 }] } } });
  documents.set(base + 'savingsPots/holiday', { currentAmount: 1500, archived: false });
  await paydayContext.savePayCycle(month, { fixedAmount: 1500, variableAmount: 500, debtAmount: 700, incomeTable: { sources: [{ id: 'salary' }, { id: 'claim' }], sourceId: 'salary', adjustment: { savingsAmount: 700 }, availableBuffer: 2000 } });
  assert.equal(documents.get(base + 'savingsPots/holiday').currentAmount, 1500);
  assert.equal(documents.get(base + 'payCycles/' + month).savingsAmount, 700);
  assert.equal(documents.get(base + 'payCycles/' + month).legacySavingsAllocations[0].amount, 1000);
  paydayContext.WR.repos = { incomeSources: { getAll: async () => [documents.get(base + 'incomeSources/salary'), documents.get(base + 'incomeSources/claim')] } };
  paydayContext.WR.financial = { calculateTotalMinPayments: context.calculateTotalMinPayments, calculateMonthDebtPayments: context.calculateMonthDebtPayments };
  paydayContext.WR.ui._activeBudgetMonth = undefined;
  documents.set(base + 'userProfile/profile', { id: 'profile', baseCurrency: 'ZAR', autoUseBuffer: false });
  const rolloverData = { profile: { id: 'profile', baseCurrency: 'ZAR' }, incomeSources: [{ id: 'roll-salary', year: 2026, amount: 10000, frequency: 'monthly' }], fixedExpenses: [], budgetLines: [], debts: [], exchangeRates: [], accounts: [], transactions: [{ date: '2026-10-24', kind: 'spend', amount: 2500 }, { date: '2026-10-25', kind: 'spend', amount: 999 }], cycles: [{ ...funding, month: '2026-10', payDate: '2026-09-25', confirmed: true }], advances: [] };
  assert.equal(await paydayContext.ensurePaydayRollover(rolloverData, '2026-11', '2026-10-24'), undefined);
  documents.delete(base + 'payCycles/2026-11');
  const manualRollover = await paydayContext.ensurePaydayRollover(rolloverData, '2026-11', '2026-10-25');
  assert.equal(manualRollover.rolloverAvailable, 1500);
  assert.equal(manualRollover.bufferAmount, 0);
  assert.equal(manualRollover.confirmed, false, 'Automatic rollover must remain planned until salary is confirmed');
  assert.equal(paydayContext.calculatePayCycleBudget([], [], [manualRollover], [], '2026-11', 25, '2026-10-25').funding, 0);
  const repeatRollover = await paydayContext.ensurePaydayRollover({ ...rolloverData, accounts: [{ year: 2026, startingBalance: 9999 }] }, '2026-11', '2026-10-25');
  assert.equal(repeatRollover.rolloverAvailable, 1500);
  assert.equal(repeatRollover.bufferAmount, 0);
  documents.delete(base + 'payCycles/2026-11');
  documents.set(base + 'userProfile/profile', { id: 'profile', baseCurrency: 'ZAR', autoUseBuffer: true });
  const autoRollover = await paydayContext.ensurePaydayRollover(rolloverData, '2026-11', '2026-10-25');
  assert.equal(autoRollover.bufferAmount, 1500);
  assert.equal(paydayContext.calculatePayCycleFunding(autoRollover).budget, 11500);
  documents.delete(base + 'payCycles/2026-11');
  const negativeRollover = await paydayContext.ensurePaydayRollover({ ...rolloverData, transactions: [{ date: '2026-10-24', kind: 'spend', amount: 4500 }] }, '2026-11', '2026-10-25');
  assert.equal(negativeRollover.rolloverAvailable, -500);
  assert.equal(negativeRollover.bufferAmount, 0);
  assert.equal(negativeRollover.shortfallAmount, 500);
  assert.equal(paydayContext.calculatePayCycleFunding(negativeRollover).budget, 9500);
  documents.delete(base + 'payCycles/2026-11');
  const correctedRollover = await paydayContext.ensurePaydayRollover({
    ...rolloverData,
    transactions: [{ date: '2026-10-24', kind: 'spend', amount: 4500 }],
    cycles: [{ ...funding, extraFundsAdjustment: -2150, month: '2026-10', payDate: '2026-09-25', confirmed: true }],
  }, '2026-11', '2026-10-25');
  assert.equal(correctedRollover.rolloverAvailable, -2650);
  assert.equal(correctedRollover.shortfallAmount, 2650);
  assert.equal(paydayContext.calculatePayCycleFunding(correctedRollover).budget, 7350);
  documents.delete(base + 'payCycles/2026-11');
  const yearRollover = await paydayContext.ensurePaydayRollover({ ...rolloverData, incomeSources: [{ id: 'new-year-salary', year: 2027, amount: 10000, frequency: 'monthly' }], transactions: [], cycles: [{ ...funding, month: '2026-12', payDate: '2026-11-25', confirmed: true }] }, '2027-01', '2026-12-25');
  assert.equal(yearRollover.rolloverSourceMonth, '2026-12');
  assert.equal(yearRollover.rolloverAvailable, 4000);
  const correction = { fixedAmount: 0, variableAmount: 0, debtAmount: 0, incomeTable: { sources: [{ id: 'salary' }, { id: 'claim' }], profileId: 'profile', availableBuffer: 4000, openingBuffer: 0 } };
  await paydayContext.savePayCycle(month, correction);
  assert.equal(documents.get(base + 'payCycles/' + month).rolloverAvailable, 0);
  assert.equal(documents.get(base + 'payCycles/' + month).bufferAmount, 0);
  assert.equal(documents.get(base + 'payCycles/' + month).shortfallAmount, 0);
  assert.equal(documents.get(base + 'payCycles/' + month).bufferCorrected, true);
  await paydayContext.savePayCycle(month, { ...correction, incomeTable: { ...correction.incomeTable, openingBuffer: 1200 } });
  assert.equal(documents.get(base + 'payCycles/' + month).bufferAmount, 1200);
  documents.set(base + 'userProfile/profile', { id: 'profile', baseCurrency: 'ZAR', autoUseBuffer: false });
  await paydayContext.savePayCycle(month, { ...correction, incomeTable: { ...correction.incomeTable, openingBuffer: 500 } });
  assert.equal(documents.get(base + 'payCycles/' + month).bufferAmount, 500);
  await paydayContext.savePayCycle(month, { ...correction, incomeTable: { ...correction.incomeTable, openingBuffer: -250 } });
  assert.equal(documents.get(base + 'payCycles/' + month).bufferAmount, 0);
  assert.equal(documents.get(base + 'payCycles/' + month).shortfallAmount, 250);
  await assert.rejects(() => paydayContext.savePayCycle(month, { ...correction, incomeTable: { ...correction.incomeTable, openingBuffer: 'invalid' } }), /valid buffer/);
  const depositMonth = paydayContext.currentBudgetMonth();
  const depositPath = base + 'payCycles/' + depositMonth;
  documents.set(depositPath, { id: depositMonth, month: depositMonth, payDate: paydayContext.payCycleDates(depositMonth).start, mode: 'income-table', confirmed: true, expectedIncome: 10500, advanceAmount: 0, savingsAmount: 0, fixedAmount: 1500, variableAmount: 500, debtAmount: 600, rolloverApplied: true, rolloverAvailable: 1000, bufferAmount: 400, sourceAdjustments: {} });
  const depositFields = { fixedAmount: 1500, variableAmount: 500, debtAmount: 600, incomeTable: { sources: [{ id: 'salary' }, { id: 'claim' }], profileId: 'profile', availableBuffer: 1000, addFunds: { id: 'funds-one', amount: 500 } } };
  await paydayContext.savePayCycle(depositMonth, depositFields);
  await paydayContext.savePayCycle(depositMonth, depositFields);
  assert.equal(documents.get(depositPath).rolloverAvailable, 1500);
  assert.equal(documents.get(depositPath).bufferAmount, 400);
  assert.equal(Object.keys(documents.get(depositPath).bufferDeposits).length, 1);
  assert.equal(documents.get(base + 'savingsPots/holiday').currentAmount, 1500);
  await assert.rejects(() => paydayContext.savePayCycle(depositMonth, { ...depositFields, incomeTable: { ...depositFields.incomeTable, addFunds: { id: 'zero-funds', amount: 0 } } }), /greater than zero/);
  await assert.rejects(() => paydayContext.savePayCycle(depositMonth, { ...depositFields, incomeTable: { ...depositFields.incomeTable, addFunds: { id: 'negative-funds', amount: -100 } } }), /zero or greater/);
  documents.set(base + 'userProfile/profile', { id: 'profile', baseCurrency: 'ZAR', autoUseBuffer: true });
  await paydayContext.savePayCycle(depositMonth, { ...depositFields, incomeTable: { ...depositFields.incomeTable, addFunds: { id: 'funds-two', amount: 250 } } });
  assert.equal(documents.get(depositPath).rolloverAvailable, 1750);
  assert.equal(documents.get(depositPath).bufferAmount, 1750);
  documents.set(depositPath, { ...documents.get(depositPath), rolloverAvailable: -300, bufferAmount: 0, shortfallAmount: 300 });
  await paydayContext.savePayCycle(depositMonth, { ...depositFields, incomeTable: { ...depositFields.incomeTable, addFunds: { id: 'cover-shortfall', amount: 200 } } });
  assert.equal(documents.get(depositPath).rolloverAvailable, -100);
  assert.equal(documents.get(depositPath).shortfallAmount, 100);
  assert.equal(documents.get(depositPath).bufferAmount, 0);
  paydayContext.WR.ui.buildSnapshot = async () => ({ cashflow: { fixedExpenses: 1500, variableExpenses: 500 }, debts: [{ currency: 'ZAR', currentBalance: 10000, minPayment: 600, paymentFrequency: 'monthly' }], exchangeRates: [], profile: { baseCurrency: 'ZAR' }, payCycleBudget: { carryOver: 2000 }, debtPayments: [{ month, amount: 9999 }] });
  vm.runInContext(functions.get('saveIncomeBudget'), paydayContext);
  await paydayContext.saveIncomeBudget(month);
  assert.equal(documents.get(base + 'payCycles/' + month).debtAmount, 600);
  const receiptStores = ['userProfile', 'incomeSources', 'fixedExpenses', 'budgetLines', 'debts', 'exchangeRates', 'dayToDayAccounts', 'dayToDayTransactions', 'payCycles', 'payAdvances'];
  paydayContext.WR.repos = Object.fromEntries(receiptStores.map(store => [store, { getAll: async () => [...documents.entries()].filter(([key]) => key.startsWith(base + store + '/')).map(([, record]) => copy(record)) }]));
  const receiptDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const receiptProfile = { id: 'profile', baseCurrency: 'ZAR', paydayDay: 'last', autoUseBuffer: false };
  documents.clear();
  documents.set(base + 'userProfile/profile', receiptProfile);
  const earlyMonth = paydayContext.currentMonthKey(new Date(today.getFullYear(), today.getMonth() + 1, 1));
  const precedingMonth = paydayContext.previousMonthKey(earlyMonth);
  const receiptSources = [
    { id: 'receipt-salary', year: Number(earlyMonth.slice(0, 4)), amount: 30570.52, frequency: 'monthly', startMonth: earlyMonth, endMonth: earlyMonth },
    { id: 'receipt-claim', year: Number(earlyMonth.slice(0, 4)), amount: 799, frequency: 'monthly', startMonth: earlyMonth, endMonth: earlyMonth },
  ];
  receiptSources.forEach(source => documents.set(base + 'incomeSources/' + source.id, source));
  documents.set(base + 'payCycles/' + precedingMonth, { id: precedingMonth, month: precedingMonth, payDate: paydayContext.payCycleDates(precedingMonth, receiptProfile).start, ...funding, allocations: [], confirmed: true, rolloverApplied: true, rolloverAvailable: 0 });
  const receipt = await paydayContext.confirmPayday(earlyMonth, receiptDate, 8500);
  assert.equal(receipt.receivedDate, receiptDate);
  assert.equal(receipt.receivedAmount, 8500);
  assert.equal(receipt.payDate, receiptDate);
  assert.equal(receipt.scheduledPayDate, paydayContext.payCycleDates(earlyMonth, receiptProfile, []).start);
  assert.equal(receipt.expectedIncome, 8500);
  await paydayContext.savePayCycle(earlyMonth, {
    fixedAmount: 0, variableAmount: 0, debtAmount: 0,
    incomeTable: { sources: receiptSources, profileId: 'profile', availableBuffer: 0, openingBuffer: -1557 },
  });
  const correctedReceipt = documents.get(base + 'payCycles/' + earlyMonth);
  assert.equal(correctedReceipt.expectedIncome, 8500);
  assert.equal(correctedReceipt.advanceAmount, 0);
  assert.equal(paydayContext.calculatePayCycleFunding(correctedReceipt).salary, 8500);
  assert.equal(correctedReceipt.rolloverAvailable, -1557);
  assert.equal(correctedReceipt.shortfallAmount, 1557);
  assert.equal(paydayContext.currentBudgetMonth(today), earlyMonth);
  assert.equal(paydayContext.payCycleDates(precedingMonth).endExclusive, receiptDate);
  const beforeRepeat = copy([...documents.entries()]);
  await paydayContext.confirmPayday(earlyMonth, receiptDate, 8500);
  assert.deepEqual(copy([...documents.entries()]), beforeRepeat);
  await assert.rejects(() => paydayContext.confirmPayday(earlyMonth, receiptDate, 9000), /already been recorded/);
  await assert.rejects(() => paydayContext.confirmPayday(earlyMonth, '2099-01-01', 8500), /valid pay date/);
  await assert.rejects(() => paydayContext.confirmPayday(earlyMonth, '2026-02-30', 8500), /valid pay date/);
  await assert.rejects(() => paydayContext.confirmPayday(earlyMonth, receiptDate, 0.001), /salary amount/);
  assert.equal([...documents.keys()].filter(key => key.includes('dayToDayTransactions/')).length, 0);
  const actualBudget = paydayContext.calculatePayCycleBudget([], [{ kind: 'spend', date: receiptDate, amount: 100 }], [receipt], [], earlyMonth, receiptProfile, receiptDate);
  assert.equal(actualBudget.spent, 100);
  await paydayContext.savePayCycle(earlyMonth, { expectedIncome: 8500, fixedAmount: 0, variableAmount: 0, debtAmount: 0, confirmed: true });
  assert.equal(documents.get(base + 'payCycles/' + earlyMonth).payDate, receiptDate);
  assert.equal(documents.get(base + 'payCycles/' + earlyMonth).receivedAmount, 8500);
  paydayContext.WR.ui._paydayProfile = null;
  paydayContext.WR.ui._paydayCycles = [];
  documents.clear();
  documents.set(base + 'userProfile/profile', { id: 'profile', baseCurrency: 'ZAR', paydayDay: 25 });
  const octoberData = { ...rolloverData, profile: { id: 'profile', baseCurrency: 'ZAR', paydayDay: 25 }, transactions: [{ date: '2026-10-22', kind: 'spend', amount: 2500 }, { date: '2026-10-23', kind: 'spend', amount: 200 }] };
  const paidOn23 = await paydayContext.ensurePaydayRollover(octoberData, '2026-11', '2026-10-23', { date: '2026-10-23', amount: 10000 });
  assert.equal(paidOn23.payDate, '2026-10-23');
  assert.equal(paidOn23.scheduledPayDate, '2026-10-25');
  assert.equal(paidOn23.rolloverAvailable, 1500);
  assert.equal(paidOn23.receivedDate, '2026-10-23');
  const novemberConfirmed = { ...funding, month: '2026-11', payDate: '2026-11-22', confirmed: true, receivedDate: '2026-11-22' };
  assert.equal(paydayContext.currentBudgetMonth(new Date('2026-12-01T12:00:00'), 25, [novemberConfirmed]), '2026-11');
  assert.equal(paydayContext.currentBudgetMonth(new Date('2026-12-23T12:00:00'), 25, [novemberConfirmed, { ...funding, month: '2026-12', payDate: '2026-12-22', confirmed: false }]), '2026-11');
  const octoberCycles = [...octoberData.cycles, paidOn23];
  assert.equal(paydayContext.calculatePayCycleBudget([], octoberData.transactions, octoberCycles, [], '2026-10', 25, '2026-10-25').spent, 2500);
  assert.equal(paydayContext.calculatePayCycleBudget([], octoberData.transactions, octoberCycles, [], '2026-11', 25, '2026-10-25').spent, 200);
  assert.equal(await paydayContext.ensurePaydayRollover({ ...octoberData, cycles: octoberCycles }, '2026-11', '2026-10-25'), paidOn23);
  const receiptRepeat = await paydayContext.ensurePaydayRollover(octoberData, '2026-11', '2026-10-23', { date: '2026-10-23', amount: 10000 });
  assert.deepEqual(copy(receiptRepeat), copy(paidOn23));
  await assert.rejects(() => paydayContext.ensurePaydayRollover(octoberData, '2026-11', '2026-10-23', { date: '2026-10-23', amount: 11000 }), /already been recorded/);
  documents.clear();
  documents.set(base + 'userProfile/profile', receiptProfile);
  paydayContext.WR.ui._paydayCycles = [];
  const firstPay = await paydayContext.confirmPayday(earlyMonth, receiptDate, 5000);
  assert.equal(firstPay.expectedIncome, 5000);
  assert.equal(firstPay.rolloverAvailable, 0);
  assert.equal(firstPay.receivedDate, receiptDate);
  assert.equal([...documents.keys()].filter(key => key.includes('payCycles/')).length, 1);
  paydayContext.WR.ui._paydayProfile = null;
  paydayContext.WR.ui._paydayCycles = [];
  assert.ok(!functions.get('renderDashboard').includes('since last recorded snapshot'));
  assert.ok(functions.get('renderDashboard').includes("s.dayToDaySummary.currentBalance < 0 ? 'Estimated over budget by' : 'Estimated left to spend'"));
  assert.ok(functions.get('renderDashboard').includes('aria-label="Estimated net worth summary"'));
  assert.ok(functions.get('renderDashboard').includes('${fmt(s.netWorth.totalAssets)}</span>'));
  assert.ok(functions.get('renderDashboard').includes('${fmt(s.netWorth.totalLiabilities)}</span>'));
  assert.ok(functions.get('renderDashboard').includes('aria-label="Budget period for ${escapeText(s.monthLabel)}"'));
  assert.ok(functions.get('renderDashboard').includes('<dl class="budget-spending-head" aria-label="Spending summary">'));
  assert.ok(functions.get('renderDashboard').includes('<dt>Spent</dt><dd class="budget-spent-value">${currency} ${fmt(budgetSpent)}</dd>'));
  assert.ok(functions.get('renderDashboard').includes("<dt>Budget</dt><dd>${monthlySurplus === 0 ? 'Not set'"));
  assert.ok(functions.get('renderDashboard').includes('Included in estimated total wealth and net worth'));
  assert.ok(functions.get('renderDashboard').includes('class="dashboard-card reserve-card emergency-card" aria-label="Emergency fund balance"'));
  assert.ok(functions.get('renderDashboard').includes('class="dashboard-card reserve-card savings-card" aria-label="Savings balance"'));
  assert.ok(functions.get('renderDashboard').includes('${fmt(Math.abs(s.dayToDaySummary.currentBalance))}</span>'));
  let paydayMarkup = '';
  paydayContext.WR.repos = Object.fromEntries(['payCycles', 'payAdvances', 'savingsPots', 'dayToDayTransactions'].map(store => [store, { getAll: async () => store === 'payCycles' ? [{ month: '2026-10', advanceAmount: 2000 }] : [] }]));
  paydayContext.WR.repos.incomeSources = { getAll: async () => [{ id: 'salary', name: 'Salary', year: 2026, amount: 10000, frequency: 'monthly', startMonth: '2026-01', endMonth: '2026-12' }] };
  paydayContext.WR.models = { newId: () => 'preview' };
  Object.assign(paydayContext.WR.ui, {
    _paydayMonth: '2026-10', getOrCreateProfile: async () => ({ baseCurrency: 'ZAR' }),
    buildSnapshot: async () => ({ payCycleBudget: { carryOver: 500 } }),
    currentMonthKey: paydayContext.currentMonthKey, escapeText: context.escapeText,
    renderPaydayReceipt: () => '', bindPaydayReceipt: () => {},
    fmt: number => Number(number).toFixed(2), setHTML: (_container, markup) => { paydayMarkup = markup; },
  });
  paydayContext.document = { getElementById: () => ({ addEventListener() {} }) };
  paydayContext.RECURRING_FREQUENCIES = ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'];
  paydayContext.WR.ui.bindReliableForm = () => {};
  const fundsSnapshot = { month: '2026-10', profile: { baseCurrency: 'ZAR' }, payCycleBudget: { carryOver: 1000, available: 2800, added: 300, spent: 800, remaining: 2000, remainingPct: 2000 / 2800 * 100 }, paydayRecord: { ...exampleCycle, bufferDeposits: { legacy: { date: '2026-09-26', amount: 100 } } }, paydayFunding: paydayContext.calculatePayCycleFunding(exampleCycle) };
  const fundsMarkup = paydayContext.renderSpendingFunds(fundsSnapshot, [{ id: 'unsafe', kind: 'add', ...fundsEntry, description: '<unsafe>' }], []);
  assert.ok(fundsMarkup.includes('id="spending-funds-toggle"'));
  assert.ok(fundsMarkup.includes('Add funds'));
  assert.ok(!fundsMarkup.includes('spending-funds-edit'));
  assert.ok(!fundsMarkup.includes('spending-funds-delete'));
  assert.ok(fundsMarkup.includes('ZAR 2800.00'));
  assert.ok(fundsMarkup.includes('Unallocated buffer: ZAR 500.00'));
  assert.ok(!fundsMarkup.includes('funding-history'));
  assert.ok(!fundsMarkup.includes('<unsafe>'));
  assert.ok(fundsMarkup.startsWith('<section class="spending-funds"'));
  assert.ok(fundsMarkup.includes('id="spending-funds-toggle" class="spending-add-funds"'));
  assert.ok(fundsMarkup.includes('<dt>Spent</dt><dd>ZAR 800.00</dd>'));
  assert.ok(fundsMarkup.includes('<dt>Estimated left to spend</dt><dd>ZAR 2000.00</dd>'));
  assert.ok(fundsMarkup.includes('<summary>Manage buffer</summary>'));
  assert.ok(fundsMarkup.includes('<summary>Budget breakdown</summary>'));
  assert.ok(fundsMarkup.includes('>Added funds</span>'));
  assert.ok(!fundsMarkup.includes('Monthly Spending Funds'));
  assert.ok(!fundsMarkup.includes('Funding history'));
  assert.equal(fundsSnapshot.payCycleBudget.added, 300);
  assert.equal(fundsSnapshot.paydayRecord.bufferDeposits.legacy.amount, 100);
  const deficitMarkup = paydayContext.renderSpendingFunds({ ...fundsSnapshot, payCycleBudget: { ...fundsSnapshot.payCycleBudget, remaining: -100, remainingPct: 0 } }, [], []);
  assert.ok(deficitMarkup.includes('<dt>Estimated over budget by</dt><dd>ZAR 100.00</dd>'));
  assert.ok(!functions.get('buildSnapshot').includes("name: 'Income adjustments'"));
  assert.ok(functions.get('renderDashboard').includes('const budgetSpent = s.payCycleBudget.spent;'));
  assert.ok(functions.get('renderDashboard').includes('const monthlySurplus = s.payCycleBudget.available;'));
  vm.runInContext(functions.get('recurringFrequencyOptions') + '\n' + functions.get('renderIncome'), paydayContext);
  await paydayContext.renderIncome({ querySelector: () => ({ addEventListener() {} }), querySelectorAll: () => [] });
  assert.ok(paydayMarkup.includes('id="income-total">ZAR 8000.00'));
  assert.ok(paydayMarkup.includes('<th>Advance</th><th>Savings taken</th>'));
  const expectedCycleStart = new Date('2026-09-25T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const expectedCycleEnd = new Date('2026-10-25T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  assert.ok(paydayMarkup.includes('class="income-cycle-note"'));
  assert.ok(paydayMarkup.includes(`<strong>${expectedCycleStart}</strong><span aria-hidden="true">&rarr;</span><strong>${expectedCycleEnd}</strong>`));
  assert.ok(paydayMarkup.includes('Advances taken after it are deducted from the next cycle'));
  assert.ok(!paydayMarkup.includes('<h2>Buffer</h2>'));
  assert.ok(!paydayMarkup.includes('id="income-buffer-opening-form"'));
  assert.ok(!paydayMarkup.includes('id="income-buffer-funds-form"'));
  assert.ok(!paydayMarkup.includes('class="buffer-layout"'));
  assert.ok(!paydayMarkup.includes('next payday excluded'));
  assert.ok(!paydayMarkup.includes('id="payday-form"'));
  assert.ok(!paydayMarkup.includes('data-field="potId"'));
  const controls = Object.fromEntries(['amount', 'advanceAmount', 'savingsAmount'].map(field => [field, { dataset: { field }, value: field === 'amount' ? '10000' : field === 'advanceAmount' ? '2000' : '0', events: {}, addEventListener(event, listener) { this.events[event] = listener; } }]));
  const row = { dataset: { id: 'salary' }, querySelectorAll: () => Object.values(controls), querySelector: selector => controls[selector.match(/data-field="([^"]+)"/)[1]] };
  const total = {};
  const liveContainer = { querySelector: () => total, querySelectorAll: selector => selector === '.income-table tbody tr[data-id]' ? [row] : [] };
  await paydayContext.renderIncome(liveContainer);
  controls.advanceAmount.value = '3000';
  controls.advanceAmount.events.input();
  assert.equal(total.textContent, 'ZAR 7000.00');
  controls.savingsAmount.value = '500';
  controls.savingsAmount.events.input();
  assert.equal(total.textContent, 'ZAR 7000.00');
  let freshReads = 0;
  const cached = { docs: [{ data: () => ({ advanceAmount: 2000 }) }] };
  const current = { docs: [{ data: () => ({ advanceAmount: 3000 }) }] };
  let accountUid = 'test';
  const repositoryContext = {
    WR: { account: { getCurrentUser: () => ({ uid: accountUid }) } },
    requireContext: () => ({ uid: 'test', db: {}, api: { collection: () => ({ path: 'payCycles' }), getDocsFromServer: async () => { freshReads++; return current; } } }),
    readDocs: async () => cached,
  };
  vm.createContext(repositoryContext);
  vm.runInContext(functions.get('assertAccount') + '\n' + functions.get('createRepository'), repositoryContext);
  const cycleRepo = repositoryContext.createRepository('payCycles');
  assert.equal((await cycleRepo.getAll())[0].advanceAmount, 2000);
  assert.equal((await cycleRepo.getAll({ fresh: true }))[0].advanceAmount, 3000);
  assert.equal(freshReads, 1);
  let releaseRead;
  repositoryContext.readDocs = () => new Promise(resolve => { releaseRead = resolve; });
  const staleRead = cycleRepo.getAll();
  accountUid = 'other-account';
  releaseRead(cached);
  await assert.rejects(staleRead, { name: 'AbortError' });
  console.log('Payday funding, inline income deductions, buffer single counting, atomic savings, linked receipts, and compact Income layout passed.');
}
checkPaydayBudget().catch(error => { console.error(error); process.exitCode = 1; });

async function checkPayments() {
  const documents = new Map();
  const debtPath = 'users/test/debts/loan';
  const ledgerPath = 'users/test/debtPayments';
  const copy = value => JSON.parse(JSON.stringify(value));
  const api = {
    doc: (_database, ...parts) => parts.join('/'),
    collection: (_database, ...parts) => parts.join('/'),
    where: (field, _operator, value) => ({ field, value }),
    query: (collection, filter) => ({ collection, filter }),
    getDocsFromServer: async query => {
      const collection = typeof query === 'string' ? query : query.collection;
      const filter = typeof query === 'string' ? null : query.filter;
      return { docs: [...documents].filter(([key, value]) => key.startsWith(collection + '/') && (!filter || value[filter.field] === filter.value)).map(([key, value]) => ({ id: key.split('/').pop(), data: () => copy(value) })) };
    },
    runTransaction: async (_database, operation) => operation({
      get: async key => ({ exists: () => documents.has(key), data: () => copy(documents.get(key)) }),
      set: (key, value) => documents.set(key, copy(value)),
      delete: key => documents.delete(key),
    }),
  };
  context.WR.financial.monthlyMinPayment = context.monthlyMinPayment;
  context.WR.financial.calculateMonthDebtPayments = context.calculateMonthDebtPayments;
  context.WR.repos = { exchangeRates: { getAll: async () => [{ fromCurrency: 'USD', toCurrency: 'ZAR', rate: 20 }] } };
  context.WR.ui = { getOrCreateProfile: async () => ({ baseCurrency: 'ZAR' }) };
  context.WR.account = { getCurrentUser: () => ({ uid: 'test' }), getFirestoreApi: () => api, getDb: () => ({}) };
  documents.set('users/test/payCycles/2026-10', { id: '2026-10', month: '2026-10' });
  documents.set(debtPath, { id: 'loan', currency: 'USD', currentBalance: 2000, minPayment: 100, paymentFrequency: 'monthly' });
  await context.setDebtPaymentStatus('loan', '2026-10', true);
  await context.setDebtPaymentStatus('loan', '2026-10', true);
  assert.equal(documents.get(debtPath).currentBalance, 1900);
  assert.equal(documents.get('users/test/payCycles/2026-10').debtAmount, 2000, 'Legacy cycles reserve the converted pre-payment minimum');
  assert.equal([...documents.keys()].filter(key => key.startsWith(ledgerPath)).length, 1);
  await context.setDebtPaymentStatus('loan', '2026-10', false);
  await context.setDebtPaymentStatus('loan', '2026-10', false);
  assert.equal(documents.get(debtPath).currentBalance, 2000);
  assert.equal([...documents.keys()].filter(key => key.startsWith(ledgerPath)).length, 0);
  documents.set(debtPath, { ...documents.get(debtPath), currentBalance: 75 });
  await context.setDebtPaymentStatus('loan', '2026-10', true);
  assert.equal(documents.get(debtPath).currentBalance, 0);
  assert.equal(documents.get(ledgerPath + '/monthly-loan-2026-10').amount, 75);
  assert.ok(documents.get(debtPath).paidOffDate);
  await context.setDebtPaymentStatus('loan', '2026-10', false);
  assert.equal(documents.get(debtPath).currentBalance, 75);
  assert.equal(documents.get(debtPath).paidOffDate, undefined);
  documents.set(debtPath, { ...documents.get(debtPath), currentBalance: 150 });
  documents.set(ledgerPath + '/legacy', { id: 'legacy', debtId: 'loan', month: '2026-10', amount: 50 });
  await context.setDebtPaymentStatus('loan', '2026-10', true);
  assert.equal(documents.get(debtPath).currentBalance, 150);
  await context.setDebtPaymentStatus('loan', '2026-10', false);
  assert.equal(documents.get(debtPath).currentBalance, 200);
  console.log('Payment idempotency, reversal, final installments, and legacy-record checks passed.');
}
checkPayments().catch(error => { console.error(error); process.exitCode = 1; });
}
