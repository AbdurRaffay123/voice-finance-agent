/** Word lists shared by the parser modules. */
const set = (s: string): ReadonlySet<string> => new Set(s.trim().split(/\s+/));

/** Dropped when reading intent. Only HARD_FILLERS may fall outside every span. */
export const FILLERS = set(`um uh umm uhh uhm hmm hm mm ah ahh er erm okay ok so well yeah yes yep like basically literally
  actually just alright right anyway please kindly maybe probably only really also too there`);
export const HARD_FILLERS = set('um uh umm uhh uhm hmm hm mm ah ahh er erm okay ok so well yeah yes yep alright and then also plus but');

export const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, forteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
export const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, ninty: 90 };
export const SCALES: Record<string, number> = {
  thousand: 1e3, thousands: 1e3, k: 1e3, grand: 1e3, hazar: 1e3, hazaar: 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, lak: 1e5,
  million: 1e6, millions: 1e6, mn: 1e6, m: 1e6, crore: 1e7, crores: 1e7, cr: 1e7, karor: 1e7, billion: 1e9, bn: 1e9,
};

export const RELATIONS = set(`brother sister mom mum mother dad father wife husband son daughter parents friend friends uncle aunt aunty auntie
  cousin boss neighbor neighbour landlord shopkeeper bank client colleague coworker manager roommate partner grandmother grandfather
  ammi abbu ami abu mama chacha khala phupo nephew niece fiance fiancee teacher employer buddy kid kids children
  tenant guard waiter driver maid sweeper cook gardener watchman beggar worker servant helper tailor barber cleaner`);
/** People you pay for work: giving them money is an expense, not a loan. */
export const SERVICE = set('guard waiter driver maid sweeper cook gardener watchman beggar worker servant helper tailor barber cleaner teacher');
export const KIN = set(`brother sister mom mum mother dad father wife husband son daughter parents ammi abbu ami abu grandmother grandfather kid kids children`);
export const HONORIFICS = set('bhai sahab sahib saab baji apa appi jan jaan uncle aunty auntie sir madam ji mr mrs ms dr');
export const PAYERS = set('client company boss office employer customer manager university school job work tenant');

export const MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6, july: 7, jul: 7,
  august: 8, aug: 8, september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
};
export const WEEKDAYS: Record<string, number> = {
  monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3, wed: 3, thursday: 4, thu: 4, thurs: 4, friday: 5, fri: 5, saturday: 6, sunday: 0,
};

/** Countable units: a number in front of one of these is a quantity. */
export const QUANTITY_UNITS = set(`kg kgs kilo kilos kilogram kilograms gram grams g gm gms liter liters litre litres ltr l ml packet packets pack packs box boxes
  bottle bottles piece pieces pcs pair pairs dozen ticket tickets cup cups plate plates person persons people kid kids students month months day days
  week weeks year years hour hours hrs hr minute minutes min mins second seconds km kms kilometer kilometers kilometre mile miles meter meters metre metres feet
  gb mb percent times time bag bags can cans loaf loaves carton cartons set sets tray trays tablet tablets bedroom inch inches unit units o'clock oclock
  guests friends slices seater star mg mcg page pages sheet sheets copy copies photos call calls message messages step steps run runs wickets overs goals
  marks degrees calories reps rounds laps followers views likes episodes songs trees floors marla kanal tola ton tons ounce ounces oz
  watts volts sqft kilometres centimeters centimetres cm mm gallons`);
/** "iPhone 15", "Block 6": the number is a name. */
export const LABEL_BEFORE = set(`block sector phase house flat room number class grade iphone galaxy chapter level season episode part route gate platform
  floor model version windows step size age apartment street road terminal page highway channel playstation turning turned aged`);
/** A long number right after these is a reference when the sentence also has a price. */
export const HARD_LABELS = set('invoice reference ref roll code pin id tracking');

