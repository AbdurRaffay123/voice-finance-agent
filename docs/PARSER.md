# Parser

`parse(transcript, ctx)` turns one spoken transcript into entries plus unparsed chunks. It is a pure function in `src/features/parser`: no React Native, no clock, no I/O, no global state. The same input always gives the same output. `ctx.today` is the only source of "now".

Contract: `src/types/parser.ts` (frozen). Public API: `src/features/parser/index.ts` exports `parse`, `PARSER_VERSION` and `DEFAULT_CATEGORIES`.

## Pipeline

| Step | File | What it does |
|---|---|---|
| 1 | `tokenize.ts` | Tokens with exact character spans. Knows `1,50,000`, `Rs. 500`, `5k`, `2nd`, `5:30 pm`, `31/12/2026`. |
| 2 | `dates.ts` | Finds date words and resolves them from `ctx.today`. Date tokens are then blocked, so they cannot become amounts. |
| 3 | `numbers.ts` | Finds amounts and currencies as exact integers (BigInt micro units). Drops quantities, times, labels and percentages. |
| 4a | `numbers.ts` `applyContext` | Numbers that only describe another amount ("2000 of the 5000 he owes", "down from 5000", "a 1000 discount", "300 change", "of which 500", "which is 56000 rupees") are dead and stay inside that entry. |
| 4b | `numbers.ts` `applyCorrections` | "500, no wait 600", "600 not 500", "500 or 600". The replaced amount is dead and can never become an entry. |
| 5 | `categories.ts`, `people.ts` | Keyword hits (longest phrase wins) and exact known names. |
| 6 | `segment.ts` | Splits at sentence ends, commas and connectors, then joins pieces back unless a new amount or a new money verb starts. |
| 7 | `intent.ts` | Reduces a group to a "shape" (`@0 LENT me #`) and matches ordered rules. The first match gives type, direction and the person slot. |
| 8 | `score.ts`, `index.ts` | Resolves the person, category, date, currency and note; sets confidence and flags. |

Currency exponents and calendar arithmetic come from `src/lib/currency.ts` and `src/lib/dates.ts`; the parser keeps no copy. An unsupported base currency throws `[CURRENCY_UNKNOWN]` as soon as an amount is read. Category looks live in `src/db/seed.ts` and must match `defaults.ts` one to one (parity test).

`vocab.ts` holds the shared word lists. `defaults.ts` holds the default categories.

Steps 2 to 6 use only the base categories and people. Learned terms are applied afterwards, so a learned word can change a category or a person, but never an amount, a span or the number of entries. A property test checks this.

## Guarantees (all tested)

- Entry spans and unparsed spans never overlap.
- Every meaningful word is inside an entry span or an unparsed chunk. Only connectors and pure fillers (`HARD_FILLERS`) may be outside.
- Each amount is used at most once.
- `amountMinor` is a positive safe integer, or null together with `MISSING_AMOUNT`.
- The parser never throws on any text, given a valid context (real `today`, supported `baseCurrency`).

## Rules worth knowing

- **A correction replaces an amount only when it is clearly the same item**: no new item or person is named, or the same word is repeated, or the same amount is restated. "Lunch 800, wait, tea 100" keeps both, both with `AMBIGUOUS_AMOUNT`. The comparison uses the spoken word, never the category.
- **A correction of an earlier item** ("tea 100, fuel 2000, sorry tea 150"): the old piece becomes an unparsed chunk.
- **After a correction the new words decide the direction** ("Ali lent me 500, sorry, I lent Ali 500"). Opposite money verbs: `AMBIGUOUS_INTENT`.
- **Not an entry** (unparsed chunk): own cash withdrawn, a budget, balance, price, score or request, and a plan followed by "but I did not". "Cancel that" and "I didn't buy it" flag the entry before them.
- **Third parties**: "he spent", "Sara paid for...", "Ali got his salary", "Ali returned 500 to Bilal", "Ali said..." are always `AMBIGUOUS_INTENT`.
- **Refund, deposit, change**: "I refunded Ali" is an expense; "Daraz refunded me", "got 1500 back from Daraz" are income; a seller giving change is income + `AMBIGUOUS_INTENT`.
- **After a loan in the same sentence**, "paid him 2000" / "gave me 2000" / "returned 1000" are repayments for that person (`FUZZY_PERSON`). An "owes" sentence before it gets `AMBIGUOUS_INTENT`: the debt may already be recorded.
- **A total said first** that equals the items after it becomes an unparsed chunk. A total that does not match flags every item.
- **Person is set only on loans and repayments.** "Lunch with Ali" keeps the name in the note.
- **No verb, no category, no direction** ("500 rupees"): expense + `AMBIGUOUS_INTENT`.
- **"Gave/sent Ali 500"**: loan_given + `AMBIGUOUS_INTENT`. With "as a loan" it is clean; with "for groceries" it is an expense.
- **"Ali gave me 500" and "received 500 from Ali"**: income + `AMBIGUOUS_INTENT`.
- **Later items in a sentence** take the type and date of the item before them when they have no verb or date of their own.
- **A date after the last item** ("500 on groceries and 200 on fuel yesterday") also covers the earlier items that share the verb, with `AMBIGUOUS_DATE`.
- **Weekday names** mean the most recent past one. On the same weekday: 7 days ago + `AMBIGUOUS_DATE`.
- **Day and month without a year**: this year if it is past; if it is at most 31 days ahead, this year + `FUTURE_DATE` + `AMBIGUOUS_DATE`; otherwise last year, flagged when this year's day is nearer.
- **`d/m/yyyy`** is read day first, and flagged when both numbers could be a month.
- **Due dates** ("until Friday", "he will return it next month") are not the entry date.
- **"bucks"** is the base currency + `ASSUMED_CURRENCY`, unless the base is a dollar.
- **"each", "per kg", "a litre", "twice", "split between", "half of", "1500/2"**: the spoken amount is kept and flagged; nothing is multiplied or divided.
- **Odd numbers are flagged**: "one oh five", "five thousand five", "45.000", "3,50", "minus 500", "eight hundred fifty tea", "5-600", "lunch 5 and dinner 7 hundred".
- **A spoken total** that equals the items before it becomes an unparsed chunk (`UNASSIGNED`).
- **Pronouns** ("He returned 200") take the last named person + `FUZZY_PERSON`; with nobody named: `MISSING_PERSON`.

