import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanMockQuestionText } from '../src/lib/mock-question-text.js';

test('SSC CGL 2023-03-03 Q80 keeps the instruction separate from the sentence', () => {
  assert.equal(
    cleanMockQuestionText(
      'Identify the pair of synonyms from the underlined words in the given sentence.\nIt was a fairly foul day , as omens could be seen in abundance from the threshold of\nhis border town ever since the dawn struck.',
    ),
    'Identify the pair of synonyms from the underlined words in the given sentence.\nIt was a fairly foul day, as omens could be seen in abundance from the threshold of his border town ever since the dawn struck.',
  );
});

test('SSC CGL 2025-01-18 Q64 keeps the jumbled parts on separate lines', () => {
  const parts =
    'a. it requires constant sustenance\nb. in order for life to be liveable,\nc. that enable it to grow and develop\nd. and favourable circumstances';
  assert.equal(
    cleanMockQuestionText(
      `Parts of a sentence are given below in jumbled order. Select the option that\ngives their correct logical sequence to form a meaningful sentence.\n${parts}`,
    ),
    `Parts of a sentence are given below in jumbled order. Select the option that gives their correct logical sequence to form a meaningful sentence.\n${parts}`,
  );
});

test('UPSC EPFO 2025 explanation keeps the dash and closes quoted questions', () => {
  assert.equal(
    cleanMockQuestionText("It is a deliberative question - 'Shall we dance ?'"),
    "It is a deliberative question - 'Shall we dance?'",
  );
});

test('keeps paragraphs and roman labels across CRLF wraps', () => {
  const first =
    'Data in statement I alone is sufficient to answer the question while data in';
  const second = 'statementII is not.';
  const rest = '\r\n\r\nii) The second choice\r\niii) Neither';
  const cleaned = cleanMockQuestionText(first + '\r\n' + second + rest);
  assert.equal(cleaned, first + ' ' + second + rest);
  assert.equal(cleanMockQuestionText(cleaned), cleaned);
});

test('preserves structure, numbers, blanks, code, verse and dialogue', () => {
  for (const text of [
    '121 : 225 :: 169 : ?',
    '8, 32, 72, 128, ?',
    '___ , ___ . ___ ? ___ ;',
    'p = -1/2 ; q = 2',
    'Rise time (0.1 to 0.9):\nt₁ = -ln(0.9)/100 ≈ 0.00105 s\nt₂ = -ln(0.1)/100 ≈ 0.02303 s',
    String.raw`$\\text{Which word ?} + x = y$`,
    '1. First\n2. Second\n(i) Yes\n(ii) No\nIII. Neither\n\nNext paragraph',
    'List-I | List-II\nA. Carbonic acid | i. Mustard oil\nB. Lauric acid | ii. Butter',
    'if (ready) {\n  print(value) ;\n}',
    'return result ;',
    'SELECT name FROM users ;',
    'x / y ;',
    'Choose the correct expression for the following relation between two variables\nx/y',
    'a , b , c , ?',
    'Read these statements carefully and choose the correct answer\nii. The second statement',
    'Which one of the following choices is the valid value of\nspeed / time',
    'Given the following expression determine the total value of\nvelocity = distance / time',
    'Choose the best answer from the following possible conclusions\niii) None of these',
    'the rain falls\nover the hills',
    'Ravi: Can you hear me ?\nMaya: Yes.',
    'यह कौन है ?\nयह राम है।',
  ])
    assert.equal(cleanMockQuestionText(text), text);
});

test('SSC CGL 2025-01-18 Q27 keeps the frequency row below the class intervals', () => {
  const text =
    'Find the median of the following data. (Rounded off to 2 decimal places.)\nClass interval 0-5 5-10 10-15 15-20 20-25 25-30 30-35\nFrequency 3 5 4 2 7 6 5';
  assert.equal(cleanMockQuestionText(text), text);
});

test('keeps a single numeric value with its row label below the header', () => {
  const text =
    'Employee details included in the following report for all members of the current team Age\nRavi 20';
  assert.equal(cleanMockQuestionText(text), text);
});

test('GATE EE 2020 Q64 keeps the assembly program intact', () => {
  const text =
    'The following program is executed:\n\nLXI H,2001H\n\nMVI A, 21H\n\nINX H\n\nADD M\n\nINX H\n\nMOV M, A\n\nHLT\n\nAt the end of this program, the memory location 2003H contains the number in decimal (base 10) form .';
  assert.equal(cleanMockQuestionText(text), text);
});

test('SSC CGL 2025-01-18 Q144 preserves matching columns and their rows', () => {
  const text =
    'Match the Task Manager tabs in column A with their\nrespective functionalities in column B.\nColumn A Column B\n1. Processes a) Monitors overall CPU, memory, disk, and\nnetwork usage\n2. Performance b) Displays active applications and\nbackground processes';
  assert.equal(cleanMockQuestionText(text), text);
});

