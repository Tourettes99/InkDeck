import crypto from 'node:crypto';

const COMPLIMENTS_EN = [
  'You notice the details most people rush straight past.',
  'Your curiosity turns ordinary afternoons into something worth remembering.',
  'You bring calm clarity to rooms that feel noisy.',
  'The things you build feel thoughtfully made, never rushed.',
  'You have a rare instinct for knowing what truly matters.',
  'People relax a little more when they know you are handling it.',
  'Your taste is quietly unmistakable.',
  'You ask the kind of questions that open better paths.',
  'You turn small ideas into real, working things.',
  'Your patience is a superpower you rarely give yourself credit for.',
  'You care deeply, and it shows in every finished edge.',
  'You make complex problems feel approachable and light.',
  'Your sense of rhythm and timing keeps everything moving forward.',
  'You leave every space a little sharper than you found it.',
  'Even your rough drafts have more soul than most final versions.',
  'You are braver than you give yourself credit for on quiet days.',
  'Your humor arrives at the exact moment it is needed most.',
  'You do not just dream things up — you actually finish them.',
  'You listen with real presence, and people feel it.',
  'Your consistency builds things that last.',
  'You see beauty in geometry, light, and honest simplicity.',
  'You know how to protect your focus when everything competes for it.',
  'The energy you put into the world comes back stronger.',
  'You are allowed to be proud of how far you have come.',
  'Your creativity refuses to stay boxed in.',
  'You bring warmth without needing to make a lot of noise.',
  'You trust the process even when the signal takes a while to appear.',
  'Your standards lift everyone around you.',
  'You have a sharp eye for balance, proportion, and craft.',
  'You keep growing without losing what makes you unmistakably you.',
  'Your best work often starts as a curious late-night spark.',
  'You solve things cleanly instead of patching over them.',
  'You make space for both stillness and ambition.',
  'You are thoughtful in ways people quietly appreciate for years.',
  'Your persistence turns hard problems into simple stories.',
  'You create things worth looking at twice.',
  'You stay genuinely kind even on busy days.',
  'You have an uncommon gift for blending art and engineering.',
  'Today does not need perfection — your real effort is already enough.',
  'You read between the lines with quiet precision.',
  'Every small habit you keep is compounding in your favor.',
  'You keep showing up, and that alone changes everything.',
  'Your ideas age well because they are built on substance.',
  'You bring fresh perspective whenever a pattern gets stale.',
  'You know when to simplify, and that is true mastery.',
  'People remember how easy it feels to collaborate with you.',
  'You carry quiet strength into every new chapter.',
  'You notice when something can be made genuinely joyful.',
  'Your focus cuts cleanly through static and distraction.',
  'Something wonderful is already taking shape from what you started.',
  'You deserve slow mornings and work that makes you smile.',
  'You turn technical tools into personal, living art.',
  'Your instinct to iterate keeps making good things unforgettable.',
  'You have built a corner of the world entirely your own.',
  'The quiet care you put into details never goes unnoticed.',
  'You are sharper, kinder, and more capable than doubt ever claims.',
  'Your curiosity keeps life wide open.',
  'You make room for play, even inside serious craft.',
  'You find elegant paths where others see dead ends.',
  'You are right on time for your own story.',
];

