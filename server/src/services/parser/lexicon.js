/**
 * Multilingual lexicon for prescription dictation.
 *
 * Doctors in India routinely code-switch (Hinglish, Tanglish) and speech
 * recognisers return a mix of Latin, Devanagari and Tamil script. Every phrase
 * below is rewritten to an UPPERCASE canonical token before field extraction,
 * so the extraction rules only ever deal with one vocabulary.
 *
 * Order matters: categories are applied top to bottom and, inside a category,
 * longest phrase first.
 */

const L = (token, phrases) => ({ token, phrases });

const COMBINED = [
  L('SLOT_MORNING TIMING_AFTER', ['after breakfast', 'nashte ke baad', 'nashta ke baad', 'नाश्ते के बाद', 'tiffin apram', 'tiffinukku appuram', 'டிபனுக்கு அப்புறம்', 'காலை உணவுக்குப் பிறகு']),
  L('SLOT_MORNING TIMING_BEFORE', ['before breakfast', 'nashte se pehle', 'नाश्ते से पहले', 'tiffinukku munnaadi', 'காலை உணவுக்கு முன்']),
  L('SLOT_AFTERNOON TIMING_AFTER', ['after lunch', 'dopahar ke khane ke baad', 'दोपहर के खाने के बाद', 'மதிய உணவுக்குப் பிறகு']),
  L('SLOT_NIGHT TIMING_AFTER', ['after dinner', 'after supper', 'raat ke khane ke baad', 'रात के खाने के बाद', 'இரவு உணவுக்குப் பிறகு', 'raathiri saapattukku appuram']),
  L('SLOT_NIGHT TIMING_BEFORE', ['before dinner', 'raat ke khane se pehle', 'रात के खाने से पहले', 'இரவு உணவுக்கு முன்']),
];

const TIMING = [
  L('TIMING_AFTER', ['after food', 'after meals', 'after meal', 'after eating', 'post meal', 'post meals', 'khana khane ke baad', 'khane ke baad', 'khaane ke baad', 'khane ke bad', 'bhojan ke baad', 'खाना खाने के बाद', 'खाने के बाद', 'भोजन के बाद', 'saapattukku appuram', 'saapattukku apram', 'sapadukku apram', 'sapattukku apram', 'saapaatukku piragu', 'saapitta piragu', 'saapittu', 'sapittu', 'சாப்பாட்டுக்கு அப்புறம்', 'சாப்பிட்ட பிறகு', 'சாப்பிட்டு', 'உணவுக்குப் பின்', 'உணவுக்குப் பிறகு', 'உணவுக்கு பிறகு', 'உணவுக்குப்பின்']),
  L('TIMING_BEFORE', ['before food', 'before meals', 'before meal', 'before eating', 'khane se pehle', 'khaane se pehle', 'khane ke pehle', 'khane se pahle', 'bhojan se pehle', 'खाने से पहले', 'भोजन से पहले', 'saapattukku munnaadi', 'sapadukku munnadi', 'saapidurathukku munnaadi', 'சாப்பாட்டுக்கு முன்னாடி', 'சாப்பிடுவதற்கு முன்', 'உணவுக்கு முன்']),
  L('TIMING_WITH', ['with food', 'with meals', 'with meal', 'khane ke saath', 'khane ke sath', 'खाने के साथ', 'saapattodu', 'saapadudan', 'உணவுடன்', 'சாப்பாட்டோடு']),
  L('TIMING_EMPTY', ['empty stomach', 'on an empty stomach', 'khali pet', 'khaali pet', 'खाली पेट', 'verum vayitril', 'verum vayithula', 'வெறும் வயிற்றில்']),
  L('TIMING_BED', ['at bedtime', 'bed time', 'bedtime', 'before sleep', 'before sleeping', 'before bed', 'sone se pehle', 'sone se pahle', 'सोने से पहले', 'thoongum munbu', 'thoongarathukku munnaadi', 'தூங்கும் முன்', 'தூங்குவதற்கு முன்']),
];

const INSTRUCTIONS = [
  L('INSTR_NOCRUSH', ['do not crush', "don't crush", 'do not chew', "don't chew", 'swallow whole', 'chabana nahi', 'chaba ke mat', 'मत चबाएं', 'கடிக்க வேண்டாம்']),
  L('INSTR_WATER', ['with plenty of water', 'with lots of water', 'zyada paani ke saath', 'jyada pani ke sath', 'खूब पानी के साथ', 'neraiya thanni', 'நிறைய தண்ணீர்']),
  L('INSTR_SHAKE', ['shake well', 'hila kar', 'हिलाकर', 'kulukki']),
  L('INSTR_COURSE', ['complete the course', 'complete course', 'full course', 'course poora', 'कोर्स पूरा', 'muzhu course']),
  L('INSTR_ALCOHOL', ['avoid alcohol', 'no alcohol', 'sharab nahi', 'शराब नहीं', 'மது வேண்டாம்']),
  L('INSTR_FEVER', ['if fever', 'for fever', 'in case of fever', 'bukhar ho to', 'bukhar hone par', 'बुखार हो तो', 'बुखार होने पर', 'kaichal irundhaal', 'kaichal irundha', 'காய்ச்சல் இருந்தால்']),
  L('INSTR_PAIN', ['if pain', 'for pain', 'in case of pain', 'dard ho to', 'dard hone par', 'दर्द हो तो', 'दर्द होने पर', 'vali irundhaal', 'vali irundha', 'வலி இருந்தால்']),
  L('INSTR_DISSOLVE', ['dissolve in water', 'mix in water', 'paani mein gholkar', 'पानी में घोलकर', 'thanniyil karaithu', 'தண்ணீரில் கரைத்து']),
];

