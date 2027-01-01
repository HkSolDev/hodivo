# Mock test answer keys and questions to fix

Found while checking Hindi translations. On 2027-01-01 these 11 were taken out of their papers on both databases
(rows kept): ssc-cgl 2026-01-19 q3; 2023-03-02 q1, q135; 2023-03-07 q13, q149,
q150; 2023-10-26 q18; 2025-01-18 q19, q42; upsc-epfo-2023-apfc q35;
upsc-epfo-2025-rt q21. Undo data: `outputs/removed-questions-backup-2027-01-01.txt`.
Re-importing a paper would add them back. Everything else below is not fixed.
Add new findings from each `outputs/hindi/<paper>/check.md`.
Verify each one against the original paper before changing a key.

## Wrong answer key

| Paper                       | Question | Stored             | Correct    | Why                                  |
| --------------------------- | -------- | ------------------ | ---------- | ------------------------------------ |
| ssc-cgl-2025-t2-p1-20260119 | q3       | d (23/120)         | a (25/120) | verified by counting the multiples   |
| ssc-cgl-2022-t2-p1-20230302 | q135     | d (A :10)          | c (A10)    | Excel cell reference                 |
| ssc-cgl-2024-t2-p1-20250120 | q145     | d (Layer 3 Switch) | b (Bridge) | forwarding by MAC address is layer 2 |
| ssc-cgl-2024-t2-p1-20250118 | q42      | a                  | b (only I) | statement II restates the sentence   |

## No option is correct

| Paper                       | Question | Why                               |
| --------------------------- | -------- | --------------------------------- |
| ssc-cgl-2024-t2-p1-20250118 | q19      | stored key d does not follow      |
| ssc-cgl-2022-t2-p1-20230302 | q1       | answer 1296/29 min is not offered |
| ssc-cgl-2023-t2-p1-20231026 | q18      | expression evaluates negative     |

## Debatable, review the key

| Paper                                        | Question | Note                                                   |
| -------------------------------------------- | -------- | ------------------------------------------------------ |
| ssc-cgl-2024-t2-p1-20250120                  | q54      | stored c, checker says b                               |
| ssc-cgl-2024-t2-p1-20250120                  | q110     | stored b (third), Rabatak inscription gives c (fourth) |
| ssc-cgl-2024-t2-p1-20250120                  | q118     | ambiguous                                              |
| rrb-ntpc-grad-cen-03-2015-cbt1-2016-04-27-s3 | q96      | no option is clearly correct                           |

## Broken English text

| Paper                                        | Questions                                                         |
| -------------------------------------------- | ----------------------------------------------------------------- |
| ssc-cgl-2025-t2-p1-20260119                  | q5, q15 broken; q74, q80 missing highlight; q93–q97 wrong passage |
| ssc-cgl-2024-t2-p1-20250120                  | q20, q26 broken; q108 "judge" should be "jurist"                  |
| ssc-cgl-2022-t2-p1-20230302                  | q12 expression missing; q25 mixed fractions flattened             |
| ssc-cgl-2022-t2-p1-20230306                  | q5, q27 mixed fractions flattened; q19 lost superscript (4x²)     |
| ssc-cgl-2023-t2-p1-20231026                  | q125 lost superscripts (10⁻²²)                                    |
| rrb-ntpc-grad-cen-03-2015-cbt1-2016-04-27-s3 | q12 seems to have lost a blank                                    |

## RRB problems found without an answer key

