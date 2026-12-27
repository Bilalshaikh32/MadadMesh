import {intakeNormalizeQuantityWords} from './intake-number-words.js';
// Pure deterministic parser: no network, credentials or raw beneficiary text in returned suggestions.
export const intakeZones={
  'Lyari':[/\blyari\b/i,/\blayari\b/i,/لیاری/u],
  'Saddar':[/\bsaddar\b/i,/\bsadar\b/i,/صدر/u],
  'Gulshan':[/\bgulshan\b/i,/گلشن/u],
  'Korangi':[/\bkorangi\b/i,/کورنگی/u],
  'North Nazimabad':[/\bnorth\s+nazimabad\b/i,/نارتھ\s*ناظم\s*آباد/u],
  'Orangi':[/\borangi\b/i,/اورنگی/u]
};
// Exact pilot categories with explicit, deliberately narrow aliases. Unqualified
// water, school, cleaning or medicine are not converted into an essential item.
export const intakeCategories={
 'Ration packs':String.raw`(?:(?:ration|rashan|raashan)(?:\s*(?:packs?|packages?|bags?|kits?))?|(?:packs?|packages?|bags?|kits?)\s*(?:of\s*)?(?:ration|rashan|raashan)|راشن\s*(?:پیکٹس|پیکٹ|پیک|تھیلے)?|پیکٹ\s*راشن)`,
 'Bottled water':String.raw`(?:bottled\s+water(?:\s+bottles?)?|water\s+bottles?|bottles?\s+of\s+water|(?:pani|paani)\s+(?:ki\s+)?bottles?|bottles?\s+(?:of\s+)?(?:pani|paani)|پانی\s*(?:کی\s*)?(?:بوتلیں|بوتلوں|بوتل)|بوتل(?:یں)?\s*پانی)`,
 'Hygiene kits':String.raw`(?:(?:hygiene|sanitation|safai)\s+kits?|kits?\s+(?:of\s+)?(?:hygiene|sanitation)|(?:صفائی|حفظان\s*صحت)\s*(?:کی\s*)?(?:کٹس|کٹ))`,
 'Blankets':String.raw`(?:blankets?|kambals?|kumbals?|کمبل(?:وں)?)`,
 'School kits':String.raw`(?:(?:school|school\s+supply|school\s+supplies|school\s+stationery|taleemi)\s+kits?|kits?\s+of\s+school\s+supplies|(?:اسکول|سکول|تعلیمی)\s*(?:کی\s*)?(?:کٹس|کٹ))`
};
const romanDigits='۰۱۲۳۴۵۶۷۸۹';const arabicDigits='٠١٢٣٤٥٦٧٨٩';
export function normalizeDigits(text){return String(text).replace(/[۰-۹٠-٩]/gu,ch=>String(romanDigits.includes(ch)?romanDigits.indexOf(ch):arabicDigits.indexOf(ch)));}
export function validateIntake(candidate,source='local'){
 const item=candidate&&typeof candidate==='object'?candidate:{};
 const category=typeof item.category==='string'?(Object.keys(intakeCategories).find(c=>c.toLowerCase()===item.category.trim().toLowerCase())||null):null;
 const q=item.quantity,quantity=Number.isInteger(q)&&q>=1&&q<=1000?q:null;
 const zone=Object.keys(intakeZones).includes(item.zone)?item.zone:null;
 const deadline=typeof item.deadline==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(item.deadline)?item.deadline:null;
 // Never republish free-form text or a model-generated description into a live request.
 const description='';
 const missingFields=[...(!category?['category']:[]),...(!quantity?['quantity']:[]),...(!zone?['zone']:[]),...(!deadline?['deadline']:[])];
 return {category,quantity,zone,deadline,description,needsClarification:missingFields.length>0,missingFields,source};
}
// Keep existing explicit redaction helper for user-entered descriptions elsewhere.
export function redactPrivateDetails(input){return normalizeDigits(String(input)).replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[redacted email]').replace(/(?:\+?92[\s-]?3|03)[0-9]{2}[\s-]?[0-9]{7}\b/g,'[redacted phone]').replace(/\b(?:[0-9]{5}-[0-9]{7}-[0-9]|[0-9]{13})\b/g,'[redacted ID]');}
export function intakeEvidence(input){
 const text=normalizeDigits(redactPrivateDetails(String(input).trim().slice(0,400)));
 const zoneMatches=Object.entries(intakeZones).filter(([,patterns])=>patterns.some(p=>p.test(text))).map(([zone])=>zone);
 const categoryMatches=Object.entries(intakeCategories).filter(([,phrase])=>new RegExp('(?<![\\p{L}\\p{N}])'+phrase+'(?![\\p{L}\\p{N}])','iu').test(text));
 const ambiguousFields=[];
 if(zoneMatches.length>1)ambiguousFields.push('zone');
 // Avoid extracting positive demand from negative or conditional statements.
 const negated=/(?:\b(?:no|not|never|without|don['’]?t|nahi|nahin|naheen|maybe|perhaps|shayad|agar|if|unless|approximately|taqreeban|taqriban|minus|manfi)\b|نہیں|شاید|اگر|منفی)/iu.test(text);
 if(categoryMatches.length>1||negated&&categoryMatches.length)ambiguousFields.push('category');
 const category=categoryMatches.length===1&&!negated?categoryMatches[0][0]:null;
 const normalizedQuantity=intakeNormalizeQuantityWords(text);
 const quantityText=normalizedQuantity.text;
 const quantityMatches=[];
 for(const [,phrase] of categoryMatches){
  // A quantity must directly precede a supported unit phrase, not an arbitrary
  // standalone number, time, fractional or comma-separated number fragment.
  const pattern=new RegExp('(?:^|[\\s(])([0-9]{1,4})\\s*'+phrase+'(?![\\p{L}\\p{N}])','giu');
  for(const match of quantityText.matchAll(pattern))quantityMatches.push(Number(match[1]));
 }
 const range=/\d+\s*(?:[-–—/+]|[-–—]?(?:\bto\b|\bor\b|\band\b|\baur\b|\bya\b|\bse\b|یا|سے|اور)[-–—]?)\s*\d+/iu.test(quantityText);
 if(normalizedQuantity.ambiguous||categoryMatches.length>1||quantityMatches.length>1||range||negated&&quantityMatches.length)ambiguousFields.push('quantity');
 const signedNegative=/(?:^|\s)[-−]\s*\d+/u.test(quantityText);
 if(signedNegative&&!ambiguousFields.includes('quantity'))ambiguousFields.push('quantity');
 const quantity=category&&!signedNegative&&quantityMatches.length===1&&!range&&!negated&&!normalizedQuantity.ambiguous&&quantityMatches[0]>=1&&quantityMatches[0]<=1000?quantityMatches[0]:null;
 const timeMatches=[...text.matchAll(/(?:^|[^\d])([01]?\d|2[0-3]):([0-5]\d)\s*(am|pm)?(?!\d)/gi)];let deadline=null;
 if(timeMatches.length===1){const [,hh,mm,ap]=timeMatches[0];let h=Number(hh);if(ap&&h>=1&&h<=12)h=h%12+(ap.toLowerCase()==='pm'?12:0);else if(ap)h=-1;if(h>=0&&h<=23)deadline=String(h).padStart(2,'0')+':'+mm;}
 if(timeMatches.length>1)ambiguousFields.push('deadline');
 return {category,quantity,zone:zoneMatches.length===1?zoneMatches[0]:null,deadline,ambiguousFields};
}
export function parseLocalIntake(input){const evidence=intakeEvidence(input);return {...validateIntake(evidence,'local'),ambiguousFields:evidence.ambiguousFields};}