const INSTRUCTION_TEXT = {
  INSTR_NOCRUSH: 'Swallow whole; do not crush or chew',
  INSTR_WATER: 'Take with plenty of water',
  INSTR_SHAKE: 'Shake well before use',
  INSTR_COURSE: 'Complete the full course',
  INSTR_ALCOHOL: 'Avoid alcohol',
  INSTR_FEVER: 'Only if fever',
  INSTR_PAIN: 'Only if pain',
  INSTR_DISSOLVE: 'Dissolve in water before taking',
};

const FREQUENCY = [
  L('FREQ_WEEKLY', ['once a week', 'once weekly', 'weekly once', 'every week', 'hafte mein ek baar', 'hafte me ek bar', 'हफ्ते में एक बार', 'सप्ताह में एक बार', 'vaarathukku oru murai', 'vaarathukku oru thadavai', 'வாரத்திற்கு ஒரு முறை', 'வாரம் ஒரு முறை']),
  L('FREQ_4', ['four times a day', 'four times daily', 'four times', 'qid', 'qds', 'char baar', 'chaar baar', 'चार बार', 'naalu murai', 'naalu velai', 'நான்கு முறை', 'நாலு வேளை', 'நான்கு வேளை']),
  L('FREQ_3', ['thrice daily', 'thrice a day', 'three times a day', 'three times daily', 'three times', 'thrice', 'tds', 'tid', 'din mein teen baar', 'teen baar', 'tin bar', 'तीन बार', 'moonu murai', 'moonu velai', 'moonu vaati', 'மூன்று முறை', 'மூன்று வேளை', 'மூணு வேளை']),
  L('FREQ_2', ['twice daily', 'twice a day', 'two times a day', 'two times daily', 'two times', 'twice', 'bd', 'bid', 'din mein do baar', 'do baar', 'do bar', 'दिन में दो बार', 'दो बार', 'rendu murai', 'rendu velai', 'rendu vaati', 'irandu murai', 'இரண்டு முறை', 'இரண்டு வேளை', 'ரெண்டு வேளை', 'ரெண்டு முறை']),
  L('FREQ_1', ['once daily', 'once a day', 'once in a day', 'one time a day', 'daily once', 'od', 'din mein ek baar', 'roz ek baar', 'ek baar', 'ek bar', 'दिन में एक बार', 'एक बार', 'dinamum oru murai', 'oru murai', 'oru velai', 'oru vaati', 'ஒரு முறை', 'ஒரு வேளை', 'once']),
  L('FREQ_SOS', ['as and when required', 'when required', 'as required', 'as needed', 'if needed', 'if required', 'when needed', 'sos', 'prn', 'zarurat padne par', 'zaroorat ho to', 'ज़रूरत पड़ने पर', 'जरूरत पड़ने पर', 'thevaippattaal', 'thevai patta', 'தேவைப்பட்டால்']),
  L('FREQ_DAILY', ['every day', 'everyday', 'daily', 'roz', 'roj', 'rozana', 'रोज़', 'रोज', 'रोजाना', 'dinamum', 'thinamum', 'தினமும்']),
];

const SLOTS = [
  L('SLOT_MORNING', ['in the morning', 'morning', 'subah', 'subhe', 'सुबह', 'kaalaiyila', 'kaalaila', 'kaalai', 'kalai', 'காலையில்', 'காலை']),
  L('SLOT_AFTERNOON', ['afternoon', 'noon', 'dopahar', 'dopehar', 'dophar', 'दोपहर', 'madhiyam', 'mathiyam', 'mathiyanam', 'மதியம்']),
  L('SLOT_EVENING', ['in the evening', 'evening', 'shaam', 'sham', 'शाम', 'saayankaalam', 'maalai', 'மாலை']),
  L('SLOT_NIGHT', ['at night', 'night', 'raat', 'raat ko', 'रात', 'रात को', 'iravu', 'iravil', 'rathiri', 'raathiri', 'இரவு', 'இரவில்', 'ராத்திரி']),
];

const FORMS = [
  L('FORM_SYRUP', ['syrup', 'syp', 'suspension', 'सिरप', 'சிரப்']),
  L('FORM_INHALER', ['inhaler', 'इनहेलर', 'இன்ஹேலர்']),
  L('FORM_INJECTION', ['injection', 'inj', 'इंजेक्शन', 'ஊசி']),
];

