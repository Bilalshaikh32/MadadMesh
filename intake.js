// Pure browser-safe fallback parser and validation. No network or credentials.
const intakeZones={
  'Lyari':[/\blyari\b/i,/\blayari\b/i,/لیاری/u],
  'Saddar':[/\bsaddar\b/i,/\bsadar\b/i,/صدر/u],
  'Gulshan':[/\bgulshan\b/i,/گلشن/u],
  'Korangi':[/\bkorangi\b/i,/کورنگی/u],
  'North Nazimabad':[/\bnorth\s+nazimabad\b/i,/نارتھ\s*ناظم\s*آباد/u],
  'Orangi':[/\borangi\b/i,/اورنگی/u]
};
const romanDigits='۰۱۲۳۴۵۶۷۸۹';const arabicDigits='٠١٢٣٤٥٦٧٨٩';
export function normalizeDigits(text){return String(text).replace(/[۰-۹٠-٩]/gu,ch=>String(romanDigits.includes(ch)?romanDigits.indexOf(ch):arabicDigits.indexOf(ch)));}
export function validateIntake(candidate,source='local'){const item=candidate&&typeof candidate==='object'?candidate:{};const category=item.category==='Ration packs'?'Ration packs':null;const q=item.quantity;const quantity=Number.isInteger(q)&&q>=1&&q<=1000?q:null;const zone=Object.keys(intakeZones).includes(item.zone)?item.zone:null;const deadline=typeof item.deadline==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(item.deadline)?item.deadline:null;const description=typeof item.description==='string'?redactPrivateDetails(item.description).trim().slice(0,300):'';const missingFields=[...(!category?['category']:[]),...(!quantity?['quantity']:[]),...(!zone?['zone']:[]),...(!deadline?['deadline']:[])];return {category,quantity,zone,deadline,description,needsClarification:missingFields.length>0,missingFields,source};}
export function redactPrivateDetails(input){return normalizeDigits(String(input)).replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[redacted email]').replace(/(?:\+?92[\s-]?3|03)[0-9]{2}[\s-]?[0-9]{7}\b/g,'[redacted phone]').replace(/\b(?:[0-9]{5}-[0-9]{7}-[0-9]|[0-9]{13})\b/g,'[redacted ID]');}
export function intakeEvidence(input){const text=normalizeDigits(redactPrivateDetails(String(input).trim().slice(0,400)));const zoneMatches=Object.entries(intakeZones).filter(([,patterns])=>patterns.some(p=>p.test(text))).map(([zone])=>zone);const zone=zoneMatches.length===1?zoneMatches[0]:null;
const ration=/\b(?:ration|rashan|raashan)\b|راشن/iu.test(text);const qtyPattern=/(?:^|[^\d:.])([1-9]\d{0,3})\s*(?:(?:ration|rashan|raashan)\s*(?:packs?|packages?|bags?|kit[s]?)?|(?:packs?|packages?|bags?|kits?)\s*(?:of\s*)?(?:ration|rashan|raashan)|(?:راشن\s*(?:پیک|پیکٹ|پیکٹس|تھیلے)?|پیکٹ\s*راشن))/giu;
const matches=[...text.matchAll(qtyPattern)].map(x=>Number(x[1]));const quantity=matches.length===1?matches[0]:null;
const timeMatches=[...text.matchAll(/(?:^|[^\d])([01]?\d|2[0-3]):([0-5]\d)\s*(am|pm)?(?!\d)/gi)];let deadline=null;if(timeMatches.length===1){const [,hh,mm,ap]=timeMatches[0];let h=Number(hh);if(ap&&h>=1&&h<=12){h=h%12+(ap.toLowerCase()==='pm'?12:0)}else if(ap){h=-1;}if(h>=0&&h<=23)deadline=String(h).padStart(2,'0')+':'+mm;}
return {text,category:ration?'Ration packs':null,quantity,zone,deadline,ambiguousFields:[...(zoneMatches.length>1?['zone']:[]),...(matches.length>1?['quantity']:[]),...(timeMatches.length>1?['deadline']:[])]};}
export function parseLocalIntake(input){const evidence=intakeEvidence(input);return validateIntake({...evidence,description:evidence.text.slice(0,300)},'local');}
