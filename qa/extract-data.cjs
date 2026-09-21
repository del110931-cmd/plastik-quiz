const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'assets/index-DYx1cY1r.js'), 'utf8');
const sourceApp = source.slice(source.indexOf('x=`https://script.google.com/'));
function literalBetween(start, end) {
  const from = sourceApp.indexOf(start);
  const to = sourceApp.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error('Missing known data boundary: ' + start);
  const literal = sourceApp.slice(from + start.length, to);
  if (literal.includes('${') || /\b(?:function|eval|require|process|import)\b/.test(literal)) throw new Error('Expected data literal only.');
  return JSON.parse(JSON.stringify(vm.runInNewContext('(' + literal + ')', Object.create(null), { timeout: 500, contextCodeGeneration: { strings: false, wasm: false } })));
}
const maleQuestions = literalBetween('ee=', ',S=');
const femaleQuestions = literalBetween(',S=', ',C=');
const descriptions = literalBetween(',C=', ',te=');
const koreanNames = literalBetween(',te=', ',ne=');
const originalImages = literalBetween(',ne=', ';function re');
const endpoint = sourceApp.match(/^x=`([^`]+)`,ee=/)?.[1];
if (!endpoint || maleQuestions.length !== 8 || femaleQuestions.length !== 9) throw new Error('Unexpected original structure.');
const characters = Object.fromEntries(Object.keys(descriptions).map(name => [name, { name, koreanName: koreanNames[name], description: descriptions[name], image: originalImages[name] }]));
const order = { male: ['劉憲永', '劉明朗', '鄭宰賀'], female: ['鄭卓英', '崔昭賢', '朴珍珠'] };
const json = value => JSON.stringify(value, null, 2);
const implementation = `
export function scoreAnswers(route, answers) {
  if (!routeCharacterOrder[route]) throw new Error('Unknown character route.');
  const questions = route === 'male' ? maleQuestions : femaleQuestions;
  const totals = Object.fromEntries(routeCharacterOrder[route].map(name => [name, 0]));
  questions.forEach((question, index) => {
    const option = question.options[answers[index]];
    if (!option) return;
    for (const [name, points] of Object.entries(option.scores)) totals[name] += points;
  });
  const results = routeCharacterOrder[route].map((name, order) => ({ name, score: totals[name], order }));
  results.sort((a, b) => b.score - a.score || a.order - b.order);
  const total = results.reduce((sum, item) => sum + item.score, 0) || 1;
  return results.map(({ name, score }) => ({ name, score, percentage: Math.round(score / total * 100) }));
}

export function buildSubmissionPayload({ playerName, playTime, route, results, message }) {
  return {
    playerName: playerName || '未填寫', playTime: playTime || '未填寫',
    gender: route === 'male' ? '男角路線' : '女角路線',
    char1: results[0]?.name || '', score1: results[0]?.percentage || 0,
    char2: results[1]?.name || '', score2: results[1]?.percentage || 0,
    char3: results[2]?.name || '', score3: results[2]?.percentage || 0,
    message: message || '無',
  };
}
`;
const output = '// Questions, descriptions and score weights extracted without changes from the original published quiz.\n'
  + 'export const maleQuestions = ' + json(maleQuestions) + ';\n'
  + 'export const femaleQuestions = ' + json(femaleQuestions) + ';\n'
  + 'export const characters = ' + json(characters) + ';\n'
  + 'export const routeCharacterOrder = ' + json(order) + ';\n'
  + 'export const submissionEndpoint = ' + json(endpoint) + ';\n' + implementation;
fs.writeFileSync(path.join(root, 'quiz-data.js'), output);
fs.writeFileSync(path.join(__dirname, 'legacy-data.json'), json({ maleQuestions, femaleQuestions, characters, routeCharacterOrder: order, submissionEndpoint: endpoint }));
console.log(JSON.stringify({ saved: 'quiz-data.js', maleIds: maleQuestions.map(q => q.id), femaleIds: femaleQuestions.map(q => q.id), characterNames: Object.keys(characters) }));
