import {normalizeDigits,redactPrivateDetails,intakeEvidence,validateIntake} from './intake.js';
import {intakeNormalizeQuantityWords} from './intake-number-words.js';

// Fixed task-only vocabulary: no open-ended descriptions, personal names,
// email addresses, telephone/identity numbers, residential address fragments,
// GPS, medical details, account IDs, instructions, or arbitrary model context.
const intakeSafeWords=new Set((
 'lyari layari saddar sadar gulshan korangi north nazimabad orangi '+
 'لیاری صدر گلشن کورنگی نارتھ ناظم آباد اورنگی '+
 'ration rashan raashan pack packs package packages bag bags kit kits of bottled water bottle bottles pani paani ki '+
 'hygiene sanitation safai blankets blanket kambal kambals kumbal kumbals school supply supplies stationery taleemi '+
 'راشن پیکٹس پیکٹ پیک تھیلے پانی کی بوتلیں بوتلوں بوتل صفائی حفظان صحت کٹس کٹ کمبل کمبلوں اسکول سکول تعلیمی '+
 'mein main me in at for need needs needed require required requiredby by before chahiye chahiyai chaiye tak liye zaroorat quantity qty count total units unit miqdaar miqdar tadaad waqt time deadline '+
 'میں کو کے لیے چاہئے چاہیے ضروری ضرورت تعداد مقدار عدد تک بجے وقت درکار مطلوب '+
 'am pm'
).split(/\s+/u));
// Redaction is only defense in depth. If it detects private data, or anything
// outside the finite vocabulary is present, do not offer external processing.
// Normalize to an allowlisted representation, never forward original text.
export function prepareGeminiPreview(raw){
 if(typeof raw!=='string'||raw.length<1||raw.length>400)return null;
 if(/[\p{Cc}\p{Cf}]/u.test(raw.replace(/[\r\n\t]/g,' ')))return null;
 const cleaned=normalizeDigits(raw.normalize('NFKC')).trim().toLowerCase();
 if(/\[redacted (?:email|phone|id)\]/i.test(redactPrivateDetails(cleaned)))return null;
 // Block structured identifying data and unsupported punctuation/fractions.
 if(/[@#\/\\=_"'“”‘’<>\[\]{}()\-–—+]|\d[.,]\d/u.test(cleaned))return null;
 const evidence=intakeEvidence(cleaned),local=validateIntake(evidence,'local');
 if(!local.category||evidence.ambiguousFields.length)return null;
 const normalized=intakeNormalizeQuantityWords(cleaned);
 if(normalized.ambiguous)return null;
 const parts=normalized.text.replace(/[,.!؟۔]/gu,' ').trim().split(/\s+/u);
 if(!parts.length||parts.length>60)return null;
 // Only valid supported times or small whole integers may survive.
 for(const word of parts){
  if(intakeSafeWords.has(word))continue;
  if(/^(?:[1-9]\d{0,2}|1000)$/.test(word))continue;
  if(/^(?:[01]?\d|2[0-3]):[0-5]\d(?:am|pm)?$/i.test(word))continue;
  // Unconverted ambiguous number homographs are not safe outside an
  // explicitly recognized language context; never forward them.
  return null;
 }
 const preview=parts.join(' ');
 if(preview.length>400)return null;
 // A single count outside a valid clock time is necessary. Do not send
 // addresses or free-standing numbers. The extra model-supported shape
 // is an explicit postposed quantity marker, not a model inference.
 const withoutTimes=preview.replace(/(?:^|\s)(?:[01]?\d|2[0-3]):[0-5]\d(?:am|pm)?(?:\s+(?:am|pm))?(?=\s|$)/gi,' ');
 const nums=[...withoutTimes.matchAll(/(?:^|\s)(\d+)(?=\s|$)/g)].map(m=>Number(m[1]));
 if(nums.length!==1||nums[0]<1||nums[0]>1000)return null;
 const explicitPostposed=/(?:^|\s)(?:quantity|qty|count|total|miqdaar|miqdar|tadaad|تعداد|مقدار)\s+(\d+)(?=\s|$)/iu.exec(withoutTimes);
 if(local.quantity!==nums[0]&&(!explicitPostposed||Number(explicitPostposed[1])!==nums[0]))return null;
 const grounded={category:local.category,quantity:nums[0],zone:local.zone,deadline:local.deadline};
 return {preview,local,grounded,canImprove:local.quantity===null&&grounded.quantity!==null};
}
export function restrictedGeminiConfigured(env={}){
 return env.GEMINI_RESTRICTED_ENABLED==='1'&&env.GEMINI_PAID_PROJECT_CONFIRMED==='1'&&env.GEMINI_TERMS_REVIEWED==='1'&&typeof env.GEMINI_API_KEY==='string'&&!!env.GEMINI_API_KEY.trim();
}
