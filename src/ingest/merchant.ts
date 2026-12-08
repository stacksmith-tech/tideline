/**
 * Merchant canonicalization and transaction categorization heuristics.
 */

interface BrandAlias {
  pattern: RegExp;
  canonical: string;
}

/**
 * Curated merchant brand patterns ordered most-specific first.
 * Normalizes noisy bank/POS strings and matches canonical sample persona names.
 */
const BRAND_ALIASES: readonly BrandAlias[] = [
  { pattern: /\buber\s*\*?\s*eats\b/i, canonical: 'Uber Eats' },
  { pattern: /\buber\b/i, canonical: 'Uber' },
  { pattern: /\blyft\b/i, canonical: 'Lyft' },
  { pattern: /\btrader\s+joe'?s?\b/i, canonical: "Trader Joe's" },
  { pattern: /\bwhole\s+foods\b/i, canonical: 'Whole Foods' },
  { pattern: /\bgreenleaf\b.*\bm(?:ar)?k(?:e)?t\b/i, canonical: 'Greenleaf Market' },
  { pattern: /\bblue\s+bottle\s+coffee\b/i, canonical: 'Blue Bottle Coffee' },
  { pattern: /\bsweetgreen\b/i, canonical: 'Sweetgreen' },
  { pattern: /\bichiran\s+ramen\b/i, canonical: 'Ichiran Ramen' },
  { pattern: /\bcorner\s+artisan\s+bakery\b/i, canonical: 'Corner Bakery' },
  { pattern: /\bclient\s+lunch\s+bistro\b/i, canonical: 'Bistro Local' },
  { pattern: /\bstumptown\s+coffee\b/i, canonical: 'Stumptown Coffee' },
  { pattern: /\bfarmers\s+market\b/i, canonical: 'Farmers Market' },
  { pattern: /\bmetro\s+transit\b/i, canonical: 'Metro Transit' },
  { pattern: /\b(?:amzn\s*mktp|amazon\.com|amazon\s+prime|amazon)\b/i, canonical: 'Amazon' },
  { pattern: /\btarget\b/i, canonical: 'Target' },
  { pattern: /\bcvs\s*pharmacy\b/i, canonical: 'CVS Pharmacy' },
  { pattern: /\bspotify\b/i, canonical: 'Spotify' },
  { pattern: /\bnetflix\b/i, canonical: 'Netflix' },
  { pattern: /\bhulu\b/i, canonical: 'Hulu' },
  { pattern: /\bdisney\s*\+|disneyplus\b/i, canonical: 'Disney+' },
  { pattern: /\bcon\s+edison\b/i, canonical: 'Con Edison' },
  { pattern: /\bsonic\s+fiber\b/i, canonical: 'Sonic Fiber' },
  { pattern: /\bt-?mobile\b/i, canonical: 'T-Mobile' },
  { pattern: /\bchase\s+visa\b/i, canonical: 'Chase Visa' },
  { pattern: /\bcomcast\s+business\b/i, canonical: 'Comcast Business' },
  { pattern: /\bcomcast|xfinity\b/i, canonical: 'Comcast' },
  { pattern: /\bfigma\b/i, canonical: 'Figma' },
  { pattern: /\bvercel\b/i, canonical: 'Vercel' },
  { pattern: /\badobe\s+creative\s+cloud\b/i, canonical: 'Adobe Creative Cloud' },
  { pattern: /\bstarbucks\b/i, canonical: 'Starbucks' },
  { pattern: /\bapple\.com\/bill\b/i, canonical: 'Apple' },
  { pattern: /\bapple\s+store\b/i, canonical: 'Apple Store' },
  { pattern: /\birs\b.*\bestimated\s+tax\b/i, canonical: 'IRS Estimated Tax' },
  { pattern: /\bcity\s+hardware\b/i, canonical: 'City Hardware' },
  { pattern: /\bstreaming\s+plus\b/i, canonical: 'Streaming Plus' },
  { pattern: /\bcloud\s+storage\s+pro\b/i, canonical: 'Cloud Storage Pro' },
];

const PRESERVED_ACRONYMS = new Set([
  'CVS',
  'IRS',
  'MTA',
  'NYC',
  'AT&T',
  'HBO',
  'AWS',
  'UPS',
  'USPS',
  'DMV',
  'HOA',
  'YMCA',
  'PG&E',
  'IBM',
  'BART',
]);

const LOWERCASE_CONNECTORS = new Set(['of', 'and', 'the', 'at', 'by', 'for', 'in', 'on', 'to']);

const US_STATE_CODES = new Set([
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA',
  'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
  'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ',
  'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
  'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
  'DC',
]);

const KNOWN_TRAILING_CITIES = [
  'SAN FRANCISCO',
  'NEW YORK',
  'LOS ANGELES',
  'SAN DIEGO',
  'SAN JOSE',
  'LAS VEGAS',
  'SALT LAKE CITY',
  'KANSAS CITY',
  'ST LOUIS',
  'SEATTLE',
  'AUSTIN',
  'CHICAGO',
  'BOSTON',
  'PORTLAND',
  'DENVER',
  'MIAMI',
  'ATLANTA',
  'DALLAS',
  'HOUSTON',
  'PHOENIX',
  'PHILADELPHIA',
  'BROOKLYN',
  'OAKLAND',
  'MINNEAPOLIS',
  'NASHVILLE',
  'CHARLOTTE',
  'WASHINGTON',
];

function toSmartTitleCase(input: string): string {
  const words = input.split(/\s+/).filter(Boolean);
  return words
    .map((word, idx) => {
      const upper = word.toUpperCase();
      if (PRESERVED_ACRONYMS.has(upper)) {
        return upper;
      }
      // Preserve hyphenated brand casing like T-Mobile
      if (word.includes('-')) {
        return word
          .split('-')
          .map((part) => {
            if (!part) return part;
            if (PRESERVED_ACRONYMS.has(part.toUpperCase())) return part.toUpperCase();
            return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
          })
          .join('-');
      }
      const lower = word.toLowerCase();
      if (idx > 0 && LOWERCASE_CONNECTORS.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

/**
 * Strips bank/POS boilerplate, store numbers, trailing phone numbers, dates,
 * and city/state noise, then normalizes to a clean human-readable merchant name.
 */
export function canonicalizeMerchant(rawDescription: string): string {
  const raw = rawDescription.trim();
  if (!raw) return 'Unknown Merchant';

  // 1. Check well-known brand aliases first (handles e.g. AMZN MKTP US*8H42 -> Amazon)
  for (const alias of BRAND_ALIASES) {
    if (alias.pattern.test(raw)) {
      return alias.canonical;
    }
  }

  let s = raw;

  // 2. Strip leading payment-rail / POS / card-processor prefixes (repeatedly in case stacked)
  const leadingPrefixPattern =
    /^(?:POS\s+PURCHASE|POS\s+DEBIT|POS\s+CREDIT|POS|DEBIT\s+CARD\s+PURCHASE|DEBIT\s+CARD|CREDIT\s+CARD|CHECKCARD|CHECK\s+CARD|ACH\s+WEB|ACH\s+DEBIT|ACH\s+CREDIT|ACH\s+DEPOSIT|ACH\s+PAYMENT|ACH\s+TRANSFER|ACH\s+PULL|ACH|DIRECT\s+DEPOSIT|DIRECT\s+DEP|RECURRING\s+PAYMENT|RECURRING\s+CARD|RECURRING|ONLINE\s+PAYMENT|WEB\s+PMTS?|BILL\s*PAY|STRIPE\s+PAYOUT|WIRE\s+TRANSFER|WIRE|APPLE\s+PAY|GOOGLE\s+PAY|SQ\s*\*|TST\s*\*|PAYPAL\s*\*|PP\s*\*|SP\s*\*|VENMO\s*\*)\s+/i;

  let prev = '';
  while (s !== prev) {
    prev = s;
    s = s.replace(leadingPrefixPattern, '').trim();
  }

  // Strip leading processor prefix without trailing space (e.g. "SQ*BLUE BOTTLE" or "TST*SWEETGREEN")
  s = s.replace(/^(?:SQ|TST|PAYPAL|PP|SP)\s*\*\s*/i, '').trim();

  // Strip leading transaction date tokens like "05/24 " or "0512 " after CHECKCARD
  s = s.replace(/^(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|\d{4})\s+/, '').trim();

  // 3. Remove embedded phone numbers, URLs, store numbers, card digits, reference codes
  s = s
    .replace(/\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/g, ' ')
    .replace(/\bhttps?:\/\/\S+/gi, ' ')
    .replace(/\b(?:store|branch|loc|unit)?\s*#\s*[a-z0-9-]+\b/gi, ' ')
    .replace(/\*[a-z0-9]{4,}\b/gi, ' ')
    .replace(/\b(?:x{2,}\d{3,4}|card\s*\d{4})\b/gi, ' ')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // 4. Strip trailing US state code + optional city name (e.g. "SAN FRANCISCO CA" or ", CA")
  const tokens = s.split(/\s+/);
  if (tokens.length >= 2) {
    const lastToken = tokens[tokens.length - 1].replace(/[.,]+$/, '');
    if (US_STATE_CODES.has(lastToken.toUpperCase()) && lastToken === lastToken.toUpperCase()) {
      // Avoid stripping "CO" when part of a company name like "PINECONE CO"
      if (lastToken.toUpperCase() !== 'CO' || tokens.length >= 4) {
        const withoutState = tokens.slice(0, -1).join(' ').replace(/,\s*$/, '').trim();
        let stripped = withoutState;
        for (const city of KNOWN_TRAILING_CITIES) {
          const cityRegex = new RegExp(`(?:,|\\s)+${city}$`, 'i');
          if (cityRegex.test(stripped)) {
            stripped = stripped.replace(cityRegex, '').trim();
            break;
          }
        }
        if (stripped.length >= 2) {
          s = stripped;
        }
      }
    }
  }

  // 5. Strip trailing boilerplate / legal / rail suffixes (repeatedly)
  const trailingSuffixPattern =
    /\s+(?:AUTOPAY|AUTO\s+PAY|MONTHLY|ANNUAL|SUBSCRIPTION|MEMBERSHIP|PLAN|ACH|POS|USA|US|RENT|ONLINE|LLC|INC\.?|LTD\.?|CO-OP|EFTPS|WEB\s+PMTS?|DEBIT|CREDIT|PURCHASE|PAYMENT|STORE|SUPPLY)$/i;

  prev = '';
  while (s !== prev) {
    prev = s;
    const candidate = s.replace(trailingSuffixPattern, '').trim();
    if (candidate.length >= 2) {
      s = candidate;
    }
  }

  // Strip trailing standalone 4+ digit numbers (store IDs / terminal IDs)
  s = s.replace(/\s+\d{4,}$/, '').trim();

  // Strip stray punctuation at boundaries
  s = s.replace(/^[-*.,:/\s]+|[-*.,:/\s]+$/g, '').replace(/\s+/g, ' ').trim();

  if (!s) {
    return toSmartTitleCase(raw);
  }

  // Re-check brand aliases after stripping prefixes/suffixes
  for (const alias of BRAND_ALIASES) {
    if (alias.pattern.test(s)) {
      return alias.canonical;
    }
  }

  return toSmartTitleCase(s);
}

interface CategoryRule {
  category: string;
  pattern: RegExp;
}

const CATEGORY_RULES: readonly CategoryRule[] = [
  {
    category: 'Income',
    pattern: /\b(payroll|salary|direct\s+dep|paycheck|retainer|stripe\s+payout|payout|dividend|interest\s+paid|venmo\s+cashout|bonus|freelance|invoice|client\s+pay|reimbursement)\b/i,
  },
  {
    category: 'Housing',
    pattern: /\b(rent|apts?|apartments?|mortgage|landlord|loftworks|property\s+mgmt|hoa|lease|housing)\b/i,
  },
  {
    category: 'Taxes',
    pattern: /\b(irs|eftps|estimated\s+tax|tax\s+payment|franchise\s+tax|state\s+tax|property\s+tax|turbotax)\b/i,
  },
  {
    category: 'Debt & Credit',
    pattern: /\b(visa|mastercard|amex|american\s+express|discover\s+card|credit\s+card|card\s+autopay|student\s+loan|auto\s+loan|navient|sofi\s+loan|chase\s+card)\b/i,
  },
  {
    category: 'Utilities',
    pattern: /\b(con\s+edison|electric|power|water\s+bill|gas\s+co|pg&e|fiber|internet|comcast|xfinity|verizon|at&t|t-?mobile|wireless|telecom|utility|utilities)\b/i,
  },
  {
    category: 'Healthcare',
    pattern: /\b(health\s+plan|oscar\s+health|kaiser|aetna|cigna|blue\s+cross|unitedhealth|dental|clinic|hospital|medical|doctor|optometry)\b/i,
  },
  {
    category: 'Health & Fitness',
    pattern: /\b(gym|fitness|equinox|peloton|yoga|pilates|crossfit|athletic\s+club|soulcycle)\b/i,
  },
  {
    category: 'Software',
    pattern: /\b(figma|vercel|adobe|github|linear|notion|slack|openai|anthropic|aws|cloudflare|heroku|netlify|jetbrains|datadog)\b/i,
  },
  {
    category: 'Subscriptions',
    pattern: /\b(spotify|netflix|hulu|disney|streaming|cloud\s+storage|icloud|dropbox|youtube\s+premium|nyt|new\s+york\s+times|substack|patreon|audible|subscription)\b/i,
  },
  {
    category: 'Groceries',
    pattern: /\b(trader\s+joe|whole\s+foods|safeway|kroger|aldi|publix|wegmans|costco|sprouts|grocery|groceries|supermarket|farmers\s+market|greenleaf\s+market|market)\b/i,
  },
  {
    category: 'Dining',
    pattern: /\b(coffee|starbucks|blue\s+bottle|stumptown|cafe|bakery|restaurant|bistro|ramen|taqueria|sweetgreen|chipotle|pizza|sushi|burger|diner|uber\s+eats|doordash|grubhub|bar|grill|kitchen|lunch|dinner)\b/i,
  },
  {
    category: 'Transit',
    pattern: /\b(uber|lyft|metro|transit|mta|bart|caltrain|amtrak|subway|bus|parking|toll|ezpass|shell|chevron|exxon|gas\s+station|airline|delta|united|southwest|flight)\b/i,
  },
  {
    category: 'Shopping',
    pattern: /\b(amazon|target|walmart|cvs|walgreens|pharmacy|apple\s+store|best\s+buy|ikea|home\s+depot|lowes|hardware|nordstrom|uniqlo|zara|etsy|ebay|shop)\b/i,
  },
];

/**
 * Infers a clean category from canonical merchant, raw description, and signed amount.
 */
export function inferCategory(
  merchant: string,
  rawDescription: string,
  amount: number,
): string {
  const combined = `${merchant} ${rawDescription}`;

  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(combined)) {
      return rule.category;
    }
  }

  if (amount > 0) {
    return 'Income';
  }
  return 'General';
}