| Paper                                        | Question | Problem                                                                                                                                                                   |
| -------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| rrb-ntpc-cbt-1-d01                           | q043     | Two defensible answers: 195 (only non-square) and 144 (only even number). Intended answer is 195.                                                                         |
| rrb-ntpc-grad-cen-01-2019-cbt2-2022-05-09-s2 | q2       | Broken English: "When k > 0, is subtracted" has a stray comma; should read "When k > 0 is subtracted".                                                                    |
| rrb-ntpc-grad-cen-01-2019-cbt2-2022-05-09-s2 | q41      | Broken English: "then find. ∠OPQ" has a stray full stop; should read "then find ∠OPQ."                                                                                    |
| rrb-ntpc-grad-cen-01-2019-cbt2-2022-05-09-s2 | q62      | Broken English in option d: "does not go any further transformation" should read "does not undergo any further transformation".                                           |
| rrb-ntpc-grad-cen-03-2015-cbt2-2017-01-19-s3 | q10      | Broken English: "All irrational number are" should read "All irrational numbers are".                                                                                     |
| rrb-ntpc-grad-cen-03-2015-cbt2-2017-01-19-s3 | q68      | Flawed in English and Hindi: the stem calls all four items dance forms, but Madhubani is a painting style, so the premise is false.                                       |
| rrb-ntpc-grad-cen-03-2015-cbt2-2017-01-19-s3 | q118     | No correct option as printed: the bar is only over the 6, giving 2.5666... = 2 51/90. Option b (2 56/99) is right only if the bar covers 56.                              |
| rrb-ntpc-grad-cen-05-2024-cbt1-2025-06-24-s3 | q74      | Ambiguous: "launched the IndiaAI initiatives in 2025" names no specific initiative; the IndiaAI Mission itself was approved in 2024.                                      |
| rrb-ntpc-grad-cen-05-2024-cbt1-2025-06-24-s3 | q85      | Broken wording: a "hollow" shell with internal radius 0 cm is a solid sphere; option b is still the only one that fits.                                                   |
| rrb-ntpc-grad-cen-05-2024-cbt1-2025-06-24-s3 | q90      | Wrong premise: AI for Good was launched by ITU in 2017, not 2025; option d is the intended answer.                                                                        |
| rrb-ntpc-grad-cen-05-2024-cbt2-2025-10-13-s2 | q17      | Broken English in option d: "equal pay for equal for men and women" is missing "work" (Hindi is correct).                                                                 |
| rrb-ntpc-grad-cen-05-2024-cbt2-2025-10-13-s2 | q89      | Reversed wording: it is Unicode that keeps backward compatibility with ASCII, not ASCII with Unicode; option c is still the only correct one.                             |
| rrb-ntpc-grad-cen-05-2024-cbt2-2025-10-13-s2 | q90      | Possibly two correct options: a "From - To" range (a) also plays only some slides without a new file; c (Custom Slide Show) is the intended answer.                       |
| rrb-ntpc-grad-cen-05-2024-cbt2-2025-10-13-s2 | q105     | Name typo in English option b: "Bipan Chandra Pal" should be "Bipin Chandra Pal" (Hindi is correct).                                                                      |
| rrb-ntpc-grad-cen-06-2025-cbt1-2026-03-17-s3 | q2       | Data is inconsistent: A+B+C takes 40 days but B+C takes 72 and B = 1.5A, which gives C a negative efficiency. The intended answer (36 days) still follows arithmetically. |
| rrb-ntpc-grad-cen-06-2025-cbt1-2026-03-17-s3 | q37      | False premise: Tamil was declared a classical language by the Government of India (2004), not by the Constitution.                                                        |
| rrb-ntpc-grad-cen-06-2025-cbt1-2026-03-17-s3 | q80      | Options b (significant reduction) and c (continuous decline with rebounds) can both describe agriculture's falling share of GDP.                                          |
| rrb-ntpc-grad-cen-06-2025-cbt2-2026-07-10-s1 | q18      | The figure the English question refers to is missing.                                                                                                                     |
| rrb-ntpc-grad-cen-06-2025-cbt2-2026-07-10-s1 | q42      | 'How many times do they meet before they both return together' gives 9 if the meeting at the start point is counted and 8 if not; both 8 and 9 are options.               |
| rrb-ntpc-grad-cen-06-2025-cbt2-2026-07-10-s1 | q80      | Broken English: 'securing and protecting them as effectively' has lost the words 'as it may a social order' from Article 38.                                              |

## Further checks