const UNITS = [
  L('UNIT_MCG', ['micrograms', 'microgram', 'mcg', 'µg']),
  L('UNIT_MG', ['milli grams', 'milli gram', 'mili grams', 'mili gram', 'miligrams', 'miligram', 'milligrams', 'milligram', 'mgs', 'm.g.', 'mg.', 'mg', 'मिलीग्राम', 'मि.ग्रा.', 'மில்லிகிராம்', 'மி.கி']),
  L('UNIT_ML', ['millilitres', 'millilitre', 'milliliters', 'milliliter', 'ml', 'मिलीलीटर', 'मि.ली.', 'மில்லி', 'மி.லி']),
  L('UNIT_IU', ['international units', 'iu', 'units']),
  L('UNIT_G', ['grams', 'gram', 'gm']),
  L('UNIT_TABLET', ['tablets', 'tablet', 'tabs', 'tab', 'goliyan', 'goliyaan', 'goli', 'गोलियां', 'गोलियाँ', 'गोली', 'maathiraigal', 'maathirai', 'mathirai', 'மாத்திரைகள்', 'மாத்திரை']),
  L('UNIT_CAPSULE', ['capsules', 'capsule', 'caps', 'cap', 'कैप्सूल', 'கேப்ஸ்யூல்']),
  L('UNIT_PUFF', ['puffs', 'puff', 'पफ', 'பஃப்']),
  L('UNIT_DROP', ['drops', 'drop', 'boondein', 'boond', 'बूंदें', 'बूंद', 'sottu', 'சொட்டு']),
  L('UNIT_SACHET', ['sachets', 'sachet', 'packets', 'packet', 'pouch', 'पाउच', 'पैकेट', 'பாக்கெட்']),
  L('UNIT_TSP', ['teaspoons', 'teaspoon', 'tsp', 'chammach', 'चम्मच', 'thekkarandi', 'தேக்கரண்டி']),
];

const DURATION = [
  L('DUR_MONTH', ['months', 'month', 'mahine', 'mahina', 'mahino', 'महीने', 'महीना', 'maadhangal', 'maadham', 'maasam', 'மாதங்கள்', 'மாதம்']),
  L('DUR_WEEK', ['weeks', 'week', 'hafte', 'hafta', 'saptah', 'हफ्ते', 'हफ्ता', 'सप्ताह', 'vaarangal', 'vaaram', 'வாரங்கள்', 'வாரம்']),
  L('DUR_DAY', ['days', 'day', 'din', 'dino', 'दिनों', 'दिन', 'naatkalukku', 'naatkal', 'naalukku', 'naal', 'நாட்களுக்கு', 'நாட்கள்', 'நாளுக்கு', 'நாள்']),
];

const ALL_SCOPE = ['all for', 'all of them for', 'sab', 'sabhi', 'सभी', 'सब', 'ellaam', 'ellam', 'எல்லாம்'];

// Number words. English is converted everywhere; Hindi/Tamil only when they
// sit directly before a unit/duration token (they collide with ordinary words).
const EN_NUMBERS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const EN_SCALES = { hundred: 100, thousand: 1000, lakh: 100000 };

const LOCAL_NUMBERS = {
  // Hindi (romanised + Devanagari)
  ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, chah: 6, saat: 7, aath: 8, nau: 9, das: 10,
  pandrah: 15, bees: 20, pachees: 25, tees: 30, chalis: 40, chaalis: 40, pachaas: 50, sau: 100, aadha: 0.5, aadhi: 0.5, adha: 0.5,
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, 'पंद्रह': 15, 'बीस': 20, 'तीस': 30, 'आधा': 0.5, 'आधी': 0.5,
  // Tamil (romanised + Tamil script)
  oru: 1, onnu: 1, onru: 1, rendu: 2, irandu: 2, moonu: 3, moondru: 3, naalu: 4, naangu: 4, anju: 5, ainthu: 5, aaru: 6, ezhu: 7, ettu: 8, pathu: 10, padhinanju: 15, irupathu: 20, muppathu: 30, arai: 0.5,
  'ஒரு': 1, 'ஒன்று': 1, 'இரண்டு': 2, 'ரெண்டு': 2, 'மூன்று': 3, 'மூணு': 3, 'நான்கு': 4, 'நாலு': 4, 'ஐந்து': 5, 'அஞ்சு': 5, 'பத்து': 10, 'பதினைந்து': 15, 'இருபது': 20, 'முப்பது': 30, 'அரை': 0.5,
};

module.exports = {
  COMBINED,
  TIMING,
  INSTRUCTIONS,
  INSTRUCTION_TEXT,
  FREQUENCY,
  SLOTS,
  FORMS,
  UNITS,
  DURATION,
  ALL_SCOPE,
  EN_NUMBERS,
  EN_SCALES,
  LOCAL_NUMBERS,
};