test('SSC CGL 2023-10-26 Q90 removes only the standalone PDF marker and preserves the paragraph break', () => {
  const passage =
    'aimed at creating a more equitable world. It is crucial to 4. __________ in meaningful\ndialogue, challenge biases and actively promote diversity and to build a society where\neveryone has equal rights and opportunities.';
  const question = 'Select the most appropriate option to fill in blank no. 1.';
  const original = passage + '\nSubQuestion No : 30\n\n' + question;
  const expected = passage.replaceAll('\n', ' ') + '\n\n' + question;
  assert.equal(cleanMockQuestionText(original), expected);
  assert.equal(cleanMockQuestionText(expected), expected);
  assert.equal(
    cleanMockQuestionText('SubQuestion No : 30\r\n' + question),
    question,
  );
  assert.equal(
    cleanMockQuestionText('Read SubQuestion No : 30.'),
    'Read SubQuestion No : 30.',
  );
});

test('SSC CGL 2025-01-20 Q33 wraps within each statement and keeps their numbers separate', () => {
  const first =
    "1. The thriving and diverse plant growth in Gardener G's garden is likely\ninfluenced by the practice of crop rotation.";
  const second =
    '2. Gardener G is consulted by other gardeners in the area for best\ngardening practices.';
  assert.equal(
    cleanMockQuestionText(first + '\n' + second),
    first.replace('\n', ' ') + '\n' + second.replace('\n', ' '),
  );
});

test('RRB NTPC 2025-06-05 Q71 wraps instructions around a symbol key', () => {
  const instructions =
    'A group of numbers and symbols is coded using letter codes as per the codes given\nbelow and the conditions that follow. Study the given codes and conditions and answer\nthe question that follows.';
  const note =
    'Note: If none of the conditions apply, then codes for the respective number/symbol are\nto be followed directly as given in the table.';
  const key =
    'Number/symbol → code: 2 → T, @ → F, 9 → A, 5 → J, $ → L, & → E, 3 → W, % → Q, # → D, 7 → P, + → R, 4 → B, 8 → U, 6 → S';
  assert.equal(
    cleanMockQuestionText([instructions, note, key].join('\n')),
    [instructions.replaceAll('\n', ' '), note.replace('\n', ' '), key].join(
      '\n',
    ),
  );
});

test('SSC CGL and RRB wrap prose with names, measurements, and short final lines', () => {
  for (const text of [
    'How many cities were initially included under the Smart Cities Mission launched by the\nGovernment of India?',
    "In December 1991, which act was amended to bring public enterprises\nunder the purview of the Board for Industrial and Financial Reconstruction\n(BIFR) as part of the country's economic reforms program?",
    'In the Gender Inequality Index (GII) 2022, what rank did India achieve among 193\ncountries?',
    'Which of the following statements about the Central Processing Unit (CPU)\nis/are correct?',
    'Line Spacing: Adjusts the space between lines of text but does not affect text\nalignment',
    'a. Many fitness trainers encourage their clients to include these foods in their diet to\nbuild muscle.',
    '“Similar to expert puzzle solvers, Solver S employs systematic problem-\nsolving approaches, ensuring efficient and accurate resolutions to\ncomplex challenges."',
    'Which of the following questions cannot be answered after reading the above\npassage?',
    'southern and northern Kenya and northern Tanzania. The area (2)\nof miles of rolling',
    'to extreme weather events, rising sea levels and disruptions in ecosystems. To (2)________\nthese effects, a collaborative international effort is essential. Nations (3)________ commit to',
    'flexibility in accommodating multiple satellites, and demands minimal launch infrastructure,”\nas per a statement by ISRO',
    '(coastal wetlands), estuarine (including deltas, tidal marshes, and mangrove swamps),\nlacustrine (lakes), riverine (along rivers and streams), and palustrine ( marshes, swamps and',
    'Data in Statement I alone is sufficient to answer the question while data in Statement\nII is not',
    'A. According to the new criteria, any citizen who is or has been an income-tax payer,\nshall not be eligible to join APY after 1 October 2022.',
    'In which year did Albert Einstein predict a new state of matter, the Bose-Einstein\ncondensate (BEC), based on a quantum formulation by the Indian physicist Satyendra\nNath Bose?',
    'The data in Statement (II) alone is sufficient to answer the question, while the data in\nstatement (I) alone is not sufficient to answer the question.',
    'Total area sown under Rabi crops has increased by 3.25% from 697.98 lakh hectares in\n2021-22 to 720.68 lakh hectares in 2022-23. This is 22.71 lakh hectares more this year\ncompared to corresponding period of 2021-22.',
  ]) {
    const expected = text.replaceAll('-\n', '-').replaceAll('\n', ' ');
    assert.equal(cleanMockQuestionText(text), expected);
    assert.equal(cleanMockQuestionText(expected), expected);
  }
});