| Paper                                        | Question | Problem                                                                                                                                                                                          |
| -------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| rrb-ntpc-graduate-2024-cbt2-13oct-shift1     | q35      | Two defensible answers: a (Foreshore) and d (Tidal zone) both describe the zone between low and high tide.                                                                                       |
| rrb-ntpc-graduate-2025-cbt1-05jun-shift1-pdf | q13      | No clearly correct option: none describes a root fault that hinders gas exchange while leaving water absorption unaffected (b is about aerial organs, not the root).                             |
| rrb-ntpc-graduate-2025-cbt1-05jun-shift1-pdf | q21      | No correct option: the expression as written equals 29.25; options are 21, 13, 8, 17. A symbol or number was probably lost.                                                                      |
| rrb-ntpc-graduate-2025-cbt1-05jun-shift1-pdf | q99      | Unclear question: 'promoting inter-caste and inter-religious marriages through legislation' does not point clearly to any one option.                                                            |
| rrb-ntpc-graduate-2025-cbt1-13jun-shift2-pdf | q5       | English option d reads 'Cooper' instead of 'Copper'.                                                                                                                                             |
| rrb-ntpc-graduate-2025-cbt1-13jun-shift2-pdf | q18      | Options a and c read 'km/hf' instead of 'km/hr' (English and Hindi).                                                                                                                             |
| rrb-ntpc-graduate-2025-cbt1-13jun-shift2-pdf | q28      | No single correct option: the Great Himalaya is also called the Inner Himalayas (b, as in NCERT) as well as the Central Axial Range (c).                                                         |
| rrb-ntpc-graduate-2025-cbt1-13jun-shift2-pdf | q42      | English has 'ax2' instead of 'ax²' (lost superscript).                                                                                                                                           |
| rrb-ntpc-graduate-2025-cbt1-13jun-shift2-pdf | q70      | English has '6x2' instead of '6x²' (lost superscript), which changes the answer if read literally.                                                                                               |
| rrb-ntpc-graduate-2025-cbt1-20jun-shift1-pdf | q39      | English says a man swims but asks for the speed of the boat (Hindi carries the same mismatch).                                                                                                   |
| rrb-ntpc-graduate-2025-cbt1-20jun-shift1-pdf | q69      | Garbled question: it asks for how many days NTEP is implemented; it appears to mean the 100-day TB campaign.                                                                                     |
| rrb-ntpc-graduate-2025-cbt1-20jun-shift1-pdf | q70      | Prompt lists A, B, L, M, S, T, Z but refers to N.                                                                                                                                                |
| rrb-ntpc-graduate-2025-cbt1-20jun-shift1-pdf | q76      | Statements are unnumbered in English and Hindi although the options refer to 1, 2 and 3.                                                                                                         |
| rrb-ntpc-graduate-2025-cbt1-20jun-shift1-pdf | q77      | No clearly correct option: the Charter Act of 1853 added six legislative members (not offered); 12 (d) is the size of the whole Legislative Council.                                             |
| rrb-ntpc-graduate-2025-cbt1-shift1-pdf       | q29      | English typos: 'vertitically', 'elevatition'.                                                                                                                                                    |
| rrb-ntpc-graduate-2025-cbt1-shift1-pdf       | q32      | Two correct options: Bangladesh+Pakistan (a) and Pakistan+Nepal (d) are both longer than the China border.                                                                                       |
| rrb-ntpc-graduate-2025-cbt1-shift1-pdf       | q50      | English has flattened superscripts: 'x2', '9B2', '16K2' mean x², B², K².                                                                                                                         |
| rrb-ntpc-graduate-2025-cbt1-shift1-pdf       | q100     | English option d has a stray quote: '92 "'.                                                                                                                                                      |
| rrb-ntpc-graduate-2025-cbt1-shift2-pdf       | q34      | English grammar: 'one of the number' should be 'one of the numbers'.                                                                                                                             |
| rrb-ntpc-graduate-2025-cbt1-shift2-pdf       | q75      | English grammar: 'primary objectives' should be 'primary objective'.                                                                                                                             |
| rrb-ntpc-graduate-2025-cbt1-shift2-pdf       | q78      | Broken English: 'will a sum of money 5 times itself' is missing 'become'.                                                                                                                        |
| rrb-ntpc-graduate-2025-cbt1-shift2-pdf       | q100     | English option d has a stray quote: '108 "'.                                                                                                                                                     |
| ssc-cgl-2022-t2-p1-20230307                  | q13      | No correct option: 15/8 of a decagon's interior angle (144°) is 270°, which is impossible. Stored key a (20) would fit '15/16' (octagon, 20 diagonals), likely a source typo.                    |
| ssc-cgl-2022-t2-p1-20230307                  | q15      | Skipped, but recoverable: 'a cotθ = b cosecθ = p' should read 'a cotθ + b cosecθ = p'; then p² - q² = b² - a² (option a).                                                                        |
| ssc-cgl-2022-t2-p1-20230307                  | q27      | Broken English: mixed fractions are flattened in the options ('222/9%' means 22 2/9%; also 38 2/9%, 33 1/3%, 27 1/9%). Hindi options are fixed in 'set'; English still needs the same fix.       |
| ssc-cgl-2022-t2-p1-20230307                  | q51      | Suspected wrong key: stored d (both I and II follow); correct is likely b (only I). The statement reports mistakes, not irregularities by employees, so II does not follow.                      |
| ssc-cgl-2022-t2-p1-20230307                  | q149     | No clearly incorrect statement: all four options are true. Stored key a ('also called peripheral device') is itself a true statement.                                                            |
| ssc-cgl-2022-t2-p1-20230307                  | q150     | Suspected wrong key: stored c (tapes are not suitable for random access) is a true statement, so it is not the incorrect one; the likely intended answer is d (no addressing in magnetic tapes). |

