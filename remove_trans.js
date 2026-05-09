const fs = require('fs');
let content = fs.readFileSync('frontend/App.js', 'utf8');

// Extract the translations object string
const startIdx = content.indexOf('const translations = {');
let endIdx = startIdx;
let bracketCount = 0;
for (let i = startIdx + 21; i < content.length; i++) {
  if (content[i] === '{') bracketCount++;
  if (content[i] === '}') {
    bracketCount--;
    if (bracketCount === 0) {
      endIdx = i + 1;
      break;
    }
  }
}
const translationsCode = content.substring(startIdx, endIdx) + ';\nmodule.exports = translations;';
fs.writeFileSync('temp_trans.js', translationsCode);
const translations = require('./temp_trans.js');
const eng = translations.English;

// Remove the translations object from content
content = content.substring(0, startIdx) + content.substring(endIdx);

// Remove the t function
const tFuncStart = content.indexOf('const t = (key) => {');
if (tFuncStart !== -1) {
  let tFuncEnd = content.indexOf('};', tFuncStart) + 2;
  content = content.substring(0, tFuncStart) + content.substring(tFuncEnd);
}

// Replace all t('key') with "value"
content = content.replace(/t\(['"](.*?)['"]\)/g, (match, key) => {
  const str = eng[key] || key;
  return '"' + str + '"';
});

// Fix NavButton
content = content.replace(/labelKey="tabMap"/g, 'label="Map"');
content = content.replace(/labelKey="tabCivic"/g, 'label="Civic Clerk"');
content = content.replace(/labelKey="tabFunding"/g, 'label="Funding Scout"');
content = content.replace(/labelKey="tabProfile"/g, 'label="Profile"');
content = content.replace(/t\(labelKey\)/g, 'label');
content = content.replace(/labelKey,/g, 'label,');
content = content.replace(/function NavButton\(\{[^}]*\}\)/g, match => match.replace(', t', ''));

// Fix IssueModal and DispatchBoard signatures
content = content.replace(/function IssueModal\(\{[^}]*\}\)/g, match => match.replace(', t', ''));
content = content.replace(/function DispatchBoard\(\{[^}]*\}\)/g, match => match.replace(', t', ''));
content = content.replace(/function Header\(\{[^}]*\}\)/g, match => match.replace(', t', ''));
content = content.replace(/ t=\{t\}/g, '');

fs.writeFileSync('frontend/App.js', content);
console.log('Translations completely removed.');