## Confidence (0 to 1, per field)

| Field | Values |
|---|---|
| type | 0.95 clear verb, 0.8 to 0.9 from category, at most 0.5 when ambiguous |
| amount | 0.98 clear, 0.85 corrected, 0.5 flagged, 0 missing |
| category | 0.98 learned, 0.95 keyword, 0.7 place name, 0.65 weak word, 0.5 ambiguous, 0 unknown, 1 not needed |
| person | 0.98 exact, 0.6 fuzzy, 0.4 unknown or several, 0 missing, 1 not needed |
| date | 1 no date word anywhere, 0.97 spoken, 0.85 carried over, 0.8 another item has a date, 0.5 flagged |

## Flags

| Flag | Set when |
|---|---|
| `MISSING_AMOUNT` | No amount, "a few hundred", zero, or above `MAX_AMOUNT_MINOR` |
| `AMBIGUOUS_AMOUNT` | Approximate, range, "two fifty", "a couple of hundred", unit or shared price, odd grouping, discount or change, unclear correction, too many decimals |
| `UNUSUAL_AMOUNT` | At least 3 earlier entries, and above max and 5x mean, above 3x max, or below 1/20 of mean |
| `UNKNOWN_CATEGORY` / `AMBIGUOUS_CATEGORY` | No keyword / two equally good categories, or one word with two common meanings (`UNSURE_KEYWORDS`: book, sofa, curtains, water...); the first is used |
| `UNKNOWN_PERSON` | `newPersonName` is proposed, also when two people match equally well |
| `MISSING_PERSON` | Loan or repayment without any person |
| `FUZZY_PERSON` | Similar spelling, first name only, pronoun, or two people on one loan |
| `AMBIGUOUS_INTENT` | Direction or type not certain, negated, planned, promised, refused, hypothetical, somebody else's money, or asked as a question |
| `ASSUMED_CURRENCY` | No currency spoken while another item in the sentence has a foreign one |
| `AMBIGUOUS_DATE` / `FUTURE_DATE` | Vague or double meaning / after `ctx.today` |

## Adding a sentence that failed

1. Add a line to `src/features/parser/__tests__/corpus.json` with the **expected** result, decided from the brief before running the parser. Fields: `text`, `group`, `entries` (`type`, `amountMinor`, `currency`, `categoryId`, `person`, `date`; optional exact `flags`), optional `unparsed` texts. A new person is written `new:Name`. `ctx: "exam1"` uses the exam context; `allowFlagged` lists fields that may be wrong if flagged.
   When several outcomes are safe, use `attack.json` instead: short expectations ("EXP 800 food | EXP 100 food !AA"), described in `attackScore.ts`.
2. Run `npx jest src/features/parser/__tests__/corpus.test.ts`. Every failing sentence is printed.
3. Fix the rule, not the sentence: a word goes to `vocab.ts` or `defaults.ts`, a direction to the rule table in `intent.ts`, a split to `segment.ts`.
4. Never change an expected value only to make the test pass.
5. Run `npx jest src/features/parser`. Corpus accuracy must stay at or above 98%.
6. If results change for saved transcripts, raise `PARSER_VERSION`.

The corpus context is fixed: today is Wednesday 2026-11-18, base currency PKR, people Ali, Sara, Bilal (alias Billu), Ahmed Khan, Usman and Ayesha.

## Blind exam

`__tests__/blind.test.ts` scores `.cache/blind/blind.json` (gitignored; skipped when missing) and prints totals only. Nobody working on the parser may read that file, and rules must not be tuned to it.

The first exam (220 sentences) scored 229/273 = 83.9% with parser 1.0.0. It is retired: its sentences are now development data in `corpus.json` (group `exam1 ...`), with "Bills" labels made specific (electricity, gas, internet, phone). Its score after tuning says nothing about unseen speech.

| Development data, parser 1.1.0 | Before (1.0.0) | After |
|---|---|---|
| Retired exam, original labels | 229/273 | 244/263 |
| Retired exam, a Bills subcategory counts as Bills | 247/273 | 263/263 |
| Missing / invented entries | 4 / 10 | 0 / 0 |
| Wrong amount without an amount flag | 14 | 0 |
| Adversarial review (`attack.json`, 140 reviewed sentences) | 2 | 140 |
| Corpus flag rate, `UNKNOWN_*` alone not counted | 103/1088 = 9.5% | 107/1081 = 9.9% |

These are regression figures, not accuracy. Accuracy needs a new unseen exam: run `blind.test.ts` once and record it here.

Known limits: "Ali and Bilal each owe me 500" gives one flagged loan; "Ali borrowed 500 and returned it" leaves "returned it" as an unparsed chunk; a price for one is never multiplied; "water" and similar words are only flagged; unknown idioms can still be read as plain purchases with `UNKNOWN_CATEGORY` only.
