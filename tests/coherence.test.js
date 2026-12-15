// Vérifie que les pages et les modules restent raccordés : boutons, identifiants, scripts, traductions
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const html = read('index.html');
const modules = fs.readdirSync(path.join(root, 'js')).filter(f => f.endsWith('.js'));
const code = modules.map(f => read('js/' + f)).join('\n');
const members = [...code.matchAll(/^    ([A-Za-z_]+)\s*:/gm)].map(m => m[1]);

test('aucune fonction définie deux fois', () => {
    assert.deepEqual(members.filter((m, i) => members.indexOf(m) !== i), []);
});

test('toute fonction appelée existe', () => {
    const called = new Set([...(code + html).matchAll(/\b(?:app|this)\.([A-Za-z_]+)\(/g)].map(m => m[1]));
    assert.deepEqual([...called].filter(c => !members.includes(c)), []);
});

test('toute méthode de données appelée existe', () => {
    const client = read('supabase-client.js');
    const called = new Set([...(code + read('verify-ticket.html')).matchAll(/\b(?:vipSupabase|db)\.([A-Za-z_]+)\(/g)].map(m => m[1]));
    assert.deepEqual([...called].filter(c => !new RegExp(`^    ${c}:`, 'm').test(client)), []);
});

test('tout identifiant utilisé existe dans la page, sans doublon', () => {
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(ids.filter((v, i) => ids.indexOf(v) !== i), []);
    const used = new Set([...code.matchAll(/getElementById\('([^']+)'\)/g)].map(m => m[1]).filter(v => !v.endsWith('-')));
    assert.deepEqual([...used].filter(v => !ids.includes(v)), []);
});

test('tous les modules sont chargés et tous les fichiers appelés existent', () => {
    for (const m of modules) assert.ok(html.includes(`src="js/${m}"`), m);
    for (const [, src] of html.matchAll(/<script src="(?!http)([^"?]+)/g)) assert.ok(fs.existsSync(path.join(root, src)), src);
});

test('traductions françaises et anglaises complètes', () => {
    const [fr, en] = ['fr', 'en'].map(l => JSON.parse(read(`locales/${l}.json`)));
    const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => typeof v === 'object' ? keys(v, p + k + '.') : p + k);
    assert.deepEqual(keys(fr).sort(), keys(en).sort());
    const used = [...html.matchAll(/data-i18n(?:-placeholder)?="([^"]+)"/g), ...code.matchAll(/this\.t\('([^']+)'/g)].map(m => m[1]);
    assert.deepEqual([...new Set(used)].filter(k => !keys(fr).includes(k)), []);
});
