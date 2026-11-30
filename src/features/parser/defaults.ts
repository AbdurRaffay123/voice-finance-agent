import type { CategoryRef } from '@/types/parser';

const c = (slug: string, name: string, keywords: string, kind: 'expense' | 'income' = 'expense', parent?: string): CategoryRef => ({
  id: `cat-${slug}`, name, kind, ...(parent ? { parentId: `cat-${parent}` } : {}), keywords: keywords.split(',').map((k) => k.trim()),
});

/** Brief 4.2. Ids are stable: they are stored in the ledger. Each list stays within LIMITS.keywordsMax. */
export const DEFAULT_CATEGORIES: CategoryRef[] = [
  c('food', 'Food', `lunch, dinner, breakfast, brunch, restaurant, pizza, burger, biryani, tea, chai, coffee, snack, kfc, mcdonalds, foodpanda, takeaway, takeout,
    cafe, sandwich, shawarma, karahi, bbq, barbecue, juice, soda, ice cream, cake, dessert, sweets, mithai, samosa, meal, cold drink, drinks, paratha, fries, chips,
    chocolate, bakery, donut, nihari, haleem, starbucks, iftar, sehri, dhaba, noodles, pasta, kebab, tikka`),
  c('groceries', 'Groceries', `grocery, vegetable, fruit, milk, egg, bread, rice, flour, atta, sugar, cooking oil, ghee, chicken, meat, beef, mutton, fish, daal, dal, lentils,
    tomato, onion, potato, potatoes, yogurt, butter, cheese, detergent, soap, shampoo, tissue, supermarket, imtiaz, carrefour, spices, salt, tea leaves,
    banana, apple, mango, toothpaste, sabzi, veggies, oil, biscuits, mineral water, kiryana, honey, bottle of water, water bottle`),
  c('bills', 'Bills', 'bill, utility, utilities, water bill, water, utility bill'),
  c('bills-electricity', 'Electricity', 'electricity bill, electric bill, light bill, power bill, electric, bijli, k electric, wapda, lesco, iesco', 'expense', 'bills'),
  c('bills-gas', 'Gas', 'gas bill, sui gas, gas cylinder, lpg, cylinder', 'expense', 'bills'),
  c('bills-internet', 'Internet', 'internet bill, wifi, wi fi, broadband, ptcl, fiber, nayatel, stormfiber, wifi bill', 'expense', 'bills'),
  c('bills-phone', 'Phone', `phone bill, mobile bill, mobile recharge, phone recharge, recharge, easyload, mobile load, mobile balance, balance load, sim, sim card,
    phone credit, mobile package, mobile data, data package, jazz, zong, telenor, ufone, telephone bill`, 'expense', 'bills'),
  c('rent', 'Rent', 'rent, house rent, apartment rent, flat rent, landlord, room rent, monthly rent, shop rent, office rent'),
  c('transport', 'Transport', `taxi, uber, careem, cab, rickshaw, bus, metro, train, indrive, bykea, yango, fare, parking, toll, ride, flight, bus ticket, train ticket,
    air ticket, plane ticket, car rent, rent a car, van, school van, auto, qingqi, toll tax, toll plaza, airfare, lyft, subway fare, commute`),
  c('fuel', 'Fuel', `petrol, diesel, cng, gasoline, petrol pump, gas station, gas for car, gas in car, car gas, bike gas, filled gas, fuel tank, octane, filled up tank, filling up tank, fill up tank, filled tank, full tank`),
  c('health', 'Health', `doctor, medicine, hospital, clinic, pharmacy, dentist, lab test, blood test, checkup, check up, surgery, gym, vitamin, panadol, physiotherapy,
    physiotherapist, glasses, x ray, vaccine, medical, tablets, syrup, ultrasound, operation, eye test, medication, dental, therapy, therapist, prescription`),
  c('education', 'Education', `school, tuition, tuition fee, college, university, book, course, udemy, coursera, stationery, notebook, pen, pencil, exam, academy, tutor,
    semester, school book, admission, school fees, classes, training, college fee, textbook, exam fee, school bag`),
  c('shopping', 'Shopping', `amazon, daraz, electronics, laptop, headphones, earphones, earbuds, charger, watch, mobile phone, bought phone, perfume, cosmetics, makeup,
    furniture, toy, bag, mall, utensils, appliance, crockery, temu, aliexpress, iphone, phone cover, phone case, phone charger, sofa, curtains, tv, television,
    fridge, power bank, handbag, wallet, umbrella, keyboard, monitor, tablet pc, smartwatch, jewelry, jewellery, gadget, samsung phone`),
  c('clothing', 'Clothing', `clothes, shirt, pant, pants, jeans, shoe, dress, suit, kurta, shalwar, shalwar kameez, jacket, sweater, sock, sneakers, sandal, uniform, fabric, cloth,
    trouser, hoodie, cap, scarf, dupatta, abaya, t shirt, belt, coat, skirt, chappal, slippers, stitching, dry cleaning, outfit, tie, vest, joggers, boots, lawn suit, sherwani`),
  c('entertainment', 'Entertainment', `movie, cinema, netflix, spotify, youtube premium, game, playstation, concert, concert ticket, movie ticket, bowling, snooker, picnic, vacation,
    amusement park, disney plus, amazon prime, match ticket, theater, theatre, xbox, cricket match, zoo, museum, trip, netflix subscription, video game`),
  c('home-renovation', 'Home Renovation', `renovation, paint, painter, tile, cement, carpenter, labor, labour, mason, brick, contractor, marble, sanitary, flooring, wood, plaster,
    construction, steel, sand, wallpaper, false ceiling, remodeling, bathroom renovation, kitchen renovation, house renovation, roof`),
  c('maintenance', 'Maintenance', `repair, repairing, mechanic, plumber, plumbing, electrician, car wash, oil change, engine oil, puncture, tyre, tire, ac service, car service, bike service,
    generator repair, car repair, bike repair, laptop repair, phone repair, mobile repair, servicing, service charges, cleaning, tuning, wiring, pest control, car battery, bike tuning, fixed, repaired`),
  c('family', 'Family', `mom, mum, mother, dad, father, wife, husband, son, daughter, kid, children, parents, brother, sister, baby, diaper, pocket money, ammi, abbu, baby formula, grandmother, grandfather, baby food`),
  c('gifts', 'Gifts', 'gift, present, eidi, birthday, birthday gift, wedding gift, flowers, bouquet, eid gift, anniversary gift, salami'),
  c('charity', 'Charity', 'zakat, sadqa, sadaqah, sadaqa, mosque, masjid, donation, donated, beggar, poor, orphanage, edhi, fitrana, khairat, poor people, shaukat khanum, fundraiser'),
  c('business', 'Business', `hosting, domain, office supplies, inventory, stock, software, advertising, ads, marketing, packaging, courier, raw material, shipping,
    facebook ads, google ads, staff salary, staff, printing, business cards, web hosting, server, employee, wholesale, office`),
  c('salary', 'Salary', 'salary, paycheck, pay check, payroll, wage, wages, stipend, bonus, monthly pay, pension', 'income'),
  c('freelance', 'Freelance', 'freelance, freelancing, client, upwork, fiverr, project, gig, freelance project, freelance work, contract work, invoice, toptal, consulting', 'income'),
  c('other', 'Other', 'other, others, miscellaneous, misc'),
];

/** Too generic to beat any other keyword. */
export const WEAK_KEYWORDS: ReadonlySet<string> = new Set(`bill,utility,fee,mall,supermarket,office,business,mom,mum,mother,dad,father,wife,husband,son,daughter,kid,kids,children,parents,
brother,sister,baby,family,birthday,project,other,others,stock,water,staff,employee,poor,landlord,phone,shopping,fixed,repaired,donated,oil,classes,training,restaurant,school,ride,bag,staff,trip,amazon,daraz,temu,aliexpress,foodpanda,imtiaz,carrefour`
  .split(',').map((w) => w.trim()));

/** One word as spoken, two likely categories: the first is proposed, flagged, until a fuller phrase or a learned word decides. */
export const UNSURE_KEYWORDS: ReadonlySet<string> = new Set('book,sofa,curtain,curtains,water,glasses,trip,class'.split(','));