## Further checks

| Paper                     | Question | Problem                                                                                                                                                                                                                                                                              |
| ------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| upsc-cse-2023-prelims-gs1 | q29      | English lost a comma: 'other than population area and income distance' should read 'other than population, area and income distance'. Hindi is correct.                                                                                                                              |
| upsc-epfo-2023-apfc       | q35      | Suspected wrong key: stored c (Common Law Right), correct b (Statutory Right). In India the right to strike is not fundamental and is recognised only as regulated by statute (Industrial Disputes Act).                                                                             |
| upsc-epfo-2023-apfc       | q43      | Suspected wrong key and no single correct option: stored d. Options a (wrong personal account credited), b (wrong amount in day book) and c (error of principle) all leave the trial balance agreeing; d (posting error) is normally detected. The intended answer is most likely c. |
| upsc-epfo-2023-eo-ao      | q50      | Stem 'responsible for managing the communication between computers in the network' does not single out one layer; stored c (Session) is debatable against a (Network).                                                                                                               |
| upsc-epfo-2025-rt         | q21      | Suspected wrong key, low confidence: stored a (1 and 2), checker c (1 and 3).                                                                                                                                                                                                        |
| upsc-epfo-2025-rt         | q24      | Suspected wrong key: stored a (1, 2 and 3), checker d (3 only). The Bihar Kisan Sabha mobilised against zamindars rather than planters, so statement 2 is doubtful.                                                                                                                  |
| upsc-epfo-2025-rt         | q39      | No clean option: statements 1, 2 and 4 all look correct, but no option offers that set. Stored d (2 and 4), checker a (1 and 2).                                                                                                                                                     |
| upsc-epfo-2025-rt         | q68      | English stem seems to lack the total number of seats; only b (23,000) gives a whole number of Gold seats.                                                                                                                                                                            |
| upsc-epfo-2025-rt         | q94      | More than one option is correct under the 1961 Act: a commissioning mother (a, c) gets 12 weeks and miscarriage (d) gets 6 weeks. Stored d.                                                                                                                                          |
| upsc-epfo-2025-rt         | q118     | Broken English (also in Hindi): option d reads 'Neither I nor 2'; should be 'Neither 1 nor 2'.                                                                                                                                                                                       |
