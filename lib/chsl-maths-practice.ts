export const CHSL_MATHS_PRACTICE_PATH = '/practice/ssc-chsl-maths';

type PracticeQuestion = {
  topic: string;
  en: string;
  hi: string;
  options: readonly [string, string, string, string];
  answer: 0 | 1 | 2 | 3;
  solution: { en: string; hi: string };
};

export const chslMathsQuestions = [
  {
    topic: 'Number system',
    en: 'What is 0.375 + 5/8?',
    hi: '0.375 + 5/8 का मान क्या है?',
    options: ['0.75', '0.875', '1', '1.125'],
    answer: 2,
    solution: {
      en: '0.375 = 3/8, so the sum is (3 + 5)/8 = 1.',
      hi: '0.375 = 3/8, इसलिए योग (3 + 5)/8 = 1 है।',
    },
  },
  {
    topic: 'HCF',
    en: 'What is the highest common factor of 84 and 126?',
    hi: '84 और 126 का महत्तम समापवर्तक क्या है?',
    options: ['21', '42', '63', '84'],
    answer: 1,
    solution: {
      en: '126 − 84 = 42, and 84 is divisible by 42. So the HCF is 42.',
      hi: '126 − 84 = 42 और 84, 42 से पूरी तरह विभाजित है। इसलिए म.स. 42 है।',
    },
  },
  {
    topic: 'Percentage',
    en: 'A monthly fee rises from ₹840 to ₹1,050. What is the percentage increase?',
    hi: 'एक मासिक शुल्क ₹840 से बढ़कर ₹1,050 हो जाता है। वृद्धि कितने प्रतिशत है?',
    options: ['20%', '22.5%', '24%', '25%'],
    answer: 3,
    solution: {
      en: 'The increase is ₹210. Divide by ₹840 and multiply by 100 to get 25%.',
      hi: 'वृद्धि ₹210 है। ₹210 को ₹840 से भाग देकर 100 से गुणा करें: 25%।',
    },
  },
  {
    topic: 'Ratio',
    en: 'Two numbers are in the ratio 4:7. Their difference is 27. What is their sum?',
    hi: 'दो संख्याओं का अनुपात 4:7 है और उनका अंतर 27 है। उनका योग क्या है?',
    options: ['99', '81', '108', '121'],
    answer: 0,
    solution: {
      en: 'Three parts equal 27, so one part is 9 and eleven parts equal 99.',
      hi: 'तीन भाग 27 के बराबर हैं। एक भाग 9 का है, इसलिए 11 भागों का योग 99 है।',
    },
  },
  {
    topic: 'Average',
    en: 'The mean of 18, 22, 25, 31 and x is 25. What is x?',
    hi: '18, 22, 25, 31 और x का औसत 25 है। x का मान क्या है?',
    options: ['25', '27', '29', '31'],
    answer: 2,
    solution: {
      en: 'The total is 5 × 25 = 125. The four known numbers total 96, so x = 29.',
      hi: 'कुल योग 5 × 25 = 125 है। चार ज्ञात संख्याओं का योग 96 है, इसलिए x = 29।',
    },
  },
  {
    topic: 'Profit and loss',
    en: 'An item costing ₹1,500 sells for ₹1,725. What is the profit percentage?',
    hi: '₹1,500 की वस्तु ₹1,725 में बेची जाती है। लाभ प्रतिशत कितना है?',
    options: ['12%', '15%', '18%', '20%'],
    answer: 1,
    solution: {
      en: 'The profit is ₹225. ₹225 ÷ ₹1,500 × 100 = 15%.',
      hi: 'लाभ ₹225 है। ₹225 ÷ ₹1,500 × 100 = 15%।',
    },
  },
  {
    topic: 'Discount',
    en: 'A ₹2,400 item has a 15% discount followed by a further 10% discount. What is the final price in rupees?',
    hi: '₹2,400 की वस्तु पर पहले 15% और फिर 10% की छूट मिलती है। अंतिम कीमत रुपये में कितनी है?',
    options: ['1800', '1840', '2040', '1836'],
    answer: 3,
    solution: {
      en: 'Apply the discounts sequentially: ₹2,400 × 0.85 × 0.90 = ₹1,836.',
      hi: 'छूट क्रम से लगाएँ: ₹2,400 × 0.85 × 0.90 = ₹1,836।',
    },
  },
  {
    topic: 'Simple interest',
    en: 'Find the simple interest on ₹6,400 at 7.5% per year for two years, in rupees.',
    hi: '₹6,400 पर 7.5% वार्षिक दर से दो वर्षों का साधारण ब्याज रुपये में निकालिए।',
    options: ['960', '480', '900', '1060'],
    answer: 0,
    solution: {
      en: 'Simple interest = ₹6,400 × 7.5 × 2 ÷ 100 = ₹960.',
      hi: 'साधारण ब्याज = ₹6,400 × 7.5 × 2 ÷ 100 = ₹960।',
    },
  },
  {
    topic: 'Compound interest',
    en: 'Find the compound interest in rupees on ₹8,000 for two years at 10% a year, compounded annually.',
    hi: '₹8,000 पर 10% वार्षिक दर से दो वर्षों का चक्रवृद्धि ब्याज रुपये में निकालिए। ब्याज वार्षिक रूप से जोड़ा जाता है।',
    options: ['1600', '1640', '1680', '1760'],
    answer: 2,
    solution: {
      en: 'The amount is ₹8,000 × 1.1² = ₹9,680. Subtract the principal to get ₹1,680.',
      hi: 'मिश्रधन ₹8,000 × 1.1² = ₹9,680 है। मूलधन घटाने पर ₹1,680 ब्याज मिलता है।',
    },
  },
  {
    topic: 'Time and work',
    en: 'A can finish a job in 12 days and B in 18 days. How long will they take together?',
    hi: 'A किसी काम को 12 दिन में और B 18 दिन में पूरा करता है। दोनों मिलकर कितने दिन लेंगे?',
    options: ['6 days / दिन', '7.2 days / दिन', '8 days / दिन', '9 days / दिन'],
    answer: 1,
    solution: {
      en: 'Together they do 1/12 + 1/18 = 5/36 of the job daily. The job takes 36/5 = 7.2 days.',
      hi: 'दोनों मिलकर प्रतिदिन 1/12 + 1/18 = 5/36 काम करते हैं। पूरा काम 36/5 = 7.2 दिन में होगा।',
    },
  },
  {
    topic: 'Speed and distance',
    en: 'A 150 m train travels at 54 km/h. How long does it take to pass a stationary pole?',
    hi: '150 मीटर लंबी ट्रेन 54 किमी/घंटा की गति से चलती है। एक स्थिर खंभे को पार करने में कितना समय लगेगा?',
    options: ['9 s', '12 s', '15 s', '10 s'],
    answer: 3,
    solution: {
      en: '54 km/h is 15 m/s. The train travels its own length, so time = 150 ÷ 15 = 10 seconds.',
      hi: '54 किमी/घंटा = 15 मीटर/सेकंड। ट्रेन अपनी लंबाई जितनी दूरी तय करती है, इसलिए समय 150 ÷ 15 = 10 सेकंड है।',
    },
  },
  {
    topic: 'Mixture',
    en: '30 L of a mixture has milk and water in the ratio 2:3. How much water must be added to make the ratio 1:2?',
    hi: '30 लीटर मिश्रण में दूध और पानी का अनुपात 2:3 है। अनुपात 1:2 करने के लिए कितना पानी डालना होगा?',
    options: ['6 L', '3 L', '9 L', '12 L'],
    answer: 0,
    solution: {
      en: 'There are 12 L of milk and 18 L of water. The target is 24 L of water, so add 6 L.',
      hi: 'मिश्रण में 12 लीटर दूध और 18 लीटर पानी है। 24 लीटर पानी चाहिए, इसलिए 6 लीटर जोड़ें।',
    },
  },
  {
    topic: 'Algebraic identities',
    en: 'If x + 1/x = 5, what is x² + 1/x²?',
    hi: 'यदि x + 1/x = 5, तो x² + 1/x² का मान क्या है?',
    options: ['21', '22', '23', '25'],
    answer: 2,
    solution: {
      en: 'Squaring gives x² + 2 + 1/x² = 25. Subtract 2 to get 23.',
      hi: 'वर्ग करने पर x² + 2 + 1/x² = 25 मिलता है। 2 घटाने पर उत्तर 23 है।',
    },
  },
  {
    topic: 'Surds',
    en: 'Simplify √72 − √18.',
    hi: '√72 − √18 का सरल रूप निकालिए।',
    options: ['2√2', '3√2', '3√3', '6√2'],
    answer: 1,
    solution: {
      en: 'Rewrite the roots as 6√2 and 3√2. The difference is 3√2.',
      hi: 'मूलों को 6√2 और 3√2 लिखें। उनका अंतर 3√2 है।',
    },
  },
  {
    topic: 'Linear equations',
    en: 'At the intersection of 2x + y = 13 and x − y = 2, what is x?',
    hi: 'रेखाओं 2x + y = 13 और x − y = 2 के प्रतिच्छेद पर x का मान क्या है?',
    options: ['3', '4', '6', '5'],
    answer: 3,
    solution: {
      en: 'Add the equations to get 3x = 15, so x = 5.',
      hi: 'दोनों समीकरण जोड़ने पर 3x = 15 मिलता है, इसलिए x = 5।',
    },
  },
  {
    topic: 'Geometry',
    en: 'The angles of a triangle are in the ratio 2:3:4. What is the largest angle?',
    hi: 'एक त्रिभुज के कोणों का अनुपात 2:3:4 है। सबसे बड़ा कोण कितना है?',
    options: ['80°', '60°', '70°', '90°'],
    answer: 0,
    solution: {
      en: 'Nine parts equal 180°, so four parts equal 4 × 20° = 80°.',
      hi: 'नौ भाग 180° के बराबर हैं। चार भाग 4 × 20° = 80° हैं।',
    },
  },
  {
    topic: 'Mensuration',
    en: 'A cylinder has radius 7 cm and height 10 cm. Find its curved surface area. Use π = 22/7.',
    hi: 'एक बेलन की त्रिज्या 7 सेमी और ऊँचाई 10 सेमी है। उसका वक्र पृष्ठीय क्षेत्रफल निकालिए। π = 22/7 लें।',
    options: ['220 cm²', '308 cm²', '440 cm²', '748 cm²'],
    answer: 2,
    solution: {
      en: 'Curved surface area = 2πrh = 2 × (22/7) × 7 × 10 = 440 cm².',
      hi: 'वक्र पृष्ठीय क्षेत्रफल = 2πrh = 2 × (22/7) × 7 × 10 = 440 वर्ग सेमी।',
    },
  },
  {
    topic: 'Trigonometry',
    en: 'For an acute angle θ, tan θ = 3/4. What is sin θ?',
    hi: 'एक न्यून कोण θ के लिए tan θ = 3/4 है। sin θ का मान क्या है?',
    options: ['4/5', '3/5', '4/3', '3/4'],
    answer: 1,
    solution: {
      en: 'Take opposite = 3 and adjacent = 4. The hypotenuse is 5, so sin θ = 3/5.',
      hi: 'लंब 3 और आधार 4 मानें। कर्ण 5 है, इसलिए sin θ = 3/5।',
    },
  },
  {
    topic: 'Heights and distances',
    en: 'From a point on level ground, the angle of elevation to the top of a 12 m pole is 45°. What is the horizontal distance to the pole?',
    hi: 'समतल भूमि के एक बिंदु से 12 मीटर ऊँचे खंभे के शीर्ष का उन्नयन कोण 45° है। खंभे तक क्षैतिज दूरी कितनी है?',
    options: ['6 m', '18 m', '24 m', '12 m'],
    answer: 3,
    solution: {
      en: 'tan 45° = 1, so the horizontal distance equals the height: 12 m.',
      hi: 'tan 45° = 1 है। इसलिए क्षैतिज दूरी ऊँचाई के बराबर, यानी 12 मीटर है।',
    },
  },
  {
    topic: 'Data interpretation',
    en: 'A shop sold 60, 75 and 90 notebooks on Monday, Tuesday and Wednesday respectively. By what percentage did Wednesday sales exceed Monday sales?',
    hi: 'एक दुकान ने सोमवार, मंगलवार और बुधवार को क्रमशः 60, 75 और 90 कॉपियाँ बेचीं। बुधवार की बिक्री सोमवार से कितने प्रतिशत अधिक थी?',
    options: ['50%', '25%', '33⅓%', '60%'],
    answer: 0,
    solution: {
      en: 'The increase is 90 − 60 = 30. Divide by Monday’s 60 and multiply by 100: 50%.',
      hi: 'वृद्धि 90 − 60 = 30 है। इसे सोमवार की 60 कॉपियों से भाग देकर 100 से गुणा करें: 50%।',
    },
  },
] as const satisfies readonly PracticeQuestion[];
