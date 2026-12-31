import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const count = (text, pattern) => text.split(pattern).length - 1;

const appGate = read('src/components/AppGate.tsx');
const main = read('src/main.tsx');
const portal = read('src/components/WebPortal.tsx');
const installGate = read('src/components/PWAInstallGate.tsx');
const appScreen = read('src/components/AppScreen.tsx');
const velaChart = read('src/components/VelaChartPanel.tsx');
const app = read('src/App.tsx');
const shell = read('src/app/useTerminalShellState.ts');

assert.equal(count(appGate, '<PWAInstallGate />'), 1, 'PWA installation must have one global gate');
assert.equal(count(installGate, '<PWAInstallModal'), 1, 'installation must use one shared modal');
assert.equal(count(installGate, 'data-pwa-install-entry'), 1, 'installation must expose one entry control');
assert(!main.includes('PWAInstallGate'), 'main entry must not mount a second install gate');
assert(!portal.includes('PWAInstallModal'), 'the portal must not create a second install modal');
assert(!portal.includes('usePWAInstall'), 'the portal must not duplicate installation state');
assert(!portal.includes('installModalOpen'), 'the portal must not own installation dialog state');
assert(!installGate.includes('pm-pwa-banner'), 'the former second install banner must be absent');

assert(!appScreen.includes('QuickActionsPanel'), 'duplicate quick actions panel must be removed');
assert(!appScreen.includes('isQuickActionsOpen'), 'obsolete quick action state must be removed from the screen');
assert(!app.includes('setIsQuickActionsOpen') && !app.includes('isQuickActionsOpen'), 'obsolete quick action wiring must be removed from App');
assert(!shell.includes('setIsQuickActionsOpen') && !shell.includes('isQuickActionsOpen'), 'obsolete quick action state must be removed from the shell');
assert.equal(count(appScreen, "['trade', 'Trade', Activity]"), 1, 'Trade must have one primary navigation entry');
assert(!appScreen.includes("navigateMainScreen('trade')"), 'duplicate chart Trade shortcut must be absent');
assert.equal(count(appScreen, 'onClick={handleResetChartDefault}'), 1, 'Reset Chart must have one entry');
assert.equal(count(appScreen, 'onClick={() => setIsCandleColorOpen(true)}'), 1, 'Candle Colors must have one entry');
assert.equal(count(appScreen, 'onOpenIndicatorLibrary={() => {'), 1, 'the Vela toolbar must provide the single indicator-library entry');
assert.equal(count(velaChart, 'registerWidgetAction({'), 1, 'the native indicator action must be registered once');
assert.equal(count(appScreen, 'setIsIndicatorsOpen(true)'), 1, 'the indicator dialog must have one activation path');
assert.equal(count(appScreen, 'setIsAccountOpen(true)'), 1, 'account management must have one activation path');
const singleInstanceFeatures = [
  '<AssetSearchModal',
  '<EngineInfoModal',
  '<IndicatorLibraryModal',
  '<CandleColorModal',
  '<AuthAccountModal',
  '<PaperTradingModal',
];
for (const component of singleInstanceFeatures) {
  assert.equal(count(appScreen, component), 1, `${component} must have one mounted instance`);
}
assert.equal(count(appScreen, 'onClick={() => setIsEngineInfoOpen(true)}'), 1, 'engine information must have one entry');
assert(!appScreen.includes('getSafePhotoUrl'), 'the duplicate header account shortcut must be absent');

console.log('PASS: one installation, indicator, account, and chart-action gate');
