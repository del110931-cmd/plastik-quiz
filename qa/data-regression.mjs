import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { maleQuestions, femaleQuestions, characters, routeCharacterOrder, submissionEndpoint, scoreAnswers, buildSubmissionPayload } from '../quiz-data.js';
const baseline = JSON.parse(await readFile(new URL('./legacy-data.json', import.meta.url), 'utf8'));
for (const [key, current] of Object.entries({ maleQuestions, femaleQuestions, characters, routeCharacterOrder, submissionEndpoint })) assert.deepEqual(current, baseline[key], key + ' changed from the original published quiz.');
assert.deepEqual(maleQuestions.map(q => q.id), [1, 2, 3, 4, 5, 6, 8, 9]);
assert.deepEqual(femaleQuestions.map(q => q.id), [1, 2, 3, 4, 5, 6, 7, 8, 10]);
function originalScore(route, answers) {
  const list = route === 'male' ? baseline.maleQuestions : baseline.femaleQuestions;
  const oldState = {};
  answers.forEach((answer, index) => { for (const [name, score] of Object.entries(list[index].options[answer].scores)) oldState[name] = (oldState[name] || 0) + score; });
  const sorted = baseline.routeCharacterOrder[route].map(name => ({ name, score: oldState[name] || 0 })).sort((a, b) => b.score - a.score);
  const total = sorted.reduce((sum, item) => sum + item.score, 0) || 1;
  return sorted.map(item => ({ ...item, percentage: Math.round(item.score / total * 100) }));
}
let seed = 30921;
function random() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
const winners = [];
for (const route of ['male', 'female']) {
  const list = route === 'male' ? maleQuestions : femaleQuestions;
  assert.deepEqual(scoreAnswers(route, []).map(item => item.name), routeCharacterOrder[route], 'Tie order changed.');
  for (let i = 0; i < 100; i++) {
    const answers = list.map(question => Math.floor(random() * question.options.length));
    assert.deepEqual(scoreAnswers(route, answers), originalScore(route, answers));
    answers[0] = (answers[0] + 1) % list[0].options.length;
    assert.deepEqual(scoreAnswers(route, answers), originalScore(route, answers), 'Changing an answer must replace its previous score.');
  }
  for (const target of routeCharacterOrder[route]) {
    const answers = list.map(question => question.options.map((option, index) => ({ index, target: option.scores[target] || 0, others: Object.entries(option.scores).reduce((sum, [name, score]) => sum + (name === target ? 0 : score), 0) })).sort((a, b) => b.target - a.target || a.others - b.others)[0].index);
    const results = scoreAnswers(route, answers);
    assert.equal(results[0].name, target, 'Expected character must remain reachable.');
    winners.push({ route, target, answers });
  }
}
const results = scoreAnswers('female', Array(femaleQuestions.length).fill(0));
const payload = buildSubmissionPayload({ playerName: '測試暱稱', playTime: '週日晚上', route: 'female', results, message: '測試訊息，不傳送' });
assert.deepEqual(Object.keys(payload), ['playerName','playTime','gender','char1','score1','char2','score2','char3','score3','message']);
assert.equal(payload.gender, '女角路線');
assert.equal(payload.char1, results[0].name);
assert.equal(payload.score1, results[0].percentage);
const emptyPayload = buildSubmissionPayload({ route: 'male', results: [] });
assert.equal(emptyPayload.playerName, '未填寫');
assert.equal(emptyPayload.message, '無');
console.log(JSON.stringify({ originalDataUnchanged: true, scoringAndEditedAnswerCases: 400, allSixCharactersReachable: true, tiesPreserved: true, submissionFieldsPreserved: true, externalSubmissions: 0, winners }, null, 2));
