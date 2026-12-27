// Pure bounded Urdu and Roman Urdu integer vocabulary. No fuzzy guesses.
// The position in the table is the integer; spelling variants are explicit.
const intakeUrduNumbers=[
'صفر','ایک','دو','تین','چار','پانچ','چھ','سات','آٹھ','نو','دس','گیارہ','بارہ','تیرہ','چودہ','پندرہ','سولہ','سترہ','اٹھارہ','انیس','بیس','اکیس','بائیس','تئیس','چوبیس','پچیس','چھبیس','ستائیس','اٹھائیس','انتیس','تیس','اکتیس','بتیس','تینتیس','چونتیس','پینتیس','چھتیس','سینتیس','اڑتیس','انتالیس','چالیس','اکتالیس','بیالیس','تینتالیس','چوالیس','پینتالیس','چھیالیس','سینتالیس','اڑتالیس','انچاس','پچاس','اکیاون','باون','ترپن','چون','پچپن','چھپن','ستاون','اٹھاون','انسٹھ','ساٹھ','اکسٹھ','باسٹھ','تریسٹھ','چونسٹھ','پینسٹھ','چھیاسٹھ','سڑسٹھ','اڑسٹھ','انہتر','ستر','اکہتر','بہتر','تہتر','چوہتر','پچہتر','چھہتر','ستتر','اٹھہتر','اناسی','اسی','اکیاسی','بیاسی','تراسی','چوراسی','پچاسی','چھیاسی','ستاسی','اٹھاسی','نواسی','نوے','اکانوے','بانوے','ترانوے','چورانوے','پچانوے','چھیانوے','ستانوے','اٹھانوے','ننانوے'
];
const intakeRomanNumbers=[
'zero','aik ek','do','teen','chaar char','paanch panch','chhe cheh chhay','saat','aath ath','nau nao','das dus','gyarah giarah','barah bara','terah tera','chaudah choda','pandrah pandra','solah sola','satrah satra','atharah athara','unees unis','bees bis','ikkees ikkis','baees bais','teis taees','chaubees chobees','pachees pachis','chhabbees chabees','satais sattais','athais athtais','untees untis','tees tis','ikteees iktees','batees battis','tentees taintis','chauntees chontees','paintees paintis','chhattees chhattis','saintees saintis','artees artiis','untalees untalis','chaalees chalis chalees','iktalees iktalis','bayalees bayalis','taintalees taintalis','chawalees chawalis','paintalees paintalis','chhiyalees chhiyalis','saintalees saintalis','artalees artalis','unchaas unchas','pachaas pachas','ikyawan ikyavan','bawan baawan','tirpan','chauwan chawan','pachpan','chhappan chappan','sattawan sattavan','athawan athavan','unsath','saath sath saṭh saathh','iksath','basath baasath','tiresath tirsath','chaunsath','painsath','chhiyasath','sarsath','arsath','unhattar unhatar','sattar','ikhattar','bahattar','tihattar','chauhattar','pachhattar','chhihattar','sattattar','athhattar','unasi','assi','ikyasi','bayasi','tirasi','chaurasi','pachasi','chhiyasi','sattasi','athasi','nawasi','naway navay','ikanway','baanway banway','tiranway','chauranway','panchanway','chhiyanway','satanway','athanway','nananway'
];
const intakeWordMap=new Map();
for(let n=0;n<100;n++){
 intakeWordMap.set(intakeUrduNumbers[n],n);
 for(const alias of intakeRomanNumbers[n].split(' '))intakeWordMap.set(alias,n);
}
for(const w of ['سو','sau','so'])intakeWordMap.set(w,100);
for(const w of ['ہزار','hazaar','hazar'])intakeWordMap.set(w,1000);
export const intakeNumberVocabulary=[...intakeWordMap.keys()];
const intakeRomanAmbiguous=new Set(['do','teen','char','so','zero','sath','saath']);
const intakeStrictHomographs=new Set(['so','sath','saath','بہتر']);
export function intakeRomanContext(text){return /(?:\b(?:mein|main|me|chahiye|chahiy[ae]|chaiye|tak|liye|zaroorat|rashan|raashan|pani|paani|kambal|safai|taleemi|kitne|kitni|mujhe|mujhay)\b|[\u0600-\u06ff])/iu.test(text);}
function intakeIntegerPhrase(values){
 if(values.length===1)return values[0];
 if(values.length===2&&values[0]===1&&values[1]===1000)return 1000;
 if(values.length===2&&values[0]>=1&&values[0]<=9&&values[1]===100)return values[0]*100;
 if(values.length===3&&values[0]>=1&&values[0]<=9&&values[1]===100&&values[2]>0&&values[2]<100)return values[0]*100+values[2];
 if(values.length===2&&values[0]===100&&values[1]>0&&values[1]<100)return 100+values[1];
 return null;
}
// Convert only whole lexical number phrases for the quantity parser; the
// deadline parser still uses original digits. A malformed sequence becomes
// an explicit ambiguity instead of silently accepting its final word.
export function intakeNormalizeQuantityWords(text){
 const roman=intakeRomanContext(text);
 const explicitCount=(index)=>/(?:\b(?:quantity|qty|count|total|miqdar|miqdaar|tadaad)\b|تعداد|مقدار)\s*$/iu.test(text.slice(Math.max(0,index-40),index));
 const permitted=(word,index,values=[])=> (!intakeRomanAmbiguous.has(word)||roman)&&(!intakeStrictHomographs.has(word)||explicitCount(index)||(word==='so'&&values.length===1&&values[0]>=1&&values[0]<=9)||(['saath','sath','بہتر'].includes(word)&&values.includes(100)));
 const tokens=[...text.matchAll(/[\p{L}\p{M}]+|\d+/gu)];
 let out='',offset=0,ambiguous=false;
 for(let i=0;i<tokens.length;){
  const first=tokens[i],word=first[0].toLowerCase();
  const value=intakeWordMap.get(word);
  if(value===undefined||!permitted(word,first.index)){i++;continue;}
  const values=[value];let end=first.index+first[0].length,j=i+1;
  while(j<tokens.length&&/^\s+$/u.test(text.slice(end,tokens[j].index))){
   const w=tokens[j][0].toLowerCase(),v=intakeWordMap.get(w);
   if(v!==undefined&&permitted(w,tokens[j].index,values)){values.push(v);end=tokens[j].index+tokens[j][0].length;j++;}
   else if(/^\d+$/.test(w)&&text[tokens[j].index+w.length]!==':'){values.push(Number(w));end=tokens[j].index+w.length;j++;}
   else break;
  }
  const n=intakeIntegerPhrase(values);
  out+=text.slice(offset,first.index)+(n===null?' [ambiguous count] ':String(n));offset=end;
  if(n===null)ambiguous=true;
  // A digit immediately before a word-number is not a separate safe count.
  if(i>0&&text[tokens[i-1].index-1]!==':'&&/^\d+$/.test(tokens[i-1][0])&&/^\s+$/u.test(text.slice(tokens[i-1].index+tokens[i-1][0].length,first.index)))ambiguous=true;
  i=j;
 }
 out+=text.slice(offset);
 if(/(?:\b(?:aadha|adha|aadhi|sawa|sava|dhai|dhayi|dedh|derh|paune|pauna|half|quarter|approximately|about|around|taqreeban|taqriban|lagbhag)\b|آدھا|آدھی|سوا|ڈھائی|ڈیڑھ|پونے|تقریباً)/iu.test(text))ambiguous=true;
 if(/(?<![\d:.])\d+\s+\d+(?![\d:.])/u.test(out))ambiguous=true;
 return {text:out,ambiguous};
}
