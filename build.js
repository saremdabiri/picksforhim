// Static site builder for the affiliate blog. No dependencies — runs on Node 18+.
// Usage: node build.js   → outputs the finished site to ./dist
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { markdown, parseFrontMatter, escapeHtml as esc, inline, slugify } from './lib/markdown.js';
// ---------- Amazon Associates compliance (added Dec 16, 2026) ----------
// Amazon's Associates Program Policies do not allow showing Amazon customer reviews, star ratings or other Amazon
// product data (review counts, "bought in past month", Best Seller claims) unless it comes from the Product Advertising
// API, which we do not use. scrubText() removes those phrases from every post, page and product text at build time;
// complianceCheck() scans every generated file and the build reports (and, when COMPLIANCE_STRICT is true, fails) on any left.
const COMPLIANCE_STRICT = true; // build fails if any Amazon rating/review/bestseller/availability wording reaches a generated page
const AMZ_DATA = /\d(?:\.\d)?\s*(?:-|\s)?stars?\b|\bstars? or (?:higher|better|more)\b|\b\d\.\d\s*(?:out of|\/)\s*5\b|[\d][\d,.]*\s*[kK]?\+?\s*(?:customer\s+|verified\s+|global\s+|amazon\s+|buyer\s+)?(?:reviews?|ratings?|reviewers|raters)\b|\bbought (?:in )?(?:the )?(?:past|last) month\b|\bbest[- ]?sell(?:er|ers|ing)\b|\bmost[- ]reviewed\b|\bmost[- ]rated\b|\btop[- ]sell(?:er|ers|ing)\b|\bthousands of (?:happy|five[- ]star|5[- ]star)\b|\bamazon'?s top\b|#1 best|\bamazon'?s choice\b|\bstar ratings?\b|\b(?:best|top|highly)[- ]rated\b|\b(?:highest|lowest)[- ]rated\b|\bbest[- ]reviewed\b|\bmost[- ]bought\b|\bmost popular\b[^.]{0,40}?\bon amazon\b|\b[\d,.]+[kK]?\+\s*(?:bought|sold)\b|\bbought on amazon\b|\b\d+[kK]\+\s*(?:bought\s+)?(?:in the )?(?:past|last) month\b|\bthousands of reviews\b|\bowner ratings\b|\bwell[- ]reviewed\b|\brated\s+\d|\bsold by amazon|\bshipped and sold\b|\bin stock\b|\badd to cart\b|\bmost popular\b|\b(?:hundreds|thousands|millions|hundred|thousand|million)\s+(?:of\s+)?(?:(?:happy|verified|customer|five-star|5-star|amazon|owner)\s+)?(?:reviews|ratings|reviewers|raters|buyers)\b|\bfastest[- ]sell(?:er|ers|ing)\b|\bmost[- ]wanted\b(?![^.\n]*National Retail Federation)(?<!National Retail Federation[^.\n]*)|\bgifts? of the season\b|\bbest[- ]loved\b|\bmost[- ]photographed\b|\b(?:fan|cult)[- ]favou?rites?\b|\bhottest\b|\bthousands of (?:people|customers|shoppers|owners)\b|\b(?:console|gadget|gift)s? of the year\b|\bmore popular\b|(?<!\bnot )\beveryone wants\b/i;
const SENTENCE = /(?:[^.!?]|\.(?=\d)|\.(?=[a-z]{2,3}\b))+(?:[.!?]+["')\]*_]*|$)\s*/g;
const AMZ_DATA_G = new RegExp('[,;]?\\s*(?:' + AMZ_DATA.source + ')', 'gi');
// ---------- Unsupported popularity / Amazon-data claims (added Dec 16, 2026) ----------
// We cannot verify popularity ("most popular") or that picks came from Amazon ratings, so these sentences are rewritten
// at build time. "most popular" is also in AMZ_DATA so any new instance is scrubbed and reported by complianceCheck().
const CLAIM_FIXES = [
  [new RegExp('\\bSarem ' + String.fromCharCode(68, 97, 98, 105, 114, 105) + '\\b', 'g'), 'Sarem'], // public name is Sarem only (rule 12.48); names kept as char codes so this public repo does not spell them out
  [/\bSarum\b/gi, 'Sarem'], // 'Sarum' was a typo (Dec 16); always publish Sarem
  [/We picked these from Amazon ratings, review counts and (?:what each listing says|availability), checked on the date shown on this page\./g, 'We picked these for what each product does and who it suits, using the details each maker and retailer published when the picks were chosen.'],
  [/Ratings were checked on the date shown on this page and change over time\./g, 'Product details were checked on the date shown on this page and can change.'],
  [/What is the most popular stocking stuffer for teen boys in 2026\?/g, 'What is a good stocking stuffer for teen boys in 2026?'],
  [/The LEGO Star Wars Gingerbread AT-AT and the Nintendo Switch 2 Pro Controller each show 30,000\+ bought in the past month on Amazon, and the Carhartt A18 beanie shows 20,000\+\./g, 'The LEGO Star Wars Gingerbread AT-AT, a Nintendo Switch 2 Pro Controller and a Carhartt A18 beanie are all easy picks that fit in a stocking.'],
  [/What is the most popular stocking stuffer for teens in 2026\?/g, 'What is a good stocking stuffer for teens in 2026?'],
  [/Lip products lead in 2026\. The LANEIGE Lip Glowy Balm shows 20,000\+ bought in the past month on Amazon, and the Summer Fridays Lip Butter Balm and Sol de Janeiro Cheirosa mist each show 10,000\+\./g, 'Lip products are an easy win: the LANEIGE Lip Glowy Balm, the Summer Fridays Lip Butter Balm and the Sol de Janeiro Cheirosa mist all fit in a stocking.'],
  [/What is the most popular Christmas gift for (men|women) in 2026\?/g, 'What is a good Christmas gift for $1 in 2026?'],
  [/Based on Amazon's "bought in past month" numbers, AirPods Pro 3, golf rangefinders and Garmin watches are among the top sellers for men right now\./g, 'AirPods Pro 3, a golf rangefinder or a Garmin watch are safe picks for most men.'],
  [/Based on Amazon's "bought in past month" data: AirPods Pro 3, Sol de Janeiro, NEST candles, LEGO Botanicals and the Apple Watch Series 12 are among the top sellers\./g, 'AirPods Pro 3, Sol de Janeiro, a NEST candle, LEGO Botanicals or the Apple Watch Series 12 are safe picks for most women.'],
  [/The most popular this year are /g, 'Good picks this year include '],
  [/ are among the most popular luxury gifts this year\./g, ' are strong luxury gift picks this year.'],
  [/ are among the most popular this year\./g, ' are strong picks this year.'],
  [/, which is why it's one of the most popular gifts for dads every year\./g, ', which makes it an easy gift for dads.'],
  [/, in Coravin's most popular model\./g, ', in another Coravin model.'],
  [/ It's one of the most popular LEGO Star Wars sets this season\./g, ''],
  [/the The Voyager is one of Michael Kors' most popular totes,/g, 'the Voyager is a Michael Kors tote'],
  [/The Voyager is one of Michael Kors' most popular totes,/g, 'The Voyager is a Michael Kors tote'],
  [/A luxury candle is the most popular safe gift for a boyfriend's mom,/g, "A luxury candle is a safe gift for a boyfriend's mom,"],
  [/ is one of the most popular Christmas and anniversary jewelry gifts because/g, ' is a classic Christmas and anniversary jewelry gift because'],
  [/Most popular: /g, 'Classic pick: '],
  [/\*\*Check reviews and ratings\.\*\* Many beauty devices have few reviews; every pick here has hundreds or thousands\./g, '**Read the details.** Check what the maker says about skin types, settings and warranty before you buy.'],
  [/8 popular, in-stock Amazon picks/g, '8 easy picks'],
  [/ are popular, in-stock (things|items) /g, ' are useful $1 '],
  [/ It's one of the fastest-selling [^.]*\./g, ''],
  [/ All are popular and easy to wrap\./g, ' All are easy to wrap.'],
  [/ is one of the best-known beauty gifts on Amazon\./g, ' is a classic beauty gift.'],
  [/A popular gift-set pick for/g, 'A gift-set pick for'],
  [/Popular picks this year include/g, 'Good picks this year include'],
  [/Crowd favou?rites include/g, 'Good picks include'],
  [/: the crowd favou?rite\b/g, ': the sensible pick'],
  [/A sensible, well-proven option/g, 'A sensible option'],
  [/; popular Airwrap alternative/g, '; an Airwrap alternative'],
  [/the popular alternative to the Dyson Airwrap/g, 'an alternative to the Dyson Airwrap'],
  [/ that went viral and stayed popular\./g, ' that went viral.'],
  [/Buy popular sets early\./g, 'Buy sets early.'],
  [/Order early\. Popular gifts sell out in December,/g, 'Order early. December deliveries take longer,'],
  [/Popular consoles and headphones can sell out in December/g, 'Consoles and headphones can take longer to arrive in December'],
  [/ Popular Swarovski pieces sell out in December\./g, ' December deliveries take longer.'],
  [/ Popular UGG sizes sell out in December\./g, ' Check her size first.'],
  [/Seasonal favorites like NEST Holiday sell out close to Christmas\./g, 'Seasonal scents like NEST Holiday are made for the holidays, so order early.'],
  [/ Popular shades and scents sell out every December\./g, ''],
  [/ Popular gifts sell out in December,/g, ' December deliveries take longer,'],
  [/LEGO Star Wars sets often sell out in December\./g, 'LEGO Star Wars sets can take longer to arrive in December.'],
  [/ sell out in some shades and scents every December\./g, ' are worth ordering early in December.'],
  // ---- Hype wording (owner Dec 16): drop unsupported "viral", "cult favorite", "trending", "everyone is talking about" claims ----
  [/ ?It's the viral beauty-tech gift of the season\./g, ''],
  [/, the beauty-tech gift everyone is talking about this year\./g, '.'],
  [/The LED face mask everyone is talking about this season: a hands-free mask/g, 'A hands-free LED face mask'],
  [/beauty tech everyone is talking about/g, "beauty tech she'll use"],
  [/The PRX is the integrated-bracelet design everyone is talking about\./g, 'The PRX has an integrated bracelet, so the case and band flow together.'],
  [/The integrated-bracelet Swiss watch everyone is talking about\./g, 'A Swiss watch with an integrated bracelet, so the case and band flow together.'],
  [/the teen who wants the brand everyone is talking about\./g, 'a teen who wants a recognizable skincare brand in a giftable set.'],
  [/The most-bought viral beauty gifts on Amazon this season are/g, 'Good beauty gifts this season include'],
  [/The viral beauty gifts of 2026 on every Christmas wish list:/g, 'Beauty gifts worth giving in 2026:'],
  [/The overnight berry lip mask that teens put on every wish list\./g, 'The overnight berry lip mask, applied before bed.'],
  [/Viral beauty \(Sol de Janeiro, LANEIGE\) and UGGs are on most wish lists this year\./g, 'Beauty from Sol de Janeiro and LANEIGE and UGG boots are easy wins for teens.'],
  [/Check what's viral\.[^.]*\./g, 'Check what she already uses: a favorite scent or skincare brand is a safe bet.'],
  [/Whatever their friends are wearing and posting: viral beauty, cozy UGGs and good headphones\./g, 'Beauty she can use every day, cozy UGGs and good headphones.'],
  [/Most teenage girls want what their friends are wearing and posting: viral beauty from brands like/g, 'Good picks for teenage girls include beauty from brands like'],
  [/The most-loved gifts for her in 2026 are/g, 'Strong gifts for her in 2026 include'],
  [/ cover the viral bestsellers\./g, ' cover more gift ideas.'],
  [/How is this different from your trending gifts for her 2026\?/g, 'How is this different from your other gifts-for-her guides?'],
  [/\[trending gifts for her 2026\]/g, '[gift ideas for her 2026]'],
  [/Viral Beauty Gifts 2026: The Trending Beauty Gifts Everyone Wants/g, "Beauty Gifts 2026: Dyson, LANEIGE, Sol de Janeiro and More She'll Use"],
  [/Viral Beauty Gifts She Actually Wants/g, "Beauty Gifts She'll Actually Use"],
  [/TikTok-Famous Beauty Gifts for Christmas/g, 'Beauty Gifts for Christmas'],
  [/What are the viral beauty gifts for 2026\?/g, 'What are good beauty gifts for 2026?'],
  [/These are the viral beauty gifts of 2026, and some beauty products really do earn their hype\./g, 'These are beauty gifts for 2026 chosen for what they do: styling tools, overnight lip care, body care and fragrance.'],
  [/Trendy Stocking Stuffers for Teens/g, 'Beauty Stocking Stuffers for Teens'],
  [/ ?It's the cult product teens ask for after the lip masks\./g, ''],
  [/The Tasman's trendy cousin on a raised platform sole/g, 'The Tasman on a raised platform sole'],
  [/The famous sheer berry tinted balm that's been a bestseller for decades and keeps trending\./g, 'A sheer berry tinted balm with a buildable wash of color.'],
  [/a decades-old bestselling tint/g, 'a decades-old classic tint'],
  [/ that has been a bestseller for decades/g, ' that has been sold for decades'],
  [/A best-selling cookbook famous for its pan-banging cookies/g, 'A cookbook built around pan-banging cookies'],
  [/best-selling UGG slippers/g, 'UGG slippers'],
  [/the cult favorites women actually use/g, 'the lip products women actually use'],
  [/: the (?:trending|trendy) pick\b/g, ': the fun pick'],
  [/Trending hair tool:/g, 'Hair tool pick:'],
  [/The trending one: LEGO Botanicals/g, 'The no-water flowers: LEGO Botanicals'],
  [/The trending one: LEGO Christmas/g, 'The build-together one: LEGO Christmas'],
  [/The viral one: lying cat lamp/g, 'The fun one: lying cat lamp'],
  [/The viral one: LEGO Star Wars/g, 'The build-it one: LEGO Star Wars'],
  [/The fun, viral gift/g, 'The fun gift'],
  [/the it-girl lip balm/g, 'the buttery lip balm'],
  [/A cult favorite with beauty editors: a lactic acid/g, 'A lactic acid'],
  [/Choose a cult serum or a gift set\./g, 'Choose a signature serum or a gift set.'],
  [/A large bottle of a cult essence/g, 'A large bottle of a first-step essence'],
  [/The famous Pitera essence that skincare lovers swear by/g, "SK-II's Pitera essence"],
  [/The famous Pitera essence/g, "SK-II's Pitera essence"],
  [/from the TikTok-famous brand/g, 'from Sol de Janeiro'],
  [/: the viral cocktail gift/g, ': the smoked-cocktail gift'],
  [/is famous for a textured dial/g, 'has a textured dial'],
  [/famous for holding ice for days/g, 'built to hold ice for days'],
  [/The viral balm:/g, 'The buttery balm:'],
  [/: the viral body cream/g, ': the pistachio-caramel body cream'],
  [/The viral glow serum:/g, 'The watermelon glow serum:'],
  [/The viral scent:/g, 'The warm, sweet scent:'],
  [/The viral brand/g, 'A recognizable brand'],
  [/The viral beauty splurge:/g, 'The beauty-tech splurge:'],
  [/The viral beauty gift:/g, 'The overnight lip mask:'],
  [/The viral skincare pick/g, 'the watermelon glow serum'],
  [/The viral: /g, 'The overnight mask: '],
  [/The viral eye patches/g, 'The hydrating eye patches'],
  [/The viral favorite:/g, 'The signature scent:'],
  [/The color that went viral again:/g, 'The sheer berry color:'],
  [/ that keeps going viral on TikTok and Instagram/g, ' she applies before bed'],
  [/ that went viral(?: again)? and stayed popular/g, ''],
  [/ that went viral(?: again)?/g, ''],
  [/The cult body cream with the scent everyone asks about\./g, 'The body cream with a warm pistachio-and-caramel scent.'],
  [/Capri Blue Volcano is the cult favorite many women already know and love\./g, 'Capri Blue Volcano is the bright, tropical-citrus option.'],
  [/come from two cult favorites:/g, 'come from two brands:'],
  [/a viral beauty favorite/g, 'a small beauty gift'],
  [/ and keeps trending/g, ''],
  [/\b(?:a|the) cult lip product\b/g, 'a lip product'],
  [/\b([Vv])iral ([Bb])eauty items\b/g, (m, v, b) => (v === 'V' ? 'Beauty items' : 'beauty items')],
  [/, one of the most-loved [^.]*?on Amazon\./g, '.'],
  [/,? and it's one of the most-loved [^.]*?on Amazon\./g, '.'],
  [/Start with what's trending\./g, 'Start with what she already uses.'],
  [/start with what's trending, and/g, 'start with what she already uses, and'],
  [/Teens want the brands they see on TikTok:/g, 'Good brands for teens:'],
  [/The body mist everyone on TikTok seems to own\./g, 'A warm, sweet body mist she can layer or wear alone.'],
  [/The glow she keeps seeing on TikTok:/g, 'The dewy-glow serum:'],
  [/ that took over TikTok/g, ''],
  [/are the brands she already knows from TikTok and Sephora runs:/g, 'are brands she already knows from Sephora runs:'],
  [/, one of the most-shared skincare products on TikTok\./g, '.'],
  [/from the brand that took over beauty TikTok/g, 'from Glow Recipe'],
  [/the TikTok beauty follower/g, 'the beauty lover'],
  [/ celebrities and hotel spas made famous/g, ''],
  [/, the candle that made the brand famous/g, ", Capri Blue's signature scent"],
  [/\b(the |a )?(?:viral|cult-favou?rite) (?=[*\[])/g, (m, art) => (art || '')],
  [/\bThe famous (?=[A-Za-z])/g, 'The '],
  [/Beauty tech everyone is asking for:/g, 'Beauty tech pick:'],
  [/The beauty gadget everyone wants:/g, 'The beauty gadget:'],
  [/the gift everyone wants to try on/g, 'the wearable blanket gift'],
  [/The one everyone asks for:/g, 'The overnight lip mask:'],
  [/The perfume everyone's wearing:/g, 'The designer perfume:'],
  [/The scent everyone knows:/g, 'The warm, sweet scent:'],
  [/The shade that suits everyone:/g, 'The sheer, buildable shade:'],
  [/The shoes everyone wants:/g, 'The platform slipper-shoe:'],
  [/The throw everyone asks about:/g, 'The soft throw:'],
  [/the boot everyone wants this winter/g, 'the platform boot for winter'],
  [/The UGG slipper everyone in their 20s seems to own:/g, 'The everyday UGG slipper:'],
  [/The hair and body perfume mist everyone asks about\./g, 'A warm hair and body perfume mist.'],
  [/The pistachio-and-caramel scented mist everyone on social media talks about\./g, 'A pistachio-and-caramel scented mist.'],
  [/The warm, beachy scent everyone's talking about\./g, 'A warm, beachy scent.'],
  [/the safe, everyone-likes-it pick/g, 'the safe pick'],
  [/a shade that suits almost everyone/g, 'a sheer, buildable shade'],
  [/It's a gift almost everyone loves and few buy for themselves/g, "It's a gift few people buy for themselves"],
  [/ everyone (?:asks about|on social media talks about|'s talking about)/g, ''],
  [/, (?:cult-favou?rite|viral|trending|trendy) /g, ' '],
  [/\b(the |a |an )?(?:viral|trending|trendy|cult-favou?rite|cult|TikTok-famous|it-girl) (?=[A-Za-z])/g, (m, art) => (art || '')],
  [/\b(Viral|Trending|Trendy|Cult-favou?rite|Cult) (?=[A-Za-z])/g, ''],
  [/\b(the|a|an|its|their|'s) famous (?=[A-Za-z])/g, '$1 '],
  [/'s famous /g, "'s "],
  [/ everyone is talking about/g, ''],
  // ---- Owner Dec 21 (Task C finding): popularity wording + stale 'checked on Amazon this week/today' residue (the rating clause was scrubbed, the undated timestamp stayed) ----
  [/(?:Yes\. )?(?:Every|Each) (?:pick|product)(?: below| here| on this page| in this guide)? (?:was|were) (?:re-)?checked on Amazon (?:this week|today|on the date (?:of this guide|shown on this page))(?:[^.]|\.(?=com\b))*\./g, 'Prices and availability change, so check the current listing before you buy.'],
  [/,? all checked on Amazon\b/g, ''],
  [/, a favorite with runners, cyclists and golfers for winding down at home/g, ', made for winding down at home after a run, ride or round'],
  [/, a favorite with runners and cyclists for winding down after training/g, ', made for winding down after training'],
  [/The integrated-bracelet Swiss icon of the moment, in a 40mm case/g, 'The integrated-bracelet Swiss watch, in a 40mm case'],
  [/ that made the Cocktail Time a favorite with watch fans/g, ' that gives the Cocktail Time its look'],
  [/Bellroy is a favorite with men who like clean design\./g, 'Bellroy suits men who like clean design.'],
  [/, a favorite for glassing for deer/g, ', built for glassing for deer'],
  [/, a favorite of beauty editors(?: and TikTok alike)?/g, ''],
  [/ A favorite of stylists and hotels\./g, ''],
  [/, so it's a favorite with people who style their hair or wear curls/g, ', so it suits people who style their hair or wear curls'],
];
function fixClaims(s) { if (typeof s !== 'string') return s; for (const [re, rep] of CLAIM_FIXES) s = s.replace(re, rep); return s; }
function scrubFragment(s) { s = fixClaims(s); return typeof s === 'string' && AMZ_DATA.test(s) ? s.replace(AMZ_DATA_G, '').replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').trim() : s; }
function trimSentence(p) {
  let s = p;
  for (let guard = 0; guard < 6 && AMZ_DATA.test(s); guard++) {
    const idx = s.search(AMZ_DATA);
    const cut = Math.max(...[',', ';', ':', ' - ', ' – ', ' — ', ' with ', ' rated ', ' and ', ' (', ' that ', ' which '].map((c) => s.lastIndexOf(c, idx)));
    if (cut < 25) return '';
    const tail = (p.match(/[.!?]+["')\]*_]*\s*$/) || ['. '])[0];
    s = s.slice(0, cut).replace(/[\s,;:(–—-]+$/, '').replace(/(?:[\s,;:]+(?:and|or|all|with|by|each|both))+$/i, '') + tail; // W-42 (Dec 23): never leave a dangling joining word ('Sold by X and.' / ', all.')
  }
  return AMZ_DATA.test(s) ? '' : s;
}
function scrubText(s) {
  s = fixClaims(s);
  if (typeof s !== 'string' || !AMZ_DATA.test(s)) return s;
  let t = s.replace(/\s*\([^()\n]*\)/g, (m) => (AMZ_DATA.test(m) ? '' : m));
  t = t.split('\n').map((line) => {
    if (!AMZ_DATA.test(line)) return line;
    if (/^\s*\|/.test(line)) return line.split('|').map((c) => (AMZ_DATA.test(c) ? ' - ' : c)).join('|');
    const lead = (line.match(/^\s*(?:[-*+]\s+|\d+\.\s+|>\s*|#{1,6}\s+)?(?:\*\*[^*]+\*\*\s*)?/) || [''])[0];
    const rest = line.slice(lead.length);
    if (AMZ_DATA.test(lead)) { const k2 = (rest.match(SENTENCE) || [rest]).map((p) => (AMZ_DATA.test(p) ? trimSentence(p) : p)).filter(Boolean).join('').trim(); return (scrubFragment(lead) + ' ' + k2).trimEnd(); }
    const parts = rest.match(SENTENCE) || [rest];
    const kept = parts.map((p) => (AMZ_DATA.test(p) ? trimSentence(p) : p)).filter(Boolean).join('').trim();
    return kept ? lead + kept : (/^\s*#/.test(lead) ? lead.trim() + ' ' + rest.replace(AMZ_DATA, '').trim() : '');
  }).join('\n');
  return t.replace(/\n{3,}/g, '\n\n').replace(/ {2,}/g, ' ');
}
const SCRUB_SKIP = /^(id|slug|product|products|asin|url|link|href|image|images|img|tag|pillar|quickPicks|date|updated)$/i;
function scrubDeep(v) {
  if (typeof v === 'string') return scrubText(v);
  if (Array.isArray(v)) return v.map(scrubDeep);
  if (v && typeof v === 'object') { for (const k of Object.keys(v)) if (!SCRUB_SKIP.test(k)) v[k] = /^(title|name|heading|listHeading|heroAlt|q|label|cta)$/i.test(k) ? scrubFragment(v[k]) : scrubDeep(v[k]); return v; }
  return v;
}
function scrubParsed(r) { const hadDesc = r.data && r.data.description; const data = scrubDeep(r.data); if (hadDesc && !String(data.description || '').trim()) data.description = (data.title ? String(data.title).replace(/\s*\(\d{4}\)\s*$/, '') + ': ' : '') + 'our picks, key specs and what to check before you buy.'; return { ...r, data, body: scrubText(r.body) }; }
const COMPLIANCE_HITS = [];
// Identity guard (owner, Dec 17, 2026): the build FAILS if the owner's first name, surname or the wrong spelling 'Sarum'
// reaches any generated file (checked on the final output, after the Amazon tag rewrite). Public name is Sarem only.
// Never weaken or remove this check.
const IDENTITY_LEAK = new RegExp('\\b' + String.fromCharCode(97, 109, 105, 114) + '\\b|' + String.fromCharCode(100, 97, 98, 105, 114, 105) + '|\\bsarum\\b', 'i'); // same pattern as before, stored as char codes
const IDENTITY_HITS = [];
// ---------- Post-filter residue guard (R25, owner Dec 23, 2026) ----------
// The compliance scrubber deletes rating/review/seller wording. When it removes part of a sentence it can leave
// an incomplete heading ('...Tote: the'), an empty pick description, an empty FAQ answer, a sentence that stops
// mid-clause ('... and.') or a meta description ending ', all.'. This check runs on every generated indexable page
// AFTER scrubbing. Any hit fails the build unless the page+hit is listed in data/residue-baseline.json (known
// defects awaiting a source fix; that list may only shrink). Fix the SOURCE text; never weaken this check.
const RES_T = (s) => String(s || '').replace(/<\/?(?:div|p|li|br|td|th|tr|h\d|ul|ol|section|details|summary|figure|figcaption)\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&[a-z#0-9]+;/g, ' ').replace(/\s+/g, ' ').trim();
const RES_DANGLING = /(?:[:,;(&\-–—]|\b(?:the|a|an|and|or|of|than|which|but|nor))$/i;
const RES_DOT = /\b(?:the|a|an|and|or|than|but|nor|was|were)\.$|,\s*all\.$|\b(?:are|is) all\.$|,\s*\.$|\s\.$|\.\s*\.$|\(\s*\)|\s,/i;
function residueCheck(rel, html) {
  const out = [];
  if (/<meta name="robots" content="[^"]*noindex/i.test(html)) return out; // redirect stubs / consolidated pages
  if (/(^|\/)thanks\/index\.html$/.test(rel)) return out; // form confirmation pages (not in the sitemap)
  const body = html.replace(/<script(?![^>]*ld\+json)[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '');
  for (const m of body.matchAll(/<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/gi)) { const t = RES_T(m[2]).replace(/^\d+/, '').trim(); if (!t || t.length < 3 || RES_DANGLING.test(t)) out.push('heading: ' + RES_T(m[2]).slice(-70)); }
  for (const m of body.matchAll(/<div class="pick"[^>]*>([\s\S]*?)(?=<div class="pick-product"|<div class="pick"[^>]*>|$)/gi)) {
    const prose = [...m[1].matchAll(/<p(?=[\s>])[^>]*>([\s\S]*?)<\/p>/gi)].map((x) => RES_T(x[1])).filter((x) => x && !/^(Best for|Skip it if|Good to know|Note)\b/i.test(x));
    if (!prose.some((x) => x.length >= 25)) out.push('empty pick description: ' + RES_T((m[1].match(/<h3[^>]*>([\s\S]*?)<\/h3>/i) || [])[1]).slice(0, 70));
  }
  for (const m of body.matchAll(/<details[^>]*>\s*<summary[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/gi)) if (RES_T(m[2]).length < 15) out.push('empty FAQ answer: ' + RES_T(m[1]).slice(0, 70));
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)) {
    let j; try { j = JSON.parse(m[1]); } catch { continue; }
    const walk = (o) => { if (!o || typeof o !== 'object') return; if (Array.isArray(o)) return o.forEach(walk); if (o['@type'] === 'Question') { const a = RES_T(o.acceptedAnswer && o.acceptedAnswer.text); if (a.length < 15 || RES_DOT.test(a)) out.push('FAQ JSON-LD answer: ' + RES_T(o.name).slice(0, 70)); } Object.values(o).forEach(walk); };
    walk(j);
  }
  const vis = body.replace(/<script[\s\S]*?<\/script>/gi, '');
  for (const m of vis.matchAll(/<(p|li|td|dd|summary|figcaption|blockquote)(?=[\s>])[^>]*>([\s\S]*?)<\/\1>/gi)) { const t = RES_T(m[2]); if (t.length > 3 && (RES_DOT.test(t) || /\b(?:and|or|the)\.\s+[A-Z*]/.test(t))) out.push('truncated sentence: ' + t.slice(-80)); }
  if (/class="pick"|<article/i.test(body)) for (const re of [/<meta name="description" content="([^"]*)"/i, /<meta property="og:description" content="([^"]*)"/i]) {
    const mm = html.match(re); const t = mm ? RES_T(mm[1]) : '';
    if (!mm || t.length < 30 || RES_DOT.test(t) || (!/[.!?]$/.test(t) && RES_DANGLING.test(t))) out.push((re.source.includes('og:') ? 'og:description' : 'meta description') + ': "' + t.slice(-70) + '"');
  }
  return [...new Set(out)].map((x) => rel.replace(/index\.html$/, '') + ' :: ' + x);
}
const RESIDUE_HITS = [];
const residueBaselineFile = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data/residue-baseline.json');
const RESIDUE_BASELINE = new Set(fs.existsSync(residueBaselineFile) ? JSON.parse(fs.readFileSync(residueBaselineFile, 'utf8')) : []);
// ----------------------------------------------------------------------
// ---------- Pre-publication guard (added Dec 17, 2026; owner directive section 11 + Dec 17 instructions) ----------
// Runs on every generated HTML page through complianceCheck(); hits go to COMPLIANCE_HITS, so a strict build FAILS and nothing deploys.
// 1) Amazon rating / review-count / sales-volume / price-drop claims that AMZ_DATA does not already catch.
// 2) Black Friday / Cyber Monday / 'deal week' wording outside Nov 1 - Dec 2 (expired promotions).
// 3) An affiliate (rel="sponsored") link that appears before any affiliate disclosure on the page.
// Redirect stubs (noindex pages under 2 KB) are skipped. Do not weaken; fix the page instead.
const PUBLISH_CLAIMS = /\b(highest|top)[- ]rated\b|\bthousands of (reviews|ratings|buyers)\b|\brated by (more than|over) [\d,]+|\breviews on amazon\b|\bamazon'?s choice\b|\bon sale (right )?now\b|\b(already )?marked down\b|\bbought in the past month\b|\beveryone (?:asks|loves|talks)\b|\b(?:a|an|the) favou?rite (?:with|of|among)\b|\bicon of the moment\b|\bchecked on amazon (?:this week|today)\b|\ball checked on amazon\b/i; // popularity + stale-check terms added Dec 21 (owner)
const PUBLISH_PROMO = /\b(black friday|cyber monday|deal week)\b/i;
function publishGuard(rel, content) {
  if (!/\.html$/.test(rel)) return;
  const html = String(content);
  if (html.length < 2048 && /name="robots" content="noindex"/i.test(html)) return;
  const bodyAt = html.search(/<body/i);
  const body = bodyAt >= 0 ? html.slice(bodyAt) : html;
  const meta = (html.match(/<meta[^>]+(?:name="description"|property="og:description")[^>]*>/gi) || []).map((t) => (t.match(/content="([^"]*)"/i) || ['', ''])[1]).join(' ');
  const text = (meta + ' ' + body.replace(/<script(?![^>]*ld\+json)[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' '))
    .replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ');
  const c = text.match(new RegExp('.{0,50}(?:' + PUBLISH_CLAIMS.source + ').{0,30}', 'i'));
  if (c) COMPLIANCE_HITS.push(rel + ': claim: ' + c[0].trim());
  const now = new Date(); const y = now.getFullYear();
  const promoSeason = now >= new Date(y, 10, 1) && now < new Date(y, 11, 3);
  if (!promoSeason) {
    const p = text.match(new RegExp('.{0,50}(?:' + PUBLISH_PROMO.source + ').{0,30}', 'i'));
    if (p) COMPLIANCE_HITS.push(rel + ': expired promotion: ' + p[0].trim());
  }
  const main = body.split(/<footer\b/i)[0];
  const a = main.search(/<a\b[^>]*\brel="[^"]*sponsored/i);
  if (a >= 0) {
    const before = main.slice(0, a).replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ');
    if (!/affiliate link|earn a (?:small )?commission|as an amazon associate/i.test(before)) COMPLIANCE_HITS.push(rel + ': affiliate link before any disclosure');
  }
}
function complianceCheck(rel, content) {
  publishGuard(rel, content);
  if (!/\.(html|xml|json)$/.test(rel)) return;
  const text = String(content).replace(/<script(?![^>]*ld\+json)[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ');
  const m = text.match(new RegExp('.{0,60}(?:' + AMZ_DATA.source + ').{0,40}', 'i'));
  if (m) COMPLIANCE_HITS.push(rel + ': ' + m[0].replace(/\s+/g, ' ').trim());
  const m2 = text.match(/.{0,60}[1-5]\.\d\s*\((?:about\s+[\d,]+|\d{1,3}(?:,\d{3})+)\+?\).{0,20}/i); // Amazon rating + review count like '4.7 (about 15,100)'
  if (m2) COMPLIANCE_HITS.push(rel + ': rating+count ' + m2[0].replace(/\s+/g, ' ').trim());
}
// ----------------------------------------------------------------------
// Comparison tables (owner-approved Dec 15, 2026; same as pet-blog):
// 1) Amazon compliance: drop any table column headed Rating/Ratings/Review(s)/Star(s) on every page.
// 2) Mobile cards: for posts listed in site.config.json "cardTables" (or "*"), add data-label/data-pri to body cells
//    and class "cards" to the wrapper; styles.css turns rows into stacked cards under 640px. Desktop markup is unchanged.
const RATING_COL = /\b(ratings?|reviews?)\b|^stars?$/i; // any header mentioning rating/review (e.g. 'Amazon rating when checked')
const CARD_PRI = /(best for|not for|who|plan|subscription|fee|fits?\b|size|weight|capacit|compatib)/i;
function cardsOn(slug) { const c = config.cardTables; return c === '*' || (Array.isArray(c) && c.includes(slug)); }
function tidyTables(html, slug) {
  return String(html).replace(/<div class="table-wrap"><table>([\s\S]*?)<\/table><\/div>/g, (whole, inner) => {
    const headRow = (inner.match(/<thead>([\s\S]*?)<\/thead>/) || [])[1] || '';
    const heads = [...headRow.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').trim());
    const drop = new Set(heads.map((h, i) => (RATING_COL.test(h) ? i : -1)).filter((i) => i >= 0));
    const cards = cardsOn(slug) && heads.length - drop.size >= 3;
    if (!drop.size && !cards) return whole;
    const fixRow = (cellsHtml) => {
      const tag = /<th[\s>]/.test(cellsHtml) ? 'th' : 'td';
      let i = -1;
      return cellsHtml.replace(new RegExp('<' + tag + '([^>]*)>([\\s\\S]*?)<\\/' + tag + '>', 'g'), (cell, attrs, body) => {
        i++;
        if (drop.has(i)) return '';
        if (!cards || tag !== 'td') return cell;
        const label = (heads[i] || '').replace(/"/g, '&quot;');
        const pri = i > 0 && CARD_PRI.test(heads[i] || '') ? ' data-pri="1"' : '';
        return '<td' + attrs + ' data-label="' + label + '"' + pri + '>' + body + '</td>';
      });
    };
    const out = inner.replace(/<tr>([\s\S]*?)<\/tr>/g, (r, cellsHtml) => '<tr>' + fixRow(cellsHtml) + '</tr>');
    return '<div class="table-wrap' + (cards ? ' cards' : '') + '"><table>' + out + '</table></div>';
  });
}
// ----------------------------------------------------------------------

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(ROOT, 'dist');
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));
// Stylesheet version stamp (changes whenever public/styles.css changes) so browsers fetch new CSS right away.
const CSS_VER = (() => { try { const t = fs.readFileSync(path.join(ROOT, 'public/styles.css'), 'utf8'); let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0; return h.toString(36); } catch { return '1'; } })();
const products = scrubDeep(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/products.json'), 'utf8')));
const productById = Object.fromEntries(products.map((p) => [p.id, p]));
const printablesFile = path.join(ROOT, 'data/printables.json');
const printables = fs.existsSync(printablesFile) ? JSON.parse(fs.readFileSync(printablesFile, 'utf8')) : [];
// Brand coupon boxes (data/promos.json). Codes and spend thresholds come from the brand; a promo stops rendering on builds after its "expires" date.
const promosFile = path.join(ROOT, 'data/promos.json');
const promos = fs.existsSync(promosFile) ? JSON.parse(fs.readFileSync(promosFile, 'utf8')) : {};
const TODAY = new Date().toISOString().slice(0, 10);
function promoBox(id) {
  const pr = promos[id];
  if (!pr || (pr.expires && TODAY > pr.expires)) return '';
  const rows = pr.codes.map((c) => `<li><code>${esc(c.code)}</code><span>${c.url ? `<a href="${esc(c.url)}" rel="sponsored nofollow noopener" target="_blank">${esc(c.offer)}</a>` : esc(c.offer)}</span></li>`).join('');
  return `<aside class="promo-box" aria-label="${esc(pr.title)}"><p class="eyebrow">Brand codes</p><h2>${esc(pr.title)}</h2><ul>${rows}</ul><p class="promo-terms">${esc(pr.terms)} ${esc(pr.endText || '')}</p><p class="promo-cta"><a class="btn btn-small" href="${esc(pr.url)}" rel="sponsored nofollow noopener" target="_blank">${esc(pr.cta)}</a></p><p class="promo-note">Codes from ${esc(pr.merchant)}; we earn a commission if you buy through these links.</p></aside>`;
}
const pillarBySlug = Object.fromEntries(config.pillars.map((p) => [p.slug, p]));
// Consolidation (Dec 4, 2026, approved by Sarem): retired slugs -> target path. Built as instant meta-refresh redirect stubs
// (GitHub Pages can't send HTTP 301s; Google treats an instant meta refresh as a permanent redirect). Links to them are rewritten.
const redirectsFile = path.join(ROOT, 'data/redirects.json');
const REDIRECTS = fs.existsSync(redirectsFile) ? JSON.parse(fs.readFileSync(redirectsFile, 'utf8')) : {};
// Thin category pages kept for navigation but noindexed and left out of the sitemap.
const NOINDEX_PILLARS = new Set(config.noindexPillars || []);
const SITE = config.siteUrl.replace(/\/$/, '');
const YEAR = new Date().getFullYear();
const errors = [];
const warnings = [];

// ---------- helpers ----------
function rewriteHtml(html) {
  for (const [from, to] of Object.entries(REDIRECTS)) {
    html = html.split(`href="/${from}/`).join(`href="${to}`).split(`href="${config.siteUrl.replace(/\/$/, '')}/${from}/`).join(`href="${to}`);
  }
  { const OLD_TAG = String.fromCharCode(97, 109, 105, 114, 100, 97, 98, 105, 114, 105) + '-20'; if (config.amazonTag && config.amazonTag !== OLD_TAG) html = html.split('tag=' + OLD_TAG).join('tag=' + config.amazonTag); }
  return html;
}
function write(rel, content) {
  complianceCheck(rel, content);
  // Accurate page-level disclosure (Dec 16, 2026): a guide with no affiliate links says so instead of the generic affiliate notice.
  if (rel.endsWith('.html') && content.includes('<p class="disclosure-note"><strong>Heads up:</strong> this post contains affiliate links.') && !/href="https:\/\/(?:www\.)?(?:amazon\.com|awin1\.com)\//.test(content)) {
    content = content.replace(/<p class="disclosure-note"><strong>Heads up:<\/strong> this post contains affiliate links\.[\s\S]*?<\/p>/, '<p class="disclosure-note"><strong>Heads up:</strong> this guide has no affiliate links right now. Product links go to the makers\' own sites, and we earn nothing from them. <a href="/affiliate-disclosure/">How we make money</a>.</p>');
  }
  if (rel.endsWith('.html')) content = rewriteHtml(content);
  // Page-level Awin attribution (Dec 22, 2026, recovery directive W-37): every awin1 cread.php link gets clickref=<siteKey>-<page slug> unless it already has one.
  if (rel.endsWith('.html')) { const ref = ((config.siteKey || 'site') + '-' + (rel.replace(/(^|\/)index\.html$/, '').replace(/\/$/, '') || 'home').replace(/\//g, '-')).slice(0, 50); content = content.replace(/href="(https:\/\/www\.awin1\.com\/cread\.php\?[^"]*)"/g, (m, u) => { if (/[?&](amp;)?clickref=/.test(u)) return m; const amp = u.includes('&amp;') ? '&amp;' : '&'; const i = u.search(/&(amp;)?ued=/); const ins = amp + 'clickref=' + encodeURIComponent(ref); return 'href="' + (i >= 0 ? u.slice(0, i) + ins + u.slice(i) : u + ins) + '"'; }); }
  if (rel.endsWith('.html')) RESIDUE_HITS.push(...residueCheck(rel, content));
  const idm = String(content).match(IDENTITY_LEAK);
  if (idm) IDENTITY_HITS.push(rel + ': ...' + String(content).slice(Math.max(0, idm.index - 40), idm.index + 20).replace(/\s+/g, ' ') + '...');
  const file = path.join(DIST, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) { fs.mkdirSync(d, { recursive: true }); copyDir(s, d); }
    else fs.copyFileSync(s, d);
  }
}
function fmtDate(iso) {
  return new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}
function affiliateUrl(p) {
  if (p.paused || p.safetyHold) { errors.push(`product "${p.id}" is paused for safety (${p.paused || p.safetyHold}) but a page links to it`); return '#'; }
  let url = p.url;
  if (config.amazonTag && /amazon\./.test(url) && !/[?&]tag=/.test(url)) {
    url += (url.includes('?') ? '&' : '?') + 'tag=' + encodeURIComponent(config.amazonTag);
  }
  return url;
}
function buyButton(p, cls = 'btn') {
  // Unpaid manufacturer links (affiliate approval pending): no rel=sponsored, labelled as unpaid, tracked via data-m. See claude/unpaid-links.csv.
  if (p.unpaid) return `<a class="${cls}" href="${esc(p.url)}" rel="nofollow noopener" target="_blank" data-m="unpaid">See it at ${esc(p.merchant)} <small>(unpaid link)</small></a>`;
  const label = p.merchant === 'Amazon' ? (/amazon\.[a-z.]+\/s\?/.test(p.url || '') ? 'See search results on Amazon' : 'Check current price on Amazon') : `See it at ${esc(p.merchant)}`;
  return `<a class="${cls}" href="${esc(affiliateUrl(p))}" rel="sponsored nofollow noopener" target="_blank">${label}</a>`;
}

// Fake-experience / pricing / medical phrases that must never appear in a post (see HANDOFF rules).
const BANNED = [
  /\bI (?:have )?tested\b/i, /\bwe (?:have )?tested\b/i, /\bmy (?:dog|cat|pup|puppy|kitten)\b/i,
  /\bour (?:dog|cat)\b/i, /\$\s?\d/, /\bcures?\b/i, /\btreats? (?:anxiety|allergies|arthritis)\b/i,
  /\bvet[- ]approved\b/i, /\bhands[- ]on\b/i,
];

config.popular = (config.popular || []).filter((x) => !REDIRECTS[x.url.replace(/^\/|\/$/g, '')]);
const popularHtml = (config.popular || []).length ? `<nav class="popular" aria-label="Gift guides"><strong>Gift guides:</strong> ${config.popular.map((x) => `<a href="${x.url}">${esc(x.label)}</a>`).join(' · ')}</nav>` : '';

// Holiday gift checklist sign-up (Oct 25, 2026). Sign-ups go to the Fur & Nest form handler (Cloudflare Pages + KV), form-name picks-<siteKey>-checklist.
const FORM_ACTION = 'https://furandnest.pages.dev/api/form';
const checklistForm = (cta) => `<form class="cl-form" action="${FORM_ACTION}" method="post"><input type="hidden" name="form-name" value="picks-${config.siteKey}-checklist"><input type="text" name="company" tabindex="-1" autocomplete="off" class="cl-hp" aria-hidden="true"><label class="cl-sr" for="cl-email">Email address</label><input id="cl-email" type="email" name="email" required placeholder="Your email address"><button type="submit">${cta}</button></form><p class="cl-small">Free PDF, yours right after you enter your email. We don't send a newsletter yet; if we start one, we'll ask first. See our <a href="/privacy/">privacy policy</a>.</p>`;
const checklistBox = `<section class="cl-box"><p class="eyebrow">Free download</p><h2>The Printable Gift Checklist</h2><p>Plan every person, budget and order date for a birthday, an anniversary, Valentine's Day or the holidays, plus our best gift ideas. It's our 2026 holiday checklist, and the steps work for any occasion. Enter your email and it's yours.</p>${checklistForm('Send me the checklist')}<p class="cl-small"><a href="/holiday-gift-checklist/">See what's in the checklist and how to use it →</a></p></section>`;
// ---------- load posts ----------
const postDir = path.join(ROOT, 'content/posts');
const RATING_SOURCE_POSTS = new Set(); // W-42 (d): source posts that still hold rating/review wording the scrubber hides
const posts = fs.readdirSync(postDir).filter((f) => f.endsWith('.md')).map((file) => {
  const rawPost = fs.readFileSync(path.join(postDir, file), 'utf8');
  if (AMZ_DATA.test(rawPost)) RATING_SOURCE_POSTS.add(file);
  const { data, body } = scrubParsed(parseFrontMatter(rawPost));
  const slug = data.slug || file.replace(/\.md$/, '');
  if (config.titleOverrides && config.titleOverrides[slug]) data.title = config.titleOverrides[slug]; // shorter titles, Dec 16 2026 (URLs unchanged)
  if (data.draft) return null;
  if (REDIRECTS[slug]) return null;
  if (!pillarBySlug[data.pillar]) errors.push(`${file}: unknown pillar "${data.pillar}"`);
  for (const item of data.items || []) {
    if (!productById[item.product]) warnings.push(`${file}: product "${item.product}" is not in data/products.json (item skipped)`);
  }
  if (data.promo && !promos[data.promo]) warnings.push(`${file}: promo "${data.promo}" is not in data/promos.json (skipped)`);
  for (const id of data.quickPicks || []) {
    if (!productById[id]) warnings.push(`${file}: quick pick "${id}" is not in data/products.json (skipped)`);
  }
  const allText = body + JSON.stringify(data);
  for (const re of BANNED) if (re.test(allText)) errors.push(`${file}: contains banned phrase matching ${re}`);
  const [intro, after = ''] = body.split(/^<!--\s*list\s*-->\s*$/m);
  return { ...data, slug, intro, after, file };
}).filter(Boolean).sort((a, b) => (a.date < b.date ? 1 : -1));

// Products not re-verified in 90 days
const now = Date.now();
for (const p of products) {
  const last = p.lastVerified ? Date.parse(p.lastVerified) : null;
  if (!last || now - last > 90 * 864e5) warnings.push(`product "${p.id}" needs (re)verification`);
}


// Hero images: use a PNG from public/images/posts if one exists (made by scripts/make-images.mjs),
// otherwise draw a lightweight SVG hero at build time so every post always has an image.
const THEMES = {
  storage: ['#efe4d6', '#b5562f', '#2a2622', '#e2cdb6'], decor: ['#e4ece5', '#5d7a66', '#22302a', '#c9d9cc'],
  'small-spaces': ['#f3e6df', '#9c4a3a', '#2d2220', '#e6cbbd'], cleaning: ['#e7eef2', '#3f6b80', '#1f2c33', '#cadbe4'],
  seasonal: ['#f5e7d3', '#a8452b', '#2e231c', '#ebd0ad'], diy: ['#ece8dc', '#6c6a3c', '#26251a', '#d9d3bb'],
};
function wrap(text, max) {
  const lines = []; let cur = '';
  for (const w of text.split(/\s+/)) {
    if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines;
}
const paw = (x, y, s, c, r = 0) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})" fill="none" stroke="${c}" stroke-width="2"><path d="M-20 -8 L-10 -20 H10 L20 -8 L0 20 Z M-20 -8 H20 M-10 -20 L-4 -8 L0 20 L4 -8 L10 -20"/></g>`;
function heroSvg(post) {
  const [bg, accent, ink, soft] = (config.theme || THEMES[post.pillar] || THEMES.storage);
  const lines = wrap(post.title, 22).slice(0, 5);
  const size = lines.length > 4 ? 46 : 54;
  const startY = 315 - ((lines.length - 1) * size * 1.12) / 2 + 10;
  const label = (pillarBySlug[post.pillar]?.name || '').toUpperCase();
  const font = `'Iowan Old Style','Palatino Linotype',Palatino,Georgia,serif`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630">
<rect width="1200" height="630" fill="${bg}"/>
<path d="M730 630V270a200 200 0 0 1 400 0v360z" fill="${soft}"/>
<path d="M790 630V290a140 140 0 0 1 280 0v340z" fill="${accent}"/>
${paw(930, 420, 3.2, bg, -12)}${paw(1120, 590, 1.3, accent, 18)}${paw(680, 585, 0.9, soft, -20)}
<text x="80" y="${startY - size - 6}" font-family="system-ui,Segoe UI,Arial,sans-serif" font-size="20" font-weight="700" letter-spacing="3" fill="${accent}">${esc(label)}</text>
${lines.map((l, i) => `<text x="80" y="${startY + i * size * 1.12}" font-family="${font}" font-size="${size}" font-weight="700" fill="${ink}">${esc(l)}</text>`).join('')}
<text x="80" y="${startY + (lines.length - 1) * size * 1.12 + 56}" font-family="system-ui,Segoe UI,Arial,sans-serif" font-size="20" fill="${ink}" opacity=".7">${esc(config.siteName)}</text>
</svg>`;
}
function heroUrl(post) {
  return fs.existsSync(path.join(ROOT, 'public/images/posts', `${post.slug}-hero.png`))
    ? `/images/posts/${post.slug}-hero.png` : `/images/posts/${post.slug}-hero.svg`;
}

// ---------- layout ----------
function layout({ title, description, urlPath, body, ogImage, type = 'website', extraHead = '', published }) {
  const fullTitle = (title === config.siteName || title === config.homeTitle) ? title : `${title} | ${config.siteName}`;
  const canonical = SITE + urlPath;
  const img = ogImage ? SITE + ogImage : SITE + (fs.existsSync(path.join(ROOT, 'public/images/og-default.png')) ? '/images/og-default.png' : '/favicon.svg');
  const nav = (config.navLinks || []).length ? config.navLinks.map((x) => `<a href="${x.url}">${esc(x.label)}</a>`).join('') : config.pillars.map((p) => `<a href="/category/${p.slug}/">${esc(p.short)}</a>`).join('') + (printables.length ? '<a class="nav-shop" href="/printables/">Printables</a>' : '');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${extraHead.includes('name="robots"') ? '' : '<meta name="robots" content="max-image-preview:large">\n'}<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description)}">
${urlPath === '/404.html' ? '' : `<link rel="canonical" href="${canonical}">`}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
${config.headExtra||""}
<link rel="alternate" type="application/rss+xml" title="${esc(config.siteName)}" href="/rss.xml">
<link rel="stylesheet" href="/styles.css?v=${CSS_VER}">
<meta property="og:site_name" content="${esc(config.siteName)}">
<meta property="og:type" content="${type}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${img}">
<meta name="twitter:card" content="summary_large_image">
${published ? `<meta property="article:published_time" content="${published}">` : ''}
${config.pinterestDomainVerify ? `<meta name="p:domain_verify" content="${esc(config.pinterestDomainVerify)}">` : ''}
<meta name="fo-verify" content="414343d2-b027-436d-b647-22b4aefeb45e" />
${extraHead}
${config.analyticsSnippet || ''}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site-header">
  <div class="wrap header-inner">
    <a class="logo" href="/"><span class="logo-mark" aria-hidden="true"></span>${esc(config.siteName)}</a>
    <nav class="nav" aria-label="Categories">${nav}</nav>
  </div>
</header>
<main id="main">
${body}
</main>

<footer class="site-footer">
  <div class="wrap">
    <p class="footer-disclosure">${esc(config.siteName)} is reader-supported. Some links on this site are affiliate links, which means we may earn a small commission if you buy through them, at no extra cost to you. As an Amazon Associate we earn from qualifying purchases. <a href="/affiliate-disclosure/">Read our full disclosure</a>.</p>
    <p class="footer-legal">Our guides are general information, not professional advice, and we don't make, sell or test the products we cover unless a page says so. Check the maker's instructions, safety notices and recalls before you buy or use a product. See our <a href="/terms/">Terms &amp; Disclaimers</a>.</p>
    <nav class="footer-links" aria-label="Site">
      <a href="/about/">About</a><a href="/affiliate-disclosure/">Affiliate Disclosure</a><a href="/privacy/">Privacy &amp; Cookies</a><a href="/terms/">Terms &amp; Disclaimers</a><a href="/editorial-policy/">Editorial &amp; Safety Policy</a><a href="/contact/">Contact &amp; Safety Reports</a><a href="/rss.xml">RSS</a>
    </nav>
    ${popularHtml}
    ${config.sister?`<p class="sister">Shopping for someone else? <a href="${config.sister.url}">${esc(config.sister.name)} →</a></p>`:''}<p class="copyright">© ${YEAR} ${esc(config.siteName)}</p>
  </div>
</footer>
<script>var SITEKEY=${JSON.stringify(config.siteKey||'')};(function(){try{if(/[?&](notrack|nocount)=1/.test(location.search)){try{localStorage.notrack='1'}catch(e){}}try{if(localStorage.notrack==='1'&&!navigator.webdriver&&!/[?&](notrack|nocount)=1/.test(location.search)&&navigator.sendBeacon)navigator.sendBeacon('https://thefurandnest.com/api/t?e=int&p='+encodeURIComponent(SITEKEY+location.pathname));if(localStorage.notrack==='1'||navigator.webdriver)return}catch(e){}var d=new Date().toISOString().slice(0,10),u=0,s=0;try{if(localStorage['v_'+SITEKEY]!==d){localStorage['v_'+SITEKEY]=d;u=1}}catch(e){}try{if(!sessionStorage['s_'+SITEKEY]){sessionStorage['s_'+SITEKEY]=1;s=1}}catch(e){}var r='';try{r=document.referrer?new URL(document.referrer).hostname:''}catch(e){}if(r===location.hostname)r='';var lr='';try{var us=(location.search.match(/[?&]utm_source=([^&]+)/)||[])[1];if(!sessionStorage['l_'+SITEKEY])sessionStorage['l_'+SITEKEY]=(us?decodeURIComponent(us):'')||r||'(direct)';lr=sessionStorage['l_'+SITEKEY]}catch(e){}var b=function(q){try{q+='&dv='+(window.innerWidth&&window.innerWidth<=640?'m':'d');navigator.sendBeacon?navigator.sendBeacon(q):fetch(q,{method:'POST',keepalive:true})}catch(e){}};b('https://thefurandnest.com/api/t?e=pv&p='+encodeURIComponent(SITEKEY+location.pathname)+'&r='+encodeURIComponent(r)+'&u='+u+'&s='+s+'&z='+((function(){try{return navigator.webdriver||!navigator.languages||!navigator.languages.length||!outerWidth||!innerWidth?1:0}catch(e){return 0}})()));var P2=encodeURIComponent(SITEKEY+location.pathname),BU='https://thefurandnest.com/api/t?';var eg=0,E=function(){if(eg)return;eg=1;var v=0;try{if(localStorage['e_'+SITEKEY]!==d){localStorage['e_'+SITEKEY]=d;v=1}}catch(e){}b(BU+'e=eng&p='+P2+'&r='+encodeURIComponent(r)+'&u='+v)},T=0,V=function(){if(document.visibilityState==='visible'){if(!T)T=setTimeout(E,10000)}else if(T){clearTimeout(T);T=0}};document.addEventListener('visibilitychange',V);V();var seen={};addEventListener('scroll',function(){var h=document.documentElement,pc=(scrollY+innerHeight)/h.scrollHeight*100;if(pc>=25)E();[25,50,75,90].forEach(function(t){if(pc>=t&&!seen[t]){seen[t]=1;b(BU+'e=sd&p='+P2+'&d='+t)}})},{passive:true});var H=function(ev){var a=ev.target.closest&&ev.target.closest('a[href]');if(!a||!/amazon\.|amzn\.to|etsy\.com|chewy\.com|awin1\.com/.test(a.href)&&!a.hasAttribute('data-m'))return;var c=0,dk=new Date().toISOString().slice(0,10);try{if(localStorage['k_'+SITEKEY]!==dk){localStorage['k_'+SITEKEY]=dk;c=1}}catch(x){}b('https://thefurandnest.com/api/t?e=click&p='+encodeURIComponent(SITEKEY+location.pathname)+'&c='+c+'&g='+eg+'&z='+(navigator.webdriver?1:0)+'&lr='+encodeURIComponent(lr)+'&to='+encodeURIComponent(a.href.split('?')[0]))};document.addEventListener('click',H,true);document.addEventListener('auxclick',function(ev){if(ev.button===1)H(ev)},true)}catch(e){}})();</script>
</body>
</html>`;
}

function card(post) {
  const pillar = pillarBySlug[post.pillar];
  return `<article class="card">
  <a class="card-link" href="/${post.slug}/">
    <img src="${heroUrl(post)}" alt="" width="1200" height="630" loading="lazy">
    <div class="card-body">
      <span class="eyebrow">${esc((CAT_OF[post.slug] || pillar)?.name || '')}</span>
      <h3>${esc(post.title)}</h3>
      <p>${esc(post.description)}</p>
    </div>
  </a>
</article>`;
}


function printableCard(pr) {
  return `<article class="card"><a class="card-link" href="${esc(pr.url)}" rel="noopener" target="_blank">
    <img src="${pr.image}" alt="${esc(pr.name)} printable preview" width="900" height="675" loading="lazy">
    <div class="card-body"><span class="eyebrow">Printable · Etsy</span><h3>${esc(pr.name)}</h3><p>${esc(pr.blurb)}</p><span class="shop-link">See it on Etsy →</span></div></a></article>`;
}


// Contextual safety notes (legal + product-safety audit, Dec 23 2026; permanent part of the build).
// Matched on slug + title + keyword; at most 2 notes per guide, shown right after the affiliate disclosure.
// To add a category, add a rule here; every future guide that matches gets the note automatically.
const SAFETY_RULES = [
  [/\b(led|light[- ]therapy|face mask|microcurrent|skin ?care device|hair (dryer|tool|straightener)|airwrap|flexstyle|dyson|shark|curling|ipl|laser hair)\b/i, 'Beauty and skin devices: follow the maker\'s instructions and warnings. Heated styling tools can burn. Light-therapy and skin devices are not medical treatment; ask a dermatologist or doctor first if you have a skin condition, are pregnant or take medication that makes skin sensitive to light.'],
  [/\b(walking pad|treadmill|fitness|exercise|massage gun|workout|rowing|bike trainer)\b/i, 'Exercise equipment: check the weight limit and space needed, keep children and pets away from moving parts, and ask a doctor before starting a new exercise routine.'],
  [/\b(smart ring|wearable|fitness tracker|oura|ringconn|smartwatch|whoop)\b/i, 'Health readings from wearables are not a diagnosis. Talk to a doctor about any health concern.'],
  [/\b(power station|battery|batteries|charger|generator|space heater|heated|electric blanket|ice fishing)\b/i, 'Electrical, heated and battery products: use and charge them as the maker directs, never cover, modify or leave them where they can overheat, and check for recalls.'],
  [/\b(laser|engraver|knife|knives|grill|smoker|fire pit|torch|power tool|garage gifts)\b/i, 'Tools, lasers and cooking gear can cause burns, fires or eye injury. Read the safety instructions and use the protection the maker specifies.'],
  [/\b(gun safe|firearm|hunting|hunters?|duck|blind)\b/i, 'Hunting and firearm-storage products: follow local laws and the maker\'s safety instructions, and keep firearms secured from children.'],
  [/\b(teen|teens|teenage|kids?|child|children|boys|girls|baby|toddler)\b/i, 'For children and teens: check the maker\'s age guidance and small-part, battery and choking warnings, and supervise use where needed.'],
  [/\b(whiskey|whisky|wine|bourbon|cocktail|beer|spirits|food|snack|chocolate|coffee|tea)\b/i, 'Food and drink gifts: check ingredients for allergies. Alcohol gifts are only for adults of legal drinking age.'],
  [/\b(candles?|wax melt|fireplace)\b/i, 'Candles and open flames: never leave them burning unattended, and keep them away from children, pets and anything that can catch fire.'],
  [/\b(supplement|vitamin|protein powder|gummies)\b/i, 'Supplements are not evaluated by the FDA to diagnose, treat, cure or prevent disease. Ask a doctor or pharmacist before use.'],
];
function safetyNotes(post) {
  const hay = [post.slug, post.title, post.keyword].filter(Boolean).join(' ').replace(/-/g, ' ');
  const notes = SAFETY_RULES.filter(([re]) => re.test(hay)).slice(0, 2).map(([, t]) => t);
  if (!notes.length) return '';
  return `<aside class="safety-note" aria-label="Safety note"><strong>Safety note:</strong> ${notes.map(esc).join(' ')} <a href="/editorial-policy/">How we handle product safety</a>.</aside>`;
}

const disclosureTop = `<p class="disclosure-note"><strong>Heads up:</strong> this post contains affiliate links. If you buy through them we may earn a commission, at no extra cost to you. <a href="/affiliate-disclosure/">Learn more</a>.</p>`;

// ---------- pages ----------
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
copyDir(path.join(ROOT, 'public'), DIST);

// Browse by person, hobby and occasion (Dec 7, 2026, Task D priority 3): site.config.json browse = { pillar, intro, groups: [{ id, heading, short, links: [[slug, label]] }] }.
// Rendered on the browse pillar's category page (top nav navLinks point at its #anchors) and as a compact link block on the hub post. Build fails on a missing or retired slug.
const BROWSE_PILLAR = config.browse?.pillar || '';
const browseGroups = (config.browse?.groups || []).map((g) => ({ ...g, links: g.links.filter(([slug]) => { const ok = posts.some((x) => x.slug === slug); if (!ok) errors.push(`browse: "${slug}" is not a live post`); return ok; }) }));
{ const inBrowse = new Set(browseGroups.flatMap((g) => g.links.map(([s]) => s))); if (browseGroups.length) for (const po of posts) if (!inBrowse.has(po.slug)) warnings.push(`browse: "${po.slug}" is not in any browse group`); }
const browseHtml = browseGroups.length ? `<section class="browse"><p class="lede">${esc(config.browse.intro || '')}</p><nav class="browse-jump" aria-label="Jump to a section">${browseGroups.map((g) => `<a href="#${g.id}">${esc(g.short || g.heading)}</a>`).join('')}<a href="#all-guides">All guides</a></nav>${browseGroups.map((g) => `<div class="browse-group" id="${g.id}"><h2>${esc(g.heading)}</h2><ul>${g.links.map(([slug, label]) => `<li><a href="/${slug}/">${esc(label)}</a><span>${esc(posts.find((x) => x.slug === slug).description || '')}</span></li>`).join('')}</ul></div>`).join('')}</section>` : '';
const BROWSE_CSS = '<style>.browse{margin:8px 0 40px}.browse-jump{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0 8px}.browse-jump a{border:1px solid currentColor;border-radius:999px;padding:6px 14px;text-decoration:none;font-size:.95rem;line-height:1.3}.browse-group{scroll-margin-top:24px;margin-top:32px}.browse-group h2{margin:0 0 10px}.browse-group ul{list-style:none;padding:0;margin:0;display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(280px,1fr))}.browse-group li a{font-weight:600}.browse-group li span{display:block;font-size:.9rem;opacity:.75;margin-top:2px}</style>';
// Evergreen shopping categories (owner, Dec 17, 2026). site.config.json "categories" = [{ slug, name, title, description, intro,
// sections: [{ id, heading, intro, links: [[postSlug]], extra: [{ url, title, note }] }] }]. Each renders an indexable page at
// /category/<slug>/ (in the sitemap). Article URLs never change. The build fails on an unknown guide, a slug that collides with an
// old pillar URL, or a category with fewer than 3 distinct guides (no empty or near-empty categories).
const CATS = (config.categories || []).map((c) => ({ ...c, sections: (c.sections || []).map((s) => ({ ...s, links: (s.links || []).filter(([slug]) => { const ok = posts.some((x) => x.slug === slug); if (!ok) errors.push(`categories: "${slug}" in ${c.slug} is not a live guide`); return ok; }) })) }));
const CAT_BY = Object.fromEntries(CATS.map((c) => [c.slug, c]));
for (const c of CATS) {
  const n = new Set(c.sections.flatMap((s) => s.links.map(([x]) => x))).size;
  if (n < 3) errors.push(`categories: ${c.slug} has only ${n} guide(s); minimum is 3`);
  if (pillarBySlug[c.slug]) errors.push(`categories: ${c.slug} collides with an existing pillar URL`);
}
const CAT_OF = {}; for (const c of CATS) for (const s of c.sections) for (const [slug] of s.links) if (!CAT_OF[slug]) CAT_OF[slug] = c;
const hubBrowse = browseGroups.length ? `<section class="browse-hub prose"><h2 id="browse-by">Narrow it down: guides by person, hobby and occasion</h2><p>Each of these guides is written for one kind of reader. If you know who you're shopping for or what they're into, start there:</p>${browseGroups.map((g) => `<p><strong>${esc(g.heading)}:</strong> ${g.links.filter(([s]) => s !== config.checklistHub?.slug).map(([slug, label]) => `<a href="/${slug}/">${esc(label)}</a>`).join(' · ')}</p>`).join('')}<p><a href="/category/${BROWSE_PILLAR}/">See every guide, sorted by person, hobby and occasion →</a></p></section>` : '';
// Post pages
for (const post of posts) {
  if (heroUrl(post).endsWith('.svg')) write(`images/posts/${post.slug}-hero.svg`, heroSvg(post));
  const pillar = pillarBySlug[post.pillar];
  const quick = (post.quickPicks || []).map((id) => productById[id]).filter(Boolean);
  const items = (post.items || []).filter((it) => productById[it.product]);
  const related = relatedFor(post.slug);

  const quickBox = quick.length ? `<aside class="quick-picks" aria-label="Quick picks">
  <h2>Quick picks</h2>
  <ol>${quick.map((p) => `<li><div><strong>${esc(p.name)}</strong><span>${esc(p.description)}</span></div>${buyButton(p, 'btn btn-small')}</li>`).join('')}</ol>
</aside>` : '';

  const list = items.length ? `<section class="pick-list">
  <h2 id="${slugify(post.listHeading || 'the-picks')}">${esc(post.listHeading || 'The picks')}</h2>
  ${items.map((it, i) => {
    const p = productById[it.product];
    return `<div class="pick" id="pick-${i + 1}">
    <h3><span class="num">${i + 1}</span>${inline(it.title)}</h3>
    ${markdown(it.text)}
    <div class="pick-product"><div><span class="eyebrow">The pick</span><strong>${esc(p.name)}</strong></div>${buyButton(p)}</div>
  </div>`;
  }).join('\n')}
</section>` : '';

  const faq = (post.faq || []).length ? `<section class="faq">
  <h2 id="faq">Frequently asked questions</h2>
  ${post.faq.map((f) => `<details><summary>${esc(f.q)}</summary>${markdown(f.a)}</details>`).join('')}
</section>` : '';

  const relatedHtml = related.length ? `<section class="related"><h2>Keep reading</h2><div class="grid grid-3">${related.map(card).join('')}</div></section>` : '';

  const jsonLd = [{
    '@context': 'https://schema.org', '@type': 'Article', headline: post.title, description: post.description,
    datePublished: `${post.date}T12:00:00+00:00`, dateModified: `${post.updated || post.date}T12:00:00+00:00`, image: `${SITE}${heroUrl(post)}`,
    author: { '@type': 'Person', name: 'Sarem', url: `${SITE}/about/` }, publisher: { '@type': 'Organization', name: config.siteName },
    mainEntityOfPage: `${SITE}/${post.slug}/`,
  }];
  jsonLd.push({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [ { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE}/` }, { '@type': 'ListItem', position: 2, name: (CAT_OF[post.slug] || pillar).name, item: `${SITE}/category/${(CAT_OF[post.slug] || pillar).slug}/` }, { '@type': 'ListItem', position: 3, name: post.title, item: `${SITE}/${post.slug}/` } ] });
  if (items.length) jsonLd.push({ '@context': 'https://schema.org', '@type': 'ItemList', name: post.listHeading || post.title, itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: productById[it.product].name, url: `${SITE}/${post.slug}/#pick-${i + 1}` })) });
  if ((post.faq || []).length) jsonLd.push({
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: post.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  });

  const body = `<article class="post wrap-narrow">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/category/${(CAT_OF[post.slug] || pillar).slug}/">${esc((CAT_OF[post.slug] || pillar).name)}</a></nav>
  <h1>${esc(post.title)}</h1>
  <p class="post-meta">${post.updated ? `Updated ${fmtDate(post.updated)}` : fmtDate(post.date)} · ${esc((CAT_OF[post.slug] || pillar).name)} · By <a href="/about/">Sarem</a></p>
  ${disclosureTop}
  ${safetyNotes(post)}
  <img class="hero" src="${heroUrl(post)}" alt="${esc(post.heroAlt || post.title)}" width="1200" height="630">
  <div class="prose">${tidyTables(markdown(post.intro), post.slug)}</div>
  ${post.promo ? promoBox(post.promo) : ''}
  ${quickBox}
  ${list}
  <div class="prose">${tidyTables(markdown(post.after), post.slug)}</div>
  ${faq}
  ${post.slug === config.checklistHub?.slug ? hubBrowse : ''}
  ${checklistBox}
  <p class="disclosure-note bottom">We don't accept payment for placement. Prices and availability change often, so check the retailer for current details. As an Amazon Associate we earn from qualifying purchases.</p>
</article>
<div class="wrap">${relatedHtml}</div>`;

  write(`${post.slug}/index.html`, layout({
    title: post.title, description: post.description, urlPath: `/${post.slug}/`, body, type: 'article',
    ogImage: heroUrl(post), published: post.date,
    extraHead: `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`,
  }));
}

// Home
{
  const shelfGuide = (id) => { const p = posts.find((x) => (x.items || []).some((it) => it.product === id) || (x.quickPicks || []).includes(id)); return p ? `/${p.slug}/` : null; };
  const shelvesHtml = (config.homeShelves || []).map((s) => {
    const ps = (s.items || []).map((it) => (typeof it === 'string' ? { product: it } : it)).map((it) => ({ p: productById[it.product], it })).filter((x) => x.p && !x.p.unpaid);
    if (!ps.length) return '';
    return `<section class="quick-picks home-shelf" aria-label="${esc(s.title)}"><h2>${esc(s.title)}</h2>${s.intro ? `<p class="shelf-intro">${esc(s.intro)}</p>` : ''}<ol>${ps.map(({ p, it }) => { const g = it.guide || shelfGuide(p.id); return `<li><div><strong>${esc(p.name)}</strong><span>${esc(it.note || p.description)}${g ? ` <a href="${g}">Read the guide</a>` : ''}</span></div>${buyButton(p, 'btn btn-small')}</li>`; }).join('')}</ol>${s.category ? (CAT_BY[s.category] ? `<p class="shelf-more"><a href="/category/${s.category}/">Shop all ${esc(CAT_BY[s.category].name)} →</a></p>` : (errors.push(`homeShelves: unknown category "${s.category}"`), '')) : ''}</section>`;
  }).join('');
  const shelvesBlock = shelvesHtml ? `<style>.home-shelves{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:0 24px}.home-shelves .quick-picks{margin:14px 0}.home-shelf .shelf-intro{margin:0 0 4px;color:var(--muted);font-size:.95rem}.home-shelf li{flex-direction:column;align-items:flex-start;gap:8px}.home-shelf li>*{max-width:100%}.home-shelf .btn{box-sizing:border-box;max-width:100%;white-space:normal}.shelf-more{margin:6px 0 0;font-weight:600}</style><section aria-labelledby="shop-picks-h"><h2 class="section-title" id="shop-picks-h">${esc(config.homeShelvesTitle || 'Worth buying right now')}</h2><p class="disclosure-note"><strong>Heads up:</strong> the buttons below are affiliate links. If you buy through them we may earn a commission, at no extra cost to you. <a href="/affiliate-disclosure/">How we make money</a>.</p><div class="home-shelves">${shelvesHtml}</div></section>` : '';
  const pillarsHtml = config.pillars.map((p) => {
    const n = posts.filter((x) => x.pillar === p.slug).length;
    return `<a class="pillar pillar-${p.slug}" href="/category/${p.slug}/"><strong>${esc(p.name)}</strong><span>${esc(p.blurb)}</span><em>${n ? n + (n === 1 ? ' guide' : ' guides') : 'New edit coming soon'}</em></a>`;
  }).join('');
  const body = `<section class="hero-band"><div class="wrap">
  <p class="eyebrow">${esc(config.homeEyebrow||"")}</p>
  <h1>${config.homeH1||esc(config.siteName)}</h1>
  <p class="lede">${esc(config.tagline)}. ${esc(config.homeLedeTail||'')}</p>
</div></section>
<div class="wrap">
  ${shelvesBlock}
  ${(config.shopCategories || []).length ? `<section class="shop-cats"><h2 class="section-title">${esc(config.shopTitle || 'Shop by category')}</h2><div class="popular-grid">${config.shopCategories.map((x) => `<a class="popular-chip" href="${x.url}">${esc(x.label)}</a>`).join('')}</div></section>` : ''}
  ${(config.popular || []).length ? `<section><h2 class="section-title">${esc(config.popularTitle || 'Most searched gift guides')}</h2><div class="popular-grid">${config.popular.map((x) => `<a class="popular-chip" href="${x.url}">${esc(x.label)}</a>`).join('')}</div></section>` : ''}
  ${checklistBox}
  <section><h2 class="section-title">Latest guides</h2><div class="grid grid-3">${posts.slice(0, 9).map(card).join('')}</div></section>
  ${printables.length ? `<section><h2 class="section-title">Our printables</h2><p class="lede" style="margin-bottom:18px">Planners, checklists and cards we designed for pet-loving homes. Instant download from our Etsy shop.</p><div class="grid grid-3">${printables.slice(0, 3).map(printableCard).join('')}</div><p style="margin-top:16px"><a href="/printables/">See all printables →</a></p></section>` : ''}
  <section><h2 class="section-title">Browse by topic</h2><div class="pillars">${CATS.length ? CATS.map((c) => { const n = new Set(c.sections.flatMap((s) => s.links.map(([x]) => x))).size; return `<a class="pillar" href="/category/${c.slug}/"><strong>${esc(c.name)}</strong><span>${esc(c.description)}</span><em>${n} guides</em></a>`; }).join('') + (BROWSE_PILLAR && pillarBySlug[BROWSE_PILLAR] ? `<a class="pillar" href="/category/${BROWSE_PILLAR}/"><strong>${esc(pillarBySlug[BROWSE_PILLAR].name)}</strong><span>${esc(pillarBySlug[BROWSE_PILLAR].blurb)}</span><em>${posts.filter((x) => x.pillar === BROWSE_PILLAR).length} guides</em></a>` : '') : pillarsHtml}</div></section>
</div>`;
  write('index.html', layout({ title: config.homeTitle || config.siteName, description: config.tagline, urlPath: '/', body }));
}

// Category pages
for (const p of config.pillars) {
  const list = posts.filter((x) => x.pillar === p.slug);
  const body = `<section class="hero-band small"><div class="wrap">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a></nav>
  <h1>${esc(p.name)}</h1><p class="lede">${esc(p.blurb)}</p>
</div></section>
<div class="wrap">${p.slug === BROWSE_PILLAR ? browseHtml : ''}${list.length ? `${p.slug === BROWSE_PILLAR && browseHtml ? '<h2 class="section-title" id="all-guides">Every guide, newest first</h2>' : ''}<div class="grid grid-3">${list.map(card).join('')}</div>` : `<p class="empty">New guides for this topic are on the way. In the meantime, <a href="/">see the latest posts</a>.</p>`}</div>`;
  write(`category/${p.slug}/index.html`, layout({ title: p.name, description: p.blurb, urlPath: `/category/${p.slug}/`, body, extraHead: (NOINDEX_PILLARS.has(p.slug) ? '<meta name="robots" content="noindex, follow">' : '') + (p.slug === BROWSE_PILLAR && browseHtml ? BROWSE_CSS : '') }));
}

// Evergreen category pages (see CATS above): intro, jump links, a card grid per section, links to the other categories.
const CAT_CSS = '<style>.cat-jump{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0 4px}.cat-jump{justify-content:center}.cat-jump a{color:inherit;border:1px solid currentColor;border-radius:999px;padding:6px 14px;text-decoration:none;font-size:.95rem;opacity:.9}.cat-jump a:hover{opacity:1}.cat-sec{margin:32px 0}.cat-sec>p{max-width:62ch}.cat-sec .grid{margin-top:14px}.cat-list{list-style:none;padding:0;margin:14px 0 0}.cat-list li{padding:12px 0;border-bottom:1px solid var(--line,#e5ddd2)}.cat-list li span{display:block;color:var(--muted,#6b6259);font-size:.95rem;margin-top:2px}.cat-more{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 32px}.shelf-more{margin:4px 0 0}</style>';
for (const c of CATS) {
  const all = [];
  const secs = c.sections.map((s) => {
    const ps = s.links.map(([slug]) => posts.find((x) => x.slug === slug)); all.push(...ps);
    return `<section class="cat-sec" id="${s.id}"><h2 class="section-title">${esc(s.heading)}</h2>${s.intro ? `<p>${esc(s.intro)}</p>` : ''}<div class="grid grid-3">${ps.map(card).join('')}</div>${(s.extra || []).length ? `<ul class="cat-list">${s.extra.map((e) => `<li><a href="${e.url}"><strong>${esc(e.title)}</strong></a><span>${esc(e.note || '')}</span></li>`).join('')}</ul>` : ''}</section>`;
  }).join('');
  const uniq = [...new Map(all.map((p) => [p.slug, p])).values()];
  const body = `<section class="hero-band small"><div class="wrap">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a></nav>
  <h1>${esc(c.name)}</h1><p class="lede">${esc(c.intro)}</p>
  ${c.sections.length > 1 ? `<nav class="cat-jump" aria-label="Jump to a section">${c.sections.map((s) => `<a href="#${s.id}">${esc(s.heading)}</a>`).join('')}</nav>` : ''}
</div></section>
<div class="wrap">${secs}<section class="cat-sec"><h2 class="section-title">More categories</h2><div class="cat-more">${CATS.filter((x) => x.slug !== c.slug).map((x) => `<a class="popular-chip" href="/category/${x.slug}/">${esc(x.name)}</a>`).join('')}${BROWSE_PILLAR ? `<a class="popular-chip" href="/category/${BROWSE_PILLAR}/">Gift guides by person and occasion</a>` : ''}</div></section></div>`;
  const ld = [
    { '@context': 'https://schema.org', '@type': 'CollectionPage', name: c.title || c.name, description: c.description, url: `${SITE}/category/${c.slug}/` },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE}/` }, { '@type': 'ListItem', position: 2, name: c.name, item: `${SITE}/category/${c.slug}/` }] },
    { '@context': 'https://schema.org', '@type': 'ItemList', name: c.name, itemListElement: uniq.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.title, url: `${SITE}/${p.slug}/` })) },
  ];
  write(`category/${c.slug}/index.html`, layout({ title: c.title || c.name, description: c.description, urlPath: `/category/${c.slug}/`, body, extraHead: CAT_CSS + `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>` }));
}

// Printables page (our own products on Etsy)
if (printables.length) {
  const body = `<section class="hero-band small"><div class="wrap">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a></nav>
  <h1>Fur &amp; Nest Printables</h1><p class="lede">Simple, good-looking printables for life with dogs and cats. Every file is an instant download in US Letter and A4, sold through our Etsy shop.</p>
</div></section>
<div class="wrap" style="padding-bottom:56px"><div class="grid grid-3">${printables.map(printableCard).join('')}</div>
<p class="note-small">These are our own products, sold on Etsy. Purchases are handled by Etsy.</p></div>`;
  write('printables/index.html', layout({ title: 'Printables', description: 'Pet care planners, checklists and cards for dog and cat owners. Instant download.', urlPath: '/printables/', body }));
}


// Contact + safety-report form (Dec 23 2026): posts to the shared Fur & Nest form handler as picks-<siteKey>-contact.
const contactForm = `<form class="contact-form" action="${FORM_ACTION}" method="post"><input type="hidden" name="form-name" value="picks-${config.siteKey}-contact"><input type="text" name="company" tabindex="-1" autocomplete="off" class="cl-hp" aria-hidden="true"><label for="cf-name">Name (optional)</label><input id="cf-name" type="text" name="name" autocomplete="name"><label for="cf-email">Email (so we can reply)</label><input id="cf-email" type="email" name="email" required autocomplete="email"><label for="cf-msg">Message (for a safety concern, include the product and the page)</label><textarea id="cf-msg" name="message" rows="6" required></textarea><button type="submit">Send message</button></form><p class="cl-small">We use what you send only to reply. See our <a href="/privacy/">Privacy &amp; Cookie Policy</a>. For an emergency, contact emergency services.</p>`;
for (const req of ['terms', 'editorial-policy', 'privacy', 'affiliate-disclosure', 'contact']) {
  if (!fs.existsSync(path.join(ROOT, 'content/pages', `${req}.md`))) errors.push(`required legal page content/pages/${req}.md is missing (legal audit Dec 23 2026)`);
}

// Static pages (content/pages/*.md, front matter: title, description, slug)
const pageDir = path.join(ROOT, 'content/pages');
const pages = fs.readdirSync(pageDir).filter((f) => f.endsWith('.md')).map((file) => {
  const raw = fs.readFileSync(path.join(pageDir, file), 'utf8')
    .replaceAll('{{siteName}}', config.siteName).replaceAll('{{contactEmail}}', config.contactEmail).replaceAll('{{year}}', String(YEAR));
  const { data, body: filled } = scrubParsed(parseFrontMatter(raw));
  let html = markdown(filled);
  // Pages with front matter "tool" get content/tools/<tool>.html at a '<!-- tool -->' line; {{BUY:product-id}} becomes that product's affiliate URL (Dec 16, 2026).
  if (data.tool) {
    const toolFile = path.join(ROOT, 'content/tools', `${data.tool}.html`);
    if (!fs.existsSync(toolFile)) errors.push(`content/pages/${file}: tool "${data.tool}" not found in content/tools/`);
    else {
      const toolHtml = fs.readFileSync(toolFile, 'utf8').replace(/\{\{BUY:([a-z0-9-]+)\}\}/g, (m, id) => { const p = productById[id]; if (!p) { errors.push(`tool ${data.tool}: product "${id}" missing`); return '#'; } return affiliateUrl(p); });
      const [before, after = ''] = filled.split(/^<!--\s*tool\s*-->\s*$/m);
      html = markdown(before) + toolHtml + markdown(after);
    }
  }
  if (data.slug === 'contact') {
    html += contactForm;
  }
  write(`${data.slug}/index.html`, layout({ title: data.title, description: data.description, urlPath: `/${data.slug}/`,
    body: `<article class="page wrap-narrow"><h1>${esc(data.title)}</h1><div class="prose">${html}</div></article>` }));
  return data;
});
// Holiday checklist page: guide links grouped by recipient (site.config.json checklistGroups, added Dec 6, 2026). Build fails on a missing or retired slug.
const checklistGroupsHtml = (config.checklistGroups || []).map((g) => {
  for (const [slug] of g.links) if (!posts.some((p) => p.slug === slug)) errors.push(`checklistGroups: "${slug}" is not a live post`);
  return `<h3>${esc(g.heading)}</h3><ul>${g.links.map(([slug, label]) => `<li><a href="/${slug}/">${esc(label)}</a></li>`).join('')}</ul>`;
}).join('');
const hubSlug = config.checklistHub?.slug;
if (hubSlug && !posts.some((p) => p.slug === hubSlug)) errors.push(`checklistHub: "${hubSlug}" is not a live post`);
const HUBLINK = hubSlug ? `<a href="/${hubSlug}/">${esc(config.checklistHub.label)}</a>` : 'the gift guides below';
write('holiday-gift-checklist/index.html', layout({ title: 'Free 2026 Holiday Gift Checklist (Printable PDF)', description: `A free printable 2026 holiday gift checklist from ${config.siteName}: plan every person, budget and order date, with our best gift ideas.`, urlPath: '/holiday-gift-checklist/',
  body: `<article class="page wrap-narrow"><p class="eyebrow">Free download</p><h1>Free 2026 Holiday Gift Checklist</h1><div class="prose"><p>Christmas shopping is easier with a plan. Our free printable checklist helps you:</p><ul><li>list everyone you're buying for, with a budget for each</li><li>note gift ideas, where to buy and when you ordered</li><li>tick off wrapped, shipped and given</li><li>see our main gift guides at a glance</li></ul><p>Enter your email below and we'll take you straight to the download.</p></div>${checklistForm('Get the free checklist')}<div class="prose"><h2>How to use the checklist</h2><ol><li><strong>Write down everyone first.</strong> Partner, family, friends, coworkers, hosts. Listing names before ideas is the easiest way to avoid the last-minute "I forgot someone" scramble.</li><li><strong>Set a budget for each person, not just a total.</strong> Decide what each gift should cost before you browse, so one splurge doesn't squeeze everyone else.</li><li><strong>Note one thing each person is into.</strong> A hobby, a daily routine, something they mentioned this year. That one note narrows the search more than any generic list.</li><li><strong>Order anything that ships first.</strong> Write down the order date and check the delivery estimate at checkout: cut-off dates differ by store and shipping method, so don't rely on a single date.</li><li><strong>Tick off wrapped, shipped and given.</strong> It stops doubled-up gifts and the hunt for the present you hid too well.</li></ol><h2>Gift ideas for everyone on your list</h2><p>Not sure where to start? Begin with ${HUBLINK}, then jump to the person you're shopping for:</p>${checklistGroupsHtml}</div></article>` }));
write('holiday-gift-checklist/thanks/index.html', layout({ title: 'Your Holiday Gift Checklist', description: 'Download your free 2026 holiday gift checklist.', urlPath: '/holiday-gift-checklist/thanks/',
  extraHead: '<meta name="robots" content="noindex">',
  body: `<article class="page wrap-narrow"><h1>You're in! Here's your checklist</h1><div class="prose"><p><a class="btn" href="/holiday-gift-checklist-2026.pdf" download>Download the 2026 Holiday Gift Checklist (PDF)</a></p><p>Need ideas to fill it in? Start with ${(config.popular || []).slice(0, 3).map((x) => `<a href="${x.url}">${esc(x.label.toLowerCase())}</a>`).join(', ')}.</p></div></article>` }));
write('newsletter/thanks/index.html', layout({ title: "You're in!", description: 'Subscribed', urlPath: '/newsletter/thanks/',
  body: `<article class="page wrap-narrow"><h1>You're in!</h1><p>Thank you.</p></article>` }));
write('contact/thanks/index.html', layout({ title: 'Thanks!', description: 'Message sent', urlPath: '/contact/thanks/',
  body: `<article class="page wrap-narrow"><h1>Thanks for reaching out</h1><p>We read every message and will reply as soon as we can. <a href="/">Back to home</a>.</p></article>` }));
// Cloudflare Pages staging (Dec 14, 2026): real HTTP 301s for retired slugs, and noindex on the *.pages.dev copies.
// GitHub Pages ignores both files; they only take effect if the site is served by Cloudflare Pages.
write('_redirects', Object.entries(REDIRECTS).map(([from, to]) => `/${from}/ ${to} 301\n/${from} ${to} 301`).join('\n') + '\n');
write('_headers', 'https://:project.pages.dev/*\n  X-Robots-Tag: noindex\n\nhttps://:version.:project.pages.dev/*\n  X-Robots-Tag: noindex\n');
write('404.html', layout({ title: 'Page not found', description: 'Page not found', urlPath: '/404.html', extraHead: '<meta name="robots" content="noindex">',
  body: `<article class="page wrap-narrow"><h1>That page wandered off</h1><p>Try the <a href="/">home page</a> or browse a topic from the menu above.</p></article>` }));

// Redirect stubs for consolidated pages
for (const [from, to] of Object.entries(REDIRECTS)) {
  const target = SITE + to;
  write(`${from}/index.html`, `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Moved</title><link rel="canonical" href="${target}"><meta http-equiv="refresh" content="0; url=${target}"><meta name="robots" content="noindex"><script>location.replace(${JSON.stringify(target)})</script></head><body><p>This guide has moved to <a href="${target}">${target}</a>.</p></body></html>`);
}

// Sitemap, RSS, robots
const urls = ['/', ...(printables.length ? ['/printables/'] : []), ...config.pillars.filter((p) => !NOINDEX_PILLARS.has(p.slug)).map((p) => `/category/${p.slug}/`), ...CATS.map((c) => `/category/${c.slug}/`), ...posts.map((p) => `/${p.slug}/`), ...pages.map((p) => `/${p.slug}/`), '/holiday-gift-checklist/'];
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => { const po = posts.find((p) => `/${p.slug}/` === u); const lm = po ? (po.updated || po.date) : (u === '/' && posts[0] ? (posts[0].updated || posts[0].date) : ''); return `  <url><loc>${SITE}${u}</loc>${lm ? `<lastmod>${lm}</lastmod>` : ''}</url>`; }).join('\n')}
</urlset>`);
write('rss.xml', `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>${esc(config.siteName)}</title><link>${SITE}/</link><description>${esc(config.tagline)}</description>
${posts.slice(0, 30).map((p) => `<item><title>${esc(p.title)}</title><link>${SITE}/${p.slug}/</link><guid>${SITE}/${p.slug}/</guid><pubDate>${new Date(p.date + 'T12:00:00Z').toUTCString()}</pubDate><description>${esc(p.description)}</description></item>`).join('\n')}
</channel></rss>`);
write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);

// ---------- report ----------
console.log(`Built ${posts.length} posts, ${config.pillars.length} categories, ${pages.length} pages → dist/`);
if (warnings.length) console.log(`Note: ${warnings.length} product(s) need verification`);
if (typeof RATING_SOURCE_POSTS !== 'undefined') console.log('Rating-source count (W-42): ' + RATING_SOURCE_POSTS.size + ' source post(s) still contain Amazon rating/review wording (hidden by the scrubber; clean when the page is edited anyway)');
write('compliance-report.txt', COMPLIANCE_HITS.length ? COMPLIANCE_HITS.join('\n') + '\n' : 'OK: 0 Amazon rating, review, bestseller or availability phrases in generated files\n');
if (COMPLIANCE_HITS.length) console.log('Amazon compliance: ' + COMPLIANCE_HITS.length + ' file(s) flagged, see dist/compliance-report.txt');
{ const fresh = RESIDUE_HITS.filter((h) => !RESIDUE_BASELINE.has(h)); const gone = [...RESIDUE_BASELINE].filter((h) => !RESIDUE_HITS.includes(h));
  write('residue-report.txt', (RESIDUE_HITS.length ? RESIDUE_HITS.join('\n') : 'OK: 0 post-filter residue hits') + '\n' + (gone.length ? '\nFIXED (remove from data/residue-baseline.json):\n' + gone.join('\n') + '\n' : ''));
  if (RESIDUE_HITS.length) console.log('Residue guard (R25): ' + RESIDUE_HITS.length + ' hit(s), ' + (RESIDUE_HITS.length - fresh.length) + ' known in data/residue-baseline.json; see dist/residue-report.txt');
  if (fresh.length) errors.push('Residue guard (R25): ' + fresh.length + ' NEW incomplete heading / empty pick / empty FAQ / truncated sentence / malformed description after compliance filtering (fix the source text): ' + fresh.slice(0, 5).join(' | ')); }
if (IDENTITY_HITS.length) errors.push('Identity guard: ' + IDENTITY_HITS.length + ' generated file(s) contain the owner\'s first name, surname or "Sarum" (public name is Sarem only): ' + IDENTITY_HITS.slice(0, 5).join(' | '));
if (COMPLIANCE_STRICT && COMPLIANCE_HITS.length) errors.push('Amazon compliance: ' + COMPLIANCE_HITS.length + ' generated file(s) still contain Amazon ratings, reviews, bestseller or availability wording (see compliance-report.txt)');
if (errors.length) {
  console.error('\nBUILD ERRORS:\n- ' + errors.join('\n- '));
  process.exit(1);
}

// Related guides ("Keep reading"), chosen by topic, not recency (Dec 16, 2026).
// The old rule showed the 3 newest posts of the pillar on every page, so almost every older guide had no inbound "Keep reading" link.
// Score: shared slug/keyword words (x3), same pillar (+1), shared products (x0.5, max 3). Then every guide with no inbound link replaces
// the third card of its best-matching host whose third card already has more than one inbound link. Deterministic (no randomness).
var RELATED_CACHE = null; // var: hoisted, so the post loop above can call relatedFor() before this line runs
function relatedFor(slug) {
  if (!RELATED_CACHE) RELATED_CACHE = buildRelated();
  return (RELATED_CACHE[slug] || []).map((s) => posts.find((p) => p.slug === s)).filter(Boolean);
}
function buildRelated() {
  const STOP = new Set(['gifts','gift','for','men','man','mens','women','woman','womens','her','him','his','the','and','best','2026','christmas','who','what','that','with','ideas','top','from','has','have','everything','like','likes','love','loves','your','you','are','guide','under','dollars']);
  const tok = (p) => new Set(`${p.slug} ${p.keyword || ''}`.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2 && !STOP.has(t)));
  const prods = (p) => new Set((p.items || []).map((i) => i.product));
  const hash = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  const CLUSTERS = {
    drinks: 'whiskey bourbon wine cocktail cocktails coffee beer bar tea',
    outdoors: 'fishing fish offshore hunters hunting duck outdoorsman outdoor camping hiking golf grill bbq travel',
    kitchen: 'cook cooking baking grill bbq coffee kitchen chef',
    tech: 'tech gadgets headphones smart home wearable gaming gamer laser engraver kindle reading walking pad desk',
    grooming: 'cologne shavers shaver electric grooming perfume fragrance',
    beauty: 'beauty skincare lip spa self care led masks mask hair dyson shark tools face',
    cozy: 'cozy candle candles ugg slippers throw blanket pajamas',
    style: 'leather watches watch jewelry tennis bracelet pearl handbag designer luxury',
    fitness: 'fitness wearable golf walking workout',
    fandom: 'star wars lego harry potter',
    partner: 'husband wife boyfriend girlfriend fiance married anniversary engagement valentines',
    family: 'dad mom grandpa grandma brother sister daughter son boyfriends',
    age: '20s 30s 40s 50s 60s teen teens teenage boys girls retirement',
    small: 'stocking stuffers white elephant last minute coworkers friends',
    pets: 'cat cats dog dogs lovers',
  };
  const CL = {}; for (const [k, v] of Object.entries(CLUSTERS)) for (const w of v.split(' ')) (CL[w] = CL[w] || new Set()).add(k);
  const clusters = (set) => { const c = new Set(); for (const t of set) for (const k of CL[t] || []) c.add(k); return c; };
  const T = Object.fromEntries(posts.map((p) => [p.slug, tok(p)]));
  const C = Object.fromEntries(posts.map((p) => [p.slug, clusters(T[p.slug])]));
  const P = Object.fromEntries(posts.map((p) => [p.slug, prods(p)]));
  const score = (a, b) => { let s = 0; for (const t of T[b.slug]) if (T[a.slug].has(t)) s += 3; for (const c of C[b.slug]) if (C[a.slug].has(c)) s += 2; if (a.pillar === b.pillar) s += 1; let sh = 0; for (const x of P[b.slug]) if (P[a.slug].has(x)) sh++; return s + Math.min(sh, 3) * 0.5; };
  const map = {};
  for (const a of posts) map[a.slug] = posts.filter((b) => b.slug !== a.slug).map((b) => ({ b, s: score(a, b), h: hash(a.slug + '|' + b.slug) })).sort((x, y) => y.s - x.s || x.h - y.h).slice(0, 3).map((x) => x.b.slug);
  const inbound = {};
  for (const p of posts) inbound[p.slug] = 0;
  for (const k in map) for (const s of map[k]) inbound[s]++;
  for (const orphan of posts.filter((p) => inbound[p.slug] === 0)) {
    const hosts = posts.filter((a) => a.slug !== orphan.slug && !map[a.slug].includes(orphan.slug)).map((a) => ({ a, s: score(a, orphan), h: hash(orphan.slug + '|' + a.slug) })).sort((x, y) => y.s - x.s || x.h - y.h);
    for (const { a } of hosts) {
      const last = map[a.slug][2];
      if (last === undefined || inbound[last] > 1) { if (last !== undefined) inbound[last]--; map[a.slug][2] = orphan.slug; inbound[orphan.slug]++; break; }
    }
  }
  return map;
}