const COMPLIMENTS_DA = [
  'Du lægger mærke til de små detaljer, som de fleste farer lige forbi.',
  'Din nysgerrighed gør almindelige dage til noget, man husker.',
  'Du bringer ro og klarhed ind i rum, der ellers føles fulde af støj.',
  'De ting du skaber føles gennemtænkte og ægte — aldrig forhastede.',
  'Du har et sjældent instinkt for, hvad der virkelig betyder noget.',
  'Folk slapper lidt mere af, når de ved, at du har styr på det.',
  'Din smag og sans for stil er stille og roligt helt umiskendelig.',
  'Du stiller de spørgsmål, der åbner bedre veje.',
  'Du gør små idéer til rigtige, levende ting, der faktisk virker.',
  'Din tålmodighed er en styrke, du sjældent giver dig selv nok credit for.',
  'Du går op i det, du laver — og det kan ses i hver eneste detalje.',
  'Du får svære problemer til at virke overskuelige og lette.',
  'Du efterlader hvert projekt lidt skarpere, end du fandt det.',
  'Selv dine hurtige skitser har mere sjæl end de flestes færdige arbejde.',
  'Du er modigere, end du selv tror på de stille dage.',
  'Du drømmer ikke bare idéerne frem — du fører dem faktisk ud i livet.',
  'Du lytter med ægte nærvær, og det kan mærkes.',
  'Du ser skønhed i linjer, lys og ærlig enkelhed.',
  'Du forstår at passe på dit fokus midt i alverdens støj.',
  'Du må godt være stolt af, hvor langt du er nået.',
  'Din kreativitet nægter at blive sat i en kasse.',
  'Du giver varme uden at behøve at larme.',
  'Du har et skarpt øje for balance, proportion og godt håndværk.',
  'Du finder elegante løsninger i stedet for hurtige lapper.',
  'Du skaber ting, der er værd at kigge på to gange.',
  'Du forener kunst og teknik på en måde, de færreste mestrer.',
  'I dag behøver ikke være perfekt — din ægte indsats er allerede nok.',
  'Hver lille vane du holder fast i arbejder stille til din fordel.',
  'Du bliver ved med at møde op, og det alene ændrer alt.',
  'Du fortjener rolige morgener og projekter, der giver dig et smil på læben.',
  'Du har bygget dit helt eget lille hjørne af verden med stil.',
  'Du er klogere, venligere og mere kapabel, end tvivlen nogensinde påstår.',
  'Du gør plads til leg — også midt i seriøse projekter.',
  'Du er præcis der, hvor du skal være i din egen historie.',
];

const ART_MODES = ['wave-field', 'flow-lines', 'interference', 'molnar-grid'];

function getWallParts(date, timeZone) {
  let tz = 'Europe/Copenhagen';
  try {
    Intl.DateTimeFormat('en-GB', { timeZone }).format(date);
    tz = timeZone;
  } catch {
    tz = 'Europe/Copenhagen';
  }
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const m = {};
  for (const p of fmt.formatToParts(date)) m[p.type] = p.value;
  const year = Number(m.year);
  const month = Number(m.month);
  const day = Number(m.day);
  const start = new Date(Date.UTC(year, 0, 1));
  const cur = new Date(Date.UTC(year, month - 1, day));
  const dayOfYear = Math.floor((cur - start) / 86400000) + 1;
  return {
    tz,
    year,
    dateKey: `${m.year}-${m.month}-${m.day}`,
    timeHm: `${m.hour}:${m.minute}`,
    dayOfYear,
  };
}

export default async function fetchData({ config }) {
  const now = new Date();
  const tz = String(config?.timezone || 'Europe/Copenhagen').trim() || 'Europe/Copenhagen';
  const wp = getWallParts(now, tz);

  const lang = config?.language === 'da' ? 'da' : 'en';
  const bank = lang === 'da' ? COMPLIMENTS_DA : COMPLIMENTS_EN;
  const customMsg = String(config?.customMessage || '').trim();
  const customSeed = String(config?.seed || '').trim();
  const seedRaw = customSeed || `signal-compliment|${wp.dateKey}`;
  const hash = crypto.createHash('sha256').update(seedRaw).digest('hex');
  const seedHex = hash.slice(0, 8).toUpperCase();
  const seedNum = parseInt(hash.slice(0, 8), 16) >>> 0;

  // Pick a distinct daily compliment deterministically (cycles cleanly through whole bank)
  const msgIdx = (wp.dayOfYear + wp.year * 7) % bank.length;
  const message = customMsg || bank[msgIdx];

  const reqMode = String(config?.artMode || 'auto');
  const artMode = ART_MODES.includes(reqMode)
    ? reqMode
    : ART_MODES[wp.dayOfYear % ART_MODES.length];

  const density = ['sparse', 'normal', 'dense'].includes(config?.density)
    ? config.density
    : 'normal';

  const signalRatio = (0.82 + ((seedNum % 17) / 100)).toFixed(2);

  return {
    dateKey: wp.dateKey,
    timeHm: wp.timeHm,
    dayOfYear: wp.dayOfYear,
    language: lang,
    message,
    messageNumber: msgIdx + 1,
    bankSize: bank.length,
    isCustom: Boolean(customMsg),
    artMode,
    density,
    seedHex,
    signalRatio,
  };
}