test('SSC CGL 2023-03-03 Q97 keeps matching rows separate from the preceding passage', () => {
  const passage =
    'cultivation from 51.42\nlakh hectares in 2021-22 to 53.49 lakh hectares in 2022-23.';
  const rows =
    'Match the following crops with the area.\nCrop area in 2022-23\na. millets 1. 98.02 lakh hectares\nb. pulses 2. 53.49 lakh hectares\nc. mustard 3. 167.86 lakh hectares';
  assert.equal(
    cleanMockQuestionText(passage + '\nSubQuestion No : 38\n\n' + rows),
    passage + '\n\n' + rows,
  );
});

test('SSC CGL 2023-03-06 Q103 keeps a lowercase matching header on its own line', () => {
  const text =
    'Match the continents with the number of Ramsar sites.\ncontinents no. of Ramsar sites\na. North America 1. 1052 sites\nb. Europe 2. 211sites';
  assert.equal(cleanMockQuestionText(text), text);
});

test('keeps SSC CGL Q85 and EPFO Q1 jumbled sentence fragments separate', () => {
  for (const text of [
    'C. a valiant fighter for the cause of the downtrodden in India\nD. whose contribution in the form of the Constitution of India\nS6. will be cherished forever by posterity.',
    'before the judge (P)\ngiven that he was clearly innocent (Q)\nwas incomprehensible (R)\nhis decision to plead guilty (S)',
    'ii) Best Bowler in the test matches for the year 2022\niii) Best batsman in the One Day International matches for the year 2022\niv) Best Batsman in T20 matches for the year 2022',
  ])
    assert.equal(cleanMockQuestionText(text), text);
});

test('UPSC keeps the question and selection instructions below the statements', () => {
  for (const text of [
    'II. the Union Government can take over the total administration of such areas under certain circumstances on the recommendations of the Governor\nWhich of the statements given above is/are correct?',
    '4. Founding of the Hindu Boarding House at Allahabad\nSelect the correct answer using the code given below :',
    'Instruction Type  Instruction Count (Millions)  Cycles per Instruction\nArithmetic and logic  8  1\nLoad and store  4  3\nBranch  2  4\nOthers  4  3',
  ])
    assert.equal(cleanMockQuestionText(text), text);
});

test('keeps the missing item in a letter series apart', () => {
  const series = 'Arrange in alphabetical order?\nXBF UYC RVZ OSW ?';
  assert.equal(cleanMockQuestionText(series), series);
});

test('joins a wrapped line that ends in a ratio or starts with a number', () => {
  const start =
    'Vessel A holds only milk and the other one, Vessel B contains milk';
  assert.equal(
    cleanMockQuestionText(`${start}\nand water in the ratio 2 : 1.`),
    `${start} and water in the ratio 2 : 1.`,
  );
  assert.equal(
    cleanMockQuestionText(
      'A tower stands on level ground and a surveyor finds that its height is\n680 m.',
    ),
    'A tower stands on level ground and a surveyor finds that its height is 680 m.',
  );
});

test('leaves a blank line where a SubQuestion label is removed', () => {
  assert.equal(
    cleanMockQuestionText(
      'End of passage.\nSubQuestion No : 40\nWhat is the tone?',
    ),
    'End of passage.\n\nWhat is the tone?',
  );
});

test('keeps spaces around a punctuation mark that is being named', () => {
  for (const text of [
    'The character ; terminates a statement in C.',
    'The symbol ? matches zero or one',
  ])
    assert.equal(cleanMockQuestionText(text), text);
});

test('keeps the missing term in other letter series', () => {
  for (const text of [
    'AB C DE ?',
    'Complete the series: AB CD EF ?',
    'ab cd ef ?',
  ])
    assert.equal(cleanMockQuestionText(text), text);
});

test('does not join a heading or a lone word to the line above', () => {
  for (const text of [
    'Read the following statements carefully regarding India\nStatement I All rivers are perennial',
    'Choose the word opposite in meaning to the word Benevolent\nHostile',
  ])
    assert.equal(cleanMockQuestionText(text), text);
});

test('leftover LaTeX escapes are shown as plain symbols', () => {
  assert.equal(cleanMockQuestionText('12\\,cm³'), '12 cm³');
  assert.equal(cleanMockQuestionText('382/9\\%'), '382/9%');
  assert.equal(cleanMockQuestionText('\\{1/6\\}'), '{1/6}');
  // A real LaTeX command is the subject of a question, so it stays.
  assert.equal(cleanMockQuestionText('\\begin{document}'), '\\begin{document}');
});