export const PREPOSITIONS = set('on for to from in at as of with by into onto towards worth about against per');
export const DETERMINERS = set('a an the my our his her their your this that these those some any one new old another extra more');
export const CONNECTORS = set('and then also plus but');
export const PRONOUN_SUBJECTS = set("i we he she they it you that this there who it's that's he's she's everyone somebody someone");
export const BE_VERBS = set('is was are were be been am being had has have');

/** Canonical verb for every spelling we react to. */
const VERB_FORMS: Record<string, string> = {
  LENT: 'lent lend lends lending loaned loans lended leant', BOR: 'borrowed borrow borrows borrowing', OWE: 'owe owes owed owing',
  RET: 'returned return returns repaid repay repays repayed repaying', RECBACK: 'recovered recover', REPAYN: 'repayment repayments payback', SETTLE: 'cleared settled clear settle',
  PAY: 'paid pay pays paying payed', GIVE: 'gave give gives given giving handed', SEND: 'sent send sends transferred transfer transfers sending wired',
  GOT: 'got get gets getting gotten', REC: 'received receive receives recieved receiving collected collect', TOOK: 'took take takes taken taking',
  BUY: 'bought buy buys buying purchased purchase purchases', SPEND: 'spent spend spends spending', EARN: 'earned earn earns earning',
  SOLD: 'sold sell sells selling', CREDIT: 'credited', DEPOSIT: 'deposited', REFUND: 'refund refunded reimbursed reimbursement cashback',
  ORDER: 'ordered order subscribed renewed booked', DONATE: 'donated donate', CHARGE: 'charged charge cost costs costed costing',
  FILL: 'filled fill refilled recharged topped', FIX: 'fixed repaired', ATE: 'ate drank', MADE: 'made', WITHDRAW: 'withdrew withdraw withdrawn',
};
export const VERBS: ReadonlyMap<string, string> = new Map(Object.entries(VERB_FORMS).flatMap(([c, ws]) => ws.split(' ').map((w) => [w, c] as const)));
/** Start an entry even when no amount was heard. */
export const STRONG = set('LENT BOR OWE RET SETTLE PAY BUY SPEND EARN DONATE ORDER REPAYN');

export const LOAN_WORDS = set('loan udhaar udhar qarz qarza udhari');
export const MODALS = set("will would should must shall need needs needed want wants wanted plan planning planned going gonna might could can i'll he'll she'll they'll we'll you'll refused refuse refuses promised promise promises offered offers trying tried hope hoping hopes wish considering thinking cancelled canceled cancel");
export const NEGATIONS = set("not didn't don't doesn't haven't hasn't hadn't never won't wasn't isn't can't cannot couldn't wouldn't shouldn't didnt dont doesnt wont wasnt");
export const GENERIC_OBJECTS = set('thing things stuff item items money cash amount rupees everything something anything nothing expenses expense today total rest');

/** Never a person name. Category keywords, currencies, dates and numbers are excluded separately. */
export const STOP = set(`i me my mine we us our you your he him his she her they them their it its this that these those there here who whom which what when where why how
  a an the and or but so because if than then also plus too very much many more most some any all each both every no not yes of on for to from in at as by with
  without into onto over under about around against after before during until till since per via up down off out back again still already just only even
  is was are were be been being am do does did done has have had having will would should must shall can could may might need needs want wants going went go goes gone
  come came comes coming today tonight yesterday tomorrow morning evening afternoon night week month year day days weeks months years ago last next now later recently
  money cash rupees amount bill bills loan loans debt dues balance payment payments advance total rest half quarter couple few several dozen hundred thousand
  thing things stuff item items something anything nothing everything someone somebody everyone other others another new old big small good nice great
  first second third finally later okay thanks thank please hello hi hey wait sorry oops correction mean scratch remind call let know think thought said say says told
  tell asked ask met meet see saw made make makes making bought sold spent paid lent borrowed work job project order online shop store market mall
  office home house place restaurant account card worth total altogether overall approximately roughly nearly almost extra only cost price charge fee fees tip
  hisaab hisab ka ki ke ne ko se liya diya hai tha`);
